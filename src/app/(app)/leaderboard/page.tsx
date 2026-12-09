import Link from 'next/link';
import { teamClient } from '@/lib/supabase';
import { allRows, availableMonths, monthRows, pickMonth, studentRows, type StudentRow } from '@/lib/stats';
import { addDays, boardValue, move, rank, type Board } from '@/lib/period';
import { MonthPicker } from '@/components/month-picker';
import { TopList } from '@/components/top-list';
import { Empty, FollowersCell, monthOption, PageTitle, RankDot, Section } from '@/components/ui';

type Value = { id: string; v: number };

export default async function Leaderboard({ searchParams }: {
  searchParams: Promise<{ period?: string; month?: string }>;
}) {
  const { db } = await teamClient();
  const sp = await searchParams;
  const week = sp.period === '7d';
  const { today, months } = await availableMonths(db);
  const win = pickMonth(sp.month, months, today);
  const students = await studentRows(db);
  const byId = new Map(students.map((s) => [s.id, s]));

  // Each board: this period's values and yesterday's (the same window one day earlier), for the Move
  // column: ▲/▼ = places moved since yesterday, as on the Hub.
  let growth: { now: Value[]; before: Value[] };
  let posts: { now: Value[]; before: Value[] };
  if (week) {
    const active = students.filter((s) => s.status === 'active');
    const ids = active.map((s) => s.id);
    const since = addDays(today, -15);
    const [snaps, recent] = ids.length ? await Promise.all([
      allRows((a, b) => db.from('follower_snapshots').select('student_id, day, followers').in('student_id', ids).gte('day', since)
        .order('day').order('student_id').range(a, b)),
      allRows((a, b) => db.from('counted_posts').select('student_id, posted_at').in('student_id', ids)
        .gte('posted_at', `${since}T00:00:00+05:30`).order('id').range(a, b)),
    ]) : [[], []];
    const snapsBy = new Map<string, { day: string; followers: number }[]>();
    for (const s of snaps) snapsBy.set(s.student_id, [...(snapsBy.get(s.student_id) ?? []), s]);
    const postsBy = new Map<string, string[]>();
    for (const p of recent) {
      const d = new Date(p.posted_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      postsBy.set(p.student_id, [...(postsBy.get(p.student_id) ?? []), d]);
    }
    // Only students who had joined by the end of the period: before joining they'd all tie at 0 and
    // every move would look like a drop
    const values = (board: Board, day: string) => active.filter((s) => s.start_date <= day).flatMap((s) => {
      const v = boardValue(board, '7d', day, snapsBy.get(s.id) ?? [], postsBy.get(s.id) ?? [], s.start_date);
      return v === null ? [] : [{ id: s.id, v }];
    });
    const before = addDays(today, -1);
    growth = { now: values('growth', today), before: values('growth', before) };
    posts = { now: values('posts', today), before: values('posts', before) };
  } else {
    // The running month ranks students who are still here; a finished month everyone who was in it.
    // Running month: compared with yesterday (nothing to compare on the 1st). A finished month: with
    // the month before.
    const yesterday = addDays(today, -1);
    const [now, before] = await Promise.all([
      monthRows(db, win.m, win.upto),
      !win.current ? monthRows(db, win.prev, win.prevUpto) : yesterday >= win.m ? monthRows(db, win.m, yesterday) : [],
    ]);
    const keep = now.filter((r) => byId.has(r.student_id) && (!win.current || byId.get(r.student_id)!.status === 'active'));
    const ids = new Set(keep.map((r) => r.student_id));
    const prev = before.filter((r) => ids.has(r.student_id));
    const g = (rows: typeof now) => rows.flatMap((r) => r.follower_growth === null ? [] : [{ id: r.student_id, v: r.follower_growth }]);
    const p = (rows: typeof now) => rows.map((r) => ({ id: r.student_id, v: r.posts }));
    growth = { now: g(keep), before: g(prev) };
    posts = { now: p(keep), before: p(prev) };
  }

  const chip = (p: 'month' | '7d', label: string) => (
    <Link href={p === 'month' ? `/leaderboard${sp.month ? `?month=${sp.month}` : ''}` : '/leaderboard?period=7d'}
      aria-current={(p === '7d') === week ? 'page' : undefined} className="chip">{label}</Link>
  );

  return (
    <>
      <PageTitle title="Leaderboard" />
      <div className="flex flex-wrap items-center gap-3 mb-5">
        <div className="flex gap-2">{chip('month', 'Month')}{chip('7d', 'Last 7 days')}</div>
        {!week && (
          <MonthPicker value={win.m.slice(0, 7)}
            options={months.map((m) => ({ value: m.slice(0, 7), label: monthOption(m, m === months[0], today) }))} />
        )}
        <span className="text-xs text-ink-soft">Arrows: {week || win.current ? 'places moved since yesterday' : 'vs. previous month'}</span>
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <RankedBoard title="Follower growth" label="Growth" {...growth} byId={byId}
          show={(v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toLocaleString('en-US')}`} />
        <RankedBoard title="Posts" label="Posts" {...posts} byId={byId} show={(v) => String(v)} />
      </div>
    </>
  );
}

function RankedBoard({ title, label, now, before, byId, show }: {
  title: string; label: string; now: Value[]; before: Value[];
  byId: Map<string, StudentRow>; show: (v: number) => string;
}) {
  const handle = (x: Value) => byId.get(x.id)?.ig_handle ?? '';
  const ranked = rank(now, (x) => x.v, (a, b) => handle(a).localeCompare(handle(b)));
  const prev = new Map(rank(before, (x) => x.v).map((x) => [x.item.id, x.rank]));
  return (
    <Section title={title}>
      {!ranked.length ? (
        <Empty title="No numbers yet">They appear after the daily scrape has collected them.</Empty>
      ) : (
        <TopList
          head={<tr><th>#</th><th>Student</th><th className="text-right">{label}</th><th className="text-right">Move</th></tr>}
          rows={ranked.map(({ item, rank: r }) => {
            const s = byId.get(item.id)!;
            return (
              <tr key={item.id}>
                <td><RankDot rank={r} /></td>
                <td><FollowersCell id={s.id} handle={s.ig_handle} followers={s.followers} /></td>
                <td className="text-right font-extrabold tnum">{show(item.v)}</td>
                <td className="text-right"><Move m={move(r, prev.get(item.id))} compared={prev.size > 0} /></td>
              </tr>
            );
          })}
        />
      )}
    </Section>
  );
}

/** Rank change since yesterday (or vs the previous month for a finished month); NEW when they weren't ranked then. */
function Move({ m, compared }: { m: number | null; compared: boolean }) {
  if (m === null) return compared ? <span className="text-xs font-bold text-brand">NEW</span> : <span className="text-ink-soft">–</span>;
  const tone = m > 0 ? 'bg-good-soft text-good' : m < 0 ? 'bg-bad-soft text-bad' : 'bg-paper text-ink-soft';
  return (
    <span className={`inline-block text-xs font-bold rounded-full px-2 py-0.5 tnum whitespace-nowrap ${tone}`}>
      {m > 0 ? '▲' : m < 0 ? '▼' : '·'} {Math.abs(m)}
    </span>
  );
}
