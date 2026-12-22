import React, { useState } from 'react';
import { api } from '../api.js';
import { useSession, flag } from '../session.js';
import { Confirm, Field, FormModal, Loading, useLoad, useToast } from '../ui.jsx';
import { CompanySettings } from './Invoices.jsx';
import { EmailLog, Documents } from './Files.jsx';

/* Settings: company details, connections to outside services (Amazon SES, file storage), and logs. */

export const SETTINGS_TABS = [
  { id: 'company', label: 'Company' },
  { id: 'email', label: 'Email (Amazon SES)' },
  { id: 'storage', label: 'File storage' },
  { id: 'portal', label: 'Vendor portal' },
  { id: 'reminders', label: 'Reminders' },
  { id: 'documents', label: 'Company documents' },
  { id: 'roles', label: 'Roles & permissions' },
  { id: 'log', label: 'Email log' },
  { id: 'audit', label: 'Audit log' },
];

export default function Settings({ tab = 'company' }) {
  const { user } = useSession();
  // People without the Settings right reach this page only for company documents.
  const tabs = flag(user, 'settings') ? SETTINGS_TABS : SETTINGS_TABS.filter((t) => t.id === 'documents');
  if (!tabs.some((t) => t.id === tab)) tab = tabs[0].id;
  return (
    <>
      <header className="page-head">
        <div>
          <h1>Settings</h1>
          <p className="muted">{flag(user, 'settings') ? 'Company details, company documents, and the services the CRM connects to.' : 'Templates, policies, certificates and other files for the whole team.'}</p>
        </div>
      </header>
      <div className="tabs" role="tablist" aria-label="Settings">
        {tabs.map((t) => (
          <a key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} href={'#/settings/' + t.id}>{t.label}</a>
        ))}
      </div>
      {tab === 'company' && <CompanySettings />}
      {tab === 'email' && <EmailSettings />}
      {tab === 'storage' && <StorageSettings />}
      {tab === 'portal' && <PortalSettings />}
      {tab === 'roles' && <RolesSettings />}
      {tab === 'log' && <EmailLog title="Every email sent from the CRM" />}
      {tab === 'audit' && <AuditLog />}
      {tab === 'reminders' && <ReminderSettings />}
      {tab === 'documents' && <Documents owner="company" canUpload={flag(user, 'company_docs')} title="Company documents"
        types={['Policy', 'Template', 'Certificate', 'Contract', 'Style guide', 'Glossary / TM', 'Other']} hint="Templates, policies, certificates and other files for the whole team" />}
    </>
  );
}

/** Shared form for one group of connection settings. */
function ConnForm({ keys, children, testLabel, onTest }) {
  const { data, error, reload } = useLoad('connections');
  const [v, setV] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const toast = useToast();
  if (data && !v) setV(Object.fromEntries(keys.map((k) => [k, data[k] ?? ''])));
  if (!data || !v) return <Loading error={error} onRetry={reload} />;
  const set = (k) => (e) => setV((o) => ({ ...o, [k]: e.target.type === 'checkbox' ? (e.target.checked ? '1' : '0') : e.target.value }));
  const locked = (k) => (data.locked || []).includes(k);
  const save = async () => {
    const body = Object.fromEntries(keys.filter((k) => !locked(k)).map((k) => [k, v[k]]));
    await api('connections', { method: 'PATCH', body });
  };
  return (
    <section className="card">
      <form onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true); setMsg(null);
        try { await save(); toast('Saved.'); setV(null); reload(); } catch (x) { setMsg({ bad: true, text: x.message }); }
        setBusy(false);
      }}>
        {children({ v, set, data, locked })}
        {msg && <p className={msg.bad ? 'form-error' : 'form-ok'} role="status">{msg.text}</p>}
        <div className="actions left">
          <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
          {onTest && <button type="button" className="btn ghost" disabled={busy} onClick={async () => {
            setBusy(true); setMsg(null);
            try { await save(); const r = await onTest(v); setMsg({ text: r }); setV(null); reload(); }
            catch (x) { setMsg({ bad: true, text: x.message }); }
            setBusy(false);
          }}>{testLabel}</button>}
        </div>
      </form>
    </section>
  );
}

