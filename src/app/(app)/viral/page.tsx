import { teamClient } from '@/lib/supabase';
import { allRows, availableMonths, pickMonth } from '@/lib/stats';
import { followersOn, monthLabel } from '@/lib/period';
import { MonthPicker } from '@/components/month-picker';
import { TopList } from '@/components/top-list';
import { compact, Empty, FollowersCell, monthOption, PageTitle, RankDot, Section } from '@/components/ui';

type Reel = { id: number; student_id: string; url: string; posted_at: string; final_views: number | null };

const posted = (t: string, year: boolean) => new Date(t).toLocaleDateString('en-US', {
  timeZone: 'Asia/Kolkata', month: 'short', day: 'numeric', ...(year ? { year: '2-digit' } : {}),
});

export default async function ViralReels({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { db } = await teamClient();
  const sp = await searchParams;
  const { today, months } = await availableMonths(db);
  const win = pickMonth(sp.month, months, today);

  // Only final (day-7) counts rank here. Students who left keep their Reels on these lists.
  const top = () => db.from('academy_posts')
    .select('id, student_id, url, posted_at, final_views')
    .in('post_type', ['reel', 'video']).not('final_views', 'is', null)
    .order('final_views', { ascending: false }).order('id').limit(100);
  const [{ data: month }, { data: allTime }] = await Promise.all([
    top().gte('posted_at', `${win.m}T00:00:00+05:30`).lte('posted_at', `${win.upto}T23:59:59+05:30`),
    top(),
  ]);

  const ids = [...new Set([...(month ?? []), ...(allTime ?? [])].map((r) => r.student_id))];
  const [{ data: who }, snaps] = ids.length
    ? await Promise.all([
      db.from('students').select('id, ig_handle, status').in('id', ids),
      allRows((a, b) => db.from('follower_snapshots').select('student_id, day, followers').in('student_id', ids)
        .order('day').order('student_id').range(a, b)),
    ])
    : [{ data: [] }, []];
  const byId = new Map((who ?? []).map((s) => [s.id, s]));
  const snapsBy = new Map<string, { day: string; followers: number }[]>();
  for (const s of snaps) snapsBy.set(s.student_id, [...(snapsBy.get(s.student_id) ?? []), s]);

  const list = (reels: Reel[], year: boolean) => (
    <TopList
      head={<tr><th>#</th><th>Student</th><th className="text-right">Views</th><th className="text-right">Posted</th></tr>}
      rows={reels.map((r, i) => {
        const s = byId.get(r.student_id);
        const day = new Date(r.posted_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
        return (
          <tr key={r.id}>
            <td><RankDot rank={i + 1} /></td>
            <td>
              {s ? <FollowersCell id={s.id} handle={s.ig_handle} followers={followersOn(snapsBy.get(s.id) ?? [], day)}
                note={s.status === 'active' ? undefined : 'left the academy'} /> : '–'}
            </td>
            <td className="text-right">
              <a href={r.url} target="_blank" rel="noreferrer" className="font-extrabold tnum hover:underline whitespace-nowrap">
                {compact(r.final_views)} <span className="text-brand">↗</span>
              </a>
            </td>
            <td className="text-right text-ink-soft whitespace-nowrap">{posted(r.posted_at, year)}</td>
          </tr>
        );
      })}
    />
  );

  return (
    <>
      <PageTitle title="Viral Reels" sub="Views are final after 7 days · Reels and videos only">
        <MonthPicker value={win.m.slice(0, 7)}
          options={months.map((m) => ({ value: m.slice(0, 7), label: monthOption(m, m === months[0], today) }))} />
      </PageTitle>
      <div className="grid gap-5 lg:grid-cols-2">
        <Section title={monthLabel(win.m)}>
          {month?.length ? list(month, false)
            : <Empty title="No final view counts this month yet">A Reel gets its final count 7 days after it’s posted.</Empty>}
        </Section>
        <Section title="All time">
          {allTime?.length ? list(allTime, true)
            : <Empty title="No final view counts yet">A Reel gets its final count 7 days after it’s posted.</Empty>}
        </Section>
      </div>
    </>
  );
}
