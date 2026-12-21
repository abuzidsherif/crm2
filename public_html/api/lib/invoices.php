<?php
declare(strict_types=1);

if (!defined('CRM')) { http_response_code(404); exit; }

/*
 * Invoices. Client invoices come from a client's projects; who may see or change
 * them follows the client (owner or admin). Vendor invoices (what we owe
 * vendors for their tasks) are for admins only.
 */

const INVOICE_STATUSES = ['open', 'paid', 'cancelled'];
const COMPANY_KEYS = ['company_legal_name', 'company_address', 'company_tax_id', 'company_email', 'company_phone', 'company_website',
                      'bank_details', 'invoice_footer', 'invoice_terms_days', 'default_tax_rate', 'quote_valid_days', 'quote_terms'];

function settings_all(): array
{
    $out = array_fill_keys(COMPANY_KEYS, '');
    foreach (q('SELECT k, v FROM settings')->fetchAll() as $r) if (array_key_exists($r['k'], $out)) $out[$r['k']] = (string) $r['v'];
    if ($out['company_legal_name'] === '') $out['company_legal_name'] = (string) cfg('company_name', '');
    return $out;
}

function settings_get(): void
{
    require_login();
    json_out(settings_all() + ['main_currency' => cfg('currency', 'USD')]);
}

function settings_update(): void
{
    require_perm('settings');
    $in = body();
    $lims = ['company_address' => 500, 'bank_details' => 2000, 'invoice_footer' => 1000, 'quote_terms' => 5000];
    foreach (COMPANY_KEYS as $k) {
        if (!array_key_exists($k, $in)) continue;
        $v = trim((string) $in[$k]);
        if (mb_strlen($v) > ($lims[$k] ?? 190)) json_fail('One of the company details is too long.', 422);
        if ($k === 'invoice_terms_days' && $v !== '' && (!ctype_digit($v) || (int) $v > 365)) json_fail('Payment terms must be 0 to 365 days.', 422);
        if ($k === 'quote_valid_days' && $v !== '' && (!ctype_digit($v) || (int) $v > 365)) json_fail('Quote validity must be 0 to 365 days.', 422);
        if ($k === 'default_tax_rate' && $v !== '' && (!is_numeric($v) || (float) $v < 0 || (float) $v > 100)) json_fail('Tax rate must be 0 to 100%.', 422);
        if ($k === 'company_email' && $v !== '' && !filter_var($v, FILTER_VALIDATE_EMAIL)) json_fail('Company email is not valid.', 422);
        q('INSERT INTO settings (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)', [$k, $v]);
        $changed[] = $k;
    }
    if (!empty($changed)) audit('settings', 'Changed company details', implode(', ', $changed));
    json_out(['ok' => true]);
}

function invoice_overdue(array $i): bool
{
    return $i['status'] === 'open' && $i['due_date'] && $i['due_date'] < date('Y-m-d');
}

/** May the current user see (or change) this invoice? Fails with 404 otherwise. */
function visible_invoice(int $id, bool $forWrite = false): array
{
    $i = q('SELECT i.*, c.owner_id FROM invoices i LEFT JOIN clients c ON c.id = i.client_id WHERE i.id = ?', [$id])->fetch();
    if (!$i) json_fail('Invoice not found.', 404);
    if (!invoice_allowed($i, $forWrite ? 'edit' : 'view')) json_fail('Invoice not found.', 404);
    unset($i['owner_id']);
    return $i;
}

/** Client invoices: the client's owner and whoever made it. Vendor invoices: whoever recorded it. */
function invoice_allowed(array $i, string $action): bool
{
    $mod = $i['kind'] === 'vendor' ? 'vendor_invoices' : 'invoices';
    $people = $i['kind'] === 'vendor' ? [$i['created_by']] : [$i['owner_id'] ?? null, $i['created_by']];
    $scope = $action === 'view' ? view_scope($mod) : perm($mod, $action);
    if (in_scope($scope, $people)) return true;
    return $action !== 'delete' && share_ok('invoice', (int) $i['id'], $action === 'edit');
}

