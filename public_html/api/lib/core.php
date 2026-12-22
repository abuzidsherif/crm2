<?php
declare(strict_types=1);

/*
 * Shared helpers for the CRM API: config, database, sessions, auth, JSON I/O.
 */


if (!defined('CRM')) { http_response_code(404); exit; }

require_once __DIR__ . '/bootstrap.php';

$configFile = find_config();
if ($configFile === null) {
    json_fail('The CRM is not set up yet. Open setup.php in your browser first.', 503);
}
$CONFIG = require $configFile;

function cfg(string $key, $default = null)
{
    global $CONFIG;
    return $CONFIG[$key] ?? $default;
}

function db(): PDO
{
    static $pdo = null;
    if ($pdo === null) {
        $dsn = sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4',
            cfg('db_host', 'localhost'), (int) cfg('db_port', 3306), cfg('db_name'));
        try {
            $pdo = new PDO($dsn, cfg('db_user'), cfg('db_pass'), [
                PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                PDO::ATTR_EMULATE_PREPARES   => false,
            ]);
        } catch (PDOException $e) {
            json_fail('Could not connect to the database.', 500);
        }
        // Bring the database up to date after a code update (fast no-op when nothing is new).
        run_migrations($pdo);
    }
    return $pdo;
}

function q(string $sql, array $params = []): PDOStatement
{
    $st = db()->prepare($sql);
    $st->execute($params);
    return $st;
}

/* ---------- JSON I/O ---------- */

