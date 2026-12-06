// Labels and small helpers for Needs attention (check-ins) and Renewals. The rules that open and move
// tasks live in sync_tasks() in the database (migration 20261206100000_followups.sql).

export type Health = 'red' | 'yellow' | 'green';

export const CHANNELS = ['Heartbeat DM', 'WhatsApp', 'E-mail', 'Call', 'Instagram DM'] as const;
export const TOPICS = ['How are they doing?', 'Posting', 'Heartbeat activity', 'Content feedback', 'Renewal', 'Other'] as const;
export const OUTCOMES: Record<string, string> = { waiting: 'Waiting for reply', in_conversation: 'In conversation' };
export const BACK_REASONS = ['Came back on their own', 'After our contact'] as const;
export const LOST_REASONS: Record<string, string> = {
  no_reaction: 'No reaction to my contacts', paused: 'Paused', not_renewing: 'Not renewing', other: 'Other',
};
/** Short form for the Lost tab */
export const LOST_SHORT: Record<string, string> = { no_reaction: 'No reaction', paused: 'Paused', not_renewing: 'Not renewing', other: 'Other' };

export const CHECKIN_LABEL: Record<string, string> = {
  new: 'New', follow_up: 'Follow-up', relapsed: 'Relapsed', waiting: 'Waiting for reply', in_conversation: 'In conversation',
};
export const RENEWAL_STATUS: Record<string, string> = {
  not_started: 'Not started', in_conversation: 'In conversation', committed: 'Committed', renewed: 'Renewed', not_renewing: 'Not renewing',
};
export const OPEN_RENEWAL = ['not_started', 'in_conversation', 'committed'];
export const OPEN_CHECKIN = ['open', 'in_progress', 'scheduled'];

export interface Rules {
  checkin_heartbeat_days: number; checkin_post_days: number; red_days: number; strong_red_days: number;
  schedule_days: number; relapse_days: number; renewal_days: number; contract_red_days: number; pipeline_days: number;
}
export const RULE_DEFAULTS: Rules = {
  checkin_heartbeat_days: 14, checkin_post_days: 14, red_days: 30, strong_red_days: 30,
  schedule_days: 14, relapse_days: 120, renewal_days: 30, contract_red_days: 14, pipeline_days: 60,
};
export const RULE_KEYS = Object.keys(RULE_DEFAULTS) as (keyof Rules)[];

export interface Task {
  id: number; student_id: string; kind: 'checkin' | 'renewal'; status: string; label: string | null;
  due_on: string | null; contract_end: string | null; lead_note: string | null; reason: string | null;
  snoozed_until: string | null; since: string; created_at: string; closed_at: string | null;
}
export interface HealthRow {
  student_id: string; health: Health; hb_days: number | null; post_days: number;
  last_login_day: string | null; last_post_day: string | null;
}

export const istDay = (t: string) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
export const shortDate = (d: string, year = false) => new Date(`${d.slice(0, 10)}T00:00:00Z`)
  .toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}) });

/** "3 d overdue" / "Today" for a due day. */
export function dueText(due: string, today: string) {
  const d = Math.round((Date.parse(today) - Date.parse(due)) / 864e5);
  return d > 0 ? `${d} d overdue` : d === 0 ? 'Today' : `in ${-d} d`;
}

/** Overdue vs due today, for the Today and To do groups. */
export const isOverdue = (due: string, today: string) => due < today;
