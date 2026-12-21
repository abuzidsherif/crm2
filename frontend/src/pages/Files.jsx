import React, { useRef, useState } from 'react';
import { api, apiUpload, fileUrl } from '../api.js';
import { date } from '../format.js';
import { useSession } from '../session.js';
import { Confirm, Field, Loading, Modal, useLoad, useToast } from '../ui.jsx';

/* Documents (uploads) and the email composer, shared by many pages. */

export const DOC_TYPES = ['Source file', 'Delivery', 'Reference', 'Glossary / TM', 'Purchase order', 'Contract', 'NDA', 'CV', 'Certificate', 'Invoice', 'Receipt', 'Other'];

export function fileSize(n) {
  n = Number(n) || 0;
  if (n < 1024) return n + ' B';
  if (n < 1048576) return Math.round(n / 1024) + ' KB';
  return (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + ' MB';
}

/**
 * The Documents card. owner: 'client' | 'project' | 'task' | 'vendor' | 'case' | 'expense' | 'employee' | 'company'.
 * canUpload: whether this person may add files here.
 */
export function Documents({ owner, id, canUpload = true, title = 'Documents', bare, types = DOC_TYPES, hint }) {
  const { data, error, reload } = useLoad(owner === 'company' ? 'documents?company=1' : `documents?${owner}=${id}`);
  const [busy, setBusy] = useState(false);
  const [docType, setDocType] = useState('');
  const [drag, setDrag] = useState(false);
  const [del, setDel] = useState(null);
  const [edit, setEdit] = useState(null);
  const input = useRef(null);
  const toast = useToast();

  async function upload(files) {
    if (!files?.length) return;
    setBusy(true);
    try {
      const r = await apiUpload('documents', { owner, owner_id: id || 0, doc_type: docType }, files);
      toast(r.ids.length === 1 ? 'File uploaded.' : r.ids.length + ' files uploaded.');
      reload();
    } catch (e) { toast(e.message, 'bad'); }
    setBusy(false);
    if (input.current) input.current.value = '';
  }

  const body = (
    <>
      {canUpload && (
        <div className={'dropzone' + (drag ? ' over' : '')}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); upload(e.dataTransfer.files); }}>
          <select aria-label="Document type" value={docType} onChange={(e) => setDocType(e.target.value)}>
            <option value="">Type (optional)</option>
            {types.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <button className="btn small" disabled={busy} onClick={() => input.current?.click()}>{busy ? 'Uploading…' : 'Upload files'}</button>
          <span className="muted small">{hint || 'or drop files here'}</span>
          <input ref={input} type="file" multiple hidden onChange={(e) => upload(e.target.files)} />
        </div>
      )}
      {!data ? <Loading error={error} onRetry={reload} /> : data.length === 0 ? <p className="muted">No files yet.</p> : (
        <ul className="doc-list">
          {data.map((d) => (
            <li key={d.id}>
              <span className="doc-ext" aria-hidden="true">{(d.file_name.split('.').pop() || '').slice(0, 4).toUpperCase()}</span>
              <div className="doc-main">
                <a href={fileUrl(d.id)} download={d.file_name}><b>{d.title}</b></a>
                {d.inline && <> · <a href={fileUrl(d.id, true)} target="_blank" rel="noreferrer" className="small">View</a></>}
                <small className="muted block">
                  {[d.doc_type, d.task_id && owner === 'project' ? 'Task: ' + (d.task_title || d.task_type) + (d.source_lang ? ' ' + d.source_lang + ' → ' + d.target_lang : '') : null,
                    d.file_name, fileSize(d.size), (d.uploaded_by_name || 'Former user') + ', ' + date(d.created_at)].filter(Boolean).join(' · ')}
                </small>
              </div>
              {canUpload && <button className="link" onClick={() => setEdit(d)}>Rename</button>}
              {d.can_delete && <button className="link danger-text" onClick={() => setDel(d)}>Delete</button>}
            </li>
          ))}
        </ul>
      )}
      {del && <Confirm title="Delete this file?" text={`“${del.file_name}” is removed from storage for good.`} onClose={() => setDel(null)}
        onConfirm={async () => { await api('documents/' + del.id, { method: 'DELETE' }); reload(); }} />}
      {edit && <RenameDoc d={edit} types={types} onClose={() => setEdit(null)} onSaved={reload} />}
    </>
  );
  if (bare) return body;
  return <section className="card"><div className="card-head"><h2>{title}</h2></div>{body}</section>;
}

function RenameDoc({ d, types, onClose, onSaved }) {
  const [title, setTitle] = useState(d.title);
  const [docType, setDocType] = useState(d.doc_type || '');
  const [err, setErr] = useState('');
  return (
    <Modal title="Rename file" onClose={onClose}>
      <form onSubmit={async (e) => {
        e.preventDefault();
        try { await api('documents/' + d.id, { method: 'PATCH', body: { title, doc_type: docType } }); onSaved(); onClose(); }
        catch (x) { setErr(x.message); }
      }}>
        <div className="form-grid">
          <Field label="Title" full><input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} /></Field>
          <Field label="Type" full>
            <select value={docType} onChange={(e) => setDocType(e.target.value)}>
              <option value="">Not set</option>
              {[...new Set([...types, ...(d.doc_type ? [d.doc_type] : [])])].map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </Field>
        </div>
        {err && <p className="form-error">{err}</p>}
        <div className="actions"><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn">Save</button></div>
      </form>
    </Modal>
  );
}