function json_out($data, int $code = 200): void
{
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

function json_fail(string $message, int $code = 400): void
{
    json_out(['error' => $message], $code);
}

function body(): array
{
    static $data = null;
    if ($data === null) {
        $raw = file_get_contents('php://input');
        $data = $raw ? json_decode($raw, true) : [];
        if (!is_array($data)) json_fail('Invalid request body.');
    }
    return $data;
}

/** Trimmed string or null. Fails if required and empty, or longer than $max. */
function str_field(array $in, string $key, string $label, bool $required = false, int $max = 255): ?string
{
    $v = isset($in[$key]) ? trim((string) $in[$key]) : '';
    if ($v === '') {
        if ($required) json_fail("$label is required.", 422);
        return null;
    }
    if (mb_strlen($v) > $max) json_fail("$label is too long (max $max characters).", 422);
    return $v;
}

function money_field(array $in, string $key, string $label, bool $required = true): ?string
{
    if (!isset($in[$key]) || $in[$key] === '' || $in[$key] === null) {
        if ($required) json_fail("$label is required.", 422);
        return null;
    }
    $v = str_replace([',', ' '], '', (string) $in[$key]);
    if (!is_numeric($v) || (float) $v < 0 || (float) $v > 9999999999) json_fail("$label must be a positive number.", 422);
    return number_format((float) $v, 2, '.', '');
}

function date_field(array $in, string $key, string $label, bool $required = false): ?string
{
    $v = isset($in[$key]) ? trim((string) $in[$key]) : '';
    if ($v === '') {
        if ($required) json_fail("$label is required.", 422);
        return null;
    }
    $d = DateTime::createFromFormat('Y-m-d', $v);
    if (!$d || $d->format('Y-m-d') !== $v) json_fail("$label must be a valid date.", 422);
    return $v;
}

function email_field(array $in, string $key, string $label, bool $required = false): ?string
{
    $v = str_field($in, $key, $label, $required, 190);
    if ($v !== null && !filter_var($v, FILTER_VALIDATE_EMAIL)) json_fail("$label is not a valid email address.", 422);
    return $v === null ? null : strtolower($v);
}

/* ---------- Sessions & auth ---------- */

function start_session(): void
{
    $https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https';
    session_name('CRMSESSID');
    session_set_cookie_params([
        'lifetime' => 0,
        'path'     => '/',
        'secure'   => $https,
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
    session_start();

    // Expire idle sessions.
    $idle = (int) cfg('session_idle_minutes', 480) * 60;
    if (isset($_SESSION['seen']) && time() - $_SESSION['seen'] > $idle) {
        $_SESSION = [];
        session_regenerate_id(true);
    }
    $_SESSION['seen'] = time();
    if (empty($_SESSION['csrf'])) $_SESSION['csrf'] = bin2hex(random_bytes(32));
}

function csrf_check(): void
{
    $method = $_SERVER['REQUEST_METHOD'];
    if (in_array($method, ['GET', 'HEAD', 'OPTIONS'], true)) return;
    $sent = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
    if (!is_string($sent) || !hash_equals($_SESSION['csrf'] ?? '', $sent)) {
        json_fail('Your session has expired. Please reload the page.', 419);
    }
}

/** The signed-in user, re-read from the database on every request so role and deactivation apply at once. */
function current_user(): ?array
{
    static $user = false;
    if ($user !== false) return $user;
    $user = null;
    if (!empty($_SESSION['uid'])) {
        $u = q('SELECT u.id, u.name, u.email, u.role, u.role_id, u.active, u.notify_email, r.name AS role_name FROM users u LEFT JOIN roles r ON r.id = u.role_id WHERE u.id = ?', [$_SESSION['uid']])->fetch();
        if ($u && (int) $u['active'] === 1) {
            $u['id'] = (int) $u['id'];
            $u['role_id'] = $u['role_id'] !== null ? (int) $u['role_id'] : null;
            if ($u['role'] === 'admin') $u['role_name'] = 'Super admin';
            unset($u['active']);
            $user = $u;
        } else {
            unset($_SESSION['uid']);
        }
    }
    return $user;
}

function require_login(): array
{
    $u = current_user();
    if (!$u) json_fail('Please sign in.', 401);
    return $u;
}

function require_admin(): array
{
    $u = require_login();
    if ($u['role'] !== 'admin') json_fail('Only the super admin can do this.', 403);
    return $u;
}

function is_admin(): bool
{
    $u = current_user();
    return $u && $u['role'] === 'admin';
}

/** Whether the current user may see every client, or only the ones they own. */
/** Permissions given by the user's role (see lib/roles.php). Super admins can do everything. */
function can(string $perm): bool
{
    $u = current_user();
    if (!$u) return false;
    if ($u['role'] === 'admin') return true;
    return legacy_can($perm);
}

function require_perm(string $perm): array
{
    $u = require_login();
    if (!can($perm)) json_fail('You do not have permission to do this. Ask an admin to give your role access.', 403);
    return $u;
}

function sees_all(): bool
{
    return is_admin() || (bool) cfg('sales_see_all_clients', false) || perm('clients', 'view') === 'all';
}

/** Which clients someone may see (or change), as SQL on the clients alias $c. */
function client_scope_sql(string $c = 'c', bool $forWrite = false): string
{
    if (!$forWrite && sees_all()) return '1 = 1';
    $scope = perm('clients', $forWrite ? 'edit' : 'view');
    return '(' . scope_sql($scope, ["$c.owner_id", "$c.created_by"]) . ' OR ' . shared_sql('client', "$c.id", $forWrite) . ')';
}

/** May change any client, quote and project, not only their own. */
function edits_all(): bool
{
    return is_admin() || perm('clients', 'edit') === 'all';
}

/**
 * Load a client the current user is allowed to see, or fail with 404.
 * $forWrite: salespeople may only change clients they own, even when they can see all.
 */
function visible_client(int $id, bool $forWrite = false): array
{
    $c = q('SELECT * FROM clients WHERE id = ?', [$id])->fetch();
    if (!$c) json_fail('Client not found.', 404);
    $people = [$c['owner_id'], $c['created_by']];
    $ok = $forWrite ? in_scope(perm('clients', 'edit'), $people) : (sees_all() || in_scope(perm('clients', 'view'), $people));
    if (!$ok && !share_ok('client', $id, $forWrite)) json_fail('Client not found.', 404);
    return $c;
}
