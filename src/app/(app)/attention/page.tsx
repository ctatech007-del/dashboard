import Link from 'next/link';
import { teamClient } from '@/lib/supabase';
import { istToday } from '@/lib/period';
import { followupBase, tasksOf } from '@/lib/followups-data';
import {
  BACK_REASONS, CHANNELS, CHECKIN_LABEL, LOST_REASONS, LOST_SHORT, OUTCOMES, TOPICS,
  dueText, istDay, shortDate, type Task,
} from '@/lib/followups';
import { closeCheckin, editStep, logContact, reopenTask, scheduleCheckin } from '@/app/followup-actions';
import { StepForm } from '@/components/forms';
import {
  Badge, Contract, Days, Dot, Facts, GroupRow, LastContact, Panel, SectionHead, TabChip, ago,
} from '@/components/followups';
import { Empty, PageTitle } from '@/components/ui';

type Tab = 'today' | 'progress' | 'scheduled' | 'back' | 'lost' | 'history';
const BACK_WINDOW = 90;   // Back on track lists confirmations from the last 90 days

export default async function Attention({ searchParams }: {
  searchParams: Promise<{ tab?: string; q?: string; task?: string }>;
}) {
  const { db, user } = await teamClient();
  const sp = await searchParams;
  const tab = (['today', 'progress', 'scheduled', 'back', 'lost', 'history'].includes(sp.tab ?? '') ? sp.tab : 'today') as Tab;
  const q = (sp.q ?? '').trim().toLowerCase().replace(/^@/, '');
  const today = istToday();
  const { byId, healthBy, rules } = await followupBase(db);
  const all = (await tasksOf(db, 'checkin')).filter((t) => byId.has(t.student_id));
  const match = (t: Task) => !q || byId.get(t.student_id)!.ig_handle.includes(q);
  const sev = (t: Task) => ({ red: 0, yellow: 1, green: 2 }[healthBy.get(t.student_id)?.health ?? 'green']);

  // The latest check-in per student decides the Back on track and Lost tabs
  const latest = new Map<string, Task>();
  for (const t of all) if (!latest.has(t.student_id)) latest.set(t.student_id, t);
  const cutoff = Date.now() - BACK_WINDOW * 864e5;
  const lists: Record<Exclude<Tab, 'history'>, Task[]> = {
    today: all.filter((t) => t.status === 'open').sort((a, b) => sev(a) - sev(b) || a.due_on!.localeCompare(b.due_on!)),
    progress: all.filter((t) => t.status === 'in_progress').sort((a, b) => sev(a) - sev(b) || a.since.localeCompare(b.since)),
    scheduled: all.filter((t) => t.status === 'scheduled').sort((a, b) => a.due_on!.localeCompare(b.due_on!)),
    back: [...latest.values()].filter((t) => t.status === 'back_on_track' && Date.parse(t.closed_at!) >= cutoff)
      .sort((a, b) => b.closed_at!.localeCompare(a.closed_at!)),
    lost: [...latest.values()].filter((t) => t.status === 'lost').sort((a, b) => b.closed_at!.localeCompare(a.closed_at!)),
  };
  const counts = Object.fromEntries(Object.entries(lists).map(([k, v]) => [k, v.length])) as Record<keyof typeof lists, number>;
  const health = [...healthBy.values()].filter((h) => byId.has(h.student_id));
  const shown = tab === 'history' ? [] : lists[tab].filter(match);

  const href = (p: { tab?: Tab; task?: number | null }) => {
    const u = new URLSearchParams();
    const t = p.tab ?? tab;
    if (t !== 'today') u.set('tab', t);
    if (q) u.set('q', q);
    if (p.task) u.set('task', String(p.task));
    const s = u.toString();
    return `/attention${s ? `?${s}` : ''}`;
  };
  const open = sp.task ? all.find((t) => t.id === Number(sp.task)) : undefined;

  return (
    <>
      <PageTitle title="Needs attention">
        <div className="flex gap-2">
          {(['red', 'yellow', 'green'] as const).map((h) => (
            <span key={h} className="chip !cursor-default inline-flex items-center gap-1.5 capitalize">
              <Dot h={h} /> <span className="tnum font-extrabold">{health.filter((x) => x.health === h).length}</span> {h}
            </span>
          ))}
        </div>
      </PageTitle>

      <div className="card p-4">
        <div className="flex flex-wrap items-center gap-2 mb-4">
          <div className="flex gap-1.5">
            <TabChip href={href({ tab: 'today' })} active={tab === 'today'} label="Today" n={counts.today} />
            <TabChip href={href({ tab: 'progress' })} active={tab === 'progress'} label="In progress" n={counts.progress} />
            <TabChip href={href({ tab: 'scheduled' })} active={tab === 'scheduled'} label="Scheduled" n={counts.scheduled} />
          </div>
          <span className="w-px h-6 bg-rule mx-1" />
          <TabChip href={href({ tab: 'back' })} active={tab === 'back'} label="Back on track" n={counts.back} />
          <TabChip href={href({ tab: 'lost' })} active={tab === 'lost'} label="Lost" n={counts.lost} />
          <TabChip href={href({ tab: 'history' })} active={tab === 'history'} label="History" />
          <form className="ml-auto" action="/attention">
            {tab !== 'today' && <input type="hidden" name="tab" value={tab} />}
            <input name="q" defaultValue={q} placeholder="Filter by handle" className="field !w-48 !py-1.5 text-sm" aria-label="Filter by handle" />
          </form>
        </div>

        {tab === 'history' ? <History db={db} byId={byId} q={q} me={user.email} />
          : !shown.length ? (
            <Empty title={q ? 'Nobody matches that handle' : EMPTY[tab][0]}>{q ? undefined : EMPTY[tab][1]}</Empty>
          ) : tab === 'back' || tab === 'lost' ? (
            <div className="overflow-x-auto">
              <table className="table">
                <thead><tr>
                  <th>Student</th><th>Status</th>{tab === 'lost' && <th>Reason</th>}
                  <th className="text-right">Heartbeat</th><th className="text-right">Post</th><th className="text-right">Contract</th><th className="text-right">Last contact</th>
                </tr></thead>
                <tbody>
                  {shown.map((t) => {
                    const s = byId.get(t.student_id)!, h = healthBy.get(t.student_id);
                    const again = h?.health === 'green';
                    return (
                      <tr key={t.id} className={`relative ${open?.id === t.id ? 'bg-brand-soft' : ''}`}>
                        <td><Link href={href({ task: t.id })} scroll={false} className="font-extrabold after:absolute after:inset-0">@{s.ig_handle}</Link></td>
                        <td>{tab === 'back' ? <Badge tone="good">Back on track</Badge> : again ? <Badge tone="good">Active again</Badge> : <Badge>Lost</Badge>}</td>
                        {tab === 'lost' && <td><Badge>{LOST_SHORT[t.reason ?? ''] ?? t.reason ?? '–'}</Badge></td>}
                        <td className="text-right"><Days d={h?.hb_days} from={rules.checkin_heartbeat_days} strong={rules.strong_red_days} /></td>
                        <td className="text-right"><Days d={h?.post_days} from={rules.checkin_post_days} strong={rules.strong_red_days} /></td>
                        <td className="text-right"><Contract days={s.contractDays} rules={rules} /></td>
                        <td className="text-right relative z-10"><LastContact s={s} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="table">
                <thead><tr>
                  <th className="w-6" /><th>Task</th><th>Status</th><th>Student</th>
                  <th className="text-right">Heartbeat</th><th className="text-right">Post</th><th className="text-right">Contract</th>
                  <th className="text-right">{tab === 'scheduled' ? 'Back on' : 'Due'}</th><th className="text-right">Last contact</th>
                </tr></thead>
                <tbody>
                  {(tab === 'today'
                    ? [['Overdue', shown.filter((t) => t.due_on! < today)], ['Due today', shown.filter((t) => t.due_on! >= today)]] as [string, Task[]][]
                    : [[null, shown]] as [null, Task[]][]
                  ).map(([group, rows]: [string | null, Task[]]) => rows.length ? [
                    group && <GroupRow key={group} label={group} n={rows.length} cols={9} />,
                    ...rows.map((t) => {
                      const s = byId.get(t.student_id)!, h = healthBy.get(t.student_id);
                      return (
                        <tr key={t.id} className={`relative ${open?.id === t.id ? 'bg-brand-soft' : ''}`}>
                          <td><Dot h={h?.health} /></td>
                          <td><Link href={href({ task: t.id })} scroll={false} className="font-extrabold after:absolute after:inset-0">Check-in</Link></td>
                          <td><StatusBadge t={t} green={h?.health === 'green'} /></td>
                          <td className="font-bold">@{s.ig_handle}</td>
                          <td className="text-right"><Days d={h?.hb_days} from={rules.checkin_heartbeat_days} strong={rules.strong_red_days} /></td>
                          <td className="text-right"><Days d={h?.post_days} from={rules.checkin_post_days} strong={rules.strong_red_days} /></td>
                          <td className="text-right"><Contract days={s.contractDays} rules={rules} /></td>
                          <td className="text-right font-bold whitespace-nowrap">
                            {tab === 'today' ? dueText(t.due_on!, today) : tab === 'scheduled' ? shortDate(t.due_on!) : `since ${shortDate(istDay(t.since))}`}
                          </td>
                          <td className="text-right relative z-10"><LastContact s={s} /></td>
                        </tr>
                      );
                    }),
                  ] : null)}
                </tbody>
              </table>
            </div>
          )}
      </div>

      {open && (() => {
        // ↑/↓ step through this tab's list; a task that just moved to another tab has no neighbours here
        const list = tab === 'history' ? [] : lists[tab].filter(match);
        const i = list.findIndex((t) => t.id === open.id);
        return (
          <CheckinPanel
            t={open} byId={byId} healthBy={healthBy} rules={rules} today={today} db={db}
            prev={i > 0 ? href({ task: list[i - 1].id }) : null}
            next={i >= 0 && i < list.length - 1 ? href({ task: list[i + 1].id }) : null}
            place={i >= 0 ? `${i + 1} of ${list.length}` : ''} close={href({ task: null })}
          />
        );
      })()}
    </>
  );
}

const EMPTY: Record<Exclude<Tab, 'history'>, [string, string]> = {
  today: ['Nothing to do today', `A check-in appears when a student hasn’t been on Heartbeat or hasn’t posted for a while (see the rules in Settings).`],
  progress: ['No conversations going', 'Log a contact on a check-in in Today and it moves here.'],
  scheduled: ['Nothing scheduled', 'Scheduled check-ins come back to Today on their date.'],
  back: ['Nobody confirmed back on track lately', 'Students confirmed back on track in the last 90 days show here.'],
  lost: ['Nobody marked as lost', 'Students marked as lost show here. They get no new check-in until reopened.'],
};

function StatusBadge({ t, green }: { t: Task; green: boolean }) {
  if (t.status === 'open') return <Badge tone={t.label === 'relapsed' ? 'bad' : t.label === 'follow_up' ? 'warm' : 'plain'}>{CHECKIN_LABEL[t.label ?? 'new']}</Badge>;
  if (green) return <Badge tone="good">Active again</Badge>;
  if (t.status === 'scheduled') return <Badge>Scheduled</Badge>;
  return <Badge tone={t.label === 'in_conversation' ? 'warm' : 'plain'}>{CHECKIN_LABEL[t.label ?? 'waiting']}</Badge>;
}

type DB = Awaited<ReturnType<typeof teamClient>>['db'];
type Base = Awaited<ReturnType<typeof followupBase>>;

async function CheckinPanel({ t, byId, healthBy, rules, today, db, prev, next, place, close }: {
  t: Task; byId: Base['byId']; healthBy: Base['healthBy']; rules: Base['rules']; today: string; db: DB;
  prev: string | null; next: string | null; place: string; close: string;
}) {
  const s = byId.get(t.student_id)!, h = healthBy.get(t.student_id);
  const { data: notes } = await db.from('student_notes').select('id, body, channel, contact_date, created_at, author')
    .eq('student_id', t.student_id).order('created_at', { ascending: false }).limit(20);
  const plus = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
  const contactForm = (button: string) => (
    <StepForm action={logContact} className="grid grid-cols-2 gap-2">
      <input type="hidden" name="task_id" value={t.id} />
      <select name="channel" className="field" aria-label="Channel">{CHANNELS.map((c) => <option key={c}>{c}</option>)}</select>
      <select name="topic" className="field" aria-label="Topic">{TOPICS.map((c) => <option key={c}>{c}</option>)}</select>
      <textarea name="note" rows={3} className="field col-span-2" placeholder="e.g. Wrote her on Heartbeat, feels motivated again – Lisa" />
      <select name="outcome" className="field" aria-label="Outcome" defaultValue={t.label === 'in_conversation' ? 'in_conversation' : 'waiting'}>
        {Object.entries(OUTCOMES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      <button className="btn">{button}</button>
    </StepForm>
  );

  return (
    <Panel title="Check-in" prev={prev} next={next} place={place} close={close}>
      <p className="flex items-center gap-2 font-extrabold"><Dot h={h?.health} /><Link href={`/students/${s.id}`} className="hover:underline">@{s.ig_handle}</Link>
        <span className="font-normal text-sm text-ink-soft">{s.name}</span></p>
      <Facts health={h} rows={[
        ['Last seen', <span key="a" className={h && h.hb_days !== null && h.hb_days >= rules.checkin_heartbeat_days ? 'text-bad font-bold' : ''}>{h?.hb_days === null ? 'not linked' : ago(h?.hb_days)}</span>],
        ['Last post', <span key="b" className={h && h.post_days >= rules.checkin_post_days ? 'text-bad font-bold' : ''}>{ago(h?.post_days)}</span>],
        ['Contract', s.contractDays === null ? '–' : s.contractDays < 0 ? `ended ${-s.contractDays} d ago` : `ends in ${s.contractDays} d`],
        ['Last contact', s.lastNote ? ago(Math.round((Date.parse(today) - Date.parse(istDay(s.lastNote.created_at))) / 864e5)) : 'never'],
      ]} />

      {t.status === 'open' && (
        <>
          <SectionHead>Log contact</SectionHead>
          {contactForm('Contacted → In progress')}
          <SectionHead>Not now? Schedule it</SectionHead>
          <StepForm action={scheduleCheckin} className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="task_id" value={t.id} />
            <span className="text-sm">Show again in Today on</span>
            <input type="date" name="on" min={plus(1)} defaultValue={plus(7)} className="field !w-auto" />
            <button className="btn">Schedule</button>
          </StepForm>
          <details className="mt-4">
            <summary className="text-sm font-bold text-ink-soft cursor-pointer">Mark as lost…</summary>
            <StepForm action={closeCheckin} className="flex flex-wrap gap-2 mt-2">
              <input type="hidden" name="task_id" value={t.id} /><input type="hidden" name="as" value="lost" />
              <select name="reason" className="field !w-auto" aria-label="Reason">{Object.entries(LOST_REASONS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              <button className="btn !bg-[#e8584f]">Lost</button>
            </StepForm>
          </details>
        </>
      )}

      {(t.status === 'in_progress' || t.status === 'scheduled') && (
        <>
          <SectionHead>Log contact</SectionHead>
          {contactForm(t.status === 'scheduled' ? 'Contacted → In progress' : 'Save note')}
          <SectionHead>Close the conversation as</SectionHead>
          <p className="text-xs text-ink-soft mb-2">
            {h?.health === 'green' ? 'Active again: ' : 'Not active yet: '}
            last post {h?.last_post_day ? shortDate(h.last_post_day) : 'none since joining'} · last Heartbeat {h?.last_login_day ? shortDate(h.last_login_day) : 'never'} (as of the last daily update).
          </p>
          <div className="space-y-2">
            <StepForm action={closeCheckin} className="grid grid-cols-2 gap-2">
              <input type="hidden" name="task_id" value={t.id} /><input type="hidden" name="as" value="back_on_track" />
              <select name="reason" className="field" aria-label="How">{BACK_REASONS.map((r) => <option key={r}>{r}</option>)}</select>
              <button className="btn !bg-[#3fae6a]">Confirm back on track</button>
            </StepForm>
            <StepForm action={scheduleCheckin} className="grid grid-cols-2 gap-2">
              <input type="hidden" name="task_id" value={t.id} />
              <input type="date" name="on" min={plus(1)} defaultValue={plus(rules.schedule_days)} className="field" aria-label="Check again on" />
              <button className="btn btn-quiet">Schedule</button>
            </StepForm>
            <StepForm action={closeCheckin} className="grid grid-cols-2 gap-2">
              <input type="hidden" name="task_id" value={t.id} /><input type="hidden" name="as" value="lost" />
              <select name="reason" className="field" aria-label="Reason">{Object.entries(LOST_REASONS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              <button className="btn !bg-[#e8584f]">Lost</button>
            </StepForm>
          </div>
        </>
      )}

      {(t.status === 'back_on_track' || t.status === 'lost') && (
        <div className="mt-4">
          <p className="text-sm mb-2">
            {t.status === 'lost' ? 'Marked as lost' : 'Confirmed back on track'} on {shortDate(istDay(t.closed_at!))}
            {t.reason && <> · {LOST_SHORT[t.reason] ?? t.reason}</>}
          </p>
          <StepForm action={reopenTask} className="flex gap-2"><input type="hidden" name="task_id" value={t.id} /><button className="btn btn-quiet">Reopen</button></StepForm>
        </div>
      )}

      <SectionHead>History</SectionHead>
      {notes?.length ? (
        <ol className="space-y-3 border-l-2 border-rule pl-4">
          {notes.map((n) => (
            <li key={n.id} className="relative text-sm">
              <span className="absolute -left-[1.4rem] top-1.5 size-2.5 rounded-full bg-brand" />
              <p className="flex items-center gap-2 font-bold">{shortDate(n.contact_date, true)} {n.channel && <Badge>{n.channel}</Badge>}</p>
              <p className="whitespace-pre-line">{n.body}</p>
              <p className="text-xs text-ink-soft">{n.author}</p>
            </li>
          ))}
        </ol>
      ) : <p className="text-sm text-ink-soft">No contact yet.</p>}
    </Panel>
  );
}

/** Every step the team took, newest first, with Edit (own notes) and Reopen (undo a task's latest step). */
async function History({ db, byId, q, me }: { db: DB; byId: Base['byId']; q: string; me: string | undefined }) {
  const { data } = await db.from('task_events').select('id, task_id, student_id, at, author, status, label, note, tasks!inner(kind, status)')
    .eq('tasks.kind', 'checkin').order('at', { ascending: false }).order('id', { ascending: false }).limit(400);
  const events = (data ?? []) as unknown as { id: number; task_id: number; student_id: string; at: string; author: string;
    status: string; label: string | null; note: string | null; tasks: { kind: string; status: string } }[];
  // Reopen only on a task's latest step, when the step before it was an open state
  const byTask = new Map<number, typeof events>();
  for (const e of events) byTask.set(e.task_id, [...(byTask.get(e.task_id) ?? []), e]);
  const shown = events.filter((e) => e.author !== 'system' && byId.has(e.student_id) && (!q || byId.get(e.student_id)!.ig_handle.includes(q))).slice(0, 200);
  if (!shown.length) return <Empty title="No history yet">Each step the team takes on a check-in shows here.</Empty>;
  const STATUS: Record<string, string> = { open: 'Today', in_progress: 'In progress', scheduled: 'Scheduled', back_on_track: 'Back on track', lost: 'Lost' };
  return (
    <ol className="divide-y divide-rule">
      {shown.map((e) => {
        const steps = byTask.get(e.task_id)!;
        const canReopen = steps[0].id === e.id && steps[1] && ['open', 'in_progress', 'scheduled'].includes(steps[1].status) && e.tasks.status === e.status;
        return (
          <li key={e.id} className={`grid grid-cols-[5rem_12rem_1fr_auto] gap-3 py-3 text-sm ${steps[0].id === e.id ? '' : 'opacity-60'}`}>
            <span className="text-ink-soft">{shortDate(istDay(e.at))}</span>
            <span className="font-extrabold truncate">@{byId.get(e.student_id)!.ig_handle}</span>
            <span>
              <span className="font-bold">→ {STATUS[e.status] ?? e.status}</span>{e.label && <> {CHECKIN_LABEL[e.label] ?? e.label}</>}
              {e.note && <span className="block text-ink-soft whitespace-pre-line">{e.note}</span>}
              <span className="block text-xs text-ink-soft">{e.author}</span>
            </span>
            <span className="flex items-start gap-2">
              {e.author === me && (
                <details className="relative">
                  <summary className="btn btn-quiet !py-1 text-xs list-none cursor-pointer">Edit</summary>
                  <StepForm action={editStep} className="absolute right-0 z-20 mt-1 w-72 card p-3 flex flex-col gap-2">
                    <input type="hidden" name="event_id" value={e.id} />
                    <textarea name="note" rows={3} className="field" defaultValue={e.note ?? ''} />
                    <button className="btn">Save</button>
                  </StepForm>
                </details>
              )}
              {canReopen && (
                <StepForm action={reopenTask}><input type="hidden" name="task_id" value={e.task_id} /><button className="btn btn-quiet !py-1 text-xs">Reopen</button></StepForm>
              )}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
