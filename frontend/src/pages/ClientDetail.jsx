import React, { useState } from 'react';
import { api } from '../api.js';
import { STAGES, money, date, stageLabel, clientTypeLabel, websiteList, websiteLabel } from '../format.js';
import { Confirm, Loading, StageBadge, useLoad, useToast } from '../ui.jsx';
import { useSession } from '../session.js';
import { ClientForm, DealForm, PurchaseForm } from '../forms.jsx';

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

  const spent = c.purchases.reduce((a, p) => a + Number(p.amount), 0);
  const open = c.deals.filter((d) => !['won', 'lost'].includes(d.stage));
  const openValue = open.reduce((a, d) => a + Number(d.value), 0);
  const first = c.purchases.length ? c.purchases[c.purchases.length - 1].purchase_date : null;
  const edit = c.can_edit;

  async function setStage(d, stage) {
    try {
      const r = await api('deals/' + d.id, { method: 'PATCH', body: { stage } });
      if (stage === 'won' && r.purchase_id) toast('Won! Added to the purchase history below.');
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
        <div className="kpi accent"><span>Total spent</span><b>{money(spent)}</b><small>{c.purchases.length} purchase{c.purchases.length === 1 ? '' : 's'}</small></div>
        <div className="kpi"><span>Open pipeline</span><b>{money(openValue)}</b><small>{open.length} open deal{open.length === 1 ? '' : 's'}</small></div>
        <div className="kpi"><span>Average purchase</span><b>{c.purchases.length ? money(spent / c.purchases.length) : '—'}</b><small>{first ? 'Client since ' + date(first) : 'No purchases yet'}</small></div>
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
          <h2>Purchase history</h2>
          {edit && <button className="btn small" onClick={() => setModal({ kind: 'purchase' })}>Record purchase</button>}
        </div>
        {c.purchases.length === 0 ? <p className="muted">No purchases yet. Won deals appear here automatically, and you can record other purchases by hand.</p> : (
          <div className="scroll">
            <table className="stack">
              <thead><tr><th>Date</th><th>Description</th><th>Invoice</th><th className="num">Amount</th><th></th></tr></thead>
              <tbody>
                {c.purchases.map((p) => (
                  <tr key={p.id}>
                    <td data-l="Date">{date(p.purchase_date)}</td>
                    <td data-l="Description">{p.description}{p.deal_id && <small className="block muted">From a won deal{p.created_by_name ? ' · ' + p.created_by_name : ''}</small>}</td>
                    <td data-l="Invoice">{p.invoice_no || <span className="muted">—</span>}</td>
                    <td data-l="Amount" className="num"><b>{money(p.amount)}</b></td>
                    <td className="row-actions">
                      {edit && <>
                        <button className="link" onClick={() => setModal({ kind: 'purchase', item: p })}>Edit</button>
                        <button className="link danger-text" onClick={() => setModal({ kind: 'delPurchase', item: p })}>Delete</button>
                      </>}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><td colSpan={3}>Total</td><td className="num"><b>{money(spent)}</b></td><td></td></tr></tfoot>
            </table>
          </div>
        )}
      </section>

      {modal?.kind === 'client' && <ClientForm client={c} onClose={close} onSaved={reload} />}
      {modal?.kind === 'deal' && <DealForm deal={modal.item} clientId={c.id} onClose={close} onSaved={(v, old) => {
        if (v.stage === 'won' && old?.stage !== 'won') toast('Won! Added to the purchase history below.');
        reload();
      }} />}
      {modal?.kind === 'purchase' && <PurchaseForm purchase={modal.item} clientId={c.id} onClose={close} onSaved={reload} />}
      {modal?.kind === 'delDeal' && <Confirm title="Delete deal?" text={`“${modal.item.title}” will be removed. A purchase already recorded from it stays in the history.`}
        onClose={close} onConfirm={async () => { await api('deals/' + modal.item.id, { method: 'DELETE' }); reload(); }} />}
      {modal?.kind === 'delPurchase' && <Confirm title="Delete purchase?" text={`${money(modal.item.amount)} on ${date(modal.item.purchase_date)} will be removed from the history.`}
        onClose={close} onConfirm={async () => { await api('purchases/' + modal.item.id, { method: 'DELETE' }); reload(); }} />}
      {modal?.kind === 'delClient' && <Confirm title={`Delete ${c.name}?`} text="This permanently deletes the client with all their deals and purchase history. This can't be undone."
        onClose={close} onConfirm={async () => { await api('clients/' + c.id, { method: 'DELETE' }); location.hash = '#/clients'; }} />}
    </>
  );
}
