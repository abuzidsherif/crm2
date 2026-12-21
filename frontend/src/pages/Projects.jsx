import React, { useMemo, useState } from 'react';
import { PROJECT_STATUSES, projectStatusLabel, money, date, mainCurrency } from '../format.js';
import { Loading, useLoad } from '../ui.jsx';
import { useSession, allow } from '../session.js';
import { ProjectForm } from '../forms.jsx';
import { ExportButton } from '../csv.jsx';

export function ProjectStatus({ p }) {
  return p.overdue
    ? <span className="badge ps-overdue">Overdue</span>
    : <span className={'badge ps-' + p.status}>{projectStatusLabel(p.status)}</span>;
}

/** Project rows, shared by this page and the client page. */
export function ProjectTable({ rows, showClient }) {
  return (
    <div className="scroll">
      <table className="stack clickable">
        <thead>
          <tr>
            <th>Project #</th>
            {showClient && <th>Client</th>}
            <th>Name / PO</th>
            <th>Language pairs</th>
            <th>Status</th>
            <th>Due</th>
            <th className="num">Total</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.id} onClick={() => (location.hash = '#/projects/' + p.id)}>
              <td data-l="Project #"><a href={'#/projects/' + p.id} onClick={(e) => e.stopPropagation()}><b>#{p.project_no}</b></a></td>
              {showClient && <td data-l="Client">{p.client_name}</td>}
              <td data-l="Name / PO">{p.title || <span className="muted">—</span>}{p.purchase_order && <small className="block muted">PO {p.purchase_order}</small>}</td>
              <td data-l="Language pairs" className="pairs-cell">{p.pairs || <span className="muted">—</span>}</td>
              <td data-l="Status"><ProjectStatus p={p} /></td>
              <td data-l="Due">{p.due_date ? date(p.due_date) : <span className="muted">—</span>}</td>
              <td data-l="Total" className="num">
                <b>{money(p.total, false, p.currency)}</b>
                {p.currency !== mainCurrency() && <small className="block muted">{money(p.total_base)}</small>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function Projects() {
  const { user, salesSeeAll } = useSession();
  const { data, error, reload } = useLoad('projects');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('open');
  const [adding, setAdding] = useState(false);

  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    return (data || [])
      .filter((p) => status === 'all' ? true
        : status === 'open' ? ['new', 'in_progress', 'on_hold'].includes(p.status)
        : status === 'overdue' ? p.overdue
        : p.status === status)
      .filter((p) => !s || [String(p.project_no), p.title, p.purchase_order, p.client_name, p.client_company, p.pairs, p.manager_name, p.industry]
        .some((x) => x && String(x).toLowerCase().includes(s)));
  }, [data, search, status]);

  if (!data) return <Loading error={error} onRetry={reload} />;
  const overdue = data.filter((p) => p.overdue).length;

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Projects</h1>
          <p className="muted">
            {data.length} project{data.length === 1 ? '' : 's'}{user.role === 'admin' || salesSeeAll ? '' : ' for your clients'}
            {overdue > 0 && <> · <button className="link late" onClick={() => setStatus('overdue')}>{overdue} overdue</button></>}
          </p>
        </div>
        <div className="tools">
          <input type="search" placeholder="Search #, PO, client, language" aria-label="Search projects" value={search} onChange={(e) => setSearch(e.target.value)} />
          <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="open">Open projects</option>
            <option value="overdue">Overdue</option>
            <option value="all">All projects</option>
            {PROJECT_STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
          <ExportButton mod="projects" name="projects" rows={rows} columns={[
            ['Project #', (p) => p.project_no], ['Title', (p) => p.title], ['Client', (p) => p.client_name], ['Contact', (p) => p.contact_name || p.client_contact],
            ['PO', (p) => p.purchase_order], ['Status', (p) => (p.overdue ? 'Overdue' : projectStatusLabel(p.status))], ['Manager', (p) => p.manager_name],
            ['Language pairs', (p) => p.pairs], ['Start', (p) => p.start_date], ['Due', (p) => [p.due_date, p.due_time && p.due_time.slice(0, 5)].filter(Boolean).join(' ')],
            ['Currency', (p) => p.currency], ['Total', (p) => p.total], ['Total in main currency', (p) => p.total_base],
            ['Tasks done', (p) => `${p.tasks_done}/${p.task_count}`], ['Invoice', (p) => p.invoice_no]]} />
          {allow(user, 'projects', 'create') && <button className="btn" onClick={() => setAdding(true)}>New project</button>}
        </div>
      </header>

      {data.length === 0 ? (
        <div className="card empty">
          <h2>No projects yet</h2>
          <p className="muted">Log each project you receive from a client, with its services and instructions.</p>
          <button className="btn" onClick={() => setAdding(true)}>Add a project</button>
        </div>
      ) : (
        <section className="card flush">
          <ProjectTable rows={rows} showClient />
          {rows.length === 0 && <p className="empty muted">No projects match these filters.</p>}
        </section>
      )}

      {adding && <ProjectForm onClose={() => setAdding(false)} onSaved={(id) => { location.hash = '#/projects/' + id; }} />}
    </>
  );
}
