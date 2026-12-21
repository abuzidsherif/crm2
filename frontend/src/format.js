export const QUOTE_STATUSES = [
  { id: 'draft', label: 'Draft' },
  { id: 'sent', label: 'Sent' },
  { id: 'negotiation', label: 'Negotiation' },
  { id: 'accepted', label: 'Accepted' },
  { id: 'rejected', label: 'Rejected' },
];
export const OPEN_QUOTE_STATUSES = QUOTE_STATUSES.slice(0, 3);
export const quoteStatusLabel = (id) => QUOTE_STATUSES.find((s) => s.id === id)?.label ?? id;

let currency = 'USD';
export const setCurrency = (c) => { currency = c || 'USD'; };

export function moneyShort(v) {
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency, notation: 'compact', maximumFractionDigits: 1 }).format(Number(v) || 0); }
  catch { return money(v); }
}

export const mainCurrency = () => currency;

export function money(v, compact = false, cur = currency) {
  const n = Number(v) || 0;
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency', currency: cur || currency,
      maximumFractionDigits: compact || Number.isInteger(n) ? 0 : 2,
      notation: compact && Math.abs(n) >= 100000 ? 'compact' : 'standard',
    }).format(n);
  } catch {
    return (cur || currency) + ' ' + n.toFixed(2);
  }
}

// Dates from MySQL: "2026-12-18" or "2026-12-18 10:20:00". Parse as local dates, not UTC.
export function parseDate(s) {
  if (!s) return null;
  const [d, t = '00:00:00'] = String(s).split(' ');
  const [y, m, day] = d.split('-').map(Number);
  const [h, mi] = t.split(':').map(Number);
  return new Date(y, m - 1, day, h, mi);
}
export function date(s) {
  const d = parseDate(s);
  return d ? d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
}
export function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function daysFromToday(s) {
  const d = parseDate(s);
  if (!d) return null;
  const t = parseDate(today());
  return Math.round((d - t) / 86400000);
}

export const CLIENT_TYPES = [
  { id: 'lsp', label: 'LSP' },
  { id: 'direct', label: 'Direct client' },
];
export const clientTypeLabel = (id) => CLIENT_TYPES.find((t) => t.id === id)?.label ?? '';

// Suggestions only: any language name can be typed.
export const LANGUAGES = ['Arabic', 'Bengali', 'Bulgarian', 'Chinese (Simplified)', 'Chinese (Traditional)', 'Croatian', 'Czech',
  'Danish', 'Dutch', 'English', 'English (UK)', 'English (US)', 'Estonian', 'Farsi', 'Finnish', 'French', 'French (Canada)', 'German',
  'Greek', 'Hebrew', 'Hindi', 'Hungarian', 'Indonesian', 'Italian', 'Japanese', 'Korean', 'Latvian', 'Lithuanian', 'Malay',
  'Norwegian', 'Polish', 'Portuguese (Brazil)', 'Portuguese (Portugal)', 'Romanian', 'Russian', 'Serbian', 'Slovak', 'Slovenian',
  'Spanish', 'Spanish (Latin America)', 'Swahili', 'Swedish', 'Tagalog', 'Thai', 'Turkish', 'Ukrainian', 'Urdu', 'Vietnamese'];

/** Stored as one URL per line. */
export const websiteList = (s) => (s ? String(s).split('\n').filter(Boolean) : []);
export const websiteLabel = (url) => url.replace(/^https?:\/\//i, '').replace(/\/$/, '');

export const PROJECT_STATUSES = [
  { id: 'new', label: 'New' },
  { id: 'in_progress', label: 'In progress' },
  { id: 'on_hold', label: 'On hold' },
  { id: 'delivered', label: 'Delivered' },
  { id: 'completed', label: 'Completed' },
  { id: 'cancelled', label: 'Cancelled' },
];
export const projectStatusLabel = (id) => PROJECT_STATUSES.find((s) => s.id === id)?.label ?? id;

// Suggestions only: any value can be typed.
export const SERVICES = ['Translation', 'Editing', 'Proofreading', 'Translation + Editing', 'MTPE', 'Review', 'DTP', 'Transcription',
  'Subtitling', 'Voice-over', 'Interpreting', 'Localization', 'LQA', 'Certified translation', 'Project management'];
export const PRICE_UNITS = ['Word', 'New word', 'Character', 'Page', 'Line', 'Hour', 'Minute', 'Day', 'Project'];
export const INDUSTRIES = ['General', 'Medical', 'Pharmaceutical', 'Clinical trials', 'Medical devices', 'Legal', 'Financial',
  'Technical', 'IT / Software', 'Marketing', 'Life sciences', 'Automotive', 'Energy', 'Government', 'E-learning', 'Gaming'];

export const localTimeZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } };
export function timeZones() {
  try { const z = Intl.supportedValuesOf('timeZone'); return z.includes('UTC') ? z : ['UTC', ...z]; }
  catch { return ['UTC', localTimeZone()]; }
}
export const hhmm = (t) => (t ? String(t).slice(0, 5) : '');
export const projectRef = (p) => '#' + p.project_no;

export const TASK_STATUSES = [
  { id: 'todo', label: 'To do' },
  { id: 'in_progress', label: 'In progress' },
  { id: 'on_hold', label: 'On hold' },
  { id: 'done', label: 'Delivered' },
  { id: 'cancelled', label: 'Cancelled' },
];
export const taskStatusLabel = (id) => TASK_STATUSES.find((s) => s.id === id)?.label ?? id;

