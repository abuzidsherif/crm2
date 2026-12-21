import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { money, date, today, mainCurrency, PAYMENT_METHODS } from '../format.js';
import { Confirm, Field, FormModal, Loading, Modal, useLoad, useToast } from '../ui.jsx';
import { useSession, can, allow } from '../session.js';
import { ExportButton } from '../csv.jsx';
import { Timeline } from './Activities.jsx';
import { EmailComposer } from './Files.jsx';
import { ShareButton } from './Share.jsx';

export const INVOICE_STATUSES = [
  { id: 'open', label: 'Open' }, { id: 'overdue', label: 'Overdue' }, { id: 'paid', label: 'Paid' }, { id: 'cancelled', label: 'Cancelled' },
];
const statusOf = (i) => (i.overdue ? 'overdue' : i.status);
const statusLabel = (i) => INVOICE_STATUSES.find((s) => s.id === statusOf(i))?.label ?? i.status;
export const InvoiceBadge = ({ inv }) => <span className={'badge inv-' + statusOf(inv)}>{statusLabel(inv)}</span>;

const num = (v) => Number(String(v ?? '').replace(/[,\s]/g, '')) || 0;
const trimNum = (v) => (v === null || v === undefined || v === '' ? '' : String(v).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, ''));
const addDays = (d, n) => { const x = new Date(d + 'T00:00:00'); x.setDate(x.getDate() + Number(n || 0)); return x.toISOString().slice(0, 10); };
const sumBy = (rows) => { const t = {}; rows.forEach((r) => { t[r.currency] = (t[r.currency] || 0) + Number(r.total); }); return Object.entries(t); };
const sumText = (list) => (list.length ? list.map(([c, a]) => money(a, false, c)).join(' + ') : money(0));

/* ---------- Invoices list (client invoices and vendor invoices) ---------- */
export default function Invoices() {
  const { user } = useSession();
  const isAdmin = can(user, 'vendor_invoices');
  const [kind, setKind] = useState('client');
  const { data, error, reload } = useLoad('invoices?kind=' + kind);
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [adding, setAdding] = useState(false);

  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    return (data || [])
      .filter((i) => !status || statusOf(i) === status || (status === 'open' && i.overdue))
      .filter((i) => !s || [i.invoice_no, i.client_name, i.vendor_name, i.vendor_ref].some((x) => x && x.toLowerCase().includes(s)));
  }, [data, status, search]);

  const open = (data || []).filter((i) => i.status === 'open');
  const overdue = open.filter((i) => i.overdue);
  const thisYear = String(new Date().getFullYear());
  const paidYear = (data || []).filter((i) => i.status === 'paid' && (i.paid_date || '').startsWith(thisYear));
  const who = kind === 'client' ? 'Client' : 'Vendor';

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Invoices</h1>
          <p className="muted">{kind === 'client' ? 'What clients owe you, made from their projects.' : 'What you owe vendors, made from their tasks.'}</p>
        </div>
        <div className="tools">
          <input type="search" placeholder={`Search number or ${who.toLowerCase()}`} aria-label="Search invoices" value={search} onChange={(e) => setSearch(e.target.value)} />
          <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>
            {INVOICE_STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
          <ExportButton mod={kind === 'client' ? 'invoices' : 'vendor_invoices'} name={kind === 'client' ? 'invoices' : 'vendor-invoices'} rows={rows} columns={[
            ['Invoice', (i) => i.invoice_no], ...(kind === 'vendor' ? [['Vendor ref', (i) => i.vendor_ref]] : []), [who, (i) => i.client_name || i.vendor_name],
            ['Status', (i) => (i.overdue ? 'Overdue' : i.status.charAt(0).toUpperCase() + i.status.slice(1))], ['Issued', (i) => i.issue_date], ['Due', (i) => i.due_date],
            ['Currency', (i) => i.currency], ['Total', (i) => i.total], ['Paid on', (i) => i.paid_date]]} />
          <button className="btn" onClick={() => setAdding(true)}>New {kind === 'client' ? 'invoice' : 'vendor invoice'}</button>
        </div>
      </header>

      {isAdmin && (
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={kind === 'client'} className={kind === 'client' ? 'on' : ''} onClick={() => { setKind('client'); setStatus(''); }}>Client invoices</button>
          <button role="tab" aria-selected={kind === 'vendor'} className={kind === 'vendor' ? 'on' : ''} onClick={() => { setKind('vendor'); setStatus(''); }}>Vendor invoices</button>
        </div>
      )}

      {!data ? <Loading error={error} onRetry={reload} /> : (<>
        <section className="kpis inv-kpis">
          <div className="kpi accent"><span>{kind === 'client' ? 'Outstanding' : 'To pay'}</span><b>{sumText(sumBy(open))}</b><small>{open.length} open invoice{open.length === 1 ? '' : 's'}</small></div>
          <button className={'kpi as-btn' + (overdue.length ? ' warn' : '')} onClick={() => setStatus(status === 'overdue' ? '' : 'overdue')} aria-pressed={status === 'overdue'}>
            <span>Overdue</span><b>{sumText(sumBy(overdue))}</b><small>{overdue.length} invoice{overdue.length === 1 ? '' : 's'} past the due date</small></button>
          <div className="kpi"><span>{kind === 'client' ? 'Received' : 'Paid'} in {thisYear}</span><b>{sumText(sumBy(paidYear))}</b><small>{paidYear.length} paid invoice{paidYear.length === 1 ? '' : 's'}</small></div>
        </section>

        {data.length === 0 ? (
          <div className="card empty">
            <h2>No {kind === 'client' ? 'invoices' : 'vendor invoices'} yet</h2>
            <p className="muted">{kind === 'client' ? 'Pick a client and tick the projects to bill. Their service lines become the invoice lines.' : "Pick a vendor and tick their tasks. The task's vendor lines become the invoice lines."}</p>
            <button className="btn" onClick={() => setAdding(true)}>Create one</button>
          </div>
        ) : (
          <section className="card flush">
            <InvoiceTable rows={rows} kind={kind} />
            {rows.length === 0 && <p className="empty muted">No invoices match these filters.</p>}
          </section>
        )}
      </>)}
      {adding && <InvoiceForm kind={kind} onClose={() => setAdding(false)} onSaved={(id) => { location.hash = '#/invoices/' + id; }} />}
    </>
  );
}

