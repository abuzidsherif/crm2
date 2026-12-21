import React, { useMemo, useState } from 'react';
import { api } from '../api.js';
import { date, money, today, mainCurrency, PAYMENT_METHODS } from '../format.js';
import { Confirm, Field, FormModal, Loading, Modal, useLoad, useToast } from '../ui.jsx';
import { useSession, allow, can } from '../session.js';
import { Documents } from './Files.jsx';
import { ExportButton } from '../csv.jsx';
import { ExpenseStatus } from './Expenses.jsx';

/* HR: employees, departments, attendance and payroll, as in the old system's HR module. */

export const ATTENDANCE = [
  { id: 'present', label: 'Present', short: 'P' },
  { id: 'remote', label: 'Remote', short: 'R' },
  { id: 'half_day', label: 'Half day', short: '½' },
  { id: 'absent', label: 'Absent', short: 'A' },
  { id: 'leave', label: 'Leave', short: 'L' },
  { id: 'sick', label: 'Sick', short: 'S' },
  { id: 'holiday', label: 'Holiday', short: 'H' },
];
const attLabel = (id) => ATTENDANCE.find((a) => a.id === id)?.label ?? id;
const EMP_TYPES = [{ id: 'full_time', label: 'Full time' }, { id: 'part_time', label: 'Part time' }, { id: 'contractor', label: 'Contractor' }, { id: 'intern', label: 'Intern' }];
const empTypeLabel = (id) => EMP_TYPES.find((t) => t.id === id)?.label ?? id;
const EMP_STATUSES = [{ id: 'active', label: 'Active' }, { id: 'on_leave', label: 'On leave' }, { id: 'left', label: 'Left' }];
const empStatusLabel = (id) => EMP_STATUSES.find((t) => t.id === id)?.label ?? id;
const monthLabel = (m) => new Date(m.slice(0, 7) + '-01T12:00:00').toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
const thisMonth = () => today().slice(0, 7);
const shiftMonth = (m, n) => { const d = new Date(m + '-01T12:00:00'); d.setMonth(d.getMonth() + n); return d.toISOString().slice(0, 7); };

/** Whether the HR menu item shows: people who see more than their own record, or record attendance or pay. */
export const hrVisible = (user) => ['team', 'all'].includes(allow(user, 'employees', 'view')) || allow(user, 'employees', 'create')
  || allow(user, 'employees', 'attendance') || allow(user, 'employees', 'payroll');

export default function HR({ tab = 'employees' }) {
  const { user } = useSession();
  const tabs = [
    { id: 'employees', label: 'Employees', show: true },
    { id: 'attendance', label: 'Attendance', show: allow(user, 'employees', 'attendance') },
    { id: 'payroll', label: 'Payroll', show: allow(user, 'employees', 'payroll') },
    { id: 'departments', label: 'Departments', show: can(user, 'hr') },
  ].filter((t) => t.show);
  if (!tabs.some((t) => t.id === tab)) tab = 'employees';
  return (
    <>
      <header className="page-head">
        <div><h1>HR</h1><p className="muted">Employees, who supervises whom, attendance and payslips.</p></div>
      </header>
      <div className="tabs" role="tablist" aria-label="HR">
        {tabs.map((t) => <a key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} href={'#/hr/' + t.id}>{t.label}</a>)}
      </div>
      {tab === 'employees' && <Employees />}
      {tab === 'attendance' && <Attendance />}
      {tab === 'payroll' && <Payroll />}
      {tab === 'departments' && <Departments />}
    </>
  );
}

/* ---------- Employees ---------- */

