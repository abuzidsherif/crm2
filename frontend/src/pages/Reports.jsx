import React, { useMemo, useState } from 'react';
import { api } from '../api.js';
import { date, money, today, leadStatusLabel, quoteStatusLabel, taskStatusLabel, projectStatusLabel, LEAD_STATUSES, QUOTE_STATUSES, TASK_STATUSES, PROJECT_STATUSES } from '../format.js';
import { Loading, useLoad } from '../ui.jsx';
import { ExportButton } from '../csv.jsx';
import { ACT_KINDS } from './Activities.jsx';
import { expenseStatusLabel, EXPENSE_STATUSES } from './Expenses.jsx';

/* Reports for a date range, like the old system's report generator, shown on screen
   with totals, and downloadable as CSV or printable as PDF. */

const INVOICE_STATUSES = [{ id: 'open', label: 'Open' }, { id: 'paid', label: 'Paid' }, { id: 'cancelled', label: 'Cancelled' }];
const CASE_STATUSES = [{ id: 'open', label: 'Open' }, { id: 'in_progress', label: 'In progress' }, { id: 'closed', label: 'Closed' }];
const invoiceStatusLabel = (s) => ({ open: 'Open', overdue: 'Overdue', paid: 'Paid', cancelled: 'Cancelled' }[s] || s);
const actLabel = (k) => ACT_KINDS.find((a) => a.id === k)?.label ?? k;

// Which filters each report offers.
const FILTERS = {
  leads_added: { owner: 'Owner', status: LEAD_STATUSES },
  leads_converted: { owner: 'Owner' },
  quotes: { owner: 'Client owner', status: QUOTE_STATUSES },
  activities: { owner: 'By' },
  cases: { status: CASE_STATUSES },
  client_invoices: { owner: 'Client owner', status: INVOICE_STATUSES },
  vendor_invoices: { vendor: true, status: INVOICE_STATUSES },
  expenses: { status: EXPENSE_STATUSES },
  pm_production: { manager: true, status: PROJECT_STATUSES },
  tasks: { vendor: true, manager: true, owner: 'Team member', status: TASK_STATUSES },
  vendor_production: { vendor: true, manager: true },
};

const LINKS = { clients: 'clients', quotes: 'quotes', invoices: 'invoices', cases: 'cases', expenses: 'expenses', projects: 'projects', tasks: 'tasks' };

function iso(d) { return d.toISOString().slice(0, 10); }
function presets() {
  const t = new Date(today() + 'T12:00:00');
  const y = t.getFullYear(), m = t.getMonth();
  const q = Math.floor(m / 3) * 3;
  return [
    { id: 'this_month', label: 'This month', from: iso(new Date(y, m, 1, 12)), to: iso(new Date(y, m + 1, 0, 12)) },
    { id: 'last_month', label: 'Last month', from: iso(new Date(y, m - 1, 1, 12)), to: iso(new Date(y, m, 0, 12)) },
    { id: 'this_quarter', label: 'This quarter', from: iso(new Date(y, q, 1, 12)), to: iso(new Date(y, q + 3, 0, 12)) },
    { id: 'last_quarter', label: 'Last quarter', from: iso(new Date(y, q - 3, 1, 12)), to: iso(new Date(y, q, 0, 12)) },
    { id: 'this_year', label: 'This year', from: `${y}-01-01`, to: `${y}-12-31` },
    { id: 'last_year', label: 'Last year', from: `${y - 1}-01-01`, to: `${y - 1}-12-31` },
  ];
}

