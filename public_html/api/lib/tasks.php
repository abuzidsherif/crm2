<?php
declare(strict_types=1);

if (!defined('CRM')) { http_response_code(404); exit; }

/* Tasks inside a project. Who may see or change them follows the project's client. */

const TASK_STATUSES = ['todo', 'in_progress', 'on_hold', 'done', 'cancelled'];
const TASK_LINE_KINDS = ['vendor', 'in_house', 'over_quota'];

function task_overdue(array $t, string $tz): bool
{
    if (!in_array($t['status'], ['todo', 'in_progress', 'on_hold'], true) || empty($t['due_date'])) return false;
    try {
        $zone = new DateTimeZone($tz ?: 'UTC');
        return new DateTime($t['due_date'] . ' ' . ($t['due_time'] ?: '23:59:59'), $zone) < new DateTime('now', $zone);
    } catch (Exception $e) {
        return false;
    }
}

/** All tasks of a project, open ones first by due date. */
function project_tasks(int $projectId, string $tz): array
{
    $rows = q("SELECT t.*, u.name AS assignee_user_name, v.name AS vendor_name,
                      (SELECT SUM(weighted_volume) FROM task_services ts WHERE ts.task_id = t.id) AS weighted_words
                 FROM project_tasks t LEFT JOIN users u ON u.id = t.assignee_user_id LEFT JOIN vendors v ON v.id = t.vendor_id
                WHERE t.project_id = ?
                ORDER BY FIELD(t.status, 'in_progress', 'todo', 'on_hold', 'done', 'cancelled'), t.due_date IS NULL, t.due_date, t.due_time, t.id",
              [$projectId])->fetchAll();
    foreach ($rows as &$t) $t['overdue'] = task_overdue($t, $tz);
    return $rows;
}

function task_fields(array $in, bool $partial): array
{
    $map = [
        'task_type'   => fn() => str_field($in, 'task_type', 'Task', true, 80),
        'work_type'   => fn() => str_field($in, 'work_type', 'Work type', false, 120),
        'title'       => fn() => str_field($in, 'title', 'Task name', false, 200),
        'work_mode'   => fn() => enum_field($in, 'work_mode', ['freelance', 'in_house'], 'Task type', 'freelance'),
        'start_date'  => fn() => date_field($in, 'start_date', 'Start date'),
        'start_time'  => fn() => time_field($in, 'start_time', 'Start time'),
        'instructions' => fn() => str_field($in, 'instructions', 'Instructions', false, 20000),
        'source_lang' => fn() => str_field($in, 'source_lang', 'Source language', false, 60),
        'target_lang' => fn() => str_field($in, 'target_lang', 'Target language', false, 60),
        'assignee_name' => fn() => str_field($in, 'assignee_name', 'Assignee', false, 160),
        'due_date'    => fn() => date_field($in, 'due_date', 'Due date'),
        'due_time'    => fn() => time_field($in, 'due_time', 'Due time'),
        'notes'       => fn() => str_field($in, 'notes', 'Notes', false, 5000),
        'status'      => function () use ($in) {
            $s = (string) ($in['status'] ?? 'todo');
            if (!in_array($s, TASK_STATUSES, true)) json_fail('Unknown task status.', 422);
            return $s;
        },
        'vendor_id' => function () use ($in) {
            if (($in['vendor_id'] ?? '') === '' || $in['vendor_id'] === null) return null;
            $id = (int) $in['vendor_id'];
            if (!q('SELECT 1 FROM vendors WHERE id = ?', [$id])->fetch()) json_fail('That vendor no longer exists.', 422);
            return $id;
        },
        'rating' => function () use ($in) {
            $r = $in['rating'] ?? null;
            if ($r === null || $r === '' || (string) $r === '0') return null;
            if (!in_array((string) $r, ['1', '2', '3', '4', '5'], true)) json_fail('Rating must be 1 to 5 stars.', 422);
            return (int) $r;
        },
        'assignee_user_id' => function () use ($in) {
            if (($in['assignee_user_id'] ?? '') === '' || $in['assignee_user_id'] === null) return null;
            $id = (int) $in['assignee_user_id'];
            if (!q('SELECT 1 FROM users WHERE id = ? AND active = 1', [$id])->fetch()) json_fail('Choose an active team member.', 422);
            return $id;
        },
    ];
    $out = [];
    foreach ($map as $k => $f) if (!$partial || array_key_exists($k, $in)) $out[$k] = $f();
    if (array_key_exists('source_lang', $out) && array_key_exists('target_lang', $out)
        && (($out['source_lang'] === null) !== ($out['target_lang'] === null))) {
        json_fail('Enter both languages, or neither.', 422);
    }
    // A team member, a vendor and a typed name are alternatives: keep only one.
    if (!empty($out['assignee_user_id'])) { $out['assignee_name'] = null; $out['vendor_id'] = null; }
    elseif (!empty($out['vendor_id'])) $out['assignee_name'] = null;
    return $out;
}

