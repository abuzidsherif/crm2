<?php
declare(strict_types=1);

if (!defined('CRM')) { http_response_code(404); exit; }

function client_ip(): string
{
    return substr($_SERVER['REMOTE_ADDR'] ?? 'unknown', 0, 45);
}

function auth_login(): void
{
    $in = body();
    $email = strtolower(trim((string) ($in['email'] ?? '')));
    $pass  = (string) ($in['password'] ?? '');
    if ($email === '' || $pass === '') json_fail('Enter your email and password.', 422);

    // Throttle: at most 8 failed attempts per IP or per email in 15 minutes.
    q('DELETE FROM login_attempts WHERE created_at < (NOW() - INTERVAL 1 DAY)');
    $recent = (int) q(
        'SELECT COUNT(*) FROM login_attempts WHERE (ip = ? OR email = ?) AND created_at > (NOW() - INTERVAL 15 MINUTE)',
        [client_ip(), $email]
    )->fetchColumn();
    if ($recent >= 8) json_fail('Too many failed attempts. Please wait 15 minutes and try again.', 429);

    $u = q('SELECT * FROM users WHERE email = ?', [$email])->fetch();
    // Always run a hash check so response time does not reveal whether the email exists.
    $hash = $u['password_hash'] ?? password_hash(random_bytes(16), PASSWORD_DEFAULT);
    $ok = password_verify($pass, $hash);

    if (!$u || !$ok || (int) $u['active'] !== 1) {
        q('INSERT INTO login_attempts (ip, email) VALUES (?, ?)', [client_ip(), $email]);
        json_fail($u && $ok ? 'This account has been deactivated. Contact your administrator.' : 'Wrong email or password.', 401);
    }

    if (password_needs_rehash($u['password_hash'], PASSWORD_DEFAULT)) {
        q('UPDATE users SET password_hash = ? WHERE id = ?', [password_hash($pass, PASSWORD_DEFAULT), $u['id']]);
    }
    q('DELETE FROM login_attempts WHERE email = ?', [$email]);
    q('UPDATE users SET last_login_at = NOW() WHERE id = ?', [$u['id']]);
    q('INSERT INTO audit_log (user_id, action, subject, ip) VALUES (?, "login", ?, ?)', [$u['id'], 'Signed in', substr((string) ($_SERVER['REMOTE_ADDR'] ?? ''), 0, 45)]);

    session_regenerate_id(true);
    $_SESSION['uid']  = (int) $u['id'];
    $_SESSION['csrf'] = bin2hex(random_bytes(32));
    auth_me();
}

function auth_logout(): void
{
    $_SESSION = [];
    session_regenerate_id(true);
    $_SESSION['csrf'] = bin2hex(random_bytes(32));
    json_out(['ok' => true, 'csrf' => $_SESSION['csrf']]);
}

function auth_me(): void
{
    json_out([
        'user'     => current_user() ? current_user() + ['perms' => user_perms(), 'access' => my_access(), 'team' => team_ids()] : null,
        'csrf'     => $_SESSION['csrf'],
        'currency' => cfg('currency', 'USD'),
        'company'  => cfg('company_name', 'CRM'),
        'salesSeeAll' => (bool) cfg('sales_see_all_clients', false),
        'sampleData' => current_user() && is_admin() && q('SELECT 1 FROM clients WHERE is_sample = 1 UNION ALL SELECT 1 FROM vendors WHERE is_sample = 1 UNION ALL SELECT 1 FROM employees WHERE is_sample = 1 LIMIT 1')->fetch() !== false,
    ]);
}

function validate_password(?string $p): string
{
    $p = (string) $p;
    if (strlen($p) < 10) json_fail('Password must be at least 10 characters.', 422);
    if (strlen($p) > 200) json_fail('Password is too long.', 422);
    return $p;
}

function auth_change_password(): void
{
    $u  = require_login();
    $in = body();
    $row = q('SELECT password_hash FROM users WHERE id = ?', [$u['id']])->fetch();
    if (!password_verify((string) ($in['current'] ?? ''), $row['password_hash'])) {
        json_fail('Your current password is wrong.', 422);
    }
    $new = validate_password($in['new'] ?? '');
    q('UPDATE users SET password_hash = ? WHERE id = ?', [password_hash($new, PASSWORD_DEFAULT), $u['id']]);
    json_out(['ok' => true]);
}
