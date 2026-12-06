'use server';
// The buttons in the Needs attention and Renewals panels. Each step updates the task and writes a
// task_events row (the History tab); a logged contact also goes into the student's contact log.

import { revalidatePath } from 'next/cache';
import { teamClient } from '@/lib/supabase';
import type { FormState } from '@/app/actions';
import {
  BACK_REASONS, CHANNELS, LOST_REASONS, OPEN_CHECKIN, OPEN_RENEWAL, OUTCOMES, RENEWAL_STATUS, RULE_KEYS, TOPICS,
  shortDate, type Task,
} from '@/lib/followups';

type Ctx = Awaited<ReturnType<typeof teamClient>>;
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const isDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));
const str = (form: FormData, k: string) => String(form.get(k) ?? '').trim();
const done = (message: string): FormState => { revalidatePath('/', 'layout'); return { message }; };

async function load({ db }: Ctx, form: FormData): Promise<Task | null> {
  const { data } = await db.from('tasks').select('*').eq('id', Number(form.get('task_id'))).maybeSingle();
  return data as Task | null;
}

async function step({ db, user }: Ctx, t: Pick<Task, 'id' | 'student_id'>, status: string, label: string | null, note: string | null, note_id?: number) {
  const { error } = await db.from('task_events').insert({
    task_id: t.id, student_id: t.student_id, status, label, note, note_id: note_id ?? null, author: user.email,
  });
  if (error) throw new Error(error.message);
}

/** A contact in the student's contact log; returns its id. */
async function contact({ db, user }: Ctx, studentId: string, channel: string, topic: string | null, body: string) {
  const { data, error } = await db.from('student_notes').insert({
    student_id: studentId, body, channel, topic, author: user.email, contact_date: today(),
  }).select('id').single();
  if (error) throw new Error(error.message);
  return data.id as number;
}

// ───────────── check-ins ─────────────

/** "Contacted → In progress" from Today, or "Save note" while in progress. */
export async function logContact(_: FormState, form: FormData): Promise<FormState> {
  const ctx = await teamClient();
  const t = await load(ctx, form);
  if (!t || t.kind !== 'checkin' || t.closed_at) return { error: 'This check-in is closed. Reopen it first.' };
  const channel = str(form, 'channel'), topic = str(form, 'topic'), outcome = str(form, 'outcome'), note = str(form, 'note');
  if (!(CHANNELS as readonly string[]).includes(channel) || !(TOPICS as readonly string[]).includes(topic) || !OUTCOMES[outcome]) {
    return { error: 'Pick the channel, topic and outcome.' };
  }
  const body = note || `${topic} (${channel})`;
  const noteId = await contact(ctx, t.student_id, channel, topic, body);
  const { error } = await ctx.db.from('tasks').update({
    status: 'in_progress', label: outcome, ...(t.status === 'in_progress' ? {} : { since: new Date().toISOString() }),
  }).eq('id', t.id);
  if (error) return { error: error.message };
  await step(ctx, t, 'in_progress', outcome, body, noteId);
  return done(t.status === 'in_progress' ? 'Note saved.' : 'Moved to In progress.');
}

/** "Not now? Schedule it" and "Schedule": back in Today on that day. */
export async function scheduleCheckin(_: FormState, form: FormData): Promise<FormState> {
  const ctx = await teamClient();
  const t = await load(ctx, form);
  if (!t || t.kind !== 'checkin' || t.closed_at) return { error: 'This check-in is closed. Reopen it first.' };
  const on = str(form, 'on');
  if (!isDate(on) || on <= today()) return { error: 'Pick a day after today.' };
  const { error } = await ctx.db.from('tasks').update({ status: 'scheduled', due_on: on, label: null, since: new Date().toISOString() }).eq('id', t.id);
  if (error) return { error: error.message };
  const days = Math.round((Date.parse(on) - Date.parse(today())) / 864e5);
  await step(ctx, t, 'scheduled', null, `Check-in · ${days} days (until ${shortDate(on)})`);
  return done(`Scheduled for ${shortDate(on)}.`);
}

/** Close a check-in as back on track or lost. */
export async function closeCheckin(_: FormState, form: FormData): Promise<FormState> {
  const ctx = await teamClient();
  const t = await load(ctx, form);
  if (!t || t.kind !== 'checkin' || t.closed_at) return { error: 'This check-in is already closed.' };
  const as = str(form, 'as'), reason = str(form, 'reason');
  const ok = as === 'back_on_track' ? (BACK_REASONS as readonly string[]).includes(reason) : as === 'lost' && !!LOST_REASONS[reason];
  if (!ok) return { error: 'Pick a reason.' };
  const { error } = await ctx.db.from('tasks').update({
    status: as, reason, closed_at: new Date().toISOString(), since: new Date().toISOString(),
  }).eq('id', t.id);
  if (error) return { error: error.message };
  await step(ctx, t, as, null, as === 'lost' ? LOST_REASONS[reason] : reason);
  return done(as === 'lost' ? 'Marked as lost.' : 'Confirmed back on track.');
}