function Secret({ label, k, v, set, data, locked }) {
  return (
    <Field label={label} hint={locked(k) ? '(set in crm-config.php)' : data[k] ? '(saved; type a new one to replace it)' : ''}>
      <input type="password" autoComplete="new-password" value={v[k]} onChange={set(k)} disabled={locked(k)} placeholder={data[k] ? data[k] : ''} />
    </Field>
  );
}

const EMAIL_KEYS = ['ses_region', 'ses_access_key_id', 'ses_secret_access_key', 'email_from', 'email_from_name', 'email_send_as_user', 'email_bcc_sender', 'email_signature'];

function EmailSettings() {
  const { user } = useSession();
  const [to, setTo] = useState(user.email);
  return (
    <ConnForm keys={EMAIL_KEYS} testLabel="Save and send a test email"
      onTest={async () => { const r = await api('connections/test-email', { method: 'POST', body: { to } }); return `Test email sent to ${to} from ${r.from}. Check the inbox (and spam folder).`; }}>
      {({ v, set, data, locked }) => (<>
        <div className="card-head"><h2>Amazon SES</h2>{data.email_ready ? <span className="badge st-accepted">Connected</span> : <span className="badge">Not set up</span>}</div>
        <p className="muted">Quotes, invoices, purchase orders and vendor offers are sent through your Amazon SES account. Every email is logged, and a copy goes to the sender.</p>
        <details className="howto">
          <summary>How to set up Amazon SES</summary>
          <ol>
            <li>In the AWS console, open <b>Amazon SES</b> and pick a region (for example <code>eu-west-1</code>, Ireland). Use the same region below.</li>
            <li>Under <b>Identities</b>, create an identity for <b>your domain</b> and add the DKIM records it shows to your domain's DNS. Wait until it says <b>Verified</b>.</li>
            <li>Under <b>Account dashboard</b>, <b>request production access</b>. Until it's approved, SES only sends to verified addresses.</li>
            <li>In <b>IAM</b>, create a user (for example <code>crm-ses</code>) with only the permission <code>ses:SendEmail</code> and <code>ses:SendRawEmail</code>, then create an <b>access key</b> for it.</li>
            <li>Paste the access key ID and secret below, and send a test email.</li>
          </ol>
        </details>
        <div className="form-grid">
          <Field label="Region" hint={locked('ses_region') ? '(set in crm-config.php)' : ''}><input value={v.ses_region} onChange={set('ses_region')} placeholder="eu-west-1" disabled={locked('ses_region')} /></Field>
          <Field label="Access key ID"><input value={v.ses_access_key_id} onChange={set('ses_access_key_id')} placeholder="AKIA…" disabled={locked('ses_access_key_id')} autoComplete="off" /></Field>
          <Secret label="Secret access key" k="ses_secret_access_key" v={v} set={set} data={data} locked={locked} />
          <Field label="From address" hint="(on your verified domain)"><input type="email" value={v.email_from} onChange={set('email_from')} placeholder="projects@yourcompany.com" disabled={locked('email_from')} /></Field>
          <Field label="From name"><input value={v.email_from_name} onChange={set('email_from_name')} placeholder="Your company" /></Field>
          <div />
          <label className="check full"><input type="checkbox" checked={v.email_send_as_user === '1'} onChange={set('email_send_as_user')} />
            Send from the person's own address when it's on the same domain (otherwise the From address above, with replies to the person)</label>
          <label className="check full"><input type="checkbox" checked={v.email_bcc_sender === '1'} onChange={set('email_bcc_sender')} />
            Send a copy (Bcc) to the person who sent it, so it's in their Gmail</label>
          <Field label="Signature added to every email" hint="(optional)" full><textarea rows={3} value={v.email_signature} onChange={set('email_signature')} /></Field>
          <Field label="Send the test email to" full><input type="email" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        </div>
        <p className="muted small">Secret keys are stored encrypted, and are never shown again after saving. You can also put any of these in crm-config.php on the server instead (for example <code>'ses_secret_access_key' =&gt; '…'</code>); values there win.</p>
      </>)}
    </ConnForm>
  );
}

