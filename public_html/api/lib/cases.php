<?php
if (!defined('CRM')) { http_response_code(404); exit; }

/* Cases: complaints, quality issues and queries raised by a client (or about a vendor),
   with what the client asked for, what was done inside, the reply and the result. */

const CASE_SELECT = 'SELECT k.*, c.name AS client_name, c.owner_id, p.project_no, p.title AS project_title,
                            t.task_type, t.title AS task_title, t.source_lang, t.target_lang, v.name AS vendor_name,
                            au.name AS assigned_name, cu.name AS created_by_name
                       FROM cases k LEFT JOIN clients c ON c.id = k.client_id LEFT JOIN projects p ON p.id = k.project_id
                       LEFT JOIN project_tasks t ON t.id = k.task_id LEFT JOIN vendors v ON v.id = k.vendor_id
                       LEFT JOIN users au ON au.id = k.assigned_to LEFT JOIN users cu ON cu.id = k.created_by';

/** A case the user may see (or change). */
function visible_case(int $id, bool $forWrite = false): array
{
    $k = q('SELECT * FROM cases WHERE id = ?', [$id])->fetch();
    if (!$k) json_fail('Case not found.', 404);
    $u = current_user();
    if (can('cases.all') || (int) $k['assigned_to'] === $u['id'] || (int) $k['created_by'] === $u['id']) return $k;
    if ($k['client_id']) { visible_client((int) $k['client_id'], $forWrite); return $k; }
    if ($k['project_id']) { visible_project((int) $k['project_id'], $forWrite); return $k; }
    if (!can('vendors.manage')) json_fail('Case not found.', 404);
    return $k;
}

function case_row(array $k): array
{
    $k['overdue'] = $k['status'] === 'open' && $k['due_date'] && $k['due_date'] < date('Y-m-d');
    return $k;
}

function cases_list(): void
{
    $u = require_login();
    $where = []; $args = [];
    $id = fn(string $k) => !empty($_GET[$k]) && ctype_digit((string) $_GET[$k]) ? (int) $_GET[$k] : null;
    foreach (['client', 'project', 'task', 'vendor'] as $t) {
        if ($v = $id($t)) { $where[] = "k.{$t}_id = ?"; $args[] = $v; }
    }
    if ($v = $id('client')) visible_client($v);
    if ($v = $id('project')) visible_project($v, false);
    if ($v = $id('task')) visible_task($v, true);
    if (!can('cases.all')) {
        $vis = ['k.assigned_to = ?', 'k.created_by = ?'];
        array_push($args, $u['id'], $u['id']);
        if (sees_all()) $vis[] = 'k.client_id IS NOT NULL';
        else { $vis[] = 'c.owner_id = ?'; $args[] = $u['id']; }
        if (can('projects.all')) $vis[] = 'k.project_id IS NOT NULL';
        if (can('vendors.manage')) $vis[] = '(k.client_id IS NULL AND k.project_id IS NULL)';
        $where[] = '(' . implode(' OR ', $vis) . ')';
    }
    $status = $_GET['status'] ?? '';
    if ($status === 'open' || $status === 'completed') { $where[] = 'k.status = ?'; $args[] = $status; }
    if ($status === 'overdue') { $where[] = 'k.status = "open" AND k.due_date < CURDATE()'; }
    if (($_GET['mine'] ?? '') === '1') { $where[] = 'k.assigned_to = ?'; $args[] = $u['id']; }
    if (!empty($_GET['category'])) { $where[] = 'k.category = ?'; $args[] = (string) $_GET['category']; }
    if (($term = trim((string) ($_GET['q'] ?? ''))) !== '') {
        $like = '%' . $term . '%';
        $where[] = '(k.title LIKE ? OR k.description LIKE ? OR c.name LIKE ? OR v.name LIKE ? OR k.case_no = ? OR p.project_no = ?)';
        array_push($args, $like, $like, $like, $like, ctype_digit($term) ? (int) $term : -1, ctype_digit($term) ? (int) $term : -1);
    }
    $rows = q(CASE_SELECT . ($where ? ' WHERE ' . implode(' AND ', $where) : '') . ' ORDER BY k.status = "completed", k.case_date DESC, k.id DESC LIMIT 1000', $args)->fetchAll();
    json_out(array_map('case_row', $rows));
}

