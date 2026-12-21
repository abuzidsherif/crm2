<?php
declare(strict_types=1);

if (!defined('CRM')) { http_response_code(404); exit; }

const VENDOR_TYPES = ['freelancer', 'company'];
const VENDOR_STATUSES = ['approved', 'testing', 'inactive'];

function vendor_fields(array $in): array
{
    $f = [
        'name'            => str_field($in, 'name', 'Name', true, 160),
        'company'         => str_field($in, 'company', 'Company', false, 160),
        'vendor_type'     => enum_field($in, 'vendor_type', VENDOR_TYPES, 'Type', 'freelancer'),
        'status'          => enum_field($in, 'status', VENDOR_STATUSES, 'Status', 'testing'),
        'email'           => email_field($in, 'email', 'Email'),
        'mobile_phone'    => str_field($in, 'mobile_phone', 'Mobile phone', false, 60),
        'office_phone'    => str_field($in, 'office_phone', 'Office phone', false, 60),
        'country'         => str_field($in, 'country', 'Country', false, 80),
        'native_language' => str_field($in, 'native_language', 'Native language', false, 60),
        'address'         => str_field($in, 'address', 'Address', false, 500),
        'billing_address' => str_field($in, 'billing_address', 'Billing address', false, 500),
        'website'         => url_field($in, 'website', 'Website'),
        'linkedin'        => url_field($in, 'linkedin', 'LinkedIn'),
        'currency'        => currency_code_field($in, 'currency'),
        'payment_method'  => str_field($in, 'payment_method', 'Payment method', false, 60),
        'notes'           => str_field($in, 'notes', 'Notes', false, 10000),
    ];
    // Bank and payment details are for admins only.
    if (perm('vendors', 'payment') && array_key_exists('payment_details', $in)) $f['payment_details'] = str_field($in, 'payment_details', 'Payment details', false, 5000);
    return $f;
}

/** Rates: [{source, target, service, unit, rate, currency}] -> rows, or null when not sent. */
function vendor_rates_field(array $in): ?array
{
    if (!array_key_exists('rates', $in)) return null;
    // Same shape and rules as a client's language pairs with rates.
    $rows = language_pairs_field(['language_pairs' => $in['rates']]);
    return $rows;
}

function save_vendor_rates(int $vendorId, array $rows): void
{
    q('DELETE FROM vendor_rates WHERE vendor_id = ?', [$vendorId]);
    foreach ($rows as $r) {
        q('INSERT INTO vendor_rates (vendor_id, source_lang, target_lang, service, unit, rate, currency) VALUES (?, ?, ?, ?, ?, ?, ?)', [$vendorId, ...$r]);
    }
}

