<?php
declare(strict_types=1);

if (!defined('CRM')) { http_response_code(404); exit; }

/* ---------- TM analysis schemes (admin) ---------- */

/** Bands from input: [{label, percent}], percent 0–200. */
function tm_bands_field(array $in, bool $withWords): array
{
    $bands = $in['bands'] ?? null;
    if (!is_array($bands) || !$bands) json_fail('Add at least one match band.', 422);
    if (count($bands) > 20) json_fail('Use at most 20 match bands.', 422);
    $out = [];
    foreach ($bands as $i => $b) {
        $n = $i + 1;
        $label = trim(preg_replace('/[\x00-\x1F\x7F]+/u', ' ', (string) ($b['label'] ?? '')));
        if ($label === '') json_fail("Match band $n needs a name, such as 100%.", 422);
        if (mb_strlen($label) > 40) json_fail("Match band $n has too long a name.", 422);
        $pct = str_replace([',', ' ', '%'], '', (string) ($b['percent'] ?? ''));
        if ($pct === '' || !is_numeric($pct) || (float) $pct < 0 || (float) $pct > 200) json_fail("The percentage for “{$label}” must be between 0 and 200.", 422);
        $row = ['label' => $label, 'percent' => round((float) $pct, 2)];
        if ($withWords) {
            $w = str_replace([',', ' '], '', (string) ($b['words'] ?? ''));
            if ($w === '') $w = '0';
            if (!ctype_digit($w) || (int) $w > 100000000) json_fail("Words for “{$label}” must be a whole number.", 422);
            $row['words'] = (int) $w;
        }
        $out[] = $row;
    }
    return $out;
}

function tm_schemes_list(): void
{
    require_login();
    $rows = q('SELECT id, name, bands FROM tm_schemes ORDER BY name')->fetchAll();
    foreach ($rows as &$r) $r['bands'] = json_decode($r['bands'], true) ?: [];
    json_out($rows);
}

function tm_scheme_save(?int $id): void
{
    require_perm('lists');
    $in = body();
    $name = str_field($in, 'name', 'Name', true, 100);
    $bands = json_encode(tm_bands_field($in, false), JSON_UNESCAPED_UNICODE);
    $dup = q('SELECT id FROM tm_schemes WHERE name = ?', [$name])->fetchColumn();
    if ($dup && (int) $dup !== $id) json_fail("A scheme called \"$name\" already exists.", 422);
    if ($id === null) {
        q('INSERT INTO tm_schemes (name, bands) VALUES (?, ?)', [$name, $bands]);
        json_out(['id' => (int) db()->lastInsertId()], 201);
    }
    if (!q('SELECT 1 FROM tm_schemes WHERE id = ?', [$id])->fetch()) json_fail('Not found.', 404);
    q('UPDATE tm_schemes SET name = ?, bands = ? WHERE id = ?', [$name, $bands, $id]);
    json_out(['ok' => true]);
}

function tm_scheme_delete(int $id): void
{
    require_perm('lists');
    q('DELETE FROM tm_schemes WHERE id = ?', [$id]);   // saved analyses keep their own copy of the bands
    json_out(['ok' => true]);
}

/* ---------- TM analyses on a project ---------- */

/** Weighted words and cost: each band's words × its percentage, × the base rate. */
function tm_compute(array $bands, float $rate): array
{
    $words = 0; $weighted = 0.0;
    foreach ($bands as $b) { $words += $b['words']; $weighted += $b['words'] * $b['percent'] / 100; }
    $weighted = round($weighted, 2);
    return [$words, $weighted, round($weighted * $rate, 2)];
}

