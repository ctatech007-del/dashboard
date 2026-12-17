'use server';
// Needs attention: picking a status, undoing it, notes, and the rules. Which steps are allowed is
// decided in the database (move_case), so every way of changing a case follows the same rules.

import { revalidatePath } from 'next/cache';
import { teamClient } from '@/lib/supabase';
import type { FormState } from '@/app/actions';
import { CHANNELS, RULE_KEYS, type Status } from '@/lib/attention';

type Saved = { id?: number; error?: string };
const refresh = () => revalidatePath('/', 'layout');

export async function moveCase(taskId: number, to: Status, reason: string | null, day: string | null): Promise<Saved> {
  const { db } = await teamClient();
  const { data, error } = await db.rpc('move_case', { p_task: taskId, p_to: to, p_reason: reason, p_day: day });
  refresh();
  return error ? { error: error.message } : { id: data as number };
}

export async function undoMove(step: number): Promise<Saved> {
  const { db } = await teamClient();
  const { error } = await db.rpc('undo_move', { p_step: step });
  refresh();
  return error ? { error: error.message } : {};
}

/** A note never changes the status, due date or tab. */
export async function saveNote(studentId: string, channel: string, body: string): Promise<Saved> {
  const { db, user } = await teamClient();
  if (!body.trim()) return { error: 'Write something first.' };
  if (!(CHANNELS as readonly string[]).includes(channel)) return { error: 'Pick the channel.' };
  const { data, error } = await db.from('student_notes')
    .insert({ student_id: studentId, channel, body: body.trim(), author: user.email }).select('id').single();
  refresh();
  return error ? { error: error.message } : { id: data.id };
}

export async function undoNote(id: number): Promise<Saved> {
  const { db, user } = await teamClient();
  const { error } = await db.from('student_notes').delete().eq('id', id).eq('author', user.email);
  refresh();
  return error ? { error: error.message } : {};
}

export async function saveRules(_: FormState, form: FormData): Promise<FormState> {
  const { db } = await teamClient();
  const patch: Record<string, number> = {};
  for (const k of RULE_KEYS) {
    const n = Number(form.get(k));
    if (!Number.isInteger(n) || n < 1 || n > 730) return { error: 'Use whole numbers of days, from 1 to 730.' };
    patch[k] = n;
  }
  const { error } = await db.from('settings').update(patch).eq('id', 1);
  if (error) return { error: error.message.includes('check') ? 'One of the numbers is out of range.' : error.message };
  await db.rpc('sync_tasks');
  refresh();
  return { message: 'Saved. Needs attention follows the new rules now.' };
}