export function InvoiceTable({ rows, kind, hideParty }) {
  return (
    <div className="scroll">
      <table className="stack clickable">
        <thead><tr><th>Invoice</th>{!hideParty && <th>{kind === 'vendor' ? 'Vendor' : 'Client'}</th>}<th>Date</th><th>Due</th><th>Status</th><th className="num">Total</th></tr></thead>
        <tbody>
          {rows.map((i) => (
            <tr key={i.id} onClick={() => (location.hash = '#/invoices/' + i.id)}>
              <td data-l="Invoice"><a href={'#/invoices/' + i.id} onClick={(e) => e.stopPropagation()}><b>{i.invoice_no}</b></a>
                <small className="block muted">{[i.vendor_ref && 'Their ref ' + i.vendor_ref, i.items + ' ' + (kind === 'vendor' ? 'task' : 'project') + (Number(i.items) === 1 ? '' : 's')].filter(Boolean).join(' · ')}</small></td>
              {!hideParty && <td data-l={kind === 'vendor' ? 'Vendor' : 'Client'}>{i.client_name || i.vendor_name}</td>}
              <td data-l="Date">{date(i.issue_date)}</td>
              <td data-l="Due" className={i.overdue ? 'danger-text' : ''}>{i.due_date ? date(i.due_date) : <span className="muted">—</span>}</td>
              <td data-l="Status"><InvoiceBadge inv={i} />{i.paid_date && <small className="block muted">{date(i.paid_date)}</small>}</td>
              <td data-l="Total" className="num"><b>{money(i.total, false, i.currency)}</b></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** An Invoices card for a client or vendor page. */
export function InvoicesSection({ kind, partyId, canCreate }) {
  const { data, reload } = useLoad(`invoices?kind=${kind}&${kind}=${partyId}`);
  const [adding, setAdding] = useState(false);
  return (
    <section className="card">
      <div className="card-head">
        <h2>Invoices</h2>
        {canCreate && <button className="btn small" onClick={() => setAdding(true)}>New invoice</button>}
      </div>
      {!data ? <p className="muted">Loading…</p> : data.length === 0
        ? <p className="muted">No invoices yet.</p>
        : <InvoiceTable rows={data} kind={kind} hideParty />}
      {adding && <InvoiceForm kind={kind} partyId={partyId} onClose={() => setAdding(false)} onSaved={(id) => { reload(); location.hash = '#/invoices/' + id; }} />}
    </section>
  );
}

/* ---------- Create or edit an invoice ---------- */
export function InvoiceForm({ kind, partyId, invoice, onClose, onSaved }) {
  const editing = !!invoice;
  const [settings, setSettings] = useState(null);
  const [parties, setParties] = useState(null);
  useEffect(() => { api('settings').then(setSettings).catch(() => setSettings({})); }, []);
  useEffect(() => {
    if (editing || partyId) return;
    api(kind === 'vendor' ? 'vendors' : 'clients?kind=clients').then(setParties).catch(() => setParties([]));
  }, [kind, partyId, editing]);
  if (!settings) return <Modal title="Invoice" onClose={onClose}><p className="muted">Loading…</p></Modal>;

  const issue = invoice?.issue_date ?? today();
  const initial = editing ? {
    party: String(invoice.client_id ?? invoice.vendor_id), invoice_no: invoice.invoice_no, vendor_ref: invoice.vendor_ref ?? '',
    issue_date: invoice.issue_date, due_date: invoice.due_date ?? '', currency: invoice.currency, tax_rate: trimNum(invoice.tax_rate),
    notes: invoice.notes ?? '',
    lines: invoice.lines.map((l) => ({ description: l.description, quantity: trimNum(l.quantity), unit: l.unit ?? '', rate: trimNum(l.rate), project_id: l.project_id, task_id: l.task_id })),
  } : {
    party: partyId ? String(partyId) : '', invoice_no: '', vendor_ref: '', issue_date: issue,
    due_date: settings.invoice_terms_days !== '' ? addDays(issue, settings.invoice_terms_days || 30) : '',
    currency: '', tax_rate: kind === 'vendor' ? '0' : (settings.default_tax_rate || '0'), notes: '', lines: [],
  };

  return (
    <FormModal
      xwide
      title={editing ? 'Edit invoice ' + invoice.invoice_no : kind === 'vendor' ? 'New vendor invoice' : 'New invoice'}
      initial={initial}
      submitLabel={editing ? 'Save invoice' : 'Create invoice'}
      onClose={onClose}
      onSubmit={async (v) => {
        const body = {
          invoice_no: v.invoice_no, vendor_ref: v.vendor_ref, issue_date: v.issue_date, due_date: v.due_date, currency: v.currency,
          tax_rate: v.tax_rate, notes: v.notes, lines: v.lines,
        };
        if (editing) { await api('invoices/' + invoice.id, { method: 'PATCH', body }); onSaved?.(invoice.id); }
        else {
          if (!v.party) throw new Error(kind === 'vendor' ? 'Choose a vendor.' : 'Choose a client.');
          const r = await api('invoices', { method: 'POST', body: { ...body, kind, [kind === 'vendor' ? 'vendor_id' : 'client_id']: Number(v.party) } });
          onSaved?.(r.id);
        }
      }}
    >
      {(v, set, setV) => <InvoiceFields v={v} set={set} setV={setV} kind={kind} editing={editing} invoiceId={invoice?.id}
        parties={parties} fixedParty={!!partyId || editing} settings={settings} />}
    </FormModal>
  );
}

function InvoiceFields({ v, set, setV, kind, editing, invoiceId, parties, fixedParty, settings }) {
  const [items, setItems] = useState(null);
  useEffect(() => {
    if (!v.party) { setItems(null); return; }
    setItems(null);
    api(`invoiceable?${kind}=${v.party}`).then(setItems).catch(() => setItems([]));
  }, [v.party, kind]);

  const key = kind === 'vendor' ? 'task_id' : 'project_id';
  const main = settings.main_currency || mainCurrency();
  const linked = v.lines.some((l) => l[key]);
  const cur = v.currency || main;
  const ticked = (it) => v.lines.some((l) => l[key] === it.id);
  const toggle = (it) => setV((o) => {
    if (o.lines.some((l) => l[key] === it.id)) {
      const lines = o.lines.filter((l) => l[key] !== it.id);
      return { ...o, lines, currency: lines.some((l) => l[key]) ? o.currency : o.currency };
    }
    const ref = kind === 'vendor' ? `#${it.project_no} ${it.title || it.task_type}` : `#${it.project_no}${it.title ? ' ' + it.title : ''}`;
    const add = (it.lines.length ? it.lines : [{ service: kind === 'vendor' ? it.task_type : 'Project', quantity: 1, unit: '', rate: it.total }]).map((l) => ({
      description: [ref, l.source_lang && `${l.source_lang} → ${l.target_lang}`, l.service].filter(Boolean).join(' · '),
      quantity: trimNum(l.quantity), unit: l.unit ?? '', rate: trimNum(l.rate), [key]: it.id,
    }));
    return { ...o, currency: it.currency === main ? '' : it.currency, lines: [...o.lines, ...add] };
  });
  const setL = (i, k) => (e) => setV((o) => ({ ...o, lines: o.lines.map((l, j) => (j === i ? { ...l, [k]: e.target.value } : l)) }));
  const subtotal = v.lines.reduce((s, l) => s + Math.round(num(l.quantity || 1) * num(l.rate) * 100) / 100, 0);
  const tax = Math.round(subtotal * num(v.tax_rate)) / 100;
  const partyName = kind === 'vendor' ? 'Vendor' : 'Client';

  return (<>
    {!fixedParty && (
      <Field label={partyName}>
        <select value={v.party} onChange={(e) => setV((o) => ({ ...o, party: e.target.value, lines: o.lines.filter((l) => !l[key]), currency: '' }))} required>
          <option value="">Choose a {partyName.toLowerCase()}…</option>
          {(parties || []).filter((p) => kind !== 'vendor' || p.status !== 'inactive').map((p) => <option key={p.id} value={p.id}>{p.name}{p.company && p.company !== p.name ? ' · ' + p.company : ''}</option>)}
        </select>
      </Field>
    )}
    <Field label="Invoice number" hint={editing ? '' : '(empty = next number)'}><input value={v.invoice_no} onChange={set('invoice_no')} maxLength={40} placeholder={kind === 'vendor' ? 'BILL-…' : 'INV-…'} /></Field>
    {kind === 'vendor' && <Field label="Vendor's invoice number" hint="(optional)"><input value={v.vendor_ref} onChange={set('vendor_ref')} maxLength={60} /></Field>}
    <Field label="Invoice date"><input type="date" value={v.issue_date} onChange={(e) => {
      const d = e.target.value;
      setV((o) => ({ ...o, issue_date: d, due_date: !editing && d && settings.invoice_terms_days !== '' ? addDays(d, settings.invoice_terms_days || 30) : o.due_date }));
    }} required /></Field>
    <Field label="Due date"><input type="date" value={v.due_date} min={v.issue_date} onChange={set('due_date')} /></Field>
    <Field label="Currency" hint={linked ? '(from the items)' : ''}><input value={v.currency} onChange={set('currency')} placeholder={main} maxLength={3} disabled={linked} /></Field>
    <Field label="Tax rate %"><input inputMode="decimal" value={v.tax_rate} onChange={set('tax_rate')} /></Field>

    {v.party && (
      <div className="field full">
        <span>{kind === 'vendor' ? 'Tasks not invoiced yet' : 'Projects not invoiced yet'} <small>(tick to add their lines)</small></span>
        {!items ? <p className="muted">Loading…</p> : items.length === 0 ? (
          <p className="muted small">{kind === 'vendor' ? "This vendor has no tasks with vendor lines left to invoice." : 'All of this client\'s projects are already invoiced. You can still add lines by hand.'}</p>
        ) : (
          <div className="pick-list">
            {items.map((it) => {
              const other = (linked && it.currency !== cur) || (!linked && v.currency && it.currency !== cur);
              return (
                <label key={it.id} className={'pick' + (ticked(it) ? ' on' : '') + (other ? ' off' : '')} title={other ? `In ${it.currency}: an invoice has one currency` : undefined}>
                  <input type="checkbox" checked={ticked(it)} disabled={other && !ticked(it)} onChange={() => toggle(it)} />
                  <span className="pick-main">
                    <b>#{it.project_no}</b> {kind === 'vendor' ? <>{it.title || it.task_type} <small className="muted">{it.project_title}</small></> : it.title}
                    <small className="block muted">{[it.status && it.status.replace('_', ' '), it.purchase_order && 'PO ' + it.purchase_order, it.due_date && 'Due ' + date(it.due_date),
                      kind === 'vendor' && it.source_lang && `${it.source_lang} → ${it.target_lang}`].filter(Boolean).join(' · ')}</small>
                  </span>
                  <b className="pick-total">{money(it.total, false, it.currency)}</b>
                </label>
              );
            })}
          </div>
        )}
      </div>
    )}

    <div className="field full">
      <span>Lines <small>(amount = quantity × rate; use a negative rate for a discount)</small></span>
      {v.lines.length === 0 && <p className="muted small">No lines yet. Tick items above, or add a line by hand.</p>}
      {v.lines.map((l, i) => (
        <div className="line-row inv-line" key={i}>
          <input aria-label={'Description ' + (i + 1)} placeholder="Description" value={l.description} onChange={setL(i, 'description')} required />
          <input aria-label={'Quantity ' + (i + 1)} inputMode="decimal" placeholder="Qty" value={l.quantity} onChange={setL(i, 'quantity')} />
          <input aria-label={'Unit ' + (i + 1)} placeholder="Unit" value={l.unit} onChange={setL(i, 'unit')} />
          <input aria-label={'Rate ' + (i + 1)} inputMode="decimal" placeholder="Rate" value={l.rate} onChange={setL(i, 'rate')} required />
          <b className="line-total">{money(num(l.quantity || 1) * num(l.rate), false, cur)}</b>
          <button type="button" className="x" aria-label={'Remove line ' + (i + 1)} onClick={() => setV((o) => ({ ...o, lines: o.lines.filter((_, j) => j !== i) }))}>×</button>
        </div>
      ))}
      <div className="row-btns">
        <button type="button" className="btn ghost small" onClick={() => setV((o) => ({ ...o, lines: [...o.lines, { description: '', quantity: '1', unit: '', rate: '' }] }))}>Add a line</button>
      </div>
      <dl className="inv-sums">
        <dt>Subtotal</dt><dd>{money(subtotal, false, cur)}</dd>
        {num(v.tax_rate) > 0 && <><dt>Tax {trimNum(v.tax_rate)}%</dt><dd>{money(tax, false, cur)}</dd></>}
        <dt>Total</dt><dd><b>{money(subtotal + tax, false, cur)}</b></dd>
      </dl>
    </div>
    <Field label={kind === 'vendor' ? 'Notes' : 'Notes on the invoice'} full><textarea rows={2} value={v.notes} onChange={set('notes')} placeholder={kind === 'vendor' ? 'For your team' : 'Printed on the invoice, e.g. payment reference'} /></Field>
  </>);
}

/* ---------- Mark paid ---------- */
function PaidForm({ inv, onClose, onSaved }) {
  return (
    <FormModal title={'Mark ' + inv.invoice_no + ' paid'} initial={{ paid_date: today(), payment_method: inv.vendor_payment_method || 'Bank transfer', payment_note: '' }}
      submitLabel="Mark paid" onClose={onClose}
      onSubmit={async (v) => { await api('invoices/' + inv.id, { method: 'PATCH', body: { status: 'paid', ...v } }); onSaved(); }}>
      {(v, set) => (<>
        <Field label="Payment date"><input type="date" value={v.paid_date} onChange={set('paid_date')} required /></Field>
        <Field label="Method">
          <input list="pay-methods" value={v.payment_method} onChange={set('payment_method')} />
          <datalist id="pay-methods">{PAYMENT_METHODS.map((m) => <option key={m} value={m} />)}</datalist>
        </Field>
        <Field label="Note" hint="(optional, e.g. bank reference)" full><input value={v.payment_note} onChange={set('payment_note')} maxLength={255} /></Field>
      </>)}
    </FormModal>
  );
}

/* ---------- One invoice, laid out like the printed page ---------- */
export function InvoiceDetail({ id }) {
  const { data: inv, error, reload } = useLoad('invoices/' + id);
  const [modal, setModal] = useState(null);
  const toast = useToast();
  const { user } = useSession();
  const back = <a className="back" href="#/invoices">← All invoices</a>;
  if (!inv) return <>{back}<Loading error={error} onRetry={reload} /></>;

  const co = inv.company;
  const vendor = inv.kind === 'vendor';
  const setStatus = async (status, msg) => {
    try { await api('invoices/' + inv.id, { method: 'PATCH', body: { status } }); toast(msg); reload(); }
    catch (e) { toast(e.message, 'bad'); }
  };
  const partyLink = vendor ? '#/vendors/' + inv.vendor_id : '#/clients/' + inv.client_id;
  // On a vendor invoice the vendor bills us; on a client invoice we bill the client.
  const from = vendor
    ? { name: inv.vendor_company || inv.vendor_name, lines: [inv.vendor_company && inv.vendor_company !== inv.vendor_name && inv.vendor_name, inv.vendor_billing, inv.vendor_country, inv.vendor_email] }
    : { name: co.company_legal_name, lines: [co.company_address, co.company_tax_id && 'Tax ID ' + co.company_tax_id, co.company_email, co.company_phone, co.company_website] };
  const to = vendor
    ? { name: co.company_legal_name, lines: [co.company_address, co.company_tax_id && 'Tax ID ' + co.company_tax_id] }
    : { name: inv.client_company || inv.client_name, lines: [inv.client_company && inv.client_company !== inv.client_name && inv.client_name, inv.client_billing || inv.client_address, inv.client_country, inv.client_email] };

  return (
    <>
      <div className="no-print">{back}</div>
      <header className="page-head no-print">
        <div>
          <h1>{inv.invoice_no} <InvoiceBadge inv={inv} />{inv.is_sample ? <span className="badge off">Sample</span> : null}</h1>
          <p className="muted">{vendor ? 'Vendor invoice from ' : 'Invoice to '}<a href={partyLink}>{inv.client_name || inv.vendor_name}</a>
            {inv.created_by_name && ' · created by ' + inv.created_by_name}</p>
        </div>
        <div className="tools">
          <button className="btn ghost" onClick={() => window.print()}>Print / Save as PDF</button>
          {inv.can_edit && inv.kind === 'client' && inv.status !== 'cancelled' && <button className="btn ghost" onClick={() => setModal('email')}>Email invoice</button>}
          {inv.can_edit && inv.status === 'open' && <>
            <button className="btn ghost" onClick={() => setModal('edit')}>Edit</button>
            <button className="btn ghost danger-text" onClick={() => setModal('cancel')}>Cancel invoice</button>
            <button className="btn" onClick={() => setModal('paid')}>Mark paid</button>
          </>}
          {inv.can_edit && inv.status !== 'open' && <button className="btn ghost" onClick={() => setStatus('open', 'Invoice reopened.')}>Reopen</button>}
          {inv.can_share && inv.kind === 'client' && <ShareButton type="invoice" id={inv.id} />}
          {inv.can_delete && <button className="btn ghost danger-text" onClick={() => setModal('delete')}>Delete</button>}
        </div>
      </header>

      {inv.status === 'paid' && (
        <p className="card note-ok no-print">Paid on {date(inv.paid_date)}{inv.payment_method && ' by ' + inv.payment_method}{inv.payment_note && ' · ' + inv.payment_note}</p>
      )}
      {inv.status === 'cancelled' && <p className="card note-off no-print">Cancelled. Its {vendor ? 'tasks' : 'projects'} are free to go on another invoice.</p>}
      {!co.company_legal_name && can(user, 'settings') && (
        <p className="card note-warn no-print">Your company details aren't filled in, so the invoice has no sender. Add them under <a href="#/lists">Lists → Company details</a>.</p>
      )}

      <article className="paper">
        <div className="paper-head">
          <div>
            <h2 className="paper-from">{from.name || <span className="muted">Your company</span>}</h2>
            {from.lines.filter(Boolean).map((l, i) => <p key={i} className="pre">{l}</p>)}
          </div>
          <div className="paper-title">
            <h1>{vendor ? 'Vendor invoice' : 'Invoice'}</h1>
            <dl>
              <dt>Number</dt><dd>{inv.invoice_no}</dd>
              {inv.vendor_ref && <><dt>Their ref</dt><dd>{inv.vendor_ref}</dd></>}
              <dt>Date</dt><dd>{date(inv.issue_date)}</dd>
              {inv.due_date && <><dt>Due</dt><dd>{date(inv.due_date)}</dd></>}
              {inv.purchase_orders.length > 0 && <><dt>PO</dt><dd>{inv.purchase_orders.join(', ')}</dd></>}
            </dl>
          </div>
        </div>
        <div className="paper-to">
          <small className="muted">{vendor ? 'Billed to' : 'Bill to'}</small>
          <b>{to.name}</b>
          {to.lines.filter(Boolean).map((l, i) => <p key={i} className="pre">{l}</p>)}
        </div>
        <table className="paper-lines">
          <thead><tr><th>Description</th><th className="num">Qty</th><th>Unit</th><th className="num">Rate</th><th className="num">Amount</th></tr></thead>
          <tbody>
            {inv.lines.map((l) => (
              <tr key={l.id}>
                <td>{l.description}{l.project_id && <a className="no-print small" href={'#/projects/' + l.project_id}> open</a>}{l.task_id && <a className="no-print small" href={'#/tasks/' + l.task_id}> open</a>}</td>
                <td className="num">{Number(l.quantity).toLocaleString()}</td>
                <td>{l.unit}</td>
                <td className="num">{Number(l.rate).toLocaleString(undefined, { maximumFractionDigits: 4 })}</td>
                <td className="num">{money(l.amount, false, inv.currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <dl className="inv-sums paper-sums">
          <dt>Subtotal</dt><dd>{money(inv.subtotal, false, inv.currency)}</dd>
          {Number(inv.tax_rate) > 0 && <><dt>Tax {trimNum(inv.tax_rate)}%</dt><dd>{money(inv.tax_amount, false, inv.currency)}</dd></>}
          <dt>Total</dt><dd><b>{money(inv.total, false, inv.currency)}</b></dd>
        </dl>
        {inv.notes && !vendor && <p className="pre paper-notes">{inv.notes}</p>}
        {!vendor && co.bank_details && <div className="paper-bank"><small className="muted">Payment details</small><p className="pre">{co.bank_details}</p></div>}
        {!vendor && co.invoice_footer && <p className="pre paper-foot">{co.invoice_footer}</p>}
      </article>
      {inv.notes && vendor && <section className="card no-print"><h2>Notes</h2><p className="pre">{inv.notes}</p></section>}

      <div className="no-print"><Timeline type="invoice" id={inv.id} canAdd={!!inv.can_edit} title="History and notes" /></div>

      {modal === 'email' && <EmailComposer kind="invoice" id={inv.id} onClose={() => setModal(null)} />}
      {modal === 'edit' && <InvoiceForm kind={inv.kind} invoice={inv} onClose={() => setModal(null)} onSaved={reload} />}
      {modal === 'paid' && <PaidForm inv={inv} onClose={() => setModal(null)} onSaved={() => { toast('Marked paid.'); reload(); }} />}
      {modal === 'cancel' && <Confirm title={`Cancel ${inv.invoice_no}?`} action="Cancel invoice"
        text={`The invoice stays on record as cancelled, and its ${vendor ? 'tasks' : 'projects'} can go on a new invoice. You can reopen it later.`}
        onClose={() => setModal(null)} onConfirm={async () => { await api('invoices/' + inv.id, { method: 'PATCH', body: { status: 'cancelled' } }); reload(); }} />}
      {modal === 'delete' && <Confirm title={`Delete ${inv.invoice_no}?`}
        text={`The invoice is deleted for good and its ${vendor ? 'tasks' : 'projects'} become uninvoiced. To keep a record, cancel it instead.`}
        onClose={() => setModal(null)} onConfirm={async () => { await api('invoices/' + inv.id, { method: 'DELETE' }); location.hash = '#/invoices'; }} />}
    </>
  );
}

/* ---------- Company details (admin, in Lists) ---------- */
export function CompanySettings() {
  const { data, error, reload } = useLoad('settings');
  const [editing, setEditing] = useState(false);
  const toast = useToast();
  if (!data) return <Loading error={error} onRetry={reload} />;
  const rows = [['Legal name', data.company_legal_name], ['Address', data.company_address], ['Tax / VAT ID', data.company_tax_id], ['Email', data.company_email],
    ['Phone', data.company_phone], ['Website', data.company_website], ['Payment terms', data.invoice_terms_days !== '' ? data.invoice_terms_days + ' days' : ''],
    ['Default tax', data.default_tax_rate ? data.default_tax_rate + '%' : ''], ['Payment details', data.bank_details], ['Footer', data.invoice_footer],
    ['Quotes valid for', data.quote_valid_days !== '' ? data.quote_valid_days + ' days' : ''], ['Quote terms', data.quote_terms]];
  return (
    <section className="card">
      <div className="card-head">
        <div><h2>Company details</h2><p className="muted small">Printed on your quotes and invoices.</p></div>
        <button className="btn small" onClick={() => setEditing(true)}>Edit</button>
      </div>
      <dl className="details">
        {rows.map(([l, v]) => <React.Fragment key={l}><dt>{l}</dt><dd className="pre">{v || <span className="muted">—</span>}</dd></React.Fragment>)}
      </dl>
      {editing && (
        <FormModal wide title="Company details" initial={data} onClose={() => setEditing(false)}
          onSubmit={async (v) => { await api('settings', { method: 'PATCH', body: v }); toast('Company details saved.'); reload(); }}>
          {(v, set) => (<>
            <Field label="Legal name" full><input value={v.company_legal_name} onChange={set('company_legal_name')} maxLength={190} required /></Field>
            <Field label="Address" full><textarea rows={3} value={v.company_address} onChange={set('company_address')} maxLength={500} /></Field>
            <Field label="Tax / VAT ID"><input value={v.company_tax_id} onChange={set('company_tax_id')} maxLength={190} /></Field>
            <Field label="Email"><input type="email" value={v.company_email} onChange={set('company_email')} maxLength={190} /></Field>
            <Field label="Phone"><input value={v.company_phone} onChange={set('company_phone')} maxLength={190} /></Field>
            <Field label="Website"><input value={v.company_website} onChange={set('company_website')} maxLength={190} /></Field>
            <Field label="Payment terms" hint="(days until due)"><input inputMode="numeric" value={v.invoice_terms_days} onChange={set('invoice_terms_days')} /></Field>
            <Field label="Default tax rate %"><input inputMode="decimal" value={v.default_tax_rate} onChange={set('default_tax_rate')} /></Field>
            <Field label="Payment details" hint="(bank, IBAN, SWIFT, PayPal…)" full><textarea rows={4} value={v.bank_details} onChange={set('bank_details')} maxLength={2000} /></Field>
            <Field label="Footer" hint="(optional, on quotes and invoices)" full><textarea rows={2} value={v.invoice_footer} onChange={set('invoice_footer')} maxLength={1000} /></Field>
            <Field label="Quotes valid for" hint="(days)"><input inputMode="numeric" value={v.quote_valid_days} onChange={set('quote_valid_days')} /></Field>
            <Field label="Standard quote terms" hint="(new quotes start with these)" full><textarea rows={3} value={v.quote_terms} onChange={set('quote_terms')} maxLength={5000} /></Field>
          </>)}
        </FormModal>
      )}
    </section>
  );
}
