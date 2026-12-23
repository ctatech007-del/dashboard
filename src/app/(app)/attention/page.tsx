import Link from 'next/link';
import { teamClient } from '@/lib/supabase';
import { addDays, daysBetween, istToday } from '@/lib/period';
import { attentionData } from '@/lib/attention-data';
import {
  ASC_FIRST, REASON_SHORT, SORT_KEYS, STATUS, TABS, dotColor, dueText, istDay, shortDate, sortRows,
  type Case, type Row, type Rules, type Status, type Tab,
} from '@/lib/attention';
import type { StudentRow } from '@/lib/stats';
import type { Dir } from '@/lib/sort';
import { Contract, Days, Dot, LastContact, StatusTag, TabChip } from '@/components/attention';
import { NoteForm, StatusPicker } from '@/components/case-controls';
import { ClickRow } from '@/components/click-row';
import { PanelKeys } from '@/components/panel-keys';
import { SortTh } from '@/components/sort-header';
import { ToastArea } from '@/components/undo-toast';
import { Empty, PageTitle } from '@/components/ui';

type DB = Awaited<ReturnType<typeof teamClient>>['db'];
type Line = Row & { s: StudentRow };
const TAB_KEYS = Object.keys(TABS) as Tab[];
const EMPTY: Record<Tab, string> = {
  today: 'All done for today. Nice work.', progress: 'No conversations going.', scheduled: 'Nothing scheduled.',
  back: 'Nobody confirmed as back on track yet.', lost: 'Nobody is marked as lost.',
};

