<?php
if (!defined('CRM')) { http_response_code(404); exit; }

/* HR: departments, employees (linked to a team account where they have one), supervisors,
   attendance, salary history and monthly payslips. Everything needs the "hr" permission,
   except each person's own page (GET me/hr) and checking themselves in. */

const ATTENDANCE_STATUSES = ['present', 'remote', 'half_day', 'absent', 'leave', 'sick', 'holiday'];
const EMP_STATUSES = ['active', 'on_leave', 'left'];
const EMP_TYPES = ['full_time', 'part_time', 'contractor', 'intern'];

/* ---------- Departments ---------- */

function departments_list(): void
{
    require_login();
    json_out(q('SELECT d.id, d.name, (SELECT COUNT(*) FROM employees e WHERE e.department_id = d.id AND e.status <> "left") AS people FROM departments d ORDER BY d.name')->fetchAll());
}

function departments_save(?int $id): void
{
    require_perm('hr');
    $name = str_field(body(), 'name', 'Department', true, 100);
    if (q('SELECT 1 FROM departments WHERE name = ? AND id <> ?', [$name, $id ?? 0])->fetch()) json_fail("\"$name\" already exists.", 422);
    if ($id) { q('UPDATE departments SET name = ? WHERE id = ?', [$name, $id]); json_out(['ok' => true]); }
    q('INSERT INTO departments (name) VALUES (?)', [$name]);
    json_out(['id' => (int) db()->lastInsertId()], 201);
}

function departments_delete(int $id): void
{
    require_perm('hr');
    q('DELETE FROM departments WHERE id = ?', [$id]);
    json_out(['ok' => true]);
}

/* ---------- Employees ---------- */

const EMP_SELECT = 'SELECT e.*, d.name AS department_name, u.email AS user_email, u.active AS user_active,
                           (SELECT s.amount FROM salaries s WHERE s.employee_id = e.id AND s.effective_from <= CURDATE() ORDER BY s.effective_from DESC, s.id DESC LIMIT 1) AS salary,
                           (SELECT s.currency FROM salaries s WHERE s.employee_id = e.id AND s.effective_from <= CURDATE() ORDER BY s.effective_from DESC, s.id DESC LIMIT 1) AS salary_cur,
                           (SELECT s.period FROM salaries s WHERE s.employee_id = e.id AND s.effective_from <= CURDATE() ORDER BY s.effective_from DESC, s.id DESC LIMIT 1) AS salary_period,
                           (SELECT GROUP_CONCAT(se.name ORDER BY se.name SEPARATOR ", ") FROM employee_supervisors es JOIN employees se ON se.id = es.supervisor_id WHERE es.employee_id = e.id) AS supervisors
                      FROM employees e LEFT JOIN departments d ON d.id = e.department_id LEFT JOIN users u ON u.id = e.user_id';

/** Employees someone may see by their role: their own record, their team (people they supervise), or all. */
function employee_scope_sql(string $action = 'view'): string
{
    return scope_sql(perm('employees', $action), ['e.user_id']);
}

function employee_allowed(int $id, string $action): bool
{
    $uid = q('SELECT user_id FROM employees WHERE id = ?', [$id])->fetch();
    if (!$uid) json_fail('Employee not found.', 404);
    return in_scope(perm('employees', $action), [$uid['user_id']]);
}

function require_employee(int $id, string $action): void
{
    if (!employee_allowed($id, $action)) json_fail($action === 'view' ? 'Employee not found.' : 'Your role cannot ' . $action . ' this employee.', $action === 'view' ? 404 : 403);
}

