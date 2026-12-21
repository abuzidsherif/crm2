import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { date, today } from '../format.js';
import { Confirm, Field, FormModal, Loading, useLoad, useToast } from '../ui.jsx';
import { useSession, allow } from '../session.js';
import { useLookups } from '../forms.jsx';
import { Documents } from './Files.jsx';
import { ExportButton } from '../csv.jsx';
import { ShareButton } from './Share.jsx';

/* Cases: complaints, quality issues and queries, with what the client asked for,
   what was done inside, the reply and the result. */

const PRIORITIES = [{ id: 'low', label: 'Low' }, { id: 'normal', label: 'Normal' }, { id: 'high', label: 'High' }];
const prioLabel = (id) => PRIORITIES.find((p) => p.id === id)?.label ?? id;

export function CaseStatus({ k }) {
  if (k.status === 'completed') return <span className="badge cs-completed">Completed</span>;
  return k.overdue ? <span className="badge ps-overdue">Overdue</span> : <span className="badge cs-open">Open</span>;
}

function about(k) {
  const bits = [];
  if (k.client_name) bits.push(k.client_name);
  if (k.project_no) bits.push('#' + k.project_no);
  if (k.task_id) bits.push(k.task_title || k.task_type);
  if (k.vendor_name) bits.push(k.vendor_name);
  return bits.join(' · ');
}

