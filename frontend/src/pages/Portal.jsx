import React, { useCallback, useEffect, useRef, useState } from 'react';
import { date, hhmm, money } from '../format.js';
import { fileSize } from './Files.jsx';

/* The vendor portal: opened from a private link, no password.
   Vendors see offers (accept, decline, propose a rate), their jobs, instructions and files,
   upload deliveries and print their PO. */

const OFFER_LABEL = { pending: 'Waiting for your reply', accepted: 'You accepted', declined: 'You declined', not_selected: 'Given to someone else', withdrawn: 'Withdrawn' };
const STATUS_LABEL = { todo: 'Confirmed', in_progress: 'In progress', on_hold: 'On hold', done: 'Delivered', cancelled: 'Cancelled' };
const fmt = (v, d = 4) => Number(v).toLocaleString(undefined, { maximumFractionDigits: d });

function usePortal(token) {
  const call = useCallback(async (path, { method = 'GET', body, form } = {}) => {
    const [route, query] = path.split('?');
    let res;
    try {
      res = await fetch('api/index.php?r=' + encodeURIComponent(route) + (query ? '&' + query : ''), {
        method,
        headers: form ? { 'X-Portal-Token': token } : { 'X-Portal-Token': token, 'Content-Type': 'application/json' },
        body: form || (body === undefined ? undefined : JSON.stringify(body)),
      });
    } catch { throw new Error('Could not reach the server. Check your connection.'); }
    let data = null;
    try { data = await res.json(); } catch { /* empty */ }
    if (!res.ok) { const e = new Error(data?.error || `Request failed (${res.status}).`); e.status = res.status; throw e; }
    return data;
  }, [token]);
  const link = (path) => 'api/index.php?r=' + encodeURIComponent(path) + '&t=' + encodeURIComponent(token);
  return { call, link };
}

function due(t) {
  if (!t.due_date) return 'No deadline yet';
  return date(t.due_date) + (t.due_time ? ' ' + hhmm(t.due_time) : '') + (t.time_zone ? ` (${t.time_zone.replace(/_/g, ' ')})` : '');
}
const jobName = (t) => (t.title || t.task_type) + (t.source_lang ? ` · ${t.source_lang} → ${t.target_lang}` : '');

export default function Portal({ token, jobId }) {
  const { call, link } = usePortal(token);
  const [me, setMe] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => call('portal').then(setMe).catch((e) => setError(e.message)), [call]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { document.title = me ? (me.company || 'Vendor') + ' · Vendor portal' : 'Vendor portal'; }, [me]);

  if (error && !me) return <div className="login"><div className="login-card"><h1>Vendor portal</h1><p>{error}</p></div></div>;
  if (!me) return <div className="login muted">Loading…</div>;
  const base = '#/portal/' + token;
  const pending = me.offers.filter((o) => o.status === 'pending');
  const open = me.tasks.filter((t) => !['done', 'cancelled'].includes(t.status));
  const past = me.tasks.filter((t) => ['done', 'cancelled'].includes(t.status));

  return (
    <div className="portal">
      <header className="portal-top">
        <div className="brand big"><span className="mark" />{me.company || 'Vendor portal'}</div>
        <div className="muted small">Signed in as <b>{me.vendor.name}</b> through your private link</div>
      </header>
      <main className="portal-main">
        {jobId ? <Job id={jobId} call={call} link={link} back={base} onChange={load} /> : (<>
          <h1>Hello, {me.vendor.name.split(' ')[0]}</h1>
          <p className="muted">{pending.length ? `${pending.length} offer${pending.length === 1 ? '' : 's'} waiting for your reply` : 'No offers waiting'} · {open.length} job{open.length === 1 ? '' : 's'} in progress
            {Number(me.earned_this_year) > 0 && <> · {money(me.earned_this_year, false, me.vendor.currency)} delivered this year</>}</p>

          <section className="card">
            <h2>Offers</h2>
            {me.offers.length === 0 ? <p className="muted">No offers at the moment. New ones appear here, and you also get an email.</p> : (
              <div className="offer-list">{me.offers.map((o) => <Offer key={o.id} o={o} call={call} onDone={load} />)}</div>
            )}
          </section>

          <section className="card">
            <h2>Your jobs</h2>
            {open.length === 0 ? <p className="muted">Nothing in progress.</p> : <JobList rows={open} base={base} cur={me.vendor.currency} />}
          </section>
          {past.length > 0 && (
            <section className="card">
              <h2>Recently delivered</h2>
              <JobList rows={past} base={base} cur={me.vendor.currency} />
            </section>
          )}
          <p className="muted small">This link works until {date(me.expires_at)}. Keep it private: anyone with it can see your jobs. Ask your project manager for a new link at any time.</p>
        </>)}
      </main>
    </div>
  );
}

