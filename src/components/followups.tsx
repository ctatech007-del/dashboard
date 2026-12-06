// Pieces shared by Needs attention and Renewals: health dot, badges, day cells and the side panel.
import { Fragment } from 'react';
import Link from 'next/link';
import type { StudentRow } from '@/lib/stats';
import type { Health, HealthRow, Rules } from '@/lib/followups';
import { relative } from '@/lib/format';
import { PanelKeys } from '@/components/panel-keys';

const DOT = { red: 'bg-[#e8584f]', yellow: 'bg-[#e9b23c]', green: 'bg-[#3fae6a]' };
export function Dot({ h }: { h: Health | undefined }) {
  return <span title={h ? `Health: ${h}` : undefined} className={`inline-block size-2.5 rounded-full shrink-0 ${h ? DOT[h] : 'bg-rule'}`} />;
}

const TONE = {
  plain: 'bg-paper text-ink-soft', warm: 'bg-[#f6e7c8] text-[#8a5a00]', bad: 'bg-bad-soft text-bad', good: 'bg-good-soft text-good',
};
export function Badge({ tone = 'plain', children }: { tone?: keyof typeof TONE; children: React.ReactNode }) {
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-bold whitespace-nowrap ${TONE[tone]}`}>{children}</span>;
}

/** Days without Heartbeat / a post: red from the check-in threshold, a red pill from strong_red_days. */
export function Days({ d, from, strong }: { d: number | null | undefined; from: number; strong: number }) {
  if (d === null || d === undefined) return <span className="text-ink-soft" title="Not linked to Heartbeat">–</span>;
  const text = d === 0 ? 'today' : `${d} d`;
  if (d >= strong) return <span className="inline-block rounded-full bg-[#e8584f] text-white font-bold tnum px-2 py-0.5">{text}</span>;
  return <span className={`tnum ${d >= from ? 'font-bold text-bad' : 'text-ink-soft'}`}>{text}</span>;
}

/** Contract end: red from the renewal days, a red pill from contract_red_days. */
export function Contract({ days, rules }: { days: number | null; rules: Rules }) {
  if (days === null) return <span className="text-ink-soft">–</span>;
  const text = days < 0 ? `ended ${-days} d ago` : `in ${days} d`;
  if (days <= rules.contract_red_days) return <span className="inline-block rounded-full bg-[#e8584f] text-white font-bold tnum px-2 py-0.5 whitespace-nowrap">{text}</span>;
  return <span className={`tnum whitespace-nowrap ${days <= rules.renewal_days ? 'font-bold text-bad' : 'text-ink-soft'}`}>{text}</span>;
}

/** Last contact's age; hovering shows the note. */
export function LastContact({ s }: { s: StudentRow | undefined }) {
  if (!s?.lastNote) return <span className="text-ink-soft">never</span>;
  return (
    <span className="relative group inline-block">
      <span className="underline decoration-dotted underline-offset-4 cursor-help whitespace-nowrap" tabIndex={0}>{relative(s.lastNote.created_at)}</span>
      <span role="tooltip" className="invisible group-hover:visible group-focus-within:visible absolute right-0 top-6 z-20 w-64 card p-3 text-xs text-left">
        <span className="block whitespace-pre-line text-ink">{s.lastNote.body}</span>
        <span className="block mt-1 text-ink-soft">{s.lastNote.author}</span>
      </span>
    </span>
  );
}

/** Tab chip with a count. */
export function TabChip({ href, active, label, n }: { href: string; active: boolean; label: string; n?: number }) {
  return (
    <Link href={href} aria-current={active ? 'page' : undefined} className="chip inline-flex items-center gap-1.5">
      {label}{n !== undefined && <span className={`tnum text-xs rounded-full px-1.5 ${active ? 'bg-white/25' : 'bg-paper'}`}>{n}</span>}
    </Link>
  );
}

/** Group heading row inside a task table ("Overdue 17"). */
export function GroupRow({ label, n, cols }: { label: string; n: number; cols: number }) {
  return (
    <tr className="bg-paper/60"><td colSpan={cols} className="!py-1.5 text-sm font-extrabold">{label} <span className="tnum text-xs font-bold text-ink-soft ml-1">{n}</span></td></tr>
  );
}

/** Right-hand panel for one task: ↑/↓ through the list, Esc or × closes. */
export function Panel({ title, prev, next, place, close, children }: {
  title: string; prev: string | null; next: string | null; place: string; close: string; children: React.ReactNode;
}) {
  return (
    <aside className="fixed inset-y-0 right-0 z-40 w-full sm:w-[440px] overflow-y-auto bg-[#faf5ec] border-l border-rule shadow-2xl p-5">
      <PanelKeys prev={prev} next={next} close={close} />
      <div className="flex items-center gap-2 mb-3">
        {prev ? <Link href={prev} className="btn btn-quiet !px-2.5 !py-1" aria-label="Previous">↑</Link> : <span className="btn btn-quiet !px-2.5 !py-1 opacity-40">↑</span>}
        {next ? <Link href={next} className="btn btn-quiet !px-2.5 !py-1" aria-label="Next">↓</Link> : <span className="btn btn-quiet !px-2.5 !py-1 opacity-40">↓</span>}
        <span className="text-sm text-ink-soft">{place}</span>
        <Link href={close} className="ml-auto text-xl leading-none text-ink-soft hover:text-ink" aria-label="Close">×</Link>
      </div>
      <h2 className="display text-3xl mb-1">{title}</h2>
      {children}
    </aside>
  );
}

/** The facts box at the top of a panel. */
export function Facts({ health, rows }: { health: HealthRow | undefined; rows: [string, React.ReactNode][] }) {
  const tone = health?.health === 'red' ? 'text-bad' : health?.health === 'yellow' ? 'text-[#b07a00]' : 'text-good';
  return (
    <dl className="rounded-xl bg-paper p-4 grid grid-cols-[7rem_1fr] gap-y-1.5 text-sm my-4">
      <dt className="text-ink-soft">Health</dt><dd className={`font-bold capitalize ${tone}`}>{health?.health ?? '–'}</dd>
      {rows.map(([k, v]) => <Fragment key={k}><dt className="text-ink-soft">{k}</dt><dd>{v}</dd></Fragment>)}
    </dl>
  );
}

export const ago = (d: number | null | undefined) => d === null || d === undefined ? '–' : d === 0 ? 'today' : `${d} d ago`;

export function SectionHead({ children }: { children: React.ReactNode }) {
  return <h3 className="text-xs font-extrabold uppercase tracking-wide text-ink-soft mt-5 mb-2">{children}</h3>;
}