/** Productivity: words per hour per service, compared with translation at 250. */
function productivity_map(): array
{
    $m = [];
    foreach (q('SELECT service, words_per_hour FROM productivity')->fetchAll() as $r) $m[mb_strtolower($r['service'])] = (float) $r['words_per_hour'];
    return $m;
}

/** Translation-equivalent words for in-house work: words ÷ words-per-hour × 250, hours × 250. */
function weighted_volume(string $service, string $unit, float $volume, array $prod): ?float
{
    $u = mb_strtolower($unit);
    if ($u === 'hour' || $u === 'hours') return round($volume * 250, 2);
    if (!str_contains($u, 'word')) return null;               // pages, minutes…: no fair conversion
    $wph = $prod[mb_strtolower($service)] ?? 250.0;
    return $wph > 0 ? round($volume / $wph * 250, 2) : null;
}

/** Service lines of a task, or null when not sent. Cost = rate × volume. */
function task_services_field(array $in): ?array
{
    if (!array_key_exists('services', $in)) return null;
    if (!is_array($in['services'])) json_fail('Services are invalid.', 422);
    $prod = productivity_map();
    $lines = [];
    foreach ($in['services'] as $i => $l) {
        $n = $i + 1;
        $row = [
            'kind'    => in_array($l['kind'] ?? 'vendor', TASK_LINE_KINDS, true) ? $l['kind'] ?? 'vendor' : json_fail("Line $n has an unknown type.", 422),
            'source'  => mb_substr(trim((string) ($l['source_lang'] ?? '')), 0, 60),
            'target'  => mb_substr(trim((string) ($l['target_lang'] ?? '')), 0, 60),
            'service' => mb_substr(trim((string) ($l['service'] ?? '')), 0, 80),
            'unit'    => mb_substr(trim((string) ($l['unit'] ?? '')), 0, 30),
        ];
        if ($row['service'] === '' && $row['unit'] === '' && ($l['rate'] ?? '') === '' && ($l['volume'] ?? '') === '') continue;
        if ($row['service'] === '') json_fail("Line $n needs a service, such as Translation.", 422);
        if ($row['unit'] === '') json_fail("Line $n needs a unit, such as Word.", 422);
        if (($row['source'] === '') !== ($row['target'] === '')) json_fail("Line $n needs both languages, or neither.", 422);
        $rate = rate_field($l, 'rate', "Rate on line $n") ?? '0';
        $vol = money_field($l, 'volume', "Volume on line $n", false) ?? '0';
        $row['rate'] = $rate;
        $row['volume'] = $vol;
        $row['cost'] = round((float) $rate * (float) $vol, 2);
        $row['weighted'] = $row['kind'] === 'in_house' ? weighted_volume($row['service'], $row['unit'], (float) $vol, $prod) : null;
        $lines[] = $row;
    }
    if (count($lines) > 50) json_fail('A task can have at most 50 lines.', 422);
    return $lines;
}