/** Email a quote, invoice, PO, or a plain email to a client or vendor. kind: 'quote' | 'invoice' | 'po' | 'client' | 'vendor'. */
export function EmailComposer({ kind, id, onClose, onSent }) {
  const { user } = useSession();
  const { data, error, reload } = useLoad(`email/draft?kind=${kind}&id=${id}`);
  const [v, setV] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const toast = useToast();
  if (data && !v) setV({ to: data.to || '', cc: '', subject: data.subject, message: data.message, attach: [], include: data.has_document });
  const set = (k) => (e) => setV((o) => ({ ...o, [k]: e.target.value }));
  const addTo = (email) => setV((o) => ({ ...o, to: o.to.split(/[\s,;]+/).filter(Boolean).includes(email) ? o.to : [o.to, email].filter(Boolean).join(', ') }));
  const title = { quote: 'Email quote', invoice: 'Email invoice', po: 'Send purchase order', client: 'Email', vendor: 'Email vendor' }[kind];

  return (
    <Modal title={title + (data?.label ? ': ' + data.label : '')} onClose={onClose} xwide>
      {!data || !v ? <Loading error={error} onRetry={reload} /> : !data.ready ? (
        <div>
          <p>Email sending isn't set up yet.</p>
          <p className="muted">{user.role === 'admin' ? <>Connect Amazon SES in <a href="#/settings/email" onClick={onClose}>Settings → Email</a>, then try again.</> : 'Ask an admin to connect Amazon SES in Settings → Email.'}</p>
          <div className="actions"><button className="btn ghost" onClick={onClose}>Close</button></div>
        </div>
      ) : (
        <form onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true); setErr('');
          try {
            await api('email/send', { method: 'POST', body: { kind, id, to: v.to, cc: v.cc, subject: v.subject, message: v.message, attach: v.attach, include_document: v.include } });
            toast('Email sent.'); onSent?.(); onClose();
          } catch (x) { setErr(x.message); setBusy(false); }
        }}>
          <p className="muted small">From <b>{data.from}</b>{user.email !== data.from ? `, replies go to ${user.email}` : ''}.</p>
          <div className="form-grid">
            <Field label="To" hint="(separate several with commas)" full><input value={v.to} onChange={set('to')} required /></Field>
            {data.contacts.length > 0 && (
              <div className="rate-chips full">
                {data.contacts.map((c) => <button type="button" key={c.email} className="chip-btn" onClick={() => addTo(c.email)}>+ {c.name}</button>)}
              </div>
            )}
            <Field label="Cc" hint="(optional)" full><input value={v.cc} onChange={set('cc')} /></Field>
            <Field label="Subject" full><input value={v.subject} onChange={set('subject')} required maxLength={200} /></Field>
            <Field label="Message" full><textarea rows={8} value={v.message} onChange={set('message')} /></Field>
            {data.has_document && (
              <label className="check full"><input type="checkbox" checked={v.include} onChange={(e) => setV((o) => ({ ...o, include: e.target.checked }))} />
                Include the {kind === 'po' ? 'purchase order' : kind} in the email</label>
            )}
            {data.files.length > 0 && (
              <fieldset className="full attach-list">
                <legend>Attach files</legend>
                {data.files.map((f) => (
                  <label key={f.id} className="check">
                    <input type="checkbox" checked={v.attach.includes(f.id)}
                      onChange={(e) => setV((o) => ({ ...o, attach: e.target.checked ? [...o.attach, f.id] : o.attach.filter((x) => x !== f.id) }))} />
                    {f.title} <small className="muted">{f.doc_type ? f.doc_type + ' · ' : ''}{fileSize(f.size)}</small>
                  </label>
                ))}
              </fieldset>
            )}
          </div>
          {kind === 'quote' && <p className="muted small">Sending a draft quote marks it Sent.</p>}
          {err && <p className="form-error" role="alert">{err}</p>}
          <div className="actions">
            <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
            <button className="btn" disabled={busy}>{busy ? 'Sending…' : 'Send'}</button>
          </div>
        </form>
      )}
    </Modal>
  );
}

/** Emails sent about a record (or all, for the Settings log). */
export function EmailLog({ query = '', title = 'Emails sent' }) {
  const { data, error, reload } = useLoad('emails' + (query ? '?' + query : ''));
  return (
    <section className="card">
      <div className="card-head"><h2>{title}</h2><button className="link" onClick={reload}>Refresh</button></div>
      {!data ? <Loading error={error} onRetry={reload} /> : data.length === 0 ? <p className="muted">No emails yet.</p> : (
        <div className="scroll">
          <table>
            <thead><tr><th>When</th><th>To</th><th>Subject</th><th>By</th><th>Status</th></tr></thead>
            <tbody>
              {data.map((e) => (
                <tr key={e.id}>
                  <td data-l="When">{date(e.created_at)} <small className="muted">{e.created_at.slice(11, 16)}</small></td>
                  <td data-l="To">{e.to_addr}{e.cc_addr && <small className="block muted">Cc {e.cc_addr}</small>}</td>
                  <td data-l="Subject">{e.subject}{+e.attachments > 0 && <small className="muted"> · {e.attachments} file{+e.attachments === 1 ? '' : 's'}</small>}</td>
                  <td data-l="By">{e.sent_by_name || '—'}</td>
                  <td data-l="Status">{e.status === 'sent' ? <span className="badge st-accepted">Sent</span>
                    : <><span className="badge act-overdue">Failed</span><small className="block muted">{e.error}</small></>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
