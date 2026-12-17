// Pieces of Needs attention that are also used on Students, the student page and the Overview.
import Link from 'next/link';
import { STATUS, shortDate, type DotColor, type Status } from '@/lib/attention';

const DOT: Record<DotColor, string> = { red: 'bg-[#e8584f]', yellow: 'bg-[#e9b23c]', green: 'bg-[#3fae6a]', black: 'bg-ink' };
const DOT_TEXT: Record<DotColor, string> = {
  green: 'Active on both', yellow: 'One limit reached', red: 'Both limits reached', black: 'Both limits reached, and the contract ends soon',
};
export function Dot({ c }: { c: DotColor }) {
  return <span title={DOT_TEXT[c]} role="img" aria-label={DOT_TEXT[c]} className={`inline-block size-2.5 rounded-full shrink-0 ${DOT[c]}`} />;
}

const COLOR: Record<Status, string> = {
  new: '#E0612A', follow_up: '#C98A12', relapsed: '#C0392B', waiting: '#4A7FC1', in_conversation: '#2A9393',
  active: '#3FA45B', scheduled: '#7A6FAF', back: '#2F7D4A', lost: '#8A8580',
};
export const statusStyle = (s: Status) => ({
  background: `color-mix(in srgb, ${COLOR[s]} 15%, transparent)`, color: `color-mix(in srgb, ${COLOR[s]} 80%, var(--ink))`,
});
export function StatusTag({ s }: { s: Status }) {
  return <span style={statusStyle(s)} className="inline-block rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap">{STATUS[s]}</span>;
}

/** A value that turns into a red pill once its limit is hit. */
export function Limit({ over, children }: { over: boolean; children: React.ReactNode }) {
  return over
    ? <span className="inline-block rounded-full bg-[#e8584f] text-white font-bold tnum px-2 py-0.5 whitespace-nowrap">{children}</span>
    : <span className="tnum text-ink-soft whitespace-nowrap">{children}</span>;
}

/** Days since a login or post; "n/a" when we can't know (profile not readable, Heartbeat not linked). */
export function Days({ d, known, limit, why }: { d: number | null; known: boolean; limit: number; why: string }) {
  if (!known) return <span className="text-ink-soft" title={why}>n/a</span>;
  if (d === null) return <Limit over>never</Limit>;
  return <Limit over={d >= limit}>{d === 0 ? 'today' : `${d} d`}</Limit>;
}

export function Contract({ days, limit }: { days: number | null; limit: number }) {
  if (days === null) return <span className="text-ink-soft">–</span>;
  return <Limit over={days <= limit}>{days < 0 ? 'ended' : days === 0 ? 'today' : `in ${days} d`}</Limit>;
}

/** Last contact's age; hovering shows the note. */
export function LastContact({ days, note }: { days: number | null; note: { body: string; author: string; contact_date: string } | null }) {
  if (days === null || !note) return <span className="text-ink-soft">never</span>;
  return (
    <span className="relative group inline-block">
      <span className="underline decoration-dotted underline-offset-4 cursor-help whitespace-nowrap" tabIndex={0}>{days === 0 ? 'today' : `${days} d ago`}</span>
      <span role="tooltip" className="invisible group-hover:visible group-focus-within:visible absolute right-0 top-6 z-20 w-64 card p-3 text-xs text-left">
        <span className="block whitespace-pre-line text-ink">{note.body}</span>
        <span className="block mt-1 text-ink-soft">{shortDate(note.contact_date)} · {note.author}</span>
      </span>
    </span>
  );
}

/** Tab chip with a count. */
export function TabChip({ href, active, label, n }: { href: string; active: boolean; label: string; n?: number }) {
  return (
    <Link href={href} aria-current={active ? 'page' : undefined} className="chip">
      {label}{n !== undefined && <span className={`tnum text-xs rounded-full px-1.5 ${active ? 'bg-white/25' : 'bg-paper'}`}>{n}</span>}
    </Link>
  );
}
