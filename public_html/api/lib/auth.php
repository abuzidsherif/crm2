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

    // Remember the site's address from an admin's sign-in, for links in emails (password reset, vendor portal).
    if ($u['role'] === 'admin' && conn('site_url') === '') {
        $https = ($_SERVER['HTTPS'] ?? '') === 'on' || ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https';
        $dir = rtrim(str_replace('\\', '/', dirname(dirname($_SERVER['SCRIPT_NAME'] ?? '/api/index.php'))), '/');
        $host = preg_replace('/[^A-Za-z0-9.\-:\[\]]/', '', (string) ($_SERVER['HTTP_HOST'] ?? ''));
        if ($host !== '') q("INSERT INTO settings (k, v) VALUES ('site_url', ?) ON DUPLICATE KEY UPDATE v = VALUES(v)", [($https ? 'https' : 'http') . '://' . $host . $dir]);
    }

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

/* ---------- Forgot password: a one-hour link sent by email ---------- */

/** The site address for links in emails. Never taken from an unauthenticated request (a forged Host header could point it elsewhere). */
function reset_base_url(): string
{
    $set = rtrim(conn('site_url', ''), '/');
    return $set === '' ? '' : $set . '/';
}

function auth_forgot(): void
{
    $in = body();
    $email = strtolower(trim((string) ($in['email'] ?? '')));
    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) json_fail('Enter the email you sign in with.', 422);
    if (!email_ready() || reset_base_url() === '') {
        json_fail('Password reset by email is not set up yet. Ask your administrator to reset your password under Team.', 503);
    }
    $done = ['ok' => true, 'message' => 'If that email belongs to an active account, a reset link is on its way. It works for one hour.'];
    q('DELETE FROM password_resets WHERE created_at < (NOW() - INTERVAL 7 DAY)');
    // At most 5 requests an hour from one address, and 3 an hour for one email.
    $byIp = (int) q('SELECT COUNT(*) FROM password_resets WHERE ip = ? AND created_at > (NOW() - INTERVAL 1 HOUR)', [client_ip()])->fetchColumn();
    $byEmail = (int) q('SELECT COUNT(*) FROM password_resets WHERE email = ? AND created_at > (NOW() - INTERVAL 1 HOUR)', [$email])->fetchColumn();
    if ($byIp >= 5) json_fail('Too many reset requests. Please wait an hour and try again.', 429);
    $u = q('SELECT id, name, email, active FROM users WHERE email = ?', [$email])->fetch();
    if (!$u || (int) $u['active'] !== 1 || $byEmail >= 3) {
        q('INSERT INTO password_resets (email, ip) VALUES (?, ?)', [$email, client_ip()]);
        json_out($done);   // same answer whether or not the account exists
    }
    $token = bin2hex(random_bytes(32));
    q('UPDATE password_resets SET expires_at = NOW() WHERE user_id = ? AND used_at IS NULL AND expires_at > NOW()', [$u['id']]);   // older links stop working
    q('INSERT INTO password_resets (user_id, email, token_hash, ip, expires_at) VALUES (?, ?, ?, ?, NOW() + INTERVAL 1 HOUR)',
      [$u['id'], $email, hash('sha256', $token), client_ip()]);
    $link = reset_base_url() . '#/reset/' . $token;
    $company = (string) cfg('company_name', 'CRM');
    $h = fn($s) => htmlspecialchars($s, ENT_QUOTES);
    try {
        ses_send(['from' => conn('email_from'), 'from_name' => conn('email_from_name', $company), 'to' => [$u['email']],
            'subject' => "Reset your $company CRM password",
            'html' => '<p>Hello ' . $h($u['name']) . ',</p><p>Someone asked to reset the password for your ' . $h($company) . ' CRM account. '
                    . 'If it was you, choose a new password here:</p><p><a href="' . $h($link) . '">Choose a new password</a></p>'
                    . '<p>The link works once, for one hour. If you did not ask for this, ignore this email; your password stays the same.</p>']);
    } catch (Throwable $e) {
        error_log('Password reset email failed: ' . $e->getMessage());
        json_fail('The reset email could not be sent. Ask your administrator to reset your password under Team.', 502);
    }
    audit_as((int) $u['id'], 'password.reset_requested', 'Asked for a password reset link');
    json_out($done);
}

function reset_row(string $token): array
{
    if (!preg_match('/^[a-f0-9]{64}$/', $token)) json_fail('This reset link is not valid. Ask for a new one.', 404);
    $r = q('SELECT r.*, u.name, u.active FROM password_resets r JOIN users u ON u.id = r.user_id
             WHERE r.token_hash = ? AND r.used_at IS NULL AND r.expires_at > NOW()', [hash('sha256', $token)])->fetch();
    if (!$r || (int) $r['active'] !== 1) json_fail('This reset link has expired or was already used. Ask for a new one.', 404);
    return $r;
}

function auth_reset_check(): void
{
    $r = reset_row((string) ($_GET['token'] ?? ''));
    json_out(['ok' => true, 'name' => $r['name'], 'email' => $r['email']]);
}

function auth_reset(): void
{
    $in = body();
    $r = reset_row((string) ($in['token'] ?? ''));
    $pass = validate_password($in['password'] ?? null);
    q('UPDATE users SET password_hash = ? WHERE id = ?', [password_hash($pass, PASSWORD_DEFAULT), $r['user_id']]);
    q('UPDATE password_resets SET used_at = NOW() WHERE id = ?', [$r['id']]);
    q('UPDATE password_resets SET expires_at = NOW() WHERE user_id = ? AND used_at IS NULL', [$r['user_id']]);
    q('DELETE FROM login_attempts WHERE email = ?', [$r['email']]);
    audit_as((int) $r['user_id'], 'password.reset', 'Reset their password from an email link');
    json_out(['ok' => true]);
}

function audit_as(int $userId, string $action, string $subject): void
{
    q('INSERT INTO audit_log (user_id, action, subject, ip) VALUES (?, ?, ?, ?)', [$userId, $action, $subject, client_ip()]);
}
