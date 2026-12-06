import Link from 'next/link';
import { teamClient } from '@/lib/supabase';
import { addDays, istToday } from '@/lib/period';
import { followupBase, tasksOf } from '@/lib/followups-data';
import { CHANNELS, OPEN_RENEWAL, RENEWAL_STATUS, dueText, istDay, shortDate, type Task } from '@/lib/followups';
import { saveRenewal, snoozeRenewal } from '@/app/followup-actions';
import { StepForm } from '@/components/forms';
import { Badge, Contract, Days, Dot, Facts, GroupRow, LastContact, Panel, SectionHead, TabChip, ago } from '@/components/followups';
import { Empty, PageTitle } from '@/components/ui';
import type { StudentRow } from '@/lib/stats';

type Tab = 'todo' | 'pipeline' | 'closed';
const CLOSED_MONTHS = 6;

/** A pipeline card: an open renewal, or a contract inside the pipeline window that has no task yet. */
type Card = { s: StudentRow; task: Task | null; status: string };

export default async function Renewals({ searchParams }: {
  searchParams: Promise<{ tab?: string; q?: string; task?: string; student?: string }>;
}) {
  const { db } = await teamClient();
  const sp = await searchParams;
  const tab = (['todo', 'pipeline', 'closed'].includes(sp.tab ?? '') ? sp.tab : 'todo') as Tab;
  const q = (sp.q ?? '').trim().toLowerCase().replace(/^@/, '');
  const today = istToday();
  const { byId, everyone, healthBy, rules } = await followupBase(db);
  const all = await tasksOf(db, 'renewal');
  const match = (id: string) => !q || (everyone.get(id)?.ig_handle ?? '').includes(q);
  const isOpen = (t: Task) => OPEN_RENEWAL.includes(t.status);

  const todo = all.filter((t) => byId.has(t.student_id) && isOpen(t) && t.due_on && t.due_on <= today
    && (!t.snoozed_until || t.snoozed_until <= today)).sort((a, b) => a.due_on!.localeCompare(b.due_on!));

  // Pipeline: active students whose contract ends within pipeline_days (or ended up to 30 days ago)
  const horizon = addDays(today, rules.pipeline_days), floor = addDays(today, -30);
  const cards: Card[] = [];
  for (const s of byId.values()) {
    if (!s.contract_end || s.contract_end > horizon || s.contract_end < floor) continue;
    const task = all.find((t) => t.student_id === s.id && t.contract_end === s.contract_end) ?? null;
    if (task && !isOpen(task)) continue;   // renewed or not renewing: in Closed
    cards.push({ s, task, status: task?.status ?? 'not_started' });
  }
  cards.sort((a, b) => a.s.contract_end!.localeCompare(b.s.contract_end!));

  const since = addDays(today, -Math.round(CLOSED_MONTHS * 30.44));
  const closed = all.filter((t) => !isOpen(t) && istDay(t.closed_at!) >= since && everyone.has(t.student_id))
    .sort((a, b) => b.closed_at!.localeCompare(a.closed_at!));
  const renewed = closed.filter((t) => t.status === 'renewed').length;

  const href = (p: { tab?: Tab; task?: number | null; student?: string | null }) => {
    const u = new URLSearchParams();
    const t = p.tab ?? tab;
    if (t !== 'todo') u.set('tab', t);
    if (q) u.set('q', q);
    if (p.task) u.set('task', String(p.task));
    else if (p.student) u.set('student', p.student);
    const s = u.toString();
    return `/renewals${s ? `?${s}` : ''}`;
  };
  const cardHref = (c: Card) => c.task ? href({ task: c.task.id }) : href({ student: c.s.id });

  // The open panel and the list it steps through
  const shownTodo = todo.filter((t) => match(t.student_id));
  const shownCards = cards.filter((c) => match(c.s.id));
  const order: Card[] = tab === 'todo'
    ? shownTodo.map((t) => ({ s: byId.get(t.student_id)!, task: t, status: t.status }))
    : ['not_started', 'in_conversation', 'committed'].flatMap((st) => shownCards.filter((c) => c.status === st));
  const openTask = sp.task ? all.find((t) => t.id === Number(sp.task)) : undefined;
  const openCard: Card | undefined = openTask && everyone.get(openTask.student_id)
    ? { s: everyone.get(openTask.student_id)!, task: openTask, status: openTask.status }
    : sp.student ? cards.find((c) => c.s.id === sp.student && !c.task) : undefined;

  return (
    <>
      <PageTitle title="Renewals" />
      <div className="card p-4">
        <div className="flex flex-wrap items-center gap-2 mb-4">
          <div className="flex gap-1.5">
            <TabChip href={href({ tab: 'todo' })} active={tab === 'todo'} label="To do" n={todo.length} />
            <TabChip href={href({ tab: 'pipeline' })} active={tab === 'pipeline'} label="Pipeline" n={cards.length} />
          </div>
          <span className="w-px h-6 bg-rule mx-1" />
          <TabChip href={href({ tab: 'closed' })} active={tab === 'closed'} label="Closed" n={closed.length} />
          <form className="ml-auto" action="/renewals">
            {tab !== 'todo' && <input type="hidden" name="tab" value={tab} />}
            <input name="q" defaultValue={q} placeholder="Filter by handle" className="field !w-48 !py-1.5 text-sm" aria-label="Filter by handle" />
          </form>
        </div>

        {tab === 'todo' && (!shownTodo.length ? (
          <Empty title={q ? 'Nobody matches that handle' : 'Nothing to do'}>
            {q ? undefined : `“Renewal: Initiate” appears ${rules.renewal_days} days before a contract ends; follow-ups on the day you set.`}
          </Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead><tr>
                <th className="w-6" /><th>Task</th><th>Status</th><th>Student</th>
                <th className="text-right">Heartbeat</th><th className="text-right">Post</th><th className="text-right">Contract</th>
                <th className="text-right">Due</th><th className="text-right">Last contact</th>
              </tr></thead>
              <tbody>
                {([['Overdue', shownTodo.filter((t) => t.due_on! < today)], ['Due today', shownTodo.filter((t) => t.due_on === today)]] as [string, Task[]][])
                  .map(([group, rows]) => rows.length ? [
                    <GroupRow key={group} label={group} n={rows.length} cols={9} />,
                    ...rows.map((t) => {
                      const s = byId.get(t.student_id)!, h = healthBy.get(t.student_id);
                      return (
                        <tr key={t.id} className={`relative ${openTask?.id === t.id ? 'bg-brand-soft' : ''}`}>
                          <td><Dot h={h?.health} /></td>
                          <td><Link href={href({ task: t.id })} scroll={false} className="font-extrabold whitespace-nowrap after:absolute after:inset-0">
                            Renewal: {t.status === 'not_started' ? 'Initiate' : 'Follow-up'}</Link></td>
                          <td><Badge tone={t.status === 'not_started' ? 'plain' : 'warm'}>{RENEWAL_STATUS[t.status]}</Badge></td>
                          <td className="font-bold">@{s.ig_handle}</td>
                          <td className="text-right"><Days d={h?.hb_days} from={rules.checkin_heartbeat_days} strong={rules.strong_red_days} /></td>
                          <td className="text-right"><Days d={h?.post_days} from={rules.checkin_post_days} strong={rules.strong_red_days} /></td>
                          <td className="text-right"><Contract days={s.contractDays} rules={rules} /></td>
                          <td className="text-right font-bold whitespace-nowrap">{dueText(t.due_on!, today)}</td>
                          <td className="text-right relative z-10"><LastContact s={s} /></td>
                        </tr>
                      );
                    }),
                  ] : null)}
              </tbody>
            </table>
          </div>
        ))}

        {tab === 'pipeline' && (
          <div className="grid gap-4 md:grid-cols-3">
            {(['not_started', 'in_conversation', 'committed'] as const).map((st) => {
              const col = shownCards.filter((c) => c.status === st);
              return (
                <section key={st} className="rounded-xl bg-paper/70 p-3">
                  <h2 className="flex items-center gap-2 mb-3"><Badge tone={st === 'not_started' ? 'plain' : st === 'committed' ? 'good' : 'warm'}>{RENEWAL_STATUS[st]}</Badge>
                    <span className="tnum font-extrabold">{col.length}</span></h2>
                  <div className="space-y-2">
                    {col.map((c) => {
                      const last = c.s.lastNote;
                      return (
                        <Link key={c.s.id} href={cardHref(c)} scroll={false}
                          className={`block card p-3 hover:ring-2 hover:ring-brand/40 ${openCard?.s.id === c.s.id ? 'ring-2 ring-brand' : ''}`}>
                          <span className="flex items-center gap-2">
                            <Dot h={healthBy.get(c.s.id)?.health} /><span className="font-extrabold truncate">@{c.s.ig_handle}</span>
                            <span className="ml-auto text-xs"><Contract days={c.s.contractDays} rules={rules} /></span>
                          </span>
                          <span className="block text-xs text-ink-soft mt-1">
                            {c.task?.due_on && c.status !== 'not_started' ? `Follow up ${shortDate(c.task.due_on)} · ` : ''}
                            {last ? `contact ${ago(Math.round((Date.parse(today) - Date.parse(istDay(last.created_at))) / 864e5))}` : 'no contact yet'}
                          </span>
                          {c.task?.lead_note && <span className="block mt-2 rounded-lg bg-paper px-2.5 py-1.5 text-sm">{c.task.lead_note}</span>}
                        </Link>
                      );
                    })}
                    {!col.length && <p className="text-sm text-ink-soft px-1">Nobody here.</p>}
                  </div>
                </section>
              );
            })}
          </div>
        )}

        {tab === 'closed' && (
          <>
            {closed.length > 0 && (
              <p className="rounded-xl bg-good-soft px-4 py-3 mb-3 flex items-baseline gap-3">
                <span className="display text-3xl text-good tnum">{Math.round((renewed / closed.length) * 100)} %</span>
                <span className="text-sm">{renewed} of {closed.length} renewals closed as Renewed · last {CLOSED_MONTHS} months</span>
              </p>
            )}
            {!closed.filter((t) => match(t.student_id)).length ? (
              <Empty title="Nothing closed yet">Renewals marked Renewed or Not renewing show here.</Empty>
            ) : (
              <ol className="divide-y divide-rule">
                {closed.filter((t) => match(t.student_id)).map((t) => {
                  const s = everyone.get(t.student_id)!;
                  return (
                    <li key={t.id} className="relative grid grid-cols-[1rem_12rem_10rem_1fr_9rem] items-center gap-3 py-3 text-sm">
                      <span className={`size-2.5 rounded-full ${t.status === 'renewed' ? 'bg-[#3fae6a]' : 'bg-[#e8584f]'}`} />
                      <Link href={href({ task: t.id })} scroll={false} className="font-extrabold truncate after:absolute after:inset-0">@{s.ig_handle}</Link>
                      <span className="text-ink-soft">contract {t.contract_end ? shortDate(t.contract_end, true) : '–'}</span>
                      <span><Badge tone={t.status === 'renewed' ? 'good' : 'bad'}>{RENEWAL_STATUS[t.status]}</Badge> <span className="text-ink-soft">{t.reason}</span></span>
                      <span className="text-right text-ink-soft">closed {shortDate(istDay(t.closed_at!), true)}</span>
                    </li>
                  );
                })}
              </ol>
            )}
          </>
        )}
      </div>

      {openCard && (() => {
        const i = Math.max(0, order.findIndex((c) => c.s.id === openCard.s.id));
        const inList = order.some((c) => c.s.id === openCard.s.id);
        return (
          <RenewalPanel card={openCard} db={db} healthBy={healthBy} today={today}
            prev={inList && i > 0 ? cardHref(order[i - 1]) : null}
            next={inList && i < order.length - 1 ? cardHref(order[i + 1]) : null}
            place={inList ? `${i + 1} of ${order.length}` : ''} close={href({ task: null, student: null })} />
        );
      })()}
    </>
  );
}

