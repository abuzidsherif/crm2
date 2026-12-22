import React, { useState } from 'react';
import { api } from '../api.js';
import { LOOKUP_KINDS, REFERENCE_KINDS, applyLists } from '../format.js';
import { useSession, can } from '../session.js';
import { Departments } from './HR.jsx';
import { Confirm, Field, FormModal, Loading, useLoad, useToast } from '../ui.jsx';

/** Admin page: the choices offered in the lead form (sources, company types, industries, classes). */
export default function Lists() {
  const { user } = useSession();
  const { data, error, reload: load } = useLoad('lookups');
  const reload = async () => { await load(); };
  React.useEffect(() => { if (data) applyLists(data); }, [data]);
  if (!data) return <Loading error={error} onRetry={reload} />;
  return (
    <>
      <header className="page-head">
        <div>
          <h1>Lists</h1>
          <p className="muted">The choices offered in the lead, quote, project and task forms. Company details and connections are under Settings.</p>
        </div>
      </header>
      <div className="lists-grid">
        {LOOKUP_KINDS.map((k) => <ListCard key={k.id} kind={k} items={data[k.id] || []} reload={reload} />)}
      </div>
      <h2 className="section-title">Reference lists</h2>
      <p className="muted">Suggestions and choices used across the CRM: services and their default unit, languages, currencies, countries and so on. Records keep what they were saved with, so renaming or removing an entry only changes what forms offer from now on.</p>
      <div className="lists-grid">
        {REFERENCE_KINDS.map((k) => <ListCard key={k.id} kind={k} items={data[k.id] || []} reload={reload} reference />)}
        {can(user, 'hr') && <Departments />}
      </div>
      <TmSchemes />
      <Productivity />
    </>
  );
}