export function CaseTable({ rows }) {
  return (
    <div className="scroll">
      <table className="stack clickable">
        <thead><tr><th>Case</th><th>About</th><th>Category</th><th>Status</th><th>Handled by</th><th>Date</th></tr></thead>
        <tbody>
          {rows.map((k) => (
            <tr key={k.id} onClick={() => (location.hash = '#/cases/' + k.id)}>
              <td data-l="Case"><a href={'#/cases/' + k.id} onClick={(e) => e.stopPropagation()}><b>#{k.case_no}</b> {k.title}</a>
                {k.priority === 'high' && <span className="badge prio-high">High</span>}</td>
              <td data-l="About">{about(k) || <span className="muted">—</span>}</td>
              <td data-l="Category">{k.category || <span className="muted">—</span>}</td>
              <td data-l="Status"><CaseStatus k={k} />{k.due_date && k.status === 'open' && <small className="block muted">Due {date(k.due_date)}</small>}</td>
              <td data-l="Handled by">{k.assigned_name || <span className="muted">—</span>}</td>
              <td data-l="Date">{date(k.case_date)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A card listing the cases of one record, with a button to open a new one. */
export function CasesSection({ filter, defaults, contacts, bare }) {
  const { user } = useSession();
  const qs = Object.entries(filter).map(([k, v]) => `${k}=${v}`).join('&');
  const { data, error, reload } = useLoad('cases?' + qs, [qs]);
  const [adding, setAdding] = useState(false);
  const body = (<>
    <div className="card-head">
      {bare ? <p className="muted small">Complaints, quality issues and queries about this record.</p> : <h2>Cases</h2>}
      {allow(user, 'cases', 'create') && <button className="btn small ghost" onClick={() => setAdding(true)}>New case</button>}
    </div>
    {!data ? <Loading error={error} onRetry={reload} /> : data.length === 0 ? <p className="muted">No cases.</p> : <CaseTable rows={data} />}
    {adding && <CaseForm defaults={defaults} contacts={contacts} onClose={() => setAdding(false)} onSaved={(id) => { location.hash = '#/cases/' + id; }} />}
  </>);
  return bare ? body : <section className="card">{body}</section>;
}

export default function Cases() {
  const { user } = useSession();
  const { data, error, reload } = useLoad('cases');
  const lookups = useLookups();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('open');
  const [category, setCategory] = useState('');
  const [adding, setAdding] = useState(false);
  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    return (data || [])
      .filter((k) => status === 'all' ? true : status === 'overdue' ? k.overdue : status === 'mine' ? k.assigned_to === user.id && k.status === 'open' : k.status === status)
      .filter((k) => !category || k.category === category)
      .filter((k) => !s || [String(k.case_no), k.title, k.description, k.client_name, k.vendor_name, k.project_no && '#' + k.project_no, k.category]
        .some((x) => x && String(x).toLowerCase().includes(s)));
  }, [data, search, status, category]);
  if (!data) return <Loading error={error} onRetry={reload} />;
  const open = data.filter((k) => k.status === 'open').length;
  const overdue = data.filter((k) => k.overdue).length;
  return (
    <>
      <header className="page-head">
        <div>
          <h1>Cases</h1>
          <p className="muted">{open} open{overdue > 0 && <> · <button className="link late" onClick={() => setStatus('overdue')}>{overdue} overdue</button></>} · Complaints, quality issues and client queries, with the action taken and the result.</p>
        </div>
        <div className="tools">
          <input type="search" placeholder="Search case, client, vendor" aria-label="Search cases" value={search} onChange={(e) => setSearch(e.target.value)} />
          <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="open">Open</option>
            <option value="mine">Open, handled by me</option>
            <option value="overdue">Overdue</option>
            <option value="completed">Completed</option>
            <option value="all">All cases</option>
          </select>
          <select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">Any category</option>
            {(lookups?.case_category || []).map((c) => <option key={c.id}>{c.name}</option>)}
          </select>
          <ExportButton mod="cases" name="cases" rows={rows} columns={[
            ['Case #', (k) => k.case_no], ['Title', (k) => k.title], ['Category', (k) => k.category], ['Priority', (k) => prioLabel(k.priority)],
            ['Status', (k) => (k.overdue ? 'Overdue' : k.status)], ['Date', (k) => k.case_date], ['Due', (k) => k.due_date], ['Completed', (k) => k.completed_at],
            ['Client', (k) => k.client_name], ['Project #', (k) => k.project_no], ['Vendor', (k) => k.vendor_name], ['Handled by', (k) => k.assigned_name],
            ['Description', (k) => k.description], ['Client action', (k) => k.client_action], ['Internal action', (k) => k.internal_action],
            ['Reply', (k) => k.reply], ['Result', (k) => k.result]]} />
          {allow(user, 'cases', 'create') && <button className="btn" onClick={() => setAdding(true)}>New case</button>}
        </div>
      </header>
      {data.length === 0 ? (
        <div className="card empty">
          <h2>No cases yet</h2>
          <p className="muted">Log complaints, quality issues and queries here, with what was done about them. Useful for ISO 17100 and ISO 9001 records.</p>
          <button className="btn" onClick={() => setAdding(true)}>Open a case</button>
        </div>
      ) : (
        <section className="card flush">
          <CaseTable rows={rows} />
          {rows.length === 0 && <p className="empty muted">No cases match these filters.</p>}
        </section>
      )}
      {adding && <CaseForm onClose={() => setAdding(false)} onSaved={(id) => { location.hash = '#/cases/' + id; }} />}
    </>
  );
}

function Block({ title, children }) {
  return (
    <div className="case-block">
      <h3>{title}</h3>
      {children ? <p className="pre">{children}</p> : <p className="muted">—</p>}
    </div>
  );
}

export function CaseDetail({ id }) {
  const { data: k, error, reload } = useLoad('cases/' + id);
  const [modal, setModal] = useState(null);
  const toast = useToast();
  if (!k) return (<><a className="back" href="#/cases">← All cases</a><Loading error={error} onRetry={reload} /></>);
  const toggle = async () => {
    try { await api('cases/' + k.id, { method: 'PATCH', body: { status: k.status === 'open' ? 'completed' : 'open' } }); reload(); }
    catch (e) { toast(e.message, 'bad'); }
  };
  return (
    <>
      <a className="back" href="#/cases">← All cases</a>
      <header className="page-head">
        <div>
          <h1>#{k.case_no} {k.title} <CaseStatus k={k} />{k.priority !== 'normal' && <span className={'badge prio-' + k.priority}>{prioLabel(k.priority)} priority</span>}</h1>
          <p className="muted">{k.category || 'No category'} · opened {date(k.case_date)}{k.created_by_name ? ' by ' + k.created_by_name : ''}{k.completed_at ? ' · completed ' + date(k.completed_at) : ''}</p>
        </div>
        {k.can_edit && (
          <div className="tools">
            <button className="btn ghost" onClick={toggle}>{k.status === 'open' ? 'Mark completed' : 'Reopen'}</button>
            <button className="btn" onClick={() => setModal('edit')}>Edit</button>
            {k.can_share && <ShareButton type="case" id={k.id} />}
            {k.can_delete && <button className="btn ghost danger-text" onClick={() => setModal('delete')}>Delete</button>}
          </div>
        )}
      </header>

      <section className="card">
        <dl className="info-grid">
          <div className="info-item"><dt>Client</dt><dd>{k.client_id ? <a href={'#/clients/' + k.client_id}>{k.client_name}</a> : <span className="muted">—</span>}</dd></div>
          <div className="info-item"><dt>Project</dt><dd>{k.project_id ? <a href={'#/projects/' + k.project_id}>#{k.project_no}{k.project_title ? ' · ' + k.project_title : ''}</a> : <span className="muted">—</span>}</dd></div>
          <div className="info-item"><dt>Task</dt><dd>{k.task_id ? <a href={'#/tasks/' + k.task_id}>{k.task_title || k.task_type}{k.source_lang ? ` ${k.source_lang} → ${k.target_lang}` : ''}</a> : <span className="muted">—</span>}</dd></div>
          <div className="info-item"><dt>Vendor</dt><dd>{k.vendor_id ? <a href={'#/vendors/' + k.vendor_id}>{k.vendor_name}</a> : <span className="muted">—</span>}</dd></div>
          <div className="info-item"><dt>Handled by</dt><dd>{k.assigned_name || <span className="muted">—</span>}</dd></div>
          <div className="info-item"><dt>Due</dt><dd>{k.due_date ? <span className={k.overdue ? 'late' : ''}>{date(k.due_date)}</span> : <span className="muted">—</span>}</dd></div>
          <div className="info-item"><dt>Client contacts</dt><dd>{k.contacts.length ? k.contacts.map((c) => <span key={c.id} className="block">{c.name}{c.job_title ? ', ' + c.job_title : ''}</span>) : <span className="muted">—</span>}</dd></div>
        </dl>
        <div className="case-blocks">
          <Block title="Description">{k.description}</Block>
          <Block title="What the client asked for">{k.client_action}</Block>
          <Block title="Internal action">{k.internal_action}</Block>
          <Block title="Reply to the client">{k.reply}</Block>
          <Block title="Result">{k.result}</Block>
        </div>
      </section>

      <Documents owner="case" id={k.id} canUpload={k.can_edit} hint="Screenshots, the client's email, corrected files…" />

      {modal === 'edit' && <CaseForm k={k} onClose={() => setModal(null)} onSaved={reload} />}
      {modal === 'delete' && <Confirm title="Delete this case?" text={`Case #${k.case_no} and its files will be removed.`} onClose={() => setModal(null)}
        onConfirm={async () => { await api('cases/' + k.id, { method: 'DELETE' }); location.hash = '#/cases'; }} />}
    </>
  );
}

const CASE_KEYS = ['title', 'category', 'priority', 'status', 'case_date', 'due_date', 'description', 'client_action', 'internal_action', 'reply', 'result',
  'client_id', 'project_id', 'task_id', 'vendor_id', 'assigned_to'];

export function CaseForm({ k, defaults = {}, contacts: given, onClose, onSaved }) {
  const { user } = useSession();
  const lookups = useLookups();
  const [clients, setClients] = useState(null);
  const [vendors, setVendors] = useState([]);
  const [users, setUsers] = useState([]);
  const [contacts, setContacts] = useState(given || null);
  const fixed = !!(defaults.project_id || defaults.task_id);
  useEffect(() => {
    api('clients').then(setClients).catch(() => setClients([]));
    api('vendors').then(setVendors).catch(() => {});
    api('users').then((u) => setUsers(u.filter((x) => +x.active))).catch(() => {});
  }, []);
  const initial = Object.fromEntries(CASE_KEYS.map((x) => [x, k?.[x] ?? defaults[x] ?? '']));
  if (!k) { initial.priority = 'normal'; initial.status = 'open'; initial.case_date = today(); initial.assigned_to = user.id; }
  initial.contact_ids = (k?.contacts || []).map((c) => c.id);
  const loadContacts = (cid) => { if (!cid) { setContacts([]); return; } api('clients/' + cid).then((c) => setContacts(c.contacts || [])).catch(() => setContacts([])); };
  useEffect(() => { if (!given && initial.client_id) loadContacts(initial.client_id); }, []);
  return (
    <FormModal
      wide
      title={k ? `Edit case #${k.case_no}` : 'New case'}
      submitLabel={k ? 'Save' : 'Open case'}
      initial={initial}
      onClose={onClose}
      onSubmit={async (v) => {
        const body = { ...v };
        ['client_id', 'project_id', 'task_id', 'vendor_id', 'assigned_to'].forEach((x) => { body[x] = body[x] === '' ? null : Number(body[x]); });
        if (k) {
          const r = await api('cases/' + k.id, { method: 'PATCH', body });
          onSaved(k.id, r);
        } else {
          const r = await api('cases', { method: 'POST', body });
          onSaved(r.id);
        }
      }}
    >
      {(v, set, setV) => (<>
        <Field label="Title" full><input value={v.title} onChange={set('title')} required maxLength={200} placeholder="e.g. Client says the term for “adverse event” is inconsistent" /></Field>
        <Field label="Category">
          <select value={v.category || ''} onChange={set('category')}>
            <option value="">Choose…</option>
            {(lookups?.case_category || []).map((c) => <option key={c.id}>{c.name}</option>)}
            {v.category && !(lookups?.case_category || []).some((c) => c.name === v.category) && <option>{v.category}</option>}
          </select>
        </Field>
        <Field label="Priority"><select value={v.priority} onChange={set('priority')}>{PRIORITIES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select></Field>
        {!fixed && (
          <Field label="Client" hint={v.vendor_id ? '(optional for a vendor case)' : ''}>
            <select value={v.client_id || ''} onChange={(e) => { setV({ ...v, client_id: e.target.value, contact_ids: [] }); loadContacts(e.target.value); }} disabled={!clients}>
              <option value="">{clients ? 'None' : 'Loading…'}</option>
              {(clients || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
        )}
        <Field label="Vendor" hint="(if the case is about a vendor)">
          <select value={v.vendor_id || ''} onChange={set('vendor_id')}>
            <option value="">None</option>
            {vendors.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </Field>
        <Field label="Handled by">
          <select value={v.assigned_to || ''} onChange={set('assigned_to')}>
            <option value="">Nobody yet</option>
            {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        </Field>
        <Field label="Status"><select value={v.status} onChange={set('status')}><option value="open">Open</option><option value="completed">Completed</option></select></Field>
        <Field label="Date"><input type="date" value={v.case_date || ''} onChange={set('case_date')} required /></Field>
        <Field label="Due" hint="(optional)"><input type="date" value={v.due_date || ''} onChange={set('due_date')} /></Field>
        {contacts && contacts.length > 0 && (
          <div className="full">
            <b className="small">Client contacts involved</b>
            <div className="chip-checks">
              {contacts.map((c) => (
                <label key={c.id} className="check">
                  <input type="checkbox" checked={v.contact_ids.includes(c.id)} onChange={(e) => setV({ ...v, contact_ids: e.target.checked ? [...v.contact_ids, c.id] : v.contact_ids.filter((x) => x !== c.id) })} />
                  <span>{c.name}</span>
                </label>
              ))}
            </div>
          </div>
        )}
        <Field label="Description" full><textarea rows={3} value={v.description || ''} onChange={set('description')} /></Field>
        <Field label="What the client asked for" full><textarea rows={2} value={v.client_action || ''} onChange={set('client_action')} /></Field>
        <Field label="Internal action" full><textarea rows={2} value={v.internal_action || ''} onChange={set('internal_action')} placeholder="Root cause and what was done inside: re-review, termbase update, vendor feedback…" /></Field>
        <Field label="Reply to the client" full><textarea rows={2} value={v.reply || ''} onChange={set('reply')} /></Field>
        <Field label="Result" full><textarea rows={2} value={v.result || ''} onChange={set('result')} /></Field>
      </>)}
    </FormModal>
  );
}
