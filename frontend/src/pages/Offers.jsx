import React, { useMemo, useState } from 'react';
import { api } from '../api.js';
import { date, money, PRICE_UNITS } from '../format.js';
import { Field, FormModal, Loading, Modal, useLoad, useToast } from '../ui.jsx';

/* Offering a task to vendors: who was asked, who answered, and confirming one. */

export const OFFER_STATUSES = {
  pending: 'Waiting for reply', accepted: 'Accepted', declined: 'Declined',
  approved: 'Confirmed', not_selected: 'Not selected', withdrawn: 'Withdrawn',
};
const fmt = (v, d = 4) => Number(v).toLocaleString(undefined, { maximumFractionDigits: d });

function CopyLink({ url }) {
  const [done, setDone] = useState(false);
  return (
    <span className="inline copy-link">
      <input readOnly value={url} onFocus={(e) => e.target.select()} aria-label="Portal link" />
      <button type="button" className="btn ghost small" onClick={async () => {
        try { await navigator.clipboard.writeText(url); setDone(true); setTimeout(() => setDone(false), 1500); } catch { /* select manually */ }
      }}>{done ? 'Copied' : 'Copy'}</button>
    </span>
  );
}

export function OffersTab({ t, reload }) {
  const { data, error, reload: again } = useLoad('tasks/' + t.id + '/offers');
  const [modal, setModal] = useState(null);
  const toast = useToast();
  if (!data) return <Loading error={error} onRetry={again} />;
  const refresh = () => { again(); reload(); };
  const act = async (o, what) => {
    try {
      const r = await api('offers/' + o.id + '/' + what, { method: 'POST' });
      if (what === 'approve') {
        const bad = (r.emails || []).filter((m) => m.error);
        toast(`${o.vendor_name} is confirmed for this task.` + (r.emails?.length ? (bad.length ? ` ${bad.length} email(s) could not be sent.` : ' Everyone who was asked has been emailed.') : '') + ' You can send the PO now.');
      }
      refresh();
    } catch (e) { toast(e.message, 'bad'); }
  };
  const done = ['done', 'cancelled'].includes(t.status);
  return (<>
    <div className="card-head">
      <p className="muted small">Offer this task to one or more vendors. Each gets a private link to accept or decline, with no password. Confirm one, and the others are told the job is filled.</p>
      {data.can_manage && !done && <button className="btn small" onClick={() => setModal('new')}>Offer to vendors</button>}
    </div>
    {data.offers.length === 0 ? <p className="muted">Not offered to anyone yet.</p> : (
      <div className="scroll">
        <table className="stack">
          <thead><tr><th>Vendor</th><th className="num">Offered</th><th>Status</th><th>Their reply</th><th></th></tr></thead>
          <tbody>
            {data.offers.map((o) => (
              <tr key={o.id}>
                <td data-l="Vendor"><a href={'#/vendors/' + o.vendor_id}><b>{o.vendor_name}</b></a>
                  <small className="block muted">Sent {date(o.created_at)}{o.emailed_at ? ' by email' : ''}{o.created_by_name ? ' · ' + o.created_by_name : ''}</small></td>
                <td data-l="Offered" className="num">{o.currency} {fmt(o.rate)}/{o.unit.toLowerCase()}<small className="block muted">{fmt(o.volume, 2)} {o.unit.toLowerCase()}s · {money(o.rate * o.volume, false, o.currency)}</small></td>
                <td data-l="Status"><span className={'badge of-' + o.status}>{OFFER_STATUSES[o.status]}</span>
                  {o.respond_by && o.status === 'pending' && <small className="block muted">Reply by {date(o.respond_by)}</small>}</td>
                <td data-l="Their reply">
                  {o.vendor_rate != null && <b className="block">Asks {o.currency} {fmt(o.vendor_rate)}/{o.unit.toLowerCase()}</b>}
                  {o.vendor_note ? <span className="pre">{o.vendor_note}</span> : !o.responded_at && <span className="muted">—</span>}
                  {o.responded_at && <small className="block muted">{date(o.responded_at)}</small>}
                </td>
                <td className="row-actions">
                  {data.can_manage && ['pending', 'accepted'].includes(o.status) && <>
                    <button className="link" onClick={() => act(o, 'approve')}>{o.vendor_rate != null ? 'Confirm at their rate' : 'Confirm'}</button>
                    <button className="link danger" onClick={() => act(o, 'withdraw')}>Withdraw</button>
                  </>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
    {modal === 'new' && <OfferForm t={t} emailReady={data.email_ready} onClose={() => setModal(null)} onSent={(r) => { setModal(r); refresh(); }} />}
    {modal?.sent && (
      <Modal title="Offer sent" onClose={() => setModal(null)} wide>
        <ul className="sent-list">
          {modal.sent.map((s) => (
            <li key={s.vendor_id}>
              <b>{s.vendor_name}</b> {s.emailed ? <span className="badge of-approved">Emailed</span> : s.error ? <span className="badge of-declined">{s.error}</span> : <span className="muted small">Send them this link:</span>}
              {!s.emailed && <CopyLink url={s.url} />}
            </li>
          ))}
        </ul>
        <p className="hint">Each link is private to that vendor. Replies show on this tab, and you get a notification.</p>
        <div className="actions"><button className="btn" onClick={() => setModal(null)}>Done</button></div>
      </Modal>
    )}
  </>);
}

function OfferForm({ t, emailReady, onClose, onSent }) {
  const { data: vendors } = useLoad('vendors');
  const line = t.services.find((l) => l.kind === 'vendor') || t.project_services.find((s) => s.source_lang === t.source_lang && s.target_lang === t.target_lang) || {};
  const [filter, setFilter] = useState('pair');
  const matches = (v) => (v.rates || []).find((r) => (!t.source_lang || r.source === t.source_lang) && (!t.target_lang || r.target === t.target_lang)
    && (!t.task_type || r.service === t.task_type)) || (v.rates || []).find((r) => r.source === t.source_lang && r.target === t.target_lang);
  const list = useMemo(() => (vendors || []).filter((v) => v.status !== 'inactive')
    .map((v) => ({ ...v, match: matches(v) }))
    .filter((v) => filter === 'all' || !t.source_lang || v.match)
    .sort((a, b) => (b.match ? 1 : 0) - (a.match ? 1 : 0) || (b.avg_rating || 0) - (a.avg_rating || 0) || a.name.localeCompare(b.name)), [vendors, filter]);
  if (!vendors) return <Modal title="Offer to vendors" onClose={onClose}><Loading /></Modal>;
  return (
    <FormModal
      xwide
      title={'Offer “' + (t.title || t.task_type) + '” to vendors'}
      submitLabel="Send offer"
      initial={{ vendor_ids: [], rate: line.rate ? String(Number(line.rate)) : '', rates: {}, unit: line.unit || line.price_unit || 'Word', volume: line.volume ? String(Number(line.volume)) : '',
        currency: t.currency || 'USD', respond_by: '', message: '', send_email: emailReady }}
      onClose={onClose}
      onSubmit={async (v) => {
        if (!v.vendor_ids.length) throw new Error('Tick at least one vendor.');
        const r = await api('tasks/' + t.id + '/offers', { method: 'POST', body: v });
        onSent(r);
        return false;
      }}
    >
      {(v, set, setV) => (<>
        <div className="full">
          <div className="inline between">
            <b>Vendors</b>
            {t.source_lang && (
              <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Which vendors">
                <option value="pair">Working in {t.source_lang} → {t.target_lang}</option>
                <option value="all">All vendors</option>
              </select>
            )}
          </div>
          {list.length === 0 ? <p className="muted small">No vendor has a rate for this pair. Choose “All vendors”, or add rates on the vendor pages.</p> : (
            <div className="pick-list">
              {list.map((x) => {
                const on = v.vendor_ids.includes(x.id);
                return (
                  <label key={x.id} className={'pick' + (on ? ' on' : '')}>
                    <input type="checkbox" checked={on} onChange={(e) => setV({ ...v, vendor_ids: e.target.checked ? [...v.vendor_ids, x.id] : v.vendor_ids.filter((i) => i !== x.id),
                      rates: e.target.checked && x.match ? { ...v.rates, [x.id]: String(Number(x.match.rate)) } : v.rates })} />
                    <span><b>{x.name}</b>{x.status === 'testing' && <span className="badge"> Testing</span>}
                      <small className="block muted">{x.match ? `${x.match.service}: ${x.match.currency || x.currency || ''} ${fmt(x.match.rate)}/${x.match.unit.toLowerCase()}` : 'No rate for this pair'}
                        {x.avg_rating ? ` · ★ ${Number(x.avg_rating).toFixed(1)}` : ''}{+x.open_tasks ? ` · ${x.open_tasks} open` : ''}{!x.email ? ' · no email' : ''}</small></span>
                    {on && <input className="pick-rate" inputMode="decimal" aria-label={'Rate for ' + x.name} placeholder={v.rate || 'Rate'} value={v.rates[x.id] ?? ''}
                      onClick={(e) => e.preventDefault()} onChange={(e) => setV({ ...v, rates: { ...v.rates, [x.id]: e.target.value } })} />}
                  </label>
                );
              })}
            </div>
          )}
        </div>
        <Field label="Rate" hint="(used when a vendor has none above)"><input inputMode="decimal" value={v.rate} onChange={set('rate')} /></Field>
        <Field label="Unit"><select value={v.unit} onChange={set('unit')}>{PRICE_UNITS.map((u) => <option key={u}>{u}</option>)}</select></Field>
        <Field label="Volume"><input inputMode="decimal" value={v.volume} onChange={set('volume')} required /></Field>
        <Field label="Currency"><input value={v.currency} onChange={set('currency')} maxLength={3} required /></Field>
        <Field label="Reply by" hint="(optional)"><input type="datetime-local" value={v.respond_by} onChange={set('respond_by')} /></Field>
        <Field label="Message" full><textarea rows={3} value={v.message} onChange={set('message')} placeholder="Anything they should know before accepting: file type, CAT tool, reference material…" /></Field>
        <label className="check full">
          <input type="checkbox" checked={v.send_email} disabled={!emailReady} onChange={set('send_email')} />
          <span>{emailReady ? 'Email each vendor their private link' : 'Email sending isn’t set up (Settings → Email). You’ll get links to send yourself.'}</span>
        </label>
      </>)}
    </FormModal>
  );
}

/** On a vendor's page: a link to their portal, and a way to end all links. */
export function PortalLinkButton({ vendorId, canRevoke }) {
  const [link, setLink] = useState(null);
  const toast = useToast();
  return (<>
    <button className="btn ghost" onClick={async () => { try { setLink(await api('vendors/' + vendorId + '/portal-link', { method: 'POST' })); } catch (e) { toast(e.message, 'bad'); } }}>Portal link</button>
    {link && (
      <Modal title="Vendor portal link" onClose={() => setLink(null)}>
        <p>The vendor opens this link to see their offers and jobs, download files, upload deliveries and print POs. No password is needed, so send it only to them.</p>
        <CopyLink url={link.url} />
        <p className="hint">Works until {date(link.expires_at)}. Change how long links last in Settings → Vendor portal.</p>
        <div className="actions">
          {canRevoke && <button className="btn ghost danger-text" onClick={async () => { await api('vendors/' + vendorId + '/portal-revoke', { method: 'POST' }); toast('Every link for this vendor has stopped working.'); setLink(null); }}>End all links</button>}
          <button className="btn" onClick={() => setLink(null)}>Done</button>
        </div>
      </Modal>
    )}
  </>);
}