function project_tm_list(int $projectId): array
{
    $rows = q('SELECT t.*, u.name AS created_by_name FROM project_tm_analyses t LEFT JOIN users u ON u.id = t.created_by
                WHERE t.project_id = ? ORDER BY t.id', [$projectId])->fetchAll();
    foreach ($rows as &$r) $r['bands'] = json_decode($r['bands'], true) ?: [];
    return $rows;
}

function project_tm_create(int $projectId, ?array $task = null): void
{
    $u = require_login();
    visible_project($projectId, true);
    $in = body();
    $scheme = str_field($in, 'scheme_name', 'Scheme', true, 100);
    $from = str_field($in, 'source_lang', 'Source language', false, 60);
    $to = str_field($in, 'target_lang', 'Target language', false, 60);
    if (($from === null) !== ($to === null)) json_fail('Enter both languages, or neither.', 422);
    $rate = str_replace([',', ' '], '', (string) ($in['base_rate'] ?? ''));
    if ($rate === '' || !is_numeric($rate) || (float) $rate < 0 || (float) $rate > 99999) json_fail('Base rate must be a positive number, like 0.08.', 422);
    $rate = round((float) $rate, 4);
    $bands = tm_bands_field($in, true);
    [$words, $weighted, $total] = tm_compute($bands, $rate);
    if ($words === 0) json_fail('Enter the word count for at least one match band.', 422);

    db()->beginTransaction();
    q('INSERT INTO project_tm_analyses (project_id, task_id, scheme_name, source_lang, target_lang, base_rate, bands, total_words, weighted_words, total, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [$projectId, $task ? (int) $task['id'] : null, $scheme, $from, $to, $rate, json_encode($bands, JSON_UNESCAPED_UNICODE), $words, $weighted, $total, $u['id']]);
    $id = (int) db()->lastInsertId();
    // Optionally add it to the project's services: volume = weighted words, so cost = the analysis total.
    if (!empty($in['add_service']) && $task) {
        // On a task: a vendor line (or in-house line) paid per weighted word.
        $pos = (int) q('SELECT COALESCE(MAX(position), -1) + 1 FROM task_services WHERE task_id = ?', [$task['id']])->fetchColumn();
        $service = str_field($in, 'service', 'Service', false, 80) ?? $task['task_type'];
        $kind = $task['work_mode'] === 'in_house' ? 'in_house' : 'vendor';
        q('INSERT INTO task_services (task_id, kind, position, source_lang, target_lang, service, unit, rate, volume, cost, weighted_volume)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [$task['id'], $kind, $pos, $from, $to, $service, 'Weighted word', $rate, $weighted, $total,
           $kind === 'in_house' ? $weighted : null]);
        task_refresh_cost((int) $task['id']);
    } elseif (!empty($in['add_service'])) {
        $pos = (int) q('SELECT COALESCE(MAX(position), -1) + 1 FROM project_services WHERE project_id = ?', [$projectId])->fetchColumn();
        $service = str_field($in, 'service', 'Service', false, 80) ?? 'Translation';
        q('INSERT INTO project_services (project_id, position, source_lang, target_lang, service, price_unit, rate, volume, cost)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [$projectId, $pos, $from, $to, $service, 'Weighted word', $rate, $weighted, $total]);
    }
    db()->commit();
    json_out(['id' => $id, 'total' => $total], 201);
}

function project_tm_delete(int $id): void
{
    require_login();
    $t = q('SELECT project_id FROM project_tm_analyses WHERE id = ?', [$id])->fetch();
    if (!$t) json_fail('Not found.', 404);
    visible_project((int) $t['project_id'], true);
    q('DELETE FROM project_tm_analyses WHERE id = ?', [$id]);
    json_out(['ok' => true]);
}

/* ---------- Project notes ---------- */

function project_notes_list(int $projectId): array
{
    $rows = q('SELECT n.*, u.name AS author_name FROM project_notes n LEFT JOIN users u ON u.id = n.author_id
                WHERE n.project_id = ? ORDER BY n.created_at DESC, n.id DESC', [$projectId])->fetchAll();
    $me = current_user()['id'];
    foreach ($rows as &$n) $n['can_delete'] = is_admin() || (int) $n['author_id'] === $me;
    return $rows;
}

function project_notes_create(int $projectId): void
{
    require_login();
    visible_project($projectId, false);   // managers and assignees can add notes too
    $in = body();
    q('INSERT INTO project_notes (project_id, title, body, author_id) VALUES (?, ?, ?, ?)',
      [$projectId, str_field($in, 'title', 'Title', true, 200), str_field($in, 'body', 'Note', false, 10000), current_user()['id']]);
    json_out(['id' => (int) db()->lastInsertId()], 201);
}

function project_notes_delete(int $id): void
{
    require_login();
    $n = q('SELECT * FROM project_notes WHERE id = ?', [$id])->fetch();
    if (!$n) json_fail('Not found.', 404);
    visible_project((int) $n['project_id'], false);
    if (!is_admin() && (int) $n['author_id'] !== current_user()['id']) json_fail('Only the person who wrote a note, or an admin, can delete it.', 403);
    q('DELETE FROM project_notes WHERE id = ?', [$id]);
    json_out(['ok' => true]);
}

/** A contact of this project's client, or null. */
function project_contact_field(array $in, int $clientId): ?int
{
    $v = $in['contact_id'] ?? null;
    if ($v === null || $v === '') return null;
    if (!ctype_digit((string) $v) || !q('SELECT 1 FROM client_contacts WHERE id = ? AND client_id = ?', [(int) $v, $clientId])->fetch()) {
        json_fail('Choose a contact of this client.', 422);
    }
    return (int) $v;
}

/* ---------- Sample data ---------- */

function sample_data_remove(): void
{
    require_admin();
    $n = q('DELETE FROM clients WHERE is_sample = 1')->rowCount();   // their contacts, deals, projects and tasks go with them
    q('DELETE FROM invoices WHERE is_sample = 1');
    $v = q('DELETE FROM vendors WHERE is_sample = 1')->rowCount();
    q('DELETE FROM expenses WHERE is_sample = 1');
    q('DELETE FROM employees WHERE is_sample = 1');
    documents_sweep();
    json_out(['removed' => $n, 'vendors_removed' => $v]);
}

function task_tm_create(int $taskId): void
{
    require_login();
    $t = visible_task($taskId);
    project_tm_create((int) $t['project_id'], $t);
}