function cases_get(int $id): void
{
    visible_case($id);
    $k = case_row(q(CASE_SELECT . ' WHERE k.id = ?', [$id])->fetch());
    $k['contacts'] = q('SELECT ct.id, ct.name, ct.job_title, ct.email FROM case_contacts cc JOIN client_contacts ct ON ct.id = cc.contact_id WHERE cc.case_id = ? ORDER BY ct.name', [$id])->fetchAll();
    $k['can_edit'] = case_can_edit($k);
    $k['can_delete'] = is_admin() || can('cases.all') || (int) $k['created_by'] === current_user()['id'];
    json_out($k);
}

function case_can_edit(array $k): bool
{
    $u = current_user();
    if (is_admin() || can('cases.all') || (int) $k['assigned_to'] === $u['id'] || (int) $k['created_by'] === $u['id']) return true;
    if ($k['client_id']) {
        $owner = (int) q('SELECT owner_id FROM clients WHERE id = ?', [$k['client_id']])->fetchColumn();
        return $owner === $u['id'] || edits_all();
    }
    return can('vendors.manage');
}

/** Validated fields; links are checked against what the user may see. */
function case_fields(array $in, bool $partial, ?array $old = null): array
{
    $f = [];
    $has = fn(string $k) => !$partial || array_key_exists($k, $in);
    if ($has('title')) $f['title'] = str_field($in, 'title', 'Title', true, 200);
    if ($has('category')) $f['category'] = str_field($in, 'category', 'Category', false, 60);
    if ($has('priority')) $f['priority'] = enum_field($in, 'priority', ['low', 'normal', 'high'], 'Priority', 'normal');
    if ($has('status')) $f['status'] = enum_field($in, 'status', ['open', 'completed'], 'Status', 'open');
    if ($has('case_date')) $f['case_date'] = date_field($in, 'case_date', 'Date', false) ?? date('Y-m-d');
    if ($has('due_date')) $f['due_date'] = date_field($in, 'due_date', 'Due date', false);
    foreach (['description' => 'Description', 'client_action' => 'What the client asked for', 'internal_action' => 'Internal action',
              'reply' => 'Reply to the client', 'result' => 'Result'] as $k => $label) {
        if ($has($k)) $f[$k] = str_field($in, $k, $label, false, 20000);
    }
    if ($has('assigned_to')) $f['assigned_to'] = assignee_field($in, null);

    // Links: a task implies its project, a project its client.
    $link = fn(string $k) => array_key_exists($k, $in) ? ((int) ($in[$k] ?? 0) ?: null) : ($old[$k] ?? null);
    if (!$partial || array_intersect_key($in, array_flip(['client_id', 'project_id', 'task_id', 'vendor_id']))) {
        $taskId = $link('task_id'); $projectId = $link('project_id'); $clientId = $link('client_id'); $vendorId = $link('vendor_id');
        if ($taskId) { $t = visible_task($taskId, true); $projectId = (int) $t['project_id']; $vendorId = $vendorId ?: ((int) $t['vendor_id'] ?: null); }
        if ($projectId) { $p = visible_project($projectId, false); $clientId = (int) $p['client_id']; }
        if ($clientId) visible_client($clientId);
        if ($vendorId && !q('SELECT 1 FROM vendors WHERE id = ?', [$vendorId])->fetch()) json_fail('Vendor not found.', 422);
        if (!$clientId && !$vendorId) json_fail('Choose the client (or the vendor) this case is about.', 422);
        $f += ['client_id' => $clientId, 'project_id' => $projectId, 'task_id' => $taskId, 'vendor_id' => $vendorId];
    }
    return $f;
}