function employees_list(): void
{
    require_login();
    $pay = perm('employees', 'payroll');
    $rows = q(EMP_SELECT . ' WHERE ' . employee_scope_sql() . ' ORDER BY e.status = "left", e.name')->fetchAll();
    $seen = [];
    foreach ($rows as &$r) {
        $seen[(int) $r['id']] = true;
        if (!$pay) unset($r['salary'], $r['salary_cur'], $r['salary_period'], $r['bank_name'], $r['account_number'], $r['iban_swift']);
        $r['can_edit'] = in_scope(perm('employees', 'edit'), [$r['user_id']]);
    }
    unset($r);
    // Everyone else only by name (who spent an expense, who supervises whom).
    foreach (q('SELECT id, name, status FROM employees WHERE status <> "left" ORDER BY name')->fetchAll() as $r) {
        if (!isset($seen[(int) $r['id']])) $rows[] = $r + ['name_only' => true];
    }
    json_out($rows);
}

function employee_detail(int $id, bool $withPay): array
{
    $e = q(EMP_SELECT . ' WHERE e.id = ?', [$id])->fetch();
    if (!$e) json_fail('Employee not found.', 404);
    $e['supervisor_ids'] = array_map('intval', q('SELECT supervisor_id FROM employee_supervisors WHERE employee_id = ?', [$id])->fetchAll(PDO::FETCH_COLUMN));
    $e['team'] = q('SELECT e.id, e.name, e.job_title FROM employee_supervisors es JOIN employees e ON e.id = es.employee_id WHERE es.supervisor_id = ? ORDER BY e.name', [$id])->fetchAll();
    $e['salaries'] = $withPay ? q('SELECT s.*, u.name AS created_by_name FROM salaries s LEFT JOIN users u ON u.id = s.created_by WHERE s.employee_id = ? ORDER BY s.effective_from DESC, s.id DESC', [$id])->fetchAll() : [];
    $e['payslips'] = q('SELECT id, month, currency, base_salary, earnings, deductions, net, status, paid_date FROM payslips WHERE employee_id = ?' . ($withPay ? '' : ' AND status = "paid"') . ' ORDER BY month DESC LIMIT 36', [$id])->fetchAll();
    $month = preg_match('/^\d{4}-\d{2}$/', (string) ($_GET['month'] ?? '')) ? $_GET['month'] : date('Y-m');
    $e['month'] = $month;
    $e['attendance'] = q('SELECT day, status, hours, note FROM attendance WHERE employee_id = ? AND day BETWEEN ? AND LAST_DAY(?) ORDER BY day', [$id, "$month-01", "$month-01"])->fetchAll();
    $e['attendance_year'] = q('SELECT status, COUNT(*) AS days, COALESCE(SUM(hours), 0) AS hours FROM attendance WHERE employee_id = ? AND YEAR(day) = ? GROUP BY status', [$id, substr($month, 0, 4)])->fetchAll();
    // In-house work this month, from tasks assigned to their account.
    $e['work'] = $e['user_id'] ? q('SELECT COUNT(DISTINCT t.id) AS tasks, COALESCE(SUM(s.weighted_volume), 0) AS weighted_words,
                                           COALESCE(SUM(IF(s.kind = "over_quota", s.cost, 0)), 0) AS over_quota
                                      FROM project_tasks t LEFT JOIN task_services s ON s.task_id = t.id
                                     WHERE t.assignee_user_id = ? AND t.status = "done" AND t.completed_at >= ? AND t.completed_at < ? + INTERVAL 1 MONTH',
                                   [$e['user_id'], "$month-01", "$month-01"])->fetch() : null;
    if (!$withPay) unset($e['notes']);   // HR's private notes stay with HR
    return $e;
}

function employees_get(int $id): void
{
    require_login();
    require_employee($id, 'view');
    $e = employee_detail($id, perm('employees', 'payroll'));
    if (!perm('employees', 'payroll')) unset($e['bank_name'], $e['account_number'], $e['iban_swift']);
    $e['can_edit'] = employee_allowed($id, 'edit');
    $e['can_delete'] = employee_allowed($id, 'delete');
    $e['can_pay'] = perm('employees', 'payroll');
    $e['can_attendance'] = perm('employees', 'attendance');
    json_out($e);
}

