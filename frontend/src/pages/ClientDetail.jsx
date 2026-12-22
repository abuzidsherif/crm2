import React, { useState } from 'react';
import { api } from '../api.js';
import { money, date, clientTypeLabel, websiteList, websiteLabel, leadStatusLabel, regionLabel, lookupName, mainCurrency, PAYMENT_METHODS } from '../format.js';
import { Confirm, Field, FormModal, Loading, useLoad, useToast } from '../ui.jsx';
import { QuotesSection } from './Quotes.jsx';
import { Documents, EmailComposer } from './Files.jsx';
import { CasesSection } from './Cases.jsx';
import { useSession } from '../session.js';
import { ClientForm, ContactForm, ProjectForm, useLookups } from '../forms.jsx';
import { ProjectTable } from './Projects.jsx';
import { Timeline } from './Activities.jsx';
import { InvoicesSection } from './Invoices.jsx';
import { ShareButton } from './Share.jsx';

export default function ClientDetail({ id }) {
  const { user } = useSession();
  const isAdmin = user.role === 'admin';
  const { data: c, error, reload } = useLoad('clients/' + id);
  const [modal, setModal] = useState(null); // { kind, item }
  const toast = useToast();
  const lookups = useLookups();
  const close = () => setModal(null);

  if (!c) return (
    <>
      <a className="back" href={location.hash.startsWith('#/leads') ? '#/leads' : '#/clients'}>← {location.hash.startsWith('#/leads') ? 'Leads' : 'Clients'}</a>
      <Loading error={error} onRetry={reload} />
    </>
  );

  const live = c.projects.filter((p) => p.status !== 'cancelled');
  const spent = live.reduce((a, p) => a + Number(p.total_base), 0);
  const open = c.quotes.filter((q) => ['draft', 'sent', 'negotiation'].includes(q.status));
  const openValue = open.reduce((a, q) => a + Number(q.value_base), 0);
  const first = live.map((p) => p.start_date || p.created_at).filter(Boolean).sort()[0] ?? null;
  const edit = c.can_edit;
  const isLead = c.lead_status !== 'converted';
  const kindWord = isLead ? 'lead' : 'client';

  async function convert() {
    try { await api('clients/' + c.id + '/convert', { method: 'POST' }); toast(c.name + ' is now a client.'); if (location.hash.startsWith('#/leads/')) location.hash = '#/clients/' + c.id; else reload(); }
    catch (e) { toast(e.message, 'bad'); }
  }



  return (
    <>
      <a className="back" href={isLead ? '#/leads' : '#/clients'}>← {isLead ? 'Leads' : 'Clients'}</a>
      <header className="page-head">
        <div>
          <h1>{c.name} <span className={'badge lead-' + c.lead_status}>{isLead ? 'Lead: ' + leadStatusLabel(c.lead_status) : 'Client'}</span>
            {c.client_type && <span className={'badge type-' + c.client_type}>{clientTypeLabel(c.client_type)}</span>}</h1>
          <p className="muted">{[c.company, c.country, regionLabel(c.region)].filter(Boolean).join(' · ') || 'No company details recorded'}
            {!isLead && c.converted_at && <> · Client since {date(c.converted_at)}</>}</p>
        </div>
        {edit && (
          <div className="tools">
            {isLead && <button className="btn" onClick={convert}>Convert to client</button>}
            <button className="btn ghost" onClick={() => setModal({ kind: 'email' })}>Email</button>
            <button className="btn ghost" onClick={() => setModal({ kind: 'client' })}>Edit {kindWord}</button>
            {c.can_share && <ShareButton type="client" id={c.id} />}
            {c.can_delete && <button className="btn ghost danger-text" onClick={() => setModal({ kind: 'delClient' })}>Delete</button>}
          </div>
        )}
      </header>

      <section className="kpis">
        <div className="kpi accent"><span>Total project value</span><b>{money(spent)}</b><small>{live.length} project{live.length === 1 ? '' : 's'}</small></div>
        <div className="kpi"><span>Open quotes</span><b>{money(openValue)}</b><small>{open.length} open quote{open.length === 1 ? '' : 's'}</small></div>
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
          <h2>Company details</h2>
          <dl className="details">
            <Detail label="Lead source" value={lookupName(lookups, 'lead_source', c.lead_source_id)} />
            <Detail label="Company type" value={lookupName(lookups, 'company_type', c.company_type_id)} />
            <Detail label="Industry" value={lookupName(lookups, 'industry', c.industry_id)} />
            <Detail label="Class" value={lookupName(lookups, 'company_class', c.company_class_id)} />
            <Detail label="Size" value={c.company_size && c.company_size + ' employees'} />
            <Detail label="Billing currency" value={c.currency || mainCurrency()} />
            <Detail label="Address" value={c.address} />
            <Detail label="Billing address" value={c.billing_address} />
            <Detail label="Added by" value={c.created_by_name && c.created_by_name + ', ' + date(c.created_at)} />
          </dl>
        </div>
        <div>
          <h2>Online</h2>
          {(() => {
            const links = [...websiteList(c.websites), c.linkedin, c.facebook, c.twitter].filter(Boolean);
            return links.length ? (
              <ul className="links">{links.map((w) => (
                <li key={w}>{/^https?:\/\//i.test(w) ? <a href={w} target="_blank" rel="noopener noreferrer">{websiteLabel(w)}</a> : w}</li>
              ))}</ul>
            ) : <p className="muted">No websites or profiles recorded.</p>;
          })()}
          {c.notes && <><h2>About</h2><p className="pre">{c.notes}</p></>}
        </div>
      </section>

      <section className="card">
        <div className="card-head"><h2>Services and rates</h2></div>
        {c.language_pairs.length === 0 ? <p className="muted">No language pairs recorded. Add them with “Edit {kindWord}”.</p> : (
          <div className="scroll">
            <table className="stack">
              <thead><tr><th>Language pair</th><th>Service</th><th className="num">Rate</th><th>Unit</th></tr></thead>
              <tbody>
                {c.language_pairs.map((p) => (
                  <tr key={p.source + '>' + p.target + '>' + p.service}>
                    <td data-l="Language pair"><b>{p.source} → {p.target}</b></td>
                    <td data-l="Service">{p.service || <span className="muted">—</span>}</td>
                    <td data-l="Rate" className="num">{p.rate !== null && p.rate !== '' ? <>{String(Number(p.rate))} <small className="muted">{p.currency || c.currency || mainCurrency()}</small></> : <span className="muted">—</span>}</td>
                    <td data-l="Unit">{p.unit ? 'per ' + p.unit : <span className="muted">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <PaymentMethods c={c} reload={reload} />

      <section className="card">
        <div className="card-head">
          <h2>Contacts</h2>
          {edit && <button className="btn small" onClick={() => setModal({ kind: 'contact' })}>Add contact</button>}
        </div>
        {c.contacts.length === 0 ? <p className="muted">No contacts yet.</p> : (
          <div className="scroll">
            <table className="stack">
              <thead><tr><th>Name</th><th>Email</th><th>Phone</th><th>Country</th><th></th></tr></thead>
              <tbody>
                {c.contacts.map((ct) => (
                  <tr key={ct.id}>
                    <td data-l="Name"><b>{ct.name}</b>{!!Number(ct.is_primary) && <span className="badge small-badge">Main</span>}
                      {ct.job_title && <small className="block muted">{ct.job_title}</small>}</td>
                    <td data-l="Email">{ct.email ? <a href={'mailto:' + ct.email}>{ct.email}</a> : <span className="muted">—</span>}</td>
                    <td data-l="Phone">{[ct.mobile_phone, ct.office_phone].filter(Boolean).map((ph, i) => <a key={i} className="block" href={'tel:' + ph}>{ph}</a>)}
                      {!ct.mobile_phone && !ct.office_phone && <span className="muted">—</span>}</td>
                    <td data-l="Country">{ct.country || <span className="muted">—</span>}
                      {ct.linkedin && <a className="block" href={ct.linkedin} target="_blank" rel="noopener noreferrer">LinkedIn</a>}
                      {ct.skype && <small className="block muted">Skype/Teams: {ct.skype}</small>}</td>
                    <td className="row-actions">
                      {edit && <>
                        <button className="link" onClick={() => setModal({ kind: 'contact', item: ct })}>Edit</button>
                        <button className="link danger-text" onClick={() => setModal({ kind: 'delContact', item: ct })}>Delete</button>
                      </>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Timeline type="client" id={c.id} />

      <Notes c={c} reload={reload} />

      <Documents owner="client" id={c.id} canUpload={edit} />
      <CasesSection filter={{ client: c.id }} defaults={{ client_id: c.id }} contacts={c.contacts} />

      <QuotesSection c={c} reload={reload} />

      <section className="card">
        <div className="card-head">
          <h2>Projects</h2>
          {edit && <button className="btn small" onClick={() => setModal({ kind: 'project' })}>New project</button>}
        </div>
        {c.projects.length === 0
          ? <p className="muted">No projects yet. Accepted quotes become projects automatically, and you can add projects by hand.</p>
          : <ProjectTable rows={c.projects} />}
      </section>

      {c.lead_status === 'converted' && <InvoicesSection kind="client" partyId={c.id} canCreate={edit} />}

      {modal?.kind === 'contact' && <ContactForm clientId={c.id} contact={modal.item} onClose={close} onSaved={reload} />}
      {modal?.kind === 'delContact' && <Confirm title={`Delete ${modal.item.name}?`} text="This contact will be removed from this company."
        onClose={close} onConfirm={async () => { await api('contacts/' + modal.item.id, { method: 'DELETE' }); reload(); }} />}
      {modal?.kind === 'email' && <EmailComposer kind="client" id={c.id} onClose={close} />}
      {modal?.kind === 'client' && <ClientForm client={c} onClose={close} onSaved={reload} />}
      {modal?.kind === 'project' && <ProjectForm clientId={c.id} onClose={close} onSaved={(id) => { location.hash = '#/projects/' + id; }} />}
      {modal?.kind === 'delClient' && <Confirm title={`Delete ${c.name}?`} text={`This permanently deletes the ${kindWord} with all their contacts, notes, quotes, projects and invoices. This can't be undone.`}
        onClose={close} onConfirm={async () => { await api('clients/' + c.id, { method: 'DELETE' }); location.hash = isLead ? '#/leads' : '#/clients'; }} />}
    </>
  );
}

function Detail({ label, value }) {
  return <><dt>{label}</dt><dd>{value || <span className="muted">—</span>}</dd></>;
}

/** Notes written by the team about this lead or client, newest first. */
function Notes({ c, reload }) {
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [del, setDel] = useState(null);
  async function add(e) {
    e.preventDefault();
    setBusy(true);
    try { await api('clients/' + c.id + '/notes', { method: 'POST', body: { title, body } }); setTitle(''); setBody(''); reload(); }
    catch (err) { toast(err.message, 'bad'); }
    setBusy(false);
  }
  return (
    <section className="card">
      <div className="card-head"><h2>Notes</h2></div>
      <form className="note-form" onSubmit={add}>
        <input aria-label="Note title" placeholder="Title, e.g. Call with vendor manager" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} />
        <textarea aria-label="Note" rows={2} placeholder="What happened, what's next…" value={body} onChange={(e) => setBody(e.target.value)} maxLength={10000} />
        <button className="btn small" disabled={busy}>{busy ? 'Saving…' : 'Add note'}</button>
      </form>
      {c.client_notes.length === 0 ? <p className="muted">No notes yet.</p> : (
        <ul className="note-list">
          {c.client_notes.map((n) => (
            <li key={n.id}>
              <div className="note-head">
                <b>{n.title}</b>
                <small className="muted">{n.author_name || 'Former user'} · {date(n.created_at)}</small>
                {n.can_delete && <button className="link danger-text" onClick={() => setDel(n)}>Delete</button>}
              </div>
              {n.body && <p className="pre">{n.body}</p>}
            </li>
          ))}
        </ul>
      )}
      {del && <Confirm title="Delete note?" text={`“${del.title}” will be removed.`} onClose={() => setDel(null)}
        onConfirm={async () => { await api('notes/' + del.id, { method: 'DELETE' }); reload(); }} />}
    </section>
  );
}

/** How the client pays: method, details (account, PayPal address, PO rules) and which one is the default. */
function PaymentMethods({ c, reload }) {
  const [edit, setEdit] = useState(null);
  const [del, setDel] = useState(null);
  const toast = useToast();
  const items = c.payment_methods || [];
  if (!c.can_edit && items.length === 0) return null;
  return (
    <section className="card">
      <div className="card-head">
        <h2>How they pay</h2>
        {c.can_edit && <button className="btn small ghost" onClick={() => setEdit({ method: PAYMENT_METHODS[0] || 'Bank transfer', details: '', is_default: items.length === 0 })}>Add payment method</button>}
      </div>
      {items.length === 0 ? <p className="muted">No payment methods recorded. Add how this client pays you, for example bank transfer with their reference rules.</p> : (
        <ul className="pay-list">
          {items.map((p) => (
            <li key={p.id}>
              <div>
                <b>{p.method}</b> {+p.is_default === 1 && <span className="badge">Default</span>}
                {p.details && <p className="pre small">{p.details}</p>}
              </div>
              {c.can_edit && (
                <span className="row-actions">
                  {+p.is_default !== 1 && <button className="link" onClick={async () => { await api('client-payments/' + p.id, { method: 'PATCH', body: { is_default: true } }); reload(); }}>Make default</button>}
                  <button className="link" onClick={() => setEdit({ ...p, is_default: +p.is_default === 1 })}>Edit</button>
                  <button className="link danger-text" onClick={() => setDel(p)}>Delete</button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {edit && (
        <FormModal title={edit.id ? 'Edit payment method' : 'Add payment method'} initial={{ method: edit.method, details: edit.details || '', is_default: edit.is_default }}
          onClose={() => setEdit(null)}
          onSubmit={async (v) => {
            await api(edit.id ? 'client-payments/' + edit.id : `clients/${c.id}/payments`, { method: edit.id ? 'PATCH' : 'POST', body: v });
            toast('Payment method saved.'); reload();
          }}>
          {(v, set, setV) => (<>
            <Field label="Method">
              <select value={v.method} onChange={set('method')}>
                {[...PAYMENT_METHODS, ...(v.method && !PAYMENT_METHODS.includes(v.method) ? [v.method] : [])].map((m) => <option key={m}>{m}</option>)}
              </select>
            </Field>
            <label className="check"><input type="checkbox" checked={!!v.is_default} onChange={(e) => setV({ ...v, is_default: e.target.checked })} /><span>Default for this client</span></label>
            <Field label="Details" full hint="Account, PayPal address, PO or reference rules, payment terms"><textarea rows={4} value={v.details} onChange={set('details')} maxLength={2000} /></Field>
          </>)}
        </FormModal>
      )}
      {del && <Confirm title={`Delete ${del.method}?`} text="This only removes it from the client's record." onClose={() => setDel(null)}
        onConfirm={async () => { await api('client-payments/' + del.id, { method: 'DELETE' }); reload(); }} />}
    </section>
  );
}