/* ---------- Leads ---------- */
export const LEAD_STATUSES = [
  { id: 'pipeline', label: 'In pipeline' },
  { id: 'in_contact', label: 'In contact' },
  { id: 'contracted', label: 'Contracted' },
  { id: 'not_interested', label: 'Not interested' },
  { id: 'lost', label: 'Lost' },
  { id: 'converted', label: 'Client' },
];
export const leadStatusLabel = (id) => LEAD_STATUSES.find((s) => s.id === id)?.label ?? id;
export const COMPANY_SIZES = ['1-10', '11-50', '51-200', '201-500', '501-1000', '1000+'];
export const REGIONS = [
  { id: 'africa', label: 'Africa' }, { id: 'asia', label: 'Asia' }, { id: 'europe', label: 'Europe' },
  { id: 'north_america', label: 'North America' }, { id: 'south_america', label: 'South America' },
  { id: 'middle_east', label: 'Middle East' }, { id: 'oceania', label: 'Oceania' }, { id: 'other', label: 'Other' },
];
export const regionLabel = (id) => REGIONS.find((r) => r.id === id)?.label ?? '';
export const LOOKUP_KINDS = [
  { id: 'lead_source', field: 'lead_source_id', label: 'Lead sources', one: 'Lead source' },
  { id: 'company_type', field: 'company_type_id', label: 'Company types', one: 'Company type' },
  { id: 'industry', field: 'industry_id', label: 'Industries', one: 'Industry' },
  { id: 'company_class', field: 'company_class_id', label: 'Company classes', one: 'Class' },
  { id: 'lost_reason', field: null, label: 'Quote rejection reasons', one: 'Reason' },
];
/** Reference lists: the choices offered across the CRM. Records keep the text they were saved with. */
export const REFERENCE_KINDS = [
  { id: 'service', label: 'Services', one: 'Service', extra: 'Default unit' },
  { id: 'price_unit', label: 'Pricing units', one: 'Unit' },
  { id: 'language', label: 'Languages', one: 'Language' },
  { id: 'work_type', label: 'Work types', one: 'Work type' },
  { id: 'payment_method', label: 'Payment methods', one: 'Payment method' },
  { id: 'currency', label: 'Currencies', one: 'Currency', extra: 'Code', extraRequired: true },
  { id: 'country', label: 'Countries', one: 'Country' },
  { id: 'region', label: 'Regions', one: 'Region' },
];
/** Name of a lookup entry from GET lookups data. */
export const lookupName = (lookups, kind, id) => (lookups?.[kind] || []).find((l) => l.id === Number(id))?.name ?? '';

/* ---------- Vendors ---------- */
export const VENDOR_TYPES = [{ id: 'freelancer', label: 'Freelancer' }, { id: 'company', label: 'Company' }];
export const VENDOR_STATUSES = [{ id: 'approved', label: 'Approved' }, { id: 'testing', label: 'Testing' }, { id: 'inactive', label: 'Inactive' }];
export const vendorStatusLabel = (id) => VENDOR_STATUSES.find((s) => s.id === id)?.label ?? id;
export const vendorTypeLabel = (id) => VENDOR_TYPES.find((s) => s.id === id)?.label ?? id;
export const PAYMENT_METHODS = ['Bank transfer', 'PayPal', 'Wise', 'Payoneer', 'Skrill', 'Other'];
export const COUNTRIES = [];
export const CURRENCIES = [];      // [{ code, name }]
export const WORK_TYPES = ['Standard', 'Urgent', 'Rush (24 hours)', 'Weekend', 'Certified'];
export const SERVICE_UNITS = {};   // service name -> default unit

/** Fills the suggestion lists from Lists (GET lookups), in place, so every form uses the edited lists. */
export function applyLists(l) {
  if (!l) return;
  const fill = (arr, items) => { if (items && items.length) arr.splice(0, arr.length, ...items); };
  fill(LANGUAGES, l.language?.map((x) => x.name));
  fill(SERVICES, l.service?.map((x) => x.name));
  fill(PRICE_UNITS, l.price_unit?.map((x) => x.name));
  fill(INDUSTRIES, l.industry?.map((x) => x.name));
  fill(PAYMENT_METHODS, l.payment_method?.map((x) => x.name));
  fill(COUNTRIES, l.country?.map((x) => x.name));
  fill(CURRENCIES, l.currency?.filter((x) => x.extra).map((x) => ({ code: x.extra, name: x.name })));
  fill(WORK_TYPES, l.work_type?.map((x) => x.name));
  fill(REGIONS, l.region?.map((x) => ({ id: x.extra || x.name, label: x.name })));
  Object.keys(SERVICE_UNITS).forEach((k) => delete SERVICE_UNITS[k]);
  (l.service || []).forEach((x) => { if (x.extra) SERVICE_UNITS[x.name] = x.extra; });
}
export const stars = (r) => (r ? '★'.repeat(Math.round(r)) + '☆'.repeat(5 - Math.round(r)) : '');
export const TASK_LINE_KINDS = [
  { id: 'vendor', label: 'Vendor work', hint: 'What we pay the vendor' },
  { id: 'in_house', label: 'In-house work', hint: 'Weighted by productivity' },
  { id: 'over_quota', label: 'Over quota', hint: 'Paid in-house work above the quota' },
];