function employee_fields(array $in, bool $partial): array
{
    $f = [];
    $has = fn(string $k) => !$partial || array_key_exists($k, $in);
    if ($has('name')) $f['name'] = str_field($in, 'name', 'Name', true, 160);
    foreach (['job_title' => ['Job title', 120], 'phone' => ['Phone', 60], 'country' => ['Country', 80], 'services' => ['Services', 500], 'languages' => ['Languages', 500],
              'bank_name' => ['Bank', 160], 'bank_branch' => ['Branch', 160], 'beneficiary_name' => ['Beneficiary', 160], 'account_number' => ['Account number', 80],
              'iban_swift' => ['IBAN / SWIFT', 120], 'notes' => ['Notes', 10000]] as $k => [$label, $max]) {
        if ($has($k)) $f[$k] = str_field($in, $k, $label, false, $max);
    }
    if ($has('work_email')) $f['work_email'] = email_field($in, 'work_email', 'Work email');
    if ($has('personal_email')) $f['personal_email'] = email_field($in, 'personal_email', 'Personal email');
    if ($has('status')) $f['status'] = enum_field($in, 'status', EMP_STATUSES, 'Status', 'active');
    if ($has('employment_type')) $f['employment_type'] = enum_field($in, 'employment_type', EMP_TYPES, 'Type', 'full_time');
    if ($has('joining_date')) $f['joining_date'] = date_field($in, 'joining_date', 'Joining date');
    if ($has('leaving_date')) $f['leaving_date'] = date_field($in, 'leaving_date', 'Leaving date');
    if ($has('salary_currency')) $f['salary_currency'] = currency_code_field($in, 'salary_currency');
    if ($has('department_id')) {
        $d = (int) ($in['department_id'] ?? 0) ?: null;
        if ($d && !q('SELECT 1 FROM departments WHERE id = ?', [$d])->fetch()) json_fail('Department not found.', 422);
        $f['department_id'] = $d;
    }
    if ($has('user_id')) {
        $uid = (int) ($in['user_id'] ?? 0) ?: null;
        if ($uid && !q('SELECT 1 FROM users WHERE id = ?', [$uid])->fetch()) json_fail('Team account not found.', 422);
        $f['user_id'] = $uid;
    }
    return $f;
}

function employee_supervisors_save(int $id, array $in): void
{
    if (!array_key_exists('supervisor_ids', $in)) return;
    q('DELETE FROM employee_supervisors WHERE employee_id = ?', [$id]);
    foreach (array_unique(array_map('intval', (array) $in['supervisor_ids'])) as $s) {
        if ($s && $s !== $id && q('SELECT 1 FROM employees WHERE id = ?', [$s])->fetch()) q('INSERT INTO employee_supervisors (employee_id, supervisor_id) VALUES (?, ?)', [$id, $s]);
    }
}

function employees_create(): void
{
    $u = require_create('employees');
    $in = body();
    $f = employee_fields($in, false) + ['created_by' => $u['id']];
    if ($f['user_id'] && q('SELECT 1 FROM employees WHERE user_id = ?', [$f['user_id']])->fetch()) json_fail('That team account already has an employee record.', 422);
    q('INSERT INTO employees (' . implode(', ', array_keys($f)) . ') VALUES (' . implode(', ', array_fill(0, count($f), '?')) . ')', array_values($f));
    $id = (int) db()->lastInsertId();
    employee_supervisors_save($id, $in);
    json_out(['id' => $id], 201);
}

function employees_update(int $id): void
{
    require_login();
    require_employee($id, 'edit');
    $in = body();
    if (!perm('employees', 'payroll')) unset($in['bank_name'], $in['account_number'], $in['iban_swift'], $in['salary_currency']);
    $f = employee_fields($in, true);
    if (!empty($f['user_id']) && q('SELECT 1 FROM employees WHERE user_id = ? AND id <> ?', [$f['user_id'], $id])->fetch()) json_fail('That team account already has an employee record.', 422);
    if ($f) q('UPDATE employees SET ' . implode(', ', array_map(fn($k) => "$k = ?", array_keys($f))) . ' WHERE id = ?', [...array_values($f), $id]);
    employee_supervisors_save($id, $in);
    json_out(['ok' => true]);
}

