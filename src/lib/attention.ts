// Labels and allowed moves for Needs attention. The rules themselves live in the database
// (sync_tasks, attention_cases and move_case in migration 20261217000000_last_changes.sql).

export type Health = 'red' | 'yellow' | 'green';
export type Status = 'new' | 'follow_up' | 'relapsed' | 'waiting' | 'in_conversation' | 'active' | 'scheduled' | 'back' | 'lost';
export type Tab = 'today' | 'progress' | 'scheduled' | 'back' | 'lost';

/** In the order they're listed and sorted. */
export const STATUS: Record<Status, string> = {
  new: 'New', follow_up: 'Follow-up', relapsed: 'Relapsed', waiting: 'Waiting for reply', in_conversation: 'In conversation',
  active: 'Active again', scheduled: 'Scheduled', back: 'Back on track', lost: 'Lost',
};
export const STATUS_ORDER = Object.keys(STATUS) as Status[];
export const STATUS_GROUPS: [string, Status[]][] = [
  ['Today', ['new', 'follow_up', 'relapsed']], ['In progress', ['waiting', 'in_conversation', 'active']],
  ['Scheduled', ['scheduled']], ['Closed', ['back', 'lost']],
];
export const TABS: Record<Tab, string> = {
  today: 'Today', progress: 'In progress', scheduled: 'Scheduled', back: 'Back on track', lost: 'Lost',
};

/** Where each status can go by hand; move_case() in the database checks the same list. */
export const MOVES: Record<Status, Status[]> = {
  new: ['waiting', 'lost'], follow_up: ['waiting', 'lost'], relapsed: ['waiting', 'lost'],
  waiting: ['in_conversation', 'scheduled', 'lost'], in_conversation: ['scheduled', 'lost'],
  active: ['back', 'lost'], scheduled: ['waiting', 'in_conversation', 'scheduled', 'lost'],
  back: ['active', 'lost'], lost: ['waiting', 'in_conversation', 'scheduled'],
};
/** Set by the rules, never by hand (except Back on track → Active again, which takes a confirmation back). */
export const AUTOMATIC: Partial<Record<Status, string>> = {
  new: 'Set automatically when the Heartbeat or post limit is reached',
  follow_up: 'Set automatically when the scheduled date is reached',
  relapsed: 'Set automatically when they slip again after Back on track',
  active: 'Set automatically when they post again and are active on Heartbeat',
};

export const BACK_REASONS: Record<string, string> = { after_reply: 'Back after reply', own: 'Back on their own' };
export const LOST_REASONS: Record<string, string> = { no_reaction: 'No reaction', paused: 'Paused / stopped', other: 'Other' };
/** As shown in the Back on track and Lost tables */
export const REASON_SHORT: Record<string, string> = { after_reply: 'After reply', own: 'On their own', after_lost: 'After lost', ...LOST_REASONS };
export const CHANNELS = ['Heartbeat DM', 'E-mail', 'WhatsApp', 'Phone call', 'Video call', 'Other'] as const;
export const SCHEDULE_DAYS = [3, 7, 14, 30];

export interface Rules { checkin_heartbeat_days: number; checkin_post_days: number; contract_red_days: number; relapse_days: number }
export const RULE_DEFAULTS: Rules = { checkin_heartbeat_days: 30, checkin_post_days: 30, contract_red_days: 30, relapse_days: 180 };
export const RULE_KEYS = Object.keys(RULE_DEFAULTS) as (keyof Rules)[];

export interface Case {
  student_id: string; task_id: number; status: Status; tab: Tab; due_on: string; since: string; reason: string | null;
}
export interface HealthRow {
  student_id: string; health: Health;
  hb_days: number | null; post_days: number | null;      // null: never
  hb_linked: boolean; post_known: boolean;               // false: shown as n/a and never a hit
  hb_hit: string | null; post_hit: string | null;        // the day the limit was hit
  last_login_day: string | null; last_post_day: string | null;
}