function save_task_services(int $taskId, array $lines): void
{
    q('DELETE FROM task_services WHERE task_id = ?', [$taskId]);
    foreach ($lines as $pos => $l) {
        q('INSERT INTO task_services (task_id, kind, position, source_lang, target_lang, service, unit, rate, volume, cost, weighted_volume)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [$taskId, $l['kind'], $pos, $l['source'] ?: null, $l['target'] ?: null, $l['service'], $l['unit'], $l['rate'], $l['volume'], $l['cost'], $l['weighted']]);
    }
    task_refresh_cost($taskId);
}

/** What the task costs us: vendor lines plus paid over-quota work (normal in-house work is salaried). */
function task_refresh_cost(int $taskId): void
{
    q('UPDATE project_tasks SET vendor_cost = (SELECT IF(COUNT(*) = 0, NULL, SUM(cost)) FROM task_services
                                                WHERE task_id = ? AND kind IN ("vendor", "over_quota")) WHERE id = ?', [$taskId, $taskId]);
}

/** The project (with its client's owner) a task belongs to; cached per request. */
function task_project(array $t): array
{
    static $cache = [];
    $pid = (int) $t['project_id'];
    return $cache[$pid] ??= q('SELECT p.id, p.client_id, p.manager_id, p.created_by, p.project_no, p.title, c.owner_id FROM projects p JOIN clients c ON c.id = p.client_id WHERE p.id = ?', [$pid])->fetch();
}

/** view / edit / delete for one task. The assignee counts for viewing; editing is for the people who run it. */
function task_allowed(array $t, string $action): bool
{
    $p = task_project($t);
    $runs = [$p['owner_id'], $p['manager_id'], $t['created_by']];
    if ($action === 'view') {
        if (in_scope(view_scope('tasks'), [...$runs, $t['assignee_user_id']])) return true;
        return share_ok('task', (int) $t['id'], false) || project_allowed($p, 'view');   // the project page lists its tasks
    }
    if (in_scope(perm('tasks', $action), $runs)) return true;
    if ($action === 'delete') return false;
    // Whoever may change the project may also change its tasks.
    return share_ok('task', (int) $t['id'], true) || project_allowed($p, 'edit');
}

/** Whether the current user may fully edit this task (its lines, assignee, rates…). */
function can_edit_task_project(array $t): bool
{
    return task_allowed($t, 'edit');
}

/** The assignee and the project's manager may update a task's status even when the client isn't theirs. */
function is_task_helper(array $t): bool
{
    $me = current_user()['id'];
    if ((int) $t['assignee_user_id'] === $me) return true;
    return (int) q('SELECT manager_id FROM projects WHERE id = ?', [$t['project_id']])->fetchColumn() === $me;
}

/** $helperOk: the assignee and the project manager may also view, change the status and comment. */
function visible_task(int $id, bool $helperOk = false): array
{
    $t = q('SELECT * FROM project_tasks WHERE id = ?', [$id])->fetch();
    if (!$t) json_fail('Task not found.', 404);
    if (can_edit_task_project($t)) return $t;
    if ($helperOk && (is_task_helper($t) || task_allowed($t, 'view'))) return $t;
    json_fail('Task not found.', 404);
}

function tasks_get(int $id): void
{
    visible_task($id, true);
    $t = q("SELECT t.*, u.name AS assignee_user_name, v.name AS vendor_name, v.email AS vendor_email, p.project_no, p.title AS project_title, p.work_type AS project_work_type,
                   p.time_zone, p.currency, p.manager_id, m.name AS manager_name, p.client_id, c.name AS client_name, cb.name AS created_by_name
              FROM project_tasks t JOIN projects p ON p.id = t.project_id JOIN clients c ON c.id = p.client_id
              LEFT JOIN users u ON u.id = t.assignee_user_id LEFT JOIN vendors v ON v.id = t.vendor_id
              LEFT JOIN users m ON m.id = p.manager_id LEFT JOIN users cb ON cb.id = t.created_by
             WHERE t.id = ?", [$id])->fetch();
    $t['currency'] = $t['currency'] ?: cfg('currency', 'USD');
    $t['overdue'] = task_overdue($t, $t['time_zone']);
    $t['can_edit'] = can_edit_task_project($t);
    $t['can_delete'] = task_allowed($t, 'delete');
    $t['can_deliver'] = perm('tasks', 'deliver');
    $t['can_share'] = $t['can_edit'];
    $t['services'] = q('SELECT * FROM task_services WHERE task_id = ? ORDER BY position, id', [$id])->fetchAll();
    $t['project_services'] = q('SELECT source_lang, target_lang, service, price_unit, rate, volume FROM project_services WHERE project_id = ? ORDER BY position', [$t['project_id']])->fetchAll();
    $t['tm_analyses'] = array_values(array_filter(project_tm_list((int) $t['project_id']), fn($a) => (int) $a['task_id'] === $id));
    $me = current_user()['id'];
    $t['comments'] = q('SELECT tc.*, u.name AS author_name FROM task_comments tc LEFT JOIN users u ON u.id = tc.author_id
                         WHERE tc.task_id = ? ORDER BY tc.created_at, tc.id', [$id])->fetchAll();
    foreach ($t['comments'] as &$c) $c['can_delete'] = is_admin() || (int) $c['author_id'] === $me;
    json_out($t);
}

/** Notify about a task: its assignee by default. */
function notify_task(int $taskId, string $what, ?int $to = null, ?string $body = null): void
{
    $t = q('SELECT t.id, t.task_type, t.title, t.source_lang, t.target_lang, t.assignee_user_id, p.project_no FROM project_tasks t JOIN projects p ON p.id = t.project_id WHERE t.id = ?', [$taskId])->fetch();
    if (!$t) return;
    $name = trim(($t['title'] ?: $t['task_type']) . ($t['source_lang'] ? " {$t['source_lang']} → {$t['target_lang']}" : ''));
    notify($to ?? (int) $t['assignee_user_id'], current_user()['name'] . " $what: $name (project #{$t['project_no']})", '#/tasks/' . $taskId, $body);
}

function task_comments_create(int $taskId): void
{
    require_login();
    visible_task($taskId, true);
    $body = str_field(body(), 'body', 'Comment', true, 10000);
    q('INSERT INTO task_comments (task_id, body, author_id) VALUES (?, ?, ?)', [$taskId, $body, current_user()['id']]);
    $w = q('SELECT t.assignee_user_id, p.manager_id, c.owner_id FROM project_tasks t JOIN projects p ON p.id = t.project_id JOIN clients c ON c.id = p.client_id WHERE t.id = ?', [$taskId])->fetch();
    foreach (array_unique(array_filter([$w['assignee_user_id'], $w['manager_id'], $w['owner_id']])) as $who) notify_task($taskId, 'commented on a task', (int) $who, mb_substr($body, 0, 200));
    json_out(['id' => (int) db()->lastInsertId()], 201);
}

function task_comments_delete(int $id): void
{
    require_login();
    $c = q('SELECT * FROM task_comments WHERE id = ?', [$id])->fetch();
    if (!$c) json_fail('Not found.', 404);
    visible_task((int) $c['task_id'], true);
    if (!is_admin() && (int) $c['author_id'] !== current_user()['id']) json_fail('Only the person who wrote a comment, or an admin, can delete it.', 403);
    q('DELETE FROM task_comments WHERE id = ?', [$id]);
    json_out(['ok' => true]);
}

/* ---------- Productivity (admin) ---------- */

function productivity_list(): void
{
    require_login();
    json_out(q('SELECT id, service, words_per_hour FROM productivity ORDER BY service')->fetchAll());
}

function productivity_save(?int $id): void
{
    require_perm('lists');
    $in = body();
    $service = str_field($in, 'service', 'Service', true, 80);
    $wph = str_replace([',', ' '], '', (string) ($in['words_per_hour'] ?? ''));
    if (!is_numeric($wph) || (float) $wph <= 0 || (float) $wph > 100000) json_fail('Words per hour must be a positive number.', 422);
    $dup = q('SELECT id FROM productivity WHERE service = ?', [$service])->fetchColumn();
    if ($dup && (int) $dup !== $id) json_fail("$service is already in the list.", 422);
    if ($id === null) {
        q('INSERT INTO productivity (service, words_per_hour) VALUES (?, ?)', [$service, $wph]);
        json_out(['id' => (int) db()->lastInsertId()], 201);
    }
    q('UPDATE productivity SET service = ?, words_per_hour = ? WHERE id = ?', [$service, $wph, $id]);
    json_out(['ok' => true]);
}

function productivity_delete(int $id): void
{
    require_perm('lists');
    q('DELETE FROM productivity WHERE id = ?', [$id]);
    json_out(['ok' => true]);
}

/** Every task the user can see, across projects, for the Tasks page. */
function tasks_list(): void
{
    $u = require_login();
    $args = [];
    $where = '';
    $me = (int) $u['id'];
    $where = 'WHERE (' . scope_sql(view_scope('tasks'), ['c.owner_id', 't.assignee_user_id', 'p.manager_id', 't.created_by'])
           . ' OR ' . scope_sql(perm('projects', 'edit'), ['c.owner_id', 'p.manager_id', 'p.created_by'])
           . " OR t.assignee_user_id = $me OR p.manager_id = $me"
           . ' OR ' . shared_sql('task', 't.id') . ' OR ' . shared_sql('project', 'p.id') . ' OR ' . shared_sql('client', 'p.client_id') . ')';
    $rows = q("SELECT t.*, u.name AS assignee_user_name, vd.name AS vendor_name,
                      (SELECT SUM(weighted_volume) FROM task_services ts WHERE ts.task_id = t.id) AS weighted_words, p.project_no, p.title AS project_title, p.time_zone,
                      p.manager_id, m.name AS manager_name, p.client_id, c.name AS client_name, c.owner_id
                 FROM project_tasks t
                 JOIN projects p ON p.id = t.project_id
                 JOIN clients c ON c.id = p.client_id
                 LEFT JOIN users u ON u.id = t.assignee_user_id
                 LEFT JOIN vendors vd ON vd.id = t.vendor_id
                 LEFT JOIN users m ON m.id = p.manager_id
                 $where
                ORDER BY t.due_date IS NULL, t.due_date, t.due_time, t.id DESC
                LIMIT 5000", $args)->fetchAll();
    foreach ($rows as &$t) {
        $t['overdue']  = task_overdue($t, $t['time_zone']);
        $t['can_edit'] = task_allowed($t, 'edit');
        $t['can_delete'] = task_allowed($t, 'delete');
        $t['can_set_status'] = $t['can_edit'] || (int) $t['assignee_user_id'] === $u['id'] || (int) $t['manager_id'] === $u['id'];
        $t['can_deliver'] = $t['can_set_status'] && perm('tasks', 'deliver');
        unset($t['owner_id']);
    }
    json_out($rows);
}

function tasks_create(): void
{
    $u  = require_create('tasks');
    $in = body();
    $projectId = (int) ($in['project_id'] ?? 0);
    visible_project($projectId, true);
    $f = task_fields($in, false);
    if ($f['status'] === 'done' && !perm('tasks', 'deliver')) json_fail('Your role cannot mark tasks done.', 403);
    $services = task_services_field($in);
    $f['project_id']   = $projectId;
    $f['created_by']   = $u['id'];
    $f['completed_at'] = $f['status'] === 'done' ? date('Y-m-d H:i:s') : null;
    $cols  = implode(', ', array_keys($f));
    $marks = implode(', ', array_fill(0, count($f), '?'));
    db()->beginTransaction();
    q("INSERT INTO project_tasks ($cols) VALUES ($marks)", array_values($f));
    $id = (int) db()->lastInsertId();
    if ($services) save_task_services($id, $services);
    db()->commit();
    if (!empty($f['assignee_user_id'])) notify_task($id, 'assigned you a task');
    json_out(['id' => $id], 201);
}

function tasks_update(int $id): void
{
    require_login();
    $in = body();
    $statusOnly = array_keys($in) === ['status'];
    $t = visible_task($id, $statusOnly);
    $f = task_fields($in, true);
    $services = $statusOnly ? null : task_services_field($in);
    if (isset($f['status']) && $f['status'] !== $t['status']) {
        if ($f['status'] === 'done' && !perm('tasks', 'deliver')) json_fail('Your role cannot mark tasks done or delivered.', 403);
        $f['completed_at'] = $f['status'] === 'done' ? date('Y-m-d H:i:s') : null;
    }
    db()->beginTransaction();
    if ($f) {
        $sets = implode(', ', array_map(fn($k) => "$k = ?", array_keys($f)));
        q("UPDATE project_tasks SET $sets WHERE id = ?", [...array_values($f), $id]);
    }
    if ($services !== null) save_task_services($id, $services);
    db()->commit();
    if (!empty($f['assignee_user_id']) && (int) $f['assignee_user_id'] !== (int) $t['assignee_user_id']) notify_task($id, 'assigned you a task');
    if (isset($f['status']) && $f['status'] !== $t['status'] && in_array($f['status'], ['done', 'on_hold', 'cancelled'], true)) {
        $pm = q('SELECT p.manager_id, c.owner_id FROM projects p JOIN clients c ON c.id = p.client_id WHERE p.id = ?', [$t['project_id']])->fetch();
        $label = ['done' => 'marked done', 'on_hold' => 'put on hold', 'cancelled' => 'cancelled'][$f['status']];
        foreach (array_unique(array_filter([$pm['manager_id'], $pm['owner_id']])) as $who) notify_task($id, $label . ' a task', (int) $who);
    }
    json_out(['ok' => true]);
}

function tasks_delete(int $id): void
{
    require_login();
    $t = visible_task($id, true);
    if (!task_allowed($t, 'delete')) json_fail('Your role cannot delete this task.', 403);
    q('DELETE FROM project_tasks WHERE id = ?', [$id]);
    q('DELETE FROM record_shares WHERE record_type = "task" AND record_id = ?', [$id]);
    documents_sweep();
    json_out(['ok' => true]);
}