function employees_delete(int $id): void
{
    require_login();
    require_employee($id, 'delete');
    $name = q('SELECT name FROM employees WHERE id = ?', [$id])->fetchColumn();
    q('DELETE FROM employees WHERE id = ?', [$id]);
    audit('delete', "Deleted the employee record of $name");
    documents_sweep();
    json_out(['ok' => true]);
}

/* ---------- Salaries ---------- */

function salaries_create(int $employeeId): void
{
    $u = require_perm('payroll');
    $e = q('SELECT * FROM employees WHERE id = ?', [$employeeId])->fetch();
    if (!$e) json_fail('Employee not found.', 404);
    $in = body();
    q('INSERT INTO salaries (employee_id, effective_from, amount, currency, period, note, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)', [
        $employeeId, date_field($in, 'effective_from', 'From', true), money_field($in, 'amount', 'Amount', true),
        currency_code_field($in, 'currency') ?: ($e['salary_currency'] ?: cfg('currency', 'USD')),
        enum_field($in, 'period', ['month', 'hour'], 'Per', 'month'), str_field($in, 'note', 'Note', false, 300), $u['id']]);
    json_out(['id' => (int) db()->lastInsertId()], 201);
}

function salaries_delete(int $id): void
{
    require_perm('payroll');
    q('DELETE FROM salaries WHERE id = ?', [$id]);
    json_out(['ok' => true]);
}

/* ---------- Attendance ---------- */

/** GET attendance?day=YYYY-MM-DD: every current employee with their status that day. */
function attendance_day(): void
{
    require_perm('attendance');
    $day = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string) ($_GET['day'] ?? '')) ? $_GET['day'] : date('Y-m-d');
    $rows = q('SELECT e.id AS employee_id, e.name, e.job_title, e.employment_type, d.name AS department_name, a.status, a.hours, a.note, ru.name AS recorded_by_name
                 FROM employees e LEFT JOIN departments d ON d.id = e.department_id
                 LEFT JOIN attendance a ON a.employee_id = e.id AND a.day = ? LEFT JOIN users ru ON ru.id = a.recorded_by
                WHERE e.status <> "left" AND (e.joining_date IS NULL OR e.joining_date <= ?) AND ' . employee_scope_sql() . ' ORDER BY d.name, e.name', [$day, $day])->fetchAll();
    json_out(['day' => $day, 'rows' => $rows]);
}

