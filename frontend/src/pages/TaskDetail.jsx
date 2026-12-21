import React, { useState } from 'react';
import { api } from '../api.js';
import { money, date, hhmm, stars, taskStatusLabel, TASK_STATUSES, TASK_LINE_KINDS } from '../format.js';
import { Confirm, Loading, useLoad, useToast } from '../ui.jsx';
import { TaskForm, TaskLinesForm } from '../forms.jsx';
import { TmTab } from './ProjectExtras.jsx';
import { useSession } from '../session.js';
import { Documents, EmailComposer } from './Files.jsx';
import { OffersTab } from './Offers.jsx';
import { CasesSection } from './Cases.jsx';
import { ShareButton } from './Share.jsx';

const TABS = [
  { id: 'general', label: 'General information' },
  { id: 'services', label: 'Services' },
  { id: 'tm', label: 'TM analysis' },
  { id: 'instructions', label: 'Instructions' },
  { id: 'comments', label: 'Comments' },
  { id: 'offers', label: 'Vendor offers' },
  { id: 'files', label: 'Files' },
  { id: 'cases', label: 'Cases' },
];
const fmt = (v, d = 2) => Number(v).toLocaleString(undefined, { maximumFractionDigits: d });

function Info({ label, children }) {
  return <div className="info-item"><dt>{label}</dt><dd>{children || <span className="muted">—</span>}</dd></div>;
}

