// Every 3 hours: match students to Heartbeat members, record "last seen" and active days, and (when
// switched on in Settings) send reward messages. POST {"dry": true} only reads and reports.
// POST {"test_to": "email", "step": 10} sends that one reward message to that member only, as a test.
import { authorized, db, errorText, json } from '../_shared/env.ts';
import { type HbMember, type RewardMsg, istDay, matchMembers, rewardMessage, rewardText } from '../_shared/heartbeat.ts';

const API = 'https://api.heartbeat.chat/v0';
const KEY = Deno.env.get('HEARTBEAT_API_KEY');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function hb(path: string, init: RequestInit = {}) {
  const res = await fetch(`${API}${path}`, {
    ...init, headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });
  const body = await res.text();
  if (!res.ok) throw new Error(`Heartbeat ${path}: ${res.status} ${body.slice(0, 200)}`);
  // Sending a message answers with an empty body: that is a success, not an error
  return body ? JSON.parse(body) : null;
}

Deno.serve(async (req) => {
  if (!authorized(req)) return json({ error: 'unauthorized' }, 401);
  if (!KEY) return json({ error: 'HEARTBEAT_API_KEY is not set' }, 500);
  const { dry = false, test_to, step: testStep = 10 } = await req.json().catch(() => ({}));

  try {
    const members = (await hb('/users')) as HbMember[];

    // A test message to one member (the team checks how it looks in Heartbeat before switching on).
    if (test_to) {
      const m = members.find((x) => x.email?.toLowerCase() === String(test_to).trim().toLowerCase());
      if (!m) return json({ error: `No member with the email ${test_to} in this community` }, 404);
      const { data: c } = await db.from('settings').select('reward_message').single();
      const { data: msg } = await db.from('reward_messages').select('*').eq('step', Number(testStep)).maybeSingle();
      const text = rewardText(msg ?? undefined, c?.reward_message ?? '') ?? c?.reward_message ?? '';
      await hb('/directMessages', {
        method: 'PUT', body: JSON.stringify({ to: m.id, text: rewardMessage(text, m.name ?? 'there', Number(testStep), msg?.link, msg?.prize) }),
      });
      return json({ test: true, sent_to: m.name ?? m.id, step: Number(testStep), link: Boolean(msg?.link) });
    }
    const { data: students, error } = await db.from('students')
      .select('id, name, ig_handle, email, heartbeat_user_id, heartbeat_last_login')
      .in('status', ['active', 'paused']);
    if (error) throw error;
    const matches = matchMembers(students, members);
    const unmatched = students.filter((s) => !matches.has(s.id)).map((s) => s.ig_handle);
    const report = {
      members: members.length, students: students.length, matched: matches.size,
      by: Object.fromEntries(['id', 'email', 'instagram'].map((v) => [v, [...matches.values()].filter((m) => m.via === v).length])),
      unmatched, logins: 0, messages: 0, held: 0, failed: 0,
    };
    if (dry) return json({ dry: true, ...report });

    // A member can be linked to one student only. When someone is re-added (e.g. under a new handle),
    // their old removed/former record still holds the link: the active record takes it over.
    const newLinks = students.flatMap((s) => {
      const m = matches.get(s.id)?.member;
      return m && m.id !== s.heartbeat_user_id ? [m.id] : [];
    });
    if (newLinks.length) {
      const { error: e } = await db.from('students').update({ heartbeat_user_id: null })
        .in('heartbeat_user_id', newLinks).not('status', 'in', '(active,paused)');
      if (e) throw e;
    }

    // Save matches, last seen and the day of each latest login
    const logins: { student_id: string; day: string }[] = [];
    for (const s of students) {
      const m = matches.get(s.id)?.member;
      if (!m) continue;
      const last = m.lastLogin ?? null;
      if (m.id !== s.heartbeat_user_id || last !== s.heartbeat_last_login) {
        const { error: e } = await db.from('students')
          .update({ heartbeat_user_id: m.id, heartbeat_last_login: last }).eq('id', s.id);
        if (e) throw e;
      }
      if (last) logins.push({ student_id: s.id, day: istDay(last) });
    }
    if (logins.length) {
      const { error: e } = await db.from('heartbeat_logins').upsert(logins, { onConflict: 'student_id,day', ignoreDuplicates: true });
      if (e) throw e;
      report.logins = logins.length;
    }

    // Reward messages: only when switched on, never twice, only for active students, and only for rewards
    // reached since then (plus 3 days before, for the day they were switched on). Each milestone uses its
    // own message from Settings. One that can't go out yet keeps the reason, for the Rewards page; a failed
    // send is retried on the next run. A reward held for a missing message goes out once it is set up.
    const { data: cfg } = await db.from('settings').select('reward_messages, reward_message, reward_messages_since').single();
    if (cfg?.reward_messages) {
      const { data: msgRows } = await db.from('reward_messages').select('step, enabled, prize, link, message');
      const msgs = new Map((msgRows ?? []).map((m) => [m.step, m as RewardMsg]));
      const { data: due } = await db.from('rewards')
        .select('student_id, step, held_reason, students!inner(name, heartbeat_user_id, status)')
        .is('sent_at', null).eq('students.status', 'active')
        .gte('reached_at', new Date(Date.parse(cfg.reward_messages_since ?? new Date().toISOString()) - 3 * 864e5).toISOString());
      const keep = (r: { student_id: string; step: number }, patch: Record<string, unknown>) =>
        db.from('rewards').update(patch).eq('student_id', r.student_id).eq('step', r.step).is('sent_at', null);
      for (const r of due ?? []) {
        const st = r.students as unknown as { name: string; heartbeat_user_id: string | null };
        const msg = msgs.get(r.step);
        const text = rewardText(msg, cfg.reward_message ?? '');
        const reason = !text ? 'no_message' : !st.heartbeat_user_id ? 'no_heartbeat' : null;
        if (reason) {
          if (!r.held_reason) await keep(r, { held_reason: reason });
          report.held++;
          continue;
        }
        try {
          await hb('/directMessages', {
            method: 'PUT', body: JSON.stringify({ to: st.heartbeat_user_id, text: rewardMessage(text!, st.name, r.step, msg?.link, msg?.prize) }),
          });
        } catch (e) {
          await keep(r, { held_reason: 'failed', send_error: errorText(e).slice(0, 300) });
          report.failed++;
          continue;
        }
        await keep(r, { sent_at: new Date().toISOString(), sent_by: 'Heartbeat (automatic)', send_error: null });
        report.messages++;
        await sleep(150);   // Heartbeat allows 10 requests a second
      }
    }
    return json(report);
  } catch (e) {
    return json({ error: errorText(e) }, 500);
  }
});
