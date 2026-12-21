export const STAGES = [
  { id: 'lead', label: 'New lead' },
  { id: 'contacted', label: 'Contacted' },
  { id: 'quote_sent', label: 'Quote sent' },
  { id: 'negotiation', label: 'Negotiation' },
  { id: 'won', label: 'Won' },
  { id: 'lost', label: 'Lost' },
];
export const OPEN_STAGES = STAGES.slice(0, 4);
export const stageLabel = (id) => STAGES.find((s) => s.id === id)?.label ?? id;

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
  { id: 'done', label: 'Done' },
  { id: 'cancelled', label: 'Cancelled' },
];
export const taskStatusLabel = (id) => TASK_STATUSES.find((s) => s.id === id)?.label ?? id;
