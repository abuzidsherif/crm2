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

/** Form value 'admin' or 'r<id>' → API body. */
const roleBody = (r) => (r === 'admin' ? { role: 'admin' } : { role: 'sales', role_id: Number(String(r).slice(1)) || null });

function RoleSelect({ value, onChange, roles, disabled }) {
  const { user: me } = useSession();
  return (
    <select value={value} onChange={onChange} disabled={disabled}>
      {(roles || []).map((r) => <option key={r.id} value={'r' + r.id}>{r.name}{r.description ? ': ' + r.description : ''}</option>)}
      {(me.role === 'admin' || value === 'admin') && <option value="admin">Super admin: full access to everything</option>}
    </select>
  );
}

export default function Users() {
  const { user: me } = useSession();
  const { data, error, reload } = useLoad('users');
  const { data: roleData } = useLoad('roles');
  const roles = roleData?.roles || [];
  const defaultRole = 'r' + ((roles.find((r) => r.name === 'Sales') || roles[0] || {}).id || '');
  const [modal, setModal] = useState(null);
  const toast = useToast();

  if (!data || !roleData) return <Loading error={error} onRetry={reload} />;
  const active = data.filter((u) => +u.active);

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Team accounts</h1>
          <p className="muted">Add people, choose their role, reset passwords. What each role can do is set in Settings → Roles & permissions.</p>
        </div>
        <div className="tools"><button className="btn" onClick={() => setModal({ kind: 'new' })}>Add team member</button></div>
      </header>

      <section className="card flush">
        <div className="scroll">
          <table className="stack">
            <thead><tr><th>Name</th><th>Role</th><th className="num">Clients</th><th className="num">Open quotes</th><th>Last sign-in</th><th></th></tr></thead>
            <tbody>
              {data.map((u) => (
                <tr key={u.id} className={+u.active ? '' : 'inactive'}>
                  <td data-l="Name"><b>{u.name}</b>{u.id === me.id && <small className="muted"> (you)</small>}<small className="block muted">{u.email}</small></td>
                  <td data-l="Role">{+u.active ? (u.role === 'admin' ? <span className="badge admin">Super admin</span> : <span className="badge">{u.role_name || 'No role'}</span>) : <span className="badge off">Deactivated</span>}</td>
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
          title="Add team member"
          submitLabel="Create account"
          initial={{ name: '', email: '', role: defaultRole, password: makePassword() }}
          onClose={() => setModal(null)}
          onSubmit={async (v) => {
            await api('users', { method: 'POST', body: { ...v, ...roleBody(v.role) } });
            toast(`Account created for ${v.name}. Send them their email and password securely.`);
            reload();
          }}
        >
          {(v, set) => (<>
            <Field label="Full name"><input value={v.name} onChange={set('name')} required /></Field>
            <Field label="Email (used to sign in)"><input type="email" value={v.email} onChange={set('email')} required /></Field>
            <Field label="Role">
              <RoleSelect value={v.role} onChange={set('role')} roles={roles} />
            </Field>
            <Field label="Starting password" hint="(10+ characters)"><PasswordInput value={v.password} onChange={set('password')} required /></Field>
            <p className="hint full">Copy the password now and give it to them privately. They can change it under their name, bottom left.</p>
          </>)}
        </FormModal>
      )}

      {modal?.kind === 'edit' && (
        <FormModal
          title={'Edit ' + modal.item.name}
          initial={{ name: modal.item.name, email: modal.item.email, role: modal.item.role === 'admin' ? 'admin' : 'r' + (modal.item.role_id || ''), active: !!+modal.item.active, password: '', reassign_to: '' }}
          onClose={() => setModal(null)}
          onSubmit={async (v) => {
            const body = { name: v.name, email: v.email, active: v.active, ...(v.role !== (modal.item.role === 'admin' ? 'admin' : 'r' + (modal.item.role_id || '')) ? roleBody(v.role) : {}) };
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
                <RoleSelect value={v.role} onChange={set('role')} roles={roles} disabled={self || (modal.item.role === 'admin' && me.role !== 'admin')} />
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
