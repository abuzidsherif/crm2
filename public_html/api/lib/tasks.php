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
    $rows = q("SELECT t.*, u.name AS assignee_user_name
                 FROM project_tasks t LEFT JOIN users u ON u.id = t.assignee_user_id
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
    // A team member and an external name are alternatives: keep only one.
    if (!empty($out['assignee_user_id'])) $out['assignee_name'] = null;
    return $out;
}

function visible_task(int $id): array
{
    $t = q('SELECT * FROM project_tasks WHERE id = ?', [$id])->fetch();
    if (!$t) json_fail('Task not found.', 404);
    visible_project((int) $t['project_id'], true);
    return $t;
}

function tasks_create(): void
{
    $u  = require_login();
    $in = body();
    $projectId = (int) ($in['project_id'] ?? 0);
    visible_project($projectId, true);
    $f = task_fields($in, false);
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
    $t = visible_task($id);
    $f = task_fields(body(), true);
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
