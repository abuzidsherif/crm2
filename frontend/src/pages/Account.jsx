import React, { useState } from 'react';
import { api } from '../api.js';
import { useSession } from '../session.js';
import { useToast } from '../ui.jsx';
import { MyHR } from './HR.jsx';

export default function Account() {
  const { user, signOut, refresh } = useSession();
  const [mail, setMail] = useState(+user.notify_email !== 0);
  const [v, setV] = useState({ current: '', new: '', again: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const set = (k) => (e) => setV((o) => ({ ...o, [k]: e.target.value }));

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Your account</h1>
          <p className="muted">{user.name} · {user.email} · {user.role === 'admin' ? 'Super admin' : user.role_name || 'Team member'}</p>
        </div>
        <div className="tools"><button className="btn ghost" onClick={signOut}>Sign out</button></div>
      </header>

      <section className="card narrow">
        <h2>Notifications</h2>
        <p className="muted">Notifications and reminders (tasks due, follow-ups, expiring quotes, overdue invoices) always appear under the bell. You can also get each one by email at {user.email}.</p>
        <label className="check">
          <input id="notify-email" type="checkbox" checked={mail} onChange={async (e) => {
            const on = e.target.checked; setMail(on);
            try { await api('me/notify', { method: 'PATCH', body: { notify_email: on } }); toast(on ? 'You will get email copies.' : 'Email copies are off.'); refresh(); }
            catch (err) { setMail(!on); toast(err.message, 'bad'); }
          }} />
          <span>Email me a copy of every notification and reminder</span>
        </label>
      </section>

      <MyHR />

      <form className="card narrow" onSubmit={async (e) => {
        e.preventDefault();
        setError('');
        if (v.new !== v.again) { setError('The new passwords don’t match.'); return; }
        setBusy(true);
        try {
          await api('me/password', { method: 'POST', body: { current: v.current, new: v.new } });
          setV({ current: '', new: '', again: '' });
          toast('Password changed.');
        } catch (err) { setError(err.message); }
        setBusy(false);
      }}>
        <h2>Change password</h2>
        <label className="field"><span>Current password</span><input id="pw-current" type="password" autoComplete="current-password" value={v.current} onChange={set('current')} required /></label>
        <label className="field"><span>New password <small>(at least 10 characters)</small></span><input id="pw-new" type="password" autoComplete="new-password" minLength={10} value={v.new} onChange={set('new')} required /></label>
        <label className="field"><span>New password again</span><input id="pw-again" type="password" autoComplete="new-password" value={v.again} onChange={set('again')} required /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="actions"><button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Change password'}</button></div>
      </form>
    </>
  );
}
