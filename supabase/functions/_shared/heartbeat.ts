// Pure helpers for the Heartbeat sync. No Deno-only imports, so `npm test` covers them.
import { cleanHandle } from './apify.ts';

export interface HbMember {
  id: string;
  email?: string;
  name?: string;
  lastLogin?: string | null;
  isAdmin?: boolean;
  socialLinks?: { instagram?: string };
}
export interface HbStudent {
  id: string; ig_handle: string; email: string | null; heartbeat_user_id: string | null; name: string;
}

/** Instagram handle from whatever members type into their profile ("@x", "instagram.com/x/", "x"). */
export function instagramHandle(link: string | undefined): string | null {
  if (!link) return null;
  const h = cleanHandle(link);
  return /^[a-z0-9._]{1,30}$/.test(h) ? h : null;
}

/**
 * Match students to Heartbeat members: the saved member id first, then email, then the Instagram
 * link on the member's profile. A member is never matched to two students. Admin (team) accounts
 * can be linked by id or email (e.g. the client's own test students), never by an Instagram guess.
 */
export function matchMembers(students: HbStudent[], members: HbMember[]) {
  const byId = new Map(members.map((m) => [m.id, m]));
  const byEmail = new Map(members.filter((m) => m.email).map((m) => [m.email!.toLowerCase(), m]));
  const byInsta = new Map<string, HbMember>();
  for (const m of members) {
    if (m.isAdmin) continue;   // team accounts are only ever linked by id or an email the team entered
    const h = instagramHandle(m.socialLinks?.instagram);
    if (h && !byInsta.has(h)) byInsta.set(h, m);
  }
  const taken = new Set<string>();
  const out = new Map<string, { member: HbMember; via: 'id' | 'email' | 'instagram' }>();
  // Saved ids win, so they claim their members before email/Instagram guesses do.
  for (const s of students) {
    const m = s.heartbeat_user_id ? byId.get(s.heartbeat_user_id) : undefined;
    if (m) { out.set(s.id, { member: m, via: 'id' }); taken.add(m.id); }
  }
  for (const s of students) {
    if (out.has(s.id)) continue;
    const viaEmail = s.email ? byEmail.get(s.email.toLowerCase()) : undefined;
    const viaInsta = byInsta.get(s.ig_handle.toLowerCase());
    const pick = viaEmail && !taken.has(viaEmail.id) ? { member: viaEmail, via: 'email' as const }
      : viaInsta && !taken.has(viaInsta.id) ? { member: viaInsta, via: 'instagram' as const } : null;
    if (pick) { out.set(s.id, pick); taken.add(pick.member.id); }
  }
  return out;
}

/** IST calendar day of a timestamp, e.g. a login at 23:30 UTC is the next day in India. */
export const istDay = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

/**
 * The reward message for one student and milestone, as Heartbeat HTML. In the text: {first_name} (or
 * {name}, {{first_name}}) is their first name (both, for "X and Y"), {post} (or {step}) the number of posts, {prize} the prize
 * name, and {claim} becomes a "Click here to claim it" link to that milestone's prize. A blank line
 * starts a new paragraph.
 */
export function rewardMessage(template: string, name: string, step: number, link?: string | null, prize?: string | null) {
  // First name; for two people ("Smriti and Saksham", "Laveena & Garvit") the first name of each
  const first = name.trim().split(/\s+(and|&)\s+/i).map((p, i) => (i % 2 ? p : p.split(/\s+/)[0])).join(' ') || name;
  const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  // The Settings form saves line breaks as \r\n, which would hide the blank lines between paragraphs
  const text = esc(template.replace(/\r\n?/g, '\n').replaceAll('{{first_name}}', first).replaceAll('{first_name}', first)
    .replaceAll('{name}', first).replaceAll('{step}', String(step)).replaceAll('{post}', String(step))
    .replaceAll('{prize}', prize?.trim() || 'your prize'));
  const claim = link ? `<a href="${esc(link)}">Click here to claim it</a>` : 'Click here to claim it';
  // Heartbeat shows paragraphs without space between them, so a blank line becomes an empty line
  return text.split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, '<br>').replaceAll('{claim}', claim)}</p>`).join('<p><br></p>');
}

/** One milestone's message as set up in Settings. message null = the default message. */
export interface RewardMsg { step: number; enabled: boolean; prize: string | null; link: string | null; message: string | null }
export type HeldReason = 'auto_off' | 'no_message' | 'no_heartbeat' | 'failed';

/** The text a milestone sends, or null when it can't go out: switched off, empty, or {claim} without a link. */
export function rewardText(msg: RewardMsg | undefined, defaultText: string): string | null {
  if (!msg?.enabled) return null;
  const text = (msg.message ?? defaultText ?? '').trim();
  if (!text) return null;
  if (text.includes('{claim}') && !msg.link?.trim()) return null;
  return text;
}

/** Why a reward can't be sent automatically right now, or null when it can. */
export function heldReason(auto: boolean, msg: RewardMsg | undefined, defaultText: string, onHeartbeat: boolean): HeldReason | null {
  if (!auto) return 'auto_off';
  if (!rewardText(msg, defaultText)) return 'no_message';
  if (!onHeartbeat) return 'no_heartbeat';
  return null;
}
