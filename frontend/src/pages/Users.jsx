import React, { useState } from 'react';
import { api } from '../api.js';
import { date } from '../format.js';
import { Field, FormModal, Loading, useLoad, useToast } from '../ui.jsx';
import { useSession } from '../session.js';

function makePassword() {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const a = new Uint32Array(14);
  crypto.getRandomValues(a);
  return Array.from(a, (n) => chars[n % chars.length]).join('');
}

function PasswordInput({ value, onChange, required }) {
  return (
    <div className="inline">
      <input id="user-password" type="text" autoComplete="new-password" value={value} onChange={onChange} required={required} minLength={10} />
      <button type="button" className="btn ghost small" onClick={() => onChange({ target: { type: 'text', value: makePassword() } })}>Generate</button>
    </div>
  );
}

export default function Users() {
  const { user: me } = useSession();
  const { data, error, reload } = useLoad('users');
  const [modal, setModal] = useState(null);
  const toast = useToast();

  if (!data) return <Loading error={error} onRetry={reload} />;
  const active = data.filter((u) => +u.active);

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Team accounts</h1>
          <p className="muted">Only you, as super admin, can add people, change roles and reset passwords.</p>
        </div>
        <div className="tools"><button className="btn" onClick={() => setModal({ kind: 'new' })}>Add salesperson</button></div>
      </header>

      <section className="card flush">
        <div className="scroll">
          <table className="stack">
            <thead><tr><th>Name</th><th>Role</th><th className="num">Clients</th><th className="num">Open quotes</th><th>Last sign-in</th><th></th></tr></thead>
            <tbody>
              {data.map((u) => (
                <tr key={u.id} className={+u.active ? '' : 'inactive'}>
                  <td data-l="Name"><b>{u.name}</b>{u.id === me.id && <small className="muted"> (you)</small>}<small className="block muted">{u.email}</small></td>
                  <td data-l="Role">{+u.active ? (u.role === 'admin' ? <span className="badge admin">Super admin</span> : <span className="badge">Sales</span>) : <span className="badge off">Deactivated</span>}</td>
                  <td data-l="Clients" className="num">{u.clients}</td>
                  <td data-l="Open quotes" className="num">{u.open_quotes}</td>
                  <td data-l="Last sign-in">{u.last_login_at ? date(u.last_login_at) : <span className="muted">Never</span>}</td>
                  <td className="row-actions"><button className="link" onClick={() => setModal({ kind: 'edit', item: u })}>Edit</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {modal?.kind === 'new' && (
        <FormModal
          title="Add salesperson"
          submitLabel="Create account"
          initial={{ name: '', email: '', role: 'sales', password: makePassword() }}
          onClose={() => setModal(null)}
          onSubmit={async (v) => {
            await api('users', { method: 'POST', body: v });
            toast(`Account created for ${v.name}. Send them their email and password securely.`);
            reload();
          }}
        >
          {(v, set) => (<>
            <Field label="Full name"><input value={v.name} onChange={set('name')} required /></Field>
            <Field label="Email (used to sign in)"><input type="email" value={v.email} onChange={set('email')} required /></Field>
            <Field label="Role">
              <select value={v.role} onChange={set('role')}>
                <option value="sales">Sales: sees and edits own clients</option>
                <option value="admin">Super admin: full access</option>
              </select>
            </Field>
            <Field label="Starting password" hint="(10+ characters)"><PasswordInput value={v.password} onChange={set('password')} required /></Field>
            <p className="hint full">Copy the password now and give it to them privately. They can change it under their name, bottom left.</p>
          </>)}
        </FormModal>
      )}

      {modal?.kind === 'edit' && (
        <FormModal
          title={'Edit ' + modal.item.name}
          initial={{ name: modal.item.name, email: modal.item.email, role: modal.item.role, active: !!+modal.item.active, password: '', reassign_to: '' }}
          onClose={() => setModal(null)}
          onSubmit={async (v) => {
            const body = { name: v.name, email: v.email, role: v.role, active: v.active };
            if (v.password) body.password = v.password;
            if (!v.active && v.reassign_to) body.reassign_to = Number(v.reassign_to);
            await api('users/' + modal.item.id, { method: 'PATCH', body });
            toast('Saved.');
            reload();
          }}
        >
          {(v, set) => {
            const self = modal.item.id === me.id;
            return (<>
              <Field label="Full name"><input value={v.name} onChange={set('name')} required /></Field>
              <Field label="Email"><input type="email" value={v.email} onChange={set('email')} required /></Field>
              <Field label="Role">
                <select value={v.role} onChange={set('role')} disabled={self}>
                  <option value="sales">Sales</option>
                  <option value="admin">Super admin</option>
                </select>
              </Field>
              <Field label="New password" hint="(leave empty to keep)"><PasswordInput value={v.password} onChange={set('password')} /></Field>
              {!self && (
                <label className="check full">
                  <input type="checkbox" checked={v.active} onChange={set('active')} />
                  <span>Account active. Untick to block sign-in; their records stay.</span>
                </label>
              )}
              {!self && !v.active && +modal.item.clients > 0 && (
                <Field label={`Hand their ${modal.item.clients} client(s) to`} full>
                  <select value={v.reassign_to} onChange={set('reassign_to')}>
                    <option value="">Keep them assigned to {modal.item.name}</option>
                    {active.filter((u) => u.id !== modal.item.id).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                  </select>
                </Field>
              )}
            </>);
          }}
        </FormModal>
      )}
    </>
  );
}
