<?php
declare(strict_types=1);

if (!defined('CRM')) { http_response_code(404); exit; }

/*
 * Roles and permissions, built like the old system: for each module a role can create,
 * view, edit and delete records, and some modules have extra rights (deliver tasks,
 * approve expenses, payroll…). Improved with scopes, as in Salesforce, Zoho and Odoo:
 *   none  nothing          own   records they own, created or are assigned to
 *   team  own + the records of people they supervise (HR → employee → supervisors)
 *   all   every record
 * Records can also be shared with named people (view or edit). The Super admin can do
 * everything. Every change to roles, accounts, sharing and settings is written to an audit log.
 */

const SCOPES = ['none', 'own', 'team', 'all'];

/* module => [label, actions, extra rights, who "own" means] */
const MODULES = [
    'clients'         => ['Clients & leads', ['view', 'create', 'edit', 'delete', 'export'], [], 'they own'],
    'quotes'          => ['Quotes', ['view', 'create', 'edit', 'delete', 'export'], [], 'for clients they own, or that they made'],
    'projects'        => ['Projects', ['view', 'create', 'edit', 'delete', 'export'], [], 'for their clients, that they manage or made, or where they have a task'],
    'tasks'           => ['Tasks', ['view', 'create', 'edit', 'delete', 'export'], ['deliver' => 'Mark tasks delivered or done'], 'assigned to them, on their projects, or that they made'],
    'vendors'         => ['Vendors', ['view', 'create', 'edit', 'delete', 'export'], ['payment' => 'See and edit vendor bank and payment details'], 'that they added'],
    'invoices'        => ['Client invoices', ['view', 'create', 'edit', 'delete', 'export'], [], 'for their clients, or that they made'],
    'vendor_invoices' => ['Vendor invoices', ['view', 'create', 'edit', 'delete', 'export'], [], 'that they recorded'],
    'cases'           => ['Cases', ['view', 'create', 'edit', 'delete', 'export'], [], 'assigned to them, that they opened, or for their clients'],
    'activities'      => ['Activities & follow-ups', ['view', 'create', 'edit', 'delete', 'export'], [], 'that they logged or are assigned'],
    'documents'       => ['Documents', ['create', 'delete'], [], 'that they uploaded'],
    'expenses'        => ['Expenses', ['view', 'create', 'edit', 'delete', 'export'], ['approve' => 'Approve, reject and pay expenses'], 'their own'],
    'employees'       => ['Employees & HR', ['view', 'create', 'edit', 'delete', 'export'], ['attendance' => 'Record attendance for the people they can see', 'payroll' => 'Salaries and payslips'], 'their own record'],
    'reports'         => ['Dashboard & reports', ['view', 'export'], [], 'their own figures'],
];

/* Rights that are not about one module. */
const GLOBAL_FLAGS = [
    'lists'        => 'Edit the lists (lead sources, services, languages, TM schemes…)',
    'company_docs' => 'Add and remove company documents',
    'team'         => 'Add team members, reset passwords, deactivate accounts',
    'settings'     => 'Settings: company details, email, file storage, roles',
    'audit'        => 'See the audit log',
];

/* Older permission names, still used in places, mapped onto the matrix. */
const LEGACY_PERMS = [
    'clients.view_all' => ['clients', 'view', 'all'],
    'clients.edit_all' => ['clients', 'edit', 'all'],
    'projects.all'     => ['projects', 'edit', 'all'],
    'vendors.manage'   => ['vendors', 'edit', 'all'],
    'vendor_invoices'  => ['vendor_invoices', 'view', 'all'],
    'invoices.all'     => ['invoices', 'view', 'all'],
    'expenses.approve' => ['expenses', 'approve', 1],
    'reports'          => ['reports', 'view', 'all'],
    'cases.all'        => ['cases', 'view', 'all'],
    'hr'               => ['employees', 'edit', 'all'],
    'payroll'          => ['employees', 'payroll', 1],
    'attendance'       => ['employees', 'attendance', 1],
];

