import React, { useEffect, useState } from 'react';
import { api } from './api.js';
import { STAGES, today, CLIENT_TYPES, LANGUAGES } from './format.js';
import { Field, FormModal } from './ui.jsx';
import { useSession } from './session.js';

/** Editable list of source → target language rows. */
function LanguagePairs({ pairs, onChange }) {
  const set = (i, k, v) => onChange(pairs.map((p, j) => (j === i ? { ...p, [k]: v } : p)));
  return (
    <div className="pairs">
      <datalist id="lang-options">{LANGUAGES.map((l) => <option key={l} value={l} />)}</datalist>
      {pairs.map((p, i) => (
        <div className="pair-row" key={i}>
          <input aria-label={`Source language ${i + 1}`} list="lang-options" placeholder="From, e.g. English" value={p.source} onChange={(e) => set(i, 'source', e.target.value)} />
          <span aria-hidden="true">→</span>
          <input aria-label={`Target language ${i + 1}`} list="lang-options" placeholder="To, e.g. French" value={p.target} onChange={(e) => set(i, 'target', e.target.value)} />
          <button type="button" className="x" aria-label={`Remove pair ${i + 1}`} onClick={() => onChange(pairs.filter((_, j) => j !== i))}>×</button>
        </div>
      ))}
      <button type="button" className="btn ghost small" onClick={() => onChange([...pairs, { source: pairs.at(-1)?.source ?? '', target: '' }])}>
        Add language pair
      </button>
    </div>
  );
}

