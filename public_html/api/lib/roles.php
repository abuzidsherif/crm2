<?php
declare(strict_types=1);

if (!defined('CRM')) { http_response_code(404); exit; }

/*
 * Roles and permissions. The Super admin can do everything. Everyone else has a role,
 * and the role's permissions add to what anyone can do with their own records
 * (their own leads, clients, quotes and projects, and tasks assigned to them).
 */

const PERMISSIONS = [
    'clients.view_all'  => ['Clients', 'See every client, lead, quote and project (read only)'],
    'clients.edit_all'  => ['Clients', 'Edit every client, lead and quote, and change who owns a client'],
    'projects.all'      => ['Projects', 'See and manage every project and task (project manager)'],
    'vendors.manage'    => ['Vendors', 'Add and edit vendors and their rates'],
    'vendor_invoices'   => ['Finance', 'Vendor invoices and vendor payment details'],
    'invoices.all'      => ['Finance', 'See and manage every client invoice'],
    'expenses.approve'  => ['Finance', 'See, approve and pay everyone\'s expenses'],
    'reports'           => ['Reports', 'Company-wide dashboard and reports'],
    'cases.all'         => ['Quality', 'See and manage every case (complaints and quality issues)'],
    'hr'                => ['HR', 'Employees, departments, attendance and salaries'],
    'lists'             => ['Admin', 'Edit the lists (lead sources, services, languages, TM schemes…)'],
    'company_docs'      => ['Admin', 'Add and remove company documents'],
    'team'              => ['Admin', 'Add team members, reset passwords, deactivate accounts'],
    'settings'          => ['Admin', 'Settings: company details, email, file storage, roles'],
];

function user_perms(): array
{
    static $cache = null;
    if ($cache !== null) return $cache;
    $u = current_user();
    if (!$u || empty($u['role_id'])) return $cache = [];
    $p = q('SELECT perms FROM roles WHERE id = ?', [$u['role_id']])->fetchColumn();
    $list = $p ? json_decode((string) $p, true) : [];
    return $cache = is_array($list) ? array_values(array_intersect($list, array_keys(PERMISSIONS))) : [];
}

function roles_list(): void
{
    require_login();
    $rows = q('SELECT r.*, (SELECT COUNT(*) FROM users u WHERE u.role_id = r.id AND u.role <> "admin") AS members FROM roles r ORDER BY r.name')->fetchAll();
    foreach ($rows as &$r) $r['perms'] = json_decode($r['perms'], true) ?: [];
    json_out(['roles' => $rows, 'permissions' => array_map(fn($k, $v) => ['id' => $k, 'group' => $v[0], 'label' => $v[1]], array_keys(PERMISSIONS), PERMISSIONS)]);
}

function role_input(?int $id): array
{
    $in = body();
    $name = str_field($in, 'name', 'Role name', true, 80);
    if (q('SELECT 1 FROM roles WHERE name = ? AND id <> ?', [$name, $id ?? 0])->fetch()) json_fail('A role with this name already exists.', 422);
    $perms = array_values(array_unique(array_filter((array) ($in['perms'] ?? []), fn($p) => isset(PERMISSIONS[$p]))));
    return [$name, str_field($in, 'description', 'Description', false, 300), json_encode($perms)];
}

function roles_create(): void
{
    require_perm('settings');
    q('INSERT INTO roles (name, description, perms) VALUES (?, ?, ?)', role_input(null));
    json_out(['id' => (int) db()->lastInsertId()], 201);
}

function roles_update(int $id): void
{
    require_perm('settings');
    if (!q('SELECT 1 FROM roles WHERE id = ?', [$id])->fetch()) json_fail('Role not found.', 404);
    q('UPDATE roles SET name = ?, description = ?, perms = ? WHERE id = ?', [...role_input($id), $id]);
    json_out(['ok' => true]);
}

function roles_delete(int $id): void
{
    require_perm('settings');
    if (q('SELECT 1 FROM users WHERE role_id = ? AND role <> "admin" LIMIT 1', [$id])->fetch()) json_fail('Move the people in this role to another role first.', 422);
    q('DELETE FROM roles WHERE id = ?', [$id]);
    json_out(['ok' => true]);
}

/* ---------- Notifications ---------- */

/** Tell a team member something. Nobody is notified about their own actions. */
function notify($userId, string $title, ?string $link = null, ?string $body = null): void
{
    $me = current_user()['id'] ?? null;
    $userId = (int) $userId;
    if ($userId <= 0 || $userId === $me) return;
    q('INSERT INTO notifications (user_id, title, body, link, actor_id) SELECT id, ?, ?, ?, ? FROM users WHERE id = ? AND active = 1',
      [mb_substr($title, 0, 250), $body !== null ? mb_substr($body, 0, 500) : null, $link, $me, $userId]);
}

/** Everyone with a permission (and the Super admins). */
function notify_perm(string $perm, string $title, ?string $link = null, ?string $body = null): void
{
    $ids = q('SELECT u.id, u.role, r.perms FROM users u LEFT JOIN roles r ON r.id = u.role_id WHERE u.active = 1')->fetchAll();
    foreach ($ids as $r) {
        if ($r['role'] === 'admin' || in_array($perm, json_decode((string) $r['perms'], true) ?: [], true)) notify($r['id'], $title, $link, $body);
    }
}

function notifications_list(): void
{
    $u = require_login();
    $rows = q('SELECT n.id, n.title, n.body, n.link, n.read_at, n.created_at, a.name AS actor_name
                 FROM notifications n LEFT JOIN users a ON a.id = n.actor_id
                WHERE n.user_id = ? ORDER BY n.created_at DESC, n.id DESC LIMIT 60', [$u['id']])->fetchAll();
    $unread = (int) q('SELECT COUNT(*) FROM notifications WHERE user_id = ? AND read_at IS NULL', [$u['id']])->fetchColumn();
    json_out(['items' => $rows, 'unread' => $unread]);
}

function notifications_read(): void
{
    $u = require_login();
    $in = body();
    if (!empty($in['ids']) && is_array($in['ids'])) {
        $ids = array_map('intval', $in['ids']);
        q('UPDATE notifications SET read_at = NOW() WHERE user_id = ? AND read_at IS NULL AND id IN (' . implode(',', array_fill(0, count($ids), '?')) . ')', [$u['id'], ...$ids]);
    } else {
        q('UPDATE notifications SET read_at = NOW() WHERE user_id = ? AND read_at IS NULL', [$u['id']]);
    }
    // Keep the table small: drop read notifications older than 90 days.
    q('DELETE FROM notifications WHERE user_id = ? AND read_at < NOW() - INTERVAL 90 DAY', [$u['id']]);
    json_out(['ok' => true]);
}
