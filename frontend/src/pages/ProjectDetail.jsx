import React, { useState } from 'react';
import { api } from '../api.js';
import { money, date, hhmm, taskStatusLabel } from '../format.js';
import { Confirm, Loading, useLoad, useToast } from '../ui.jsx';
import { ProjectForm, TaskForm } from '../forms.jsx';
import { ProjectStatus } from './Projects.jsx';
import { TmTab, NotesTab } from './ProjectExtras.jsx';
import { useSession } from '../session.js';
import { Timeline } from './Activities.jsx';
import { Documents, EmailComposer } from './Files.jsx';
import { CasesSection } from './Cases.jsx';
import { ShareButton } from './Share.jsx';

const TABS = [
  { id: 'general', label: 'General information' },
  { id: 'services', label: 'Services' },
  { id: 'tm', label: 'TM analysis' },
  { id: 'tasks', label: 'Tasks' },
  { id: 'instructions', label: 'Instructions' },
  { id: 'notes', label: 'Notes' },
  { id: 'files', label: 'Files' },
  { id: 'cases', label: 'Cases' },
  { id: 'activity', label: 'Activity' },
];

function Info({ label, children }) {
  return <div className="info-item"><dt>{label}</dt><dd>{children || <span className="muted">—</span>}</dd></div>;
}