export function ClientForm({ client, onSaved, onClose }) {
  const { user } = useSession();
  const isAdmin = user.role === 'admin';
  const [users, setUsers] = useState([]);
  useEffect(() => { if (isAdmin) api('users').then((u) => setUsers(u.filter((x) => +x.active))).catch(() => {}); }, [isAdmin]);
  const initial = client
    ? { ...client, owner_id: client.owner_id ?? '', client_type: client.client_type ?? '', websites: client.websites ?? '',
        language_pairs: client.language_pairs?.length ? client.language_pairs : [{ source: '', target: '' }] }
    : { name: '', company: '', client_type: '', websites: '', email: '', phone: '', country: '', notes: '', owner_id: user.id,
        language_pairs: [{ source: '', target: '' }] };
  return (
    <FormModal
      wide
      title={client ? 'Edit client' : 'New client'}
      initial={initial}
      submitLabel={client ? 'Save changes' : 'Add client'}
      onClose={onClose}
      onSubmit={async (v) => {
        const body = { name: v.name, company: v.company, email: v.email, phone: v.phone, country: v.country, notes: v.notes,
          client_type: v.client_type, websites: v.websites, language_pairs: v.language_pairs };
        if (isAdmin) body.owner_id = v.owner_id === '' ? null : Number(v.owner_id);
        const r = client ? await api('clients/' + client.id, { method: 'PATCH', body }) : await api('clients', { method: 'POST', body });
        onSaved?.(client ? client.id : r.id);
      }}
    >
      {(v, set, setV) => (<>
        <Field label="Contact name"><input value={v.name ?? ''} onChange={set('name')} required maxLength={160} /></Field>
        <Field label="Company" hint="(optional)"><input value={v.company ?? ''} onChange={set('company')} maxLength={160} /></Field>
        <Field label="Client type">
          <select value={v.client_type} onChange={set('client_type')}>
            <option value="">Not set</option>
            {CLIENT_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
        </Field>
        <Field label="Websites" hint="(one per line)">
          <textarea rows={2} value={v.websites} onChange={set('websites')} placeholder="example.com" />
        </Field>
        <Field label="Email" hint="(optional)"><input type="email" value={v.email ?? ''} onChange={set('email')} /></Field>
        <Field label="Phone" hint="(optional)"><input type="tel" value={v.phone ?? ''} onChange={set('phone')} /></Field>
        <Field label="Country" hint="(optional)"><input value={v.country ?? ''} onChange={set('country')} /></Field>
        {isAdmin && (
          <Field label="Owner (salesperson)">
            <select value={v.owner_id ?? ''} onChange={set('owner_id')}>
              <option value="">Nobody</option>
              {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </Field>
        )}
        <div className="field full">
          <span>Language pairs</span>
          <LanguagePairs pairs={v.language_pairs} onChange={(language_pairs) => setV((o) => ({ ...o, language_pairs }))} />
        </div>
        <Field label="Notes" hint="(optional)" full><textarea rows={4} value={v.notes ?? ''} onChange={set('notes')} /></Field>
      </>)}
    </FormModal>
  );
}

/** Deal form. Pass clientId to lock the client, or let the person choose one of theirs. */
export function DealForm({ deal, clientId, onSaved, onClose }) {
  const [clients, setClients] = useState(null);
  const { user } = useSession();
  useEffect(() => {
    if (!deal && !clientId) {
      api('clients').then((cs) => setClients(user.role === 'admin' ? cs : cs.filter((c) => c.owner_id === user.id))).catch(() => setClients([]));
    }
  }, [deal, clientId, user]);
  const initial = deal
    ? { ...deal, expected_close: deal.expected_close ?? '', notes: deal.notes ?? '' }
    : { client_id: clientId ?? '', title: '', value: '', stage: 'lead', expected_close: '', notes: '' };
  return (
    <FormModal
      title={deal ? 'Edit deal' : 'New deal'}
      initial={initial}
      submitLabel={deal ? 'Save changes' : 'Add deal'}
      onClose={onClose}
      onSubmit={async (v) => {
        const body = { title: v.title, value: v.value, stage: v.stage, expected_close: v.expected_close, notes: v.notes };
        let r;
        if (deal) r = await api('deals/' + deal.id, { method: 'PATCH', body });
        else r = await api('deals', { method: 'POST', body: { ...body, client_id: Number(v.client_id) } });
        onSaved?.(v, deal, r);
      }}
    >
      {(v, set) => (<>
        {!deal && !clientId && (
          <Field label="Client" full>
            <select value={v.client_id} onChange={set('client_id')} required>
              <option value="">{clients ? (clients.length ? 'Choose a client' : 'Add a client first') : 'Loading…'}</option>
              {(clients || []).map((c) => <option key={c.id} value={c.id}>{c.name}{c.company ? ' — ' + c.company : ''}</option>)}
            </select>
          </Field>
        )}
        <Field label="Deal title" full><input value={v.title} onChange={set('title')} required maxLength={200} placeholder="e.g. Clinical trial consent forms, 6 languages" /></Field>
        <Field label="Value"><input value={v.value} onChange={set('value')} required inputMode="decimal" placeholder="0.00" /></Field>
        <Field label="Stage">
          <select value={v.stage} onChange={set('stage')}>
            {STAGES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </Field>
        <Field label="Expected close" hint="(optional)"><input type="date" value={v.expected_close} onChange={set('expected_close')} /></Field>
        <Field label="Notes" hint="(optional)" full><textarea rows={3} value={v.notes} onChange={set('notes')} /></Field>
        {v.stage === 'won' && (!deal || deal.stage !== 'won') && (
          <p className="hint full">Marking a deal as won adds it to the client's purchase history automatically.</p>
        )}
      </>)}
    </FormModal>
  );
}

export function PurchaseForm({ purchase, clientId, onSaved, onClose }) {
  const initial = purchase
    ? { ...purchase, invoice_no: purchase.invoice_no ?? '' }
    : { description: '', amount: '', purchase_date: today(), invoice_no: '' };
  return (
    <FormModal
      title={purchase ? 'Edit purchase' : 'Record a purchase'}
      initial={initial}
      submitLabel={purchase ? 'Save changes' : 'Add purchase'}
      onClose={onClose}
      onSubmit={async (v) => {
        const body = { description: v.description, amount: v.amount, purchase_date: v.purchase_date, invoice_no: v.invoice_no };
        if (purchase) await api('purchases/' + purchase.id, { method: 'PATCH', body });
        else await api('purchases', { method: 'POST', body: { ...body, client_id: clientId } });
        onSaved?.();
      }}
    >
      {(v, set) => (<>
        <Field label="What was purchased" full><input value={v.description} onChange={set('description')} required maxLength={255} placeholder="e.g. Patient leaflet translation, EN to FR and DE" /></Field>
        <Field label="Amount"><input value={v.amount} onChange={set('amount')} required inputMode="decimal" /></Field>
        <Field label="Date"><input type="date" value={v.purchase_date} onChange={set('purchase_date')} required /></Field>
        <Field label="Invoice number" hint="(optional)"><input value={v.invoice_no} onChange={set('invoice_no')} maxLength={60} /></Field>
      </>)}
    </FormModal>
  );
}
