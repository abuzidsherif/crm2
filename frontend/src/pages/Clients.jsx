import React, { useMemo, useState } from 'react';
import { money, CLIENT_TYPES, clientTypeLabel, LEAD_STATUSES, leadStatusLabel, lookupName } from '../format.js';
import { Loading, useLoad } from '../ui.jsx';
import { useSession, allow } from '../session.js';
import { ClientForm, useLookups } from '../forms.jsx';
import { ExportButton } from '../csv.jsx';

const SORTS = {
  name: { label: 'Name', fn: (a, b) => a.name.localeCompare(b.name) },
  spent: { label: 'Project value', fn: (a, b) => b.total_value - a.total_value },
  recent: { label: 'Latest project', fn: (a, b) => String(b.last_project || '').localeCompare(String(a.last_project || '')) },
  open: { label: 'Open quotes', fn: (a, b) => b.open_value - a.open_value },
};

export default function Clients() {
  const { user, salesSeeAll } = useSession();
  const isAdmin = user.role === 'admin';
  const { data, error, reload } = useLoad('clients');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('name');
  const [type, setType] = useState('');
  const [view, setView] = useState(() => sessionStorage.getItem('crm.clientsView') || 'all');
  const [status, setStatus] = useState('');
  const [source, setSource] = useState('');
  const [adding, setAdding] = useState(null); // 'lead' | 'client'
  const lookups = useLookups();
  const pickView = (v) => { setView(v); setStatus(''); sessionStorage.setItem('crm.clientsView', v); };

  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    return (data || [])
      .map((c) => ({ ...c, total_value: Number(c.total_value), open_value: Number(c.open_value) }))
      .filter((c) => view === 'all' || (view === 'leads') === (c.lead_status !== 'converted'))
      .filter((c) => !status || c.lead_status === status)
      .filter((c) => !source || String(c.lead_source_id ?? '') === source)
      .filter((c) => !type || (type === 'none' ? !c.client_type : c.client_type === type))
      .filter((c) => !s || [c.name, c.company, c.email, c.owner_name, c.country, c.websites, ...c.services,
        ...c.language_pairs.flatMap((p) => [p.source, p.target])].some((x) => x && x.toLowerCase().includes(s)))
      .sort(SORTS[sort].fn);
  }, [data, search, sort, type, view, status, source]);

  if (!data) return <Loading error={error} onRetry={reload} />;
  const showOwner = isAdmin || salesSeeAll;
  const leads = data.filter((c) => c.lead_status !== 'converted').length;
  const counts = { all: data.length, leads, clients: data.length - leads };

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Clients & leads</h1>
          <p className="muted">{counts.clients} client{counts.clients === 1 ? '' : 's'} and {leads} lead{leads === 1 ? '' : 's'}{isAdmin || salesSeeAll ? '' : ' assigned to you'}</p>
        </div>
        <div className="tools">
          <input type="search" placeholder="Search name, language, service" aria-label="Search clients" value={search} onChange={(e) => setSearch(e.target.value)} />
          <select aria-label="Lead status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>
            {LEAD_STATUSES.filter((st) => view === 'all' || (view === 'leads') === (st.id !== 'converted'))
              .map((st) => <option key={st.id} value={st.id}>{st.label}</option>)}
          </select>
          <select aria-label="Lead source" value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="">All sources</option>
            {(lookups?.lead_source || []).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
          <select aria-label="Client type" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">All types</option>
            {CLIENT_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            <option value="none">Type not set</option>
          </select>
          <select aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value)}>
            {Object.entries(SORTS).map(([k, s]) => <option key={k} value={k}>Sort: {s.label}</option>)}
          </select>
          <ExportButton mod="clients" name="clients-and-leads" rows={rows} columns={[
            ['Name', (r) => r.name], ['Company', (r) => r.company], ['Lead / client', (r) => (r.lead_status === 'converted' ? 'Client' : 'Lead: ' + leadStatusLabel(r.lead_status))],
            ['Type', (r) => clientTypeLabel(r.client_type)], ['Lead source', (r) => lookupName(lookups, 'lead_source', r.lead_source_id)],
            ['Industry', (r) => lookupName(lookups, 'industry', r.industry_id)], ['Email', (r) => r.email], ['Phone', (r) => r.phone],
            ['Country', (r) => r.country], ['Region', (r) => r.region], ['Websites', (r) => (r.websites || '').replace(/\n/g, '; ')],
            ['Language pairs', (r) => (r.language_pairs || []).map((p) => p.source + ' → ' + p.target).join('; ')], ['Services', (r) => (r.services || []).join('; ')],
            ['Salesperson', (r) => r.owner_name], ['Open quotes', (r) => r.open_quotes], ['Open quote value', (r) => r.open_value],
            ['Projects', (r) => r.projects], ['Project value', (r) => r.total_value], ['Last project', (r) => r.last_project], ['Added', (r) => r.created_at]]} />
          {allow(user, 'clients', 'create') && <>
            <button className="btn ghost" onClick={() => setAdding('client')}>New client</button>
            <button className="btn" onClick={() => setAdding('lead')}>New lead</button>
          </>}
        </div>
      </header>

      <div className="tabs" role="tablist" aria-label="Show">
        {[['all', 'All'], ['leads', 'Leads'], ['clients', 'Clients']].map(([k, l]) => (
          <button key={k} role="tab" aria-selected={view === k} className={view === k ? 'on' : ''} onClick={() => pickView(k)}>
            {l} <small>{counts[k]}</small>
          </button>
        ))}
      </div>

      {data.length === 0 ? (
        <div className="card empty">
          <h2>No clients or leads yet</h2>
          <p className="muted">Add a lead you're talking to, or an existing client.</p>
          <button className="btn" onClick={() => setAdding('lead')}>Add a lead</button>
        </div>
      ) : (
        <section className="card flush">
          <div className="scroll">
            <table className="stack clickable">
              <thead>
                <tr>
                  <th>Company</th>
                  <th>Status</th>
                  <th>Lead source</th>
                  <th>Services</th>
                  {showOwner && <th>Owner</th>}
                  <th className="num">Open quotes</th>
                  <th className="num">Project value</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.id} onClick={() => (location.hash = '#/clients/' + c.id)}>
                    <td data-l="Company"><a href={'#/clients/' + c.id} onClick={(e) => e.stopPropagation()}><b>{c.name}</b></a>
                      {c.client_type && <span className={'badge small-badge type-' + c.client_type}>{clientTypeLabel(c.client_type)}</span>}
                      <small className="block muted">{c.company || c.email || '—'}</small></td>
                    <td data-l="Status"><span className={'badge lead-' + c.lead_status}>{leadStatusLabel(c.lead_status)}</span></td>
                    <td data-l="Lead source">{lookupName(lookups, 'lead_source', c.lead_source_id) || <span className="muted">—</span>}</td>
                    <td data-l="Services" className="pairs-cell">{c.services.length > 0 && <small className="block">{c.services.join(', ')}</small>}{c.language_pairs.length
                      ? <>{c.language_pairs.slice(0, 2).map((p) => `${p.source} → ${p.target}`).join(', ')}{c.language_pairs.length > 2 && <small className="muted"> +{c.language_pairs.length - 2} more</small>}</>
                      : <span className="muted">—</span>}</td>
                    {showOwner && <td data-l="Owner">{c.owner_name || <span className="muted">Unassigned</span>}</td>}
                    <td data-l="Open quotes" className="num">{c.open_quotes ? <>{money(c.open_value)} <small className="muted">({c.open_quotes})</small></> : <span className="muted">—</span>}</td>
                    <td data-l="Project value" className="num"><b>{money(c.total_value)}</b> <small className="muted">({c.projects})</small></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length === 0 && <p className="empty muted">Nothing matches these filters.</p>}
        </section>
      )}

      {adding && <ClientForm lead={adding === 'lead'} onClose={() => setAdding(null)} onSaved={(id) => { location.hash = '#/clients/' + id; }} />}
    </>
  );
}