export default async function Attention({ searchParams }: {
  searchParams: Promise<{ tab?: string; q?: string; open?: string; sort?: string; dir?: string }>;
}) {
  const { db } = await teamClient();
  const sp = await searchParams;
  const tab = (['history', ...TAB_KEYS].includes(sp.tab ?? '') ? sp.tab : 'today') as Tab | 'history';
  const q = (sp.q ?? '').trim().toLowerCase().replace(/^@/, '');
  const sort = sp.sort && SORT_KEYS.includes(sp.sort) ? { key: sp.sort, dir: (sp.dir === 'asc' ? 'asc' : 'desc') as Dir } : null;
  const today = istToday();
  const { byId, cases, rules } = await attentionData(db);

  const line = (c: Case): Line => {
    const s = byId.get(c.student_id)!, h = s.health;
    return {
      c, s, handle: s.ig_handle, color: dotColor(h?.health ?? 'green', s.contractDays, rules),
      hb: h?.hb_days ?? null, post: h?.post_days ?? null, hbKnown: h?.hb_linked ?? false, postKnown: h?.post_known ?? false,
      contract: s.contractDays, contact: s.lastNote ? daysBetween(s.lastNote.contact_date, today) : null,
    };
  };
  const all = cases.map(line);
  const counts = Object.fromEntries(TAB_KEYS.map((t) => [t, all.filter((r) => r.c.tab === t).length])) as Record<Tab, number>;
  const match = (s: StudentRow) => !q || s.ig_handle.includes(q) || s.name.toLowerCase().includes(q);
  const sorted = tab === 'history' ? [] : sortRows(all.filter((r) => r.c.tab === tab && match(r.s)), tab, sort) as Line[];
  // Today in two parts, each sorted on its own
  const groups: [string | null, Line[]][] = tab === 'today'
    ? [['Overdue', sorted.filter((r) => r.c.due_on < today)], ['Due today', sorted.filter((r) => r.c.due_on >= today)]]
    : [[null, sorted]];
  const shown = groups.flatMap(([, rows]) => rows);
  const health = [...byId.values()].map((s) => s.health?.health ?? 'green');

  const href = (p: { tab?: string; open?: string | null; sort?: { key: string; dir: Dir } }) => {
    const u = new URLSearchParams();
    const t = p.tab ?? tab, o = p.sort ?? (p.tab ? null : sort);
    if (t !== 'today') u.set('tab', t);
    if (q) u.set('q', q);
    if (o) { u.set('sort', o.key); u.set('dir', o.dir); }
    if (p.open) u.set('open', p.open);
    return `/attention${u.size ? `?${u}` : ''}`;
  };
  const open = all.find((r) => r.s.id === sp.open);
  const at = open ? shown.findIndex((r) => r.s.id === open.s.id) : -1;
  const closed = tab === 'back' || tab === 'lost';

  const th = (label: string, k: string, right = false) => (
    <SortTh label={label} k={k} sort={sort ?? { key: '', dir: 'asc' }} href={(s) => href({ sort: s })}
      firstDir={ASC_FIRST.includes(k) ? 'asc' : 'desc'} align={right ? 'right' : 'left'} />
  );
  const link = (r: Line, text: React.ReactNode) => (
    <Link href={href({ open: r.s.id })} scroll={false} className="inline-flex items-center gap-2 font-extrabold">
      <Dot c={r.color} />{text}
    </Link>
  );
  const values = (r: Line) => (
    <>
      <td className="text-right"><Days d={r.hb} known={r.hbKnown} limit={rules.checkin_heartbeat_days} why="Not linked to Heartbeat" /></td>
      <td className="text-right"><Days d={r.post} known={r.postKnown} limit={rules.checkin_post_days} why="We can’t read this profile right now" /></td>
      <td className="text-right"><Contract days={r.contract} limit={rules.contract_red_days} /></td>
    </>
  );

  return (
    <ToastArea>
      <PageTitle title="Needs attention">
        <div className="flex gap-2">
          {(['red', 'yellow', 'green'] as const).map((h) => (
            <span key={h} className="chip capitalize">
              <Dot c={h} /> <span className="tnum font-extrabold">{health.filter((x) => x === h).length}</span> {h}
            </span>
          ))}
        </div>
      </PageTitle>

      <div className="card p-4">
        <div className="flex flex-wrap items-center gap-2 mb-4">
          {TAB_KEYS.map((t) => (
            <span key={t} className="contents">
              {t === 'back' && <span className="w-px h-6 bg-rule mx-1" />}
              <TabChip href={href({ tab: t })} active={tab === t} label={TABS[t]} n={counts[t]} />
            </span>
          ))}
          <TabChip href={href({ tab: 'history' })} active={tab === 'history'} label="History" />
          <form className="ml-auto" action="/attention">
            {tab !== 'today' && <input type="hidden" name="tab" value={tab} />}
            <input name="q" defaultValue={q} placeholder="Filter by handle" className="field !w-48 !py-1.5 text-sm" aria-label="Filter by handle" />
          </form>
        </div>

        {tab === 'history' ? <History db={db} byId={byId} match={match} today={today} href={(id) => href({ open: id })} />
          : !shown.length ? <Empty title={q ? 'No match for this filter.' : EMPTY[tab]} />
            : (
              <div className="overflow-x-auto">
                <table className="table">
                  <thead>
                    <tr>
                      {closed ? <>{th('Student', 'student')}{th('Status', 'status')}{th('Reason', 'reason')}</>
                        : <>{th('Task', 'task')}{th('Status', 'status')}{th('Student', 'student')}</>}
                      {th('Heartbeat', 'heartbeat', true)}{th('Post', 'post', true)}{th('Contract', 'contract', true)}
                      {!closed && th('Due', 'due', true)}{th('Last contact', 'contact', true)}
                    </tr>
                  </thead>
                  <tbody>
                    {groups.map(([group, rows]) => rows.length > 0 && [
                      group && (
                        <tr key={group} className="bg-paper/60">
                          <td colSpan={8} className="!py-1.5 text-sm font-extrabold">{group} <span className="tnum text-xs text-ink-soft ml-1">{rows.length}</span></td>
                        </tr>
                      ),
                      ...rows.map((r) => (
                        <ClickRow key={r.s.id} href={href({ open: r.s.id })} className={open?.s.id === r.s.id ? 'bg-brand-soft' : ''}>
                          {closed
                            ? <><td>{link(r, `@${r.handle}`)}</td><td><StatusTag s={r.c.status} /></td><td>{REASON_SHORT[r.c.reason ?? ''] ?? '–'}</td></>
                            : <><td>{link(r, 'Check-in')}</td><td><StatusTag s={r.c.status} /></td><td className="font-bold">@{r.handle}</td></>}
                          {values(r)}
                          {!closed && (
                            <td className={`text-right font-bold whitespace-nowrap ${tab === 'today' && r.c.due_on < today ? 'text-bad' : ''}`}>
                              {tab === 'today' ? dueText(r.c.due_on, today) : tab === 'scheduled' ? shortDate(r.c.due_on) : `since ${shortDate(istDay(r.c.since))}`}
                            </td>
                          )}
                          <td className="text-right relative z-10"><LastContact days={r.contact} note={r.s.lastNote} /></td>
                        </ClickRow>
                      )),
                    ])}
                  </tbody>
                </table>
              </div>
            )}
      </div>

      {open && (
        <Panel key={open.s.id} r={open} rules={rules} today={today} db={db} close={href({ open: null })}
          prev={at > 0 ? href({ open: shown[at - 1].s.id }) : null}
          next={at >= 0 && at < shown.length - 1 ? href({ open: shown[at + 1].s.id }) : null}
          place={at >= 0 ? `${at + 1} of ${shown.length}` : ''} />
      )}
    </ToastArea>
  );
}