/* What someone with no role (or a role from before roles existed) can do: the old "Sales". */
const DEFAULT_MATRIX = [
    'clients' => ['view' => 'own', 'create' => 1, 'edit' => 'own', 'delete' => 'own', 'export' => 1],
    'quotes' => ['view' => 'own', 'create' => 1, 'edit' => 'own', 'delete' => 'own', 'export' => 1],
    'projects' => ['view' => 'own', 'create' => 1, 'edit' => 'own', 'export' => 1],
    'tasks' => ['view' => 'own', 'create' => 1, 'edit' => 'own', 'delete' => 'own', 'export' => 1, 'deliver' => 1],
    'vendors' => ['view' => 'all', 'create' => 1, 'edit' => 'own'],
    'invoices' => ['view' => 'own', 'create' => 1, 'edit' => 'own', 'export' => 1],
    'cases' => ['view' => 'own', 'create' => 1, 'edit' => 'own', 'delete' => 'own'],
    'activities' => ['view' => 'own', 'create' => 1, 'edit' => 'own', 'delete' => 'own'],
    'documents' => ['create' => 1, 'delete' => 'own'],
    'expenses' => ['view' => 'own', 'create' => 1, 'edit' => 'own', 'delete' => 'own'],
    'employees' => ['view' => 'own'],
    'reports' => ['view' => 'own'],
];

function scope_rank(?string $s): int { return array_search($s, SCOPES, true) ?: 0; }
function scope_max(string ...$s): string { $r = 0; foreach ($s as $x) $r = max($r, scope_rank($x)); return SCOPES[$r]; }

/** A full matrix (every module, action and flag present) from whatever a role has stored. */
function matrix_normalize($raw): array
{
    $raw = is_string($raw) ? json_decode($raw, true) : $raw;
    $m = []; $flags = [];
    if (is_array($raw) && array_is_list($raw)) {
        // Roles saved before the matrix: a list of permission names on top of the Sales defaults.
        $m = DEFAULT_MATRIX;
        $set = function (array $mods, array $vals) use (&$m) { foreach ($mods as $mod) foreach ($vals as $a => $v) $m[$mod][$a] = $v; };
        foreach ($raw as $p) {
            if (isset(GLOBAL_FLAGS[$p])) { $flags[] = $p; continue; }
            switch ($p) {
                case 'clients.view_all': $set(['clients', 'quotes', 'projects', 'tasks', 'invoices'], ['view' => 'all']); break;
                case 'clients.edit_all': $set(['clients', 'quotes', 'projects', 'tasks', 'invoices'], ['view' => 'all', 'edit' => 'all']); break;
                case 'projects.all':     $set(['projects', 'tasks'], ['view' => 'all', 'edit' => 'all', 'delete' => 'all', 'create' => 1]); break;
                case 'vendors.manage':   $set(['vendors'], ['view' => 'all', 'create' => 1, 'edit' => 'all', 'delete' => 'all']); break;
                case 'vendor_invoices':  $set(['vendor_invoices'], ['view' => 'all', 'create' => 1, 'edit' => 'all', 'delete' => 'all', 'export' => 1]); $m['vendors']['payment'] = 1; break;
                case 'invoices.all':     $set(['invoices'], ['view' => 'all', 'edit' => 'all', 'create' => 1, 'export' => 1]); break;
                case 'expenses.approve': $set(['expenses'], ['view' => 'all', 'edit' => 'all', 'approve' => 1, 'export' => 1]); break;
                case 'reports':          $set(['reports'], ['view' => 'all', 'export' => 1]); break;
                case 'cases.all':        $set(['cases'], ['view' => 'all', 'edit' => 'all', 'delete' => 'all', 'export' => 1]); break;
                case 'hr':               $set(['employees'], ['view' => 'all', 'create' => 1, 'edit' => 'all', 'delete' => 'all', 'export' => 1, 'attendance' => 1, 'payroll' => 1]); break;
            }
        }
    } elseif (is_array($raw)) {
        $m = is_array($raw['m'] ?? null) ? $raw['m'] : [];
        $flags = is_array($raw['f'] ?? null) ? $raw['f'] : [];
    }
    $out = [];
    foreach (MODULES as $mod => [$label, $actions, $extra]) {
        $row = [];
        foreach ($actions as $a) {
            $v = $m[$mod][$a] ?? null;
            $row[$a] = in_array($a, ['create', 'export'], true) ? (int) !empty($v) : (in_array($v, SCOPES, true) ? $v : 'none');
        }
        foreach ($extra as $f => $_) $row[$f] = (int) !empty($m[$mod][$f]);
        // You cannot change or delete what you cannot see.
        if (isset($row['view'])) $row['view'] = scope_max($row['view'], $row['edit'] ?? 'none', $row['delete'] ?? 'none');
        $out[$mod] = $row;
    }
    return ['m' => $out, 'f' => array_values(array_intersect(array_keys(GLOBAL_FLAGS), $flags))];
}

