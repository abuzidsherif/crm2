import React, { useEffect, useState } from 'react';
import { api } from './api.js';
import { STAGES, today, CLIENT_TYPES, LANGUAGES, PROJECT_STATUSES, SERVICES, PRICE_UNITS, INDUSTRIES, TASK_STATUSES, money, mainCurrency, timeZones, localTimeZone, hhmm } from './format.js';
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
          <p className="hint full">Marking a deal as won creates a project for this client automatically.</p>
        )}
      </>)}
    </FormModal>
  );
}

const num = (v) => Number(String(v ?? '').replace(/[,\s]/g, '')) || 0;
// "15917.00" -> "15917", "0.0800" -> "0.08"
const trimNum = (v) => (v === null || v === undefined || v === '' ? '' : String(v).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, ''));
const blankLine = (prev) => ({ source_lang: prev?.source_lang ?? '', target_lang: '', service: prev?.service ?? 'Translation',
  price_unit: prev?.price_unit ?? 'Word', rate: prev?.rate ?? '', volume: '' });

/** Service lines: language pair, service, unit, rate, volume; cost = rate × volume. */
function ServiceLines({ lines, onChange, currency }) {
  const set = (i, k, val) => onChange(lines.map((l, j) => (j === i ? { ...l, [k]: val } : l)));
  return (
    <div className="lines">
      <datalist id="service-options">{SERVICES.map((x) => <option key={x} value={x} />)}</datalist>
      <datalist id="unit-options">{PRICE_UNITS.map((x) => <option key={x} value={x} />)}</datalist>
      <datalist id="lang-options-p">{LANGUAGES.map((x) => <option key={x} value={x} />)}</datalist>
      {lines.map((l, i) => (
        <div className="line" key={i}>
          <label><span>From</span><input list="lang-options-p" value={l.source_lang ?? ''} onChange={(e) => set(i, 'source_lang', e.target.value)} placeholder="English" /></label>
          <label><span>To</span><input list="lang-options-p" value={l.target_lang ?? ''} onChange={(e) => set(i, 'target_lang', e.target.value)} placeholder="Somali" /></label>
          <label><span>Service</span><input list="service-options" value={l.service} onChange={(e) => set(i, 'service', e.target.value)} required /></label>
          <label><span>Unit</span><input list="unit-options" value={l.price_unit} onChange={(e) => set(i, 'price_unit', e.target.value)} required /></label>
          <label><span>Volume</span><input inputMode="decimal" value={l.volume} onChange={(e) => set(i, 'volume', e.target.value)} placeholder="15917" /></label>
          <label><span>Rate</span><input inputMode="decimal" value={l.rate} onChange={(e) => set(i, 'rate', e.target.value)} placeholder="0.08" /></label>
          <div className="line-cost"><span>Cost</span><b>{money(num(l.rate) * num(l.volume), false, currency)}</b></div>
          <button type="button" className="x" aria-label={`Remove service line ${i + 1}`} onClick={() => onChange(lines.filter((_, j) => j !== i))}>×</button>
        </div>
      ))}
      <button type="button" className="btn ghost small" onClick={() => onChange([...lines, blankLine(lines.at(-1))])}>Add service line</button>
    </div>
  );
}