function Head({ children }: { children: React.ReactNode }) {
  return <h3 className="text-xs font-extrabold uppercase tracking-wide text-ink-soft mt-6 mb-2">{children}</h3>;
}

/** Right-hand panel for one student, the same in every tab: status, add a note, history. */
async function Panel({ r, rules, today, db, prev, next, place, close }: {
  r: Line; rules: Rules; today: string; db: DB; prev: string | null; next: string | null; place: string; close: string;
}) {
  const { c, s } = r;
  const entries = await historyOf(db, { student: s.id });
  const since = shortDate(istDay(c.since));
  const ago = (d: number | null, known: boolean) => (!known ? 'n/a' : d === null ? 'never' : d === 0 ? 'today' : `${d} d ago`);
  const red = (over: boolean) => (over ? 'font-bold text-bad' : '');
  const facts: [string, React.ReactNode][] = [
    ...(c.tab === 'back' || c.tab === 'lost'
      ? [[c.tab === 'back' ? 'Confirmed' : 'Lost since', `${since} · ${REASON_SHORT[c.reason ?? ''] ?? '–'}`] as [string, string]] : []),
    ['Health', <span key="h" className="inline-flex items-center gap-1.5 font-bold capitalize"><Dot c={r.color} />{r.color === 'black' ? 'Red, contract ending' : r.color}</span>],
    ['Last seen', <span key="s" className={red(!!s.health?.hb_hit)}>{ago(r.hb, r.hbKnown)}</span>],
    ['Last post', <span key="p" className={red(!!s.health?.post_hit)}>{ago(r.post, r.postKnown)}</span>],
    ['Contract', <span key="c" className={red(r.contract !== null && r.contract <= rules.contract_red_days)}>
      {r.contract === null ? '–' : r.contract < 0 ? `ended ${-r.contract} d ago` : `ends in ${r.contract} d`}</span>],
  ];
  const nav = (to: string | null, label: string, icon: string) => to
    ? <Link href={to} scroll={false} className="btn btn-quiet !px-2.5 !py-1" aria-label={label}>{icon}</Link>
    : <span className="btn btn-quiet !px-2.5 !py-1 opacity-40" aria-hidden>{icon}</span>;

  return (
    <aside aria-label={`Check-in: @${s.ig_handle}`} className="case-panel fixed inset-y-0 right-0 z-40 w-full sm:w-[440px] overflow-y-auto bg-[#faf5ec] border-l border-rule shadow-2xl p-5">
      <PanelKeys prev={prev} next={next} close={close} />
      <div className="flex items-center gap-2 mb-3">
        {nav(prev, 'Previous', '↑')}{nav(next, 'Next', '↓')}
        <span className="text-sm text-ink-soft tnum">{place}</span>
        <Link href={close} scroll={false} className="ml-auto text-2xl leading-none text-ink-soft hover:text-ink" aria-label="Close">×</Link>
      </div>
      <h2 className="display text-2xl flex items-center gap-2">
        <Dot c={r.color} /><span>Check-in: <Link href={`/students/${s.id}?from=attention`} className="hover:underline">@{s.ig_handle}</Link></span>
      </h2>
      <dl className="rounded-xl bg-paper p-4 grid grid-cols-[7rem_1fr] gap-y-1.5 text-sm mt-4">
        {facts.map(([k, v]) => <div key={k} className="contents"><dt className="text-ink-soft">{k}</dt><dd>{v}</dd></div>)}
      </dl>
      <Head>Status</Head>
      <StatusPicker taskId={c.task_id} handle={s.ig_handle} status={c.status} due={c.due_on} today={today} />
      <Head>Add note</Head>
      <NoteForm studentId={s.id} handle={s.ig_handle} />
      <Head>History</Head>
      {entries.length ? (
        <ol className="space-y-3 border-l-2 border-rule pl-4">
          {entries.map((e) => (
            <li key={e.key} className="relative text-sm">
              <span className={`absolute -left-[1.4rem] top-1.5 size-2.5 rounded-full ${e.note ? 'bg-brand' : 'bg-rule'}`} />
              <EntryText e={e} />
              <p className="text-xs text-ink-soft">{shortDate(e.day, true)} · {e.author === 'system' ? 'automatic' : e.author}</p>
            </li>
          ))}
        </ol>
      ) : <p className="text-sm text-ink-soft">Nothing yet.</p>}
    </aside>
  );
}

