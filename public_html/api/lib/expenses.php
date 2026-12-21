<?php
if (!defined('CRM')) { http_response_code(404); exit; }

/* Expenses: anyone records what they spent (with receipts); people with the
   "expenses.approve" permission see everyone's, approve or reject, and mark them paid. */

const EXPENSE_SELECT = 'SELECT x.*, e.name AS employee_name, e.user_id AS employee_user_id, p.project_no, p.title AS project_title, d.name AS decided_by_name, u.name AS created_by_name,
                               (SELECT COUNT(*) FROM documents doc WHERE doc.expense_id = x.id) AS receipts
                          FROM expenses x LEFT JOIN employees e ON e.id = x.employee_id LEFT JOIN projects p ON p.id = x.project_id
                          LEFT JOIN users d ON d.id = x.decided_by LEFT JOIN users u ON u.id = x.created_by';

function my_employee_id(): ?int
{
    $u = current_user();
    $id = $u ? q('SELECT id FROM employees WHERE user_id = ?', [$u['id']])->fetchColumn() : false;
    return $id ? (int) $id : null;
}

function expense_is_mine(array $x): bool
{
    $me = my_employee_id();
    return (int) $x['created_by'] === current_user()['id'] || ($me && (int) $x['employee_id'] === $me);
}

/** Approvers see everything. Others by scope: who recorded it and whose expense it is. Once approved, only approvers change it. */
function expense_allowed(array $x, string $action): bool
{
    if (perm('expenses', 'approve')) return true;
    if (!array_key_exists('employee_user_id', $x)) $x['employee_user_id'] = $x['employee_id'] ? q('SELECT user_id FROM employees WHERE id = ?', [$x['employee_id']])->fetchColumn() : null;
    if (!in_scope(perm('expenses', $action), [$x['created_by'], $x['employee_user_id']])) return false;
    return $action === 'view' || in_array($x['status'], ['submitted', 'rejected'], true) || perm('expenses', 'edit') === 'all';
}

function visible_expense(int $id, bool $forWrite = false): array
{
    $x = q('SELECT x.*, e.user_id AS employee_user_id FROM expenses x LEFT JOIN employees e ON e.id = x.employee_id WHERE x.id = ?', [$id])->fetch();
    if (!$x) json_fail('Expense not found.', 404);
    if (!expense_allowed($x, 'view')) json_fail('Expense not found.', 404);
    if ($forWrite && !expense_allowed($x, 'edit')) {
        json_fail(in_array($x['status'], ['submitted', 'rejected'], true) ? 'Your role cannot change this expense.' : 'This expense is already ' . $x['status'] . '. Ask an approver to change it.', 403);
    }
    unset($x['employee_user_id']);
    return $x;
}

function expense_row(array $x): array
{
    $x['amount_base'] = round((float) $x['amount'] * (float) $x['exchange_rate'], 2);
    $x['can_edit'] = expense_allowed($x, 'edit');
    $x['can_delete'] = expense_allowed($x, 'delete');
    $x['can_decide'] = perm('expenses', 'approve');
    return $x;
}

function expenses_list(): void
{
    $u = require_login();
    $where = []; $args = [];
    if (($_GET['scope'] ?? '') === 'mine') {
        $where[] = '(x.created_by = ? OR x.employee_id = ?)';
        array_push($args, $u['id'], my_employee_id() ?? 0);
    } elseif (!perm('expenses', 'approve')) {
        $where[] = scope_sql(perm('expenses', 'view'), ['x.created_by', 'e.user_id']);
    }
    if (!empty($_GET['status']) && in_array($_GET['status'], ['submitted', 'approved', 'rejected', 'paid'], true)) { $where[] = 'x.status = ?'; $args[] = $_GET['status']; }
    if (!empty($_GET['from'])) { $where[] = 'x.purchase_date >= ?'; $args[] = (string) $_GET['from']; }
    if (!empty($_GET['to'])) { $where[] = 'x.purchase_date <= ?'; $args[] = (string) $_GET['to']; }
    if (!empty($_GET['employee']) && ctype_digit((string) $_GET['employee'])) { $where[] = 'x.employee_id = ?'; $args[] = (int) $_GET['employee']; }
    if (!empty($_GET['project']) && ctype_digit((string) $_GET['project'])) { visible_project((int) $_GET['project'], false); $where[] = 'x.project_id = ?'; $args[] = (int) $_GET['project']; }
    $rows = q(EXPENSE_SELECT . ($where ? ' WHERE ' . implode(' AND ', $where) : '') . ' ORDER BY x.purchase_date DESC, x.id DESC LIMIT 2000', $args)->fetchAll();
    json_out(['items' => array_map('expense_row', $rows), 'can_approve' => can('expenses.approve'), 'my_employee_id' => my_employee_id(), 'currency' => cfg('currency', 'USD')]);
}

function expenses_get(int $id): void
{
    visible_expense($id);
    json_out(expense_row(q(EXPENSE_SELECT . ' WHERE x.id = ?', [$id])->fetch()));
}