const STORAGE_KEYS = ['storage_driver', 's3_bucket', 's3_region', 's3_endpoint', 's3_access_key_id', 's3_secret_access_key', 's3_prefix', 'upload_max_mb'];

function StorageSettings() {
  return (
    <ConnForm keys={STORAGE_KEYS} testLabel="Save and test storage"
      onTest={async () => { const r = await api('connections/test-storage', { method: 'POST' }); return `Storage works: a test file was saved, read back and deleted (${r.storage === 's3' ? 'S3' : 'this server'}).`; }}>
      {({ v, set, data, locked }) => (<>
        <div className="card-head"><h2>Where uploaded files are kept</h2></div>
        <div className="seg-choice">
          <label className={v.storage_driver !== 's3' ? 'on' : ''}><input type="radio" name="drv" checked={v.storage_driver !== 's3'} onChange={() => set('storage_driver')({ target: { value: 'local' } })} disabled={locked('storage_driver')} />
            <b>This server</b><small>Private folder outside the website: <code>{data.local_dir}</code>{data.local_dir_ok ? '' : ' (not writable yet)'}. Include it in your backups.</small></label>
          <label className={v.storage_driver === 's3' ? 'on' : ''}><input type="radio" name="drv" checked={v.storage_driver === 's3'} onChange={() => set('storage_driver')({ target: { value: 's3' } })} disabled={locked('storage_driver')} />
            <b>Amazon S3 or Cloudflare R2</b><small>Durable, encrypted, and separate from the server. Recommended for client files with patient data.</small></label>
        </div>
        {v.storage_driver === 's3' && (
          <>
            <details className="howto">
              <summary>How to set up S3 or R2</summary>
              <ol>
                <li><b>Amazon S3:</b> create a bucket with <b>Block all public access</b> on, in the region you want the files kept (for example an EU region for European clients). Turn on <b>versioning</b> if you want deleted files kept for a while.</li>
                <li>In IAM, create a user with access to only that bucket (<code>s3:PutObject</code>, <code>s3:GetObject</code>, <code>s3:DeleteObject</code>) and an access key.</li>
                <li><b>Cloudflare R2:</b> create a bucket and an API token with Object Read &amp; Write. Use region <code>auto</code> and the endpoint <code>https://&lt;account id&gt;.r2.cloudflarestorage.com</code>.</li>
              </ol>
            </details>
            <div className="form-grid">
              <Field label="Bucket"><input value={v.s3_bucket} onChange={set('s3_bucket')} disabled={locked('s3_bucket')} placeholder="yourcompany-crm-files" /></Field>
              <Field label="Region"><input value={v.s3_region} onChange={set('s3_region')} disabled={locked('s3_region')} placeholder="eu-west-1 (R2: auto)" /></Field>
              <Field label="Endpoint" hint="(only for R2 or other S3-compatible services)" full><input value={v.s3_endpoint} onChange={set('s3_endpoint')} disabled={locked('s3_endpoint')} placeholder="https://<account id>.r2.cloudflarestorage.com" /></Field>
              <Field label="Access key ID"><input value={v.s3_access_key_id} onChange={set('s3_access_key_id')} disabled={locked('s3_access_key_id')} autoComplete="off" /></Field>
              <Secret label="Secret access key" k="s3_secret_access_key" v={v} set={set} data={data} locked={locked} />
              <Field label="Folder inside the bucket" hint="(optional)"><input value={v.s3_prefix} onChange={set('s3_prefix')} placeholder="crm" /></Field>
            </div>
            <p className="muted small">Files already uploaded stay where they are and still open. New uploads go to the storage chosen here.</p>
          </>
        )}
        <div className="form-grid">
          <Field label="Largest upload (MB)" hint={`(this server allows up to ${data.php_upload_mb} MB)`}><input type="number" min="1" max="200" value={v.upload_max_mb} onChange={set('upload_max_mb')} /></Field>
        </div>
      </>)}
    </ConnForm>
  );
}

