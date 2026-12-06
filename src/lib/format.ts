const TZ = 'Asia/Kolkata';

/** "1 day" / "3 days" */
export const days = (n: number) => `${n} ${Math.abs(n) === 1 ? 'day' : 'days'}`;

/** Calendar days (IST) since something: "today", "1 day ago", "3 days ago". */
export const daysAgo = (n: number) => (n === 0 ? 'today' : `${days(n)} ago`);

export function relative(ts: string | null | undefined): string {
  if (!ts) return 'never';
  const mins = Math.round((Date.now() - new Date(ts).getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} hour${hrs === 1 ? '' : 's'} ago`;
  const days = Math.round(hrs / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

export function day(ts: string | null | undefined): string {
  if (!ts) return '';
  return new Date(ts).toLocaleDateString('en-GB', { timeZone: TZ, day: 'numeric', month: 'short' });
}

export function weekLabel(weekStart: string): string {
  const d = new Date(`${weekStart}T00:00:00+05:30`);
  return d.toLocaleDateString('en-GB', { timeZone: TZ, day: 'numeric', month: 'short' });
}

// ───────────── daily scrape schedule ─────────────
// pg_cron runs in UTC; the team thinks in IST (UTC+5:30). Only daily schedules are allowed
// ("m h * * *"), matching the settings.scrape_cron check constraint.
const IST_OFFSET = 330;
const DAY = 1440;

/** "HH:MM" IST → daily cron in UTC. */
export function istToCron(time: string): string | null {
  const m = time.match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  if (!m) return null;
  const utc = (Number(m[1]) * 60 + Number(m[2]) - IST_OFFSET + DAY) % DAY;
  return `${utc % 60} ${Math.floor(utc / 60)} * * *`;
}

/** Daily cron in UTC → "HH:MM" IST. */
export function cronToIst(cron: string): string | null {
  const m = cron.trim().match(/^(\d{1,2}) (\d{1,2}) \* \* \*$/);
  if (!m) return null;
  const ist = (Number(m[2]) * 60 + Number(m[1]) + IST_OFFSET) % DAY;
  return `${String(Math.floor(ist / 60)).padStart(2, '0')}:${String(ist % 60).padStart(2, '0')}`;
}

export const OUTCOME_LABEL: Record<string, string> = {
  ok: 'OK',
  private: 'Private account',
  not_found: 'Not found',
  error: 'Scrape error',
  never_scraped: 'Not scraped yet',
};

export function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Minimal CSV parser: quoted fields, commas, CRLF. Returns rows of trimmed cells. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell.trim()); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell.trim()); cell = '';
      if (row.some((x) => x)) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell.trim());
  if (row.some((x) => x)) rows.push(row);
  return rows;
}

// ───────────── roster dates (the team types DD.MM.YYYY) ─────────────
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const iso = (y: number, m: number, d: number) => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d
    ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null;
};

/** "04.12.2026", "4/12/2026", "2026-12-04" or "2026/12/04" → "2026-12-04"; null if it isn't a real date. */
export function parseDay(s: string): string | null {
  const t = s.trim();
  let m = t.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (m) return iso(+m[3], +m[2], +m[1]);
  m = t.match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})$/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  return null;
}

/** "2026-12-04" → "04.12.2026" */
export const dmy = (d: string | null | undefined) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : '');

/** "Dec 2026", "December 2026", "12.2026", "12/2026", "2026-12" or a full date → "2026-12-01"; null if not a month. */
export function parseMonth(s: string): string | null {
  const t = s.trim().toLowerCase();
  let m = t.match(/^([a-z]{3})[a-z]*\.?\s+(\d{4})$/);
  if (m && MONTHS.includes(m[1])) return iso(+m[2], MONTHS.indexOf(m[1]) + 1, 1);
  m = t.match(/^(\d{1,2})[./-](\d{4})$/);
  if (m) return iso(+m[2], +m[1], 1);
  m = t.match(/^(\d{4})[./-](\d{1,2})$/);
  if (m) return iso(+m[1], +m[2], 1);
  const d = parseDay(t);
  return d ? `${d.slice(0, 7)}-01` : null;
}

/** "2026-12-01" → "Dec 2026" */
export const monthLabel = (d: string | null | undefined) =>
  d ? `${MONTHS[+d.slice(5, 7) - 1].replace(/^./, (c) => c.toUpperCase())} ${d.slice(0, 4)}` : '';

/** Roster status names as the team says them. */
export const STATUS_LABEL: Record<string, string> = { active: 'Active', left: 'Former', refunded: 'Refund', removed: 'Removed', paused: 'Paused' };