type DB = Awaited<ReturnType<typeof teamClient>>['db'];

async function RenewalPanel({ card, db, healthBy, today, prev, next, place, close }: {
  card: Card; db: DB; healthBy: Awaited<ReturnType<typeof followupBase>>['healthBy']; today: string;
  prev: string | null; next: string | null; place: string; close: string;
}) {
  const { s, task } = card;
  const h = healthBy.get(s.id);
  const { data: events } = task
    ? await db.from('task_events').select('id, at, author, status, note').eq('task_id', task.id).order('at', { ascending: false }).order('id', { ascending: false })
    : { data: [] };
  const lastTeam = (events ?? []).find((e) => e.author !== 'system');
  const status = task?.status ?? 'not_started';
  const contractEnd = task?.contract_end ?? s.contract_end;
  return (
    <Panel title={`Renewal: ${status === 'not_started' ? 'Initiate' : 'Follow-up'}`} prev={prev} next={next} place={place} close={close}>
      <p className="flex items-center gap-2 font-extrabold"><Dot h={h?.health} /><Link href={`/students/${s.id}`} className="hover:underline">@{s.ig_handle}</Link>
        <span className="font-normal text-sm text-ink-soft">{s.name}</span></p>
      <Facts health={h} rows={[
        ['Last seen', h?.hb_days === null ? 'not linked' : ago(h?.hb_days)],
        ['Last post', ago(h?.post_days)],
        ['Contract', contractEnd ? `ends ${shortDate(contractEnd, true)}` : '–'],
        ['Last update', lastTeam ? ago(Math.round((Date.parse(today) - Date.parse(istDay(lastTeam.at))) / 864e5)) : 'none yet'],
      ]} />

      <StepForm action={saveRenewal} className="block">
        {task ? <input type="hidden" name="task_id" value={task.id} />
          : <><input type="hidden" name="student_id" value={s.id} /><input type="hidden" name="contract_end" value={contractEnd ?? ''} /></>}
        <SectionHead>Status</SectionHead>
        <div className="flex flex-wrap gap-1.5">
          {Object.entries(RENEWAL_STATUS).map(([v, l]) => (
            <label key={v} className="chip cursor-pointer has-[:checked]:!bg-brand has-[:checked]:!border-brand has-[:checked]:!text-white">
              <input type="radio" name="status" value={v} defaultChecked={v === status} className="sr-only" />{l}
            </label>
          ))}
        </div>
        <SectionHead>Lead note (always visible on the card)</SectionHead>
        <textarea name="lead_note" rows={2} className="field" defaultValue={task?.lead_note ?? ''}
          placeholder="Where does this renewal stand? e.g. wants the 12-month plan, decides Friday" />
        <SectionHead>Log a contact (optional)</SectionHead>
        <select name="channel" className="field mb-2" aria-label="Channel">{CHANNELS.map((c) => <option key={c}>{c}</option>)}</select>
        <textarea name="note" rows={2} className="field" placeholder="e.g. Talked on call, decides after her launch – Lisa" />
        <div className="flex flex-wrap items-center gap-2 mt-3">
          <label className="text-sm text-ink-soft" htmlFor="follow_up">Follow up on (optional)</label>
          <input id="follow_up" type="date" name="follow_up" min={today} className="field !w-auto"
            defaultValue={task?.due_on && task.due_on >= today && status !== 'not_started' ? task.due_on : ''} />
        </div>
        <button className="btn mt-3">Save</button>
      </StepForm>

      {task && OPEN_RENEWAL.includes(task.status) && (
        <StepForm action={snoozeRenewal} className="flex flex-wrap items-center gap-2 border-t border-rule mt-5 pt-4">
          <input type="hidden" name="task_id" value={task.id} />
          <span className="text-sm">Snooze for</span>
          <input type="number" name="days" min={1} max={90} defaultValue={3} className="field !w-20" aria-label="Days" />
          <span className="text-sm">days</span>
          <button className="btn btn-quiet">Snooze</button>
          {task.snoozed_until && task.snoozed_until > today && <span className="text-xs text-ink-soft basis-full">Snoozed until {shortDate(task.snoozed_until)}</span>}
        </StepForm>
      )}

      <SectionHead>History</SectionHead>
      {events?.length ? (
        <ol className="space-y-3 border-l-2 border-rule pl-4">
          {events.map((e) => (
            <li key={e.id} className="relative text-sm">
              <span className="absolute -left-[1.4rem] top-1.5 size-2.5 rounded-full bg-brand" />
              <p className="font-bold">{shortDate(istDay(e.at), true)} <span className="font-normal text-ink-soft">· {e.author === 'system' ? 'automatic' : e.author}</span></p>
              <p className="whitespace-pre-line">{e.note}</p>
            </li>
          ))}
        </ol>
      ) : <p className="text-sm text-ink-soft">No contact yet.</p>}
    </Panel>
  );
}
