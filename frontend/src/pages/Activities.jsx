import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { date, money } from '../format.js';
import { useSession } from '../session.js';
import { Confirm, Field, FormModal, Loading, Modal, useLoad, useToast } from '../ui.jsx';
import { ExportButton } from '../csv.jsx';

/* Activity timeline, follow-ups, search across the CRM, and the quote rejection reason. */

export const ACT_KINDS = [
  { id: 'call', label: 'Call', verb: 'Log call', icon: 'M6.6 10.8a15 15 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z' },
  { id: 'email', label: 'Email', verb: 'Log email', icon: 'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zm8 7 8-5H4zm0 2L4 8v10h16V8z' },
  { id: 'meeting', label: 'Meeting', verb: 'Log meeting', icon: 'M7 2v2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2V2h-2v2H9V2zM5 9h14v11H5z' },
  { id: 'note', label: 'Note', verb: 'Add note', icon: 'M4 3h12l4 4v14H4zm2 6h12v2H6zm0 4h12v2H6zm0 4h8v2H6z' },
  { id: 'follow_up', label: 'Follow-up', verb: 'Add follow-up', icon: 'M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm1 5v5.4l4 2.4-1 1.7-5-3V7z' },
];
const EVENT = { id: 'event', label: 'History', icon: 'M13 3a9 9 0 0 0-9 9H1l4 4 4-4H6a7 7 0 1 1 2.1 5l-1.4 1.4A9 9 0 1 0 13 3zm-1 5v5l4.3 2.5.7-1.2-3.5-2.1V8z' };
const kindOf = (id) => ACT_KINDS.find((k) => k.id === id) || EVENT;