/** Project form. Pass clientId to lock the client, or choose one. */
export function ProjectForm({ project, clientId, onSaved, onClose }) {
  const { user } = useSession();
  const [users, setUsers] = useState([]);
  const [clients, setClients] = useState(null);
  useEffect(() => { api('users').then((u) => setUsers(u.filter((x) => x.active === undefined || +x.active))).catch(() => {}); }, []);
  useEffect(() => {
    if (!project && !clientId) {
      api('clients').then((cs) => setClients(user.role === 'admin' ? cs : cs.filter((c) => c.owner_id === user.id))).catch(() => setClients([]));
    }
  }, [project, clientId, user]);
  const main = mainCurrency();
  const zones = timeZones();
  const initial = project
    ? { ...project, title: project.title ?? '', manager_id: project.manager_id ?? '', client_contact: project.client_contact ?? '',
        purchase_order: project.purchase_order ?? '', industry: project.industry ?? '', invoice_no: project.invoice_no ?? '',
        start_date: project.start_date ?? '', start_time: hhmm(project.start_time), due_date: project.due_date ?? '', due_time: hhmm(project.due_time),
        instructions: project.instructions ?? '', exchange_rate: trimNum(project.exchange_rate),
        services: project.services?.length ? project.services.map((l) => ({ ...l, rate: trimNum(l.rate), volume: trimNum(l.volume) })) : [blankLine()] }
    : { client_id: clientId ?? '', project_no: '', title: '', manager_id: user.id, client_contact: '', status: 'new', purchase_order: '',
        industry: '', invoice_no: '', start_date: today(), start_time: '', due_date: '', due_time: '', time_zone: localTimeZone(),
        currency: main, exchange_rate: '1', instructions: '', services: [blankLine()] };
  return (
    <FormModal
      xwide
      title={project ? `Edit project #${project.project_no}` : 'New project'}
      initial={initial}
      submitLabel={project ? 'Save changes' : 'Create project'}
      onClose={onClose}
      onSubmit={async (v) => {
        const keys = ['project_no', 'title', 'manager_id', 'client_contact', 'status', 'purchase_order', 'industry', 'invoice_no',
          'start_date', 'start_time', 'due_date', 'due_time', 'time_zone', 'currency', 'exchange_rate', 'instructions', 'services'];
        const body = Object.fromEntries(keys.map((k) => [k, v[k]]));
        body.project_no = String(v.project_no ?? '');
        let r;
        if (project) r = await api('projects/' + project.id, { method: 'PATCH', body });
        else r = await api('projects', { method: 'POST', body: { ...body, client_id: Number(v.client_id) } });
        onSaved?.(project ? project.id : r.id);
      }}
    >
      {(v, set, setV) => {
        const foreign = (v.currency || main).toUpperCase() !== main.toUpperCase();
        const total = v.services.reduce((a, l) => a + num(l.rate) * num(l.volume), 0);
        return (<>
          <h3 className="full section">General information</h3>
          {!project && !clientId && (
            <Field label="Client" full>
              <select value={v.client_id} onChange={set('client_id')} required>
                <option value="">{clients ? (clients.length ? 'Choose a client' : 'Add a client first') : 'Loading…'}</option>
                {(clients || []).map((c) => <option key={c.id} value={c.id}>{c.name}{c.company ? ' — ' + c.company : ''}</option>)}
              </select>
            </Field>
          )}
          <Field label="Project #" hint={project ? '' : '(empty: next number)'}><input inputMode="numeric" value={v.project_no} onChange={set('project_no')} /></Field>
          <Field label="Project name" hint="(optional)"><input value={v.title} onChange={set('title')} maxLength={200} /></Field>
          <Field label="Manager">
            <select value={v.manager_id ?? ''} onChange={set('manager_id')}>
              <option value="">Nobody</option>
              {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </Field>
          <Field label="Client contact" hint="(optional)"><input value={v.client_contact} onChange={set('client_contact')} maxLength={160} /></Field>
          <Field label="Status">
            <select value={v.status} onChange={set('status')}>{PROJECT_STATUSES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
          </Field>
          <Field label="Purchase order" hint="(optional)"><input value={v.purchase_order} onChange={set('purchase_order')} maxLength={100} /></Field>
          <Field label="Industry" hint="(optional)">
            <input list="industry-options" value={v.industry} onChange={set('industry')} maxLength={120} />
            <datalist id="industry-options">{INDUSTRIES.map((x) => <option key={x} value={x} />)}</datalist>
          </Field>
          <Field label="Invoice number" hint="(optional)"><input value={v.invoice_no} onChange={set('invoice_no')} maxLength={60} /></Field>
          <div className="full datetimes">
            <Field label="Starting date"><input type="date" value={v.start_date} onChange={set('start_date')} /></Field>
            <Field label="Starting time"><input type="time" value={v.start_time} onChange={set('start_time')} /></Field>
            <Field label="Due date"><input type="date" value={v.due_date} onChange={set('due_date')} /></Field>
            <Field label="Due time"><input type="time" value={v.due_time} onChange={set('due_time')} /></Field>
          </div>
          <Field label="Time zone" full>
            <select value={v.time_zone} onChange={set('time_zone')}>{zones.map((z) => <option key={z} value={z}>{z.replace(/_/g, ' ')}</option>)}</select>
          </Field>

          <h3 className="full section">Services</h3>
          <div className="full">
            <ServiceLines lines={v.services} currency={v.currency || main} onChange={(services) => setV((o) => ({ ...o, services }))} />
          </div>
          <Field label="Currency"><input value={v.currency} onChange={set('currency')} maxLength={3} placeholder={main} /></Field>
          {foreign
            ? <Field label={`Exchange rate: 1 ${v.currency.toUpperCase()} in ${main}`}><input inputMode="decimal" value={v.exchange_rate} onChange={set('exchange_rate')} required /></Field>
            : <div />}
          <p className="full totals">
            Total: <b>{money(total, false, /^[A-Za-z]{3}$/.test(v.currency) ? v.currency.toUpperCase() : main)}</b>
            {foreign && <> · Total in {main}: <b>{money(total * num(v.exchange_rate), false, main)}</b></>}
          </p>

          <h3 className="full section">Instructions</h3>
          <Field label="Instructions for the team" full>
            <textarea rows={6} value={v.instructions} onChange={set('instructions')} placeholder="Style guide, glossary, reference files, formatting, delivery format…" />
          </Field>
        </>);
      }}
    </FormModal>
  );
}

/** Task inside a project. The language pair can be picked from the project's services or typed. */
export function TaskForm({ task, project, onSaved, onClose }) {
  const [users, setUsers] = useState([]);
  useEffect(() => { api('users').then((u) => setUsers(u.filter((x) => x.active === undefined || +x.active))).catch(() => {}); }, []);
  const pairs = [...new Set((project.services || []).filter((s) => s.source_lang).map((s) => s.source_lang + '\t' + s.target_lang))];
  const initial = task
    ? { ...task, source_lang: task.source_lang ?? '', target_lang: task.target_lang ?? '', assignee_user_id: task.assignee_user_id ?? '',
        assignee_name: task.assignee_name ?? '', due_date: task.due_date ?? '', due_time: hhmm(task.due_time), notes: task.notes ?? '',
        who: task.assignee_name ? 'external' : 'team' }
    : { task_type: 'Translation', source_lang: pairs[0]?.split('\t')[0] ?? '', target_lang: pairs[0]?.split('\t')[1] ?? '',
        assignee_user_id: '', assignee_name: '', who: 'team', due_date: project.due_date ?? '', due_time: hhmm(project.due_time),
        status: 'todo', notes: '' };
  return (
    <FormModal
      wide
      title={task ? 'Edit task' : 'New task'}
      initial={initial}
      submitLabel={task ? 'Save changes' : 'Add task'}
      onClose={onClose}
      onSubmit={async (v) => {
        const body = { task_type: v.task_type, source_lang: v.source_lang, target_lang: v.target_lang, due_date: v.due_date,
          due_time: v.due_time, status: v.status, notes: v.notes,
          assignee_user_id: v.who === 'team' ? v.assignee_user_id : '', assignee_name: v.who === 'external' ? v.assignee_name : '' };
        if (task) await api('tasks/' + task.id, { method: 'PATCH', body });
        else await api('tasks', { method: 'POST', body: { ...body, project_id: project.id } });
        onSaved?.();
      }}
    >
      {(v, set, setV) => (<>
        <Field label="Task">
          <input list="service-options-t" value={v.task_type} onChange={set('task_type')} required maxLength={80} />
          <datalist id="service-options-t">{SERVICES.map((x) => <option key={x} value={x} />)}</datalist>
        </Field>
        <Field label="Status">
          <select value={v.status} onChange={set('status')}>{TASK_STATUSES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
        </Field>
        {pairs.length > 0 && (
          <Field label="Language pair from this project" full>
            <select value={v.source_lang + '\t' + v.target_lang} onChange={(e) => {
              const [source_lang = '', target_lang = ''] = e.target.value.split('\t');
              setV((o) => ({ ...o, source_lang, target_lang }));
            }}>
              <option value={'\t'}>None</option>
              {pairs.map((p) => <option key={p} value={p}>{p.replace('\t', ' → ')}</option>)}
              {v.source_lang && !pairs.includes(v.source_lang + '\t' + v.target_lang) && <option value={v.source_lang + '\t' + v.target_lang}>{v.source_lang} → {v.target_lang}</option>}
            </select>
          </Field>
        )}
        <Field label="From" hint="(optional)"><input list="lang-options-p" value={v.source_lang} onChange={set('source_lang')} /></Field>
        <Field label="To" hint="(optional)"><input list="lang-options-p" value={v.target_lang} onChange={set('target_lang')} /></Field>
        <datalist id="lang-options-p">{LANGUAGES.map((x) => <option key={x} value={x} />)}</datalist>
        <Field label="Assigned to">
          <select value={v.who} onChange={set('who')}>
            <option value="team">A team member</option>
            <option value="external">An external linguist or vendor</option>
          </select>
        </Field>
        {v.who === 'team' ? (
          <Field label="Team member">
            <select value={v.assignee_user_id} onChange={set('assignee_user_id')}>
              <option value="">Not assigned yet</option>
              {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </Field>
        ) : (
          <Field label="Name"><input value={v.assignee_name} onChange={set('assignee_name')} maxLength={160} placeholder="e.g. Amina Yusuf" /></Field>
        )}
        <Field label="Due date" hint="(optional)"><input type="date" value={v.due_date} onChange={set('due_date')} /></Field>
        <Field label="Due time" hint={`(${(project.time_zone || 'UTC').replace(/_/g, ' ')})`}><input type="time" value={v.due_time} onChange={set('due_time')} /></Field>
        <Field label="Notes" hint="(optional)" full><textarea rows={3} value={v.notes} onChange={set('notes')} /></Field>
      </>)}
    </FormModal>
  );
}
