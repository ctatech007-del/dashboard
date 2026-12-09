'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { supabase, teamClient } from '@/lib/supabase';
import { istToCron, parseCsv, parseDay, parseMonth } from '@/lib/format';
import { callFunction } from '@/lib/functions';
import { REWARD_STEPS } from '@/lib/stamps';

export type FormState = { error?: string; message?: string } | undefined;

const cleanHandle = (h: string) =>
  h.trim().replace(/^(https?:\/\/)?(www\.)?instagram\.com\//i, '').replace(/[/?#].*$/, '')
    .replace(/^@/, '').toLowerCase();
const isDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));

// ───────────── auth ─────────────
export async function signIn(_: FormState, form: FormData): Promise<FormState> {
  const db = await supabase();
  const { error } = await db.auth.signInWithPassword({
    email: String(form.get('email') ?? ''),
    password: String(form.get('password') ?? ''),
  });
  if (error) return { error: 'Email or password is incorrect.' };
  redirect('/');
}

export async function signOut() {
  const db = await supabase();
  await db.auth.signOut();
  redirect('/login');
}

// The reset email links to /login/confirm (see README: Auth email templates).
export async function requestPasswordReset(_: FormState, form: FormData): Promise<FormState> {
  const email = String(form.get('email') ?? '').trim();
  if (!email) return { error: 'Enter your email.' };
  const db = await supabase();
  await db.auth.resetPasswordForEmail(email);
  // Same answer either way, so the form doesn't reveal who has an account.
  return { message: 'If that email belongs to a team member, a reset link is on its way.' };
}

/** Sets a password for whoever arrived from an invite or reset link. */
export async function setPassword(_: FormState, form: FormData): Promise<FormState> {
  const { db } = await teamClient();
  const password = String(form.get('password') ?? '');
  if (password.length < 8) return { error: 'Use at least 8 characters.' };
  if (password !== form.get('confirm')) return { error: 'The two passwords don’t match.' };
  const { error } = await db.auth.updateUser({ password });
  if (error) return { error: error.message };
  redirect('/');
}

// ───────────── scraping ─────────────
export async function rerun(): Promise<FormState> {
  await teamClient();
  const { res, body } = await callFunction('scrape-start', { trigger: 'manual' });
  if (res.status === 409) return { error: 'A scrape is already running. Check back in a few minutes.' };
  if (!res.ok) return { error: body.error ?? `Couldn't start the scrape (${res.status}).` };
  revalidatePath('/', 'layout');
  return { message: `Scraping ${body.profiles} profiles. Numbers update when it finishes.` };
}

export async function rerunStudent(_: FormState, form: FormData): Promise<FormState> {
  await teamClient();
  const { res, body } = await callFunction('scrape-start', {
    trigger: 'manual', student_id: String(form.get('student_id')),
  });
  if (res.status === 409) return { error: 'A scrape is already running. Try again in a few minutes.' };
  if (!res.ok) return { error: body.error ?? `Couldn't start the scrape (${res.status}).` };
  revalidatePath('/', 'layout');
  return { message: 'Re-scraping this profile. Refresh in a minute or two.' };
}

// ───────────── manual corrections ─────────────
const SHORTCODE = /instagram\.com\/(?:[\w.]+\/)?(?:p|reel|reels|tv)\/([\w-]+)/i;

export async function addPost(_: FormState, form: FormData): Promise<FormState> {
  const { db } = await teamClient();
  const student_id = String(form.get('student_id'));
  const url = String(form.get('url') ?? '').trim();
  const shortcode = url.match(SHORTCODE)?.[1];
  const when = String(form.get('posted_at') ?? '');
  const post_type = String(form.get('post_type') ?? 'image');
  if (!shortcode) return { error: 'Paste the post’s Instagram link (…/p/… or …/reel/…).' };
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(when)) return { error: 'Pick the date and time it was posted.' };
  if (!['image', 'carousel', 'reel', 'video'].includes(post_type)) return { error: 'Unknown post type.' };

  const { error } = await db.from('posts').insert({
    student_id, shortcode, post_type, url: `https://www.instagram.com/p/${shortcode}/`,
    posted_at: `${when}:00+05:30`, source: 'manual',
  });
  if (error) return { error: error.code === '23505' ? 'That post is already on record.' : error.message };
  await db.rpc('refresh_metrics');
  revalidatePath('/', 'layout');
  return { message: 'Post added and counted.' };
}

export async function setExcluded(_: FormState, form: FormData): Promise<FormState> {
  const { db } = await teamClient();
  const excluded = form.get('excluded') === 'true';
  const reason = String(form.get('reason') ?? '').trim();
  if (excluded && !reason) return { error: 'Say why it shouldn’t count.' };
  const { error } = await db.from('posts')
    .update({ excluded, excluded_reason: excluded ? reason : null })
    .eq('id', Number(form.get('post_id')));
  if (error) return { error: error.message };
  await db.rpc('refresh_metrics');
  revalidatePath('/', 'layout');
  return { message: excluded ? 'Excluded. It no longer counts.' : 'Restored. It counts again.' };
}