function admin_matrix(): array
{
    $m = [];
    foreach (MODULES as $mod => [$l, $actions, $extra]) {
        foreach ($actions as $a) $m[$mod][$a] = in_array($a, ['create', 'export'], true) ? 1 : 'all';
        foreach ($extra as $f => $_) $m[$mod][$f] = 1;
    }
    return ['m' => $m, 'f' => array_keys(GLOBAL_FLAGS)];
}

/** The signed-in person's rights. */
function my_access(): array
{
    static $cache = null;
    if ($cache !== null) return $cache;
    $u = current_user();
    if (!$u) return ['m' => [], 'f' => []];
    if ($u['role'] === 'admin') return $cache = admin_matrix();
    $raw = !empty($u['role_id']) ? q('SELECT perms FROM roles WHERE id = ?', [$u['role_id']])->fetchColumn() : false;
    return $cache = matrix_normalize($raw === false ? ['m' => DEFAULT_MATRIX] : $raw);
}

/** perm('quotes', 'edit') → 'none' | 'own' | 'team' | 'all';  perm('tasks', 'deliver') → true/false. */
function perm(string $module, string $action)
{
    $v = my_access()['m'][$module][$action] ?? null;
    if (in_array($action, ['view', 'edit', 'delete'], true)) return is_string($v) ? $v : 'none';
    return !empty($v);
}

function has_flag(string $f): bool { return is_admin() || in_array($f, my_access()['f'], true); }

/** Legacy names: lib code still asks can('projects.all') etc. */
function legacy_can(string $p): bool
{
    if (isset(GLOBAL_FLAGS[$p])) return has_flag($p);
    if (!isset(LEGACY_PERMS[$p])) return false;
    [$mod, $a, $want] = LEGACY_PERMS[$p];
    $v = perm($mod, $a);
    return is_string($want) ? scope_rank($v) >= scope_rank($want) : (bool) $v;
}

function user_perms(): array
{
    $out = [];
    foreach (array_merge(array_keys(LEGACY_PERMS), array_keys(GLOBAL_FLAGS)) as $p) if (legacy_can($p)) $out[] = $p;
    return $out;
}

function require_create(string $module): array
{
    $u = require_login();
    if (!perm($module, 'create')) json_fail('Your role cannot add ' . strtolower(MODULES[$module][0]) . '. Ask an admin to give your role access.', 403);
    return $u;
}

/** Me, plus everyone I supervise directly or through others (from HR's supervisor links). */
function team_ids(): array
{
    static $cache = null;
    if ($cache !== null) return $cache;
    $me = (int) (current_user()['id'] ?? 0);
    $ids = [$me => true];
    $emp = q('SELECT id FROM employees WHERE user_id = ?', [$me])->fetchColumn();
    if ($emp) {
        $links = q('SELECT es.supervisor_id, es.employee_id, e.user_id FROM employee_supervisors es JOIN employees e ON e.id = es.employee_id')->fetchAll();
        $seen = [(int) $emp => true];
        $todo = [(int) $emp];
        while ($todo) {
            $sup = array_pop($todo);
            foreach ($links as $l) {
                if ((int) $l['supervisor_id'] !== $sup || isset($seen[(int) $l['employee_id']])) continue;
                $seen[(int) $l['employee_id']] = true;
                $todo[] = (int) $l['employee_id'];
                if ($l['user_id']) $ids[(int) $l['user_id']] = true;
            }
        }
    }
    return $cache = array_keys($ids);
}

/** Whether a record whose owners/creators/assignees are $people falls in a scope. */
function in_scope(string $scope, array $people): bool
{
    if ($scope === 'all') return true;
    if ($scope === 'none') return false;
    $people = array_map('intval', array_filter($people, fn($x) => $x !== null && $x !== ''));
    $mine = $scope === 'team' ? team_ids() : [(int) current_user()['id']];
    return (bool) array_intersect($people, $mine);
}

