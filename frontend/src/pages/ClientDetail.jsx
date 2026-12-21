import React, { useState } from 'react';
import { api } from '../api.js';
import { STAGES, money, date, stageLabel, clientTypeLabel, websiteList, websiteLabel } from '../format.js';
import { Confirm, Loading, StageBadge, useLoad, useToast } from '../ui.jsx';
import { useSession } from '../session.js';
import { ClientForm, DealForm, ProjectForm } from '../forms.jsx';
import { ProjectTable } from './Projects.jsx';

export default function ClientDetail({ id }) {
  const { user } = useSession();
  const isAdmin = user.role === 'admin';
  const { data: c, error, reload } = useLoad('clients/' + id);
  const [modal, setModal] = useState(null); // { kind, item }
  const toast = useToast();
  const close = () => setModal(null);

  if (!c) return (
    <>
      <a className="back" href="#/clients">← All clients</a>
      <Loading error={error} onRetry={reload} />
    </>
  );

  const live = c.projects.filter((p) => p.status !== 'cancelled');
  const spent = live.reduce((a, p) => a + Number(p.total_base), 0);
  const open = c.deals.filter((d) => !['won', 'lost'].includes(d.stage));
  const openValue = open.reduce((a, d) => a + Number(d.value), 0);
  const first = live.map((p) => p.start_date || p.created_at).filter(Boolean).sort()[0] ?? null;
  const edit = c.can_edit;

  async function setStage(d, stage) {
    try {
      const r = await api('deals/' + d.id, { method: 'PATCH', body: { stage } });
      if (stage === 'won' && r.project_id) toast('Won! A project was created below.');
      reload();
    } catch (e) { toast(e.message, 'bad'); }
  }

  return (
    <>
      <a className="back" href="#/clients">← All clients</a>
      <header className="page-head">
        <div>
          <h1>{c.name} {c.client_type && <span className={'badge type-' + c.client_type}>{clientTypeLabel(c.client_type)}</span>}</h1>
          <p className="muted">{[c.company, c.country].filter(Boolean).join(' · ') || 'No company recorded'}</p>
        </div>
        {edit && (
          <div className="tools">
            <button className="btn ghost" onClick={() => setModal({ kind: 'client' })}>Edit client</button>
            {isAdmin && <button className="btn ghost danger-text" onClick={() => setModal({ kind: 'delClient' })}>Delete</button>}
          </div>
        )}
      </header>

      <section className="kpis">
        <div className="kpi accent"><span>Total project value</span><b>{money(spent)}</b><small>{live.length} project{live.length === 1 ? '' : 's'}</small></div>
        <div className="kpi"><span>Open pipeline</span><b>{money(openValue)}</b><small>{open.length} open deal{open.length === 1 ? '' : 's'}</small></div>
        <div className="kpi"><span>Average project</span><b>{live.length ? money(spent / live.length) : '—'}</b><small>{first ? 'Client since ' + date(first) : 'No projects yet'}</small></div>
        <div className="kpi contact">
          <span>Contact</span>
          {c.email ? <a href={'mailto:' + c.email}>{c.email}</a> : <small className="muted">No email</small>}
          {c.phone ? <a href={'tel:' + c.phone}>{c.phone}</a> : <small className="muted">No phone</small>}
          <small>Owner: {c.owner_name || 'Unassigned'}</small>
        </div>
      </section>

      <section className="card profile">
        <div>
          <h2>Language pairs</h2>
          {c.language_pairs.length ? (
            <ul className="chips">{c.language_pairs.map((p) => <li key={p.source + '>' + p.target}>{p.source} → {p.target}</li>)}</ul>
          ) : <p className="muted">None recorded.</p>}
        </div>
        <div>
          <h2>Websites</h2>
          {websiteList(c.websites).length ? (
            <ul className="links">{websiteList(c.websites).map((w) => (
              <li key={w}>{/^https?:\/\//i.test(w) ? <a href={w} target="_blank" rel="noopener noreferrer">{websiteLabel(w)}</a> : w}</li>
            ))}</ul>
          ) : <p className="muted">None recorded.</p>}
        </div>
      </section>

      {c.notes && <section className="card notes"><h2>Notes</h2><p>{c.notes}</p></section>}

      <section className="card">
        <div className="card-head">
          <h2>Deals</h2>
          {edit && <button className="btn small" onClick={() => setModal({ kind: 'deal' })}>Add deal</button>}
        </div>
        {c.deals.length === 0 ? <p className="muted">No deals yet.</p> : (
          <div className="scroll">
            <table className="stack">
              <thead><tr><th>Deal</th><th>Stage</th><th className="num">Value</th><th>Expected close</th><th></th></tr></thead>
              <tbody>
                {c.deals.map((d) => (
                  <tr key={d.id}>
                    <td data-l="Deal"><b>{d.title}</b>{d.notes && <small className="block muted">{d.notes}</small>}</td>
                    <td data-l="Stage">
                      {edit ? (
                        <select className={'stage-select st-' + d.stage} aria-label={'Stage of ' + d.title} value={d.stage} onChange={(e) => setStage(d, e.target.value)}>
                          {STAGES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                        </select>
                      ) : <StageBadge stage={d.stage} label={stageLabel(d.stage)} />}
                    </td>
                    <td data-l="Value" className="num">{money(d.value)}</td>
                    <td data-l="Expected close">{d.closed_at ? <span className="muted">Closed {date(d.closed_at)}</span> : date(d.expected_close)}</td>
                    <td className="row-actions">
                      {edit && <>
                        <button className="link" onClick={() => setModal({ kind: 'deal', item: d })}>Edit</button>
                        <button className="link danger-text" onClick={() => setModal({ kind: 'delDeal', item: d })}>Delete</button>
                      </>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <div className="card-head">
          <h2>Projects</h2>
          {edit && <button className="btn small" onClick={() => setModal({ kind: 'project' })}>New project</button>}
        </div>
        {c.projects.length === 0
          ? <p className="muted">No projects yet. Won deals become projects automatically, and you can add projects by hand.</p>
          : <ProjectTable rows={c.projects} />}
      </section>

      {modal?.kind === 'client' && <ClientForm client={c} onClose={close} onSaved={reload} />}
      {modal?.kind === 'deal' && <DealForm deal={modal.item} clientId={c.id} onClose={close} onSaved={(v, old) => {
        if (v.stage === 'won' && old?.stage !== 'won') toast('Won! A project was created below.');
        reload();
      }} />}
      {modal?.kind === 'project' && <ProjectForm clientId={c.id} onClose={close} onSaved={(id) => { location.hash = '#/projects/' + id; }} />}
      {modal?.kind === 'delDeal' && <Confirm title="Delete deal?" text={`“${modal.item.title}” will be removed. A project already created from it is kept.`}
        onClose={close} onConfirm={async () => { await api('deals/' + modal.item.id, { method: 'DELETE' }); reload(); }} />}
      {modal?.kind === 'delClient' && <Confirm title={`Delete ${c.name}?`} text="This permanently deletes the client with all their deals and projects. This can't be undone."
        onClose={close} onConfirm={async () => { await api('clients/' + c.id, { method: 'DELETE' }); location.hash = '#/clients'; }} />}
    </>
  );
}
