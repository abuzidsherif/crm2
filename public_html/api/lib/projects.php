<?php
declare(strict_types=1);

if (!defined('CRM')) { http_response_code(404); exit; }

/* Projects received from clients: general information, service lines and instructions.
   Who may see or change a project follows its client, like quotes. */

const PROJECT_STATUSES = ['new', 'in_progress', 'on_hold', 'delivered', 'completed', 'cancelled'];
const PROJECT_OPEN = ['new', 'in_progress', 'on_hold'];

/** Overdue: still open and the due date/time has passed in the project's own time zone. */
function project_overdue(array $p): bool
{
    if (!in_array($p['status'], PROJECT_OPEN, true) || empty($p['due_date'])) return false;
    try {
        $tz  = new DateTimeZone($p['time_zone'] ?: 'UTC');
        $due = new DateTime($p['due_date'] . ' ' . ($p['due_time'] ?: '23:59:59'), $tz);
        return $due < new DateTime('now', $tz);
    } catch (Exception $e) {
        return false;
    }
}

/** Common SELECT with client, manager and totals. Totals: in the project currency and in the main currency. */
function project_select(): string
{
    return 'SELECT p.*, c.name AS client_name, c.company AS client_company, c.owner_id, m.name AS manager_name,
                   ct.name AS contact_name, ct.email AS contact_email, ct.job_title AS contact_job,
                   COALESCE(s.total, 0) AS total, ROUND(COALESCE(s.total, 0) * p.exchange_rate, 2) AS total_base,
                   COALESCE(s.cnt, 0) AS service_count, s.pairs,
                   (SELECT COUNT(*) FROM project_tasks t WHERE t.project_id = p.id AND t.status <> "cancelled") AS task_count,
                   (SELECT COUNT(*) FROM project_tasks t WHERE t.project_id = p.id AND t.status = "done") AS tasks_done
              FROM projects p
              JOIN clients c ON c.id = p.client_id
              LEFT JOIN users m ON m.id = p.manager_id
              LEFT JOIN client_contacts ct ON ct.id = p.contact_id
              LEFT JOIN (SELECT project_id, SUM(cost) total, COUNT(*) cnt,
                                GROUP_CONCAT(DISTINCT CONCAT(source_lang, " → ", target_lang) ORDER BY position SEPARATOR ", ") pairs
                           FROM project_services GROUP BY project_id) s ON s.project_id = p.id';
}

function project_row(array $p): array
{
    $p['overdue']  = project_overdue($p);
    $p['currency'] = $p['currency'] ?: cfg('currency', 'USD');
    $p['can_edit'] = project_allowed($p, 'edit');
    $p['can_delete'] = project_allowed($p, 'delete');
    unset($p['legacy_purchase_id']);
    return $p;
}

/** Read access for the project's manager and for anyone with a task on it, even when the client isn't theirs. */
function works_on_project(array $p): bool
{
    $me = current_user()['id'];
    if ((int) $p['manager_id'] === $me) return true;
    return (bool) q('SELECT 1 FROM project_tasks WHERE project_id = ? AND assignee_user_id = ? LIMIT 1', [$p['id'], $me])->fetch();
}

function visible_project(int $id, bool $forWrite): array
{
    $p = q('SELECT p.*, c.owner_id FROM projects p JOIN clients c ON c.id = p.client_id WHERE p.id = ?', [$id])->fetch();
    if (!$p) json_fail('Project not found.', 404);
    if (!project_allowed($p, $forWrite ? 'edit' : 'view')) json_fail('Project not found.', 404);
    unset($p['owner_id']);
    return $p;
}

/** $p needs id, client_id, manager_id, created_by and owner_id (the client's owner). */
function project_allowed(array $p, string $action): bool
{
    $people = [$p['owner_id'] ?? null, $p['manager_id'], $p['created_by']];
    if ($action === 'view') {
        if (in_scope(view_scope('projects'), $people)) return true;
        if (works_on_project($p)) return true;                // the manager and anyone with a task on it
        return share_ok('project', (int) $p['id'], false) || share_ok('client', (int) $p['client_id'], false);
    }
    if (in_scope(perm('projects', $action), $people)) return true;
    return $action === 'edit' && (share_ok('project', (int) $p['id'], true) || share_ok('client', (int) $p['client_id'], true));
}

