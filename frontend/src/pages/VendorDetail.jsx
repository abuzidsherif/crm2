import React, { useState } from 'react';
import { api } from '../api.js';
import { money, date, stars, vendorStatusLabel, vendorTypeLabel, websiteLabel, taskStatusLabel, mainCurrency } from '../format.js';
import { Confirm, Loading, useLoad } from '../ui.jsx';
import { VendorForm } from '../forms.jsx';
import { InvoicesSection } from './Invoices.jsx';
import { useSession, can } from '../session.js';
import { Timeline } from './Activities.jsx';
import { Documents, EmailComposer } from './Files.jsx';
import { PortalLinkButton } from './Offers.jsx';
import { CasesSection } from './Cases.jsx';

function Detail({ label, value }) {
  return <><dt>{label}</dt><dd>{value || <span className="muted">—</span>}</dd></>;
}

export default function VendorDetail({ id }) {
  const { data: v, error, reload } = useLoad('vendors/' + id);
  const { user } = useSession();
  const [modal, setModal] = useState(null);
  if (!v) return (<><a className="back" href="#/vendors">← All vendors</a><Loading error={error} onRetry={reload} /></>);

  const live = v.tasks.filter((t) => t.status !== 'cancelled');
  const open = live.filter((t) => ['todo', 'in_progress', 'on_hold'].includes(t.status));
  // Totals per currency, since projects can be in different currencies.
  const paid = {};
  live.forEach((t) => { if (t.vendor_cost != null) paid[t.currency] = (paid[t.currency] || 0) + Number(t.vendor_cost); });
  const paidList = Object.entries(paid);
  const link = (u) => u && <a href={u} target="_blank" rel="noopener noreferrer">{websiteLabel(u)}</a>;

  return (
    <>
      <a className="back" href="#/vendors">← All vendors</a>
      <header className="page-head">
        <div>
          <h1>{v.name} <span className={'badge vs-' + v.status}>{vendorStatusLabel(v.status)}</span></h1>
          <p className="muted">{[vendorTypeLabel(v.vendor_type), v.company && v.company !== v.name && v.company, v.native_language && 'Native ' + v.native_language, v.country].filter(Boolean).join(' · ')}</p>
        </div>
        <div className="tools">
          <button className="btn ghost" onClick={() => setModal('email')}>Email</button>
          {(can(user, 'vendors.manage') || can(user, 'projects.all')) && <PortalLinkButton vendorId={v.id} canRevoke={can(user, 'vendors.manage')} />}
          <button className="btn ghost" onClick={() => setModal('edit')} hidden={v.can_edit === false}>Edit vendor</button>
          {v.can_delete && <button className="btn ghost danger-text" onClick={() => setModal('delete')}>Delete</button>}
        </div>
      </header>

      <section className="kpis">
        <div className="kpi accent"><span>Rating</span><b className="stars-read">{v.avg_rating ? stars(v.avg_rating) : '—'}</b><small>{v.rated ? `${v.avg_rating} from ${v.rated} rated task${v.rated === 1 ? '' : 's'}` : 'No rated tasks yet'}</small></div>
        <div className="kpi"><span>Tasks</span><b>{live.length}</b><small>{open.length} open</small></div>
        <div className="kpi"><span>Paid for tasks</span><b>{paidList.length ? money(paidList[0][1], false, paidList[0][0]) : '—'}</b>
          <small>{paidList.length > 1 ? paidList.slice(1).map(([c, a]) => money(a, false, c)).join(' + ') : 'Total vendor cost on tasks'}</small></div>
        <div className="kpi contact">
          <span>Contact</span>
          {v.email ? <a href={'mailto:' + v.email}>{v.email}</a> : <small className="muted">No email</small>}
          {v.mobile_phone ? <a href={'tel:' + v.mobile_phone}>{v.mobile_phone}</a> : v.office_phone ? <a href={'tel:' + v.office_phone}>{v.office_phone}</a> : <small className="muted">No phone</small>}
        </div>
      </section>

      <section className="card profile">
        <div>
          <h2>Details</h2>
          <dl className="details">
            <Detail label="Office phone" value={v.office_phone} />
            <Detail label="Website" value={link(v.website)} />
            <Detail label="Profile" value={link(v.linkedin)} />
            <Detail label="Address" value={v.address} />
            <Detail label="Added by" value={v.created_by_name && v.created_by_name + ', ' + date(v.created_at)} />
          </dl>
        </div>
        <div>
          <h2>Payment</h2>
          <dl className="details">
            <Detail label="Currency" value={v.currency || mainCurrency()} />
            <Detail label="Method" value={v.payment_method} />
            <Detail label="Billing address" value={v.billing_address} />
            {'payment_details' in v && <Detail label="Details" value={v.payment_details} />}
          </dl>
          {v.notes && <><h2>Notes</h2><p className="pre">{v.notes}</p></>}
        </div>
      </section>

      <section className="card">
        <div className="card-head"><h2>Services and rates</h2></div>
        {v.rates.length === 0 ? <p className="muted">No rates recorded. Add them with “Edit vendor”.</p> : (
          <div className="scroll">
            <table className="stack">
              <thead><tr><th>Language pair</th><th>Service</th><th className="num">Rate</th><th>Unit</th></tr></thead>
              <tbody>
                {v.rates.map((r) => (
                  <tr key={r.source + '>' + r.target + '>' + r.service}>
                    <td data-l="Language pair"><b>{r.source} → {r.target}</b></td>
                    <td data-l="Service">{r.service || <span className="muted">—</span>}</td>
                    <td data-l="Rate" className="num">{r.rate != null ? <>{String(Number(r.rate))} <small className="muted">{r.currency || v.currency || mainCurrency()}</small></> : <span className="muted">—</span>}</td>
                    <td data-l="Unit">{r.unit ? 'per ' + r.unit : <span className="muted">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <div className="card-head"><h2>Tasks</h2></div>
        {v.tasks.length === 0 ? <p className="muted">No tasks yet. Assign this vendor to a task from a project's Tasks tab.</p> : (
          <div className="scroll">
            <table className="stack">
              <thead><tr><th>Project</th><th>Task</th><th>Due</th><th>Status</th><th className="num">Cost</th><th>Rating</th></tr></thead>
              <tbody>
                {v.tasks.map((t) => (
                  <tr key={t.id}>
                    <td data-l="Project"><a href={'#/projects/' + t.project_id}><b>#{t.project_no}</b>{t.project_title ? ' ' + t.project_title : ''}</a><small className="block muted">{t.client_name}</small></td>
                    <td data-l="Task"><a href={'#/tasks/' + t.id}>{t.title || t.task_type}</a>{t.source_lang && <small className="block muted">{t.source_lang} → {t.target_lang}</small>}</td>
                    <td data-l="Due">{t.due_date ? date(t.due_date) : <span className="muted">—</span>}</td>
                    <td data-l="Status"><span className={'badge ts-' + t.status}>{taskStatusLabel(t.status)}</span></td>
                    <td data-l="Cost" className="num">{t.vendor_cost != null ? <>{money(t.vendor_cost, false, t.currency)}{t.lines_summary && <small className="block muted">{t.lines_summary}</small>}</> : <span className="muted">—</span>}</td>
                    <td data-l="Rating">{t.rating ? <span className="stars-read">{stars(t.rating)}</span> : <span className="muted">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Timeline type="vendor" id={v.id} />

      <Documents owner="vendor" id={v.id} hint="CV, NDA, certificates, test results…" />
      <CasesSection filter={{ vendor: v.id }} defaults={{ vendor_id: v.id }} />

      {can(user, 'vendor_invoices') && <InvoicesSection kind="vendor" partyId={v.id} canCreate />}

      {modal === 'email' && <EmailComposer kind="vendor" id={v.id} onClose={() => setModal(null)} />}
      {modal === 'edit' && <VendorForm vendor={v} onClose={() => setModal(null)} onSaved={reload} />}
      {modal === 'delete' && <Confirm title={`Delete ${v.name}?`} text="The vendor and their rates are deleted. Their tasks stay on the projects, without a vendor. If you just stopped working with them, set the status to Inactive instead."
        onClose={() => setModal(null)} onConfirm={async () => { await api('vendors/' + v.id, { method: 'DELETE' }); location.hash = '#/vendors'; }} />}
    </>
  );
}
