import React, { useMemo, useState } from 'react';
import { money, date, CLIENT_TYPES, clientTypeLabel } from '../format.js';
import { Loading, useLoad } from '../ui.jsx';
import { useSession } from '../session.js';
import { ClientForm } from '../forms.jsx';

const SORTS = {
  name: { label: 'Name', fn: (a, b) => a.name.localeCompare(b.name) },
  spent: { label: 'Project value', fn: (a, b) => b.total_value - a.total_value },
  recent: { label: 'Latest project', fn: (a, b) => String(b.last_project || '').localeCompare(String(a.last_project || '')) },
  open: { label: 'Open pipeline', fn: (a, b) => b.open_value - a.open_value },
};

export default function Clients() {
  const { user, salesSeeAll } = useSession();
  const isAdmin = user.role === 'admin';
  const { data, error, reload } = useLoad('clients');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('name');
  const [type, setType] = useState('');
  const [adding, setAdding] = useState(false);

  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    return (data || [])
      .map((c) => ({ ...c, total_value: Number(c.total_value), open_value: Number(c.open_value) }))
      .filter((c) => !type || (type === 'none' ? !c.client_type : c.client_type === type))
      .filter((c) => !s || [c.name, c.company, c.email, c.owner_name, c.country, c.websites,
        ...c.language_pairs.flatMap((p) => [p.source, p.target])].some((x) => x && x.toLowerCase().includes(s)))
      .sort(SORTS[sort].fn);
  }, [data, search, sort, type]);

  if (!data) return <Loading error={error} onRetry={reload} />;
  const showOwner = isAdmin || salesSeeAll;

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Clients</h1>
          <p className="muted">{data.length} client{data.length === 1 ? '' : 's'}{isAdmin || salesSeeAll ? '' : ' assigned to you'}</p>
        </div>
        <div className="tools">
          <input type="search" placeholder="Search name, language, website" aria-label="Search clients" value={search} onChange={(e) => setSearch(e.target.value)} />
          <select aria-label="Client type" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">All types</option>
            {CLIENT_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            <option value="none">Type not set</option>
          </select>
          <select aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value)}>
            {Object.entries(SORTS).map(([k, s]) => <option key={k} value={k}>Sort: {s.label}</option>)}
          </select>
          <button className="btn" onClick={() => setAdding(true)}>New client</button>
        </div>
      </header>

      {data.length === 0 ? (
        <div className="card empty">
          <h2>No clients yet</h2>
          <p className="muted">Add your first client, then create deals for them in the pipeline.</p>
          <button className="btn" onClick={() => setAdding(true)}>Add a client</button>
        </div>
      ) : (
        <section className="card flush">
          <div className="scroll">
            <table className="stack clickable">
              <thead>
                <tr>
                  <th>Client</th>
                  <th>Type</th>
                  <th>Language pairs</th>
                  {showOwner && <th>Owner</th>}
                  <th className="num">Open pipeline</th>
                  <th className="num">Project value</th>
                  <th>Latest project</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.id} onClick={() => (location.hash = '#/clients/' + c.id)}>
                    <td data-l="Client"><a href={'#/clients/' + c.id} onClick={(e) => e.stopPropagation()}><b>{c.name}</b></a><small className="block muted">{c.company || c.email || '—'}</small></td>
                    <td data-l="Type">{c.client_type ? <span className={'badge type-' + c.client_type}>{clientTypeLabel(c.client_type)}</span> : <span className="muted">—</span>}</td>
                    <td data-l="Language pairs" className="pairs-cell">{c.language_pairs.length
                      ? <>{c.language_pairs.slice(0, 2).map((p) => `${p.source} → ${p.target}`).join(', ')}{c.language_pairs.length > 2 && <small className="muted"> +{c.language_pairs.length - 2} more</small>}</>
                      : <span className="muted">—</span>}</td>
                    {showOwner && <td data-l="Owner">{c.owner_name || <span className="muted">Unassigned</span>}</td>}
                    <td data-l="Open pipeline" className="num">{c.open_deals ? <>{money(c.open_value)} <small className="muted">({c.open_deals})</small></> : <span className="muted">—</span>}</td>
                    <td data-l="Project value" className="num"><b>{money(c.total_value)}</b> <small className="muted">({c.projects})</small></td>
                    <td data-l="Latest project">{c.last_project ? date(c.last_project) : <span className="muted">None</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length === 0 && <p className="empty muted">No clients match these filters.</p>}
        </section>
      )}

      {adding && <ClientForm onClose={() => setAdding(false)} onSaved={(id) => { location.hash = '#/clients/' + id; }} />}
    </>
  );
}