function PortalSettings() {
  return (
    <ConnForm keys={['portal_days', 'site_url']}>
      {({ v, set }) => (<>
        <div className="card-head"><h2>Vendor portal and email links</h2></div>
        <p className="muted">Vendors don't need a password. When you offer them a task or send a purchase order, the email has a private link to their portal page, where they accept or decline offers, see their jobs and deadlines, and upload deliveries.</p>
        <div className="form-grid">
          <Field label="Portal links stay valid for (days)"><input type="number" min="1" max="365" value={v.portal_days} onChange={set('portal_days')} placeholder="60" /></Field>
          <Field label="CRM address" hint="Used in password reset and portal links. Filled in the first time an admin signs in; change it when you move to your own domain.">
            <input type="url" value={v.site_url} onChange={set('site_url')} placeholder="https://crm.yourcompany.com" />
          </Field>
        </div>
        <p className="muted small">Each new email gives the vendor a fresh link. From a vendor's page you can turn their link off at any time.</p>
      </>)}
    </ConnForm>
  );
}

const SCOPE_LABEL = { none: 'None', own: 'Own', team: 'Team', all: 'All' };
const ACTIONS = ['view', 'create', 'edit', 'delete', 'export'];
const ACTION_LABEL = { view: 'View', create: 'Create', edit: 'Edit', delete: 'Delete', export: 'Export' };

/** Roles & permissions: for each module, what a role may view, create, edit, delete and export. */
function RolesSettings() {
  const { data, error, reload } = useLoad('roles');
  const [modal, setModal] = useState(null);
  const [del, setDel] = useState(null);
  const toast = useToast();
  if (!data) return <Loading error={error} onRetry={reload} />;
  const copy = async (r) => { await api('roles/' + r.id + '/copy', { method: 'POST' }); toast('Copy made. Rename it and change what you need.'); reload(); };
  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2>Roles &amp; permissions</h2>
          <p className="muted small">
            For each module a role can view, create, edit and delete records, with a reach: <b>Own</b> (records they own, made or are assigned to),{' '}
            <b>Team</b> (also the people they supervise, set on each employee's HR record) or <b>All</b>. Anyone can also be given one record with <b>Share</b>.
            Super admins can do everything.
          </p>
        </div>
        <button className="btn small" onClick={() => setModal({ name: '', description: '', perms: blankMatrix(data) })}>New role</button>
      </div>
      <div className="role-list">
        {data.roles.map((r) => (
          <div key={r.id} className="role-item">
            <div className="role-top">
              <div>
                <b>{r.name}</b> <small className="muted">· {r.members} {+r.members === 1 ? 'person' : 'people'}</small>
                {r.description && <small className="block muted">{r.description}</small>}
                {r.member_names && <small className="block muted">{r.member_names}</small>}
              </div>
              <div className="row-actions">
                <button className="link" onClick={() => setModal(r)}>Edit</button>
                <button className="link" onClick={() => copy(r)}>Copy</button>
                <button className="link danger" onClick={() => setDel(r)}>Delete</button>
              </div>
            </div>
            <RoleSummary role={r} data={data} />
          </div>
        ))}
      </div>
      {modal && (
        <FormModal
          xwide
          title={modal.id ? 'Edit role: ' + modal.name : 'New role'}
          initial={{ name: modal.name, description: modal.description || '', perms: modal.perms }}
          onClose={() => setModal(null)}
          onSubmit={async (v) => {
            await api(modal.id ? 'roles/' + modal.id : 'roles', { method: modal.id ? 'PATCH' : 'POST', body: v });
            toast('Role saved. People with this role get the change the next time a page loads.');
            reload();
          }}
        >
          {(v, set, setV) => (<>
            <Field label="Role name"><input value={v.name} onChange={set('name')} required maxLength={80} /></Field>
            <Field label="Description"><input value={v.description} onChange={set('description')} maxLength={300} placeholder="Who this is for" /></Field>
            <div className="full">
              <PermMatrix data={data} perms={v.perms} onChange={(perms) => setV({ ...v, perms })} />
            </div>
          </>)}
        </FormModal>
      )}
      {del && (
        <Confirm
          title={'Delete the ' + del.name + ' role?'}
          text={+del.members ? `${del.members} ${+del.members === 1 ? 'person has' : 'people have'} this role. Move them to another role on the Team page first.` : 'Nobody has this role. It will be removed.'}
          action="Delete role"
          onClose={() => setDel(null)}
          onConfirm={async () => { await api('roles/' + del.id, { method: 'DELETE' }); toast('Role deleted.'); reload(); }}
        />
      )}
    </section>
  );
}