export default function ProjectDetail({ id }) {
  const { data: p, error, reload } = useLoad('projects/' + id);
  const [tab, setTab] = useState('general');
  const [modal, setModal] = useState(null);
  const toast = useToast();
  const { user } = useSession();

  if (!p) return (<><a className="back" href="#/projects">← All projects</a><Loading error={error} onRetry={reload} /></>);

  const foreign = p.currency !== p.main_currency;
  const num = (v, d = 2) => Number(v).toLocaleString(undefined, { maximumFractionDigits: d });

  return (
    <>
      <a className="back" href="#/projects">← All projects</a>
      <header className="page-head">
        <div>
          <h1>Project #{p.project_no}{p.title ? ' · ' + p.title : ''} <ProjectStatus p={p} /></h1>
          <p className="muted"><a href={'#/clients/' + p.client_id}>{p.client_name}</a>{p.client_company ? ' · ' + p.client_company : ''}{p.purchase_order ? ' · PO ' + p.purchase_order : ''}</p>
        </div>
        {p.can_edit && (
          <div className="tools">
            <button className="btn" onClick={() => setModal('edit')}>Edit</button>
            <ShareButton type="project" id={p.id} />
            {p.can_delete && <button className="btn ghost danger-text" onClick={() => setModal('delete')}>Delete</button>}
          </div>
        )}
      </header>

      <div className="tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>
            {t.label}{t.id === 'notes' && p.notes.length > 0 && <span className="count">{p.notes.length}</span>}
            {t.id === 'tm' && p.tm_analyses.length > 0 && <span className="count">{p.tm_analyses.length}</span>}
            {t.id === 'tasks' && p.tasks.length > 0 && <span className="count">{p.tasks.filter((x) => x.status === 'done').length}/{p.tasks.filter((x) => x.status !== 'cancelled').length}</span>}
          </button>
        ))}
      </div>

      <section className="card tab-body" role="tabpanel">
        {tab === 'general' && (
          <>
            <dl className="info-grid">
              <Info label="Manager">{p.manager_name}</Info>
              <Info label="Client"><a href={'#/clients/' + p.client_id}>{p.client_name}</a></Info>
              <Info label="Client contact">{p.contact_name
                ? <>{p.contact_name}{p.contact_job && <small className="block muted">{p.contact_job}</small>}{p.contact_email && <a className="block" href={'mailto:' + p.contact_email}>{p.contact_email}</a>}</>
                : p.client_contact}</Info>
              <Info label="Project #">{p.project_no}</Info>
              <Info label="Status"><ProjectStatus p={p} /></Info>
              <Info label="Purchase order">{p.purchase_order}</Info>
              <Info label="Industry">{p.industry}</Info>
              <Info label="Work type">{p.work_type}</Info>
              <Info label="Invoice number">{p.invoice_id ? <a href={'#/invoices/' + p.invoice_id}>{p.invoice_no}</a> : p.invoice_no}</Info>
            </dl>
            <dl className="info-grid four">
              <Info label="Starting date">{p.start_date && date(p.start_date)}</Info>
              <Info label="Starting time">{hhmm(p.start_time)}</Info>
              <Info label="Due date">{p.due_date && date(p.due_date)}</Info>
              <Info label="Due time">{hhmm(p.due_time)}</Info>
            </dl>
            <p className="muted small">Time zone: {p.time_zone.replace(/_/g, ' ')}{p.quote_id ? <> · Created from <a href={'#/quotes/' + p.quote_id}>an accepted quote</a></> : ''}</p>
          </>
        )}

        {tab === 'services' && (
          p.services.length === 0 ? <p className="muted">No services added yet.</p> : (
            <div className="scroll">
              <table className="stack">
                <thead><tr><th>#</th><th>Language pair</th><th>Service</th><th>Price unit</th><th className="num">Volume</th><th className="num">Rate</th><th className="num">Cost</th></tr></thead>
                <tbody>
                  {p.services.map((s, i) => (
                    <tr key={s.id}>
                      <td data-l="#">{i + 1}</td>
                      <td data-l="Language pair">{s.source_lang ? `${s.source_lang} → ${s.target_lang}` : <span className="muted">—</span>}</td>
                      <td data-l="Service">{s.service}</td>
                      <td data-l="Price unit">{s.price_unit}</td>
                      <td data-l="Volume" className="num">{num(s.volume)}</td>
                      <td data-l="Rate" className="num">{num(s.rate, 4)}</td>
                      <td data-l="Cost" className="num"><b>{money(s.cost, false, p.currency)}</b></td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr><td colSpan={6}>Total ({p.currency})</td><td className="num"><b>{money(p.total, false, p.currency)}</b></td></tr>
                  {Number(p.vendor_cost) > 0 && <>
                    <tr className="sub"><td colSpan={6}>Vendor costs <small className="muted">(from tasks)</small></td><td className="num">− {money(p.vendor_cost, false, p.currency)}</td></tr>
                    <tr><td colSpan={6}>Profit <small className="muted">({p.total > 0 ? Math.round((p.total - p.vendor_cost) / p.total * 100) : 0}% margin)</small></td>
                      <td className={'num' + (p.total - p.vendor_cost < 0 ? ' danger-text' : '')}><b>{money(p.total - p.vendor_cost, false, p.currency)}</b></td></tr>
                  </>}
                  {foreign && <tr><td colSpan={6}>Total in {p.main_currency} <small className="muted">(1 {p.currency} = {num(p.exchange_rate, 6)} {p.main_currency})</small></td><td className="num"><b>{money(p.total_base, false, p.main_currency)}</b></td></tr>}
                </tfoot>
              </table>
            </div>
          )
        )}

        {tab === 'tasks' && (
          <>
            <div className="card-head">
              <p className="muted small">Due times are in {p.time_zone.replace(/_/g, ' ')}.</p>
              {p.can_edit && <button className="btn small" onClick={() => setModal({ kind: 'task' })}>Add task</button>}
            </div>
            {p.tasks.length === 0 ? <p className="muted">No tasks yet. Add one for each step, such as translation, editing and DTP.</p> : (
              <div className="scroll">
                <table className="stack tasks">
                  <thead><tr><th>Done</th><th>Task</th><th>Language pair</th><th>Assigned to</th><th>Due</th><th>Status</th><th></th></tr></thead>
                  <tbody>
                    {p.tasks.map((t) => (
                      <tr key={t.id} className={t.status === 'done' || t.status === 'cancelled' ? 'is-done' : ''}>
                        <td data-l="Done">
                          <input type="checkbox" aria-label={'Mark ' + t.task_type + ' done'} checked={t.status === 'done'} disabled={!(p.can_edit || t.assignee_user_id === user.id || p.manager_id === user.id) || t.status === 'cancelled'}
                            onChange={async (e) => {
                              try { await api('tasks/' + t.id, { method: 'PATCH', body: { status: e.target.checked ? 'done' : 'todo' } }); reload(); }
                              catch (err) { toast(err.message, 'bad'); }
                            }} />
                        </td>
                        <td data-l="Task"><a href={'#/tasks/' + t.id} onClick={(e) => e.stopPropagation()}><b>{t.title || t.task_type}</b></a>{t.title && <small className="block muted">{t.task_type}</small>}{t.work_mode === 'in_house' && <span className="badge small-badge">In-house</span>}{Number(t.weighted_words) > 0 && <small className="block muted">{Number(t.weighted_words).toLocaleString()} weighted words</small>}{t.notes && <small className="block muted">{t.notes}</small>}</td>
                        <td data-l="Language pair">{t.source_lang ? `${t.source_lang} → ${t.target_lang}` : <span className="muted">—</span>}</td>
                        <td data-l="Assigned to">{t.vendor_id ? <><a href={'#/vendors/' + t.vendor_id} onClick={(e) => e.stopPropagation()}>{t.vendor_name}</a>{t.vendor_cost != null && <small className="block muted">Cost {money(t.vendor_cost, false, p.currency)}</small>}</>
                          : t.assignee_user_name || t.assignee_name || <span className="muted">Not assigned</span>}{t.assignee_name && <small className="block muted">External</small>}</td>
                        <td data-l="Due">{t.due_date ? <span className={t.overdue ? 'late' : ''}>{date(t.due_date)}{t.due_time ? ' ' + hhmm(t.due_time) : ''}</span> : <span className="muted">—</span>}</td>
                        <td data-l="Status">{t.overdue ? <span className="badge ps-overdue">Overdue</span> : <span className={'badge ts-' + t.status}>{taskStatusLabel(t.status)}</span>}</td>
                        <td className="row-actions">{p.can_edit && <>
                          <button className="link" onClick={() => setModal({ kind: 'task', item: t })}>Edit</button>
                          <button className="link danger-text" onClick={() => setModal({ kind: 'delTask', item: t })}>Delete</button>
                        </>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}

        {tab === 'tm' && <TmTab p={p} reload={reload} />}
        {tab === 'notes' && <NotesTab p={p} reload={reload} />}
        {tab === 'activity' && <Timeline type="project" id={p.id} bare />}
        {tab === 'cases' && <CasesSection filter={{ project: p.id }} defaults={{ project_id: p.id, client_id: p.client_id }} bare />}
        {tab === 'files' && <Documents owner="project" id={p.id} bare hint="Source files, references and deliveries. Files on the project's tasks show here too." />}
        {tab === 'instructions' && (
          p.instructions ? <div className="instructions">{p.instructions}</div> : <p className="muted">No instructions yet.</p>
        )}
      </section>

      {modal?.kind === 'task' && <TaskForm task={modal.item} project={p} onClose={() => setModal(null)} onSaved={reload} />}
      {modal?.kind === 'delTask' && <Confirm title="Delete task?" text={`“${modal.item.task_type}” will be removed from this project.`}
        onClose={() => setModal(null)} onConfirm={async () => { await api('tasks/' + modal.item.id, { method: 'DELETE' }); reload(); }} />}
      {modal === 'edit' && <ProjectForm project={p} onClose={() => setModal(null)} onSaved={reload} />}
      {modal === 'delete' && <Confirm title={`Delete project #${p.project_no}?`} text="The project, its services and instructions will be removed. This can't be undone."
        onClose={() => setModal(null)} onConfirm={async () => { await api('projects/' + p.id, { method: 'DELETE' }); location.hash = '#/clients/' + p.client_id; }} />}
    </>
  );
}
