import React, { useState } from 'react';
import { api } from '../api.js';
import { LOOKUP_KINDS } from '../format.js';
import { Confirm, Loading, useLoad, useToast } from '../ui.jsx';

/** Admin page: the choices offered in the lead form (sources, company types, industries, classes). */
export default function Lists() {
  const { data, error, reload } = useLoad('lookups');
  if (!data) return <Loading error={error} onRetry={reload} />;
  return (
    <>
      <header className="page-head">
        <div>
          <h1>Lead lists</h1>
          <p className="muted">The choices offered when adding or editing a lead or client.</p>
        </div>
      </header>
      <div className="lists-grid">
        {LOOKUP_KINDS.map((k) => <ListCard key={k.id} kind={k} items={data[k.id] || []} reload={reload} />)}
      </div>
    </>
  );
}

function ListCard({ kind, items, reload }) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [editing, setEditing] = useState(null); // { id, name }
  const [deleting, setDeleting] = useState(null);

  async function add(e) {
    e.preventDefault();
    try { await api('lookups', { method: 'POST', body: { kind: kind.id, name } }); setName(''); reload(); }
    catch (err) { toast(err.message, 'bad'); }
  }
  async function rename(e) {
    e.preventDefault();
    try { await api('lookups/' + editing.id, { method: 'PATCH', body: { name: editing.name } }); setEditing(null); reload(); }
    catch (err) { toast(err.message, 'bad'); }
  }

  return (
    <section className="card">
      <h2>{kind.label}</h2>
      {items.length === 0 ? <p className="muted">Nothing yet.</p> : (
        <ul className="lookup-list">
          {items.map((it) => (
            <li key={it.id}>
              {editing?.id === it.id ? (
                <form onSubmit={rename} className="inline-form">
                  <input aria-label={'New name for ' + it.name} value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} maxLength={100} required autoFocus />
                  <button className="btn small">Save</button>
                  <button type="button" className="link" onClick={() => setEditing(null)}>Cancel</button>
                </form>
              ) : (<>
                <span>{it.name} {it.used > 0 && <small className="muted">· {it.used} compan{it.used === 1 ? 'y' : 'ies'}</small>}</span>
                <span className="row-actions">
                  <button className="link" onClick={() => setEditing({ id: it.id, name: it.name })}>Rename</button>
                  <button className="link danger-text" onClick={() => setDeleting(it)}>Delete</button>
                </span>
              </>)}
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={add} className="inline-form add">
        <input aria-label={'Add to ' + kind.label} placeholder={'New ' + kind.one.toLowerCase()} value={name} onChange={(e) => setName(e.target.value)} maxLength={100} required />
        <button className="btn small">Add</button>
      </form>
      {deleting && <Confirm title={`Delete “${deleting.name}”?`}
        text={deleting.used ? `${deleting.used} lead${deleting.used === 1 ? '' : 's'} or client${deleting.used === 1 ? '' : 's'} use it. Their ${kind.one.toLowerCase()} will become empty; nothing else changes.` : 'Nobody uses it yet.'}
        onClose={() => setDeleting(null)} onConfirm={async () => { await api('lookups/' + deleting.id, { method: 'DELETE' }); reload(); }} />}
    </section>
  );
}