function blankMatrix(data) {
  const m = {};
  data.modules.forEach((mod) => {
    m[mod.id] = {};
    mod.actions.forEach((a) => { m[mod.id][a] = a === 'create' || a === 'export' ? 0 : 'none'; });
    Object.keys(mod.extra || {}).forEach((f) => { m[mod.id][f] = 0; });
  });
  return { m, f: [] };
}

/** One line per role: what it can see in each module. */
function RoleSummary({ role, data }) {
  const m = role.perms.m || {};
  return (
    <div className="role-summary">
      {data.modules.map((mod) => {
        const row = m[mod.id] || {};
        const reach = row.view ?? (row.create ? 'own' : 'none');
        return (
          <span key={mod.id} className={'perm-pill s-' + reach} title={mod.actions.map((a) => ACTION_LABEL[a] + ': ' + (typeof row[a] === 'string' ? SCOPE_LABEL[row[a]] : row[a] ? 'Yes' : 'No')).join(' · ')}>
            {mod.label} <b>{SCOPE_LABEL[reach]}</b>
          </span>
        );
      })}
      {(role.perms.f || []).map((f) => <span key={f} className="perm-pill s-all">{data.flags[f]?.split(' (')[0].split(':')[0] || f}</span>)}
    </div>
  );
}

/** The grid: modules down, actions across. Scopes are menus, yes/no rights are ticks. */
export function PermMatrix({ data, perms, onChange }) {
  const m = perms.m || {};
  const setCell = (mod, a, val) => {
    const row = { ...(m[mod] || {}), [a]: val };
    // You can't edit or delete what you can't see: widen View to match.
    const rank = (s) => data.scopes.indexOf(s);
    if ((a === 'edit' || a === 'delete') && row.view !== undefined && rank(val) > rank(row.view)) row.view = val;
    if (a === 'view') { ['edit', 'delete'].forEach((k) => { if (row[k] !== undefined && rank(row[k]) > rank(val)) row[k] = val; }); }
    onChange({ ...perms, m: { ...m, [mod]: row } });
  };
  const setFlag = (f, on) => onChange({ ...perms, f: on ? [...(perms.f || []), f] : (perms.f || []).filter((x) => x !== f) });
  const setAll = (scope) => {
    const next = {};
    data.modules.forEach((mod) => {
      next[mod.id] = {};
      mod.actions.forEach((a) => { next[mod.id][a] = a === 'create' || a === 'export' ? (scope === 'none' ? 0 : 1) : scope; });
      Object.keys(mod.extra || {}).forEach((f) => { next[mod.id][f] = m[mod.id]?.[f] || 0; });
    });
    onChange({ ...perms, m: next });
  };
  return (
    <div className="perm-matrix-wrap">
      <div className="perm-presets small">
        <span className="muted">Set every module to:</span>
        {data.scopes.map((s) => <button key={s} type="button" className="btn ghost small" onClick={() => setAll(s)}>{SCOPE_LABEL[s]}</button>)}
      </div>
      <div className="scroll">
        <table className="perm-matrix">
          <thead>
            <tr><th>Module</th>{ACTIONS.map((a) => <th key={a}>{ACTION_LABEL[a]}</th>)}<th>Other rights</th></tr>
          </thead>
          <tbody>
            {data.modules.map((mod) => {
              const row = m[mod.id] || {};
              return (
                <tr key={mod.id}>
                  <th scope="row"><b>{mod.label}</b><small className="block muted">Own = {mod.own}</small></th>
                  {ACTIONS.map((a) => (
                    <td key={a} data-label={ACTION_LABEL[a]}>
                      {!mod.actions.includes(a) ? <span className="muted">—</span>
                        : a === 'create' || a === 'export'
                          ? <input type="checkbox" aria-label={`${mod.label}: ${ACTION_LABEL[a]}`} checked={!!row[a]} onChange={(e) => setCell(mod.id, a, e.target.checked ? 1 : 0)} />
                          : (
                            <select aria-label={`${mod.label}: ${ACTION_LABEL[a]}`} className={'scope-select s-' + (row[a] || 'none')} value={row[a] || 'none'} onChange={(e) => setCell(mod.id, a, e.target.value)}>
                              {data.scopes.map((s) => <option key={s} value={s}>{SCOPE_LABEL[s]}</option>)}
                            </select>
                          )}
                    </td>
                  ))}
                  <td data-label="Other rights">
                    {Object.entries(mod.extra || {}).length === 0 ? <span className="muted">—</span> : Object.entries(mod.extra).map(([f, label]) => (
                      <label key={f} className="check tight"><input type="checkbox" checked={!!row[f]} onChange={(e) => setCell(mod.id, f, e.target.checked ? 1 : 0)} /><span>{label}</span></label>
                    ))}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <fieldset className="perm-group">
        <legend>Administration</legend>
        {Object.entries(data.flags).map(([f, label]) => (
          <label key={f} className="check tight"><input type="checkbox" checked={(perms.f || []).includes(f)} onChange={(e) => setFlag(f, e.target.checked)} /><span>{label}</span></label>
        ))}
      </fieldset>
    </div>
  );
}

const AUDIT_LABEL = { login: 'Sign-in', 'role.create': 'Role added', 'role.update': 'Role changed', 'role.delete': 'Role deleted', 'user.create': 'Account added', 'user.update': 'Account changed', share: 'Shared', unshare: 'Unshared', settings: 'Settings', delete: 'Deleted' };

/** Who changed roles, accounts, sharing and settings, and who deleted what. */
function AuditLog() {
  const [f, setF] = useState({ action: '', q: '' });
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const { data, error, reload } = useLoad('audit' + (qs ? '?' + qs : ''), [qs]);
  return (
    <section className="card">
      <div className="card-head">
        <div><h2>Audit log</h2><p className="muted small">Sign-ins, changes to roles, accounts, sharing and settings, and deleted records. The latest 500 are shown.</p></div>
      </div>
      <div className="filters">
        <select aria-label="What" value={f.action} onChange={(e) => setF({ ...f, action: e.target.value })}>
          <option value="">Everything</option>
          {(data?.actions || []).map((a) => <option key={a} value={a}>{AUDIT_LABEL[a] || a}</option>)}
        </select>
        <input type="search" placeholder="Search" aria-label="Search the audit log" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
      </div>
      {!data ? <Loading error={error} onRetry={reload} /> : data.items.length === 0 ? <p className="muted">Nothing yet.</p> : (
        <div className="scroll">
          <table className="stack">
            <thead><tr><th>When</th><th>Who</th><th>What</th><th>Details</th></tr></thead>
            <tbody>
              {data.items.map((a) => (
                <tr key={a.id}>
                  <td data-label="When" className="nowrap">{new Date(a.created_at.replace(' ', 'T')).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</td>
                  <td data-label="Who">{a.user_name || <span className="muted">System</span>}{a.ip && <small className="block muted">{a.ip}</small>}</td>
                  <td data-label="What"><span className="badge">{AUDIT_LABEL[a.action] || a.action}</span> {a.subject}</td>
                  <td data-label="Details" className="audit-detail">{a.detail ? <pre>{a.detail}</pre> : <span className="muted">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Settings → Reminders: what gets reminded and when, email copies, and the scheduled job. */
function ReminderSettings() {
  const { data, error, reload } = useLoad('reminders/settings');
  const [v, setV] = useState(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  if (data && !v) setV(data);
  if (!data || !v) return <Loading error={error} onRetry={reload} />;
  const on = (k) => v[k] === '1';
  const tick = (k) => (e) => setV({ ...v, [k]: e.target.checked ? '1' : '0' });
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const save = async () => {
    setBusy(true);
    try {
      const keys = ['reminders_enabled', 'reminder_task_hours', 'reminder_project_hours', 'reminder_quote_days', 'reminder_invoices', 'reminder_followups', 'email_notifications'];
      await api('reminders/settings', { method: 'PATCH', body: Object.fromEntries(keys.map((k) => [k, v[k]])) });
      toast('Reminder settings saved.'); reload();
    } catch (e) { toast(e.message, 'bad'); }
    setBusy(false);
  };
  const runNow = async () => {
    setBusy(true);
    try {
      const r = await api('reminders/run', { method: 'POST' });
      const m = r.made;
      const n = m.tasks + m.projects + m.followups + m.quotes + m.invoices;
      toast(`${n} new reminder${n === 1 ? '' : 's'}, ${m.emails} email${m.emails === 1 ? '' : 's'} sent.`); setV(null); reload();
    } catch (e) { toast(e.message, 'bad'); }
    setBusy(false);
  };
  const lastRun = data.last_run && !data.last_run.startsWith('2000') ? new Date(data.last_run.replace(' ', 'T')).toLocaleString() : 'not yet';
  return (
    <>
      <section className="card">
        <div className="card-head"><h2>Reminders</h2><label className="check tight"><input type="checkbox" checked={on('reminders_enabled')} onChange={tick('reminders_enabled')} /><span>On</span></label></div>
        <p className="muted">Each reminder is sent once, under the bell and, for people who want them, by email.</p>
        <fieldset disabled={!on('reminders_enabled')} className="plain">
          <div className="form-grid">
            <Field label="Tasks: remind this many hours before the deadline" hint="To the assignee and the project manager, and again when it becomes overdue">
              <input type="number" min="1" max="168" value={v.reminder_task_hours} onChange={set('reminder_task_hours')} />
            </Field>
            <Field label="Projects: remind this many hours before the deadline" hint="To the project manager, and again when it becomes overdue">
              <input type="number" min="1" max="168" value={v.reminder_project_hours} onChange={set('reminder_project_hours')} />
            </Field>
            <Field label="Quotes: remind this many days before they expire" hint="To the client's owner. 0 turns it off">
              <input type="number" min="0" max="30" value={v.reminder_quote_days} onChange={set('reminder_quote_days')} />
            </Field>
          </div>
          <label className="check"><input type="checkbox" checked={on('reminder_followups')} onChange={tick('reminder_followups')} /><span>Follow-ups: remind when one comes due</span></label>
          <label className="check"><input type="checkbox" checked={on('reminder_invoices')} onChange={tick('reminder_invoices')} /><span>Client invoices: remind the day after the due date if still unpaid</span></label>
        </fieldset>
      </section>

      <section className="card">
        <h2>Email copies</h2>
        <label className="check"><input type="checkbox" checked={on('email_notifications')} onChange={tick('email_notifications')} /><span>Email notifications and reminders to people who have email copies on (everyone, unless they turn it off on their account page)</span></label>
        {!data.email_ready && <p className="banner warn">Emails can't go out yet: connect Amazon SES under <a href="#/settings/email">Email (Amazon SES)</a>. Notifications still appear under the bell.</p>}
        {data.email_ready && !data.site_url && <p className="banner warn">Add the CRM address under <a href="#/settings/portal">Vendor portal</a>, so emails can link to the CRM.</p>}
        <p className="muted small">Last 7 days: {data.sent_7d} reminder{data.sent_7d === 1 ? '' : 's'}, {data.emailed_7d} email{data.emailed_7d === 1 ? '' : 's'}.</p>
      </section>

      <section className="card">
        <h2>Scheduled check</h2>
        <p className="muted">Last check: {lastRun}. The CRM also checks while people are using it (at most every 10 minutes). For reminders on time at night and weekends, add a scheduled job (cron) on your server that runs every 15 minutes:</p>
        <pre className="code">*/15 * * * * php {data.cron_path}</pre>
        <p className="muted small">In xCloud, open your site, find Cron Jobs (or Scheduler), add a new job with the command above and the schedule "every 15 minutes".</p>
      </section>

      <div className="tools">
        <button className="btn" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
        <button className="btn ghost" disabled={busy} onClick={runNow}>Check for reminders now</button>
      </div>
    </>
  );
}