function Employees() {
  const { user } = useSession();
  const { data, error, reload } = useLoad('employees');
  const [status, setStatus] = useState('current');
  const [search, setSearch] = useState('');
  const [adding, setAdding] = useState(false);
  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    return (Array.isArray(data) ? data : []).filter((e) => !e.name_only)
      .filter((e) => status === 'all' || (status === 'current' ? e.status !== 'left' : e.status === status))
      .filter((e) => !s || [e.name, e.job_title, e.department_name, e.work_email, e.languages, e.services].some((v) => v && String(v).toLowerCase().includes(s)));
  }, [data, status, search]);
  if (!data) return <Loading error={error} onRetry={reload} />;
  const pay = allow(user, 'employees', 'payroll');
  return (
    <section className="card flush">
      <div className="card-head pad">
        <div className="tools">
          <input type="search" placeholder="Search name, job, language" aria-label="Search employees" value={search} onChange={(e) => setSearch(e.target.value)} />
          <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="current">Current staff</option>
            {EMP_STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            <option value="all">Everyone</option>
          </select>
        </div>
        <div className="tools">
          <ExportButton mod="employees" name="employees" rows={rows} columns={[
            ['Name', (e) => e.name], ['Job title', (e) => e.job_title], ['Department', (e) => e.department_name], ['Type', (e) => empTypeLabel(e.employment_type)],
            ['Status', (e) => empStatusLabel(e.status)], ['Work email', (e) => e.work_email], ['Phone', (e) => e.phone], ['Country', (e) => e.country],
            ['Joined', (e) => e.joining_date], ['Left', (e) => e.leaving_date], ['Supervisors', (e) => e.supervisors], ['Languages', (e) => e.languages], ['Services', (e) => e.services],
            ...(pay ? [['Salary', (e) => e.salary], ['Salary currency', (e) => e.salary_cur], ['Per', (e) => e.salary_period]] : [])]} />
          {allow(user, 'employees', 'create') && <button className="btn" onClick={() => setAdding(true)}>New employee</button>}
        </div>
      </div>
      <div className="scroll">
        <table className="stack clickable">
          <thead><tr><th>Name</th><th>Department</th><th>Type</th><th>Supervisors</th><th>Joined</th>{pay && <th className="num">Salary</th>}<th>Status</th></tr></thead>
          <tbody>
            {rows.map((e) => (
              <tr key={e.id} onClick={() => { location.hash = '#/employees/' + e.id; }}>
                <td data-label="Name"><a href={'#/employees/' + e.id} onClick={(ev) => ev.stopPropagation()}>{e.name}</a>{e.job_title && <small className="block muted">{e.job_title}</small>}</td>
                <td data-label="Department">{e.department_name || <span className="muted">—</span>}</td>
                <td data-label="Type">{empTypeLabel(e.employment_type)}</td>
                <td data-label="Supervisors">{e.supervisors || <span className="muted">—</span>}</td>
                <td data-label="Joined">{e.joining_date ? date(e.joining_date) : <span className="muted">—</span>}</td>
                {pay && <td data-label="Salary" className="num">{e.salary ? money(e.salary, false, e.salary_cur) + (e.salary_period === 'hour' ? ' / h' : ' / mo') : <span className="muted">—</span>}</td>}
                <td data-label="Status"><span className={'badge es-' + e.status}>{empStatusLabel(e.status)}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length === 0 && <p className="empty muted">No employees match.</p>}
      {adding && <EmployeeForm onClose={() => setAdding(false)} onSaved={(id) => { location.hash = '#/employees/' + id; }} />}
    </section>
  );
}

export function EmployeeDetail({ id }) {
  const [month, setMonth] = useState(thisMonth());
  const { data: e, error, reload } = useLoad(`employees/${id}?month=${month}`, [month]);
  const [modal, setModal] = useState(null);
  const [delSalary, setDelSalary] = useState(null);
  const toast = useToast();
  const back = <a className="back" href="#/hr/employees">← All employees</a>;
  if (!e) return <>{back}<Loading error={error} onRetry={reload} /></>;
  const year = (e.attendance_year || []).reduce((o, r) => ({ ...o, [r.status]: +r.days }), {});
  return (
    <>
      {back}
      <header className="page-head">
        <div>
          <h1>{e.name} <span className={'badge es-' + e.status}>{empStatusLabel(e.status)}</span></h1>
          <p className="muted">{[e.job_title, e.department_name, empTypeLabel(e.employment_type)].filter(Boolean).join(' · ')}{e.joining_date && ' · joined ' + date(e.joining_date)}</p>
        </div>
        <div className="tools">
          {e.can_edit && <button className="btn" onClick={() => setModal('edit')}>Edit</button>}
          {e.can_delete && <button className="btn ghost danger-text" onClick={() => setModal('delete')}>Delete</button>}
        </div>
      </header>

      <div className="kpis">
        <div className="kpi"><span>Tasks done in {monthLabel(month)}</span><b>{e.work?.tasks ?? 0}</b><small>{Math.round(e.work?.weighted_words || 0).toLocaleString()} weighted words</small></div>
        <div className="kpi"><span>Days off this year</span><b>{(year.leave || 0) + (year.sick || 0) + (year.absent || 0)}</b><small>{year.leave || 0} leave · {year.sick || 0} sick · {year.absent || 0} absent</small></div>
        {e.can_pay && <div className="kpi"><span>Current salary</span><b>{e.salary ? money(e.salary, false, e.salary_cur) : '—'}</b><small>{e.salary ? (e.salary_period === 'hour' ? 'per hour' : 'per month') : 'No salary recorded'}</small></div>}
      </div>

      <section className="card">
        <dl className="info-grid">
          <div className="info-item"><dt>Work email</dt><dd>{e.work_email ? <a href={'mailto:' + e.work_email}>{e.work_email}</a> : <span className="muted">—</span>}</dd></div>
          <div className="info-item"><dt>Personal email</dt><dd>{e.personal_email || <span className="muted">—</span>}</dd></div>
          <div className="info-item"><dt>Phone</dt><dd>{e.phone || <span className="muted">—</span>}</dd></div>
          <div className="info-item"><dt>Country</dt><dd>{e.country || <span className="muted">—</span>}</dd></div>
          <div className="info-item"><dt>CRM account</dt><dd>{e.user_email ? <>{e.user_email}{+e.user_active === 0 && <small className="muted"> (deactivated)</small>}</> : <span className="muted">None</span>}</dd></div>
          <div className="info-item"><dt>Supervisors</dt><dd>{e.supervisors || <span className="muted">—</span>}</dd></div>
          <div className="info-item"><dt>Supervises</dt><dd>{e.team?.length ? e.team.map((t) => <a key={t.id} className="block" href={'#/employees/' + t.id}>{t.name}</a>) : <span className="muted">—</span>}</dd></div>
          <div className="info-item"><dt>Languages</dt><dd>{e.languages || <span className="muted">—</span>}</dd></div>
          <div className="info-item"><dt>Services</dt><dd>{e.services || <span className="muted">—</span>}</dd></div>
          {e.leaving_date && <div className="info-item"><dt>Left</dt><dd>{date(e.leaving_date)}</dd></div>}
          {e.can_pay && <div className="info-item"><dt>Bank</dt><dd>{[e.bank_name, e.bank_branch, e.beneficiary_name, e.account_number, e.iban_swift].filter(Boolean).join(' · ') || <span className="muted">—</span>}</dd></div>}
        </dl>
        {e.notes && <><h3>HR notes</h3><p className="pre">{e.notes}</p></>}
      </section>

      <section className="card">
        <div className="card-head">
          <h2>Attendance · {monthLabel(month)}</h2>
          <div className="tools">
            <button className="btn ghost small" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Previous month">←</button>
            <button className="btn ghost small" onClick={() => setMonth(thisMonth())}>This month</button>
            <button className="btn ghost small" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Next month">→</button>
          </div>
        </div>
        <MonthGrid month={month} days={e.attendance} />
      </section>

      {e.can_pay && (
        <section className="card">
          <div className="card-head"><h2>Salary history</h2><button className="btn small" onClick={() => setModal('salary')}>New salary</button></div>
          {e.salaries.length === 0 ? <p className="muted">No salary recorded. Add one to make payslips.</p> : (
            <table className="stack">
              <thead><tr><th>From</th><th className="num">Amount</th><th>Note</th><th>Added by</th><th /></tr></thead>
              <tbody>{e.salaries.map((s) => (
                <tr key={s.id}>
                  <td data-label="From">{date(s.effective_from)}</td>
                  <td data-label="Amount" className="num">{money(s.amount, false, s.currency)} {s.period === 'hour' ? '/ hour' : '/ month'}</td>
                  <td data-label="Note">{s.note || <span className="muted">—</span>}</td>
                  <td data-label="Added by">{s.created_by_name || <span className="muted">—</span>}</td>
                  <td className="row-actions"><button className="link danger-text" onClick={() => setDelSalary(s)}>Delete</button></td>
                </tr>))}
              </tbody>
            </table>
          )}
        </section>
      )}

      <section className="card">
        <div className="card-head"><h2>Payslips</h2></div>
        {e.payslips.length === 0 ? <p className="muted">No payslips{e.can_pay ? '' : ' paid'} yet.</p> : (
          <table className="stack clickable">
            <thead><tr><th>Month</th><th className="num">Net pay</th><th>Status</th></tr></thead>
            <tbody>{e.payslips.map((p) => (
              <tr key={p.id} onClick={() => { location.hash = '#/payslips/' + p.id; }}>
                <td data-label="Month"><a href={'#/payslips/' + p.id} onClick={(ev) => ev.stopPropagation()}>{monthLabel(p.month)}</a></td>
                <td data-label="Net pay" className="num">{money(p.net, false, p.currency)}</td>
                <td data-label="Status"><span className={'badge ps-' + (p.status === 'paid' ? 'completed' : 'in_progress')}>{p.status === 'paid' ? 'Paid ' + date(p.paid_date) : 'Draft'}</span></td>
              </tr>))}
            </tbody>
          </table>
        )}
      </section>

      <Documents owner="employee" id={e.id} canUpload={e.can_edit} types={['Contract', 'ID / passport', 'CV', 'Certificate', 'NDA', 'Other']} hint="Contracts, ID, CV, NDAs" />

      {modal === 'edit' && <EmployeeForm employee={e} canPay={e.can_pay} onClose={() => setModal(null)} onSaved={reload} />}
      {modal === 'salary' && (
        <FormModal title={'New salary for ' + e.name} initial={{ effective_from: today().slice(0, 8) + '01', amount: '', currency: e.salary_currency || e.salary_cur || mainCurrency(), period: 'month', note: '' }}
          onClose={() => setModal(null)}
          onSubmit={async (v) => { await api(`employees/${e.id}/salaries`, { method: 'POST', body: v }); toast('Salary saved.'); reload(); }}>
          {(v, set, setV) => (<>
            <Field label="From"><input type="date" value={v.effective_from} onChange={set('effective_from')} required /></Field>
            <Field label="Amount"><input inputMode="decimal" value={v.amount} onChange={set('amount')} required /></Field>
            <Field label="Currency"><input value={v.currency} maxLength={3} onChange={(ev) => setV({ ...v, currency: ev.target.value.toUpperCase() })} required /></Field>
            <Field label="Per"><select value={v.period} onChange={set('period')}><option value="month">Month</option><option value="hour">Hour (paid by attendance hours)</option></select></Field>
            <Field label="Note" full><input value={v.note} onChange={set('note')} maxLength={300} placeholder="Yearly raise, promotion…" /></Field>
          </>)}
        </FormModal>
      )}
      {delSalary && <Confirm title="Delete this salary line?" text={`${money(delSalary.amount, false, delSalary.currency)} from ${date(delSalary.effective_from)}. Payslips already made keep their amounts.`}
        onClose={() => setDelSalary(null)} onConfirm={async () => { await api('salaries/' + delSalary.id, { method: 'DELETE' }); reload(); }} />}
      {modal === 'delete' && <Confirm title={'Delete ' + e.name + '?'} text="The employee record, attendance, salaries, payslips and HR documents will be removed. Their CRM account is not affected. Usually it is better to set the status to Left."
        onClose={() => setModal(null)} onConfirm={async () => { await api('employees/' + e.id, { method: 'DELETE' }); location.hash = '#/hr/employees'; }} />}
    </>
  );
}

function MonthGrid({ month, days }) {
  const by = Object.fromEntries((days || []).map((d) => [d.day, d]));
  const first = new Date(month + '-01T12:00:00');
  const count = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const pad = (first.getDay() + 6) % 7;     // weeks start on Monday
  const cells = [...Array(pad).fill(null), ...Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)];
  return (
    <>
      <div className="month-grid" role="grid" aria-label={'Attendance in ' + monthLabel(month)}>
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="mg-head">{d}</div>)}
        {cells.map((d, i) => d === null ? <div key={'p' + i} /> : (
          <div key={d} className={'mg-day' + (by[d] ? ' at-' + by[d].status : '') + (d === today() ? ' is-today' : '')} title={by[d] ? attLabel(by[d].status) + (by[d].hours ? ` · ${Number(by[d].hours)} h` : '') + (by[d].note ? ' · ' + by[d].note : '') : ''}>
            <span>{+d.slice(8)}</span>{by[d] && <b>{ATTENDANCE.find((a) => a.id === by[d].status)?.short}</b>}
          </div>
        ))}
      </div>
      <p className="legend small muted">{ATTENDANCE.map((a) => <span key={a.id} className={'lg at-' + a.id}><b>{a.short}</b> {a.label}</span>)}</p>
    </>
  );
}

