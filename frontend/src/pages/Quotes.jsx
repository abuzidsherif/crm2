import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { QUOTE_STATUSES, OPEN_QUOTE_STATUSES, quoteStatusLabel, money, date, today, daysFromToday, mainCurrency, LANGUAGES, SERVICES, PRICE_UNITS } from '../format.js';
import { Confirm, Field, FormModal, Loading, Modal, useLoad, useToast } from '../ui.jsx';
import { useSession, can, allow } from '../session.js';
import { ExportButton } from '../csv.jsx';
import { LostReasonForm, Timeline } from './Activities.jsx';
import { EmailComposer } from './Files.jsx';
import { ShareButton } from './Share.jsx';

const num = (v) => Number(String(v ?? '').replace(/[,\s]/g, '')) || 0;
const trimNum = (v) => (v === null || v === undefined || v === '' ? '' : String(v).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, ''));
const addDays = (d, n) => { const x = new Date(d + 'T00:00:00'); x.setDate(x.getDate() + Number(n || 0)); return x.toISOString().slice(0, 10); };

export function QuoteBadge({ q }) {
  if (q.expired) return <span className="badge st-expired">Expired</span>;
  return <span className={'badge st-' + q.status}>{quoteStatusLabel(q.status)}</span>;
}

/* ---------- Quotes page: a board by status, or a list of every quote ---------- */
export default function Quotes() {
  const { user, salesSeeAll } = useSession();
  const isAdmin = user.role === 'admin';
  const [view, setView] = useState(() => localStorage.getItem('quotes-view') || 'board');
  const [owner, setOwner] = useState('');
  const [status, setStatus] = useState('');
  const query = [view === 'list' && 'all=1', owner && 'owner=' + owner].filter(Boolean).join('&');
  const { data, error, reload } = useLoad('quotes' + (query ? '?' + query : ''));
  const { data: users } = useLoad(isAdmin || salesSeeAll ? 'users' : 'me');
  const [local, setLocal] = useState(null);
  const [search, setSearch] = useState('');
  const [adding, setAdding] = useState(false);
  const [dragId, setDragId] = useState(null);
  const [over, setOver] = useState(null);
  const [rejecting, setRejecting] = useState(null);
  const toast = useToast();

  const list = local && data && local.src === data ? local.rows : data;
  const shown = useMemo(() => {
    const s = search.trim().toLowerCase();
    return (list || [])
      .filter((q) => !status || (status === 'expired' ? q.expired : q.status === status))
      .filter((q) => !s || [q.quote_no, q.title, q.client_name, q.client_company, q.owner_name, q.contact_name].some((x) => x && x.toLowerCase().includes(s)));
  }, [list, search, status]);

  const switchView = (v) => { setView(v); localStorage.setItem('quotes-view', v); };

  async function move(q, to) {
    if (q.status === to || !q.can_edit) return;
    if (to === 'rejected') { setRejecting(q); return; }   // ask why first
    const before = list;
    setLocal({ src: data, rows: list.map((x) => (x.id === q.id ? { ...x, status: to, expired: false } : x)) });
    try {
      const r = await api('quotes/' + q.id, { method: 'PATCH', body: { status: to } });
      if (r.created_project) toast(`Accepted. Project created for ${q.client_name}.`);
      reload();
    } catch (e) { setLocal({ src: data, rows: before }); toast(e.message, 'bad'); }
  }

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Quotes</h1>
          <p className="muted">{view === 'board'
            ? 'Drag a quote to another column, or use its status menu. Accepted and rejected show the last 90 days.'
            : 'Every quote. Accepting one creates the project with the same lines.'}</p>
        </div>
        <div className="tools">
          <div className="seg" role="group" aria-label="View">
            <button className={view === 'board' ? 'on' : ''} aria-pressed={view === 'board'} onClick={() => switchView('board')}>Board</button>
            <button className={view === 'list' ? 'on' : ''} aria-pressed={view === 'list'} onClick={() => switchView('list')}>List</button>
          </div>
          <input type="search" placeholder="Search number, title, client" aria-label="Search quotes" value={search} onChange={(e) => setSearch(e.target.value)} />
          {view === 'list' && (
            <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All statuses</option>
              {QUOTE_STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              <option value="expired">Expired</option>
            </select>
          )}
          {(isAdmin || salesSeeAll) && Array.isArray(users) && (
            <select aria-label="Salesperson" value={owner} onChange={(e) => setOwner(e.target.value)}>
              <option value="">Everyone</option>
              {users.filter((u) => u.active === undefined || +u.active).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          )}
          <ExportButton mod="quotes" name="quotes" rows={shown} columns={[
            ['Quote', (q) => q.quote_no], ['Title', (q) => q.title], ['Client', (q) => q.client_name], ['Lead', (q) => (q.lead_status !== 'converted' ? 'Yes' : '')],
            ['Contact', (q) => q.contact_name], ['Salesperson', (q) => q.owner_name], ['Status', (q) => (q.expired ? 'Expired' : quoteStatusLabel(q.status))],
            ['Date', (q) => q.issue_date], ['Valid until', (q) => q.valid_until], ['Currency', (q) => q.currency], ['Subtotal', (q) => q.subtotal],
            ['Tax', (q) => q.tax_amount], ['Total', (q) => q.total], ['Value in main currency', (q) => q.value_base],
            ['Rejection reason', (q) => q.lost_reason], ['Rejection note', (q) => q.lost_note], ['Project', (q) => q.project_no]]} />
          {allow(user, 'quotes', 'create') && <button className="btn" onClick={() => setAdding(true)}>New quote</button>}
        </div>
      </header>

      {!data ? <Loading error={error} onRetry={reload} /> : view === 'list' ? (
        <section className="card flush">
          <QuoteTable rows={shown} showClient showOwner={isAdmin || salesSeeAll} />
          {shown.length === 0 && <p className="empty muted">{data.length ? 'No quotes match these filters.' : 'No quotes yet.'}</p>}
        </section>
      ) : (
        <div className="board">
          {QUOTE_STATUSES.map((s) => {
            const col = shown.filter((q) => q.status === s.id);
            const total = col.reduce((a, q) => a + Number(q.value_base), 0);
            return (
              <section key={s.id} className={'column st-' + s.id + (over === s.id ? ' over' : '')}
                onDragOver={(e) => { if (dragId) { e.preventDefault(); setOver(s.id); } }}
                onDragLeave={() => setOver((o) => (o === s.id ? null : o))}
                onDrop={(e) => { e.preventDefault(); setOver(null); const q = list.find((x) => x.id === dragId); setDragId(null); if (q) move(q, s.id); }}>
                <header>
                  <h2>{s.label}<span className="count">{col.length}</span></h2>
                  <b>{money(total, true)}</b>
                </header>
                <div className="cards">
                  {col.length === 0 && <p className="drop-hint">No quotes</p>}
                  {col.map((q) => {
                    const days = q.valid_until ? daysFromToday(q.valid_until) : null;
                    return (
                      <article key={q.id} className={'deal' + (dragId === q.id ? ' dragging' : '')} draggable={q.can_edit}
                        onDragStart={(e) => { setDragId(q.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(q.id)); }}
                        onDragEnd={() => { setDragId(null); setOver(null); }}>
                        <a className="deal-open" href={'#/quotes/' + q.id}><small className="muted">{q.quote_no}</small><b className="block">{q.title}</b></a>
                        <a className="deal-client" href={'#/clients/' + q.client_id}>{q.client_name}{q.lead_status !== 'converted' ? ' · lead' : ''}</a>
                        <div className="deal-meta">
                          <b>{money(q.subtotal, false, q.currency)}</b>
                          {q.valid_until && OPEN_QUOTE_STATUSES.some((x) => x.id === q.status) && (
                            <small className={q.expired ? 'late' : ''}>{q.expired ? 'Expired · ' : days !== null && days <= 7 && q.status !== 'draft' ? 'Expires · ' : 'Valid to '}{date(q.valid_until)}</small>
                          )}
                          {q.project_id && <a className="small" href={'#/projects/' + q.project_id}>Project #{q.project_no}</a>}
                        </div>
                        <div className="deal-foot">
                          {(isAdmin || salesSeeAll) && <small className="muted owner">{q.owner_name || 'Unassigned'}</small>}
                          {q.can_edit && (
                            <select aria-label={'Status of ' + q.title} value={q.status} onChange={(e) => move(q, e.target.value)}>
                              {QUOTE_STATUSES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
                            </select>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
      {adding && <QuoteForm onClose={() => setAdding(false)} onSaved={(id) => { location.hash = '#/quotes/' + id; }} />}
      {rejecting && <LostReasonForm quote={rejecting} onClose={() => setRejecting(null)} onSaved={() => { toast(rejecting.quote_no + ' marked rejected.'); reload(); }} />}
    </>
  );
}

export function QuoteTable({ rows, showClient, showOwner }) {
  return (
    <div className="scroll">
      <table className="stack clickable">
        <thead><tr><th>Quote</th>{showClient && <th>Client</th>}<th>Date</th><th>Valid until</th><th>Status</th><th className="num">Value</th></tr></thead>
        <tbody>
          {rows.map((q) => (
            <tr key={q.id} onClick={() => (location.hash = '#/quotes/' + q.id)}>
              <td data-l="Quote"><a href={'#/quotes/' + q.id} onClick={(e) => e.stopPropagation()}><b>{q.quote_no}</b></a> {q.title}
                {q.project_id && <small className="block muted">Project #{q.project_no}</small>}</td>
              {showClient && <td data-l="Client">{q.client_name}{q.lead_status !== 'converted' && <small className="muted"> lead</small>}
                {showOwner && <small className="block muted">{q.owner_name || 'Unassigned'}</small>}</td>}
              <td data-l="Date">{date(q.issue_date)}</td>
              <td data-l="Valid until" className={q.expired ? 'danger-text' : ''}>{q.valid_until ? date(q.valid_until) : <span className="muted">—</span>}</td>
              <td data-l="Status"><QuoteBadge q={q} />{q.status === 'rejected' && q.lost_reason && <small className="block muted">{q.lost_reason}</small>}</td>
              <td data-l="Value" className="num"><b>{money(q.subtotal, false, q.currency)}</b>{Number(q.tax_amount) > 0 && <small className="block muted">+ tax</small>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ---------- Create or edit a quote ---------- */
export function QuoteForm({ quote, clientId, onClose, onSaved }) {
  const { user } = useSession();
  const editing = !!quote;
  const [settings, setSettings] = useState(null);
  const [clients, setClients] = useState(null);
  useEffect(() => { api('settings').then(setSettings).catch(() => setSettings({})); }, []);
  useEffect(() => {
    if (editing || clientId) return;
    api('clients').then((cs) => setClients(can(user, 'clients.edit_all') ? cs : cs.filter((c) => c.owner_id === user.id))).catch(() => setClients([]));
  }, [editing, clientId, user]);
  if (!settings) return <Modal title="Quote" onClose={onClose}><p className="muted">Loading…</p></Modal>;

  const days = settings.quote_valid_days === '' ? 30 : settings.quote_valid_days;
  const initial = editing ? {
    client_id: String(quote.client_id), quote_no: quote.quote_no, title: quote.title, contact_id: quote.contact_id ? String(quote.contact_id) : '',
    issue_date: quote.issue_date ?? today(), valid_until: quote.valid_until ?? '', currency: quote.currency === mainCurrency() ? '' : quote.currency,
    exchange_rate: trimNum(quote.exchange_rate), tax_rate: trimNum(quote.tax_rate), notes: quote.notes ?? '', terms: quote.terms ?? '',
    lines: quote.lines.map((l) => ({ source_lang: l.source_lang ?? '', target_lang: l.target_lang ?? '', service: l.service, price_unit: l.unit, rate: trimNum(l.rate), volume: trimNum(l.volume) })),
  } : {
    client_id: clientId ? String(clientId) : '', quote_no: '', title: '', contact_id: '', issue_date: today(), valid_until: addDays(today(), days),
    currency: '', exchange_rate: '1', tax_rate: settings.default_tax_rate || '0', notes: '', terms: settings.quote_terms || '',
    lines: [{ source_lang: '', target_lang: '', service: 'Translation', price_unit: 'Word', rate: '', volume: '' }],
  };

  return (
    <FormModal xwide title={editing ? 'Edit quote ' + quote.quote_no : 'New quote'} initial={initial}
      submitLabel={editing ? 'Save quote' : 'Create quote'} onClose={onClose}
      onSubmit={async (v) => {
        const body = { quote_no: v.quote_no, title: v.title, contact_id: v.contact_id, issue_date: v.issue_date, valid_until: v.valid_until,
          currency: v.currency, exchange_rate: v.exchange_rate, tax_rate: v.tax_rate, notes: v.notes, terms: v.terms, lines: v.lines };
        if (editing) { await api('quotes/' + quote.id, { method: 'PATCH', body }); onSaved?.(quote.id); }
        else {
          if (!v.client_id) throw new Error('Choose a client or lead.');
          const r = await api('quotes', { method: 'POST', body: { ...body, client_id: Number(v.client_id) } });
          onSaved?.(r.id);
        }
      }}>
      {(v, set, setV) => <QuoteFields v={v} set={set} setV={setV} clients={clients} fixedClient={editing || !!clientId} editing={editing} days={days} />}
    </FormModal>
  );
}

function QuoteFields({ v, set, setV, clients, fixedClient, editing, days }) {
  const [client, setClient] = useState(null);
  useEffect(() => {
    if (!v.client_id) { setClient(null); return; }
    api('clients/' + v.client_id).then(setClient).catch(() => setClient(null));
  }, [v.client_id]);
  const main = mainCurrency();
  const cur = (v.currency || main).toUpperCase();
  const setL = (i, k) => (e) => setV((o) => ({ ...o, lines: o.lines.map((l, j) => (j === i ? { ...l, [k]: e.target.value } : l)) }));
  const addLine = (l) => setV((o) => {
    // Replace the empty starting line rather than adding below it.
    const keep = o.lines.filter((x) => x.rate !== '' || x.volume !== '' || x.source_lang || x.target_lang);
    return { ...o, lines: [...keep, l] };
  });
  const subtotal = v.lines.reduce((s, l) => s + Math.round(num(l.rate) * num(l.volume) * 100) / 100, 0);
  const tax = Math.round(subtotal * num(v.tax_rate)) / 100;
  const rates = (client?.language_pairs || []).filter((p) => p.service || p.rate != null);

  return (<>
    {!fixedClient && (
      <Field label="Client or lead">
        <select value={v.client_id} onChange={(e) => setV((o) => ({ ...o, client_id: e.target.value, contact_id: '' }))} required>
          <option value="">{clients ? (clients.length ? 'Choose…' : 'Add a client or lead first') : 'Loading…'}</option>
          {(clients || []).map((c) => <option key={c.id} value={c.id}>{c.name}{c.lead_status !== 'converted' ? ' (lead)' : ''}{c.company && c.company !== c.name ? ' · ' + c.company : ''}</option>)}
        </select>
      </Field>
    )}
    <Field label="Contact" hint="(printed as “Attention”)">
      <select value={v.contact_id} onChange={set('contact_id')} disabled={!client}>
        <option value="">{client ? (client.contacts?.length ? 'No contact' : 'No contacts recorded') : '—'}</option>
        {(client?.contacts || []).map((ct) => <option key={ct.id} value={ct.id}>{ct.name}{ct.job_title ? ' · ' + ct.job_title : ''}</option>)}
      </select>
    </Field>
    <Field label="Title" full><input value={v.title} onChange={set('title')} required maxLength={200} placeholder="e.g. Clinical trial consent forms, 6 languages" /></Field>
    <Field label="Quote number" hint={editing ? '' : '(empty = next number)'}><input value={v.quote_no} onChange={set('quote_no')} maxLength={40} placeholder="Q-…" /></Field>
    <Field label="Quote date"><input type="date" value={v.issue_date} required onChange={(e) => {
      const d = e.target.value;
      setV((o) => ({ ...o, issue_date: d, valid_until: !editing && d ? addDays(d, days) : o.valid_until }));
    }} /></Field>
    <Field label="Valid until"><input type="date" value={v.valid_until} min={v.issue_date} onChange={set('valid_until')} /></Field>
    <Field label="Currency"><input value={v.currency} onChange={set('currency')} placeholder={main} maxLength={3} /></Field>
    {cur !== main && <Field label="Exchange rate" hint={`(1 ${cur} in ${main})`}><input inputMode="decimal" value={v.exchange_rate} onChange={set('exchange_rate')} /></Field>}
    <Field label="Tax rate %"><input inputMode="decimal" value={v.tax_rate} onChange={set('tax_rate')} /></Field>

    <div className="field full">
      <span>Lines <small>(amount = volume × rate)</small></span>
      {rates.length > 0 && (
        <div className="rate-chips">
          <small className="muted">Agreed rates:</small>
          {rates.map((p, i) => (
            <button type="button" key={i} className="chip-btn" onClick={() => addLine({ source_lang: p.source, target_lang: p.target, service: p.service || 'Translation',
              price_unit: p.unit || 'Word', rate: p.rate != null ? trimNum(p.rate) : '', volume: '' })}>
              + {p.source} → {p.target}{p.service ? ' · ' + p.service : ''}{p.rate != null ? ` · ${Number(p.rate)}${p.unit ? '/' + p.unit : ''}` : ''}
            </button>
          ))}
        </div>
      )}
      <datalist id="ql-lang">{LANGUAGES.map((x) => <option key={x} value={x} />)}</datalist>
      <datalist id="ql-service">{[...SERVICES, 'Project management'].map((x) => <option key={x} value={x} />)}</datalist>
      <datalist id="ql-unit">{PRICE_UNITS.map((x) => <option key={x} value={x} />)}</datalist>
      {v.lines.map((l, i) => (
        <div className="line-row quote-line" key={i}>
          <input aria-label={'Source language ' + (i + 1)} list="ql-lang" placeholder="From" value={l.source_lang} onChange={setL(i, 'source_lang')} />
          <input aria-label={'Target language ' + (i + 1)} list="ql-lang" placeholder="To" value={l.target_lang} onChange={setL(i, 'target_lang')} />
          <input aria-label={'Service ' + (i + 1)} list="ql-service" placeholder="Service" value={l.service} onChange={setL(i, 'service')} required />
          <input aria-label={'Unit ' + (i + 1)} list="ql-unit" placeholder="Unit" value={l.price_unit} onChange={setL(i, 'price_unit')} required />
          <input aria-label={'Volume ' + (i + 1)} inputMode="decimal" placeholder="Volume" value={l.volume} onChange={setL(i, 'volume')} />
          <input aria-label={'Rate ' + (i + 1)} inputMode="decimal" placeholder="Rate" value={l.rate} onChange={setL(i, 'rate')} />
          <b className="line-total">{money(num(l.rate) * num(l.volume), false, cur)}</b>
          <button type="button" className="x" aria-label={'Remove line ' + (i + 1)} onClick={() => setV((o) => ({ ...o, lines: o.lines.filter((_, j) => j !== i) }))}>×</button>
        </div>
      ))}
      <div className="row-btns">
        <button type="button" className="btn ghost small" onClick={() => setV((o) => ({ ...o, lines: [...o.lines, { source_lang: o.lines.at(-1)?.source_lang ?? '', target_lang: '', service: o.lines.at(-1)?.service || 'Translation', price_unit: o.lines.at(-1)?.price_unit || 'Word', rate: '', volume: '' }] }))}>Add a line</button>
        <button type="button" className="btn ghost small" onClick={() => setV((o) => ({ ...o, lines: [...o.lines, { source_lang: '', target_lang: '', service: 'Project management', price_unit: 'Project', rate: '', volume: '1' }] }))}>Add project management</button>
      </div>
      <dl className="inv-sums">
        <dt>Subtotal</dt><dd>{money(subtotal, false, cur)}</dd>
        {num(v.tax_rate) > 0 && <><dt>Tax {trimNum(v.tax_rate)}%</dt><dd>{money(tax, false, cur)}</dd></>}
        <dt>Total</dt><dd><b>{money(subtotal + tax, false, cur)}</b></dd>
      </dl>
    </div>
    <Field label="Terms" hint="(printed on the quote)" full><textarea rows={3} value={v.terms} onChange={set('terms')} maxLength={5000} /></Field>
    <Field label="Internal notes" hint="(not printed)" full><textarea rows={2} value={v.notes} onChange={set('notes')} maxLength={5000} /></Field>
  </>);
}

/* ---------- One quote, laid out like the printed page ---------- */
export function QuoteDetail({ id }) {
  const { user } = useSession();
  const { data: q, error, reload } = useLoad('quotes/' + id);
  const [modal, setModal] = useState(null);
  const toast = useToast();
  const back = <a className="back" href="#/quotes">← All quotes</a>;
  if (!q) return <>{back}<Loading error={error} onRetry={reload} /></>;

  const co = q.company;
  const closed = q.status === 'accepted' || q.status === 'rejected';
  const setStatus = async (status) => {
    if (status === 'rejected') { setModal('reject'); return; }
    try {
      const r = await api('quotes/' + q.id, { method: 'PATCH', body: { status } });
      toast(r.created_project ? 'Accepted. The project was created.' : 'Status changed to ' + quoteStatusLabel(status) + '.');
      reload();
    } catch (e) { toast(e.message, 'bad'); }
  };
  const copy = async () => {
    try { const r = await api('quotes/' + q.id + '/copy', { method: 'POST' }); toast('Copied as ' + r.quote_no + '.'); location.hash = '#/quotes/' + r.id; }
    catch (e) { toast(e.message, 'bad'); }
  };

  return (
    <>
      <div className="no-print">{back}</div>
      <header className="page-head no-print">
        <div>
          <h1>{q.quote_no} <QuoteBadge q={q} /></h1>
          <p className="muted">{q.title} · for <a href={'#/clients/' + q.client_id}>{q.client_name}</a>{q.lead_status !== 'converted' && ' (lead)'}
            {q.created_by_name && ' · by ' + q.created_by_name}</p>
        </div>
        <div className="tools">
          <button className="btn ghost" onClick={() => window.print()}>Print / Save as PDF</button>
          {q.can_edit && <button className="btn ghost" onClick={() => setModal('email')}>Email quote</button>}
          {q.can_edit && <>
            {!closed && <button className="btn ghost" onClick={() => setModal('edit')}>Edit</button>}
            {allow(user, 'quotes', 'create') && <button className="btn ghost" onClick={copy}>Copy</button>}
            {q.status === 'draft' && <button className="btn ghost" onClick={() => setStatus('sent')}>Mark sent</button>}
            {(q.status === 'sent' || q.status === 'negotiation') && <>
              {q.status === 'sent' && <button className="btn ghost" onClick={() => setStatus('negotiation')}>Negotiating</button>}
              <button className="btn ghost danger-text" onClick={() => setStatus('rejected')}>Rejected</button>
            </>}
            {!closed && <button className="btn" onClick={() => setModal('accept')}>Accept</button>}
            {closed && <button className="btn ghost" onClick={() => setStatus('sent')}>Reopen</button>}
            <ShareButton type="quote" id={q.id} />
            {q.can_delete && <button className="btn ghost danger-text" onClick={() => setModal('delete')}>Delete</button>}
          </>}
        </div>
      </header>

      {q.project_id && <p className="card note-ok no-print">Accepted{q.closed_at ? ' on ' + date(q.closed_at) : ''}. Project <a href={'#/projects/' + q.project_id}>#{q.project_no}</a> was created from this quote.</p>}
      {q.status === 'rejected' && (
        <p className="card note-off no-print">Rejected{q.closed_at ? ' on ' + date(q.closed_at) : ''}{q.lost_reason ? ': ' + q.lost_reason : '.'}
          {q.lost_note && <span className="block muted">{q.lost_note}</span>}
          {q.can_edit && <button className="link" onClick={() => setModal('reject')}>{q.lost_reason ? 'Change reason' : 'Add a reason'}</button>}</p>
      )}
      {q.expired && <p className="card note-warn no-print">This quote passed its valid-until date. Extend the date (Edit), or make a copy with today's date.</p>}
      {q.notes && <section className="card no-print"><h2>Internal notes</h2><p className="pre">{q.notes}</p></section>}

      <article className="paper">
        <div className="paper-head">
          <div>
            <h2 className="paper-from">{co.company_legal_name || <span className="muted">Your company</span>}</h2>
            {[co.company_address, co.company_tax_id && 'Tax ID ' + co.company_tax_id, co.company_email, co.company_phone, co.company_website]
              .filter(Boolean).map((l, i) => <p key={i} className="pre">{l}</p>)}
          </div>
          <div className="paper-title">
            <h1>Quote</h1>
            <dl>
              <dt>Number</dt><dd>{q.quote_no}</dd>
              <dt>Date</dt><dd>{date(q.issue_date)}</dd>
              {q.valid_until && <><dt>Valid until</dt><dd>{date(q.valid_until)}</dd></>}
            </dl>
          </div>
        </div>
        <div className="paper-to">
          <small className="muted">Prepared for</small>
          <b>{q.client_company || q.client_name}</b>
          {q.contact_name && <p>Attention: {q.contact_name}{q.contact_job ? ', ' + q.contact_job : ''}</p>}
          {[q.client_company && q.client_company !== q.client_name && q.client_name, q.client_address, q.client_country, q.contact_email || q.client_email]
            .filter(Boolean).map((l, i) => <p key={i} className="pre">{l}</p>)}
        </div>
        <h3 className="paper-subject">{q.title}</h3>
        <table className="paper-lines">
          <thead><tr><th>Service</th><th>Languages</th><th className="num">Volume</th><th className="num">Rate</th><th className="num">Amount</th></tr></thead>
          <tbody>
            {q.lines.map((l) => (
              <tr key={l.id}>
                <td>{l.service}</td>
                <td>{l.source_lang ? `${l.source_lang} → ${l.target_lang}` : ''}</td>
                <td className="num">{Number(l.volume).toLocaleString()} <small className="muted">{l.unit}</small></td>
                <td className="num">{Number(l.rate).toLocaleString(undefined, { maximumFractionDigits: 4 })}</td>
                <td className="num">{money(l.amount, false, q.currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <dl className="inv-sums paper-sums">
          <dt>Subtotal</dt><dd>{money(q.subtotal, false, q.currency)}</dd>
          {Number(q.tax_rate) > 0 && <><dt>Tax {trimNum(q.tax_rate)}%</dt><dd>{money(q.tax_amount, false, q.currency)}</dd></>}
          <dt>Total</dt><dd><b>{money(q.total, false, q.currency)}</b></dd>
        </dl>
        {q.terms && <div className="paper-bank"><small className="muted">Terms</small><p className="pre">{q.terms}</p></div>}
        {co.invoice_footer && <p className="pre paper-foot">{co.invoice_footer}</p>}
      </article>

      <div className="no-print"><Timeline type="quote" id={q.id} canAdd={q.can_edit} /></div>

      {modal === 'edit' && <QuoteForm quote={q} onClose={() => setModal(null)} onSaved={reload} />}
      {modal === 'email' && <EmailComposer kind="quote" id={q.id} onClose={() => setModal(null)} onSent={reload} />}
      {modal === 'reject' && <LostReasonForm quote={q} onClose={() => setModal(null)} onSaved={() => { toast(q.status === 'rejected' ? 'Reason saved.' : 'Marked rejected.'); reload(); }} />}
      {modal === 'accept' && <Confirm title={`Accept ${q.quote_no}?`} action="Accept and create project"
        text={`A new project is created for ${q.client_name} with this quote's ${q.lines.length} line${q.lines.length === 1 ? '' : 's'}${q.lead_status !== 'converted' ? ', and the lead becomes a client' : ''}.`}
        onClose={() => setModal(null)} onConfirm={async () => {
          const r = await api('quotes/' + q.id, { method: 'PATCH', body: { status: 'accepted' } });
          toast('Accepted. The project was created.');
          if (r.project_id) location.hash = '#/projects/' + r.project_id; else reload();
        }} />}
      {modal === 'delete' && <Confirm title={`Delete ${q.quote_no}?`}
        text={q.project_id ? 'The quote is deleted. The project made from it stays.' : 'The quote is deleted for good. To keep a record, mark it Rejected instead.'}
        onClose={() => setModal(null)} onConfirm={async () => { await api('quotes/' + q.id, { method: 'DELETE' }); location.hash = '#/quotes'; }} />}
    </>
  );
}

/** A Quotes card for a client or lead page. */
export function QuotesSection({ c, reload }) {
  const [adding, setAdding] = useState(false);
  return (
    <section className="card">
      <div className="card-head">
        <h2>Quotes</h2>
        {c.can_edit && <button className="btn small" onClick={() => setAdding(true)}>New quote</button>}
      </div>
      {c.quotes.length === 0
        ? <p className="muted">No quotes yet. Accepting a quote creates the project with the same lines{c.lead_status !== 'converted' ? ' and makes this lead a client' : ''}.</p>
        : <QuoteTable rows={c.quotes} />}
      {adding && <QuoteForm clientId={c.id} onClose={() => setAdding(false)} onSaved={(id) => { reload?.(); location.hash = '#/quotes/' + id; }} />}
    </section>
  );
}