function project_scope_sql(): string
{
    $me = (int) current_user()['id'];
    return '(' . scope_sql(view_scope('projects'), ['c.owner_id', 'p.manager_id', 'p.created_by'])
         . " OR p.manager_id = $me OR EXISTS (SELECT 1 FROM project_tasks tt WHERE tt.project_id = p.id AND tt.assignee_user_id = $me)"
         . ' OR ' . shared_sql('project', 'p.id') . ' OR ' . shared_sql('client', 'p.client_id') . ')';
}

/* ---------- Validation ---------- */

function time_field(array $in, string $key, string $label): ?string
{
    $v = trim((string) ($in[$key] ?? ''));
    if ($v === '') return null;
    if (!preg_match('/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/', $v)) json_fail("$label must be a time like 17:30.", 422);
    return strlen($v) === 5 ? "$v:00" : $v;
}

function project_fields(array $in, bool $partial, ?array $existing = null): array
{
    $map = [
        'title'          => fn() => str_field($in, 'title', 'Project name', false, 200),
        'client_contact' => fn() => str_field($in, 'client_contact', 'Client contact', false, 160),
        'purchase_order' => fn() => str_field($in, 'purchase_order', 'Purchase order', false, 100),
        'industry'       => fn() => str_field($in, 'industry', 'Industry', false, 120),
        'work_type'      => fn() => str_field($in, 'work_type', 'Work type', false, 120),
        'invoice_no'     => fn() => str_field($in, 'invoice_no', 'Invoice number', false, 60),
        'instructions'   => fn() => str_field($in, 'instructions', 'Instructions', false, 20000),
        'start_date'     => fn() => date_field($in, 'start_date', 'Starting date'),
        'start_time'     => fn() => time_field($in, 'start_time', 'Starting time'),
        'due_date'       => fn() => date_field($in, 'due_date', 'Due date'),
        'due_time'       => fn() => time_field($in, 'due_time', 'Due time'),
        'status'         => function () use ($in) {
            $s = (string) ($in['status'] ?? 'new');
            if (!in_array($s, PROJECT_STATUSES, true)) json_fail('Unknown project status.', 422);
            return $s;
        },
        'time_zone'      => function () use ($in) {
            $tz = trim((string) ($in['time_zone'] ?? '')) ?: 'UTC';
            if (!in_array($tz, timezone_identifiers_list(), true)) json_fail('Choose a valid time zone.', 422);
            return $tz;
        },
        'manager_id'     => function () use ($in) {
            if (($in['manager_id'] ?? '') === '' || $in['manager_id'] === null) return null;
            $id = (int) $in['manager_id'];
            if (!q('SELECT 1 FROM users WHERE id = ? AND active = 1', [$id])->fetch()) json_fail('Choose an active user as manager.', 422);
            return $id;
        },
        'currency'       => function () use ($in) {
            $c = strtoupper(trim((string) ($in['currency'] ?? '')));
            if ($c === '' || $c === strtoupper((string) cfg('currency', 'USD'))) return null;
            if (!preg_match('/^[A-Z]{3}$/', $c)) json_fail('Currency must be a 3-letter code such as EUR.', 422);
            return $c;
        },
        'exchange_rate'  => function () use ($in) {
            $v = str_replace([',', ' '], '', (string) ($in['exchange_rate'] ?? '1'));
            if ($v === '') $v = '1';
            if (!is_numeric($v) || (float) $v <= 0 || (float) $v > 1000000) json_fail('Exchange rate must be a positive number.', 422);
            return number_format((float) $v, 6, '.', '');
        },
    ];
    $out = [];
    foreach ($map as $k => $f) if (!$partial || array_key_exists($k, $in)) $out[$k] = $f();

    // Same currency as the CRM: the rate is always 1.
    $currency = array_key_exists('currency', $out) ? $out['currency'] : ($existing['currency'] ?? null);
    if ($currency === null && (array_key_exists('currency', $out) || array_key_exists('exchange_rate', $out))) $out['exchange_rate'] = '1.000000';
    return $out;
}

