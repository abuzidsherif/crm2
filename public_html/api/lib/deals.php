<?php
declare(strict_types=1);

if (!defined('CRM')) { http_response_code(404); exit; }

/** Load a deal whose client the current user may see (or change, with $forWrite). */
function visible_deal(int $id, bool $forWrite): array
{
    $d = q('SELECT * FROM deals WHERE id = ?', [$id])->fetch();
    if (!$d) json_fail('Deal not found.', 404);
    visible_client((int) $d['client_id'], $forWrite);
    return $d;
}

function stage_field(array $in): string
{
    $s = (string) ($in['stage'] ?? 'lead');
    if (!in_array($s, STAGES, true)) json_fail('Unknown pipeline stage.', 422);
    return $s;
}

/** When a deal is won, record it in the client's purchase history once. */
function record_win(array $deal): void
{
    if (q('SELECT 1 FROM purchases WHERE deal_id = ?', [$deal['id']])->fetch()) return;
    q('INSERT INTO purchases (client_id, deal_id, description, amount, purchase_date, created_by) VALUES (?, ?, ?, ?, CURDATE(), ?)',
        [$deal['client_id'], $deal['id'], $deal['title'], $deal['value'], current_user()['id']]);
}

function deals_list(): void
{
    $u = require_login();
    $args = [];
    $where = [];
    if (!sees_all()) { $where[] = 'c.owner_id = ?'; $args[] = $u['id']; }
    if (!empty($_GET['owner']) && ctype_digit((string) $_GET['owner'])) { $where[] = 'c.owner_id = ?'; $args[] = (int) $_GET['owner']; }
    // Closed deals only for the last 90 days, so the board stays readable.
    $where[] = '(d.stage NOT IN ("won","lost") OR d.closed_at > (NOW() - INTERVAL 90 DAY))';
    $sql = 'SELECT d.*, c.name AS client_name, c.company AS client_company, c.owner_id, u.name AS owner_name
              FROM deals d
              JOIN clients c ON c.id = d.client_id
              LEFT JOIN users u ON u.id = c.owner_id
             WHERE ' . implode(' AND ', $where) . '
             ORDER BY d.updated_at DESC';
    $rows = q($sql, $args)->fetchAll();
    foreach ($rows as &$r) $r['can_edit'] = is_admin() || (int) $r['owner_id'] === $u['id'];
    json_out($rows);
}

function deals_create(): void
{
    require_login();
    $in = body();
    $clientId = (int) ($in['client_id'] ?? 0);
    visible_client($clientId, true);
    $title = str_field($in, 'title', 'Deal title', true, 200);
    $value = money_field($in, 'value', 'Value');
    $stage = stage_field($in);
    $close = date_field($in, 'expected_close', 'Expected close date');
    $notes = str_field($in, 'notes', 'Notes', false, 5000);
    $closed = in_array($stage, ['won', 'lost'], true) ? date('Y-m-d H:i:s') : null;

    db()->beginTransaction();
    q('INSERT INTO deals (client_id, title, value, stage, expected_close, notes, closed_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [$clientId, $title, $value, $stage, $close, $notes, $closed]);
    $id = (int) db()->lastInsertId();
    if ($stage === 'won') record_win(['id' => $id, 'client_id' => $clientId, 'title' => $title, 'value' => $value]);
    db()->commit();
    json_out(['id' => $id], 201);
}

function deals_update(int $id): void
{
    require_login();
    $d  = visible_deal($id, true);
    $in = body();
    $f  = [];
    if (array_key_exists('title', $in))          $f['title'] = str_field($in, 'title', 'Deal title', true, 200);
    if (array_key_exists('value', $in))          $f['value'] = money_field($in, 'value', 'Value');
    if (array_key_exists('expected_close', $in)) $f['expected_close'] = date_field($in, 'expected_close', 'Expected close date');
    if (array_key_exists('notes', $in))          $f['notes'] = str_field($in, 'notes', 'Notes', false, 5000);
    if (array_key_exists('stage', $in)) {
        $f['stage'] = stage_field($in);
        $wasClosed = in_array($d['stage'], ['won', 'lost'], true);
        $isClosed  = in_array($f['stage'], ['won', 'lost'], true);
        if ($isClosed && ($f['stage'] !== $d['stage'])) $f['closed_at'] = date('Y-m-d H:i:s');
        if (!$isClosed && $wasClosed) $f['closed_at'] = null;
    }
    if (!$f) json_out(['ok' => true]);

    db()->beginTransaction();
    $sets = implode(', ', array_map(fn($k) => "$k = ?", array_keys($f)));
    q("UPDATE deals SET $sets WHERE id = ?", [...array_values($f), $id]);
    $new = array_merge($d, $f);
    if (($f['stage'] ?? null) === 'won' && $d['stage'] !== 'won') record_win($new);
    db()->commit();

    // Tell the page whether a purchase was recorded, so it can say so.
    $purchase = q('SELECT id FROM purchases WHERE deal_id = ?', [$id])->fetchColumn();
    json_out(['ok' => true, 'purchase_id' => $purchase ? (int) $purchase : null]);
}

function deals_delete(int $id): void
{
    require_login();
    visible_deal($id, true);
    q('DELETE FROM deals WHERE id = ?', [$id]);
    json_out(['ok' => true]);
}
