<?php
declare(strict_types=1);

if (!defined('CRM')) { http_response_code(404); exit; }

/*
 * Reports for a date range, as in the old system (leads added, leads converted, quotes,
 * activities, cases, client and vendor invoices, expenses, project manager production,
 * tasks and vendor production). Each report only lists records the person may see,
 * using the same rules as the module's own list.
 *
 * GET reports?type=...&from=YYYY-MM-DD&to=YYYY-MM-DD[&vendor=&manager=&owner=&status=]
 *   → {title, columns: [{key, label, kind}], rows: [...], totals: {...}, filters: {...}}
 */

const REPORT_TYPES = [
    'leads_added'       => ['Leads added', 'clients'],
    'leads_converted'   => ['Leads converted to clients', 'clients'],
    'quotes'            => ['Quotes', 'quotes'],
    'activities'        => ['Activities', 'activities'],
    'cases'             => ['Cases', 'cases'],
    'client_invoices'   => ['Client invoices', 'invoices'],
    'vendor_invoices'   => ['Vendor invoices', 'vendor_invoices'],
    'expenses'          => ['Expenses', 'expenses'],
    'pm_production'     => ['Project manager production', 'projects'],
    'tasks'             => ['Tasks', 'tasks'],
    'vendor_production' => ['Vendor production', 'tasks'],
];

function reports_types(): void
{
    require_login();
    if (perm('reports', 'view') === 'none') json_fail('Your role cannot open reports.', 403);
    $out = [];
    foreach (REPORT_TYPES as $k => [$label, $mod]) {
        $ok = $mod === 'expenses' ? (perm('expenses', 'approve') || perm('expenses', 'view') !== 'none') : view_scope($mod) !== 'none';
        if ($ok) $out[] = ['id' => $k, 'label' => $label];
    }
    $managers = q('SELECT DISTINCT u.id, u.name FROM projects p JOIN users u ON u.id = p.manager_id ORDER BY u.name')->fetchAll();
    $vendors = perm('vendors', 'view') !== 'none' || view_scope('tasks') !== 'none' ? q('SELECT id, name FROM vendors ORDER BY name')->fetchAll() : [];
    $owners = q('SELECT id, name FROM users WHERE active = 1 ORDER BY name')->fetchAll();
    json_out(['types' => $out, 'managers' => $managers, 'vendors' => $vendors, 'owners' => $owners, 'currency' => cfg('currency', 'USD')]);
}