// ───────────── history: notes and every status change, newest first ─────────────

interface Entry {
  key: string; student: string; at: string; day: string; author: string;
  note?: { channel: string | null; body: string };
  change?: { from: Status | null; to: Status; reason: string | null };
}

async function historyOf(db: DB, { student, since }: { student?: string; since?: string }): Promise<Entry[]> {
  // Contacts written by a status change are left out: the change itself is already here
  let notes = db.from('student_notes').select('id, student_id, body, channel, contact_date, created_at, author').eq('automatic', false);
  let events = db.from('task_events').select('id, student_id, at, author, from_key, to_key, note').not('to_key', 'is', null);
  if (student) { notes = notes.eq('student_id', student); events = events.eq('student_id', student); }
  if (since) { notes = notes.gte('created_at', since); events = events.gte('at', since); }
  const [{ data: n }, { data: e }] = await Promise.all([
    notes.order('created_at', { ascending: false }).limit(300),
    events.order('at', { ascending: false }).order('id', { ascending: false }).limit(300),
  ]);
  return [
    ...(e ?? []).map((x): Entry => ({
      key: `e${x.id}`, student: x.student_id, at: x.at, day: istDay(x.at), author: x.author,
      change: {
        from: x.from_key as Status | null, to: x.to_key as Status,
        reason: !x.note ? null : x.to_key === 'scheduled' ? `until ${shortDate(x.note)}` : REASON_SHORT[x.note] ?? x.note,
      },
    })),
    ...(n ?? []).map((x): Entry => ({
      key: `n${x.id}`, student: x.student_id, at: x.created_at, day: x.contact_date, author: x.author, note: { channel: x.channel, body: x.body },
    })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

function EntryText({ e }: { e: Entry }) {
  if (e.change) {
    const { from, to, reason } = e.change;
    return <p><strong>{from ? `${STATUS[from]} → ` : ''}{STATUS[to]}</strong>{reason && ` · ${reason}`}</p>;
  }
  return (
    <p className="whitespace-pre-line">
      {e.note!.channel && <span className="mr-2 rounded-full bg-paper px-2 py-0.5 text-xs font-bold text-ink-soft">{e.note!.channel}</span>}
      {e.note!.body}
    </p>
  );
}

/** Everything the team and the rules did in the last 30 days. */
async function History({ db, byId, match, today, href }: {
  db: DB; byId: Map<string, StudentRow>; match: (s: StudentRow) => boolean; today: string; href: (id: string) => string;
}) {
  const entries = (await historyOf(db, { since: `${addDays(today, -30)}T00:00:00+05:30` }))
    .filter((e) => byId.has(e.student) && match(byId.get(e.student)!));
  if (!entries.length) return <Empty title="No actions in the last 30 days yet." />;
  return (
    <ol className="divide-y divide-rule">
      {entries.map((e) => (
        <li key={e.key} className="grid grid-cols-[4rem_1fr] sm:grid-cols-[4rem_13rem_1fr_auto] gap-x-3 gap-y-1 py-3 text-sm">
          <span className="text-ink-soft">{shortDate(istDay(e.at))}</span>
          <Link href={href(e.student)} scroll={false} className="font-extrabold truncate hover:underline">@{byId.get(e.student)!.ig_handle}</Link>
          <div className="col-start-2 sm:col-start-auto"><EntryText e={e} /></div>
          <span className="text-xs text-ink-soft col-start-2 sm:col-start-auto">{e.author === 'system' ? 'automatic' : e.author}</span>
        </li>
      ))}
    </ol>
  );
}
