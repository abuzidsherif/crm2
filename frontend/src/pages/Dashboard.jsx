import React, { useState } from 'react';
import { OPEN_STAGES, money, moneyShort, date, daysFromToday, stageLabel, parseDate } from '../format.js';
import { Confirm, Loading, useLoad, StageBadge } from '../ui.jsx';
import { api } from '../api.js';
import { useSession } from '../session.js';
import { DealForm } from '../forms.jsx';

export default function Dashboard() {
  const { user, sampleData, refresh } = useSession();
  const [removing, setRemoving] = useState(false);
  const isAdmin = user.role === 'admin';
  const [owner, setOwner] = useState('');
  const { data: d, error, reload } = useLoad('dashboard' + (owner ? '?owner=' + owner : ''));
  const { data: users } = useLoad(isAdmin ? 'users' : 'me');
  const [adding, setAdding] = useState(false);

  if (!d) return <Loading error={error} onRetry={reload} />;

  const byStage = Object.fromEntries(d.stages.map((s) => [s.stage, s]));
  const openTotal = d.stages.reduce((a, s) => a + Number(s.total), 0);
  const openCount = d.stages.reduce((a, s) => a + Number(s.cnt), 0);
  const maxStage = Math.max(1, ...OPEN_STAGES.map((s) => Number(byStage[s.id]?.total || 0)));

  // Last 12 months, oldest first, with zero for months without projects.
  const months = [];
  const start = parseDate(d.monthsFrom);
  for (let i = 0; i < 12; i++) {
    const m = new Date(start.getFullYear(), start.getMonth() + i, 1);
    const ym = `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`;
    months.push({ ym, label: m.toLocaleDateString(undefined, { month: 'short' }), total: Number(d.monthly.find((x) => x.ym === ym)?.total || 0) });
  }
  const maxMonth = Math.max(1, ...months.map((m) => m.total));
  const yearTotal = months.reduce((a, m) => a + m.total, 0);

  return (
    <>
      {isAdmin && sampleData && (
        <div className="sample-banner" role="status">
          <span><b>Sample data is showing.</b> 7 made-up clients and leads with projects, so you can try the CRM. Remove them before you start real work.</span>
          <button className="btn small ghost" onClick={() => setRemoving(true)}>Remove sample data</button>
        </div>
      )}
      {removing && <Confirm title="Remove all sample data?" text="This deletes the 7 sample clients and leads with their contacts, deals, projects, tasks and notes. Your own data is not touched."
        onClose={() => setRemoving(false)} onConfirm={async () => { await api('sample-data', { method: 'DELETE' }); await refresh(); reload(); }} />}
      <header className="page-head">
        <div>
          <h1>{isAdmin && !owner ? 'Company overview' : 'Your sales'}</h1>
          <p className="muted">{new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        </div>
        <div className="tools">
          {isAdmin && Array.isArray(users) && (
            <select aria-label="Show figures for" value={owner} onChange={(e) => setOwner(e.target.value)}>
              <option value="">Whole team</option>
              {users.filter((u) => +u.active).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          )}
          <button className="btn" onClick={() => setAdding(true)}>New deal</button>
        </div>
      </header>

      <section className="kpis">
        <div className="kpi"><span>Open pipeline</span><b>{money(openTotal, true)}</b><small>{openCount} open deal{openCount === 1 ? '' : 's'}</small></div>
        <div className="kpi accent"><span>Won this month</span><b>{money(d.wonMonth.total, true)}</b><small>{d.wonMonth.cnt} deal{+d.wonMonth.cnt === 1 ? '' : 's'}</small></div>
        <div className="kpi"><span>Win rate, last 90 days</span><b>{d.winRate === null ? '—' : d.winRate + '%'}</b><small>won vs. lost deals</small></div>
        <div className="kpi"><span>Projects, last 12 months</span><b>{money(yearTotal, true)}</b><small>total project value</small></div>
      </section>

      <div className="cols">
        <section className="card">
          <h2>Pipeline by stage</h2>
          <div className="bars">
            {OPEN_STAGES.map((s) => {
              const row = byStage[s.id];
              const v = Number(row?.total || 0);
              return (
                <a className="bar-row" key={s.id} href="#/pipeline">
                  <span className="bar-label">{s.label}<small>{row?.cnt || 0} deal{+(row?.cnt || 0) === 1 ? '' : 's'}</small></span>
                  <span className="bar-track"><span className={'bar-fill st-' + s.id} style={{ width: (v / maxStage) * 100 + '%' }} /></span>
                  <span className="bar-val">{money(v, true)}</span>
                </a>
              );
            })}
          </div>
        </section>

        <section className="card">
          <h2>Project value per month</h2>
          <div className="months" role="img" aria-label="Project value for the last 12 months">
            {months.map((m) => (
              <div className="month" key={m.ym} title={`${m.label}: ${money(m.total)}`}>
                <span className="mval">{m.total ? moneyShort(m.total) : ''}</span>
                <span className="mbar"><span style={{ height: (m.total / maxMonth) * 100 + '%' }} /></span>
                <span className="mlabel">{m.label}</span>
              </div>
            ))}
          </div>
        </section>
      </div>

      <div className="cols">
        <section className="card">
          <h2>Closing in the next 14 days</h2>
          {d.dueSoon.length === 0 ? <p className="muted">No open deals with a close date in the next two weeks.</p> : (
            <ul className="list">
              {d.dueSoon.map((x) => {
                const days = daysFromToday(x.expected_close);
                return (
                  <li key={x.id}>
                    <a href={'#/clients/' + x.client_id}>
                      <span><b>{x.title}</b><small>{x.client_name} · <StageBadge stage={x.stage} label={stageLabel(x.stage)} /></small></span>
                      <span className="right"><b>{money(x.value)}</b><small className={days < 0 ? 'late' : ''}>{days < 0 ? `${-days} days overdue` : days === 0 ? 'Today' : date(x.expected_close)}</small></span>
                    </a>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="card">
          <h2>Top clients, last 12 months</h2>
          {d.top.length === 0 ? <p className="muted">No projects recorded yet.</p> : (
            <ul className="list">
              {d.top.map((c) => (
                <li key={c.id}>
                  <a href={'#/clients/' + c.id}>
                    <span><b>{c.name}</b><small>{c.company || '—'}</small></span>
                    <span className="right"><b>{money(c.total)}</b><small>{c.cnt} project{+c.cnt === 1 ? '' : 's'}</small></span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {isAdmin && !owner && d.reps.length > 0 && (
        <section className="card">
          <h2>Team this month</h2>
          <div className="scroll">
            <table>
              <thead><tr><th>Salesperson</th><th className="num">Open pipeline</th><th className="num">Won this month</th></tr></thead>
              <tbody>
                {d.reps.map((r) => (
                  <tr key={r.id}><td>{r.name}</td><td className="num">{money(r.open_value)}</td><td className="num"><b>{money(r.won_month)}</b></td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {adding && <DealForm onClose={() => setAdding(false)} onSaved={reload} />}
    </>
  );
}
