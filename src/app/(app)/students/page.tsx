import Link from 'next/link';
import { teamClient } from '@/lib/supabase';
import { studentRows, type StudentRow } from '@/lib/stats';
import { parseSort, sortBy } from '@/lib/sort';
import { getRules } from '@/lib/attention-data';
import { istToday } from '@/lib/period';
import { ContractEnds, Followers, Growth, isFormer, LastSeen, monthYear, NoPost } from '@/components/student-cells';
import { TabChip } from '@/components/attention';
import { SortTh, sortHref } from '@/components/sort-header';
import { Empty, PageTitle } from '@/components/ui';

const memberSince = (s: StudentRow) => s.intake_month ?? s.start_date;
const TABS: [string, string, (s: StudentRow, month: string) => boolean][] = [
  ['active', 'Active', (s) => !isFormer(s)],
  ['new', 'New this month', (s, month) => !isFormer(s) && memberSince(s).slice(0, 7) === month],
  ['former', 'Former', isFormer],
];
const KEYS = ['student', 'followers', 'growth', 'posts', 'since', 'nopost', 'seen', 'contract'];
const value = (s: StudentRow, k: string) => ({
  student: s.ig_handle, followers: s.followers, growth: s.growth30, posts: s.posts30, since: memberSince(s),
  // "never" counts as longer than any number of days; n/a goes last
  nopost: s.health?.post_known ? s.health.post_days ?? 99999 : null,
  seen: s.health?.hb_linked ? s.health.hb_days ?? 99999 : null, contract: s.contractDays,
}[k]);

export default async function Students({ searchParams }: {
  searchParams: Promise<{ show?: string; q?: string; sort?: string; dir?: string }>;
}) {
  const { db } = await teamClient();
  const sp = await searchParams;
  const tab = TABS.find(([v]) => v === sp.show) ?? TABS[0], show = tab[0], q = sp.q ?? '';
  const month = istToday().slice(0, 7);
  const sort = parseSort(sp, KEYS, { key: 'student', dir: 'asc' });
  const [all, rules] = await Promise.all([studentRows(db), getRules(db)]);
  const needle = q.trim().toLowerCase().replace(/^@/, '');
  const list = sortBy(all
    .filter((s) => tab[2](s, month))
    .filter((s) => !needle || s.ig_handle.includes(needle) || s.name.toLowerCase().includes(needle)), sort, value);
  const href = sortHref('/students', { show, q });
  const exact = needle && list.length === 1 && list[0].ig_handle === needle;

  return (
    <>
      <PageTitle title="Students">
        <form className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="show" value={show} />
          <input name="q" defaultValue={q} placeholder="Filter by name or handle" className="field !w-56 !py-1.5 !rounded-full" />
          <nav aria-label="Show" className="flex gap-1">
            {TABS.map(([v, label, is]) => (
              <TabChip key={v} href={`/students?show=${v}${q ? `&q=${encodeURIComponent(q)}` : ''}`}
                active={show === v} label={label} n={all.filter((s) => is(s, month)).length} />
            ))}
          </nav>
        </form>
      </PageTitle>

      {exact && <p className="mb-3"><Link href={`/students/${list[0].id}`} className="btn">Open @{list[0].ig_handle} →</Link></p>}

      {!list.length ? (
        <Empty title={needle ? `No student matches “${q}”` : 'No students here yet'}>
          {needle ? 'Search by Instagram handle or name.' : <>Add students on the <Link href="/roster" className="underline">Roster</Link> page.</>}
        </Empty>
      ) : (
        <div className="card overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>#</th>
                <SortTh label="Student" k="student" sort={sort} href={href} firstDir="asc" />
                <SortTh label="Followers" sub="today" k="followers" sort={sort} href={href} align="right" />
                <SortTh label="Growth" sub="30 days" k="growth" sort={sort} href={href} align="right" />
                <SortTh label="Posts" sub="30 days" k="posts" sort={sort} href={href} align="right" />
                <SortTh label="Member" sub="since" k="since" sort={sort} href={href} align="right" />
                <SortTh label="No post" sub="for" k="nopost" sort={sort} href={href} align="right" />
                <SortTh label="Last seen" sub="heartbeat" k="seen" sort={sort} href={href} align="right" />
                <SortTh label="Contract" sub="ends in" k="contract" sort={sort} href={href} firstDir="asc" align="right" />
              </tr>
            </thead>
            <tbody>
              {list.map((s, i) => (
                <tr key={s.id}>
                  <td className="text-ink-soft tnum">{i + 1}</td>
                  <td>
                    <Link href={`/students/${s.id}`} className="font-extrabold hover:underline underline-offset-4">@{s.ig_handle}</Link>
                    <p className="text-xs text-ink-soft truncate">{s.name}</p>
                  </td>
                  <td className="text-right"><Followers s={s} /></td>
                  <td className="text-right"><Growth s={s} /></td>
                  <td className="text-right tnum font-bold">{isFormer(s) ? '–' : s.posts30}</td>
                  <td className="text-right text-ink-soft whitespace-nowrap">{monthYear(memberSince(s))}</td>
                  <td className="text-right"><NoPost s={s} rules={rules} /></td>
                  <td className="text-right"><LastSeen s={s} rules={rules} /></td>
                  <td className="text-right"><ContractEnds s={s} rules={rules} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