function expense_fields(array $in, bool $partial): array
{
    $f = [];
    $has = fn(string $k) => !$partial || array_key_exists($k, $in);
    if ($has('item')) $f['item'] = str_field($in, 'item', 'Item', true, 200);
    if ($has('store')) $f['store'] = str_field($in, 'store', 'Store or supplier', false, 160);
    if ($has('category')) $f['category'] = str_field($in, 'category', 'Category', false, 100);
    if ($has('purchase_date')) $f['purchase_date'] = date_field($in, 'purchase_date', 'Date', true);
    if ($has('amount')) $f['amount'] = money_field($in, 'amount', 'Amount', true);
    if ($has('currency')) $f['currency'] = currency_code_field($in, 'currency') ?: cfg('currency', 'USD');
    if ($has('exchange_rate')) {
        $r = rate_field($in, 'exchange_rate', 'Exchange rate');
        $f['exchange_rate'] = $r !== null && (float) $r > 0 ? $r : '1';
    }
    if (isset($f['currency']) && $f['currency'] === cfg('currency', 'USD')) $f['exchange_rate'] = '1';
    if ($has('reimburse')) $f['reimburse'] = !empty($in['reimburse']) ? 1 : 0;
    if ($has('notes')) $f['notes'] = str_field($in, 'notes', 'Notes', false, 5000);
    if ($has('project_id')) {
        $pid = (int) ($in['project_id'] ?? 0);
        if ($pid) visible_project($pid, false);
        $f['project_id'] = $pid ?: null;
    }
    if ($has('employee_id')) {
        $eid = (int) ($in['employee_id'] ?? 0) ?: null;
        if ($eid && !perm('expenses', 'approve') && $eid !== my_employee_id()) {
            $uid = q('SELECT user_id FROM employees WHERE id = ?', [$eid])->fetchColumn();
            if (!$uid || !in_scope(perm('expenses', 'edit'), [$uid])) json_fail('You can only record expenses for yourself or your team.', 403);
        }
        if ($eid && !q('SELECT 1 FROM employees WHERE id = ?', [$eid])->fetch()) json_fail('Employee not found.', 422);
        $f['employee_id'] = $eid;
    }
    return $f;
}

function expenses_create(): void
{
    $u = require_create('expenses');
    $in = body();
    $f = expense_fields($in, false);
    if ($f['employee_id'] === null) $f['employee_id'] = my_employee_id();
    $f['created_by'] = $u['id'];
    $f['status'] = 'submitted';
    q('INSERT INTO expenses (' . implode(', ', array_keys($f)) . ') VALUES (' . implode(', ', array_fill(0, count($f), '?')) . ')', array_values($f));
    $id = (int) db()->lastInsertId();
    if (!can('expenses.approve')) notify_perm('expenses.approve', "{$u['name']} added an expense: {$f['item']} ({$f['currency']} {$f['amount']})", '#/expenses/' . $id);
    json_out(['id' => $id], 201);
}

function expenses_update(int $id): void
{
    $u = require_login();
    $x = visible_expense($id, true);
    $in = body();
    $f = expense_fields($in, true);
    if ($x['status'] === 'rejected' && !can('expenses.approve')) $f['status'] = 'submitted';   // fixing a rejected one sends it again
    if ($f) q('UPDATE expenses SET ' . implode(', ', array_map(fn($k) => "$k = ?", array_keys($f))) . ' WHERE id = ?', [...array_values($f), $id]);
    json_out(['ok' => true]);
}

/** POST expenses/:id/decision {status: approved|rejected|paid|submitted, note, paid_date, payment_method} */
function expenses_decide(int $id): void
{
    $u = require_perm('expenses.approve');
    $x = visible_expense($id);
    $in = body();
    $to = enum_field($in, 'status', ['approved', 'rejected', 'paid', 'submitted'], 'Status');
    if ($to === null) json_fail('Choose what to do with the expense.', 422);
    $note = str_field($in, 'note', 'Note', false, 500);
    if ($to === 'rejected' && !$note) json_fail('Say why the expense is rejected.', 422);
    if ($to === 'paid') {
        q('UPDATE expenses SET status = "paid", paid_date = ?, payment_method = ?, decided_by = COALESCE(decided_by, ?), decided_at = COALESCE(decided_at, NOW()) WHERE id = ?',
          [date_field($in, 'paid_date', 'Paid on', false) ?? date('Y-m-d'), str_field($in, 'payment_method', 'Payment method', false, 60), $u['id'], $id]);
    } elseif ($to === 'submitted') {
        q('UPDATE expenses SET status = "submitted", decided_by = NULL, decided_at = NULL, decision_note = NULL, paid_date = NULL WHERE id = ?', [$id]);
    } else {
        q('UPDATE expenses SET status = ?, decided_by = ?, decided_at = NOW(), decision_note = ?, paid_date = NULL WHERE id = ?', [$to, $u['id'], $note, $id]);
    }
    $words = ['approved' => 'approved', 'rejected' => 'rejected', 'paid' => 'paid', 'submitted' => 'reopened'][$to];
    $who = (int) ($x['employee_id'] ? q('SELECT user_id FROM employees WHERE id = ?', [$x['employee_id']])->fetchColumn() : 0) ?: (int) $x['created_by'];
    notify($who, "{$u['name']} $words your expense: {$x['item']}", '#/expenses/' . $id, $note);
    json_out(['ok' => true]);
}

function expenses_delete(int $id): void
{
    $x = visible_expense($id);
    if (!expense_allowed($x, 'delete')) json_fail('Your role cannot delete this expense.', 403);
    q('DELETE FROM expenses WHERE id = ?', [$id]);
    documents_sweep();
    json_out(['ok' => true]);
}