/** SQL for the same test. Only integers are inlined, so it is safe to concatenate. */
function scope_sql(string $scope, array $cols): string
{
    if ($scope === 'all') return '1 = 1';
    if ($scope === 'none' || !$cols) return '0 = 1';
    $ids = implode(',', array_map('intval', $scope === 'team' ? team_ids() : [current_user()['id']]));
    return '(' . implode(' OR ', array_map(fn($c) => "$c IN ($ids)", $cols)) . ')';
}

/* ---------- Sharing one record with named people ---------- */

const SHARE_TYPES = ['client' => 'clients', 'quote' => 'quotes', 'project' => 'projects', 'task' => 'project_tasks', 'case' => 'cases', 'invoice' => 'invoices'];

/** Everything shared with me: [type][id] => level. Loaded once per request. */
function my_shares(bool $reload = false): array
{
    static $cache = null;
    if ($cache !== null && !$reload) return $cache;
    $cache = [];
    $u = current_user();
    if (!$u) return $cache;
    foreach (q('SELECT record_type, record_id, level FROM record_shares WHERE user_id = ?', [$u['id']])->fetchAll() as $r) $cache[$r['record_type']][(int) $r['record_id']] = $r['level'];
    return $cache;
}

/** 'view', 'edit' or null. */
function share_level(string $type, int $id): ?string
{
    return my_shares()[$type][$id] ?? null;
}

/** View scope, widened by the company setting that lets everyone see all clients. */
function view_scope(string $module): string
{
    $s = perm($module, 'view');
    if ($s !== 'none' && in_array($module, ['clients', 'quotes', 'projects', 'tasks', 'invoices'], true) && cfg('sales_see_all_clients', false)) return 'all';
    return $s;
}

function share_ok(string $type, int $id, bool $forWrite): bool
{
    $l = share_level($type, $id);
    return $l === 'edit' || ($l === 'view' && !$forWrite);
}

function shared_sql(string $type, string $idCol, bool $forWrite = false): string
{
    $me = (int) (current_user()['id'] ?? 0);
    $t = preg_replace('/[^a-z_]/', '', $type);
    return "$idCol IN (SELECT record_id FROM record_shares WHERE record_type = '$t' AND user_id = $me" . ($forWrite ? " AND level = 'edit'" : '') . ')';
}

/** Check the current user may see (or change) the record, then return it. Uses each module's own check. */
function share_target(string $type, int $id, bool $forWrite): array
{
    switch ($type) {
        case 'client':  return visible_client($id, $forWrite);
        case 'quote':   return visible_quote($id, $forWrite);
        case 'project': return visible_project($id, $forWrite);
        case 'task':    $t = visible_task($id); if ($forWrite && !can_edit_task_project($t)) json_fail('Task not found.', 404); return $t;
        case 'case':    $k = visible_case($id); if ($forWrite && !case_can_edit($k)) json_fail('Case not found.', 404); return $k;
        case 'invoice': return visible_invoice($id, $forWrite);
    }
    json_fail('This kind of record cannot be shared.', 422);
}

