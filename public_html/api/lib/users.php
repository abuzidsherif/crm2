<?php
declare(strict_types=1);

if (!defined('CRM')) { http_response_code(404); exit; }

/* Only the super admin manages accounts. Accounts are deactivated, never deleted, so history keeps its names. */

function users_list(): void
{
    $u = require_login();
    if ($u['role'] !== 'admin') {
        // Salespeople get a minimal list, only to show names.
        json_out(q('SELECT id, name FROM users WHERE active = 1 ORDER BY name')->fetchAll());
    }
    $rows = q(
        'SELECT u.id, u.name, u.email, u.role, u.active, u.created_at, u.last_login_at,
                (SELECT COUNT(*) FROM clients c WHERE c.owner_id = u.id) AS clients,
                (SELECT COUNT(*) FROM quotes d JOIN clients c ON c.id = d.client_id
                  WHERE c.owner_id = u.id AND d.status IN ("draft","sent","negotiation")) AS open_quotes
           FROM users u ORDER BY u.active DESC, u.role, u.name'
    )->fetchAll();
    json_out($rows);
}

function users_create(): void
{
    require_admin();
    $in    = body();
    $name  = str_field($in, 'name', 'Name', true, 120);
    $email = email_field($in, 'email', 'Email', true);
    $role  = ($in['role'] ?? 'sales') === 'admin' ? 'admin' : 'sales';
    $pass  = validate_password($in['password'] ?? '');

    if (q('SELECT 1 FROM users WHERE email = ?', [$email])->fetch()) json_fail('An account with this email already exists.', 422);
    q('INSERT INTO users (name, email, role, password_hash) VALUES (?, ?, ?, ?)',
        [$name, $email, $role, password_hash($pass, PASSWORD_DEFAULT)]);
    json_out(['id' => (int) db()->lastInsertId()], 201);
}

function users_update(int $id): void
{
    $me = require_admin();
    $in = body();
    $u  = q('SELECT * FROM users WHERE id = ?', [$id])->fetch();
    if (!$u) json_fail('User not found.', 404);

    $sets = [];
    $args = [];
    if (array_key_exists('name', $in))  { $sets[] = 'name = ?';  $args[] = str_field($in, 'name', 'Name', true, 120); }
    if (array_key_exists('email', $in)) {
        $email = email_field($in, 'email', 'Email', true);
        if (q('SELECT 1 FROM users WHERE email = ? AND id <> ?', [$email, $id])->fetch()) json_fail('An account with this email already exists.', 422);
        $sets[] = 'email = ?'; $args[] = $email;
    }
    if (array_key_exists('role', $in)) {
        $role = $in['role'] === 'admin' ? 'admin' : 'sales';
        if ($id === $me['id'] && $role !== 'admin') json_fail("You can't remove your own admin rights.", 422);
        $sets[] = 'role = ?'; $args[] = $role;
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

    // Hand a deactivated person's clients to someone else, if asked.
    if (isset($in['reassign_to']) && $in['reassign_to'] !== '' && $in['reassign_to'] !== null) {
        $to = (int) $in['reassign_to'];
        if (!q('SELECT 1 FROM users WHERE id = ? AND active = 1', [$to])->fetch()) json_fail('Choose an active user to take over the clients.', 422);
        q('UPDATE clients SET owner_id = ? WHERE owner_id = ?', [$to, $id]);
    }
    json_out(['ok' => true]);
}