// ───────────── notes ─────────────
export async function addNote(_: FormState, form: FormData): Promise<FormState> {
  const { db, user } = await teamClient();
  const body = String(form.get('body') ?? '').trim();
  const contact_date = String(form.get('contact_date') ?? '') || todayIst();
  if (!body) return { error: 'Write something first.' };
  if (!isDate(contact_date) || contact_date > todayIst()) return { error: 'Pick the date of the contact (today or earlier).' };
  const { error } = await db.from('student_notes').insert({
    student_id: String(form.get('student_id')), body, contact_date, author: user.email,
  });
  if (error) return { error: error.message };
  revalidatePath(`/students/${form.get('student_id')}`);
  return { message: 'Saved.' };
}

export async function deleteNote(form: FormData) {
  const { db } = await teamClient();
  await db.from('student_notes').delete().eq('id', Number(form.get('note_id')));
  revalidatePath(`/students/${form.get('student_id')}`);
}

// ───────────── roster ─────────────
// The roster has eight columns: name, Instagram handle, Heartbeat e-mail, intake (= the batch, see the
// students_intake_batch trigger), join date, contract end, contract length and status.
const todayIst = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const STATUS_WORDS: Record<string, string> = { active: 'active', former: 'left', left: 'left', refund: 'refunded', refunded: 'refunded', removed: 'removed', paused: 'paused' };
const ROSTER_FIELDS = ['name', 'ig_handle', 'email', 'intake_month', 'start_date', 'contract_end', 'contract_months', 'status'] as const;
export type RosterField = typeof ROSTER_FIELDS[number];

/** One roster value as typed → what the database stores, or an error to show. */
function rosterValue(field: RosterField, raw: string): { value: string | number | null } | { error: string } {
  const v = raw.trim();
  switch (field) {
    case 'name': return v ? { value: v } : { error: 'Name can’t be empty.' };
    case 'ig_handle': {
      const h = cleanHandle(v);
      if (!h) return { error: 'Instagram handle can’t be empty.' };
      if (!/^[a-z0-9._]{1,30}$/.test(h) || ['reel', 'reels', 'p', 'stories', 'tv'].includes(h)) return { error: `“${v}” isn’t an Instagram profile.` };
      return { value: h };
    }
    case 'email':
      if (!v) return { value: null };
      return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v) ? { value: v.toLowerCase() } : { error: `“${v}” doesn’t look like an email.` };
    case 'intake_month': {
      if (!v) return { error: 'Intake can’t be empty, e.g. Jan 2027.' };
      const m = parseMonth(v);
      return m ? { value: m } : { error: `Intake “${v}” isn’t a month, e.g. Jan 2027.` };
    }
    case 'start_date': {
      const d = parseDay(v);
      return d ? { value: d } : { error: `Join date “${v}” isn’t DD.MM.YYYY.` };
    }
    case 'contract_end': {
      if (!v) return { value: null };
      const d = parseDay(v);
      return d ? { value: d } : { error: `Contract end “${v}” isn’t DD.MM.YYYY.` };
    }
    case 'contract_months': {
      if (!v) return { value: null };
      const n = Number(v);
      return Number.isInteger(n) && n >= 1 && n <= 60 ? { value: n } : { error: 'Contract length is a number of months, e.g. 6 or 12.' };
    }
    case 'status': {
      const s = STATUS_WORDS[v.toLowerCase()];
      return s ? { value: s } : { error: `Status “${v}” should be Active, Former, Refund or Removed.` };
    }
  }
}

/** A student's row as typed in the add form or a CSV line → insert values, or what's wrong. */
function rosterRow(get: (f: RosterField) => string | undefined) {
  const row: Record<string, unknown> = {};
  const problems: string[] = [];
  for (const f of ROSTER_FIELDS) {
    const raw = get(f) ?? '';
    if (!raw.trim() && (f === 'intake_month' || f === 'status')) continue;   // defaults: from the join date, and Active
    const r = rosterValue(f, raw);
    if ('error' in r) problems.push(r.error); else row[f] = r.value;
  }
  if (row.status === 'left' || row.status === 'refunded') row.leave_date = todayIst();
  return { row, problems };
}

export async function addStudent(_: FormState, form: FormData): Promise<FormState> {
  const { db } = await teamClient();
  const { row, problems } = rosterRow((f) => String(form.get(f) ?? ''));
  if (problems.length) return { error: problems.join(' ') };
  const { error } = await db.from('students').insert(row);
  if (error) return { error: error.code === '23505' ? `@${row.ig_handle} is already on the roster.` : error.message };
  revalidatePath('/', 'layout');
  return { message: `Added ${row.name} (@${row.ig_handle}).` };
}