function case_contacts_save(int $caseId, array $in): void
{
    if (!array_key_exists('contact_ids', $in)) return;
    $clientId = (int) q('SELECT client_id FROM cases WHERE id = ?', [$caseId])->fetchColumn();
    q('DELETE FROM case_contacts WHERE case_id = ?', [$caseId]);
    foreach (array_unique(array_map('intval', (array) $in['contact_ids'])) as $cid) {
        if ($cid && q('SELECT 1 FROM client_contacts WHERE id = ? AND client_id = ?', [$cid, $clientId])->fetch()) {
            q('INSERT INTO case_contacts (case_id, contact_id) VALUES (?, ?)', [$caseId, $cid]);
        }
    }
}

function cases_create(): void
{
    $u = require_login();
    $in = body();
    $f = case_fields($in, false);
    $f['created_by'] = $u['id'];
    if ($f['assigned_to'] === null) $f['assigned_to'] = $u['id'];
    if ($f['status'] === 'completed') $f['completed_at'] = date('Y-m-d H:i:s');
    db()->beginTransaction();
    $f['case_no'] = (int) q('SELECT COALESCE(MAX(case_no), 0) + 1 FROM cases FOR UPDATE')->fetchColumn();
    q('INSERT INTO cases (' . implode(', ', array_keys($f)) . ') VALUES (' . implode(', ', array_fill(0, count($f), '?')) . ')', array_values($f));
    $id = (int) db()->lastInsertId();
    case_contacts_save($id, $in);
    db()->commit();
    log_event("Case #{$f['case_no']} opened: {$f['title']}", ['client_id' => $f['client_id'], 'project_id' => $f['project_id'], 'vendor_id' => $f['vendor_id']]);
    notify($f['assigned_to'], "{$u['name']} gave you case #{$f['case_no']}: {$f['title']}", '#/cases/' . $id);
    json_out(['id' => $id, 'case_no' => $f['case_no']], 201);
}

function cases_update(int $id): void
{
    $u = require_login();
    $old = visible_case($id);
    if (!case_can_edit($old)) json_fail('Only the person handling this case, its creator or the client owner can change it.', 403);
    $in = body();
    $f = case_fields($in, true, $old);
    if (isset($f['status']) && $f['status'] !== $old['status']) $f['completed_at'] = $f['status'] === 'completed' ? date('Y-m-d H:i:s') : null;
    if ($f) q('UPDATE cases SET ' . implode(', ', array_map(fn($k) => "$k = ?", array_keys($f))) . ' WHERE id = ?', [...array_values($f), $id]);
    case_contacts_save($id, $in);
    $links = ['client_id' => $f['client_id'] ?? $old['client_id'], 'project_id' => $f['project_id'] ?? $old['project_id'], 'vendor_id' => $f['vendor_id'] ?? $old['vendor_id']];
    if (($f['status'] ?? $old['status']) !== $old['status']) {
        log_event("Case #{$old['case_no']} " . ($f['status'] === 'completed' ? 'closed' : 'reopened') . ": {$old['title']}", $links);
        foreach (array_unique(array_filter([(int) $old['created_by'], (int) $old['assigned_to']])) as $who) {
            notify($who, "{$u['name']} " . ($f['status'] === 'completed' ? 'closed' : 'reopened') . " case #{$old['case_no']}: {$old['title']}", '#/cases/' . $id);
        }
    }
    if (array_key_exists('assigned_to', $f) && $f['assigned_to'] && (int) $f['assigned_to'] !== (int) $old['assigned_to']) {
        notify($f['assigned_to'], "{$u['name']} gave you case #{$old['case_no']}: " . ($f['title'] ?? $old['title']), '#/cases/' . $id);
    }
    json_out(['ok' => true]);
}

function cases_delete(int $id): void
{
    $k = visible_case($id);
    if (!is_admin() && !can('cases.all') && (int) $k['created_by'] !== current_user()['id']) json_fail('Only the person who opened the case or an admin can delete it.', 403);
    q('DELETE FROM cases WHERE id = ?', [$id]);
    documents_sweep();
    json_out(['ok' => true]);
}
