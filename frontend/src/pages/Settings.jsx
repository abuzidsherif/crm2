import React, { useState } from 'react';
import { api } from '../api.js';
import { useSession } from '../session.js';
import { Confirm, Field, FormModal, Loading, useLoad, useToast } from '../ui.jsx';
import { CompanySettings } from './Invoices.jsx';
import { EmailLog } from './Files.jsx';

/* Settings: company details, connections to outside services (Amazon SES, file storage), and logs. */

export const SETTINGS_TABS = [
  { id: 'company', label: 'Company' },
  { id: 'email', label: 'Email (Amazon SES)' },
  { id: 'storage', label: 'File storage' },
  { id: 'portal', label: 'Vendor portal' },
  { id: 'roles', label: 'Roles & permissions' },
  { id: 'log', label: 'Email log' },
];

export default function Settings({ tab = 'company' }) {
  const { user } = useSession();
  const tabs = SETTINGS_TABS;
  if (!tabs.some((t) => t.id === tab)) tab = 'company';
  return (
    <>
      <header className="page-head">
        <div>
          <h1>Settings</h1>
          <p className="muted">Company details, and the services the CRM connects to. Only {user.role === 'admin' ? 'admins' : 'people with the Settings permission'} see this page.</p>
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
    <ConnForm keys={['portal_days']}>
      {({ v, set }) => (<>
        <div className="card-head"><h2>Vendor portal</h2></div>
        <p className="muted">Vendors don't need a password. When you offer them a task or send a purchase order, the email has a private link to their portal page, where they accept or decline offers, see their jobs and deadlines, and upload deliveries.</p>
        <div className="form-grid">
          <Field label="Portal links stay valid for (days)"><input type="number" min="1" max="365" value={v.portal_days} onChange={set('portal_days')} placeholder="60" /></Field>
        </div>
        <p className="muted small">Each new email gives the vendor a fresh link. From a vendor's page you can turn their link off at any time.</p>
      </>)}
    </ConnForm>
  );
}

/** Roles & permissions: what each kind of account may do. Super admins always have everything. */
function RolesSettings() {
  const { data, error, reload } = useLoad('roles');
  const [modal, setModal] = useState(null);
  const [del, setDel] = useState(null);
  const toast = useToast();
  if (!data) return <Loading error={error} onRetry={reload} />;
  const groups = [...new Set(data.permissions.map((p) => p.group))];
  const label = Object.fromEntries(data.permissions.map((p) => [p.id, p.label]));
  return (
    <section className="card">
      <div className="card-head">
        <div><h2>Roles &amp; permissions</h2><p className="muted small">Everyone sees and edits their own clients, quotes, projects and tasks. A role adds wider access on top. Super admins have every permission.</p></div>
        <button className="btn small" onClick={() => setModal({ name: '', description: '', perms: [] })}>New role</button>
      </div>
      <div className="role-list">
        {data.roles.map((r) => (
          <div key={r.id} className="role-item">
            <div className="role-top">
              <div><b>{r.name}</b> <small className="muted">· {r.members} {+r.members === 1 ? 'person' : 'people'}</small>{r.description && <small className="block muted">{r.description}</small>}</div>
              <div className="row-actions">
                <button className="link" onClick={() => setModal(r)}>Edit</button>
                <button className="link danger" onClick={() => setDel(r)}>Delete</button>
              </div>
            </div>
            <div className="chips">{r.perms.length ? r.perms.map((p) => <span key={p} className="chip">{label[p] || p}</span>) : <span className="muted small">Own records only</span>}</div>
          </div>
        ))}
      </div>
      {modal && (
        <FormModal
          wide
          title={modal.id ? 'Edit role: ' + modal.name : 'New role'}
          initial={{ name: modal.name, description: modal.description || '', perms: modal.perms || [] }}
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
            <div className="full perm-groups">
              {groups.map((g) => (
                <fieldset key={g} className="perm-group">
                  <legend>{g}</legend>
                  {data.permissions.filter((p) => p.group === g).map((p) => (
                    <label key={p.id} className="check">
                      <input type="checkbox" checked={v.perms.includes(p.id)}
                        onChange={(e) => setV({ ...v, perms: e.target.checked ? [...v.perms, p.id] : v.perms.filter((x) => x !== p.id) })} />
                      <span>{p.label}</span>
                    </label>
                  ))}
                </fieldset>
              ))}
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