function invoices_list(): void
{
    $u = require_login();
    $kind = ($_GET['kind'] ?? 'client') === 'vendor' ? 'vendor' : 'client';
    $mod = $kind === 'vendor' ? 'vendor_invoices' : 'invoices';
    $where = ['i.kind = ?']; $args = [$kind];
    $where[] = '(' . scope_sql(view_scope($mod), $kind === 'vendor' ? ['i.created_by'] : ['c.owner_id', 'i.created_by']) . ' OR ' . shared_sql('invoice', 'i.id') . ')';
    if (!empty($_GET['client']) && ctype_digit((string) $_GET['client'])) { $where[] = 'i.client_id = ?'; $args[] = (int) $_GET['client']; }
    if (!empty($_GET['vendor']) && ctype_digit((string) $_GET['vendor'])) { $where[] = 'i.vendor_id = ?'; $args[] = (int) $_GET['vendor']; }
    $rows = q('SELECT i.id, i.kind, i.invoice_no, i.client_id, i.vendor_id, i.vendor_ref, i.status, i.issue_date, i.due_date, i.currency,
                      i.total, i.paid_date, i.is_sample, c.name AS client_name, v.name AS vendor_name,
                      (SELECT COUNT(DISTINCT COALESCE(l.project_id, l.task_id)) FROM invoice_lines l WHERE l.invoice_id = i.id) AS items
                 FROM invoices i LEFT JOIN clients c ON c.id = i.client_id LEFT JOIN vendors v ON v.id = i.vendor_id
                WHERE ' . implode(' AND ', $where) . ' ORDER BY i.issue_date DESC, i.id DESC LIMIT 5000', $args)->fetchAll();
    $main = cfg('currency', 'USD');
    foreach ($rows as &$r) { $r['overdue'] = invoice_overdue($r); $r['currency'] = $r['currency'] ?: $main; }
    json_out($rows);
}

function invoices_get(int $id): void
{
    require_login();
    $i = visible_invoice($id);
    $i = q('SELECT i.*, c.name AS client_name, c.company AS client_company, c.address AS client_address, c.billing_address AS client_billing,
                   c.email AS client_email, c.country AS client_country, v.name AS vendor_name, v.company AS vendor_company,
                   v.billing_address AS vendor_billing, v.email AS vendor_email, v.country AS vendor_country, v.payment_method AS vendor_payment_method,
                   u.name AS created_by_name
              FROM invoices i LEFT JOIN clients c ON c.id = i.client_id LEFT JOIN vendors v ON v.id = i.vendor_id
              LEFT JOIN users u ON u.id = i.created_by WHERE i.id = ?', [$id])->fetch();
    $i['currency'] = $i['currency'] ?: cfg('currency', 'USD');
    $i['overdue'] = invoice_overdue($i);
    $i['lines'] = q('SELECT l.*, p.project_no, p.purchase_order FROM invoice_lines l LEFT JOIN projects p ON p.id = l.project_id
                      WHERE l.invoice_id = ? ORDER BY l.position, l.id', [$id])->fetchAll();
    // Client PO numbers of the projects on it, for the printed invoice.
    $i['purchase_orders'] = array_values(array_unique(array_filter(array_column($i['lines'], 'purchase_order'))));
    $i['company'] = settings_all();
    $i['owner_id'] = $i['client_id'] ? q('SELECT owner_id FROM clients WHERE id = ?', [$i['client_id']])->fetchColumn() : null;
    $i['can_edit'] = invoice_allowed($i, 'edit');
    $i['can_delete'] = invoice_allowed($i, 'delete');
    $i['can_share'] = $i['can_edit'];
    unset($i['owner_id']);
    json_out($i);
}

/** Projects of a client not on an invoice yet, or a vendor's tasks not on a vendor invoice yet, with the lines they'd add. */
function invoiceable(): void
{
    require_login();
    $main = cfg('currency', 'USD');
    if (!empty($_GET['client'])) {
        $cid = (int) $_GET['client'];
        visible_client($cid, true);
        $rows = q('SELECT p.id, p.project_no, p.title, p.status, p.purchase_order, p.start_date, p.due_date, p.currency
                     FROM projects p WHERE p.client_id = ? AND p.invoice_id IS NULL AND p.status <> "cancelled"
                    ORDER BY p.due_date DESC, p.project_no DESC', [$cid])->fetchAll();
        foreach ($rows as &$p) {
            $p['currency'] = $p['currency'] ?: $main;
            $p['lines'] = q('SELECT service, source_lang, target_lang, price_unit AS unit, rate, volume AS quantity, cost AS amount
                               FROM project_services WHERE project_id = ? ORDER BY position', [$p['id']])->fetchAll();
            $p['total'] = array_sum(array_column($p['lines'], 'amount'));
        }
        json_out($rows);
    }
    require_perm('vendor_invoices');
    $vid = (int) ($_GET['vendor'] ?? 0);
    $rows = q('SELECT t.id, t.task_type, t.title, t.status, t.source_lang, t.target_lang, t.due_date, p.id AS project_id, p.project_no,
                      p.title AS project_title, p.currency
                 FROM project_tasks t JOIN projects p ON p.id = t.project_id
                WHERE t.vendor_id = ? AND t.vendor_invoice_id IS NULL AND t.status <> "cancelled"
                ORDER BY t.due_date DESC, t.id DESC', [$vid])->fetchAll();
    foreach ($rows as &$t) {
        $t['currency'] = $t['currency'] ?: $main;
        $t['lines'] = q('SELECT service, source_lang, target_lang, unit, rate, volume AS quantity, cost AS amount FROM task_services
                          WHERE task_id = ? AND kind IN ("vendor","over_quota") ORDER BY position', [$t['id']])->fetchAll();
        $t['total'] = array_sum(array_column($t['lines'], 'amount'));
    }
    json_out(array_values(array_filter($rows, fn($t) => $t['lines'])));
}

function next_invoice_no(string $kind): string
{
    $prefix = ($kind === 'vendor' ? 'BILL-' : 'INV-') . date('Y') . '-';
    $nos = q('SELECT invoice_no FROM invoices WHERE kind = ? AND invoice_no LIKE ?', [$kind, $prefix . '%'])->fetchAll(PDO::FETCH_COLUMN);
    $max = 0;
    foreach ($nos as $no) if (preg_match('/^' . preg_quote($prefix, '/') . '(\d+)$/', $no, $m)) $max = max($max, (int) $m[1]);
    return $prefix . str_pad((string) ($max + 1), 4, '0', STR_PAD_LEFT);
}

/** Lines from input: [{description, quantity, unit, rate, project_id?, task_id?}]. Amount = quantity × rate. */
function invoice_lines_field(array $in): array
{
    if (!is_array($in['lines'] ?? null)) json_fail('Add at least one line.', 422);
    $out = [];
    foreach ($in['lines'] as $i => $l) {
        $n = $i + 1;
        $desc = trim(preg_replace('/[\x00-\x1F\x7F]+/u', ' ', (string) ($l['description'] ?? '')));
        if ($desc === '' && ($l['rate'] ?? '') === '' && ($l['quantity'] ?? '') === '') continue;
        if ($desc === '') json_fail("Line $n needs a description.", 422);
        if (mb_strlen($desc) > 300) json_fail("Line $n's description is too long.", 422);
        $qty = str_replace([',', ' '], '', (string) ($l['quantity'] ?? '1'));
        if ($qty === '') $qty = '1';
        if (!is_numeric($qty) || abs((float) $qty) > 999999999) json_fail("Quantity on line $n must be a number.", 422);
        $rate = str_replace([',', ' '], '', (string) ($l['rate'] ?? '0'));
        if ($rate === '' ) $rate = '0';
        // Negative rates are allowed, for discounts and credits.
        if (!is_numeric($rate) || abs((float) $rate) > 99999999) json_fail("Rate on line $n must be a number.", 422);
        $out[] = [
            'project_id' => !empty($l['project_id']) ? (int) $l['project_id'] : null,
            'task_id' => !empty($l['task_id']) ? (int) $l['task_id'] : null,
            'description' => $desc,
            'quantity' => round((float) $qty, 2),
            'unit' => mb_substr(trim((string) ($l['unit'] ?? '')), 0, 30) ?: null,
            'rate' => round((float) $rate, 4),
            'amount' => round((float) $qty * (float) $rate, 2),
        ];
    }
    if (!$out) json_fail('Add at least one line.', 422);
    if (count($out) > 300) json_fail('An invoice can have at most 300 lines.', 422);
    return $out;
}

/** Check the projects/tasks on the lines belong to this client/vendor and aren't on another invoice. */
function check_line_links(array $inv, array $lines, ?int $exceptId): void
{
    foreach ($lines as $l) {
        if ($inv['kind'] === 'client' && $l['project_id']) {
            $p = q('SELECT client_id, invoice_id, currency FROM projects WHERE id = ?', [$l['project_id']])->fetch();
            if (!$p || (int) $p['client_id'] !== (int) $inv['client_id']) json_fail("A project on this invoice doesn't belong to this client.", 422);
            $main = strtoupper((string) cfg('currency', 'USD'));
            $pc = $p['currency'] && strtoupper($p['currency']) !== $main ? strtoupper($p['currency']) : null;
            if ($pc !== ($inv['currency'] ?? null)) json_fail("A project on this invoice is priced in a different currency from the invoice.", 422);
            if ($p['invoice_id'] && (int) $p['invoice_id'] !== $exceptId) json_fail('A project on this invoice is already on another invoice.', 422);
        }
        if ($inv['kind'] === 'vendor' && $l['task_id']) {
            $t = q('SELECT vendor_id, vendor_invoice_id FROM project_tasks WHERE id = ?', [$l['task_id']])->fetch();
            if (!$t || (int) $t['vendor_id'] !== (int) $inv['vendor_id']) json_fail("A task on this invoice isn't this vendor's.", 422);
            if ($t['vendor_invoice_id'] && (int) $t['vendor_invoice_id'] !== $exceptId) json_fail('A task on this invoice is already on another vendor invoice.', 422);
        }
    }
}

function save_invoice_lines(int $id, string $kind, ?string $no, array $lines, float $taxRate): void
{
    q('DELETE FROM invoice_lines WHERE invoice_id = ?', [$id]);
    foreach ($lines as $pos => $l) {
        q('INSERT INTO invoice_lines (invoice_id, position, project_id, task_id, description, quantity, unit, rate, amount) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [$id, $pos, $kind === 'client' ? $l['project_id'] : null, $kind === 'vendor' ? $l['task_id'] : null,
           $l['description'], $l['quantity'], $l['unit'], $l['rate'], $l['amount']]);
    }
    $sub = round(array_sum(array_column($lines, 'amount')), 2);
    $tax = round($sub * $taxRate / 100, 2);
    q('UPDATE invoices SET subtotal = ?, tax_amount = ?, total = ? WHERE id = ?', [$sub, $tax, $sub + $tax, $id]);
    invoice_relink($id);
}

/** Mark the projects or tasks on an invoice as invoiced (and free the ones taken off it, or all when cancelled). */
function invoice_relink(int $id): void
{
    $i = q('SELECT kind, invoice_no, status FROM invoices WHERE id = ?', [$id])->fetch();
    if ($i['kind'] === 'client') {
        q('UPDATE projects SET invoice_no = IF(invoice_no = ?, NULL, invoice_no), invoice_id = NULL WHERE invoice_id = ?', [$i['invoice_no'], $id]);
        if ($i['status'] !== 'cancelled') {
            q('UPDATE projects SET invoice_id = ?, invoice_no = ? WHERE id IN (SELECT project_id FROM invoice_lines WHERE invoice_id = ? AND project_id IS NOT NULL)', [$id, $i['invoice_no'], $id]);
        }
    } else {
        q('UPDATE project_tasks SET vendor_invoice_id = NULL WHERE vendor_invoice_id = ?', [$id]);
        if ($i['status'] !== 'cancelled') {
            q('UPDATE project_tasks SET vendor_invoice_id = ? WHERE id IN (SELECT task_id FROM invoice_lines WHERE invoice_id = ? AND task_id IS NOT NULL)', [$id, $id]);
        }
    }
}

function invoice_header_fields(array $in, string $kind): array
{
    $f = [
        'issue_date' => date_field($in, 'issue_date', 'Invoice date', true),
        'due_date'   => date_field($in, 'due_date', 'Due date'),
        'notes'      => str_field($in, 'notes', 'Notes', false, 5000),
        'vendor_ref' => $kind === 'vendor' ? str_field($in, 'vendor_ref', "Vendor's invoice number", false, 60) : null,
    ];
    if ($f['due_date'] && $f['due_date'] < $f['issue_date']) json_fail("The due date can't be before the invoice date.", 422);
    $cur = currency_code_field($in, 'currency');
    $f['currency'] = $cur === null || $cur === strtoupper((string) cfg('currency', 'USD')) ? null : $cur;
    $tax = str_replace([',', ' ', '%'], '', (string) ($in['tax_rate'] ?? '0'));
    if ($tax === '') $tax = '0';
    if (!is_numeric($tax) || (float) $tax < 0 || (float) $tax > 100) json_fail('Tax rate must be 0 to 100%.', 422);
    $f['tax_rate'] = round((float) $tax, 2);
    return $f;
}

function invoice_no_field(array $in, string $kind, ?int $exceptId): ?string
{
    $no = trim((string) ($in['invoice_no'] ?? ''));
    if ($no === '') return null;
    if (mb_strlen($no) > 40 || !preg_match('/^[\p{L}\p{N}\-\/._ #]+$/u', $no)) json_fail('Invoice number can use letters, numbers, - / . _ and #.', 422);
    $dup = q('SELECT id FROM invoices WHERE kind = ? AND invoice_no = ?', [$kind, $no])->fetchColumn();
    if ($dup && (int) $dup !== $exceptId) json_fail("Invoice number $no is already used.", 422);
    return $no;
}

function invoices_create(): void
{
    $in = body();
    $kind = ($in['kind'] ?? '') === 'vendor' ? 'vendor' : 'client';
    $u = require_create($kind === 'vendor' ? 'vendor_invoices' : 'invoices');
    $inv = ['kind' => $kind, 'client_id' => null, 'vendor_id' => null];
    if ($kind === 'client') {
        $inv['client_id'] = (int) ($in['client_id'] ?? 0);
        visible_client($inv['client_id']);
    } else {
        $inv['vendor_id'] = (int) ($in['vendor_id'] ?? 0);
        if (!q('SELECT 1 FROM vendors WHERE id = ?', [$inv['vendor_id']])->fetch()) json_fail('Choose a vendor.', 422);
    }
    $f = invoice_header_fields($in, $kind);
    $lines = invoice_lines_field($in);
    check_line_links($inv + ['currency' => $f['currency']], $lines, null);
    db()->beginTransaction();
    $f += $inv + ['invoice_no' => invoice_no_field($in, $kind, null) ?? next_invoice_no($kind), 'created_by' => $u['id']];
    q('INSERT INTO invoices (' . implode(', ', array_keys($f)) . ') VALUES (' . implode(', ', array_fill(0, count($f), '?')) . ')', array_values($f));
    $id = (int) db()->lastInsertId();
    save_invoice_lines($id, $kind, $f['invoice_no'], $lines, (float) $f['tax_rate']);
    log_event(($kind === 'client' ? 'Invoice ' : 'Vendor invoice ') . $f['invoice_no'] . ' created', $inv + ['invoice_id' => $id]);
    db()->commit();
    json_out(['id' => $id, 'invoice_no' => $f['invoice_no']], 201);
}

function invoices_update(int $id): void
{
    require_login();
    $i = visible_invoice($id, true);
    $in = body();
    db()->beginTransaction();
    // Status changes: paid (with date and method), cancelled, or back to open.
    if (array_key_exists('status', $in)) {
        $st = enum_field($in, 'status', INVOICE_STATUSES, 'Status', 'open');
        if ($i['status'] === 'cancelled' && $st !== 'cancelled' && !array_key_exists('lines', $in)) {
            // Bringing a cancelled invoice back: its projects or tasks must still be free.
            $old = q('SELECT project_id, task_id FROM invoice_lines WHERE invoice_id = ?', [$id])->fetchAll();
            check_line_links($i, $old, $id);
        }
        $set = ['status' => $st, 'paid_date' => null, 'payment_method' => null, 'payment_note' => null];
        if ($st === 'paid') {
            $set['paid_date'] = date_field($in, 'paid_date', 'Payment date') ?? date('Y-m-d');
            $set['payment_method'] = str_field($in, 'payment_method', 'Payment method', false, 60);
            $set['payment_note'] = str_field($in, 'payment_note', 'Payment note', false, 255);
        }
        q('UPDATE invoices SET ' . implode(', ', array_map(fn($k) => "$k = ?", array_keys($set))) . ' WHERE id = ?', [...array_values($set), $id]);
        invoice_relink($id);
        if ($st !== $i['status']) {
            $what = ['paid' => 'paid', 'cancelled' => 'cancelled', 'open' => $i['status'] === 'paid' ? 'marked unpaid' : 'reopened'][$st] ?? $st;
            $how = $st === 'paid' ? trim(($set['payment_method'] ?? '') . ' ' . ($set['paid_date'] ? 'on ' . $set['paid_date'] : '')) : '';
            log_event(($i['kind'] === 'client' ? 'Invoice ' : 'Vendor invoice ') . "{$i['invoice_no']} $what",
                      ['client_id' => $i['client_id'], 'vendor_id' => $i['vendor_id'], 'invoice_id' => $id], $how ?: null);
        }
    }
    if (array_key_exists('lines', $in)) {
        if ($i['status'] !== 'open' && ($in['status'] ?? $i['status']) !== 'open') json_fail('Reopen the invoice before changing it.', 422);
        $f = invoice_header_fields($in, $i['kind']);
        $no = invoice_no_field($in, $i['kind'], $id);
        if ($no !== null) $f['invoice_no'] = $no;
        $lines = invoice_lines_field($in);
        check_line_links(['currency' => $f['currency']] + $i, $lines, $id);
        q('UPDATE invoices SET ' . implode(', ', array_map(fn($k) => "$k = ?", array_keys($f))) . ' WHERE id = ?', [...array_values($f), $id]);
        if ($no !== null && $no !== $i['invoice_no'] && $i['kind'] === 'client') q('UPDATE projects SET invoice_no = NULL WHERE invoice_id = ?', [$id]);
        save_invoice_lines($id, $i['kind'], $f['invoice_no'] ?? $i['invoice_no'], $lines, (float) $f['tax_rate']);
    }
    db()->commit();
    json_out(['ok' => true]);
}

function invoices_delete(int $id): void
{
    require_login();
    $i = visible_invoice($id);
    $i['owner_id'] = $i['client_id'] ? q('SELECT owner_id FROM clients WHERE id = ?', [$i['client_id']])->fetchColumn() : null;
    if (!invoice_allowed($i, 'delete')) json_fail('Your role cannot delete this invoice.', 403);
    audit('delete', "Deleted invoice {$i['invoice_no']}");
    db()->beginTransaction();
    q('DELETE FROM record_shares WHERE record_type = "invoice" AND record_id = ?', [$id]);
    q('UPDATE invoices SET status = "cancelled" WHERE id = ?', [$id]);
    invoice_relink($id);                          // frees its projects or tasks
    q('DELETE FROM invoices WHERE id = ?', [$id]);
    db()->commit();
    json_out(['ok' => true]);
}