export default function TaskDetail({ id }) {
  const { data: t, error, reload } = useLoad('tasks/' + id);
  const { data: vendor } = useLoad(t?.vendor_id ? 'vendors/' + t.vendor_id : 'me', [t?.vendor_id]);
  const [tab, setTab] = useState('general');
  const [modal, setModal] = useState(null);
  const toast = useToast();
  const { user } = useSession();
  if (!t) return (<><a className="back" href="#/tasks">← All tasks</a><Loading error={error} onRetry={reload} /></>);

  const canStatus = t.can_edit || t.assignee_user_id === user.id || t.manager_id === user.id;
  const byKind = (k) => t.services.filter((l) => l.kind === k);
  const cost = t.services.filter((l) => l.kind !== 'in_house').reduce((a, l) => a + Number(l.cost), 0);
  const weighted = t.services.reduce((a, l) => a + Number(l.weighted_volume || 0), 0);
  const project = { id: t.project_id, currency: t.currency, due_date: t.due_date, due_time: t.due_time, time_zone: t.time_zone,
    services: t.project_services };
  const tmP = { id: t.id, currency: t.currency, can_edit: t.can_edit, tm_analyses: t.tm_analyses,
    services: (t.services.length ? t.services : t.project_services).map((s, i) => ({ id: i, source_lang: s.source_lang, target_lang: s.target_lang, service: s.service, rate: s.rate })) };
  const who = t.vendor_id ? <a href={'#/vendors/' + t.vendor_id}>{t.vendor_name}</a> : t.assignee_user_name || t.assignee_name;

  async function setStatus(status) {
    try { await api('tasks/' + t.id, { method: 'PATCH', body: { status } }); reload(); }
    catch (e) { toast(e.message, 'bad'); }
  }

  return (
    <>
      <a className="back" href={'#/projects/' + t.project_id}>← Project #{t.project_no}{t.project_title ? ' · ' + t.project_title : ''}</a>
      <header className="page-head">
        <div>
          <h1>{t.title || t.task_type}{t.source_lang && <span className="muted h-sub"> {t.source_lang} → {t.target_lang}</span>}{' '}
            {t.overdue ? <span className="badge ps-overdue">Overdue</span> : <span className={'badge ts-' + t.status}>{taskStatusLabel(t.status)}</span>}</h1>
          <p className="muted">{t.work_mode === 'in_house' ? 'In-house' : 'Freelance'} · {t.client_name} · {who || 'Not assigned'}</p>
        </div>
        <div className="tools">
          {canStatus && (
            <select aria-label="Status" className="status-select" value={t.status} onChange={(e) => setStatus(e.target.value)}>
              {TASK_STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          )}
          {t.vendor_id && canStatus && <button className="btn ghost" onClick={() => setModal('po')}>{t.po_sent_at ? 'Send PO again' : 'Send PO'}</button>}
          {t.can_edit && <>
            <button className="btn" onClick={() => setModal('edit')}>Edit</button>
            <ShareButton type="task" id={t.id} />
            {t.can_delete && <button className="btn ghost danger-text" onClick={() => setModal('delete')}>Delete</button>}
          </>}
        </div>
      </header>

      <div className="tabs" role="tablist">
        {TABS.map((x) => (
          <button key={x.id} role="tab" aria-selected={tab === x.id} className={tab === x.id ? 'on' : ''} onClick={() => setTab(x.id)}>
            {x.label}
            {x.id === 'services' && t.services.length > 0 && <span className="count">{t.services.length}</span>}
            {x.id === 'tm' && t.tm_analyses.length > 0 && <span className="count">{t.tm_analyses.length}</span>}
            {x.id === 'comments' && t.comments.length > 0 && <span className="count">{t.comments.length}</span>}
          </button>
        ))}
      </div>

      <section className="card tab-body" role="tabpanel">
        {tab === 'general' && (<>
          <dl className="info-grid">
            <Info label="Service">{t.task_type}</Info>
            <Info label="Work type">{t.work_type || (t.project_work_type ? t.project_work_type + ' (project)' : '')}</Info>
            <Info label="Type">{t.work_mode === 'in_house' ? 'In-house' : 'Freelance'}</Info>
            <Info label={t.work_mode === 'in_house' ? 'Team member' : 'Vendor'}>{who}{t.vendor_email && <a className="block" href={'mailto:' + t.vendor_email}>{t.vendor_email}</a>}</Info>
            <Info label="Language pair">{t.source_lang && `${t.source_lang} → ${t.target_lang}`}</Info>
            <Info label="Project"><a href={'#/projects/' + t.project_id}>#{t.project_no}</a>{t.project_title && <small className="block muted">{t.project_title}</small>}</Info>
            <Info label="Project manager">{t.manager_name}</Info>
            <Info label={t.work_mode === 'in_house' ? 'Weighted words' : 'Cost'}>{t.work_mode === 'in_house' ? (weighted ? fmt(weighted) : null) : (t.services.length ? money(cost, false, t.currency) : null)}</Info>
            <Info label="Rating">{t.rating ? <span className="stars-read">{stars(t.rating)}</span> : null}</Info>
          </dl>
          <dl className="info-grid four">
            <Info label="Start date">{t.start_date && date(t.start_date)}</Info>
            <Info label="Start time">{hhmm(t.start_time)}</Info>
            <Info label="Due date">{t.due_date && date(t.due_date)}</Info>
            <Info label="Due time">{hhmm(t.due_time)}</Info>
          </dl>
          <p className="muted small">Times are in {t.time_zone.replace(/_/g, ' ')}.{t.created_by_name ? ` Created by ${t.created_by_name}, ${date(t.created_at)}.` : ''}{t.completed_at ? ` Delivered ${date(t.completed_at)}.` : ''}{t.delivered_at ? ' The vendor delivered through their portal.' : ''}</p>
          {t.delivery_note && <p className="pre"><b>Vendor's delivery note:</b> {t.delivery_note}</p>}
          {t.notes && <p className="pre">{t.notes}</p>}
        </>)}

        {tab === 'services' && (<>
          <div className="card-head">
            <p className="muted small">Vendor and over-quota lines are what this task costs. In-house lines show the translation-equivalent workload.</p>
            {t.can_edit && <button className="btn small" onClick={() => setModal('lines')}>Edit lines</button>}
          </div>
          {t.services.length === 0 ? <p className="muted">No lines yet.</p> : TASK_LINE_KINDS.filter((k) => byKind(k.id).length).map((k) => (
            <div key={k.id} className="line-group">
              <h3>{k.label}</h3>
              <div className="scroll">
                <table className="stack">
                  <thead><tr><th>Language pair</th><th>Service</th><th>Unit</th><th className="num">Volume</th><th className="num">Rate</th>
                    {k.id === 'in_house' ? <th className="num">Weighted words</th> : <th className="num">Cost</th>}</tr></thead>
                  <tbody>
                    {byKind(k.id).map((l) => (
                      <tr key={l.id}>
                        <td data-l="Language pair">{l.source_lang ? `${l.source_lang} → ${l.target_lang}` : <span className="muted">—</span>}</td>
                        <td data-l="Service">{l.service}</td>
                        <td data-l="Unit">{l.unit}</td>
                        <td data-l="Volume" className="num">{fmt(l.volume)}</td>
                        <td data-l="Rate" className="num">{Number(l.rate) ? fmt(l.rate, 4) : <span className="muted">—</span>}</td>
                        {k.id === 'in_house'
                          ? <td data-l="Weighted words" className="num"><b>{l.weighted_volume != null ? fmt(l.weighted_volume) : <span className="muted" title="Only words and hours can be weighted">—</span>}</b></td>
                          : <td data-l="Cost" className="num"><b>{money(l.cost, false, t.currency)}</b></td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
          {t.services.length > 0 && (
            <p className="total-line">Task cost: <b>{money(cost, false, t.currency)}</b>{weighted > 0 && <> · Weighted in-house words: <b>{fmt(weighted)}</b></>}</p>
          )}
        </>)}

        {tab === 'tm' && <TmTab p={tmP} reload={reload} endpoint={'tasks/' + t.id + '/tm'} />}

        {tab === 'instructions' && (
          t.instructions ? <div className="instructions">{t.instructions}</div> : <p className="muted">No instructions for this task. The project's instructions are on its Instructions tab.</p>
        )}

        {tab === 'comments' && <Comments t={t} reload={reload} />}
        {tab === 'files' && <Documents owner="task" id={t.id} bare hint="Drop files here. The vendor confirmed for this task can download them from their portal." />}
        {tab === 'offers' && <OffersTab t={t} reload={reload} />}
        {tab === 'cases' && <CasesSection filter={{ task: t.id }} defaults={{ task_id: t.id, client_id: t.client_id }} bare />}
      </section>

      {modal === 'po' && <EmailComposer kind="po" id={t.id} onClose={() => setModal(null)} onSent={reload} />}
      {modal === 'edit' && <TaskForm task={t} project={project} onClose={() => setModal(null)} onSaved={reload} />}
      {modal === 'lines' && <TaskLinesForm task={t} vendorRates={vendor?.rates || []} onClose={() => setModal(null)} onSaved={reload} />}
      {modal === 'delete' && <Confirm title="Delete task?" text={`“${t.title || t.task_type}” will be removed with its lines and comments.`}
        onClose={() => setModal(null)} onConfirm={async () => { await api('tasks/' + t.id, { method: 'DELETE' }); location.hash = '#/projects/' + t.project_id; }} />}
    </>
  );
}

function Comments({ t, reload }) {
  const toast = useToast();
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [del, setDel] = useState(null);
  async function add(e) {
    e.preventDefault();
    setBusy(true);
    try { await api('tasks/' + t.id + '/comments', { method: 'POST', body: { body } }); setBody(''); reload(); }
    catch (err) { toast(err.message, 'bad'); }
    setBusy(false);
  }
  return (<>
    {t.comments.length === 0 ? <p className="muted">No comments yet.</p> : (
      <ul className="note-list comments">
        {t.comments.map((c) => (
          <li key={c.id}>
            <div className="note-head">
              <b>{c.author_name || 'Former user'}</b>
              <small className="muted">{date(c.created_at)} {String(c.created_at).slice(11, 16)}</small>
              {c.can_delete && <button className="link danger-text" onClick={() => setDel(c)}>Delete</button>}
            </div>
            <p className="pre">{c.body}</p>
          </li>
        ))}
      </ul>
    )}
    <form className="note-form" onSubmit={add}>
      <textarea aria-label="Comment" rows={2} placeholder="Write a comment for the team…" value={body} onChange={(e) => setBody(e.target.value)} required maxLength={10000} />
      <button className="btn small" disabled={busy}>{busy ? 'Posting…' : 'Post comment'}</button>
    </form>
    {del && <Confirm title="Delete comment?" text="This comment will be removed." onClose={() => setDel(null)}
      onConfirm={async () => { await api('task-comments/' + del.id, { method: 'DELETE' }); reload(); }} />}
  </>);
}
