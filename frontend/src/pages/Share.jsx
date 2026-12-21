import React, { useState } from 'react';
import { api } from '../api.js';
import { useSession } from '../session.js';
import { Confirm, Loading, Modal, useLoad, useToast } from '../ui.jsx';

/*
 * Share one record (client, quote, project, task, case or invoice) with named team members,
 * who can then view it, or view and edit it, even when their role would not show it.
 */
export function ShareButton({ type, id, label = 'Share' }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn ghost" onClick={() => setOpen(true)}>{label}</button>
      {open && <ShareModal type={type} id={id} onClose={() => setOpen(false)} />}
    </>
  );
}

const WHAT = { client: 'client', quote: 'quote', project: 'project', task: 'task', case: 'case', invoice: 'invoice' };

function ShareModal({ type, id, onClose }) {
  const { user } = useSession();
  const { data, error, reload } = useLoad(`shares?type=${type}&id=${id}`, [type, id]);
  const { data: users } = useLoad('users');
  const [who, setWho] = useState('');
  const [level, setLevel] = useState('view');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [del, setDel] = useState(null);
  const toast = useToast();
  const shared = new Set((data || []).map((s) => +s.user_id));
  const choices = (Array.isArray(users) ? users : []).filter((u) => +u.active !== 0 && +u.id !== user.id && !shared.has(+u.id));
  const add = async (e) => {
    e.preventDefault();
    if (!who) return;
    setBusy(true); setErr('');
    try {
      await api('shares', { method: 'POST', body: { type, id, user_id: +who, level } });
      toast('Shared. They have been told.');
      setWho(''); reload();
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  const change = async (s, lv) => {
    try { await api('shares', { method: 'POST', body: { type, id, user_id: +s.user_id, level: lv } }); reload(); } catch (x) { setErr(x.message); }
  };
  return (
    <Modal title={'Share this ' + WHAT[type]} onClose={onClose}>
      <p className="muted small">People you share with can open this {WHAT[type]} even if their role would not show it to them.
        {type === 'client' && ' Sharing a client also shares its quotes and projects.'}</p>
      <form className="share-add" onSubmit={add}>
        <select aria-label="Team member" value={who} onChange={(e) => setWho(e.target.value)} required>
          <option value="">Choose a team member…</option>
          {choices.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </select>
        <select aria-label="Access" value={level} onChange={(e) => setLevel(e.target.value)}>
          <option value="view">Can view</option>
          <option value="edit">Can edit</option>
        </select>
        <button className="btn" disabled={busy || !who}>Share</button>
      </form>
      {err && <p className="error" role="alert">{err}</p>}
      {!data ? <Loading error={error} onRetry={reload} /> : data.length === 0 ? <p className="muted">Not shared with anyone yet.</p> : (
        <ul className="share-list">
          {data.map((s) => (
            <li key={s.id}>
              <div><b>{s.name}</b><small className="block muted">{s.email}{s.shared_by_name ? ' · shared by ' + s.shared_by_name : ''}</small></div>
              <select aria-label={'Access for ' + s.name} value={s.level} onChange={(e) => change(s, e.target.value)}>
                <option value="view">Can view</option>
                <option value="edit">Can edit</option>
              </select>
              <button className="link danger-text" onClick={() => setDel(s)}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      {del && (
        <Confirm title={'Stop sharing with ' + del.name + '?'} text={`They keep any access their role gives them.`} action="Stop sharing"
          onClose={() => setDel(null)}
          onConfirm={async () => { await api('shares/' + del.id, { method: 'DELETE' }); toast('Sharing removed.'); reload(); }} />
      )}
    </Modal>
  );
}