/** The dot: red turns black when the contract also ends within its limit (0 to that many days left). */
export type DotColor = Health | 'black';
export const dotColor = (h: Health, contractDays: number | null, rules: Rules): DotColor =>
  h === 'red' && contractDays !== null && contractDays >= 0 && contractDays <= rules.contract_red_days ? 'black' : h;

export const istDay = (t: string) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
export const shortDate = (d: string, year = false) => new Date(`${d.slice(0, 10)}T00:00:00Z`)
  .toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}) });

/** "3 d overdue" / "Today" for a due day. */
export function dueText(due: string, today: string) {
  const d = Math.round((Date.parse(today) - Date.parse(due)) / 864e5);
  return d > 0 ? `${d} d overdue` : 'Today';
}

// ───────────── sorting ─────────────

/** One line of a Needs attention table, with everything it can be sorted by. */
export interface Row {
  c: Case; handle: string; color: DotColor;
  hb: number | null; post: number | null;                // days; null when never, undefined days use *Known
  hbKnown: boolean; postKnown: boolean; contract: number | null; contact: number | null;
}
const COLOR = { green: 0, yellow: 1, red: 2, black: 3 } as const;
const days = (d: number | null, known: boolean) => (known ? d ?? 99999 : -1);   // never: more than any number; n/a: last
const statusRank = (s: Status) => STATUS_ORDER.indexOf(s);

const KEY: Record<string, (r: Row, tab: Tab) => (number | string)[]> = {
  task: (r) => [COLOR[r.color], statusRank(r.c.status)],
  status: (r) => [statusRank(r.c.status), COLOR[r.color]],
  student: (r) => [r.handle],
  reason: (r) => [REASON_SHORT[r.c.reason ?? ''] ?? ''],
  heartbeat: (r) => [days(r.hb, r.hbKnown)],
  post: (r) => [days(r.post, r.postKnown)],
  contract: (r) => [r.contract ?? 99999],
  due: (r, tab) => [tab === 'progress' ? r.c.since : r.c.due_on],
  contact: (r) => [r.contact ?? 99999],
};
export const SORT_KEYS = Object.keys(KEY);
/** Columns that start A→Z / soonest first; the day columns start with the most days. */
export const ASC_FIRST = ['task', 'status', 'student', 'reason', 'contract', 'due'];

const compare = (a: (number | string)[], b: (number | string)[]) => {
  for (let i = 0; i < a.length; i++) {
    const d = typeof a[i] === 'string' ? (a[i] as string).localeCompare(b[i] as string) : (a[i] as number) - (b[i] as number);
    if (d) return d;
  }
  return 0;
};

/** Without a chosen column: what needs a coach first (Today), or who is closest to done (the other tabs). */
const DEFAULT: Record<Tab, (r: Row) => (number | string)[]> = {
  today: (r) => [-Math.min(COLOR[r.color], 2), statusRank(r.c.status), -Math.max(days(r.hb, r.hbKnown), days(r.post, r.postKnown))],
  progress: (r) => [Math.min(COLOR[r.color], 2), r.c.status === 'in_conversation' ? 0 : 1, r.c.since],
  scheduled: (r) => [Math.min(COLOR[r.color], 2), r.c.due_on],
  back: () => [0],
  lost: () => [0],
};

export function sortRows(rows: Row[], tab: Tab, sort: { key: string; dir: 'asc' | 'desc' } | null): Row[] {
  const byHandle = (a: Row, b: Row) => a.handle.localeCompare(b.handle);
  if (!sort || !KEY[sort.key]) {
    if (tab === 'back' || tab === 'lost') return [...rows].sort((a, b) => b.c.since.localeCompare(a.c.since) || byHandle(a, b));
    return [...rows].sort((a, b) => compare(DEFAULT[tab](a), DEFAULT[tab](b)) || byHandle(a, b));
  }
  const flip = sort.dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => flip * compare(KEY[sort.key](a, tab), KEY[sort.key](b, tab)) || byHandle(a, b));
}