function vendors_list(): void
{
    require_login();
    $scope = perm('vendors', 'view');
    $rows = q('SELECT v.id, v.name, v.company, v.vendor_type, v.status, v.email, v.mobile_phone, v.country, v.native_language, v.currency,
                      COALESCE(t.cnt, 0) AS task_count, COALESCE(t.open_cnt, 0) AS open_tasks, t.avg_rating, t.rated, t.last_task
                 FROM vendors v
                 LEFT JOIN (SELECT vendor_id, COUNT(*) cnt, SUM(status IN ("todo","in_progress","on_hold")) open_cnt,
                                   ROUND(AVG(rating), 1) avg_rating, COUNT(rating) rated, MAX(due_date) last_task
                              FROM project_tasks WHERE vendor_id IS NOT NULL AND status <> "cancelled" GROUP BY vendor_id) t ON t.vendor_id = v.id
                WHERE ' . ($scope === 'none' ? 'v.status <> "inactive"' : scope_sql($scope, ['v.created_by'])) . '
                ORDER BY v.name')->fetchAll();
    if ($scope === 'none') {
        // People who cannot open the vendor list still pick vendors for tasks: names only.
        $rows = array_map(fn($v) => ['id' => $v['id'], 'name' => $v['name'], 'status' => $v['status'], 'currency' => $v['currency'], 'picker_only' => true], $rows);
    }
    $rates = [];
    foreach (q('SELECT vendor_id, source_lang AS source, target_lang AS target, service, unit, rate, currency FROM vendor_rates ORDER BY source_lang, target_lang, service')->fetchAll() as $r) {
        $rates[(int) $r['vendor_id']][] = $r;
    }
    foreach ($rows as &$v) $v['rates'] = $rates[(int) $v['id']] ?? [];
    json_out($rows);
}

function vendor_row(int $id, ?string $action = 'view'): array
{
    $v = q('SELECT v.*, u.name AS created_by_name FROM vendors v LEFT JOIN users u ON u.id = v.created_by WHERE v.id = ?', [$id])->fetch();
    if (!$v) json_fail('Vendor not found.', 404);
    if ($action !== null && !in_scope(perm('vendors', $action), [$v['created_by']])) {
        if ($action === 'view') json_fail('Vendor not found.', 404);
        json_fail('Your role cannot ' . $action . ' this vendor.', 403);
    }
    return $v;
}

function vendors_get(int $id): void
{
    $u = require_login();
    $v = vendor_row($id);
    if (!perm('vendors', 'payment')) unset($v['payment_details']);
    $v['rates'] = q('SELECT source_lang AS source, target_lang AS target, service, unit, rate, currency FROM vendor_rates
                      WHERE vendor_id = ? ORDER BY source_lang, target_lang, service', [$id])->fetchAll();
    // Their tasks, limited to projects this person may see.
    $args = [$id];
    $where = '';
    $where = ' AND ' . project_scope_sql();
    $v['tasks'] = q("SELECT t.id, t.task_type, t.source_lang, t.target_lang, t.due_date, t.status, t.title,
                            (SELECT GROUP_CONCAT(CONCAT(FORMAT(volume, 0), ' ', unit, ' × ', TRIM(TRAILING '.' FROM TRIM(TRAILING '0' FROM rate))) SEPARATOR ' + ') FROM task_services ts WHERE ts.task_id = t.id AND ts.kind IN ('vendor','over_quota')) AS lines_summary,
                            t.vendor_cost, t.rating, p.id AS project_id, p.project_no, p.title AS project_title, p.currency, c.name AS client_name
                       FROM project_tasks t JOIN projects p ON p.id = t.project_id JOIN clients c ON c.id = p.client_id
                      WHERE t.vendor_id = ?$where ORDER BY t.due_date DESC, t.id DESC LIMIT 500", $args)->fetchAll();
    foreach ($v['tasks'] as &$t) $t['currency'] = $t['currency'] ?: cfg('currency', 'USD');
    unset($t);
    $s = q('SELECT ROUND(AVG(rating), 1) avg_rating, COUNT(rating) rated, COUNT(*) cnt FROM project_tasks
             WHERE vendor_id = ? AND status <> "cancelled"', [$id])->fetch();
    $v += $s;
    $v['can_delete'] = in_scope(perm('vendors', 'delete'), [$v['created_by']]);
    $v['can_edit'] = in_scope(perm('vendors', 'edit'), [$v['created_by']]);
    $v['can_pay'] = perm('vendors', 'payment');
    json_out($v);
}

function vendors_create(): void
{
    $u = require_create('vendors');
    $in = body();
    $f = vendor_fields($in);
    $f['created_by'] = $u['id'];
    $rates = vendor_rates_field($in) ?? [];
    db()->beginTransaction();
    q('INSERT INTO vendors (' . implode(', ', array_keys($f)) . ') VALUES (' . implode(', ', array_fill(0, count($f), '?')) . ')', array_values($f));
    $id = (int) db()->lastInsertId();
    save_vendor_rates($id, $rates);
    db()->commit();
    json_out(['id' => $id], 201);
}

function vendors_update(int $id): void
{
    require_login();
    vendor_row($id, 'edit');
    $in = body();
    $f = vendor_fields($in);
    $rates = vendor_rates_field($in);
    db()->beginTransaction();
    $sets = implode(', ', array_map(fn($k) => "$k = ?", array_keys($f)));
    q("UPDATE vendors SET $sets WHERE id = ?", [...array_values($f), $id]);
    if ($rates !== null) save_vendor_rates($id, $rates);
    db()->commit();
    json_out(['ok' => true]);
}

function vendors_delete(int $id): void
{
    require_login();
    $v = vendor_row($id, 'delete');
    q('DELETE FROM vendors WHERE id = ?', [$id]);
    audit('delete', "Deleted the vendor {$v['name']}");   // their tasks stay, without a vendor
    documents_sweep();
    json_out(['ok' => true]);
}
