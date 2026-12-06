import 'server-only';
// Data for Needs attention and Renewals: the tasks brought up to date by the rules, every active
// student with their health, and the rules themselves.
import type { supabase } from '@/lib/supabase';
import { allRows, studentRows, type StudentRow } from '@/lib/stats';
import { RULE_DEFAULTS, RULE_KEYS, type HealthRow, type Rules, type Task } from '@/lib/followups';

type DB = Awaited<ReturnType<typeof supabase>>;

export async function followupBase(db: DB) {
  // Bring tasks up to date first (also runs every hour), so rule changes and roster edits show now
  await db.rpc('sync_tasks');
  const [students, { data: health }, { data: cfg }] = await Promise.all([
    studentRows(db),
    db.rpc('student_health'),
    db.from('settings').select(RULE_KEYS.join(', ')).single(),
  ]);
  const active = students.filter((s) => s.status === 'active');
  const byId = new Map<string, StudentRow>(active.map((s) => [s.id, s]));
  const healthBy = new Map(((health ?? []) as HealthRow[]).map((h) => [h.student_id, h]));
  const rules: Rules = { ...RULE_DEFAULTS, ...((cfg ?? {}) as Partial<Rules>) };
  const everyone = new Map<string, StudentRow>(students.map((s) => [s.id, s]));   // incl. former, for Closed
  return { byId, everyone, healthBy, rules };
}

export async function tasksOf(db: DB, kind: 'checkin' | 'renewal') {
  return (await allRows((a, b) => db.from('tasks').select('*').eq('kind', kind)
    .order('created_at', { ascending: false }).order('id', { ascending: false }).range(a, b))) as Task[];
}

/** Counts for the sidebar badges and the Overview: check-ins in Today, renewals in To do. */
export async function dueCounts(db: DB, today: string) {
  const [{ data: checkins }, { data: renewals }] = await Promise.all([
    db.from('tasks').select('due_on, students!inner(status)').eq('kind', 'checkin').eq('status', 'open').lte('due_on', today)
      .eq('students.status', 'active'),
    db.from('tasks').select('due_on, snoozed_until, students!inner(status)').eq('kind', 'renewal').is('closed_at', null)
      .not('due_on', 'is', null).lte('due_on', today).eq('students.status', 'active'),
  ]);
  const open = (r: { snoozed_until: string | null }) => !r.snoozed_until || r.snoozed_until <= today;
  const ren = (renewals ?? []).filter(open);
  return {
    checkins: { overdue: (checkins ?? []).filter((t) => t.due_on! < today).length, today: (checkins ?? []).filter((t) => t.due_on === today).length },
    renewals: { overdue: ren.filter((t) => t.due_on! < today).length, today: ren.filter((t) => t.due_on === today).length },
  };
}