/** Service lines, or null when the request doesn't include them (keep existing). Cost = rate × volume. */
function project_services_field(array $in): ?array
{
    if (!array_key_exists('services', $in)) return null;
    if (!is_array($in['services'])) json_fail('Services are invalid.', 422);
    $num = function ($v, string $label, int $dec) {
        $v = str_replace([',', ' '], '', (string) $v);
        if ($v === '') $v = '0';
        if (!is_numeric($v) || (float) $v < 0 || (float) $v > 999999999) json_fail("$label must be a positive number.", 422);
        return round((float) $v, $dec);
    };
    $lines = [];
    foreach ($in['services'] as $i => $s) {
        $n = $i + 1;
        $row = [
            'source'  => mb_substr(trim((string) ($s['source_lang'] ?? '')), 0, 60),
            'target'  => mb_substr(trim((string) ($s['target_lang'] ?? '')), 0, 60),
            'service' => mb_substr(trim((string) ($s['service'] ?? '')), 0, 80),
            'unit'    => mb_substr(trim((string) ($s['price_unit'] ?? '')), 0, 30),
        ];
        $blank = !array_filter($row) && ($s['rate'] ?? '') === '' && ($s['volume'] ?? '') === '';
        if ($blank) continue;
        if ($row['service'] === '') json_fail("Service line $n needs a service, such as Translation.", 422);
        if ($row['unit'] === '') json_fail("Service line $n needs a price unit, such as Word.", 422);
        if (($row['source'] === '') !== ($row['target'] === '')) json_fail("Service line $n needs both languages, or neither.", 422);
        $rate   = $num($s['rate'] ?? '', "Rate on line $n", 4);
        $volume = $num($s['volume'] ?? '', "Volume on line $n", 2);
        $lines[] = $row + ['rate' => $rate, 'volume' => $volume, 'cost' => round($rate * $volume, 2)];
    }
    if (count($lines) > 50) json_fail('A project can have at most 50 service lines.', 422);
    return $lines;
}