export function when(s) {
  if (!s) return '';
  const d = new Date(s.replace(' ', 'T'));
  const t = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  return date(s) + (s.slice(11, 16) === '00:00' ? '' : ', ' + t);
}
const toInput = (s) => (s ? s.slice(0, 16).replace(' ', 'T') : '');
function tomorrowAt9() {
  const d = new Date(); d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T09:00`;
}

function Icon({ kind }) {
  const k = kindOf(kind);
  return <span className={'act-icon k-' + k.id} aria-hidden="true"><svg viewBox="0 0 24 24"><path d={k.icon} /></svg></span>;
}

/** Links to the record an activity belongs to (shown on the follow-up list and on client timelines). */
function Related({ a, hide }) {
  const bits = [];
  if (a.client_id && hide !== 'client') bits.push(<a key="c" href={'#/clients/' + a.client_id}>{a.client_name}</a>);
  if (a.vendor_id && hide !== 'vendor') bits.push(<a key="v" href={'#/vendors/' + a.vendor_id}>{a.vendor_name}</a>);
  if (a.quote_id && hide !== 'quote') bits.push(<a key="q" href={'#/quotes/' + a.quote_id}>{a.quote_no}</a>);
  if (a.project_id && hide !== 'project') bits.push(<a key="p" href={'#/projects/' + a.project_id}>Project #{a.project_no}</a>);
  if (a.invoice_id && hide !== 'invoice') bits.push(<a key="i" href={'#/invoices/' + a.invoice_id}>{a.invoice_no}</a>);
  if (!bits.length) return null;
  return <span className="act-rel">{bits.reduce((acc, b, i) => (i ? [...acc, ' · ', b] : [b]), [])}</span>;
}

/** Add or edit a call, email, meeting, note or follow-up. `link` says what it belongs to, e.g. { client_id: 5 }. */
export function ActivityForm({ kind, link, item, onClose, onSaved }) {
  const { user } = useSession();
  const [users, setUsers] = useState([]);
  useEffect(() => { api('users').then((u) => setUsers(u.filter((x) => x.active === undefined || +x.active))).catch(() => {}); }, []);
  const k = kindOf(item?.kind || kind);
  const followUp = k.id === 'follow_up';
  const initial = item
    ? { subject: item.subject, body: item.body || '', due_at: toInput(item.due_at), assigned_to: item.assigned_to || '' }
    : { subject: '', body: '', due_at: followUp ? tomorrowAt9() : '', assigned_to: user.id, next: '', next_at: tomorrowAt9() };
  return (
    <FormModal title={item ? 'Edit ' + k.label.toLowerCase() : k.verb} initial={initial} submitLabel={item ? 'Save' : k.verb} onClose={onClose}
      onSubmit={async (v) => {
        if (item) {
          await api('activities/' + item.id, { method: 'PATCH', body: { subject: v.subject, body: v.body, ...(item.due_at || followUp ? { due_at: v.due_at, assigned_to: v.assigned_to } : {}) } });
        } else {
          await api('activities', { method: 'POST', body: { ...link, kind: k.id, subject: v.subject, body: v.body, ...(followUp ? { due_at: v.due_at, assigned_to: v.assigned_to } : {}) } });
          if (!followUp && v.next.trim()) {
            await api('activities', { method: 'POST', body: { ...link, kind: 'follow_up', subject: v.next, due_at: v.next_at, assigned_to: v.assigned_to } });
          }
        }
        onSaved();
      }}>
      {(v, set) => (
        <>
          <Field label={followUp ? 'What needs doing' : 'Subject'} full>
            <input value={v.subject} onChange={set('subject')} required maxLength={200} autoFocus
              placeholder={followUp ? 'e.g. Call back about the Q2 batch' : k.id === 'call' ? 'e.g. Pricing call with procurement' : ''} />
          </Field>
          <Field label={followUp ? 'Details' : 'Notes'} hint="(optional)" full>
            <textarea rows={3} value={v.body} onChange={set('body')} maxLength={5000} />
          </Field>
          {(followUp || item?.due_at) && (
            <>
              <Field label="Due"><input type="datetime-local" value={v.due_at} onChange={set('due_at')} required={followUp} /></Field>
              <Field label="Assigned to">
                <select value={v.assigned_to} onChange={set('assigned_to')}>
                  {users.map((u) => <option key={u.id} value={u.id}>{u.id === user.id ? u.name + ' (me)' : u.name}</option>)}
                </select>
              </Field>
            </>
          )}
          {!item && !followUp && (
            <>
              <Field label="Next step" hint="(optional, adds a follow-up)" full>
                <input value={v.next} onChange={set('next')} maxLength={200} placeholder="e.g. Send the revised quote" />
              </Field>
              {v.next.trim() && (
                <>
                  <Field label="Due"><input type="datetime-local" value={v.next_at} onChange={set('next_at')} required /></Field>
                  <Field label="Assigned to">
                    <select value={v.assigned_to} onChange={set('assigned_to')}>
                      {users.map((u) => <option key={u.id} value={u.id}>{u.id === user.id ? u.name + ' (me)' : u.name}</option>)}
                    </select>
                  </Field>
                </>
              )}
            </>
          )}
        </>
      )}
    </FormModal>
  );
}

/** A checkbox that ticks a follow-up off (or back on). */
function DoneBox({ a, onDone }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (!a.due_at) return null;
  return (
    <input type="checkbox" className="act-done" checked={!!a.done_at} disabled={!a.can_edit || busy}
      aria-label={(a.done_at ? 'Mark not done: ' : 'Mark done: ') + a.subject}
      onChange={async () => {
        setBusy(true);
        try { await api('activities/' + a.id, { method: 'PATCH', body: { done: !a.done_at } }); onDone(); }
        catch (e) { toast(e.message, 'bad'); }
        setBusy(false);
      }} />
  );
}

function ActivityItem({ a, hide, onChanged, onEdit, onDelete }) {
  const event = a.kind === 'event';
  return (
    <li className={'act' + (event ? ' event' : '') + (a.done_at && a.due_at ? ' done' : '')}>
      <Icon kind={a.kind} />
      <div className="act-main">
        <div className="act-head">
          <DoneBox a={a} onDone={onChanged} />
          <b>{a.subject}</b>
          {a.due_at && !a.done_at && <span className={'badge ' + (a.overdue ? 'act-overdue' : 'act-due')}>{a.overdue ? 'Overdue · ' : 'Due '}{when(a.due_at)}</span>}
        </div>
        {a.body && <p className="pre">{a.body}</p>}
        <small className="muted act-meta">
          {event ? '' : kindOf(a.kind).label + ' · '}
          {a.created_by_name || (event ? 'CRM' : 'Former user')} · {when(a.created_at)}
          {a.assigned_name && a.due_at ? ' · for ' + a.assigned_name : ''}
          {a.done_at && a.due_at ? ' · done ' + date(a.done_at) : ''}
          {' '}<Related a={a} hide={hide} />
          {a.can_edit && <> · <button className="link" onClick={() => onEdit(a)}>Edit</button></>}
          {a.can_delete && <> · <button className="link danger-text" onClick={() => onDelete(a)}>Delete</button></>}
        </small>
      </div>
    </li>
  );
}

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'open', label: 'To do', test: (a) => a.due_at && !a.done_at },
  { id: 'logged', label: 'Calls, emails & notes', test: (a) => ['call', 'email', 'meeting', 'note'].includes(a.kind) },
  { id: 'event', label: 'History', test: (a) => a.kind === 'event' },
];

/**
 * The activity card on a client, vendor, quote, project or invoice page.
 * type: 'client' | 'vendor' | 'quote' | 'project' | 'invoice'.
 */
export function Timeline({ type, id, canAdd = true, title = 'Activity', bare }) {
  const { data, error, reload } = useLoad(`activities?${type}=${id}`);
  const [filter, setFilter] = useState('all');
  const [modal, setModal] = useState(null);
  const [showAll, setShowAll] = useState(false);
  const link = { [type + '_id']: id };
  const rows = useMemo(() => {
    const f = FILTERS.find((x) => x.id === filter);
    return (data || []).filter((a) => !f.test || f.test(a));
  }, [data, filter]);
  const shown = showAll ? rows : rows.slice(0, 12);
  const openCount = (data || []).filter((a) => a.due_at && !a.done_at).length;

  const body = (
    <>
      {canAdd && (
        <div className="act-add" role="group" aria-label="Add activity">
          {ACT_KINDS.map((k) => (
            <button key={k.id} className="chip-btn" onClick={() => setModal({ kind: k.id })}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d={k.icon} /></svg>{k.verb}
            </button>
          ))}
        </div>
      )}
      {data && data.length > 0 && (
        <div className="seg small act-filter" role="tablist" aria-label="Show">
          {FILTERS.map((f) => (
            <button key={f.id} role="tab" aria-selected={filter === f.id} className={filter === f.id ? 'on' : ''} onClick={() => setFilter(f.id)}>
              {f.label}{f.id === 'open' && openCount ? ` (${openCount})` : ''}
            </button>
          ))}
        </div>
      )}
      {!data ? <Loading error={error} onRetry={reload} /> : rows.length === 0 ? (
        <p className="muted">{data.length ? 'Nothing here with this filter.' : 'No activity yet. Log calls, emails and meetings here, and add follow-ups so nothing slips.'}</p>
      ) : (
        <ul className="act-list">
          {shown.map((a) => <ActivityItem key={a.id} a={a} hide={type} onChanged={reload} onEdit={(x) => setModal({ item: x })} onDelete={(x) => setModal({ del: x })} />)}
        </ul>
      )}
      {rows.length > shown.length && <button className="link" onClick={() => setShowAll(true)}>Show all {rows.length}</button>}
      {modal && !modal.del && <ActivityForm kind={modal.kind} item={modal.item} link={link} onClose={() => setModal(null)} onSaved={reload} />}
      {modal?.del && <Confirm title="Delete this activity?" text={`“${modal.del.subject}” will be removed.`} onClose={() => setModal(null)}
        onConfirm={async () => { await api('activities/' + modal.del.id, { method: 'DELETE' }); reload(); }} />}
    </>
  );
  if (bare) return body;
  return (
    <section className="card">
      <div className="card-head"><h2>{title}</h2></div>
      {body}
    </section>
  );
}

/* ---------- Follow-ups page ---------- */

const WHEN = [
  { id: 'open', label: 'All open' },
  { id: 'overdue', label: 'Overdue' },
  { id: 'today', label: 'Due today' },
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'done', label: 'Done' },
];

export default function FollowUps() {
  const { user, salesSeeAll } = useSession();
  const isAdmin = user.role === 'admin';
  const [scope, setScope] = useState('mine');
  const [whenF, setWhen] = useState('open');
  const [person, setPerson] = useState('');
  const [search, setSearch] = useState('');
  const [modal, setModal] = useState(null);
  const q = `activities?view=followups&scope=${scope}&when=${whenF}${scope === 'all' && person ? '&user=' + person : ''}`;
  const { data, error, reload } = useLoad(q);
  const { data: users } = useLoad('users');
  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    return (data?.items || []).filter((a) => !s || [a.subject, a.body, a.client_name, a.vendor_name, a.quote_no, a.assigned_name].some((x) => x && x.toLowerCase().includes(s)));
  }, [data, search]);
  const mine = data?.mine;

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Follow-ups</h1>
          <p className="muted">Calls to make, emails to send and anything else with a due date. Add them from any client, quote, project or vendor.</p>
        </div>
        <div className="tools">
          <input type="search" placeholder="Search" aria-label="Search follow-ups" value={search} onChange={(e) => setSearch(e.target.value)} />
          <select aria-label="Whose" value={scope} onChange={(e) => { setScope(e.target.value); setPerson(''); }}>
            <option value="mine">Assigned to me</option>
            <option value="all">{isAdmin ? 'Everyone' : salesSeeAll ? 'Everyone I can see' : 'Mine and my clients'}</option>
          </select>
          {scope === 'all' && (
            <select aria-label="Assigned to" value={person} onChange={(e) => setPerson(e.target.value)}>
              <option value="">Anyone</option>
              {(users || []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          )}
          <select aria-label="When" value={whenF} onChange={(e) => setWhen(e.target.value)}>
            {WHEN.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
          </select>
          <ExportButton mod="activities" name="follow-ups" rows={rows} columns={[
            ['Follow-up', (a) => a.subject], ['Details', (a) => a.body], ['Due', (a) => a.due_at], ['Done', (a) => a.done_at],
            ['Assigned to', (a) => a.assigned_name], ['Client', (a) => a.client_name], ['Vendor', (a) => a.vendor_name],
            ['Quote', (a) => a.quote_no], ['Project', (a) => a.project_no], ['Added by', (a) => a.created_by_name]]} />
        </div>
      </header>

      {mine && (
        <section className="kpis">
          <button className={'kpi as-btn' + (mine.overdue ? ' warn' : '')} onClick={() => { setScope('mine'); setWhen('overdue'); }}>
            <span>My overdue</span><b>{mine.overdue}</b>
          </button>
          <button className="kpi as-btn" onClick={() => { setScope('mine'); setWhen('today'); }}><span>Due today</span><b>{mine.today}</b></button>
          <button className="kpi as-btn" onClick={() => { setScope('mine'); setWhen('open'); }}><span>My open follow-ups</span><b>{mine.open}</b></button>
        </section>
      )}

      <section className="card">
        {!data ? <Loading error={error} onRetry={reload} /> : rows.length === 0 ? (
          <p className="empty muted">{whenF === 'overdue' ? 'Nothing overdue. Nice.' : 'No follow-ups here.'}</p>
        ) : (
          <ul className="act-list">
            {rows.map((a) => <ActivityItem key={a.id} a={a} onChanged={reload} onEdit={(x) => setModal({ item: x })} onDelete={(x) => setModal({ del: x })} />)}
          </ul>
        )}
      </section>
      {modal?.item && <ActivityForm item={modal.item} link={{}} onClose={() => setModal(null)} onSaved={reload} />}
      {modal?.del && <Confirm title="Delete this follow-up?" text={`“${modal.del.subject}” will be removed.`} onClose={() => setModal(null)}
        onConfirm={async () => { await api('activities/' + modal.del.id, { method: 'DELETE' }); reload(); }} />}
    </>
  );
}

/** Dashboard card: my next follow-ups, ticked off in place. */
export function MyFollowUps() {
  const { data, error, reload } = useLoad('activities?view=followups&scope=mine&when=open&limit=8');
  const mine = data?.mine;
  return (
    <section className="card">
      <div className="card-head">
        <h2>My follow-ups</h2>
        <a href="#/follow-ups" className="small">{mine && mine.open > 8 ? `All ${mine.open}` : 'Open list'}</a>
      </div>
      {!data ? <Loading error={error} onRetry={reload} /> : data.items.length === 0 ? (
        <p className="muted">Nothing to follow up. Add follow-ups from a client, quote or project page.</p>
      ) : (
        <>
          {mine.overdue > 0 && <p className="act-warn">{mine.overdue} overdue</p>}
          <ul className="act-list compact">
            {data.items.map((a) => (
              <li key={a.id} className="act">
                <DoneBox a={a} onDone={reload} />
                <div className="act-main">
                  <b>{a.subject}</b>
                  <small className="muted act-meta">
                    <span className={a.overdue ? 'danger-text' : ''}>{when(a.due_at)}</span> <Related a={a} />
                  </small>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/* ---------- Search across the CRM (Ctrl/Cmd + K) ---------- */

const GROUPS = [
  { id: 'clients', label: 'Clients & leads', href: (r) => '#/clients/' + r.id, main: (r) => r.company || r.name,
    sub: (r) => [r.company && r.name !== r.company ? r.name : '', r.contact ? 'Contact: ' + r.contact : '', r.lead_status !== 'converted' ? 'Lead' : ''].filter(Boolean).join(' · ') },
  { id: 'quotes', label: 'Quotes', href: (r) => '#/quotes/' + r.id, main: (r) => r.quote_no + ' · ' + (r.title || ''), sub: (r) => r.client_name + ' · ' + money(r.total, false, r.currency) },
  { id: 'projects', label: 'Projects', href: (r) => '#/projects/' + r.id, main: (r) => '#' + r.project_no + ' · ' + r.title, sub: (r) => r.client_name + (r.purchase_order ? ' · PO ' + r.purchase_order : '') },
  { id: 'invoices', label: 'Invoices', href: (r) => '#/invoices/' + r.id, main: (r) => r.invoice_no, sub: (r) => (r.party || '') + ' · ' + money(r.total, false, r.currency) },
  { id: 'vendors', label: 'Vendors', href: (r) => '#/vendors/' + r.id, main: (r) => r.name, sub: (r) => [r.company, r.native_language].filter(Boolean).join(' · ') },
  { id: 'cases', label: 'Cases', href: (r) => '#/cases/' + r.id, main: (r) => '#' + r.case_no + ' ' + r.title, sub: (r) => [r.party, r.status === 'open' ? 'Open' : 'Completed'].filter(Boolean).join(' · ') },
];

export function SearchDialog({ onClose }) {
  const [term, setTerm] = useState('');
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const [pos, setPos] = useState(0);
  const seq = useRef(0);
  useEffect(() => {
    const t = term.trim();
    if (t.length < 2 && !/^\d+$/.test(t)) { setRes(null); return; }
    const n = ++seq.current;
    setBusy(true);
    const timer = setTimeout(() => {
      api('search?q=' + encodeURIComponent(t)).then((r) => { if (n === seq.current) { setRes(r); setPos(0); setBusy(false); } })
        .catch(() => { if (n === seq.current) setBusy(false); });
    }, 180);
    return () => clearTimeout(timer);
  }, [term]);
  const flat = res ? GROUPS.flatMap((g) => (res[g.id] || []).map((r) => ({ g, r }))) : [];
  const go = (i) => { const x = flat[i]; if (x) { location.hash = x.g.href(x.r); onClose(); } };
  let idx = -1;
  return (
    <Modal title="Search" onClose={onClose} wide>
      <input type="search" className="search-big" placeholder="Client, contact, email, quote no., project no., PO, invoice, vendor…" aria-label="Search the CRM"
        value={term} onChange={(e) => setTerm(e.target.value)} autoFocus
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setPos((p) => Math.min(p + 1, flat.length - 1)); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setPos((p) => Math.max(p - 1, 0)); }
          if (e.key === 'Enter') { e.preventDefault(); go(pos); }
        }} />
      <div className="search-results" role="listbox" aria-label="Results">
        {!res ? <p className="muted small">{busy ? 'Searching…' : 'Type at least 2 letters. Use ↑ ↓ and Enter to open a result.'}</p>
          : flat.length === 0 ? <p className="muted">No matches for “{term.trim()}”.</p>
          : GROUPS.filter((g) => res[g.id]?.length).map((g) => (
            <div key={g.id} className="search-group">
              <h3>{g.label}</h3>
              {res[g.id].map((r) => {
                idx += 1;
                const i = idx;
                return (
                  <a key={r.id} href={g.href(r)} role="option" aria-selected={pos === i} className={'search-hit' + (pos === i ? ' on' : '')}
                    onMouseEnter={() => setPos(i)} onClick={onClose}>
                    <b>{g.main(r)}</b><small className="muted">{g.sub(r)}</small>
                  </a>
                );
              })}
            </div>
          ))}
      </div>
    </Modal>
  );
}

/* ---------- Rejecting a quote: ask why ---------- */

export function LostReasonForm({ quote, onClose, onSaved }) {
  const { data: lookups } = useLoad('lookups');
  const reasons = lookups?.lost_reason || [];
  return (
    <FormModal title={`Why was ${quote.quote_no} rejected?`} submitLabel="Mark rejected" onClose={onClose}
      initial={{ lost_reason: quote.lost_reason || '', lost_note: quote.lost_note || '' }}
      onSubmit={async (v) => { const r = await api('quotes/' + quote.id, { method: 'PATCH', body: { status: 'rejected', ...v } }); onSaved(r); }}>
      {(v, set) => (
        <>
          <Field label="Reason" full>
            <select value={v.lost_reason} onChange={set('lost_reason')}>
              <option value="">Not sure / no reason given</option>
              {reasons.map((r) => <option key={r.id} value={r.name}>{r.name}</option>)}
              {v.lost_reason && !reasons.some((r) => r.name === v.lost_reason) && <option value={v.lost_reason}>{v.lost_reason}</option>}
            </select>
          </Field>
          <Field label="Note" hint="(optional)" full>
            <textarea rows={2} value={v.lost_note} onChange={set('lost_note')} maxLength={500} placeholder="e.g. Competitor quoted 0.07 per word" />
          </Field>
          <p className="muted small full">Reasons are counted on the dashboard, so you can see why quotes are lost. Admins can change the list under Lists.</p>
        </>
      )}
    </FormModal>
  );
}