/** Edits from the roster grid: one or more cells, e.g. a value dragged down several rows. */
export async function updateRoster(changes: { id: string; field: RosterField; value: string }[]): Promise<FormState> {
  const { db } = await teamClient();
  const byId = new Map<string, Record<string, unknown>>();
  for (const c of changes) {
    if (!ROSTER_FIELDS.includes(c.field)) return { error: 'That column can’t be edited.' };
    const r = rosterValue(c.field, c.value);
    if ('error' in r) return r;
    byId.set(c.id, { ...(byId.get(c.id) ?? {}), [c.field]: r.value });
  }
  for (const [id, patch] of byId) {
    const { data: before } = await db.from('students').select('ig_handle, status, leave_date').eq('id', id).single();
    if (!before) return { error: 'Student not found.' };
    // Leaving or refunded: stop scraping from that day, keep all history. Back to active: no leave date.
    if (patch.status && patch.status !== before.status) {
      if (['left', 'refunded'].includes(String(patch.status)) && !before.leave_date) patch.leave_date = todayIst();
      if (patch.status === 'active') patch.leave_date = null;
    }
    // A new handle may be a different Instagram account: forget the old account's ID so the next
    // scrape takes the new one, instead of refusing it as "belongs to a different account".
    if (patch.ig_handle && patch.ig_handle !== before.ig_handle) patch.ig_user_id = null;
    const { error } = await db.from('students').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id);
    if (error) return { error: error.code === '23505' ? `@${patch.ig_handle} is already on the roster.` : error.message };
    if (patch.ig_handle && patch.ig_handle !== before.ig_handle) {
      await db.from('handle_history').insert({ student_id: id, old_handle: before.ig_handle, new_handle: patch.ig_handle, detected_by: 'team' });
    }
  }
  // Posts count from the join date: recount now instead of at the next scrape.
  if (changes.some((c) => c.field === 'start_date')) await db.rpc('refresh_metrics');
  revalidatePath('/', 'layout');
  return { message: 'Saved.' };
}

export async function uploadCsv(_: FormState, form: FormData): Promise<FormState> {
  const { db } = await teamClient();
  const file = form.get('file');
  if (!(file instanceof File) || !file.size) return { error: 'Choose a CSV file first.' };

  const rows = parseCsv(await file.text());
  // The roster's own headings, plus older ones (handle, instagram, start_date, contract ends …).
  const alias: Record<string, RosterField> = {
    name: 'name', ig_handle: 'ig_handle', handle: 'ig_handle', instagram: 'ig_handle',
    'heartbeat_e-mail': 'email', heartbeat_email: 'email', email: 'email', 'e-mail': 'email',
    intake: 'intake_month', intake_month: 'intake_month',
    join_date: 'start_date', start_date: 'start_date', contract_ends: 'contract_end', contract_end: 'contract_end',
    contract_length: 'contract_months', contract_months: 'contract_months', status: 'status',
  };
  const header = (rows.shift() ?? []).map((h) => alias[h.trim().toLowerCase().replace(/\s+/g, '_')]);
  if (!header.includes('name') || !header.includes('ig_handle') || !header.includes('start_date')) {
    return { error: 'The CSV needs at least the columns Name, IG Handle and Join date.' };
  }

  const problems: string[] = [];
  let added = 0;
  for (const [n, r] of rows.entries()) {
    if (r.every((c) => !c.trim())) continue;
    const { row, problems: bad } = rosterRow((f) => { const i = header.indexOf(f); return i >= 0 ? r[i] : undefined; });
    if (bad.length) { problems.push(`row ${n + 2}: ${bad.join(' ')}`); continue; }
    const { error } = await db.from('students').insert(row);
    if (error) problems.push(`row ${n + 2}: ${error.code === '23505' ? `@${row.ig_handle} already on the roster` : error.message}`);
    else added++;
  }
  revalidatePath('/', 'layout');
  const msg = `Added ${added} student${added === 1 ? '' : 's'}.`;
  return problems.length
    ? { error: `${msg} Skipped ${problems.length}: ${problems.slice(0, 5).join('; ')}${problems.length > 5 ? '…' : ''}` }
    : { message: msg };
}