/** Reopen: undo a task's latest step, back to the state before it. */
export async function reopenTask(_: FormState, form: FormData): Promise<FormState> {
  const ctx = await teamClient();
  const t = await load(ctx, form);
  if (!t) return { error: 'Task not found.' };
  const { data: ev } = await ctx.db.from('task_events').select('status, label')
    .eq('task_id', t.id).order('at', { ascending: false }).order('id', { ascending: false }).limit(2);
  const prev = ev?.[1];
  const open = t.kind === 'checkin' ? OPEN_CHECKIN : OPEN_RENEWAL;
  if (!prev || !open.includes(prev.status)) return { error: 'There’s nothing to go back to.' };
  const { error } = await ctx.db.from('tasks').update({
    status: prev.status, label: prev.label, closed_at: null, reason: null, since: new Date().toISOString(),
    ...(prev.status === 'scheduled' && t.due_on && t.due_on <= today() ? { status: 'open', label: 'follow_up' } : {}),
  }).eq('id', t.id);
  if (error) return { error: error.code === '23505' ? 'This student already has an open check-in.' : error.message };
  await step(ctx, t, prev.status, prev.label, 'Reopened');
  return done('Reopened.');
}

/** History → Edit: correct the note of a step (and the contact log entry behind it). */
export async function editStep(_: FormState, form: FormData): Promise<FormState> {
  const ctx = await teamClient();
  const note = str(form, 'note');
  if (!note) return { error: 'Write something first.' };
  const { data: ev } = await ctx.db.from('task_events').select('id, note_id, author').eq('id', Number(form.get('event_id'))).maybeSingle();
  if (!ev) return { error: 'Not found.' };
  if (ev.author !== ctx.user.email) return { error: 'Only the person who wrote it can edit it.' };
  const { error } = await ctx.db.from('task_events').update({ note }).eq('id', ev.id);
  if (error) return { error: error.message };
  if (ev.note_id) await ctx.db.from('student_notes').update({ body: note }).eq('id', ev.note_id);
  return done('Saved.');
}

// ───────────── renewals ─────────────

/** The renewal panel's Save: status, lead note, an optional contact and follow-up day. */
export async function saveRenewal(_: FormState, form: FormData): Promise<FormState> {
  const ctx = await teamClient();
  let t = await load(ctx, form);
  if (!t) {
    // A contract in the pipeline that has no task yet (more than the Initiate days away)
    const studentId = str(form, 'student_id'), contractEnd = str(form, 'contract_end');
    if (!studentId || !isDate(contractEnd)) return { error: 'Task not found.' };
    const { data, error } = await ctx.db.from('tasks').insert({
      student_id: studentId, kind: 'renewal', status: 'not_started', contract_end: contractEnd,
    }).select('*').single();
    if (error) return { error: error.code === '23505' ? 'Someone just started this renewal: reload the page.' : error.message };
    t = data as Task;
  }
  if (t.kind !== 'renewal') return { error: 'Not a renewal.' };
  const status = str(form, 'status') || t.status, lead = str(form, 'lead_note'), channel = str(form, 'channel');
  const note = str(form, 'note'), follow = str(form, 'follow_up');
  if (!RENEWAL_STATUS[status]) return { error: 'Pick a status.' };
  if (follow && (!isDate(follow) || follow < today())) return { error: 'The follow-up day can’t be in the past.' };
  if (note && !(CHANNELS as readonly string[]).includes(channel)) return { error: 'Pick the channel.' };

  const closing = !OPEN_RENEWAL.includes(status);
  const changed = status !== t.status;
  const patch: Record<string, unknown> = { status, lead_note: lead || null };
  if (changed) patch.since = new Date().toISOString();
  if (closing) { patch.closed_at = t.closed_at ?? new Date().toISOString(); patch.reason = note || lead || null; }
  else { patch.closed_at = null; patch.reason = null; }
  // Follow-up day: what they picked; moving on from "Not started" without one takes it off To do
  if (follow) patch.due_on = follow;
  else if (changed && t.status === 'not_started') patch.due_on = null;
  const { error } = await ctx.db.from('tasks').update(patch).eq('id', t.id);
  if (error) return { error: error.message };

  const noteId = note ? await contact(ctx, t.student_id, channel, 'Renewal', note) : undefined;
  const bits = [changed ? `→ ${RENEWAL_STATUS[status]}` : null, note || null, follow ? `Follow up ${shortDate(follow)}` : null,
    lead !== (t.lead_note ?? '') ? `Lead note: ${lead || '(removed)'}` : null].filter(Boolean);
  if (!bits.length) return { message: 'Nothing changed.' };
  await step(ctx, t, status, null, bits.join(' · '), noteId);
  return done('Saved.');
}

export async function snoozeRenewal(_: FormState, form: FormData): Promise<FormState> {
  const ctx = await teamClient();
  const t = await load(ctx, form);
  if (!t || t.kind !== 'renewal' || t.closed_at) return { error: 'This renewal is closed.' };
  const days = Number(form.get('days'));
  if (!Number.isInteger(days) || days < 1 || days > 90) return { error: 'Snooze for 1 to 90 days.' };
  const until = addDays(today(), days);
  const { error } = await ctx.db.from('tasks').update({ snoozed_until: until }).eq('id', t.id);
  if (error) return { error: error.message };
  await step(ctx, t, t.status, null, `Snoozed for ${days} days (until ${shortDate(until)})`);
  return done(`Snoozed until ${shortDate(until)}.`);
}

// ───────────── rules ─────────────

export async function saveRules(_: FormState, form: FormData): Promise<FormState> {
  const { db } = await teamClient();
  const patch: Record<string, number> = {};
  for (const k of RULE_KEYS) {
    if (!form.has(k)) continue;
    const n = Number(form.get(k));
    if (!Number.isInteger(n) || n < 0 || n > 730) return { error: 'Use whole numbers of days.' };
    patch[k] = n;
  }
  const { error } = await db.from('settings').update(patch).eq('id', 1);
  if (error) return { error: error.message.includes('check') ? 'One of the numbers is out of range.' : error.message };
  await db.rpc('sync_tasks');
  return done('Saved. Tasks follow the new rules from now on.');
}
