import React, { useEffect, useState } from 'react';
import { api } from './api.js';
import { WORK_TYPES, SERVICE_UNITS, TASK_LINE_KINDS, VENDOR_TYPES, VENDOR_STATUSES, PAYMENT_METHODS, stars, today, CLIENT_TYPES, LEAD_STATUSES, COMPANY_SIZES, REGIONS, LOOKUP_KINDS, LANGUAGES, PROJECT_STATUSES, SERVICES, PRICE_UNITS, INDUSTRIES, TASK_STATUSES, money, mainCurrency, timeZones, localTimeZone, hhmm } from './format.js';
import { Field, FormModal } from './ui.jsx';
import { useSession, can } from './session.js';

/** Editable list of language pairs, each with an optional service and agreed rate. */
function LanguagePairs({ pairs, onChange, defaultCurrency }) {
  const set = (i, k, v) => onChange(pairs.map((p, j) => (j === i ? { ...p, [k]: v } : p)));
  return (
    <div className="pairs rates">
      <datalist id="lang-options">{LANGUAGES.map((l) => <option key={l} value={l} />)}</datalist>
      <datalist id="pair-service-options">{SERVICES.map((l) => <option key={l} value={l} />)}</datalist>
      <datalist id="pair-unit-options">{PRICE_UNITS.map((l) => <option key={l} value={l} />)}</datalist>
      {pairs.map((p, i) => (
        <div className="pair-row" key={i}>
          <input aria-label={`Source language ${i + 1}`} list="lang-options" placeholder="From, e.g. English" value={p.source} onChange={(e) => set(i, 'source', e.target.value)} />
          <span aria-hidden="true">→</span>
          <input aria-label={`Target language ${i + 1}`} list="lang-options" placeholder="To, e.g. French" value={p.target} onChange={(e) => set(i, 'target', e.target.value)} />
          <input aria-label={`Service ${i + 1}`} list="pair-service-options" placeholder="Service (optional)" value={p.service ?? ''} onChange={(e) => set(i, 'service', e.target.value)} />
          <input aria-label={`Rate ${i + 1}`} inputMode="decimal" placeholder="Rate" value={p.rate ?? ''} onChange={(e) => set(i, 'rate', e.target.value)} />
          <input aria-label={`Currency ${i + 1}`} placeholder={defaultCurrency} maxLength={3} value={p.currency ?? ''} onChange={(e) => set(i, 'currency', e.target.value)} />
          <input aria-label={`Unit ${i + 1}`} list="pair-unit-options" placeholder="per Word" value={p.unit ?? ''} onChange={(e) => set(i, 'unit', e.target.value)} />
          <button type="button" className="x" aria-label={`Remove pair ${i + 1}`} onClick={() => onChange(pairs.filter((_, j) => j !== i))}>×</button>
        </div>
      ))}
      <button type="button" className="btn ghost small" onClick={() => onChange([...pairs, { ...blankPair, source: pairs.at(-1)?.source ?? '', service: pairs.at(-1)?.service ?? '' }])}>
        Add language pair
      </button>
    </div>
  );
}
const blankPair = { source: '', target: '', service: '', unit: '', rate: '', currency: '' };

/** The admin-managed lists (lead sources, company types…), loaded once per form. */
export function useLookups() {
  const [l, setL] = useState(null);
  useEffect(() => { api('lookups').then(setL).catch(() => setL({})); }, []);
  return l;
}

const CLIENT_KEYS = ['name', 'company', 'client_type', 'lead_status', 'lead_source_id', 'company_type_id', 'industry_id', 'company_class_id',
  'company_size', 'region', 'country', 'email', 'phone', 'websites', 'linkedin', 'facebook', 'twitter', 'address', 'billing_address',
  'currency', 'notes'];

