import React, { useMemo, useState } from 'react';
import { useSession, can, allow } from '../session.js';
import { date, stars, VENDOR_STATUSES, VENDOR_TYPES, vendorStatusLabel, vendorTypeLabel, LANGUAGES } from '../format.js';
import { Loading, useLoad } from '../ui.jsx';
import { VendorForm } from '../forms.jsx';
import { ExportButton } from '../csv.jsx';

export default function Vendors() {
  const { user } = useSession();
  const { data, error, reload } = useLoad('vendors');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [type, setType] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [adding, setAdding] = useState(false);

  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    const lc = (x) => String(x || '').toLowerCase();
    return (data || [])
      .filter((v) => (status ? v.status === status : v.status !== 'inactive'))
      .filter((v) => !type || v.vendor_type === type)
      .filter((v) => (!from && !to) || v.rates.some((r) => (!from || lc(r.source) === lc(from)) && (!to || lc(r.target) === lc(to))))
      .filter((v) => !s || [v.name, v.company, v.email, v.country, v.native_language, ...v.rates.flatMap((r) => [r.source, r.target, r.service])]
        .some((x) => x && x.toLowerCase().includes(s)));
  }, [data, search, status, type, from, to]);

  if (!data) return <Loading error={error} onRetry={reload} />;
  const active = data.filter((v) => v.status !== 'inactive').length;
  const lc = (x) => String(x || '').toLowerCase();
  const rateFor = (v) => (from || to) ? v.rates.filter((r) => (!from || lc(r.source) === lc(from)) && (!to || lc(r.target) === lc(to))) : v.rates;

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Vendors</h1>
          <p className="muted">{active} active vendor{active === 1 ? '' : 's'}{data.length > active ? ` · ${data.length - active} inactive` : ''}</p>
        </div>
        <div className="tools">
          <input type="search" placeholder="Search name, language, service" aria-label="Search vendors" value={search} onChange={(e) => setSearch(e.target.value)} />
          <datalist id="lang-options-vl">{LANGUAGES.map((x) => <option key={x} value={x} />)}</datalist>
          <input className="lang-filter" list="lang-options-vl" aria-label="Source language" placeholder="From" value={from} onChange={(e) => setFrom(e.target.value)} />
          <input className="lang-filter" list="lang-options-vl" aria-label="Target language" placeholder="To" value={to} onChange={(e) => setTo(e.target.value)} />
          <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Active (approved and testing)</option>
            {VENDOR_STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
          <select aria-label="Type" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">All types</option>
            {VENDOR_TYPES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
          <ExportButton mod="vendors" name="vendors" rows={rows} columns={[
            ['Name', (v) => v.name], ['Company', (v) => v.company], ['Type', (v) => vendorTypeLabel(v.vendor_type)], ['Status', (v) => vendorStatusLabel(v.status)],
            ['Email', (v) => v.email], ['Mobile', (v) => v.mobile_phone], ['Country', (v) => v.country], ['Native language', (v) => v.native_language],
            ['Rates', (v) => (v.rates || []).map((r) => `${r.source} → ${r.target} ${r.service} ${Number(r.rate)} ${r.currency || v.currency || ''}/${r.unit}`).join('; ')],
            ['Tasks', (v) => v.task_count], ['Open tasks', (v) => v.open_tasks], ['Average rating', (v) => (v.avg_rating ? Number(v.avg_rating).toFixed(1) : '')], ['Last task', (v) => v.last_task]]} />
          {allow(user, 'vendors', 'create') && <button className="btn" onClick={() => setAdding(true)}>New vendor</button>}
        </div>
      </header>

      {data.length === 0 ? (
        <div className="card empty">
          <h2>No vendors yet</h2>
          <p className="muted">Add the freelance linguists and agencies you work with, with their language pairs and rates.</p>
          {can(user, 'vendors.manage') && <button className="btn" onClick={() => setAdding(true)}>Add a vendor</button>}
        </div>
      ) : (
        <section className="card flush">
          <div className="scroll">
            <table className="stack clickable">
              <thead><tr><th>Vendor</th><th>Status</th><th>Language pairs and rates</th><th className="num">Tasks</th><th>Rating</th><th>Last task</th></tr></thead>
              <tbody>
                {rows.map((v) => {
                  const rs = rateFor(v);
                  return (
                    <tr key={v.id} onClick={() => (location.hash = '#/vendors/' + v.id)}>
                      <td data-l="Vendor"><a href={'#/vendors/' + v.id} onClick={(e) => e.stopPropagation()}><b>{v.name}</b></a>
                        <small className="block muted">{[vendorTypeLabel(v.vendor_type), v.native_language && 'Native ' + v.native_language, v.country].filter(Boolean).join(' · ')}</small></td>
                      <td data-l="Status"><span className={'badge vs-' + v.status}>{vendorStatusLabel(v.status)}</span></td>
                      <td data-l="Language pairs and rates" className="pairs-cell">{rs.length ? <>
                        {rs.slice(0, 2).map((r, i) => (
                          <span className="block" key={i}>{r.source} → {r.target}{r.service && <small className="muted"> {r.service}</small>}
                            {r.rate != null && <b> {Number(r.rate)} {r.currency || v.currency || ''}{r.unit && <small className="muted">/{r.unit}</small>}</b>}</span>
                        ))}
                        {rs.length > 2 && <small className="muted">+{rs.length - 2} more</small>}
                      </> : <span className="muted">—</span>}</td>
                      <td data-l="Tasks" className="num">{v.task_count}{v.open_tasks > 0 && <small className="block muted">{v.open_tasks} open</small>}</td>
                      <td data-l="Rating">{v.avg_rating ? <span className="stars-read" title={`${v.avg_rating} from ${v.rated} rated task${v.rated === 1 ? '' : 's'}`}>{stars(v.avg_rating)} <small className="muted">{v.avg_rating}</small></span> : <span className="muted">Not rated</span>}</td>
                      <td data-l="Last task">{v.last_task ? date(v.last_task) : <span className="muted">None</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {rows.length === 0 && <p className="empty muted">No vendors match these filters.</p>}
        </section>
      )}
      {adding && <VendorForm onClose={() => setAdding(false)} onSaved={(id) => { location.hash = '#/vendors/' + id; }} />}
    </>
  );
}