// ───────────── settings ─────────────
export async function saveSettings(_: FormState, form: FormData): Promise<FormState> {
  const { db } = await teamClient();
  const sheetRaw = String(form.get('sheet_id') ?? '').trim();
  const sheet_id = sheetRaw.match(/\/d\/([\w-]+)/)?.[1] ?? (sheetRaw || null);
  // A trigger on settings moves the pg_cron job to the new time.
  const scrape_cron = istToCron(String(form.get('scrape_time') ?? ''));
  if (!scrape_cron) return { error: 'Pick the time of the daily scrape.' };
  const alert_emails = String(form.get('alert_emails') ?? '').split(/[,\s]+/).filter(Boolean);
  if (alert_emails.some((e) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e))) {
    return { error: 'One of the alert emails doesn’t look right.' };
  }

  const reward_messages = form.get('reward_messages') === 'on';
  const reward_message = String(form.get('reward_message') ?? '').trim();
  // One row per milestone: its prize, link and own text (empty = the default message)
  let rows: { step: number; enabled: boolean; prize: string | null; link: string | null; message: string | null }[];
  try {
    rows = (JSON.parse(String(form.get('reward_rows') ?? '[]')) as Record<string, unknown>[]).map((r) => ({
      step: Number(r.step), enabled: r.enabled !== false,
      prize: String(r.prize ?? '').trim() || null, link: String(r.link ?? '').trim() || null,
      message: String(r.message ?? '').trim() || null,
    }));
  } catch { return { error: 'The reward messages couldn’t be read. Reload the page and try again.' }; }
  for (const r of rows) {
    if (!REWARD_STEPS.includes(r.step)) return { error: `Post ${r.step} isn’t a reward step.` };
    if (rows.filter((x) => x.step === r.step).length > 1) return { error: `Post ${r.step} has two messages. Keep one.` };
    if (r.link && !/^https?:\/\/\S+$/.test(r.link)) return { error: `The prize link for post ${r.step} doesn’t look like a web address.` };
  }
  if (!reward_message && rows.some((r) => r.enabled && !r.message)) {
    return { error: 'Write the default message, or give every message its own text.' };
  }

  const { error } = await db.from('settings').update({
    sheet_id, scrape_cron, alert_emails, reward_messages, ...(reward_message ? { reward_message } : {}),
    updated_at: new Date().toISOString(),
  }).eq('id', 1);
  if (error) return { error: error.message };
  const now = new Date().toISOString();
  if (rows.length) {
    const { error: e } = await db.from('reward_messages').upsert(rows.map((r) => ({ ...r, updated_at: now })), { onConflict: 'step' });
    if (e) return { error: e.message };
  }
  const { error: d } = await db.from('reward_messages').delete()
    .not('step', 'in', `(${rows.length ? rows.map((r) => r.step).join(',') : '0'})`);
  if (d) return { error: d.message };
  revalidatePath('/', 'layout');
  return { message: 'Saved. New rules apply from the next scrape or re-run.' };
}

// ───────────── 100 Post rewards ─────────────
export async function markRewardSent(form: FormData) {
  const { db, user } = await teamClient();
  const sent = form.get('undo') !== '1';
  const student_id = String(form.get('student_id')), step = Number(form.get('step'));
  // Keep why it wasn't sent automatically, so the Sent list still shows it
  const reason = String(form.get('reason') ?? '');
  const { data: r } = await db.from('rewards').select('held_reason').eq('student_id', student_id).eq('step', step).single();
  const held_reason = r?.held_reason
    ?? (sent && ['auto_off', 'no_message', 'no_heartbeat', 'failed'].includes(reason) ? reason : null);
  const { error } = await db.from('rewards').update({
    sent_at: sent ? new Date().toISOString() : null, sent_by: sent ? user.email : null,
    note: String(form.get('note') ?? '').trim() || null, held_reason,
  }).eq('student_id', student_id).eq('step', step);
  if (error) console.error('markRewardSent', error.message);
  revalidatePath('/rewards');
}

// ───────────── handle changes reported on the Hub ─────────────
export async function resolveRename(form: FormData) {
  const { db, user } = await teamClient();
  const id = String(form.get('id'));
  const approve = form.get('decision') === 'approve';
  const { data: r } = await db.from('rename_requests')
    .select('id, student_id, new_handle, status, students(ig_handle)').eq('id', id).single();
  if (!r || !['needs_review', 'checking'].includes(r.status)) return;
  if (approve) {
    const old = (r.students as unknown as { ig_handle: string }).ig_handle;
    const { error } = await db.from('students')
      // The team approved it, even if it's a different Instagram account: the next scrape takes the new ID.
      .update({ ig_handle: r.new_handle, ig_user_id: null, updated_at: new Date().toISOString() }).eq('id', r.student_id);
    if (error) return;
    await db.from('handle_history').insert({
      student_id: r.student_id, old_handle: old, new_handle: r.new_handle, detected_by: 'team',
    });
  }
  await db.from('rename_requests').update({
    status: approve ? 'approved' : 'rejected', resolved_at: new Date().toISOString(), resolved_by: user.email,
  }).eq('id', id);
  revalidatePath('/troubleshooting');
}