/** Warns while typing when a client or lead with the same name, email or website is already in the CRM. */
function DuplicateWarning({ v, exceptId }) {
  const [hits, setHits] = useState([]);
  const site = (v.websites || '').split(/\s+/).find(Boolean) || '';
  const key = [v.name, v.company, v.email, site].map((x) => (x || '').trim()).join('|');
  useEffect(() => {
    const [name, company, email] = key.split('|');
    if (name.length < 3 && company.length < 3 && !email.includes('@') && !site.includes('.')) { setHits([]); return; }
    let live = true;
    const t = setTimeout(() => {
      const qs = new URLSearchParams({ name, company, email, website: site, ...(exceptId ? { except: exceptId } : {}) });
      api('clients/duplicates?' + qs).then((r) => { if (live) setHits(r); }).catch(() => {});
    }, 400);
    return () => { live = false; clearTimeout(t); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, exceptId]);
  if (!hits.length) return null;
  return (
    <div className="dup-warn full" role="status">
      <b>Possible duplicate{hits.length > 1 ? 's' : ''}</b>
      <ul>
        {hits.map((h, i) => (
          <li key={i}>
            {h.id ? <a href={'#/clients/' + h.id} target="_blank" rel="noreferrer">{h.name}</a> : <b>{h.name}</b>}
            {' '}<span className="muted">({h.lead ? 'lead' : 'client'}{h.owner_name ? ', ' + h.owner_name : ''}) · {h.reasons.join(', ')}</span>
          </li>
        ))}
      </ul>
      <small className="muted">Check before saving, so the same company isn't added twice. You can still save if it's a different company.</small>
    </div>
  );
}

export function ClientForm({ client, lead = false, onSaved, onClose }) {
  const { user } = useSession();
  const isAdmin = can(user, 'clients.edit_all');
  const lookups = useLookups();
  const [users, setUsers] = useState([]);
  useEffect(() => { if (isAdmin) api('users').then((u) => setUsers(u.filter((x) => +x.active))).catch(() => {}); }, [isAdmin]);
  const initial = Object.fromEntries(CLIENT_KEYS.map((k) => [k, client?.[k] ?? '']));
  initial.owner_id = client ? client.owner_id ?? '' : user.id;
  if (!client) initial.lead_status = lead ? 'pipeline' : 'converted';
  initial.language_pairs = client?.language_pairs?.length
    ? client.language_pairs.map((p) => ({ ...blankPair, ...p, rate: trimNum(p.rate), unit: p.unit ?? '', currency: p.currency ?? '' }))
    : [{ ...blankPair }];
  const isLead = (v) => v.lead_status !== 'converted';
  const pick = (kind, field, v, set) => (
    <Field label={LOOKUP_KINDS.find((k) => k.id === kind).one}>
      <select value={v[field] ?? ''} onChange={set(field)}>
        <option value="">{lookups ? 'Not set' : 'Loading…'}</option>
        {(lookups?.[kind] || []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
    </Field>
  );
  return (
    <FormModal
      xwide
      title={client ? 'Edit ' + (client.lead_status === 'converted' ? 'client' : 'lead') : lead ? 'New lead' : 'New client'}
      initial={initial}
      submitLabel={client ? 'Save changes' : lead ? 'Add lead' : 'Add client'}
      onClose={onClose}
      onSubmit={async (v) => {
        const body = Object.fromEntries(CLIENT_KEYS.map((k) => [k, v[k]]));
        body.language_pairs = v.language_pairs;
        if (isAdmin) body.owner_id = v.owner_id === '' ? null : Number(v.owner_id);
        const r = client ? await api('clients/' + client.id, { method: 'PATCH', body }) : await api('clients', { method: 'POST', body });
        onSaved?.(client ? client.id : r.id);
      }}
    >
      {(v, set, setV) => (<>
        <h3 className="form-section full">Company</h3>
        <Field label="Company / client name"><input value={v.name} onChange={set('name')} required maxLength={160} /></Field>
        <Field label="Legal or parent company" hint="(optional)"><input value={v.company} onChange={set('company')} maxLength={160} /></Field>
        <DuplicateWarning v={v} exceptId={client?.id} />
        <Field label="Status">
          <select value={v.lead_status} onChange={set('lead_status')}>
            {LEAD_STATUSES.map((s) => <option key={s.id} value={s.id}>{s.id === 'converted' ? 'Client (converted)' : 'Lead: ' + s.label}</option>)}
          </select>
        </Field>
        <Field label="Client type">
          <select value={v.client_type} onChange={set('client_type')}>
            <option value="">Not set</option>
            {CLIENT_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
        </Field>
        {pick('lead_source', 'lead_source_id', v, set)}
        {pick('company_type', 'company_type_id', v, set)}
        {pick('industry', 'industry_id', v, set)}
        {pick('company_class', 'company_class_id', v, set)}
        <Field label="Company size">
          <select value={v.company_size} onChange={set('company_size')}>
            <option value="">Not set</option>
            {COMPANY_SIZES.map((s) => <option key={s} value={s}>{s} employees</option>)}
          </select>
        </Field>
        {isAdmin ? (
          <Field label="Owner (salesperson)">
            <select value={v.owner_id ?? ''} onChange={set('owner_id')}>
              <option value="">Nobody</option>
              {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </Field>
        ) : <div />}

        <h3 className="form-section full">Contact details</h3>
        <Field label="Email" hint="(general)"><input type="email" value={v.email} onChange={set('email')} /></Field>
        <Field label="Phone"><input type="tel" value={v.phone} onChange={set('phone')} /></Field>
        <Field label="Country"><input list="dl-countries" value={v.country} onChange={set('country')} maxLength={80} /></Field>
        <Field label="Region">
          <select value={v.region} onChange={set('region')}>
            <option value="">Not set</option>
            {REGIONS.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
          </select>
        </Field>
        <Field label="Websites" hint="(one per line)"><textarea rows={2} value={v.websites} onChange={set('websites')} placeholder="example.com" /></Field>
        <Field label="LinkedIn"><input value={v.linkedin} onChange={set('linkedin')} placeholder="linkedin.com/company/…" /></Field>
        <Field label="Facebook"><input value={v.facebook} onChange={set('facebook')} /></Field>
        <Field label="X / Twitter"><input value={v.twitter} onChange={set('twitter')} /></Field>
        <p className="hint full">Add the people you deal with under <b>Contacts</b> on the {isLead(v) ? 'lead' : 'client'}'s page.</p>

        <h3 className="form-section full">Address and billing</h3>
        <Field label="Address"><textarea rows={2} value={v.address} onChange={set('address')} maxLength={500} /></Field>
        <Field label="Billing address"><textarea rows={2} value={v.billing_address} onChange={set('billing_address')} maxLength={500} /></Field>
        <Field label="Billing currency" hint="(3 letters)"><input list="dl-currencies" value={v.currency} onChange={set('currency')} maxLength={3} placeholder={mainCurrency()} /></Field>
        <div />

        <h3 className="form-section full">Services and rates</h3>
        <div className="field full">
          <span>Language pairs <small>(service and rate optional)</small></span>
          <LanguagePairs pairs={v.language_pairs} defaultCurrency={v.currency || mainCurrency()} onChange={(language_pairs) => setV((o) => ({ ...o, language_pairs }))} />
        </div>
        <Field label="About this company" hint="(optional)" full><textarea rows={3} value={v.notes} onChange={set('notes')} /></Field>
      </>)}
    </FormModal>
  );
}

/** Choose one of the client's contacts, or type a name. */
function ContactPicker({ clientId, preset, v, set }) {
  const [list, setList] = useState(preset || null);
  useEffect(() => {
    if (preset) return;
    setList(null);
    if (!clientId) { setList([]); return; }
    api('clients/' + clientId).then((c) => setList(c.contacts || [])).catch(() => setList([]));
  }, [clientId, preset]);
  return (<>
    <Field label="Client contact" hint="(optional)">
      <select value={v.contact_id ?? ''} onChange={set('contact_id')}>
        <option value="">{list === null ? 'Loading…' : 'None'}</option>
        {(list || []).map((c) => <option key={c.id} value={c.id}>{c.name}{c.job_title ? ' · ' + c.job_title : ''}</option>)}
        <option value="other">Someone else (type a name)</option>
      </select>
    </Field>
    {v.contact_id === 'other' && (
      <Field label="Contact name"><input value={v.client_contact} onChange={set('client_contact')} maxLength={160} /></Field>
    )}
  </>);
}

/** Add or edit a person at a client. */
export function ContactForm({ clientId, contact, onSaved, onClose }) {
  const keys = ['name', 'job_title', 'email', 'mobile_phone', 'office_phone', 'country', 'linkedin', 'skype'];
  const initial = Object.fromEntries(keys.map((k) => [k, contact?.[k] ?? '']));
  initial.is_primary = !!Number(contact?.is_primary ?? 0);
  return (
    <FormModal
      wide
      title={contact ? 'Edit contact' : 'New contact'}
      initial={initial}
      submitLabel={contact ? 'Save changes' : 'Add contact'}
      onClose={onClose}
      onSubmit={async (v) => {
        if (contact) await api('contacts/' + contact.id, { method: 'PATCH', body: v });
        else await api('clients/' + clientId + '/contacts', { method: 'POST', body: v });
        onSaved?.();
      }}
    >
      {(v, set) => (<>
        <Field label="Name"><input value={v.name} onChange={set('name')} required maxLength={160} /></Field>
        <Field label="Job title"><input value={v.job_title} onChange={set('job_title')} maxLength={120} placeholder="e.g. Vendor manager" /></Field>
        <Field label="Email"><input type="email" value={v.email} onChange={set('email')} /></Field>
        <Field label="Country"><input list="dl-countries" value={v.country} onChange={set('country')} maxLength={80} /></Field>
        <Field label="Mobile phone"><input type="tel" value={v.mobile_phone} onChange={set('mobile_phone')} /></Field>
        <Field label="Office phone"><input type="tel" value={v.office_phone} onChange={set('office_phone')} /></Field>
        <Field label="LinkedIn"><input value={v.linkedin} onChange={set('linkedin')} placeholder="linkedin.com/in/…" /></Field>
        <Field label="Skype / Teams"><input value={v.skype} onChange={set('skype')} maxLength={120} /></Field>
        <label className="check full"><input type="checkbox" checked={v.is_primary} onChange={set('is_primary')} /> Main contact</label>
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
      api('clients').then((cs) => setClients(can(user, 'clients.edit_all') || can(user, 'projects.all') ? cs : cs.filter((c) => c.owner_id === user.id))).catch(() => setClients([]));
    }
  }, [project, clientId, user]);
  const main = mainCurrency();
  const zones = timeZones();
  const initial = project
    ? { ...project, title: project.title ?? '', manager_id: project.manager_id ?? '', client_contact: project.client_contact ?? '',
        contact_id: project.contact_id ?? (project.client_contact ? 'other' : ''),
        purchase_order: project.purchase_order ?? '', industry: project.industry ?? '', work_type: project.work_type ?? '', invoice_no: project.invoice_no ?? '',
        start_date: project.start_date ?? '', start_time: hhmm(project.start_time), due_date: project.due_date ?? '', due_time: hhmm(project.due_time),
        instructions: project.instructions ?? '', exchange_rate: trimNum(project.exchange_rate),
        services: project.services?.length ? project.services.map((l) => ({ ...l, rate: trimNum(l.rate), volume: trimNum(l.volume) })) : [blankLine()] }
    : { client_id: clientId ?? '', project_no: '', title: '', manager_id: user.id, client_contact: '', contact_id: '', status: 'new', purchase_order: '',
        industry: '', work_type: '', invoice_no: '', start_date: today(), start_time: '', due_date: '', due_time: '', time_zone: localTimeZone(),
        currency: main, exchange_rate: '1', instructions: '', services: [blankLine()] };
  return (
    <FormModal
      xwide
      title={project ? `Edit project #${project.project_no}` : 'New project'}
      initial={initial}
      submitLabel={project ? 'Save changes' : 'Create project'}
      onClose={onClose}
      onSubmit={async (v) => {
        const keys = ['project_no', 'title', 'manager_id', 'client_contact', 'status', 'purchase_order', 'industry', 'work_type', 'invoice_no',
          'start_date', 'start_time', 'due_date', 'due_time', 'time_zone', 'currency', 'exchange_rate', 'instructions', 'services'];
        const body = Object.fromEntries(keys.map((k) => [k, v[k]]));
        body.project_no = String(v.project_no ?? '');
        body.contact_id = v.contact_id === 'other' || v.contact_id === '' ? null : Number(v.contact_id);
        if (v.contact_id !== 'other') body.client_contact = '';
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
          <ContactPicker clientId={project ? project.client_id : v.client_id} preset={project?.client_contacts} v={v} set={set} />
          <Field label="Status">
            <select value={v.status} onChange={set('status')}>{PROJECT_STATUSES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
          </Field>
          <Field label="Purchase order" hint="(optional)"><input value={v.purchase_order} onChange={set('purchase_order')} maxLength={100} /></Field>
          <Field label="Work type" hint="(optional)">
            <select value={v.work_type || ''} onChange={set('work_type')}>
              <option value="">—</option>
              {[...WORK_TYPES, ...(v.work_type && !WORK_TYPES.includes(v.work_type) ? [v.work_type] : [])].map((x) => <option key={x}>{x}</option>)}
            </select>
          </Field>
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
          <Field label="Currency"><input list="dl-currencies" value={v.currency} onChange={set('currency')} maxLength={3} placeholder={main} /></Field>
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
    ? { ...task, title: task.title ?? '', start_date: task.start_date ?? '', start_time: hhmm(task.start_time), instructions: task.instructions ?? '',
        source_lang: task.source_lang ?? '', target_lang: task.target_lang ?? '', assignee_user_id: task.assignee_user_id ?? '',
        assignee_name: task.assignee_name ?? '', due_date: task.due_date ?? '', due_time: hhmm(task.due_time), notes: task.notes ?? '',
        vendor_id: task.vendor_id ?? '', vendor_unit: task.vendor_unit ?? '', vendor_rate: trimNum(task.vendor_rate), vendor_volume: trimNum(task.vendor_volume),
        rating: task.rating ?? '', who: task.work_mode === 'in_house' ? 'team' : task.assignee_name ? 'external' : 'vendor' }
    : { task_type: 'Translation', title: '', start_date: today(), start_time: '', instructions: '', source_lang: pairs[0]?.split('\t')[0] ?? '', target_lang: pairs[0]?.split('\t')[1] ?? '',
        assignee_user_id: '', assignee_name: '', who: 'vendor', due_date: project.due_date ?? '', due_time: hhmm(project.due_time),
        status: 'todo', notes: '', vendor_id: '', vendor_unit: '', vendor_rate: '', vendor_volume: '', rating: '' };
  const [vendors, setVendors] = useState(null);
  useEffect(() => { api('vendors').then(setVendors).catch(() => setVendors([])); }, []);
  // The project's volume for this task's pair and service, to suggest what the vendor is paid for.
  const projectLine = (v) => (project.services || []).find((s) => s.source_lang === v.source_lang && s.target_lang === v.target_lang
    && s.service.toLowerCase() === String(v.task_type).toLowerCase())
    || (project.services || []).find((s) => s.source_lang === v.source_lang && s.target_lang === v.target_lang);
  const vendorRate = (vd, v) => {
    const rs = (vd?.rates || []).filter((r) => r.source === v.source_lang && r.target === v.target_lang);
    return rs.find((r) => r.service.toLowerCase() === String(v.task_type).toLowerCase()) || rs.find((r) => !r.service) || rs[0];
  };
  return (
    <FormModal
      wide
      title={task ? 'Edit task' : 'New task'}
      initial={initial}
      submitLabel={task ? 'Save changes' : 'Add task'}
      onClose={onClose}
      onSubmit={async (v) => {
        const body = { task_type: v.task_type, work_type: v.work_type || '', title: v.title, work_mode: v.who === 'team' ? 'in_house' : 'freelance',
          start_date: v.start_date, start_time: v.start_time, instructions: v.instructions,
          source_lang: v.source_lang, target_lang: v.target_lang, due_date: v.due_date,
          due_time: v.due_time, status: v.status, notes: v.notes,
          assignee_user_id: v.who === 'team' ? v.assignee_user_id : '', assignee_name: v.who === 'external' ? v.assignee_name : '',
          vendor_id: v.who === 'vendor' ? v.vendor_id : '', rating: v.rating };
        // A new task can start with one line: the vendor's rate × the volume, or the in-house volume.
        if (!task && (v.vendor_rate !== '' || v.vendor_volume !== '') && v.vendor_volume !== '') {
          body.services = [{ kind: v.who === 'team' ? 'in_house' : 'vendor', source_lang: v.source_lang, target_lang: v.target_lang,
            service: v.task_type, unit: v.vendor_unit || SERVICE_UNITS[v.task_type] || 'Word', rate: v.who === 'team' ? '0' : v.vendor_rate, volume: v.vendor_volume }];
        }
        let r;
        if (task) await api('tasks/' + task.id, { method: 'PATCH', body });
        else r = await api('tasks', { method: 'POST', body: { ...body, project_id: project.id } });
        onSaved?.(task ? task.id : r.id);
      }}
    >
      {(v, set, setV) => (<>
        <Field label="Task name" hint="(optional)" full><input value={v.title} onChange={set('title')} maxLength={200} placeholder="e.g. ICF v3 – Spanish translation" /></Field>
        <Field label="Service">
          <input list="service-options-t" value={v.task_type} onChange={set('task_type')} required maxLength={80} />
          <datalist id="service-options-t">{SERVICES.map((x) => <option key={x} value={x} />)}</datalist>
        </Field>
        <Field label="Work type" hint="(optional)">
          <select value={v.work_type || ''} onChange={set('work_type')}>
            <option value="">{project.work_type ? 'Same as project (' + project.work_type + ')' : '—'}</option>
            {[...WORK_TYPES, ...(v.work_type && !WORK_TYPES.includes(v.work_type) ? [v.work_type] : [])].map((x) => <option key={x}>{x}</option>)}
          </select>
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
        <Field label="Type">
          <select value={v.who === 'team' ? 'in_house' : 'freelance'} onChange={(e) => setV((o) => ({ ...o, who: e.target.value === 'in_house' ? 'team' : 'vendor' }))}>
            <option value="freelance">Freelance (a vendor does it)</option>
            <option value="in_house">In-house (a team member does it)</option>
          </select>
        </Field>
        {v.who !== 'team' && (
          <Field label="Vendor source">
            <select value={v.who} onChange={set('who')}>
              <option value="vendor">From the vendor list</option>
              <option value="external">Not in the list (type a name)</option>
            </select>
          </Field>
        )}
        {v.who === 'vendor' ? (() => {
          const fits = (vendors || []).filter((vd) => vd.status !== 'inactive' && (!v.source_lang || vd.rates.some((r) => r.source === v.source_lang && r.target === v.target_lang)));
          const others = (vendors || []).filter((vd) => !fits.includes(vd) && (vd.status !== 'inactive' || String(vd.id) === String(v.vendor_id)));
          const label = (vd) => {
            const r = vendorRate(vd, v);
            return vd.name + (vd.status === 'testing' ? ' (testing)' : '') + (vd.avg_rating ? ' ' + stars(vd.avg_rating) : '')
              + (r?.rate != null ? ` · ${Number(r.rate)} ${r.currency || vd.currency || ''}${r.unit ? '/' + r.unit : ''}` : '');
          };
          return (
            <Field label="Vendor">
              <select value={v.vendor_id} required onChange={(e) => {
                const vd = (vendors || []).find((x) => String(x.id) === e.target.value);
                const r = vendorRate(vd, v);
                const line = projectLine(v);
                setV((o) => ({ ...o, vendor_id: e.target.value,
                  vendor_rate: o.vendor_rate || (r?.rate != null ? String(Number(r.rate)) : ''),
                  vendor_unit: o.vendor_unit || r?.unit || line?.price_unit || '',
                  vendor_volume: o.vendor_volume || (line ? trimNum(line.volume) : '') }));
              }}>
                <option value="">{vendors ? 'Choose a vendor' : 'Loading…'}</option>
                {fits.length > 0 && <optgroup label={v.source_lang ? `Work in ${v.source_lang} → ${v.target_lang}` : 'Vendors'}>{fits.map((vd) => <option key={vd.id} value={vd.id}>{label(vd)}</option>)}</optgroup>}
                {others.length > 0 && <optgroup label="Other vendors">{others.map((vd) => <option key={vd.id} value={vd.id}>{label(vd)}</option>)}</optgroup>}
              </select>
            </Field>
          );
        })() : v.who === 'team' ? (
          <Field label="Team member">
            <select value={v.assignee_user_id} onChange={set('assignee_user_id')}>
              <option value="">Not assigned yet</option>
              {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </Field>
        ) : (
          <Field label="Name"><input value={v.assignee_name} onChange={set('assignee_name')} maxLength={160} placeholder="e.g. Amina Yusuf" /></Field>
        )}
        <Field label="Start date" hint="(optional)"><input type="date" value={v.start_date} onChange={set('start_date')} /></Field>
        <Field label="Start time" hint="(optional)"><input type="time" value={v.start_time} onChange={set('start_time')} /></Field>
        <Field label="Due date" hint="(optional)"><input type="date" value={v.due_date} onChange={set('due_date')} /></Field>
        <Field label="Due time" hint={`(${(project.time_zone || 'UTC').replace(/_/g, ' ')})`}><input type="time" value={v.due_time} onChange={set('due_time')} /></Field>
        {!task && (<>
          <h3 className="form-section full">{v.who === 'team' ? 'Volume' : <>What we pay <small>({project.currency})</small></>}</h3>
          <Field label="Unit"><input list="unit-options-t" value={v.vendor_unit} onChange={set('vendor_unit')} maxLength={30} placeholder="Word" /></Field>
          <datalist id="unit-options-t">{PRICE_UNITS.map((x) => <option key={x} value={x} />)}</datalist>
          {v.who !== 'team' && <Field label="Rate"><input inputMode="decimal" value={v.vendor_rate} onChange={set('vendor_rate')} placeholder="0.06" /></Field>}
          <Field label="Volume"><input inputMode="decimal" value={v.vendor_volume} onChange={set('vendor_volume')} placeholder="0" /></Field>
          {v.who !== 'team' && <p className="field totals">Cost: <b>{v.vendor_rate !== '' && v.vendor_volume !== '' ? money(num(v.vendor_rate) * num(v.vendor_volume), false, project.currency) : '—'}</b></p>}
          <p className="hint full">You can add more lines, in-house weighting and over-quota work on the task's page.</p>
        </>)}
        {v.who === 'vendor' && (<>
          {v.status === 'done' && (
            <Field label="Quality rating" full>
              <div className="stars" role="radiogroup" aria-label="Quality rating">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button type="button" key={n} role="radio" aria-checked={Number(v.rating) === n} aria-label={n + ' star' + (n > 1 ? 's' : '')}
                    className={Number(v.rating) >= n ? 'on' : ''} onClick={() => setV((o) => ({ ...o, rating: Number(o.rating) === n ? '' : n }))}>★</button>
                ))}
              </div>
            </Field>
          )}
        </>)}
        <Field label="Instructions for this task" hint="(optional)" full><textarea rows={3} value={v.instructions} onChange={set('instructions')} /></Field>
        <Field label="Short note" hint="(optional, shown in lists)" full><input value={v.notes} onChange={set('notes')} maxLength={5000} /></Field>
      </>)}
    </FormModal>
  );
}

/** Edit all of a task's lines: vendor work, in-house work and over-quota work. */
export function TaskLinesForm({ task, vendorRates = [], onSaved, onClose }) {
  const blank = (kind) => ({ kind, source_lang: task.source_lang ?? '', target_lang: task.target_lang ?? '', service: task.task_type, unit: SERVICE_UNITS[task.task_type] || 'Word', rate: '', volume: '' });
  const initial = { lines: task.services.length
    ? task.services.map((l) => ({ ...l, source_lang: l.source_lang ?? '', target_lang: l.target_lang ?? '', rate: trimNum(l.rate), volume: trimNum(l.volume) }))
    : [blank(task.work_mode === 'in_house' ? 'in_house' : 'vendor')] };
  const suggest = (l) => {
    const r = vendorRates.find((x) => x.source === l.source_lang && x.target === l.target_lang && x.service.toLowerCase() === l.service.toLowerCase());
    return r?.rate != null ? String(Number(r.rate)) : '';
  };
  return (
    <FormModal
      xwide
      title="Task services"
      initial={initial}
      submitLabel="Save lines"
      onClose={onClose}
      onSubmit={async (v) => { await api('tasks/' + task.id, { method: 'PATCH', body: { services: v.lines } }); onSaved?.(); }}
    >
      {(v, set, setV) => {
        const setL = (i, k) => (e) => setV((o) => ({ ...o, lines: o.lines.map((l, j) => {
          if (j !== i) return l;
          const nl = { ...l, [k]: e.target.value };
          if ((k === 'service' || k === 'kind') && nl.kind === 'vendor' && !nl.rate) nl.rate = suggest(nl);
          return nl;
        }) }));
        return (<>
          <datalist id="tl-lang">{LANGUAGES.map((x) => <option key={x} value={x} />)}</datalist>
          <datalist id="tl-service">{SERVICES.map((x) => <option key={x} value={x} />)}</datalist>
          <datalist id="tl-unit">{PRICE_UNITS.map((x) => <option key={x} value={x} />)}</datalist>
          <div className="field full">
            <span>Lines <small>(cost = rate × volume, in {task.currency})</small></span>
            {v.lines.map((l, i) => (
              <div className="line-row task-line" key={i}>
                <select aria-label={'Type of line ' + (i + 1)} value={l.kind} onChange={setL(i, 'kind')}>
                  {TASK_LINE_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
                </select>
                <input aria-label={'Source language ' + (i + 1)} list="tl-lang" placeholder="From" value={l.source_lang} onChange={setL(i, 'source_lang')} />
                <input aria-label={'Target language ' + (i + 1)} list="tl-lang" placeholder="To" value={l.target_lang} onChange={setL(i, 'target_lang')} />
                <input aria-label={'Service ' + (i + 1)} list="tl-service" placeholder="Service" value={l.service} onChange={setL(i, 'service')} required />
                <input aria-label={'Unit ' + (i + 1)} list="tl-unit" placeholder="Unit" value={l.unit} onChange={setL(i, 'unit')} required />
                <input aria-label={'Volume ' + (i + 1)} inputMode="decimal" placeholder="Volume" value={l.volume} onChange={setL(i, 'volume')} />
                <input aria-label={'Rate ' + (i + 1)} inputMode="decimal" placeholder={l.kind === 'in_house' ? 'Rate (optional)' : 'Rate'} value={l.rate} onChange={setL(i, 'rate')} />
                <b className="line-total">{money(num(l.rate) * num(l.volume), false, task.currency)}</b>
                <button type="button" className="x" aria-label={'Remove line ' + (i + 1)} onClick={() => setV((o) => ({ ...o, lines: o.lines.filter((_, j) => j !== i) }))}>×</button>
              </div>
            ))}
            <div className="row-btns">
              {TASK_LINE_KINDS.map((k) => (
                <button type="button" key={k.id} className="btn ghost small" onClick={() => setV((o) => {
                  const nl = blank(k.id);
                  if (k.id === 'vendor') nl.rate = suggest(nl);
                  return { ...o, lines: [...o.lines, nl] };
                })}>Add {k.label.toLowerCase()}</button>
              ))}
            </div>
          </div>
          <p className="hint full">In-house lines in words or hours are converted to translation-equivalent words using the productivity list (an admin can change it under Lists). Only vendor and over-quota lines count as a cost.</p>
        </>);
      }}
    </FormModal>
  );
}

/** Add or edit a vendor (freelance linguist or agency). */
export function VendorForm({ vendor, onSaved, onClose }) {
  const { user } = useSession();
  const isAdmin = can(user, 'vendor_invoices');
  const keys = ['name', 'company', 'vendor_type', 'status', 'email', 'mobile_phone', 'office_phone', 'country', 'native_language', 'address',
    'billing_address', 'website', 'linkedin', 'currency', 'payment_method', 'payment_details', 'notes'];
  const initial = Object.fromEntries(keys.map((k) => [k, vendor?.[k] ?? '']));
  if (!vendor) { initial.vendor_type = 'freelancer'; initial.status = 'testing'; }
  initial.rates = vendor?.rates?.length
    ? vendor.rates.map((p) => ({ ...blankPair, ...p, rate: trimNum(p.rate), unit: p.unit ?? '', currency: p.currency ?? '' }))
    : [{ ...blankPair, service: 'Translation', unit: 'Word' }];
  return (
    <FormModal
      xwide
      title={vendor ? 'Edit vendor' : 'New vendor'}
      initial={initial}
      submitLabel={vendor ? 'Save changes' : 'Add vendor'}
      onClose={onClose}
      onSubmit={async (v) => {
        const body = Object.fromEntries(keys.filter((k) => k !== 'payment_details' || isAdmin).map((k) => [k, v[k]]));
        body.rates = v.rates;
        const r = vendor ? await api('vendors/' + vendor.id, { method: 'PATCH', body }) : await api('vendors', { method: 'POST', body });
        onSaved?.(vendor ? vendor.id : r.id);
      }}
    >
      {(v, set, setV) => (<>
        <h3 className="form-section full">Vendor</h3>
        <Field label="Name"><input value={v.name} onChange={set('name')} required maxLength={160} placeholder="Person or agency name" /></Field>
        <Field label="Company" hint="(optional)"><input value={v.company} onChange={set('company')} maxLength={160} /></Field>
        <Field label="Type">
          <select value={v.vendor_type} onChange={set('vendor_type')}>{VENDOR_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select>
        </Field>
        <Field label="Status">
          <select value={v.status} onChange={set('status')}>{VENDOR_STATUSES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select>
        </Field>
        <Field label="Native language"><input list="lang-options-v" value={v.native_language} onChange={set('native_language')} maxLength={60} /></Field>
        <datalist id="lang-options-v">{LANGUAGES.map((x) => <option key={x} value={x} />)}</datalist>
        <Field label="Country"><input list="dl-countries" value={v.country} onChange={set('country')} maxLength={80} /></Field>

        <h3 className="form-section full">Contact details</h3>
        <Field label="Email"><input type="email" value={v.email} onChange={set('email')} /></Field>
        <Field label="Mobile phone"><input type="tel" value={v.mobile_phone} onChange={set('mobile_phone')} /></Field>
        <Field label="Office phone"><input type="tel" value={v.office_phone} onChange={set('office_phone')} /></Field>
        <Field label="Website"><input value={v.website} onChange={set('website')} placeholder="example.com" /></Field>
        <Field label="LinkedIn or ProZ profile"><input value={v.linkedin} onChange={set('linkedin')} /></Field>
        <Field label="Address"><input value={v.address} onChange={set('address')} maxLength={500} /></Field>

        <h3 className="form-section full">Services and rates</h3>
        <div className="field full">
          <span>What they translate and what they charge</span>
          <LanguagePairs pairs={v.rates} defaultCurrency={v.currency || mainCurrency()} onChange={(rates) => setV((o) => ({ ...o, rates }))} />
        </div>

        <h3 className="form-section full">Payment</h3>
        <Field label="Currency they invoice in" hint="(3 letters)"><input list="dl-currencies" value={v.currency} onChange={set('currency')} maxLength={3} placeholder={mainCurrency()} /></Field>
        <Field label="Payment method">
          <select value={v.payment_method} onChange={set('payment_method')}>
            <option value="">Not set</option>
            {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </Field>
        <Field label="Billing address"><textarea rows={2} value={v.billing_address} onChange={set('billing_address')} maxLength={500} /></Field>
        {isAdmin
          ? <Field label="Payment details" hint="(admins only)"><textarea rows={2} value={v.payment_details} onChange={set('payment_details')} maxLength={5000} placeholder="IBAN, PayPal email…" /></Field>
          : <p className="hint">Only admins can see or edit bank and payment details.</p>}
        <Field label="Notes" hint="(optional)" full><textarea rows={3} value={v.notes} onChange={set('notes')} /></Field>
      </>)}
    </FormModal>
  );
}
