import React, { useMemo, useState } from 'react';
import { api } from '../api.js';
import { date, money, today, mainCurrency, PAYMENT_METHODS } from '../format.js';
import { Confirm, Field, FormModal, Loading, Modal, useLoad, useToast } from '../ui.jsx';
import { useSession, allow } from '../session.js';
import { useLookups } from '../forms.jsx';
import { Documents } from './Files.jsx';
import { ExportButton } from '../csv.jsx';

/* Expenses: what people spent for the company, with receipts, approval and payment. */

export const EXPENSE_STATUSES = [
  { id: 'submitted', label: 'Waiting for approval' },
  { id: 'approved', label: 'Approved' },
  { id: 'rejected', label: 'Rejected' },
  { id: 'paid', label: 'Paid' },
];
export const expenseStatusLabel = (id) => EXPENSE_STATUSES.find((s) => s.id === id)?.label ?? id;
export const ExpenseStatus = ({ x }) => <span className={'badge xs-' + x.status}>{expenseStatusLabel(x.status)}</span>;

export default function Expenses() {
  const { user } = useSession();
  const [scope, setScope] = useState('all');
  const { data, error, reload } = useLoad('expenses' + (scope === 'mine' ? '?scope=mine' : ''), [scope]);
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [adding, setAdding] = useState(false);
  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    return (data?.items || [])
      .filter((x) => !status || x.status === status)
      .filter((x) => !s || [x.item, x.store, x.category, x.employee_name, x.project_no && '#' + x.project_no, x.notes].some((v) => v && String(v).toLowerCase().includes(s)));
  }, [data, status, search]);
  if (!data) return <Loading error={error} onRetry={reload} />;
  const cur = data.currency || mainCurrency();
  const sum = (list) => list.reduce((t, x) => t + Number(x.amount_base || 0), 0);
  const items = data.items;
  const waiting = items.filter((x) => x.status === 'submitted');
  const toPay = items.filter((x) => x.status === 'approved' && +x.reimburse);
  const year = String(new Date().getFullYear());
  const paidYear = items.filter((x) => x.status === 'paid' && (x.paid_date || '').startsWith(year));
  return (
    <>
      <header className="page-head">
        <div>
          <h1>Expenses</h1>
          <p className="muted">Taxis, software, courier costs and other spending, with receipts.{data.can_approve ? ' You can approve and pay expenses.' : ' An approver checks each one.'}</p>
        </div>
        <div className="tools">
          <input type="search" placeholder="Search item, store, person" aria-label="Search expenses" value={search} onChange={(e) => setSearch(e.target.value)} />
          <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Any status</option>
            {EXPENSE_STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
          <select aria-label="Whose" value={scope} onChange={(e) => setScope(e.target.value)}>
            <option value="all">{data.can_approve ? 'Everyone' : 'All I can see'}</option>
            <option value="mine">Only mine</option>
          </select>
          <ExportButton mod="expenses" name="expenses" rows={rows} columns={[
            ['Date', (x) => x.purchase_date], ['Item', (x) => x.item], ['Store', (x) => x.store], ['Category', (x) => x.category],
            ['Amount', (x) => x.amount], ['Currency', (x) => x.currency], ['Rate', (x) => x.exchange_rate], ['Amount ' + cur, (x) => x.amount_base],
            ['Employee', (x) => x.employee_name], ['Project #', (x) => x.project_no], ['Reimburse', (x) => (+x.reimburse ? 'Yes' : 'No')],
            ['Status', (x) => expenseStatusLabel(x.status)], ['Decided by', (x) => x.decided_by_name], ['Note', (x) => x.decision_note],
            ['Paid on', (x) => x.paid_date], ['Paid by', (x) => x.payment_method], ['Receipts', (x) => x.receipts]]} />
          {allow(user, 'expenses', 'create') && <button className="btn" onClick={() => setAdding(true)}>New expense</button>}
        </div>
      </header>

      <div className="kpis">
        <button className="kpi as-btn" onClick={() => setStatus('submitted')}><span>Waiting for approval</span><b>{money(sum(waiting), false, cur)}</b><small>{waiting.length} expense{waiting.length === 1 ? '' : 's'}</small></button>
        <button className="kpi as-btn" onClick={() => setStatus('approved')}><span>Approved, to pay back</span><b>{money(sum(toPay), false, cur)}</b><small>{toPay.length} expense{toPay.length === 1 ? '' : 's'}</small></button>
        <button className="kpi as-btn" onClick={() => setStatus('paid')}><span>Paid in {year}</span><b>{money(sum(paidYear), false, cur)}</b><small>{paidYear.length} expense{paidYear.length === 1 ? '' : 's'}</small></button>
      </div>

      {items.length === 0 ? (
        <div className="card empty">
          <h2>No expenses yet</h2>
          <p className="muted">Record what you spend for work, attach the receipt, and an approver will check it.</p>
          {allow(user, 'expenses', 'create') && <button className="btn" onClick={() => setAdding(true)}>Add an expense</button>}
        </div>
      ) : (
        <section className="card flush">
          <ExpenseTable rows={rows} cur={cur} />
          {rows.length === 0 && <p className="empty muted">No expenses match these filters.</p>}
        </section>
      )}
      {adding && <ExpenseForm canApprove={data.can_approve} onClose={() => setAdding(false)} onSaved={(id) => { location.hash = '#/expenses/' + id; }} />}
    </>
  );
}