function shares_list(): void
{
    require_login();
    $type = (string) ($_GET['type'] ?? '');
    $id = (int) ($_GET['id'] ?? 0);
    if (!isset(SHARE_TYPES[$type])) json_fail('This kind of record cannot be shared.', 422);
    share_target($type, $id, false);
    json_out(q('SELECT s.id, s.user_id, s.level, s.created_at, u.name, u.email, b.name AS shared_by_name
                  FROM record_shares s JOIN users u ON u.id = s.user_id LEFT JOIN users b ON b.id = s.shared_by
                 WHERE s.record_type = ? AND s.record_id = ? ORDER BY u.name', [$type, $id])->fetchAll());
}

function shares_create(): void
{
    $u = require_login();
    $in = body();
    $type = (string) ($in['type'] ?? '');
    $id = (int) ($in['id'] ?? 0);
    if (!isset(SHARE_TYPES[$type])) json_fail('This kind of record cannot be shared.', 422);
    $rec = share_target($type, $id, true);       // only people who can change a record can share it
    $level = ($in['level'] ?? 'view') === 'edit' ? 'edit' : 'view';
    $to = (int) ($in['user_id'] ?? 0);
    $who = q('SELECT id, name FROM users WHERE id = ? AND active = 1', [$to])->fetch();
    if (!$who) json_fail('Choose an active team member.', 422);
    if ($to === $u['id']) json_fail('You already have access.', 422);
    q('INSERT INTO record_shares (record_type, record_id, user_id, level, shared_by) VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE level = VALUES(level), shared_by = VALUES(shared_by)', [$type, $id, $to, $level, $u['id']]);
    $name = $rec['name'] ?? $rec['title'] ?? $rec['quote_no'] ?? $rec['invoice_no'] ?? ('#' . $id);
    $links = ['client' => '#/clients/', 'quote' => '#/quotes/', 'project' => '#/projects/', 'task' => '#/tasks/', 'case' => '#/cases/', 'invoice' => '#/invoices/'];
    notify($to, "{$u['name']} shared a $type with you: $name" . ($level === 'edit' ? ' (can edit)' : ''), $links[$type] . $id);
    audit('share', "Shared $type #$id ($name) with {$who['name']}", ['level' => $level]);
    json_out(['ok' => true], 201);
}

function shares_delete(int $shareId): void
{
    $u = require_login();
    $s = q('SELECT s.*, u.name FROM record_shares s JOIN users u ON u.id = s.user_id WHERE s.id = ?', [$shareId])->fetch();
    if (!$s) json_fail('Not found.', 404);
    // The person it was shared with may remove themselves; otherwise you need edit access.
    if ((int) $s['user_id'] !== $u['id']) share_target($s['record_type'], (int) $s['record_id'], true);
    q('DELETE FROM record_shares WHERE id = ?', [$shareId]);
    audit('unshare', "Stopped sharing {$s['record_type']} #{$s['record_id']} with {$s['name']}");
    json_out(['ok' => true]);
}

/* ---------- Audit log ---------- */

function audit(string $action, string $subject, $detail = null): void
{
    q('INSERT INTO audit_log (user_id, action, subject, detail, ip) VALUES (?, ?, ?, ?, ?)',
      [current_user()['id'] ?? null, $action, mb_substr($subject, 0, 250),
       $detail === null ? null : (is_string($detail) ? $detail : json_encode($detail, JSON_UNESCAPED_UNICODE)),
       substr((string) ($_SERVER['REMOTE_ADDR'] ?? ''), 0, 45)]);
}

function audit_list(): void
{
    require_login();
    if (!has_flag('audit') && !has_flag('settings')) json_fail('You do not have permission to see the audit log.', 403);
    $where = []; $args = [];
    if (!empty($_GET['action'])) { $where[] = 'a.action = ?'; $args[] = (string) $_GET['action']; }
    if (!empty($_GET['user']) && ctype_digit((string) $_GET['user'])) { $where[] = 'a.user_id = ?'; $args[] = (int) $_GET['user']; }
    if (($s = trim((string) ($_GET['q'] ?? ''))) !== '') { $where[] = '(a.subject LIKE ? OR a.detail LIKE ?)'; array_push($args, "%$s%", "%$s%"); }
    $rows = q('SELECT a.*, u.name AS user_name FROM audit_log a LEFT JOIN users u ON u.id = a.user_id'
              . ($where ? ' WHERE ' . implode(' AND ', $where) : '') . ' ORDER BY a.id DESC LIMIT 500', $args)->fetchAll();
    $actions = q('SELECT DISTINCT action FROM audit_log ORDER BY action')->fetchAll(PDO::FETCH_COLUMN);
    json_out(['items' => $rows, 'actions' => $actions]);
}

/* ---------- Roles ---------- */

function roles_list(): void
{
    require_login();
    $rows = q('SELECT r.*, (SELECT COUNT(*) FROM users u WHERE u.role_id = r.id AND u.role <> "admin" AND u.active = 1) AS members,
                      (SELECT GROUP_CONCAT(u.name ORDER BY u.name SEPARATOR ", ") FROM users u WHERE u.role_id = r.id AND u.role <> "admin" AND u.active = 1) AS member_names
                 FROM roles r ORDER BY r.name')->fetchAll();
    foreach ($rows as &$r) $r['perms'] = matrix_normalize($r['perms']);
    unset($r);
    $modules = [];
    foreach (MODULES as $k => [$label, $actions, $extra, $own]) $modules[] = ['id' => $k, 'label' => $label, 'actions' => $actions, 'extra' => $extra, 'own' => $own];
    json_out(['roles' => $rows, 'modules' => $modules, 'flags' => GLOBAL_FLAGS, 'scopes' => SCOPES]);
}

function role_input(?int $id): array
{
    $in = body();
    $name = str_field($in, 'name', 'Role name', true, 80);
    if (q('SELECT 1 FROM roles WHERE name = ? AND id <> ?', [$name, $id ?? 0])->fetch()) json_fail('A role with this name already exists.', 422);
    return [$name, str_field($in, 'description', 'Description', false, 300), json_encode(matrix_normalize($in['perms'] ?? []))];
}

/** A readable list of what changed between two matrices, for the audit log. */
function matrix_diff(array $a, array $b): array
{
    $out = [];
    foreach ($b['m'] as $mod => $row) foreach ($row as $k => $v) {
        $old = $a['m'][$mod][$k] ?? null;
        if ($old !== $v) $out[] = MODULES[$mod][0] . " $k: " . json_encode($old) . ' → ' . json_encode($v);
    }
    foreach (array_diff($b['f'], $a['f']) as $f) $out[] = "+ $f";
    foreach (array_diff($a['f'], $b['f']) as $f) $out[] = "− $f";
    return $out;
}

function roles_create(): void
{
    require_perm('settings');
    $v = role_input(null);
    q('INSERT INTO roles (name, description, perms) VALUES (?, ?, ?)', $v);
    $id = (int) db()->lastInsertId();
    audit('role.create', "Created the role {$v[0]}");
    json_out(['id' => $id], 201);
}

function roles_update(int $id): void
{
    require_perm('settings');
    $old = q('SELECT * FROM roles WHERE id = ?', [$id])->fetch();
    if (!$old) json_fail('Role not found.', 404);
    $v = role_input($id);
    q('UPDATE roles SET name = ?, description = ?, perms = ? WHERE id = ?', [...$v, $id]);
    $diff = matrix_diff(matrix_normalize($old['perms']), json_decode($v[2], true));
    if ($old['name'] !== $v[0]) array_unshift($diff, "name: {$old['name']} → {$v[0]}");
    if ($diff) audit('role.update', "Changed the role {$v[0]}", implode("\n", $diff));
    json_out(['ok' => true]);
}

function roles_copy(int $id): void
{
    require_perm('settings');
    $r = q('SELECT * FROM roles WHERE id = ?', [$id])->fetch();
    if (!$r) json_fail('Role not found.', 404);
    $name = $r['name'] . ' (copy)';
    for ($i = 2; q('SELECT 1 FROM roles WHERE name = ?', [$name])->fetch(); $i++) $name = $r['name'] . " (copy $i)";
    q('INSERT INTO roles (name, description, perms) VALUES (?, ?, ?)', [$name, $r['description'], json_encode(matrix_normalize($r['perms']))]);
    $new = (int) db()->lastInsertId();
    audit('role.create', "Created the role $name as a copy of {$r['name']}");
    json_out(['id' => $new], 201);
}

function roles_delete(int $id): void
{
    require_perm('settings');
    $r = q('SELECT name FROM roles WHERE id = ?', [$id])->fetch();
    if (!$r) json_fail('Role not found.', 404);
    if (q('SELECT 1 FROM users WHERE role_id = ? AND role <> "admin" LIMIT 1', [$id])->fetch()) json_fail('Move the people in this role to another role first.', 422);
    q('DELETE FROM roles WHERE id = ?', [$id]);
    audit('role.delete', "Deleted the role {$r['name']}");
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
        $ok = $r['role'] === 'admin';
        if (!$ok && isset(GLOBAL_FLAGS[$perm])) $ok = in_array($perm, matrix_normalize($r['perms'] ?? ['m' => DEFAULT_MATRIX])['f'], true);
        elseif (!$ok && isset(LEGACY_PERMS[$perm])) {
            [$mod, $a, $want] = LEGACY_PERMS[$perm];
            $v = matrix_normalize($r['perms'] ?? ['m' => DEFAULT_MATRIX])['m'][$mod][$a] ?? null;
            $ok = is_string($want) ? scope_rank($v) >= scope_rank($want) : !empty($v);
        }
        if ($ok) notify($r['id'], $title, $link, $body);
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