function ListCard({ kind, items, reload, reference }) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [extra, setExtra] = useState('');
  const [filter, setFilter] = useState('');
  const shown = items.length > 12 && filter ? items.filter((it) => (it.name + ' ' + (it.extra || '')).toLowerCase().includes(filter.toLowerCase())) : items;
  const [editing, setEditing] = useState(null); // { id, name }
  const [deleting, setDeleting] = useState(null);

  async function add(e) {
    e.preventDefault();
    try { await api('lookups', { method: 'POST', body: { kind: kind.id, name, extra } }); setName(''); setExtra(''); reload(); }
    catch (err) { toast(err.message, 'bad'); }
  }
  async function rename(e) {
    e.preventDefault();
    try { await api('lookups/' + editing.id, { method: 'PATCH', body: kind.extra ? { name: editing.name, extra: editing.extra ?? '' } : { name: editing.name } }); setEditing(null); reload(); }
    catch (err) { toast(err.message, 'bad'); }
  }

  return (
    <section className="card">
      <div className="card-head"><h2>{kind.label}</h2>{items.length > 0 && <small className="muted">{items.length}</small>}</div>
      {items.length > 12 && <input type="search" className="list-filter" aria-label={'Find in ' + kind.label} placeholder="Find…" value={filter} onChange={(e) => setFilter(e.target.value)} />}
      {items.length === 0 ? <p className="muted">Nothing yet.</p> : (
        <ul className={'lookup-list' + (items.length > 12 ? ' long' : '')}>
          {shown.map((it) => (
            <li key={it.id}>
              {editing?.id === it.id ? (
                <form onSubmit={rename} className="inline-form">
                  <input aria-label={'New name for ' + it.name} value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} maxLength={120} required autoFocus />
                  {kind.extra && <input className="extra" aria-label={kind.extra} placeholder={kind.extra} value={editing.extra ?? ''} onChange={(e) => setEditing({ ...editing, extra: e.target.value })} maxLength={kind.id === 'currency' ? 3 : 60} required={kind.extraRequired} />}
                  <button className="btn small">Save</button>
                  <button type="button" className="link" onClick={() => setEditing(null)}>Cancel</button>
                </form>
              ) : (<>
                <span>{it.name}{kind.extra && it.extra && <small className="muted"> · {it.extra}</small>} {it.used > 0 && <small className="muted">· {it.used} compan{it.used === 1 ? 'y' : 'ies'}</small>}</span>
                <span className="row-actions">
                  <button className="link" onClick={() => setEditing({ id: it.id, name: it.name, extra: it.extra })}>{kind.extra ? 'Edit' : 'Rename'}</button>
                  <button className="link danger-text" onClick={() => setDeleting(it)}>Delete</button>
                </span>
              </>)}
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={add} className="inline-form add">
        <input aria-label={'Add to ' + kind.label} placeholder={'New ' + kind.one.toLowerCase()} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required />
        {kind.extra && <input className="extra" aria-label={kind.extra + ' for the new entry'} placeholder={kind.extra} value={extra} onChange={(e) => setExtra(e.target.value)} maxLength={kind.id === 'currency' ? 3 : 60} required={kind.extraRequired} />}
        <button className="btn small">Add</button>
      </form>
      {deleting && <Confirm title={`Delete “${deleting.name}”?`}
        text={reference ? 'Records that already use it keep it. It just won’t be offered in forms any more.' : deleting.used ? `${deleting.used} lead${deleting.used === 1 ? '' : 's'} or client${deleting.used === 1 ? '' : 's'} use it. Their ${kind.one.toLowerCase()} will become empty; nothing else changes.` : 'Nobody uses it yet.'}
        onClose={() => setDeleting(null)} onConfirm={async () => { await api('lookups/' + deleting.id, { method: 'DELETE' }); reload(); }} />}
    </section>
  );
}

/** TM analysis schemes: named sets of match bands with the percentage paid for each. */
function TmSchemes() {
  const { data, error, reload } = useLoad('tm-schemes');
  const [edit, setEdit] = useState(null); // scheme or {} for new
  const [del, setDel] = useState(null);
  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2>TM analysis schemes</h2>
          <p className="muted small">The match bands and pay percentages used in a project's TM analysis.</p>
        </div>
        <button className="btn small" onClick={() => setEdit({})}>New scheme</button>
      </div>
      {!data ? <Loading error={error} onRetry={reload} /> : data.length === 0 ? <p className="muted">No schemes yet.</p> : (
        <div className="scheme-grid">
          {data.map((sc) => (
            <div className="tm-card" key={sc.id}>
              <div className="tm-head">
                <b>{sc.name}</b>
                <span className="row-actions">
                  <button className="link" onClick={() => setEdit(sc)}>Edit</button>
                  <button className="link danger-text" onClick={() => setDel(sc)}>Delete</button>
                </span>
              </div>
              <ul className="band-list">{sc.bands.map((b) => <li key={b.label}><span>{b.label}</span><b>{Number(b.percent)}%</b></li>)}</ul>
            </div>
          ))}
        </div>
      )}
      {edit && <SchemeForm scheme={edit.id ? edit : null} onClose={() => setEdit(null)} onSaved={reload} />}
      {del && <Confirm title={`Delete “${del.name}”?`} text="Analyses already saved on projects keep their numbers."
        onClose={() => setDel(null)} onConfirm={async () => { await api('tm-schemes/' + del.id, { method: 'DELETE' }); reload(); }} />}
    </section>
  );
}

const DEFAULT_BANDS = ['Context match / 101%', 'Repetitions', '100%', '95-99%', '85-94%', '75-84%', '50-74%', 'No match'];

function SchemeForm({ scheme, onClose, onSaved }) {
  const initial = { name: scheme?.name ?? '', bands: scheme ? scheme.bands.map((b) => ({ label: b.label, percent: String(Number(b.percent)) }))
    : DEFAULT_BANDS.map((label) => ({ label, percent: '100' })) };
  return (
    <FormModal
      title={scheme ? 'Edit scheme' : 'New scheme'}
      initial={initial}
      submitLabel={scheme ? 'Save changes' : 'Add scheme'}
      onClose={onClose}
      onSubmit={async (v) => {
        if (scheme) await api('tm-schemes/' + scheme.id, { method: 'PATCH', body: v });
        else await api('tm-schemes', { method: 'POST', body: v });
        onSaved();
      }}
    >
      {(v, set, setV) => {
        const setBand = (i, k) => (e) => setV((o) => ({ ...o, bands: o.bands.map((b, j) => (j === i ? { ...b, [k]: e.target.value } : b)) }));
        return (<>
          <Field label="Name" full><input value={v.name} onChange={set('name')} required maxLength={100} placeholder="e.g. Lumen CRO rates" /></Field>
          <div className="field full">
            <span>Match bands <small>(% of the full rate paid)</small></span>
            {v.bands.map((b, i) => (
              <div className="band-row" key={i}>
                <input aria-label={'Band name ' + (i + 1)} value={b.label} onChange={setBand(i, 'label')} maxLength={40} required />
                <input aria-label={'Percentage for ' + (b.label || 'band ' + (i + 1))} inputMode="decimal" value={b.percent} onChange={setBand(i, 'percent')} required />
                <span aria-hidden="true">%</span>
                <button type="button" className="x" aria-label={'Remove band ' + (i + 1)} onClick={() => setV((o) => ({ ...o, bands: o.bands.filter((_, j) => j !== i) }))}>×</button>
              </div>
            ))}
            <button type="button" className="btn ghost small" onClick={() => setV((o) => ({ ...o, bands: [...o.bands, { label: '', percent: '100' }] }))}>Add band</button>
          </div>
        </>);
      }}
    </FormModal>
  );
}

/** Words per hour for each service, compared with translation (250). Used to weight in-house work. */
function Productivity() {
  const { data, error, reload } = useLoad('productivity');
  const toast = useToast();
  const [row, setRow] = useState({ service: '', words_per_hour: '' });
  const [editing, setEditing] = useState(null);
  const [del, setDel] = useState(null);
  async function save(e, id, v) {
    e.preventDefault();
    try {
      await api(id ? 'productivity/' + id : 'productivity', { method: id ? 'PATCH' : 'POST', body: v });
      id ? setEditing(null) : setRow({ service: '', words_per_hour: '' });
      reload();
    } catch (err) { toast(err.message, 'bad'); }
  }
  return (
    <section className="card">
      <h2>Productivity</h2>
      <p className="muted small">Words per hour for each service. In-house work is converted to translation-equivalent words: words ÷ words per hour × 250, and hours × 250. Translation is 250 words per hour.</p>
      {!data ? <Loading error={error} onRetry={reload} /> : (
        <ul className="lookup-list">
          {data.map((p) => (
            <li key={p.id}>
              {editing?.id === p.id ? (
                <form className="inline-form" onSubmit={(e) => save(e, p.id, editing)}>
                  <input aria-label="Service" value={editing.service} onChange={(e) => setEditing({ ...editing, service: e.target.value })} required maxLength={80} />
                  <input aria-label="Words per hour" className="num-input" inputMode="decimal" value={editing.words_per_hour} onChange={(e) => setEditing({ ...editing, words_per_hour: e.target.value })} required />
                  <button className="btn small">Save</button>
                  <button type="button" className="link" onClick={() => setEditing(null)}>Cancel</button>
                </form>
              ) : (<>
                <span>{p.service} <small className="muted">· {Number(p.words_per_hour)} words/hour · 1,000 words = {Math.round(1000 / p.words_per_hour * 250).toLocaleString()} weighted</small></span>
                <span className="row-actions">
                  <button className="link" onClick={() => setEditing({ id: p.id, service: p.service, words_per_hour: String(Number(p.words_per_hour)) })}>Edit</button>
                  <button className="link danger-text" onClick={() => setDel(p)}>Delete</button>
                </span>
              </>)}
            </li>
          ))}
        </ul>
      )}
      <form className="inline-form add" onSubmit={(e) => save(e, null, row)}>
        <input aria-label="New service" placeholder="Service, e.g. Editing" value={row.service} onChange={(e) => setRow({ ...row, service: e.target.value })} required maxLength={80} />
        <input aria-label="Words per hour" className="num-input" placeholder="Words/hour" inputMode="decimal" value={row.words_per_hour} onChange={(e) => setRow({ ...row, words_per_hour: e.target.value })} required />
        <button className="btn small">Add</button>
      </form>
      {del && <Confirm title={`Delete ${del.service}?`} text="In-house lines for this service will be weighted like translation from now on. Saved lines keep their numbers."
        onClose={() => setDel(null)} onConfirm={async () => { await api('productivity/' + del.id, { method: 'DELETE' }); reload(); }} />}
    </section>
  );
}