function reports_run(): void
{
    require_login();
    if (perm('reports', 'view') === 'none') json_fail('Your role cannot open reports.', 403);
    $type = (string) ($_GET['type'] ?? '');
    if (!isset(REPORT_TYPES[$type])) json_fail('Choose a report.', 422);
    [$title, $mod] = REPORT_TYPES[$type];
    $isDate = fn($s) => is_string($s) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $s);
    $from = $isDate($_GET['from'] ?? null) ? $_GET['from'] : date('Y-m-01');
    $to = $isDate($_GET['to'] ?? null) ? $_GET['to'] : date('Y-m-d');
    if ($from > $to) [$from, $to] = [$to, $from];
    $int = fn($k) => !empty($_GET[$k]) && ctype_digit((string) $_GET[$k]) ? (int) $_GET[$k] : null;
    $vendor = $int('vendor'); $manager = $int('manager'); $owner = $int('owner');
    $status = preg_replace('/[^a-z_]/', '', (string) ($_GET['status'] ?? ''));
    $range = [$from, $to];
    $main = cfg('currency', 'USD');
    $extra = ''; $args = $range;
    $add = function (string $sql, $v) use (&$extra, &$args) { $extra .= " AND $sql"; $args[] = $v; };

    switch ($type) {
        case 'leads_added':
        case 'leads_converted':
            $dateCol = $type === 'leads_added' ? 'c.created_at' : 'c.converted_at';
            if ($owner) $add('c.owner_id = ?', $owner);
            if ($type === 'leads_added' && $status) $add('c.lead_status = ?', $status);
            $rows = q("SELECT DATE($dateCol) AS day, c.id, c.name, c.company, c.lead_status, c.country, c.company_size, c.client_type,
                              o.name AS owner_name, cb.name AS created_by_name, ls.name AS source,
                              (SELECT COUNT(*) FROM projects p WHERE p.client_id = c.id) AS projects,
                              (SELECT COALESCE(SUM(ps.cost * p.exchange_rate), 0) FROM projects p JOIN project_services ps ON ps.project_id = p.id WHERE p.client_id = c.id) AS project_value
                         FROM clients c LEFT JOIN users o ON o.id = c.owner_id LEFT JOIN users cb ON cb.id = c.created_by
                         LEFT JOIN lookups ls ON ls.id = c.lead_source_id
                        WHERE DATE($dateCol) BETWEEN ? AND ? AND " . client_scope_sql('c') . "$extra ORDER BY $dateCol", $args)->fetchAll();
            $cols = $type === 'leads_added'
                ? [['day', 'Date', 'date'], ['name', 'Lead', 'link:clients'], ['company', 'Company'], ['lead_status', 'Status', 'lead_status'], ['source', 'Source'],
                   ['created_by_name', 'Added by'], ['owner_name', 'Owner'], ['country', 'Country'], ['company_size', 'Company size'], ['client_type', 'Type']]
                : [['day', 'Converted', 'date'], ['name', 'Client', 'link:clients'], ['company', 'Company'], ['owner_name', 'Owner'], ['country', 'Country'],
                   ['company_size', 'Company size'], ['projects', 'Projects', 'num'], ['project_value', "Project value ($main)", 'money']];
            $totals = ['count' => count($rows), 'sums' => $type === 'leads_converted' ? ['project_value' => [$main => array_sum(array_column($rows, 'project_value'))], 'projects' => array_sum(array_column($rows, 'projects'))] : []];
            break;

        case 'quotes':
            if ($owner) $add('(c.owner_id = ? )', $owner);
            if ($status) $add('q.status = ?', $status);
            $rows = q('SELECT q.issue_date AS day, q.id, q.quote_no, q.title, q.status, q.total, q.currency, ROUND(q.subtotal * q.exchange_rate, 2) AS value_base,
                              q.lost_reason, c.id AS client_id, c.name AS client_name, ct.name AS contact_name, cb.name AS created_by_name, o.name AS owner_name
                         FROM quotes q JOIN clients c ON c.id = q.client_id LEFT JOIN client_contacts ct ON ct.id = q.contact_id
                         LEFT JOIN users cb ON cb.id = q.created_by LEFT JOIN users o ON o.id = c.owner_id
                        WHERE q.issue_date BETWEEN ? AND ? AND ' . quote_scope_sql() . "$extra ORDER BY q.issue_date, q.id", $args)->fetchAll();
            foreach ($rows as &$r) $r['currency'] = $r['currency'] ?: $main;
            unset($r);
            $cols = [['day', 'Date', 'date'], ['quote_no', 'Quote #', 'link:quotes'], ['title', 'Title'], ['client_name', 'Client'], ['contact_name', 'Contact'],
                     ['status', 'Status', 'quote_status'], ['lost_reason', 'Rejection reason'], ['total', 'Total', 'money'], ['value_base', "Value ($main, before tax)", 'money'],
                     ['created_by_name', 'Made by'], ['owner_name', 'Client owner']];
            $totals = ['count' => count($rows), 'sums' => ['total' => report_sum($rows, 'total'), 'value_base' => [$main => array_sum(array_column($rows, 'value_base'))]]];
            break;

        case 'activities':
            $sc = perm('activities', 'view');
            if ($owner) $add('(a.created_by = ? )', $owner);
            $rows = q("SELECT DATE(a.created_at) AS day, a.id, a.kind, a.subject, a.due_at, a.done_at, cb.name AS created_by_name, au.name AS assigned_name,
                              c.name AS client_name, v.name AS vendor_name, qt.quote_no, p.project_no
                         FROM activities a LEFT JOIN users cb ON cb.id = a.created_by LEFT JOIN users au ON au.id = a.assigned_to
                         LEFT JOIN clients c ON c.id = a.client_id LEFT JOIN vendors v ON v.id = a.vendor_id
                         LEFT JOIN quotes qt ON qt.id = a.quote_id LEFT JOIN projects p ON p.id = a.project_id
                        WHERE a.kind <> 'event' AND DATE(a.created_at) BETWEEN ? AND ? AND " . scope_sql($sc === 'none' ? 'own' : $sc, ['a.created_by', 'a.assigned_to']) . "$extra
                        ORDER BY a.created_at", $args)->fetchAll();
            foreach ($rows as &$r) {
                $r['related'] = implode(' · ', array_filter([$r['client_name'], $r['vendor_name'], $r['quote_no'] ? 'Quote ' . $r['quote_no'] : null, $r['project_no'] ? 'Project #' . $r['project_no'] : null]));
                $r['state'] = $r['done_at'] ? 'Done' : ($r['due_at'] ? ($r['due_at'] < date('Y-m-d H:i:s') ? 'Overdue' : 'Open') : '');
            }
            unset($r);
            $cols = [['day', 'Date', 'date'], ['created_by_name', 'By'], ['subject', 'Subject'], ['kind', 'Type', 'activity_kind'], ['related', 'Related to'],
                     ['assigned_name', 'Assigned to'], ['state', 'Status']];
            $totals = ['count' => count($rows), 'by' => array_count_values(array_column($rows, 'kind'))];
            break;

        case 'cases':
            if ($status) $add('k.status = ?', $status);
            $rows = q('SELECT k.case_date AS day, k.id, k.case_no, k.title, k.category, k.priority, k.status, k.description, k.completed_at,
                              cb.name AS created_by_name, au.name AS assigned_name, c.name AS client_name, v.name AS vendor_name, p.project_no
                         FROM cases k LEFT JOIN clients c ON c.id = k.client_id LEFT JOIN vendors v ON v.id = k.vendor_id LEFT JOIN projects p ON p.id = k.project_id
                         LEFT JOIN users cb ON cb.id = k.created_by LEFT JOIN users au ON au.id = k.assigned_to
                        WHERE k.case_date BETWEEN ? AND ? AND (' . scope_sql(view_scope('cases'), ['k.assigned_to', 'k.created_by', 'c.owner_id']) . ' OR ' . shared_sql('case', 'k.id') . ")$extra
                        ORDER BY k.case_date, k.id", $args)->fetchAll();
            foreach ($rows as &$r) $r['related'] = implode(' · ', array_filter([$r['client_name'], $r['vendor_name'], $r['project_no'] ? 'Project #' . $r['project_no'] : null]));
            unset($r);
            $cols = [['day', 'Date', 'date'], ['case_no', 'Case #', 'link:cases'], ['title', 'Title'], ['category', 'Category'], ['priority', 'Priority'], ['status', 'Status'],
                     ['created_by_name', 'Opened by'], ['assigned_name', 'Handled by'], ['related', 'Related to'], ['description', 'Description']];
            $totals = ['count' => count($rows), 'by' => array_count_values(array_column($rows, 'category'))];
            break;

        case 'client_invoices':
        case 'vendor_invoices':
            $kind = $type === 'client_invoices' ? 'client' : 'vendor';
            if ($status) $add('i.status = ?', $status);
            if ($kind === 'vendor' && $vendor) $add('i.vendor_id = ?', $vendor);
            if ($kind === 'client' && $owner) $add('c.owner_id = ?', $owner);
            $scope = $kind === 'vendor' ? scope_sql(view_scope('vendor_invoices'), ['i.created_by'])
                                        : '(' . scope_sql(view_scope('invoices'), ['c.owner_id', 'i.created_by']) . ' OR ' . shared_sql('invoice', 'i.id') . ')';
            $rows = q("SELECT i.issue_date AS day, i.id, i.invoice_no, i.vendor_ref, i.due_date, i.status, i.total, i.currency, i.paid_date,
                              c.name AS client_name, v.name AS vendor_name
                         FROM invoices i LEFT JOIN clients c ON c.id = i.client_id LEFT JOIN vendors v ON v.id = i.vendor_id
                        WHERE i.kind = '$kind' AND i.issue_date BETWEEN ? AND ? AND $scope$extra ORDER BY i.issue_date, i.id", $args)->fetchAll();
            foreach ($rows as &$r) { $r['currency'] = $r['currency'] ?: $main; if ($r['status'] === 'open' && $r['due_date'] && $r['due_date'] < date('Y-m-d')) $r['status'] = 'overdue'; }
            unset($r);
            $cols = [['day', 'Issued', 'date'], ['due_date', 'Due', 'date'], [$kind === 'client' ? 'client_name' : 'vendor_name', $kind === 'client' ? 'Client' : 'Vendor'],
                     ['invoice_no', 'Invoice #', 'link:invoices'], ...($kind === 'vendor' ? [['vendor_ref', 'Their number']] : []),
                     ['total', 'Total', 'money'], ['status', 'Status', 'invoice_status'], ['paid_date', 'Paid on', 'date']];
            $open = array_filter($rows, fn($r) => in_array($r['status'], ['open', 'overdue'], true));
            $paid = array_filter($rows, fn($r) => $r['status'] === 'paid');
            $totals = ['count' => count($rows), 'sums' => ['total' => report_sum(array_filter($rows, fn($r) => $r['status'] !== 'cancelled'), 'total')],
                       'groups' => ['Unpaid' => report_sum($open, 'total'), 'Paid' => report_sum($paid, 'total')]];
            break;

        case 'expenses':
            if ($status) $add('x.status = ?', $status);
            $scope = perm('expenses', 'approve') ? '1 = 1' : scope_sql(perm('expenses', 'view'), ['x.created_by', 'e.user_id']);
            $rows = q("SELECT x.purchase_date AS day, x.id, x.item, x.store, x.category, x.amount, x.currency, ROUND(x.amount * x.exchange_rate, 2) AS amount_base,
                              x.status, x.reimburse, e.name AS employee_name, p.project_no
                         FROM expenses x LEFT JOIN employees e ON e.id = x.employee_id LEFT JOIN projects p ON p.id = x.project_id
                        WHERE x.purchase_date BETWEEN ? AND ? AND $scope$extra ORDER BY x.purchase_date, x.id", $args)->fetchAll();
            $cols = [['day', 'Date', 'date'], ['item', 'Item', 'link:expenses'], ['store', 'Store'], ['category', 'Category'], ['employee_name', 'Spent by'],
                     ['amount', 'Amount', 'money'], ['amount_base', "Amount ($main)", 'money'], ['status', 'Status', 'expense_status'], ['project_no', 'Project #']];
            $byCat = [];
            foreach ($rows as $r) if ($r['status'] !== 'rejected') $byCat[$r['category'] ?: 'No category'] = round(($byCat[$r['category'] ?: 'No category'] ?? 0) + (float) $r['amount_base'], 2);
            arsort($byCat);
            $totals = ['count' => count($rows), 'sums' => ['amount_base' => [$main => array_sum(array_column(array_filter($rows, fn($r) => $r['status'] !== 'rejected'), 'amount_base'))]], 'by_money' => $byCat];
            break;

        case 'pm_production':
            if ($manager) $add('p.manager_id = ?', $manager);
            if ($status) $add('p.status = ?', $status);
            $rows = q('SELECT COALESCE(p.start_date, DATE(p.created_at)) AS day, p.id, p.project_no, p.title, p.status, p.purchase_order, p.currency,
                              c.name AS client_name, m.name AS manager_name,
                              (SELECT GROUP_CONCAT(DISTINCT ps.service SEPARATOR ", ") FROM project_services ps WHERE ps.project_id = p.id) AS services,
                              (SELECT COALESCE(SUM(ps.cost), 0) FROM project_services ps WHERE ps.project_id = p.id) AS value,
                              (SELECT COALESCE(SUM(ps.cost), 0) FROM project_services ps WHERE ps.project_id = p.id) * p.exchange_rate AS value_base,
                              (SELECT COALESCE(SUM(t.vendor_cost), 0) FROM project_tasks t WHERE t.project_id = p.id AND t.status <> "cancelled") AS vendor_cost,
                              IF(p.invoice_id IS NULL AND NOT EXISTS (SELECT 1 FROM invoice_lines l JOIN invoices i ON i.id = l.invoice_id AND i.status <> "cancelled" WHERE l.project_id = p.id), "No", "Yes") AS invoiced
                         FROM projects p JOIN clients c ON c.id = p.client_id LEFT JOIN users m ON m.id = p.manager_id
                        WHERE COALESCE(p.start_date, DATE(p.created_at)) BETWEEN ? AND ? AND ' . project_scope_sql() . "$extra ORDER BY day, p.project_no", $args)->fetchAll();
            foreach ($rows as &$r) { $r['currency'] = $r['currency'] ?: $main; $r['value_base'] = round((float) $r['value_base'], 2); $r['margin'] = (float) $r['value_base'] > 0 ? round(((float) $r['value_base'] - (float) $r['vendor_cost']) / (float) $r['value_base'] * 100) . '%' : ''; }
            unset($r);
            $cols = [['day', 'Start', 'date'], ['project_no', 'Project #', 'link:projects'], ['title', 'Title'], ['client_name', 'Client'], ['purchase_order', 'PO'],
                     ['manager_name', 'Manager'], ['services', 'Services'], ['value', 'Value', 'money'], ['value_base', "Value ($main)", 'money'],
                     ['vendor_cost', 'Vendor cost', 'num'], ['margin', 'Margin'], ['invoiced', 'Invoiced']];
            $byPm = [];
            foreach ($rows as $r) $byPm[$r['manager_name'] ?: 'No manager'] = round(($byPm[$r['manager_name'] ?: 'No manager'] ?? 0) + (float) $r['value_base'], 2);
            arsort($byPm);
            $totals = ['count' => count($rows), 'sums' => ['value_base' => [$main => array_sum(array_column($rows, 'value_base'))]], 'by_money' => $byPm];
            break;

        case 'tasks':
        case 'vendor_production':
            if ($vendor) $add('t.vendor_id = ?', $vendor);
            if ($manager) $add('p.manager_id = ?', $manager);
            if ($owner) $add('t.assignee_user_id = ?', $owner);
            if ($type === 'vendor_production') $extra .= ' AND t.vendor_id IS NOT NULL AND t.status <> "cancelled"';
            elseif ($status) $add('t.status = ?', $status);
            $me = (int) current_user()['id'];
            $scope = '(' . scope_sql(view_scope('tasks'), ['c.owner_id', 't.assignee_user_id', 'p.manager_id', 't.created_by'])
                   . ' OR ' . scope_sql(perm('projects', 'edit'), ['c.owner_id', 'p.manager_id', 'p.created_by'])
                   . " OR t.assignee_user_id = $me OR p.manager_id = $me OR " . shared_sql('task', 't.id') . ' OR ' . shared_sql('project', 'p.id') . ')';
            $rows = q("SELECT COALESCE(t.start_date, DATE(t.created_at)) AS day, t.id, t.task_type, t.title, t.status, t.source_lang, t.target_lang, t.due_date,
                              t.vendor_cost, p.currency, p.project_no, p.id AS project_id, c.name AS client_name, m.name AS manager_name, v.name AS vendor_name,
                              COALESCE(u.name, t.assignee_name) AS employee_name, t.rating,
                              (SELECT COALESCE(SUM(ts.weighted_volume), 0) FROM task_services ts WHERE ts.task_id = t.id) AS weighted,
                              IF(t.vendor_invoice_id IS NULL, 'No', 'Yes') AS invoiced
                         FROM project_tasks t JOIN projects p ON p.id = t.project_id JOIN clients c ON c.id = p.client_id
                         LEFT JOIN users m ON m.id = p.manager_id LEFT JOIN vendors v ON v.id = t.vendor_id LEFT JOIN users u ON u.id = t.assignee_user_id
                        WHERE COALESCE(t.start_date, DATE(t.created_at)) BETWEEN ? AND ? AND $scope$extra ORDER BY day, t.id", $args)->fetchAll();
            foreach ($rows as &$r) { $r['currency'] = $r['currency'] ?: $main; $r['pair'] = $r['source_lang'] ? $r['source_lang'] . ' → ' . $r['target_lang'] : ''; $r['task'] = $r['title'] ?: $r['task_type']; }
            unset($r);
            $cols = $type === 'tasks'
                ? [['day', 'Start', 'date'], ['task', 'Task', 'link:tasks'], ['pair', 'Languages'], ['vendor_name', 'Vendor'], ['employee_name', 'Team member'],
                   ['project_no', 'Project #'], ['client_name', 'Client'], ['manager_name', 'Manager'], ['status', 'Status', 'task_status'], ['vendor_cost', 'Cost', 'money'], ['invoiced', 'Vendor invoiced']]
                : [['day', 'Start', 'date'], ['vendor_name', 'Vendor'], ['task', 'Task', 'link:tasks'], ['pair', 'Languages'], ['project_no', 'Project #'],
                   ['weighted', 'Weighted words', 'num'], ['vendor_cost', 'Cost', 'money'], ['rating', 'Rating', 'num'], ['invoiced', 'Invoiced']];
            $byVendor = [];
            if ($type === 'vendor_production') foreach ($rows as $r) $byVendor[$r['vendor_name']] = ($byVendor[$r['vendor_name']] ?? 0) + 1;
            $totals = ['count' => count($rows), 'sums' => ['vendor_cost' => report_sum($rows, 'vendor_cost'), 'weighted' => round(array_sum(array_column($rows, 'weighted')))], 'by' => $byVendor];
            break;
    }
    json_out(['type' => $type, 'title' => $title, 'from' => $from, 'to' => $to,
              'columns' => array_map(fn($c) => ['key' => $c[0], 'label' => $c[1], 'kind' => $c[2] ?? 'text'], $cols),
              'rows' => $rows, 'totals' => $totals, 'can_export' => (bool) perm('reports', 'export') || is_admin(), 'currency' => $main]);
}

/** Totals of a money column per currency: ['EUR' => 1200.5, 'USD' => 80]. */
function report_sum(array $rows, string $col): array
{
    $out = [];
    foreach ($rows as $r) {
        $c = $r['currency'] ?? cfg('currency', 'USD');
        $out[$c] = round(($out[$c] ?? 0) + (float) $r[$col], 2);
    }
    return $out;
}