function save_project_services(int $projectId, array $lines): void
{
    q('DELETE FROM project_services WHERE project_id = ?', [$projectId]);
    foreach ($lines as $pos => $l) {
        q('INSERT INTO project_services (project_id, position, source_lang, target_lang, service, price_unit, rate, volume, cost)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [$projectId, $pos, $l['source'] ?: null, $l['target'] ?: null, $l['service'], $l['unit'], $l['rate'], $l['volume'], $l['cost']]);
    }
}

function project_number_field(array $in, ?int $exceptId = null): ?int
{
    $v = trim((string) ($in['project_no'] ?? ''));
    if ($v === '') return null;
    if (!ctype_digit($v) || (int) $v < 1 || (int) $v > 4000000000) json_fail('Project # must be a whole number.', 422);
    if (q('SELECT 1 FROM projects WHERE project_no = ? AND id <> ?', [(int) $v, $exceptId ?? 0])->fetch()) {
        json_fail("Project # $v is already used.", 422);
    }
    return (int) $v;
}

function next_project_no(): int
{
    return (int) q('SELECT COALESCE(MAX(project_no), 0) + 1 FROM projects')->fetchColumn();
}

/* ---------- Endpoints ---------- */

function projects_list(): void
{
    $u = require_login();
    $where = [];
    $args = [];
    $where[] = project_scope_sql();
    if (!empty($_GET['client']) && ctype_digit((string) $_GET['client'])) { $where[] = 'p.client_id = ?'; $args[] = (int) $_GET['client']; }
    if (!empty($_GET['owner']) && ctype_digit((string) $_GET['owner'])) { $where[] = 'c.owner_id = ?'; $args[] = (int) $_GET['owner']; }
    $sql = project_select() . ($where ? ' WHERE ' . implode(' AND ', $where) : '')
         . ' ORDER BY p.project_no DESC LIMIT 3000';
    json_out(array_map('project_row', q($sql, $args)->fetchAll()));
}

function projects_get(int $id): void
{
    require_login();
    visible_project($id, false);
    $p = q(project_select() . ' WHERE p.id = ?', [$id])->fetch();
    $p = project_row($p);
    $p['services'] = q('SELECT id, source_lang, target_lang, service, price_unit, rate, volume, cost
                          FROM project_services WHERE project_id = ? ORDER BY position, id', [$id])->fetchAll();
    $p['main_currency'] = cfg('currency', 'USD');
    $p['tasks'] = project_tasks($id, $p['time_zone']);
    $p['tm_analyses'] = project_tm_list($id);
    $p['vendor_cost'] = q('SELECT COALESCE(SUM(vendor_cost), 0) FROM project_tasks WHERE project_id = ? AND status <> "cancelled"', [$id])->fetchColumn();
    $p['notes'] = project_notes_list($id);
    $p['client_contacts'] = $p['can_edit']
        ? q('SELECT id, name, job_title FROM client_contacts WHERE client_id = ? ORDER BY is_primary DESC, name', [$p['client_id']])->fetchAll()
        : [];
    json_out($p);
}

function projects_create(): void
{
    $u  = require_create('projects');
    $in = body();
    $clientId = (int) ($in['client_id'] ?? 0);
    visible_client($clientId);
    $f = project_fields($in, false);
    $f['contact_id'] = project_contact_field($in, $clientId);
    $services = project_services_field($in) ?? [];
    $no = project_number_field($in);

    db()->beginTransaction();
    $f['project_no'] = $no ?? next_project_no();
    $f['client_id']  = $clientId;
    $f['created_by'] = $u['id'];
    $cols  = implode(', ', array_keys($f));
    $marks = implode(', ', array_fill(0, count($f), '?'));
    q("INSERT INTO projects ($cols) VALUES ($marks)", array_values($f));
    $id = (int) db()->lastInsertId();
    save_project_services($id, $services);
    log_event('Project #' . $f['project_no'] . ' created', ['client_id' => $clientId, 'project_id' => $id]);
    db()->commit();
    if (!empty($f['manager_id'])) notify((int) $f['manager_id'], current_user()['name'] . " made you project manager of #{$f['project_no']} {$f['title']}", '#/projects/' . $id);
    json_out(['id' => $id, 'project_no' => $f['project_no']], 201);
}

function projects_update(int $id): void
{
    require_login();
    $p  = visible_project($id, true);
    $in = body();
    $f  = project_fields($in, true, $p);
    if (array_key_exists('contact_id', $in)) $f['contact_id'] = project_contact_field($in, (int) $p['client_id']);
    if (array_key_exists('project_no', $in)) {
        $no = project_number_field($in, $id);
        if ($no !== null) $f['project_no'] = $no;
    }
    $services = project_services_field($in);

    db()->beginTransaction();
    if ($f) {
        $sets = implode(', ', array_map(fn($k) => "$k = ?", array_keys($f)));
        q("UPDATE projects SET $sets WHERE id = ?", [...array_values($f), $id]);
    }
    if ($services !== null) save_project_services($id, $services);
    db()->commit();
    if (!empty($f['manager_id']) && (int) $f['manager_id'] !== (int) $p['manager_id']) {
        notify((int) $f['manager_id'], current_user()['name'] . " made you project manager of #{$p['project_no']} " . ($f['title'] ?? $p['title']), '#/projects/' . $id);
    }
    json_out(['ok' => true]);
}

function projects_delete(int $id): void
{
    require_login();
    $p = visible_project($id, false);
    $p['owner_id'] = q('SELECT owner_id FROM clients WHERE id = ?', [$p['client_id']])->fetchColumn();
    if (!project_allowed($p, 'delete')) json_fail('Your role cannot delete this project.', 403);
    q('DELETE FROM projects WHERE id = ?', [$id]);
    q('DELETE FROM record_shares WHERE record_type = "project" AND record_id = ?', [$id]);
    audit('delete', "Deleted project #{$p['project_no']} {$p['title']}");
    documents_sweep();
    json_out(['ok' => true]);
}

/** An accepted quote becomes a new project once, with the quote's lines as its services. */
function project_from_quote(int $quoteId): int
{
    $existing = q('SELECT id FROM projects WHERE quote_id = ?', [$quoteId])->fetchColumn();
    if ($existing) return (int) $existing;
    $qt = q('SELECT * FROM quotes WHERE id = ?', [$quoteId])->fetch();
    q("INSERT INTO projects (client_id, project_no, title, status, start_date, quote_id, contact_id, currency, exchange_rate, created_by, time_zone)
       VALUES (?, ?, ?, 'new', CURDATE(), ?, ?, ?, ?, ?, ?)",
      [$qt['client_id'], next_project_no(), $qt['title'], $quoteId, $qt['contact_id'], $qt['currency'], $qt['exchange_rate'],
       current_user()['id'], date_default_timezone_get()]);
    $pid = (int) db()->lastInsertId();
    q('INSERT INTO project_services (project_id, position, source_lang, target_lang, service, price_unit, rate, volume, cost)
       SELECT ?, position, source_lang, target_lang, service, unit, rate, volume, amount FROM quote_lines WHERE quote_id = ?', [$pid, $quoteId]);
    $no = q('SELECT project_no FROM projects WHERE id = ?', [$pid])->fetchColumn();
    log_event("Project #$no created from quote {$qt['quote_no']}", ['client_id' => $qt['client_id'], 'project_id' => $pid, 'quote_id' => $quoteId]);
    return $pid;
}
