<?php
declare(strict_types=1);

if (!defined('CRM')) { http_response_code(404); exit; }

/* Tasks inside a project. Who may see or change them follows the project's client. */

const TASK_STATUSES = ['todo', 'in_progress', 'done', 'cancelled'];

function task_overdue(array $t, string $tz): bool
{
    if (!in_array($t['status'], ['todo', 'in_progress'], true) || empty($t['due_date'])) return false;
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
    $rows = q("SELECT t.*, u.name AS assignee_user_name, v.name AS vendor_name
                 FROM project_tasks t LEFT JOIN users u ON u.id = t.assignee_user_id LEFT JOIN vendors v ON v.id = t.vendor_id
                WHERE t.project_id = ?
                ORDER BY FIELD(t.status, 'in_progress', 'todo', 'done', 'cancelled'), t.due_date IS NULL, t.due_date, t.due_time, t.id",
              [$projectId])->fetchAll();
    foreach ($rows as &$t) $t['overdue'] = task_overdue($t, $tz);
    return $rows;
}

function task_fields(array $in, bool $partial): array
{
    $map = [
        'task_type'   => fn() => str_field($in, 'task_type', 'Task', true, 80),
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
        'vendor_unit'   => fn() => str_field($in, 'vendor_unit', 'Vendor price unit', false, 30),
        'vendor_rate'   => fn() => rate_field($in, 'vendor_rate', 'Vendor rate'),
        'vendor_volume' => fn() => money_field($in, 'vendor_volume', 'Vendor volume', false),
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

/** What we pay the vendor: rate × volume, using the stored value for whichever wasn't sent. */
function task_vendor_cost(array $f, ?array $old = null): array
{
    if (!array_key_exists('vendor_rate', $f) && !array_key_exists('vendor_volume', $f)) return $f;
    $rate = array_key_exists('vendor_rate', $f) ? $f['vendor_rate'] : ($old['vendor_rate'] ?? null);
    $vol  = array_key_exists('vendor_volume', $f) ? $f['vendor_volume'] : ($old['vendor_volume'] ?? null);
    $f['vendor_cost'] = $rate !== null && $vol !== null ? round((float) $rate * (float) $vol, 2) : null;
    return $f;
}

/** Whether the current user may fully edit this task's project (client owner or admin). */
function can_edit_task_project(array $t): bool
{
    $owner = q('SELECT c.owner_id FROM projects p JOIN clients c ON c.id = p.client_id WHERE p.id = ?', [$t['project_id']])->fetchColumn();
    return is_admin() || (int) $owner === current_user()['id'];
}

/** The assignee and the project's manager may update a task's status even when the client isn't theirs. */
function is_task_helper(array $t): bool
{
    $me = current_user()['id'];
    if ((int) $t['assignee_user_id'] === $me) return true;
    return (int) q('SELECT manager_id FROM projects WHERE id = ?', [$t['project_id']])->fetchColumn() === $me;
}

function visible_task(int $id, bool $statusOnly = false): array
{
    $t = q('SELECT * FROM project_tasks WHERE id = ?', [$id])->fetch();
    if (!$t) json_fail('Task not found.', 404);
    if (can_edit_task_project($t)) return $t;
    if ($statusOnly && is_task_helper($t)) return $t;
    json_fail('Task not found.', 404);
}

/** Every task the user can see, across projects, for the Tasks page. */
function tasks_list(): void
{
    $u = require_login();
    $args = [];
    $where = '';
    if (!sees_all()) {
        $where = 'WHERE (c.owner_id = ? OR t.assignee_user_id = ? OR p.manager_id = ?)';
        $args = [$u['id'], $u['id'], $u['id']];
    }
    $rows = q("SELECT t.*, u.name AS assignee_user_name, vd.name AS vendor_name, p.project_no, p.title AS project_title, p.time_zone,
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
        $t['can_edit'] = is_admin() || (int) $t['owner_id'] === $u['id'];
        $t['can_set_status'] = $t['can_edit'] || (int) $t['assignee_user_id'] === $u['id'] || (int) $t['manager_id'] === $u['id'];
        unset($t['owner_id']);
    }
    json_out($rows);
}

function tasks_create(): void
{
    $u  = require_login();
    $in = body();
    $projectId = (int) ($in['project_id'] ?? 0);
    visible_project($projectId, true);
    $f = task_vendor_cost(task_fields($in, false));
    $f['project_id']   = $projectId;
    $f['created_by']   = $u['id'];
    $f['completed_at'] = $f['status'] === 'done' ? date('Y-m-d H:i:s') : null;
    $cols  = implode(', ', array_keys($f));
    $marks = implode(', ', array_fill(0, count($f), '?'));
    q("INSERT INTO project_tasks ($cols) VALUES ($marks)", array_values($f));
    json_out(['id' => (int) db()->lastInsertId()], 201);
}

function tasks_update(int $id): void
{
    require_login();
    $in = body();
    $statusOnly = array_keys($in) === ['status'];
    $t = visible_task($id, $statusOnly);
    $f = task_vendor_cost(task_fields($in, true), $t);
    if (isset($f['status']) && $f['status'] !== $t['status']) {
        $f['completed_at'] = $f['status'] === 'done' ? date('Y-m-d H:i:s') : null;
    }
    if (!$f) json_out(['ok' => true]);
    $sets = implode(', ', array_map(fn($k) => "$k = ?", array_keys($f)));
    q("UPDATE project_tasks SET $sets WHERE id = ?", [...array_values($f), $id]);
    json_out(['ok' => true]);
}

function tasks_delete(int $id): void
{
    require_login();
    visible_task($id);
    q('DELETE FROM project_tasks WHERE id = ?', [$id]);
    json_out(['ok' => true]);
}