export function ExpenseTable({ rows, cur, showPerson = true }) {
  return (
    <div className="scroll">
      <table className="stack clickable">
        <thead><tr><th>Date</th><th>Item</th>{showPerson && <th>Person</th>}<th>Category</th><th className="num">Amount</th><th>Status</th><th>Receipts</th></tr></thead>
        <tbody>
          {rows.map((x) => (
            <tr key={x.id} onClick={() => { location.hash = '#/expenses/' + x.id; }}>
              <td data-label="Date" className="nowrap">{date(x.purchase_date)}</td>
              <td data-label="Item"><a href={'#/expenses/' + x.id} onClick={(e) => e.stopPropagation()}>{x.item}</a>{x.store && <small className="block muted">{x.store}</small>}</td>
              {showPerson && <td data-label="Person">{x.employee_name || x.created_by_name || <span className="muted">—</span>}</td>}
              <td data-label="Category">{x.category || <span className="muted">—</span>}{x.project_no && <small className="block muted">Project #{x.project_no}</small>}</td>
              <td data-label="Amount" className="num">{money(x.amount, false, x.currency)}{x.currency !== cur && <small className="block muted">{money(x.amount_base, false, cur)}</small>}</td>
              <td data-label="Status"><ExpenseStatus x={x} />{+x.reimburse === 1 && x.status !== 'paid' && <small className="block muted">To pay back</small>}</td>
              <td data-label="Receipts">{+x.receipts ? x.receipts : <span className="muted">None</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ExpenseDetail({ id }) {
  const { data: x, error, reload } = useLoad('expenses/' + id);
  const [modal, setModal] = useState(null);
  const toast = useToast();
  const back = <a className="back" href="#/expenses">← All expenses</a>;
  if (!x) return <>{back}<Loading error={error} onRetry={reload} /></>;
  const cur = mainCurrency();
  const decide = async (body, msg) => { await api(`expenses/${x.id}/decision`, { method: 'POST', body }); toast(msg); reload(); };
  return (
    <>
      {back}
      <header className="page-head">
        <div>
          <h1>{x.item} <ExpenseStatus x={x} /></h1>
          <p className="muted">{money(x.amount, false, x.currency)}{x.currency !== cur && ` (${money(x.amount_base, false, cur)})`} · {date(x.purchase_date)}{x.store ? ' · ' + x.store : ''}</p>
        </div>
        <div className="tools">
          {x.can_decide && x.status === 'submitted' && <>
            <button className="btn" onClick={() => decide({ status: 'approved' }, 'Expense approved.')}>Approve</button>
            <button className="btn ghost danger-text" onClick={() => setModal('reject')}>Reject</button>
          </>}
          {x.can_decide && x.status === 'approved' && <button className="btn" onClick={() => setModal('pay')}>{+x.reimburse ? 'Mark paid back' : 'Mark paid'}</button>}
          {x.can_decide && x.status !== 'submitted' && <button className="btn ghost" onClick={() => decide({ status: 'submitted' }, 'Back to waiting for approval.')}>Undo decision</button>}
          {x.can_edit && <button className="btn ghost" onClick={() => setModal('edit')}>Edit</button>}
          {x.can_delete && <button className="btn ghost danger-text" onClick={() => setModal('delete')}>Delete</button>}
        </div>
      </header>

      {x.status === 'rejected' && x.decision_note && (
        <div className="banner warn"><b>Rejected{x.decided_by_name ? ' by ' + x.decided_by_name : ''}:</b> {x.decision_note}{x.can_edit && ' Fix it and save to send it again.'}</div>
      )}

      <section className="card">
        <dl className="info-grid">
          <div className="info-item"><dt>Category</dt><dd>{x.category || <span className="muted">—</span>}</dd></div>
          <div className="info-item"><dt>Spent by</dt><dd>{x.employee_name || <span className="muted">—</span>}</dd></div>
          <div className="info-item"><dt>Project</dt><dd>{x.project_id ? <a href={'#/projects/' + x.project_id}>#{x.project_no}{x.project_title ? ' · ' + x.project_title : ''}</a> : <span className="muted">—</span>}</dd></div>
          <div className="info-item"><dt>Pay back to them</dt><dd>{+x.reimburse ? 'Yes, they paid it themselves' : 'No, paid by the company'}</dd></div>
          <div className="info-item"><dt>Exchange rate</dt><dd>{x.currency === cur ? <span className="muted">—</span> : `1 ${x.currency} = ${Number(x.exchange_rate)} ${cur}`}</dd></div>
          <div className="info-item"><dt>Recorded by</dt><dd>{x.created_by_name || <span className="muted">—</span>} <small className="muted">{date(x.created_at)}</small></dd></div>
          <div className="info-item"><dt>Decision</dt><dd>{x.decided_by_name ? <>{expenseStatusLabel(x.status === 'paid' ? 'approved' : x.status)} by {x.decided_by_name} <small className="muted">{date(x.decided_at)}</small></> : <span className="muted">Not yet</span>}</dd></div>
          <div className="info-item"><dt>Paid</dt><dd>{x.paid_date ? <>{date(x.paid_date)}{x.payment_method ? ' · ' + x.payment_method : ''}</> : <span className="muted">—</span>}</dd></div>
        </dl>
        {x.notes && <p className="pre">{x.notes}</p>}
      </section>

      <Documents owner="expense" id={x.id} canUpload={x.can_edit} title="Receipts" types={['Receipt', 'Invoice', 'Other']} hint="Photo or PDF of the receipt" />

      {modal === 'edit' && <ExpenseForm expense={x} canApprove={x.can_decide} onClose={() => setModal(null)} onSaved={reload} />}
      {modal === 'reject' && (
        <FormModal title="Reject this expense" initial={{ note: '' }} submitLabel="Reject" onClose={() => setModal(null)}
          onSubmit={async (v) => { await decide({ status: 'rejected', note: v.note }, 'Expense rejected. They have been told why.'); }}>
          {(v, set) => <Field label="Why? They will see this" full><textarea rows={3} value={v.note} onChange={set('note')} required maxLength={500} placeholder="For example: no receipt attached" /></Field>}
        </FormModal>
      )}
      {modal === 'pay' && (
        <FormModal title={+x.reimburse ? 'Mark paid back' : 'Mark paid'} initial={{ paid_date: today(), payment_method: 'Bank transfer' }} submitLabel="Mark paid" onClose={() => setModal(null)}
          onSubmit={async (v) => { await decide({ status: 'paid', ...v }, 'Marked paid.'); }}>
          {(v, set) => (<>
            <Field label="Paid on"><input type="date" value={v.paid_date} onChange={set('paid_date')} required /></Field>
            <Field label="How"><select value={v.payment_method} onChange={set('payment_method')}>{[...PAYMENT_METHODS, 'Cash', 'With salary'].map((m) => <option key={m}>{m}</option>)}</select></Field>
          </>)}
        </FormModal>
      )}
      {modal === 'delete' && <Confirm title="Delete this expense?" text="The expense and its receipts will be removed." onClose={() => setModal(null)}
        onConfirm={async () => { await api('expenses/' + x.id, { method: 'DELETE' }); location.hash = '#/expenses'; }} />}
    </>
  );
}

export function ExpenseForm({ expense, canApprove, onClose, onSaved }) {
  const lookups = useLookups();
  const { data: people } = useLoad('employees');
  const { data: projects } = useLoad('projects');
  const toast = useToast();
  const cur = mainCurrency();
  const e = expense || {};
  const initial = {
    item: e.item || '', store: e.store || '', category: e.category || '', purchase_date: e.purchase_date || today(),
    amount: e.amount || '', currency: e.currency || cur, exchange_rate: e.exchange_rate ? String(Number(e.exchange_rate)) : '1',
    employee_id: e.employee_id ? String(e.employee_id) : '', project_id: e.project_id ? String(e.project_id) : '',
    reimburse: expense ? !!+e.reimburse : true, notes: e.notes || '',
  };
  // People someone may book expenses for: approvers anyone, others themselves (and their team).
  const choices = (Array.isArray(people) ? people : []).filter((p) => p.status !== 'left' && (canApprove || !p.name_only));
  return (
    <FormModal wide title={expense ? 'Edit expense' : 'New expense'} initial={initial} onClose={onClose}
      onSubmit={async (v) => {
        const body = { ...v, employee_id: v.employee_id ? +v.employee_id : null, project_id: v.project_id ? +v.project_id : null, exchange_rate: v.currency === cur ? 1 : v.exchange_rate };
        const r = await api(expense ? 'expenses/' + expense.id : 'expenses', { method: expense ? 'PATCH' : 'POST', body });
        toast(expense ? 'Expense saved.' : 'Expense added. Now attach the receipt.');
        onSaved(r.id || expense.id);
      }}>
      {(v, set, setV) => (<>
        <Field label="What was it for"><input value={v.item} onChange={set('item')} required maxLength={200} placeholder="Taxi to the hospital, SDL licence…" /></Field>
        <Field label="Store or supplier"><input value={v.store} onChange={set('store')} maxLength={160} /></Field>
        <Field label="Category">
          <select value={v.category} onChange={set('category')}>
            <option value="">—</option>
            {(lookups?.expense_category || []).map((c) => <option key={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label="Date"><input type="date" value={v.purchase_date} onChange={set('purchase_date')} required /></Field>
        <Field label="Amount"><input inputMode="decimal" value={v.amount} onChange={set('amount')} required placeholder="0.00" /></Field>
        <Field label="Currency"><input value={v.currency} onChange={(ev) => setV({ ...v, currency: ev.target.value.toUpperCase().slice(0, 3) })} maxLength={3} required /></Field>
        {v.currency !== cur && <Field label={`1 ${v.currency || '…'} in ${cur}`} hint="Exchange rate on the day"><input inputMode="decimal" value={v.exchange_rate} onChange={set('exchange_rate')} required /></Field>}
        <Field label="Spent by">
          <select value={v.employee_id} onChange={set('employee_id')}>
            <option value="">Me</option>
            {choices.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
        <Field label="Project (optional)">
          <select value={v.project_id} onChange={set('project_id')}>
            <option value="">None</option>
            {(Array.isArray(projects) ? projects : []).slice(0, 400).map((p) => <option key={p.id} value={p.id}>#{p.project_no} {p.title || ''} · {p.client_name}</option>)}
          </select>
        </Field>
        <label className="check full"><input type="checkbox" checked={v.reimburse} onChange={(ev) => setV({ ...v, reimburse: ev.target.checked })} /><span>I paid it myself and need it paid back</span></label>
        <Field label="Notes" full><textarea rows={2} value={v.notes} onChange={set('notes')} maxLength={2000} /></Field>
      </>)}
    </FormModal>
  );
}