function cell(col, row) {
  const v = row[col.key];
  if (v === null || v === undefined || v === '') return <span className="muted">—</span>;
  const k = col.kind;
  if (k === 'date') return date(v);
  if (k === 'money') return money(v, false, col.label.match(/\((\w{3})/)?.[1] || row.currency);
  if (k === 'num') return Number(v).toLocaleString();
  if (k === 'lead_status') return leadStatusLabel(v);
  if (k === 'quote_status') return quoteStatusLabel(v);
  if (k === 'task_status') return taskStatusLabel(v);
  if (k === 'invoice_status') return <span className={'badge is-' + v}>{invoiceStatusLabel(v)}</span>;
  if (k === 'expense_status') return expenseStatusLabel(v);
  if (k === 'activity_kind') return actLabel(v);
  if (k?.startsWith('link:')) return <a href={`#/${LINKS[k.slice(5)]}/${row.id}`}>{v}</a>;
  return String(v);
}
function plain(col, row) {
  const v = row[col.key];
  if (v === null || v === undefined) return '';
  const k = col.kind;
  if (k === 'lead_status') return leadStatusLabel(v);
  if (k === 'quote_status') return quoteStatusLabel(v);
  if (k === 'task_status') return taskStatusLabel(v);
  if (k === 'invoice_status') return invoiceStatusLabel(v);
  if (k === 'expense_status') return expenseStatusLabel(v);
  if (k === 'activity_kind') return actLabel(v);
  return v;
}
const moneyList = (o) => Object.entries(o || {}).map(([c, v]) => money(v, false, c)).join(' + ') || money(0);

export default function Reports() {
  const { data: meta, error, reload } = useLoad('reports/types');
  const pre = useMemo(presets, []);
  const [type, setType] = useState('');
  const [range, setRange] = useState({ preset: 'this_month', from: pre[0].from, to: pre[0].to });
  const [f, setF] = useState({ vendor: '', manager: '', owner: '', status: '' });
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (!meta) return <Loading error={error} onRetry={reload} />;
  const chosen = type || meta.types[0]?.id || '';
  const filters = FILTERS[chosen] || {};

  const run = async (e) => {
    e?.preventDefault();
    setBusy(true); setErr('');
    const qs = new URLSearchParams({ type: chosen, from: range.from, to: range.to });
    Object.entries(f).forEach(([k, v]) => { if (v && filters[k]) qs.set(k, v); });
    try { setResult(await api('reports?' + qs.toString())); } catch (x) { setErr(x.message); setResult(null); }
    setBusy(false);
  };
  const pickPreset = (id) => { const p = pre.find((x) => x.id === id); setRange(p ? { preset: id, from: p.from, to: p.to } : { ...range, preset: 'custom' }); };

  if (meta.types.length === 0) return (
    <>
      <header className="page-head"><div><h1>Reports</h1></div></header>
      <div className="card empty"><p className="muted">Your role has no modules to report on. Ask an admin.</p></div>
    </>
  );

  return (
    <>
      <header className="page-head no-print">
        <div><h1>Reports</h1><p className="muted">Choose a report and a date range. Each report only includes records you are allowed to see.</p></div>
      </header>

      <form className="card report-form no-print" onSubmit={run}>
        <label className="field"><span>Report</span>
          <select value={chosen} onChange={(e) => { setType(e.target.value); setResult(null); setF({ vendor: '', manager: '', owner: '', status: '' }); }}>
            {meta.types.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
        </label>
        <label className="field"><span>Period</span>
          <select value={range.preset} onChange={(e) => pickPreset(e.target.value)}>
            {pre.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            <option value="custom">Custom dates</option>
          </select>
        </label>
        <label className="field"><span>From</span><input type="date" value={range.from} required onChange={(e) => setRange({ ...range, preset: 'custom', from: e.target.value })} /></label>
        <label className="field"><span>To</span><input type="date" value={range.to} required onChange={(e) => setRange({ ...range, preset: 'custom', to: e.target.value })} /></label>
        {filters.vendor && meta.vendors.length > 0 && (
          <label className="field"><span>Vendor</span>
            <select value={f.vendor} onChange={(e) => setF({ ...f, vendor: e.target.value })}><option value="">All vendors</option>{meta.vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select>
          </label>
        )}
        {filters.manager && (
          <label className="field"><span>Project manager</span>
            <select value={f.manager} onChange={(e) => setF({ ...f, manager: e.target.value })}><option value="">All managers</option>{meta.managers.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select>
          </label>
        )}
        {filters.owner && (
          <label className="field"><span>{filters.owner}</span>
            <select value={f.owner} onChange={(e) => setF({ ...f, owner: e.target.value })}><option value="">Anyone</option>{meta.owners.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select>
          </label>
        )}
        {filters.status && (
          <label className="field"><span>Status</span>
            <select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="">Any status</option>{filters.status.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
          </label>
        )}
        <div className="report-go"><button className="btn" disabled={busy}>{busy ? 'Running…' : 'Run report'}</button></div>
      </form>
      {err && <p className="error no-print">{err}</p>}

      {result && <ReportResult r={result} />}
    </>
  );
}

function ReportResult({ r }) {
  const t = r.totals || {};
  const sums = Object.entries(t.sums || {});
  const label = (k) => r.columns.find((c) => c.key === k)?.label || k;
  return (
    <section className="report">
      <div className="card-head">
        <div>
          <h2>{r.title}</h2>
          <p className="muted small">{date(r.from)} to {date(r.to)} · {t.count} record{t.count === 1 ? '' : 's'}</p>
        </div>
        <div className="tools no-print">
          {r.can_export && <ExportButton name={`${r.type}-${r.from}-to-${r.to}`} rows={r.rows} columns={r.columns.map((c) => [c.label, (row) => plain(c, row)])} />}
          <button className="btn ghost small" onClick={() => window.print()}>Print / Save as PDF</button>
        </div>
      </div>

      <div className="kpis">
        <div className="kpi"><span>Records</span><b>{t.count}</b></div>
        {sums.map(([k, v]) => <div key={k} className="kpi"><span>{label(k)}</span><b>{typeof v === 'object' ? moneyList(v) : Number(v).toLocaleString()}</b></div>)}
        {Object.entries(t.groups || {}).map(([k, v]) => <div key={k} className="kpi"><span>{k}</span><b>{moneyList(v)}</b></div>)}
      </div>

      {(t.by_money && Object.keys(t.by_money).length > 0) || (t.by && Object.keys(t.by).length > 0) ? (
        <section className="card">
          <h3>{r.type === 'expenses' ? 'By category' : r.type === 'pm_production' ? 'By project manager' : r.type === 'vendor_production' ? 'Tasks by vendor' : r.type === 'activities' ? 'By type' : 'By category'}</h3>
          <Bars data={t.by_money || t.by} money={!!t.by_money} cur={r.currency} labeler={r.type === 'activities' ? actLabel : (x) => x || '—'} />
        </section>
      ) : null}

      <section className="card flush">
        {r.rows.length === 0 ? <p className="empty muted">Nothing in this period.</p> : (
          <div className="scroll">
            <table className="stack report-table">
              <thead><tr>{r.columns.map((c) => <th key={c.key} className={['money', 'num'].includes(c.kind) ? 'num' : ''}>{c.label}</th>)}</tr></thead>
              <tbody>{r.rows.map((row, i) => (
                <tr key={i}>{r.columns.map((c) => <td key={c.key} data-label={c.label} className={['money', 'num'].includes(c.kind) ? 'num' : ''}>{cell(c, row)}</td>)}</tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </section>
    </section>
  );
}

function Bars({ data, money: isMoney, cur, labeler }) {
  const items = Object.entries(data).sort((a, b) => b[1] - a[1]).slice(0, 12);
  const max = Math.max(...items.map(([, v]) => Number(v)), 1);
  return (
    <div className="bars">
      {items.map(([k, v]) => (
        <div key={k} className="bar-row">
          <span className="bar-label">{labeler(k)}</span>
          <span className="bar-track"><span className="bar-fill" style={{ width: `${(Number(v) / max) * 100}%`, background: "var(--acc)" }} /></span>
          <span className="bar-val">{isMoney ? money(v, true, cur) : v}</span>
        </div>
      ))}
    </div>
  );
}
