// Reward message rules for the team pages. Same rules as supabase/functions/_shared/heartbeat.ts
// (rewardText), which the Heartbeat sync uses to send; tests/heartbeat.test.ts covers those.

export interface RewardMsg { step: number; enabled: boolean; prize: string | null; link: string | null; message: string | null }
export type Reason = 'auto_off' | 'no_message' | 'no_heartbeat' | 'failed' | 'pending';

export const REASON: Record<Reason, { label: string; tone: 'bad' | 'soft' }> = {
  auto_off: { label: 'Automatic sending switched off', tone: 'bad' },
  no_message: { label: 'No message set up', tone: 'bad' },
  no_heartbeat: { label: 'Not found on Heartbeat', tone: 'bad' },
  failed: { label: 'Failed to send', tone: 'bad' },
  pending: { label: 'Sending soon', tone: 'soft' },
};

/** The text a milestone sends, or null when it can't go out: off, empty, or {claim} without a link. */
export function rewardText(msg: RewardMsg | undefined, defaultText: string): string | null {
  if (!msg?.enabled) return null;
  const text = (msg.message ?? defaultText ?? '').trim();
  if (!text) return null;
  if (text.includes('{claim}') && !msg.link?.trim()) return null;
  return text;
}

/** Settings status of one milestone's message. */
export function messageStatus(msg: RewardMsg, defaultText: string): 'Active' | 'Link missing' | 'Off' {
  if (!msg.enabled) return 'Off';
  return rewardText(msg, defaultText) ? 'Active' : 'Link missing';
}

/** Plain-text preview of a message, as a student called Lisa would read it. */
export function preview(text: string, step: number, prize: string | null) {
  return text.replaceAll('{{first_name}}', 'Lisa').replaceAll('{first_name}', 'Lisa').replaceAll('{name}', 'Lisa')
    .replaceAll('{post}', String(step)).replaceAll('{step}', String(step))
    .replaceAll('{prize}', prize?.trim() || 'your prize').replaceAll('{claim}', 'Click here to claim it');
}
