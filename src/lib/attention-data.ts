import 'server-only';
// Data for Needs attention: the cases brought up to date by the rules, every active student, and the limits.
import type { supabase } from '@/lib/supabase';
import { allRows, studentRows, type StudentRow } from '@/lib/stats';
import { RULE_DEFAULTS, RULE_KEYS, type Case, type Rules } from '@/lib/attention';

type DB = Awaited<ReturnType<typeof supabase>>;

const cases = (db: DB) => allRows((a, b) => db.rpc('attention_cases').order('student_id').range(a, b)) as Promise<Case[]>;

export async function getRules(db: DB): Promise<Rules> {
  const { data } = await db.from('settings').select(RULE_KEYS.join(', ')).single();
  return { ...RULE_DEFAULTS, ...((data ?? {}) as Partial<Rules>) };
}

export async function attentionData(db: DB) {
  // Bring the cases up to date first (also runs every hour), so new limits and roster edits show now
  await db.rpc('sync_tasks');
  const [students, all, rules] = await Promise.all([studentRows(db), cases(db), getRules(db)]);
  const byId = new Map<string, StudentRow>(students.filter((s) => s.status === 'active').map((s) => [s.id, s]));
  return { byId, cases: all.filter((c) => byId.has(c.student_id)), rules };
}

/** Today's check-ins, for the sidebar badge, the Overview and the Settings preview. */
export async function dueCounts(db: DB, today: string) {
  const open = (await cases(db)).filter((c) => c.tab === 'today');
  const overdue = open.filter((c) => c.due_on < today).length;
  return { overdue, today: open.length - overdue, total: open.length };
}