const EMP_KEYS = ['name', 'job_title', 'department_id', 'status', 'employment_type', 'work_email', 'personal_email', 'phone', 'country', 'joining_date', 'leaving_date',
  'services', 'languages', 'bank_name', 'bank_branch', 'beneficiary_name', 'account_number', 'iban_swift', 'salary_currency', 'notes', 'user_id'];

export function EmployeeForm({ employee, canPay, onClose, onSaved }) {
  const { user } = useSession();
  const { data: departments } = useLoad('departments');
  const { data: people } = useLoad('employees');
  const { data: users } = useLoad('users');
  const toast = useToast();
  const e = employee || {};
  const initial = Object.fromEntries(EMP_KEYS.map((k) => [k, e[k] == null ? '' : String(e[k])]));
  if (!employee) { initial.status = 'active'; initial.employment_type = 'full_time'; initial.joining_date = today(); }
  initial.supervisor_ids = (e.supervisor_ids || []).map(String);
  const pay = canPay ?? allow(user, 'employees', 'payroll');
  return (
    <FormModal xwide title={employee ? 'Edit ' + employee.name : 'New employee'} initial={initial} onClose={onClose}
      onSubmit={async (v) => {
        const body = { ...v, department_id: v.department_id ? +v.department_id : null, user_id: v.user_id ? +v.user_id : null, supervisor_ids: v.supervisor_ids.map(Number) };
        if (!pay) ['bank_name', 'bank_branch', 'beneficiary_name', 'account_number', 'iban_swift', 'salary_currency'].forEach((k) => delete body[k]);
        const r = await api(employee ? 'employees/' + employee.id : 'employees', { method: employee ? 'PATCH' : 'POST', body });
        toast('Employee saved.');
        onSaved(r.id || employee.id);
      }}>
      {(v, set, setV) => (<>
        <Field label="Full name"><input value={v.name} onChange={set('name')} required maxLength={160} /></Field>
        <Field label="Job title"><input value={v.job_title} onChange={set('job_title')} maxLength={120} /></Field>
        <Field label="Department">
          <select value={v.department_id} onChange={set('department_id')}>
            <option value="">—</option>
            {(Array.isArray(departments) ? departments : []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </Field>
        <Field label="Type"><select value={v.employment_type} onChange={set('employment_type')}>{EMP_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select></Field>
        <Field label="Status"><select value={v.status} onChange={set('status')}>{EMP_STATUSES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select></Field>
        <Field label="CRM account" hint="Links attendance, expenses and tasks to this person">
          <select value={v.user_id} onChange={set('user_id')}>
            <option value="">None</option>
            {(Array.isArray(users) ? users : []).map((u) => <option key={u.id} value={u.id}>{u.name}{u.email ? ' · ' + u.email : ''}</option>)}
          </select>
        </Field>
        <Field label="Joined"><input type="date" value={v.joining_date} onChange={set('joining_date')} /></Field>
        <Field label="Left"><input type="date" value={v.leaving_date} onChange={set('leaving_date')} /></Field>
        <Field label="Work email"><input type="email" value={v.work_email} onChange={set('work_email')} maxLength={190} /></Field>
        <Field label="Personal email"><input type="email" value={v.personal_email} onChange={set('personal_email')} maxLength={190} /></Field>
        <Field label="Phone"><input value={v.phone} onChange={set('phone')} maxLength={60} /></Field>
        <Field label="Country"><input value={v.country} onChange={set('country')} maxLength={80} /></Field>
        <Field label="Languages" hint="For linguists, e.g. English > Arabic"><input value={v.languages} onChange={set('languages')} maxLength={500} /></Field>
        <Field label="Services"><input value={v.services} onChange={set('services')} maxLength={500} placeholder="Translation, MTPE, DTP…" /></Field>
        <fieldset className="perm-group full">
          <legend>Supervisors · they see this person's work when their role reaches “Team”</legend>
          <div className="check-cols">
            {(Array.isArray(people) ? people : []).filter((p) => p.id !== e.id && p.status !== 'left').map((p) => (
              <label key={p.id} className="check tight">
                <input type="checkbox" checked={v.supervisor_ids.includes(String(p.id))}
                  onChange={(ev) => setV({ ...v, supervisor_ids: ev.target.checked ? [...v.supervisor_ids, String(p.id)] : v.supervisor_ids.filter((x) => x !== String(p.id)) })} />
                <span>{p.name}</span>
              </label>
            ))}
          </div>
        </fieldset>
        {pay && <>
          <Field label="Bank"><input value={v.bank_name} onChange={set('bank_name')} maxLength={120} /></Field>
          <Field label="Branch"><input value={v.bank_branch} onChange={set('bank_branch')} maxLength={120} /></Field>
          <Field label="Account holder"><input value={v.beneficiary_name} onChange={set('beneficiary_name')} maxLength={160} /></Field>
          <Field label="Account number"><input value={v.account_number} onChange={set('account_number')} maxLength={80} /></Field>
          <Field label="IBAN / SWIFT"><input value={v.iban_swift} onChange={set('iban_swift')} maxLength={80} /></Field>
          <Field label="Salary currency"><input value={v.salary_currency} maxLength={3} onChange={(ev) => setV({ ...v, salary_currency: ev.target.value.toUpperCase() })} /></Field>
        </>}
        <Field label="HR notes (only HR sees these)" full><textarea rows={3} value={v.notes} onChange={set('notes')} maxLength={5000} /></Field>
      </>)}
    </FormModal>
  );
}

/* ---------- Attendance ---------- */

function Attendance() {
  const [day, setDay] = useState(today());
  const [view, setView] = useState('day');
  const [month, setMonth] = useState(thisMonth());
  const { data, error, reload } = useLoad('attendance?day=' + day, [day]);
  const { data: sum } = useLoad(view === 'month' ? 'attendance/summary?month=' + month : null, [view, month]);
  const [edits, setEdits] = useState({});
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const rows = (data?.rows || []).map((r) => ({ ...r, ...(edits[r.employee_id] || {}) }));
  const change = (id, k, val) => setEdits((o) => ({ ...o, [id]: { ...(o[id] || {}), [k]: val } }));
  const allPresent = () => { const n = { ...edits }; rows.forEach((r) => { if (!r.status) n[r.employee_id] = { ...(n[r.employee_id] || {}), status: 'present' }; }); setEdits(n); };
  const save = async () => {
    setBusy(true);
    try {
      await api('attendance', { method: 'PUT', body: { day, rows: Object.entries(edits).map(([id, e]) => ({ employee_id: +id, ...rows.find((r) => r.employee_id === +id), ...e })) } });
      toast('Attendance saved.'); setEdits({}); reload();
    } catch (x) { toast(x.message, 'bad'); }
    setBusy(false);
  };
  return (
    <section className="card">
      <div className="card-head">
        <div className="tools">
          <select aria-label="View" value={view} onChange={(e) => setView(e.target.value)}><option value="day">One day</option><option value="month">Month summary</option></select>
          {view === 'day'
            ? <input type="date" aria-label="Day" value={day} onChange={(e) => { setDay(e.target.value); setEdits({}); }} />
            : <input type="month" aria-label="Month" value={month} onChange={(e) => setMonth(e.target.value)} />}
        </div>
        {view === 'day' && <div className="tools">
          <button className="btn ghost small" onClick={allPresent}>Mark the rest present</button>
          <button className="btn small" disabled={busy || Object.keys(edits).length === 0} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
        </div>}
      </div>
      {view === 'day' ? (!data ? <Loading error={error} onRetry={reload} /> : rows.length === 0 ? <p className="muted">Nobody you can record attendance for.</p> : (
        <div className="scroll">
          <table className="stack attendance">
            <thead><tr><th>Employee</th><th>Status</th><th>Hours</th><th>Note</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.employee_id} className={edits[r.employee_id] ? 'changed' : ''}>
                <td data-label="Employee"><a href={'#/employees/' + r.employee_id}>{r.name}</a><small className="block muted">{[r.job_title, r.department_name].filter(Boolean).join(' · ')}</small></td>
                <td data-label="Status">
                  <select aria-label={'Status for ' + r.name} className={'att-select at-' + (r.status || 'none')} value={r.status || ''} onChange={(e) => change(r.employee_id, 'status', e.target.value)}>
                    <option value="">Not recorded</option>
                    {ATTENDANCE.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
                  </select>
                </td>
                <td data-label="Hours"><input aria-label={'Hours for ' + r.name} className="hours" inputMode="decimal" value={r.hours == null ? '' : r.hours} onChange={(e) => change(r.employee_id, 'hours', e.target.value)} placeholder="—" /></td>
                <td data-label="Note"><input aria-label={'Note for ' + r.name} value={r.note || ''} onChange={(e) => change(r.employee_id, 'note', e.target.value)} maxLength={300} />{r.recorded_by_name && <small className="block muted">by {r.recorded_by_name}</small>}</td>
              </tr>))}
            </tbody>
          </table>
        </div>
      )) : !sum ? <Loading /> : (
        <div className="scroll">
          <table className="stack">
            <thead><tr><th>Employee</th>{ATTENDANCE.map((a) => <th key={a.id} className="num">{a.label}</th>)}<th className="num">Hours</th></tr></thead>
            <tbody>{sum.rows.map((r) => (
              <tr key={r.employee_id}>
                <td data-label="Employee"><a href={'#/employees/' + r.employee_id}>{r.name}</a></td>
                {ATTENDANCE.map((a) => <td key={a.id} data-label={a.label} className="num">{r.days[a.id] || <span className="muted">0</span>}</td>)}
                <td data-label="Hours" className="num">{r.hours ? Number(r.hours).toFixed(1) : <span className="muted">—</span>}</td>
              </tr>))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/* ---------- Payroll ---------- */

function Payroll() {
  const [month, setMonth] = useState(thisMonth());
  const { data, error, reload } = useLoad('payslips?month=' + month, [month]);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const generate = async () => {
    setBusy(true);
    try { const r = await api('payslips/generate', { method: 'POST', body: { month } }); toast((r.created ?? 0) + ' draft payslip' + (r.created === 1 ? '' : 's') + ' made.'); reload(); } catch (x) { toast(x.message, 'bad'); }
    setBusy(false);
  };
  const totals = {};
  (data?.rows || []).forEach((p) => { totals[p.currency] = (totals[p.currency] || 0) + Number(p.net); });
  return (
    <section className="card flush">
      <div className="card-head pad">
        <div className="tools">
          <button className="btn ghost small" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Previous month">←</button>
          <input type="month" aria-label="Month" value={month} onChange={(e) => setMonth(e.target.value)} />
          <button className="btn ghost small" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Next month">→</button>
        </div>
        <div className="tools">
          {data && <ExportButton mod="employees" name={'payslips-' + month} rows={data.rows} columns={[
            ['Employee', (p) => p.name], ['Department', (p) => p.department_name], ['Month', (p) => p.month.slice(0, 7)], ['Currency', (p) => p.currency],
            ['Base', (p) => p.base_salary], ['Earnings', (p) => p.earnings], ['Deductions', (p) => p.deductions], ['Net', (p) => p.net], ['Status', (p) => p.status], ['Paid on', (p) => p.paid_date]]} />}
          {data?.missing?.length > 0 && <button className="btn small" disabled={busy} onClick={generate}>{busy ? 'Making…' : `Make ${data.missing.length} payslip${data.missing.length === 1 ? '' : 's'}`}</button>}
        </div>
      </div>
      {!data ? <Loading error={error} onRetry={reload} /> : (<>
        {data.missing.length > 0 && <p className="pad muted small">No payslip yet for {monthLabel(month)}: {data.missing.map((m) => m.name).join(', ')}. Drafts use their salary, hours from attendance, and over-quota work from their tasks.</p>}
        {data.rows.length === 0 ? <p className="empty muted">No payslips for {monthLabel(month)}.</p> : (
          <div className="scroll">
            <table className="stack clickable">
              <thead><tr><th>Employee</th><th className="num">Base</th><th className="num">Earnings</th><th className="num">Deductions</th><th className="num">Net</th><th>Status</th></tr></thead>
              <tbody>{data.rows.map((p) => (
                <tr key={p.id} onClick={() => { location.hash = '#/payslips/' + p.id; }}>
                  <td data-label="Employee"><a href={'#/payslips/' + p.id} onClick={(e) => e.stopPropagation()}>{p.name}</a>{p.job_title && <small className="block muted">{p.job_title}</small>}</td>
                  <td data-label="Base" className="num">{money(p.base_salary, false, p.currency)}</td>
                  <td data-label="Earnings" className="num">{+p.earnings ? '+' + money(p.earnings, false, p.currency) : <span className="muted">—</span>}</td>
                  <td data-label="Deductions" className="num">{+p.deductions ? '−' + money(p.deductions, false, p.currency) : <span className="muted">—</span>}</td>
                  <td data-label="Net" className="num"><b>{money(p.net, false, p.currency)}</b></td>
                  <td data-label="Status"><span className={'badge ps-' + (p.status === 'paid' ? 'completed' : 'in_progress')}>{p.status === 'paid' ? 'Paid' : 'Draft'}</span></td>
                </tr>))}
              </tbody>
              <tfoot><tr><th>Total net</th><td colSpan={3} /><td className="num"><b>{Object.entries(totals).map(([c, t]) => money(t, false, c)).join(' + ')}</b></td><td /></tr></tfoot>
            </table>
          </div>
        )}
      </>)}
    </section>
  );
}

export function PayslipView({ id }) {
  const { data: p, error, reload } = useLoad('payslips/' + id);
  const [modal, setModal] = useState(null);
  const toast = useToast();
  const back = <a className="back no-print" href={'#/hr/payroll'}>← Payroll</a>;
  if (!p) return <>{back}<Loading error={error} onRetry={reload} /></>;
  const earnings = p.lines.filter((l) => l.kind === 'earning');
  const deductions = p.lines.filter((l) => l.kind === 'deduction');
  const m = (v) => money(v, false, p.currency);
  return (
    <>
      {p.can_edit ? back : <a className="back no-print" href="#/account">← Your account</a>}
      <header className="page-head no-print">
        <div><h1>Payslip · {p.name}</h1><p className="muted">{monthLabel(p.month)} · {p.status === 'paid' ? 'Paid ' + date(p.paid_date) + (p.payment_method ? ' by ' + p.payment_method : '') : 'Draft'}</p></div>
        <div className="tools">
          <button className="btn ghost" onClick={() => window.print()}>Print / Save as PDF</button>
          {p.can_edit && p.status !== 'paid' && <>
            <button className="btn ghost" onClick={() => setModal('lines')}>Edit lines</button>
            <button className="btn" onClick={() => setModal('pay')}>Mark paid</button>
            <button className="btn ghost danger-text" onClick={() => setModal('delete')}>Delete</button>
          </>}
          {p.can_edit && p.status === 'paid' && <button className="btn ghost" onClick={async () => { await api(`payslips/${p.id}/pay`, { method: 'POST', body: { undo: true } }); toast('Back to draft.'); reload(); }}>Mark unpaid</button>}
        </div>
      </header>
      <article className="paper payslip">
        <div className="paper-head">
          <div><h2>{p.company || 'Payslip'}</h2><p className="muted">Payslip for {monthLabel(p.month)}</p></div>
          <div className="right"><b>{p.name}</b><small className="block">{[p.job_title, p.department_name].filter(Boolean).join(' · ')}</small></div>
        </div>
        <table className="paper-lines">
          <thead><tr><th>Earnings</th><th className="num">Amount</th></tr></thead>
          <tbody>
            <tr><td>Base salary</td><td className="num">{m(p.base_salary)}</td></tr>
            {earnings.map((l) => <tr key={l.id}><td>{l.label}</td><td className="num">{m(l.amount)}</td></tr>)}
          </tbody>
          {deductions.length > 0 && <>
            <thead><tr><th>Deductions</th><th className="num" /></tr></thead>
            <tbody>{deductions.map((l) => <tr key={l.id}><td>{l.label}</td><td className="num">−{m(l.amount)}</td></tr>)}</tbody>
          </>}
          <tfoot><tr><th>Net pay</th><th className="num">{m(p.net)}</th></tr></tfoot>
        </table>
        {(p.bank_name || p.account_number || p.iban_swift) && <p className="small muted">Paid to: {[p.bank_name, p.account_number, p.iban_swift].filter(Boolean).join(' · ')}</p>}
        {p.notes && <p className="pre small">{p.notes}</p>}
      </article>

      {modal === 'lines' && (
        <FormModal wide title="Payslip lines" initial={{ base_salary: String(p.base_salary), notes: p.notes || '', lines: p.lines.map((l) => ({ kind: l.kind, label: l.label, amount: String(l.amount) })) }}
          onClose={() => setModal(null)}
          onSubmit={async (v) => { await api('payslips/' + p.id, { method: 'PATCH', body: v }); toast('Payslip saved.'); reload(); }}>
          {(v, set, setV) => (<>
            <Field label="Base salary"><input inputMode="decimal" value={v.base_salary} onChange={set('base_salary')} required /></Field>
            <div className="full">
              {v.lines.map((l, i) => (
                <div key={i} className="line-row">
                  <select aria-label="Kind" value={l.kind} onChange={(e) => setV({ ...v, lines: v.lines.map((x, j) => j === i ? { ...x, kind: e.target.value } : x) })}>
                    <option value="earning">Earning (+)</option><option value="deduction">Deduction (−)</option>
                  </select>
                  <input aria-label="Description" value={l.label} placeholder="Bonus, overtime, tax, social insurance…" onChange={(e) => setV({ ...v, lines: v.lines.map((x, j) => j === i ? { ...x, label: e.target.value } : x) })} required />
                  <input aria-label="Amount" inputMode="decimal" value={l.amount} onChange={(e) => setV({ ...v, lines: v.lines.map((x, j) => j === i ? { ...x, amount: e.target.value } : x) })} required />
                  <button type="button" className="link danger-text" aria-label="Remove line" onClick={() => setV({ ...v, lines: v.lines.filter((_, j) => j !== i) })}>×</button>
                </div>
              ))}
              <button type="button" className="btn ghost small" onClick={() => setV({ ...v, lines: [...v.lines, { kind: 'earning', label: '', amount: '' }] })}>Add line</button>
            </div>
            <Field label="Notes on the payslip" full><textarea rows={2} value={v.notes} onChange={set('notes')} maxLength={2000} /></Field>
          </>)}
        </FormModal>
      )}
      {modal === 'pay' && (
        <FormModal title="Mark paid" initial={{ paid_date: today(), payment_method: 'Bank transfer' }} submitLabel="Mark paid" onClose={() => setModal(null)}
          onSubmit={async (v) => { await api(`payslips/${p.id}/pay`, { method: 'POST', body: v }); toast('Paid. ' + p.name + ' can now see it on their account page.'); reload(); }}>
          {(v, set) => (<>
            <Field label="Paid on"><input type="date" value={v.paid_date} onChange={set('paid_date')} required /></Field>
            <Field label="How"><select value={v.payment_method} onChange={set('payment_method')}>{[...PAYMENT_METHODS, 'Cash'].map((x) => <option key={x}>{x}</option>)}</select></Field>
          </>)}
        </FormModal>
      )}
      {modal === 'delete' && <Confirm title="Delete this draft payslip?" text="You can make it again from Payroll." onClose={() => setModal(null)}
        onConfirm={async () => { await api('payslips/' + p.id, { method: 'DELETE' }); location.hash = '#/hr/payroll'; }} />}
    </>
  );
}

/* ---------- Departments ---------- */

function Departments() {
  const { data, error, reload } = useLoad('departments');
  const [edit, setEdit] = useState(null);
  const [del, setDel] = useState(null);
  if (!data) return <Loading error={error} onRetry={reload} />;
  return (
    <section className="card">
      <div className="card-head"><h2>Departments</h2><button className="btn small" onClick={() => setEdit({ name: '' })}>New department</button></div>
      <ul className="lookup-list">
        {data.map((d) => (
          <li key={d.id}>
            <span>{d.name} <small className="muted">· {d.people} {+d.people === 1 ? 'person' : 'people'}</small></span>
            <span className="row-actions"><button className="link" onClick={() => setEdit(d)}>Rename</button><button className="link danger-text" onClick={() => setDel(d)}>Delete</button></span>
          </li>
        ))}
      </ul>
      {edit && (
        <FormModal title={edit.id ? 'Rename department' : 'New department'} initial={{ name: edit.name }} onClose={() => setEdit(null)}
          onSubmit={async (v) => { await api(edit.id ? 'departments/' + edit.id : 'departments', { method: edit.id ? 'PATCH' : 'POST', body: v }); reload(); }}>
          {(v, set) => <Field label="Name" full><input value={v.name} onChange={set('name')} required maxLength={120} /></Field>}
        </FormModal>
      )}
      {del && <Confirm title={'Delete ' + del.name + '?'} text={+del.people ? `${del.people} ${+del.people === 1 ? 'person is' : 'people are'} in it. They will have no department.` : 'Nobody is in it.'}
        onClose={() => setDel(null)} onConfirm={async () => { await api('departments/' + del.id, { method: 'DELETE' }); reload(); }} />}
    </section>
  );
}

/* ---------- Self-service on the account page ---------- */

export function MyHR() {
  const { data, error, reload } = useLoad('me/hr');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  if (!data) return <Loading error={error} onRetry={reload} />;
  const e = data.employee;
  if (!e) return null;
  const check = async (status) => {
    setBusy(true);
    try { await api('me/attendance', { method: 'POST', body: { status } }); toast(status === 'sick' ? 'Get well soon. Your supervisor has been told.' : 'Recorded for today.'); reload(); } catch (x) { toast(x.message, 'bad'); }
    setBusy(false);
  };
  const month = e.month || thisMonth();
  const counts = (e.attendance || []).reduce((o, d) => ({ ...o, [d.status]: (o[d.status] || 0) + 1 }), {});
  return (
    <>
      <section className="card">
        <div className="card-head">
          <div><h2>Today</h2><p className="muted small">{e.today ? 'Recorded: ' + attLabel(e.today.status) : 'Not recorded yet.'}</p></div>
          <div className="tools">
            {['present', 'remote', 'half_day', 'sick'].map((s) => (
              <button key={s} className={'btn small' + (e.today?.status === s ? '' : ' ghost')} disabled={busy} onClick={() => check(s)}>{attLabel(s)}</button>
            ))}
          </div>
        </div>
        <h3>{monthLabel(month)}</h3>
        <MonthGrid month={month} days={e.attendance} />
        <p className="small muted">{Object.entries(counts).map(([k, n]) => `${attLabel(k)}: ${n}`).join(' · ') || 'Nothing recorded this month.'}</p>
      </section>
      <div className="cols">
        <section className="card">
          <div className="card-head"><h2>Your payslips</h2></div>
          {e.payslips.length === 0 ? <p className="muted">None yet.</p> : (
            <ul className="list">{e.payslips.map((p) => <li key={p.id}><a href={'#/payslips/' + p.id}><span>{monthLabel(p.month)}</span><b>{money(p.net, false, p.currency)}</b></a></li>)}</ul>
          )}
        </section>
        <section className="card">
          <div className="card-head"><h2>Your expenses</h2><a className="btn small ghost" href="#/expenses">All expenses</a></div>
          {e.expenses.length === 0 ? <p className="muted">None yet.</p> : (
            <ul className="list">{e.expenses.map((x) => <li key={x.id}><a href={'#/expenses/' + x.id}><span>{x.item}<small>{date(x.purchase_date)}</small></span><span className="right">{money(x.amount, false, x.currency)} <ExpenseStatus x={x} /></span></a></li>)}</ul>
          )}
        </section>
      </div>
    </>
  );
}
