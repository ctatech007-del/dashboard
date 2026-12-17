// Table cells of the Students page.
import { Days, Contract } from '@/components/attention';
import type { Rules } from '@/lib/attention';
import type { StudentRow } from '@/lib/stats';
import { compact, signed } from '@/components/ui';

export const monthYear = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', month: 'short', year: 'numeric' });
export const isFormer = (s: { status: string }) => ['left', 'refunded'].includes(s.status);
const Dash = () => <span className="text-ink-soft">–</span>;

export function Followers({ s }: { s: StudentRow }) {
  return (
    <a href={`https://instagram.com/${s.ig_handle}`} target="_blank" rel="noreferrer" className="font-extrabold tnum whitespace-nowrap hover:underline"
      aria-label={`${compact(s.followers)} followers, open @${s.ig_handle} on Instagram`}>
      {compact(s.followers)} <span className="text-brand">↗</span>
    </a>
  );
}

/** Followers gained in the last 30 days */
export function Growth({ s }: { s: StudentRow }) {
  if (s.growth30 === null) return <Dash />;
  return <span className={`font-bold tnum ${s.growth30 > 0 ? 'text-good' : s.growth30 < 0 ? 'text-bad' : ''}`}>{signed(s.growth30)}</span>;
}

export function NoPost({ s, rules }: { s: StudentRow; rules: Rules }) {
  if (!s.health) return <Dash />;
  return <Days d={s.health.post_days} known={s.health.post_known} limit={rules.checkin_post_days} why="We can’t read this profile right now" />;
}

/** Latest Heartbeat login */
export function LastSeen({ s, rules }: { s: StudentRow; rules: Rules }) {
  if (!s.health) return <Dash />;
  return <Days d={s.health.hb_days} known={s.health.hb_linked} limit={rules.checkin_heartbeat_days} why="Not linked to Heartbeat: add their e-mail in the Roster" />;
}

export function ContractEnds({ s, rules }: { s: StudentRow; rules: Rules }) {
  if (isFormer(s)) {
    return <span className="text-xs font-bold text-ink-soft whitespace-nowrap">{s.status === 'refunded' ? 'Refunded' : 'Left'}{s.leave_date && ` ${monthYear(s.leave_date)}`}</span>;
  }
  return <Contract days={s.contractDays} limit={rules.contract_red_days} />;
}
