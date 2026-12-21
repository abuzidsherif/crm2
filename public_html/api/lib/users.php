<?php
declare(strict_types=1);

if (!defined('CRM')) { http_response_code(404); exit; }

/* Only the super admin manages accounts. Accounts are deactivated, never deleted, so history keeps its names. */

function users_list(): void
{
    $u = require_login();
    if (!can('team')) {
        // Salespeople get a minimal list, only to show names.
        json_out(q('SELECT id, name, active FROM users WHERE active = 1 ORDER BY name')->fetchAll());
    }
    $rows = q(
        'SELECT u.id, u.name, u.email, u.role, u.role_id, r.name AS role_name, u.active, u.created_at, u.last_login_at,
                (SELECT COUNT(*) FROM clients c WHERE c.owner_id = u.id) AS clients,
                (SELECT COUNT(*) FROM quotes d JOIN clients c ON c.id = d.client_id
                  WHERE c.owner_id = u.id AND d.status IN ("draft","sent","negotiation")) AS open_quotes
           FROM users u LEFT JOIN roles r ON r.id = u.role_id ORDER BY u.active DESC, u.role, u.name'
    )->fetchAll();
    json_out($rows);
}

/** From input: role 'admin' (Super admin, only a Super admin may give it) or a role_id. */
function role_choice(array $in): array
{
    if (($in['role'] ?? '') === 'admin') {
        if (!is_admin()) json_fail('Only a Super admin can make someone a Super admin.', 403);
        return ['admin', null];
    }
    $rid = (int) ($in['role_id'] ?? 0);
    if (!$rid) $rid = (int) q("SELECT id FROM roles WHERE name = 'Sales'")->fetchColumn();
    if (!q('SELECT 1 FROM roles WHERE id = ?', [$rid])->fetch()) json_fail('Choose a role.', 422);
    return ['sales', $rid];
}

function users_create(): void
{
    require_perm('team');
    $in    = body();
    $name  = str_field($in, 'name', 'Name', true, 120);
    $email = email_field($in, 'email', 'Email', true);
    [$role, $roleId] = role_choice($in);
    $pass  = validate_password($in['password'] ?? '');

    if (q('SELECT 1 FROM users WHERE email = ?', [$email])->fetch()) json_fail('An account with this email already exists.', 422);
    q('INSERT INTO users (name, email, role, role_id, password_hash) VALUES (?, ?, ?, ?, ?)',
        [$name, $email, $role, $roleId, password_hash($pass, PASSWORD_DEFAULT)]);
    $uid = (int) db()->lastInsertId();
    // Everyone on the team also gets an employee record, for HR, attendance and expenses.
    q('INSERT IGNORE INTO employees (user_id, name, work_email, joining_date, created_by) VALUES (?, ?, ?, CURDATE(), ?)', [$uid, $name, $email, current_user()['id']]);
    $rn = $role === 'admin' ? 'Super admin' : q('SELECT name FROM roles WHERE id = ?', [$roleId])->fetchColumn();
    audit('user.create', "Added the account $name ($email) as $rn");
    json_out(['id' => $uid], 201);
}

function users_update(int $id): void
{
    $me = require_perm('team');
    $in = body();
    $u  = q('SELECT * FROM users WHERE id = ?', [$id])->fetch();
    if (!$u) json_fail('User not found.', 404);
    if ($u['role'] === 'admin' && !is_admin()) json_fail('Only a Super admin can change a Super admin account.', 403);

    $sets = [];
    $args = [];
    if (array_key_exists('name', $in))  { $sets[] = 'name = ?';  $args[] = str_field($in, 'name', 'Name', true, 120); }
    if (array_key_exists('email', $in)) {
        $email = email_field($in, 'email', 'Email', true);
        if (q('SELECT 1 FROM users WHERE email = ? AND id <> ?', [$email, $id])->fetch()) json_fail('An account with this email already exists.', 422);
        $sets[] = 'email = ?'; $args[] = $email;
    }
    if (array_key_exists('role', $in) || array_key_exists('role_id', $in)) {
        [$role, $roleId] = role_choice($in);
        if ($id === $me['id'] && $u['role'] === 'admin' && $role !== 'admin') json_fail("You can't remove your own Super admin rights.", 422);
        $sets[] = 'role = ?'; $args[] = $role;
        $sets[] = 'role_id = ?'; $args[] = $roleId;
    }
    if (array_key_exists('active', $in)) {
        $active = $in['active'] ? 1 : 0;
        if ($id === $me['id'] && !$active) json_fail("You can't deactivate your own account.", 422);
        $sets[] = 'active = ?'; $args[] = $active;
    }
    if (!empty($in['password'])) {
        $sets[] = 'password_hash = ?'; $args[] = password_hash(validate_password($in['password']), PASSWORD_DEFAULT);
    }
    if (!$sets) json_out(['ok' => true]);

    $args[] = $id;
    q('UPDATE users SET ' . implode(', ', $sets) . ' WHERE id = ?', $args);
    $what = [];
    if (isset($role)) {
        $old = $u['role'] === 'admin' ? 'Super admin' : (q('SELECT name FROM roles WHERE id = ?', [$u['role_id']])->fetchColumn() ?: 'no role');
        $new = $role === 'admin' ? 'Super admin' : q('SELECT name FROM roles WHERE id = ?', [$roleId])->fetchColumn();
        if ($old !== $new) $what[] = "role $old → $new";
    }
    if (isset($active) && $active !== (int) $u['active']) $what[] = $active ? 'reactivated' : 'deactivated';
    if (!empty($in['password'])) $what[] = 'password reset';
    if (isset($email) && $email !== $u['email']) $what[] = "email {$u['email']} → $email";
    if ($what) audit('user.update', "Changed the account of {$u['name']}", implode(', ', $what));

    // Hand a deactivated person's clients to someone else, if asked.
    if (isset($in['reassign_to']) && $in['reassign_to'] !== '' && $in['reassign_to'] !== null) {
        $to = (int) $in['reassign_to'];
        if (!q('SELECT 1 FROM users WHERE id = ? AND active = 1', [$to])->fetch()) json_fail('Choose an active user to take over the clients.', 422);
        q('UPDATE clients SET owner_id = ? WHERE owner_id = ?', [$to, $id]);
        audit('user.update', "Handed the clients of {$u['name']} to " . q('SELECT name FROM users WHERE id = ?', [$to])->fetchColumn());
    }
    json_out(['ok' => true]);
}
