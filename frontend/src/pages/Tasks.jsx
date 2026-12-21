import React, { useMemo, useState } from 'react';
import { api } from '../api.js';
import { TASK_STATUSES, taskStatusLabel, date, hhmm, today, parseDate } from '../format.js';
import { Loading, useLoad, useToast } from '../ui.jsx';
import { useSession, allow } from '../session.js';
import { ExportButton } from '../csv.jsx';

const WHEN = {
  open: { label: 'Open tasks', fn: (t) => ['todo', 'in_progress', 'on_hold'].includes(t.status) },
  overdue: { label: 'Overdue', fn: (t) => t.overdue },
  today: { label: 'Due today', fn: (t) => ['todo', 'in_progress', 'on_hold'].includes(t.status) && t.due_date === today() },
  week: { label: 'Due in the next 7 days', fn: (t) => {
    if (!['todo', 'in_progress', 'on_hold'].includes(t.status) || !t.due_date) return false;
    const days = (parseDate(t.due_date) - parseDate(today())) / 86400000;
    return days >= 0 && days <= 7;
  } },
  done: { label: 'Delivered', fn: (t) => t.status === 'done' },
  all: { label: 'All tasks', fn: () => true },
};

export default function Tasks() {
  const { user } = useSession();
  const { data, error, reload } = useLoad('tasks');
  const { data: users } = useLoad('users');
  const [when, setWhen] = useState('open');
  const [who, setWho] = useState('');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(null);
  const toast = useToast();

  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    return (data || [])
      .filter(WHEN[when].fn)
      .filter((t) => !who ? true
        : who === 'me' ? t.assignee_user_id === user.id || t.manager_id === user.id
        : who === 'external' ? !!t.assignee_name || !!t.vendor_id
        : who === 'none' ? !t.assignee_name && !t.assignee_user_id && !t.vendor_id
        : String(t.assignee_user_id) === who)
      .filter((t) => !s || [t.task_type, String(t.project_no), t.project_title, t.client_name, t.source_lang, t.target_lang,
        t.assignee_user_name, t.assignee_name, t.vendor_name, t.manager_name].some((x) => x && String(x).toLowerCase().includes(s)));
  }, [data, when, who, search, user.id]);

  if (!data) return <Loading error={error} onRetry={reload} />;
  const overdue = data.filter((t) => t.overdue).length;
  const dueToday = data.filter(WHEN.today.fn).length;

  async function setStatus(t, status) {
    setBusy(t.id);
    try { await api('tasks/' + t.id, { method: 'PATCH', body: { status } }); await reload(); }
    catch (e) { toast(e.message, 'bad'); }
    setBusy(null);
  }

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Tasks</h1>
          <p className="muted">
            {overdue > 0 ? <button className="link late" onClick={() => setWhen('overdue')}>{overdue} overdue</button> : 'Nothing overdue'}
            {' · '}
            <button className="link" onClick={() => setWhen('today')}>{dueToday} due today</button>
            {' · Due times are in each project’s time zone.'}
          </p>
        </div>
        <div className="tools">
          <input type="search" placeholder="Search task, project, client, language" aria-label="Search tasks" value={search} onChange={(e) => setSearch(e.target.value)} />
          <select aria-label="Due" value={when} onChange={(e) => setWhen(e.target.value)}>
            {Object.entries(WHEN).map(([k, w]) => <option key={k} value={k}>{w.label}</option>)}
          </select>
          <select aria-label="Assigned to" value={who} onChange={(e) => setWho(e.target.value)}>
            <option value="">Anyone</option>
            <option value="me">Mine (assigned or managed)</option>
            {Array.isArray(users) && users.filter((u) => u.active === undefined || +u.active).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            <option value="external">Vendors and external linguists</option>
            <option value="none">Not assigned</option>
          </select>
          <ExportButton mod="tasks" name="tasks" rows={rows} columns={[
            ['Task', (t) => t.title || t.task_type], ['Type', (t) => t.task_type], ['Project #', (t) => t.project_no], ['Project', (t) => t.project_title],
            ['Client', (t) => t.client_name], ['Manager', (t) => t.manager_name], ['Language pair', (t) => (t.source_lang ? t.source_lang + ' → ' + t.target_lang : '')],
            ['Assigned to', (t) => t.assignee_user_name || t.vendor_name || t.assignee_name], ['Due', (t) => [t.due_date, t.due_time && t.due_time.slice(0, 5)].filter(Boolean).join(' ')],
            ['Status', (t) => (t.overdue ? 'Overdue' : taskStatusLabel(t.status))], ['Weighted words', (t) => t.weighted_words], ['Vendor cost', (t) => t.vendor_cost], ['Rating', (t) => t.rating]]} />
        </div>
      </header>

      {data.length === 0 ? (
        <div className="card empty">
          <h2>No tasks yet</h2>
          <p className="muted">Tasks are added on each project’s Tasks tab, and all of them appear here.</p>
          <a className="btn" href="#/projects">Go to projects</a>
        </div>
      ) : (
        <section className="card flush">
          <div className="scroll">
            <table className="stack tasks">
              <thead><tr><th>Done</th><th>Task</th><th>Project</th><th>Language pair</th><th>Assigned to</th><th>Due</th><th>Status</th></tr></thead>
              <tbody>
                {rows.map((t) => (
                  <tr key={t.id} className={t.status === 'done' || t.status === 'cancelled' ? 'is-done' : ''}>
                    <td data-l="Done">
                      <input type="checkbox" aria-label={'Mark ' + t.task_type + ' done'} checked={t.status === 'done'}
                        disabled={!t.can_set_status || t.status === 'cancelled' || busy === t.id}
                        onChange={(e) => setStatus(t, e.target.checked ? 'done' : 'todo')} />
                    </td>
                    <td data-l="Task"><a href={'#/tasks/' + t.id} onClick={(e) => e.stopPropagation()}><b>{t.title || t.task_type}</b></a>{t.title && <small className="block muted">{t.task_type}</small>}{t.work_mode === 'in_house' && <span className="badge small-badge">In-house</span>}{Number(t.weighted_words) > 0 && <small className="block muted">{Number(t.weighted_words).toLocaleString()} weighted words</small>}{t.notes && <small className="block muted">{t.notes}</small>}</td>
                    <td data-l="Project">
                      <a href={'#/projects/' + t.project_id}><b>#{t.project_no}</b></a>{t.project_title ? ' ' + t.project_title : ''}
                      <small className="block muted">{t.client_name}{t.manager_name ? ' · PM ' + t.manager_name : ''}</small>
                    </td>
                    <td data-l="Language pair">{t.source_lang ? `${t.source_lang} → ${t.target_lang}` : <span className="muted">—</span>}</td>
                    <td data-l="Assigned to">{t.vendor_id ? <><a href={'#/vendors/' + t.vendor_id} onClick={(e) => e.stopPropagation()}>{t.vendor_name}</a></>
                          : t.assignee_user_name || t.assignee_name || <span className="muted">Not assigned</span>}{t.assignee_name && <small className="block muted">External</small>}</td>
                    <td data-l="Due">{t.due_date ? <span className={t.overdue ? 'late' : ''}>{date(t.due_date)}{t.due_time ? ' ' + hhmm(t.due_time) : ''}</span> : <span className="muted">—</span>}</td>
                    <td data-l="Status">
                      {t.can_set_status ? (
                        <select className={'status-select' + (t.overdue ? ' overdue' : '')} aria-label={'Status of ' + t.task_type} value={t.status}
                          disabled={busy === t.id} onChange={(e) => setStatus(t, e.target.value)}>
                          {TASK_STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                        </select>
                      ) : <span className={'badge ts-' + t.status}>{taskStatusLabel(t.status)}</span>}
                      {t.overdue && <small className="block late">Overdue</small>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length === 0 && <p className="empty muted">No tasks match these filters.</p>}
        </section>
      )}
    </>
  );
}