function JobList({ rows, base, cur }) {
  return (
    <div className="scroll">
      <table className="stack clickable">
        <thead><tr><th>Job</th><th>Project</th><th>Deadline</th><th>Status</th><th className="num">Amount</th></tr></thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.id} onClick={() => (location.hash = base + '/job/' + t.id)}>
              <td data-l="Job"><a href={base + '/job/' + t.id} onClick={(e) => e.stopPropagation()}><b>{jobName(t)}</b></a>{+t.files > 0 && <small className="block muted">{t.files} file{+t.files === 1 ? '' : 's'}</small>}</td>
              <td data-l="Project">#{t.project_no}{t.manager_name && <small className="block muted">PM: {t.manager_name}</small>}</td>
              <td data-l="Deadline">{due(t)}</td>
              <td data-l="Status"><span className={'badge ts-' + t.status}>{STATUS_LABEL[t.status]}</span></td>
              <td data-l="Amount" className="num">{t.vendor_cost != null ? <b>{money(t.vendor_cost, false, cur)}</b> : <span className="muted">—</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Offer({ o, call, onDone }) {
  const [mode, setMode] = useState(null);
  const [note, setNote] = useState('');
  const [rate, setRate] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const late = o.respond_by && new Date(o.respond_by.replace(' ', 'T')) < new Date() && o.status === 'pending';
  const send = async (accept) => {
    setBusy(true); setErr('');
    try { await call(`portal/offers/${o.id}/${accept ? 'accept' : 'decline'}`, { method: 'POST', body: { note, rate: accept ? rate : '' } }); setMode(null); onDone(); }
    catch (e) { setErr(e.message); }
    setBusy(false);
  };
  return (
    <article className={'offer of-card-' + o.status}>
      <div className="offer-top">
        <div>
          <b>{jobName(o)}</b>
          <small className="block muted">Project #{o.project_no}{o.manager_name ? ' · PM ' + o.manager_name : ''} · offered {date(o.created_at)}</small>
        </div>
        <span className={'badge of-' + o.status}>{OFFER_LABEL[o.status]}</span>
      </div>
      <dl className="offer-facts">
        <div><dt>Volume</dt><dd>{fmt(o.volume, 2)} {o.unit.toLowerCase()}s</dd></div>
        <div><dt>Rate</dt><dd>{o.currency} {fmt(o.rate)}</dd></div>
        <div><dt>Total</dt><dd><b>{money(o.rate * o.volume, false, o.currency)}</b></dd></div>
        <div><dt>Deadline</dt><dd>{due(o)}</dd></div>
        {o.respond_by && <div><dt>Reply by</dt><dd className={late ? 'late' : ''}>{date(o.respond_by)} {o.respond_by.slice(11, 16)}</dd></div>}
      </dl>
      {o.message && <p className="pre offer-msg">{o.message}</p>}
      {o.vendor_rate != null && <p className="small">You asked for {o.currency} {fmt(o.vendor_rate)}.</p>}
      {o.vendor_note && o.status !== 'pending' && <p className="small muted">Your note: {o.vendor_note}</p>}
      {['pending', 'accepted', 'declined'].includes(o.status) && !late && !mode && (
        <div className="offer-actions">
          {o.status !== 'accepted' && <button className="btn" onClick={() => setMode('accept')}>Accept</button>}
          {o.status !== 'declined' && <button className="btn ghost" onClick={() => setMode('decline')}>{o.status === 'accepted' ? 'I can no longer do it' : 'Decline'}</button>}
        </div>
      )}
      {late && <p className="small late">The time to reply has passed. Contact the project manager if you are still available.</p>}
      {mode && (
        <div className="offer-reply">
          {mode === 'accept' && (
            <label className="field"><span>Your rate <small className="muted">(leave empty to accept {o.currency} {fmt(o.rate)})</small></span>
              <input inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} placeholder={fmt(o.rate)} /></label>
          )}
          <label className="field"><span>Note <small className="muted">(optional)</small></span>
            <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder={mode === 'accept' ? 'e.g. I can deliver a day early' : 'e.g. Fully booked this week'} /></label>
          {err && <p className="form-error">{err}</p>}
          <div className="offer-actions">
            <button className="btn ghost" onClick={() => setMode(null)} disabled={busy}>Cancel</button>
            <button className={'btn' + (mode === 'decline' ? ' danger' : '')} onClick={() => send(mode === 'accept')} disabled={busy}>{busy ? 'Sending…' : mode === 'accept' ? 'Confirm I accept' : 'Confirm I decline'}</button>
          </div>
        </div>
      )}
      {o.status === 'accepted' && !mode && <p className="small muted">Thank you. The project manager will confirm the job; it then moves to “Your jobs”.</p>}
    </article>
  );
}

function Job({ id, call, link, back, onChange }) {
  const [t, setT] = useState(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const input = useRef(null);
  const load = useCallback(() => call('portal/tasks/' + id).then(setT).catch((e) => setError(e.message)), [call, id]);
  useEffect(() => { load(); }, [load]);
  if (!t) return (<><a className="back" href={back}>← Back</a>{error ? <p className="form-error">{error}</p> : <p className="muted">Loading…</p>}</>);

  const upload = async (files, final) => {
    const fd = new FormData();
    [...(files || [])].forEach((f) => fd.append('file[]', f));
    if (note) fd.append('note', note);
    if (final) fd.append('final', '1');
    setBusy(true); setMsg(null);
    try {
      await call('portal/tasks/' + t.id + '/deliver', { method: 'POST', form: fd });
      setMsg({ text: final ? 'Delivered. Your project manager has been told. Thank you!' : 'Uploaded.' });
      if (input.current) input.current.value = '';
      load(); onChange();
    } catch (e) { setMsg({ text: e.message, bad: true }); }
    setBusy(false);
  };
  const total = t.lines.reduce((a, l) => a + Number(l.cost), 0);
  const delivered = t.status === 'done';
  return (
    <>
      <a className="back" href={back}>← Back to my jobs</a>
      <header className="page-head">
        <div>
          <h1>{jobName(t)} <span className={'badge ts-' + t.status}>{STATUS_LABEL[t.status]}</span></h1>
          <p className="muted">Project #{t.project_no}{t.project_title ? ' · ' + t.project_title : ''} · Deadline {due(t)}</p>
        </div>
        {t.is_mine && <div className="tools"><a className="btn ghost" href={link('portal/tasks/' + t.id + '/po')} target="_blank" rel="noopener">Purchase order</a></div>}
      </header>
      {!t.is_mine ? (
        <section className="card"><p>Instructions and files appear here once the project manager confirms this job for you.</p></section>
      ) : (<>
        <section className="card">
          <h2>What to do</h2>
          {t.instructions ? <div className="instructions">{t.instructions}</div> : <p className="muted">No written instructions. Ask {t.manager_name || 'your project manager'} if anything is unclear.</p>}
          {t.manager_name && <p className="small muted">Project manager: {t.manager_name}{t.manager_email && <> · <a href={'mailto:' + t.manager_email}>{t.manager_email}</a></>}</p>}
        </section>
        {t.lines.length > 0 && (
          <section className="card">
            <h2>Agreed work</h2>
            <div className="scroll">
              <table className="stack">
                <thead><tr><th>Service</th><th className="num">Volume</th><th className="num">Rate</th><th className="num">Amount</th></tr></thead>
                <tbody>{t.lines.map((l, i) => (
                  <tr key={i}>
                    <td data-l="Service">{l.service}{l.source_lang && <small className="block muted">{l.source_lang} → {l.target_lang}</small>}</td>
                    <td data-l="Volume" className="num">{fmt(l.volume, 2)} {l.unit.toLowerCase()}s</td>
                    <td data-l="Rate" className="num">{fmt(l.rate)}</td>
                    <td data-l="Amount" className="num"><b>{money(l.cost, false, t.currency)}</b></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
            <p className="total-line">Total: <b>{money(total, false, t.currency)}</b></p>
          </section>
        )}
        <section className="card">
          <h2>Files</h2>
          {t.files.length === 0 ? <p className="muted">No files yet.</p> : (
            <ul className="doc-list">
              {t.files.map((d) => (
                <li key={d.id}>
                  <a href={link('portal/files/' + d.id)}><b>{d.title}</b></a>
                  <small className="muted"> {d.file_name} · {fileSize(d.size)} · {+d.from_me ? 'your delivery' : 'from us'} · {date(d.created_at)}</small>
                </li>
              ))}
            </ul>
          )}
        </section>
        {t.can_deliver && (
          <section className="card">
            <h2>{delivered ? 'Delivered' : 'Deliver'}</h2>
            {delivered ? <p>Delivered {t.delivered_at ? date(t.delivered_at) : ''}. You can still upload a corrected file below.</p> : <p className="muted">Upload your files, then mark the job delivered. You can upload in several goes.</p>}
            <label className="field"><span>Files</span><input ref={input} type="file" multiple /></label>
            {!delivered && <label className="field"><span>Note for the project manager <small className="muted">(optional)</small></span><textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></label>}
            {msg && <p className={msg.bad ? 'form-error' : 'form-ok'} role="status">{msg.text}</p>}
            <div className="offer-actions">
              <button className="btn ghost" disabled={busy} onClick={() => input.current?.files?.length ? upload(input.current.files, false) : setMsg({ text: 'Choose the files first.', bad: true })}>Upload files</button>
              {!delivered && <button className="btn" disabled={busy} onClick={() => upload(input.current?.files, true)}>{busy ? 'Sending…' : 'Upload and mark delivered'}</button>}
            </div>
          </section>
        )}
      </>)}
    </>
  );
}