/** GET attendance/summary?month=YYYY-MM: days per status for each employee. */
function attendance_summary(): void
{
    require_perm('attendance');
    $m = preg_match('/^\d{4}-\d{2}$/', (string) ($_GET['month'] ?? '')) ? $_GET['month'] : date('Y-m');
    $rows = q('SELECT e.id AS employee_id, e.name, a.status, COUNT(a.id) AS days, COALESCE(SUM(a.hours), 0) AS hours
                 FROM employees e LEFT JOIN attendance a ON a.employee_id = e.id AND a.day BETWEEN ? AND LAST_DAY(?)
                WHERE e.status <> "left" AND ' . employee_scope_sql() . ' GROUP BY e.id, a.status ORDER BY e.name', ["$m-01", "$m-01"])->fetchAll();
    $out = [];
    foreach ($rows as $r) {
        $id = (int) $r['employee_id'];
        $out[$id] ??= ['employee_id' => $id, 'name' => $r['name'], 'days' => [], 'hours' => 0];
        if ($r['status']) { $out[$id]['days'][$r['status']] = (int) $r['days']; $out[$id]['hours'] += (float) $r['hours']; }
    }
    json_out(['month' => $m, 'rows' => array_values($out)]);
}

function attendance_put(int $employeeId, string $day, array $r, ?int $by): void
{
    $status = $r['status'] ?? '';
    if ($status === '' || $status === null) { q('DELETE FROM attendance WHERE employee_id = ? AND day = ?', [$employeeId, $day]); return; }
    if (!in_array($status, ATTENDANCE_STATUSES, true)) json_fail('Unknown attendance status.', 422);
    $hours = isset($r['hours']) && $r['hours'] !== '' && $r['hours'] !== null ? max(0, min(24, round((float) $r['hours'], 2))) : null;
    $note = isset($r['note']) ? mb_substr(trim((string) $r['note']), 0, 300) ?: null : null;
    q('INSERT INTO attendance (employee_id, day, status, hours, note, recorded_by) VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE status = VALUES(status), hours = VALUES(hours), note = VALUES(note), recorded_by = VALUES(recorded_by)',
      [$employeeId, $day, $status, $hours, $note, $by]);
}

/** PUT attendance {day, rows: [{employee_id, status, hours, note}]} */
function attendance_save(): void
{
    $u = require_perm('attendance');
    $in = body();
    $day = date_field($in, 'day', 'Day', true);
    if ($day > date('Y-m-d', strtotime('+31 days'))) json_fail('Attendance can be recorded at most a month ahead (for planned leave).', 422);
    db()->beginTransaction();
    foreach ((array) ($in['rows'] ?? []) as $r) {
        $eid = (int) ($r['employee_id'] ?? 0);
        if ($eid && q('SELECT 1 FROM employees WHERE id = ?', [$eid])->fetch()) {
            if (!employee_allowed($eid, 'view')) json_fail('You can only record attendance for people in your team.', 403);
            attendance_put($eid, $day, (array) $r, $u['id']);
        }
    }
    db()->commit();
    json_out(['ok' => true]);
}

/* ---------- Payslips ---------- */

function salary_on(int $employeeId, string $day): ?array
{
    return q('SELECT * FROM salaries WHERE employee_id = ? AND effective_from <= ? ORDER BY effective_from DESC, id DESC LIMIT 1', [$employeeId, $day])->fetch() ?: null;
}

function payslip_refresh(int $id): void
{
    q('UPDATE payslips p SET earnings = (SELECT COALESCE(SUM(amount), 0) FROM payslip_lines WHERE payslip_id = p.id AND kind = "earning"),
                             deductions = (SELECT COALESCE(SUM(amount), 0) FROM payslip_lines WHERE payslip_id = p.id AND kind = "deduction")
        WHERE id = ?', [$id]);
    q('UPDATE payslips SET net = base_salary + earnings - deductions WHERE id = ?', [$id]);
}

/** GET payslips?month=YYYY-MM */
function payslips_list(): void
{
    require_perm('payroll');
    $m = preg_match('/^\d{4}-\d{2}$/', (string) ($_GET['month'] ?? '')) ? $_GET['month'] : date('Y-m');
    $rows = q('SELECT p.*, e.name, e.job_title, d.name AS department_name FROM payslips p JOIN employees e ON e.id = p.employee_id LEFT JOIN departments d ON d.id = e.department_id
                WHERE p.month = ? ORDER BY e.name', ["$m-01"])->fetchAll();
    $missing = q('SELECT e.id, e.name FROM employees e WHERE e.status <> "left" AND (e.joining_date IS NULL OR e.joining_date <= LAST_DAY(?))
                    AND (e.leaving_date IS NULL OR e.leaving_date >= ?) AND NOT EXISTS (SELECT 1 FROM payslips p WHERE p.employee_id = e.id AND p.month = ?)
                    AND EXISTS (SELECT 1 FROM salaries s WHERE s.employee_id = e.id AND s.effective_from <= LAST_DAY(?)) ORDER BY e.name',
                 ["$m-01", "$m-01", "$m-01", "$m-01"])->fetchAll();
    json_out(['month' => $m, 'rows' => $rows, 'missing' => $missing]);
}

/** POST payslips/generate {month}: a draft payslip for everyone with a salary who has none yet. */
function payslips_generate(): void
{
    $u = require_perm('payroll');
    $in = body();
    $m = (string) ($in['month'] ?? '');
    if (!preg_match('/^\d{4}-\d{2}$/', $m)) json_fail('Choose a month.', 422);
    $first = "$m-01"; $last = date('Y-m-t', strtotime($first));
    $made = 0;
    $emps = q('SELECT e.* FROM employees e WHERE e.status <> "left" AND (e.joining_date IS NULL OR e.joining_date <= ?) AND (e.leaving_date IS NULL OR e.leaving_date >= ?)
                 AND NOT EXISTS (SELECT 1 FROM payslips p WHERE p.employee_id = e.id AND p.month = ?)', [$last, $first, $first])->fetchAll();
    foreach ($emps as $e) {
        $s = salary_on((int) $e['id'], $last);
        if (!$s) continue;
        $base = (float) $s['amount'];
        $hoursNote = null;
        if ($s['period'] === 'hour') {
            $h = (float) q('SELECT COALESCE(SUM(hours), 0) FROM attendance WHERE employee_id = ? AND day BETWEEN ? AND ?', [$e['id'], $first, $last])->fetchColumn();
            $base = round($base * $h, 2);
            $hoursNote = fmt_num($h) . ' hours × ' . fmt_num($s['amount']);
        }
        db()->beginTransaction();
        q('INSERT INTO payslips (employee_id, month, currency, base_salary, notes, created_by) VALUES (?, ?, ?, ?, ?, ?)', [$e['id'], $first, $s['currency'], $base, $hoursNote, $u['id']]);
        $pid = (int) db()->lastInsertId();
        // Over-quota work done that month is paid on top (from in-house task lines).
        if ($e['user_id']) {
            $oq = (float) q('SELECT COALESCE(SUM(s.cost), 0) FROM task_services s JOIN project_tasks t ON t.id = s.task_id
                              WHERE s.kind = "over_quota" AND t.assignee_user_id = ? AND t.status = "done" AND t.completed_at BETWEEN ? AND ?', [$e['user_id'], $first, "$last 23:59:59"])->fetchColumn();
            if ($oq > 0) q('INSERT INTO payslip_lines (payslip_id, kind, label, amount) VALUES (?, "earning", "Over-quota work", ?)', [$pid, round($oq, 2)]);
        }
        payslip_refresh($pid);
        db()->commit();
        $made++;
    }
    json_out(['created' => $made], 201);
}

function visible_payslip(int $id): array
{
    $p = q('SELECT p.*, e.name, e.job_title, e.user_id, e.bank_name, e.account_number, e.iban_swift, d.name AS department_name
              FROM payslips p JOIN employees e ON e.id = p.employee_id LEFT JOIN departments d ON d.id = e.department_id WHERE p.id = ?', [$id])->fetch();
    if (!$p) json_fail('Payslip not found.', 404);
    if (can('payroll')) return $p;
    if ((int) $p['user_id'] === current_user()['id'] && $p['status'] === 'paid') return $p;
    json_fail('Payslip not found.', 404);
}

function payslips_get(int $id): void
{
    require_login();
    $p = visible_payslip($id);
    $p['lines'] = q('SELECT id, kind, label, amount FROM payslip_lines WHERE payslip_id = ? ORDER BY kind, position, id', [$id])->fetchAll();
    $p['company'] = cfg('company_name', '');
    $p['can_edit'] = can('payroll');
    json_out($p);
}

/** PATCH payslips/:id {base_salary, notes, lines: [{kind, label, amount}]} */
function payslips_update(int $id): void
{
    require_perm('payroll');
    $p = visible_payslip($id);
    if ($p['status'] === 'paid') json_fail('This payslip is paid. Mark it unpaid first to change it.', 422);
    $in = body();
    db()->beginTransaction();
    if (array_key_exists('base_salary', $in)) q('UPDATE payslips SET base_salary = ? WHERE id = ?', [money_field($in, 'base_salary', 'Base salary', true), $id]);
    if (array_key_exists('notes', $in)) q('UPDATE payslips SET notes = ? WHERE id = ?', [str_field($in, 'notes', 'Notes', false, 2000), $id]);
    if (array_key_exists('lines', $in)) {
        q('DELETE FROM payslip_lines WHERE payslip_id = ?', [$id]);
        foreach (array_values((array) $in['lines']) as $i => $l) {
            $l = (array) $l;
            $kind = in_array($l['kind'] ?? '', ['earning', 'deduction'], true) ? $l['kind'] : 'earning';
            $label = str_field($l, 'label', 'Line', true, 160);
            q('INSERT INTO payslip_lines (payslip_id, kind, label, amount, position) VALUES (?, ?, ?, ?, ?)', [$id, $kind, $label, money_field($l, 'amount', 'Amount', true), $i]);
        }
    }
    payslip_refresh($id);
    db()->commit();
    json_out(['ok' => true]);
}

/** POST payslips/:id/pay {paid_date, payment_method} or {undo: true} */
function payslips_pay(int $id): void
{
    $u = require_perm('payroll');
    $p = visible_payslip($id);
    $in = body();
    if (!empty($in['undo'])) { q('UPDATE payslips SET status = "draft", paid_date = NULL WHERE id = ?', [$id]); json_out(['ok' => true]); }
    q('UPDATE payslips SET status = "paid", paid_date = ?, payment_method = ? WHERE id = ?',
      [date_field($in, 'paid_date', 'Paid on', false) ?? date('Y-m-d'), str_field($in, 'payment_method', 'Payment method', false, 60), $id]);
    if ($p['user_id']) notify((int) $p['user_id'], 'Your payslip for ' . date('F Y', strtotime($p['month'])) . ' is ready', '#/account');
    json_out(['ok' => true]);
}

function payslips_delete(int $id): void
{
    require_perm('payroll');
    $p = visible_payslip($id);
    if ($p['status'] === 'paid') json_fail('Mark the payslip unpaid before deleting it.', 422);
    q('DELETE FROM payslips WHERE id = ?', [$id]);
    json_out(['ok' => true]);
}

/* ---------- Each person's own HR page ---------- */

function me_hr(): void
{
    require_login();
    $id = my_employee_id();
    if (!$id) json_out(['employee' => null]);
    $e = employee_detail($id, false);
    $e['today'] = q('SELECT status, hours FROM attendance WHERE employee_id = ? AND day = CURDATE()', [$id])->fetch() ?: null;
    $e['expenses'] = q('SELECT id, item, amount, currency, status, purchase_date FROM expenses WHERE employee_id = ? OR created_by = ? ORDER BY purchase_date DESC LIMIT 10', [$id, current_user()['id']])->fetchAll();
    json_out(['employee' => $e]);
}

/** POST me/attendance {status, hours}: people record their own day (today only). */
function me_attendance(): void
{
    $u = require_login();
    $id = my_employee_id();
    if (!$id) json_fail('You have no employee record yet. Ask HR to add one.', 422);
    $in = body();
    if (!in_array($in['status'] ?? '', ['present', 'remote', 'half_day', 'sick'], true)) json_fail('Choose present, remote, half day or sick.', 422);
    attendance_put($id, date('Y-m-d'), $in, $u['id']);
    if ($in['status'] === 'sick') {
        foreach (q('SELECT e.user_id FROM employee_supervisors es JOIN employees e ON e.id = es.supervisor_id WHERE es.employee_id = ? AND e.user_id IS NOT NULL', [$id])->fetchAll(PDO::FETCH_COLUMN) as $sup) {
            notify((int) $sup, "{$u['name']} is off sick today", '#/hr/attendance');
        }
        notify_perm('hr', "{$u['name']} is off sick today", '#/hr/attendance');
    }
    json_out(['ok' => true]);
}
