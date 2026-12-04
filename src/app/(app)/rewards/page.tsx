import Link from 'next/link';
import { teamClient } from '@/lib/supabase';
import { day } from '@/lib/format';
import { REASON, type Reason, type RewardMsg, rewardText } from '@/lib/rewards';
import { markRewardSent } from '@/app/actions';
import { Empty, PageTitle, StudentCell } from '@/components/ui';

type Row = {
  student_id: string; step: number; reached_at: string; sent_at: string | null; sent_by: string | null;
  note: string | null; held_reason: Reason | null; send_error: string | null;
  students: { name: string; ig_handle: string; email: string | null; heartbeat_user_id: string | null; status: string };
};

function Badge({ tone, children, title }: { tone: 'bad' | 'soft' | 'good'; children: React.ReactNode; title?: string }) {
  const c = { bad: 'bg-bad-soft text-bad', soft: 'bg-paper text-ink-soft', good: 'bg-good-soft text-good' }[tone];
  return <span title={title} className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${c}`}>{children}</span>;
}

export default async function Rewards({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const { db } = await teamClient();
  const show = (await searchParams).show === 'sent' ? 'sent' : 'due';
  const q = db.from('rewards')
    .select('student_id, step, reached_at, sent_at, sent_by, note, held_reason, send_error, students!inner(name, ig_handle, email, heartbeat_user_id, status)');
  const [{ data }, { count: due }, { data: cfg }, { data: msgRows }] = await Promise.all([
    show === 'due'
      ? q.is('sent_at', null).eq('students.status', 'active').order('reached_at')
      : q.not('sent_at', 'is', null).order('sent_at', { ascending: false }).limit(300),
    db.from('rewards').select('step, students!inner(status)', { count: 'exact', head: true })
      .is('sent_at', null).eq('students.status', 'active'),
    db.from('settings').select('reward_messages, reward_message, reward_messages_since').maybeSingle(),
    db.from('reward_messages').select('step, enabled, prize, link, message'),
  ]);
  const rows = (data ?? []) as unknown as Row[];
  const msgs = new Map(((msgRows ?? []) as RewardMsg[]).map((m) => [m.step, m]));
  // Rewards reached while sending was off are never sent automatically (only those since it was switched on, plus 3 days).
  const since = cfg?.reward_messages_since ? Date.parse(cfg.reward_messages_since) - 3 * 864e5 : Infinity;

  // Why a reward is still waiting, right now
  const reasonNow = (r: Row): Reason => {
    if (r.held_reason === 'failed') return 'failed';
    if (!cfg?.reward_messages || Date.parse(r.reached_at) < since) return 'auto_off';
    if (!rewardText(msgs.get(r.step), cfg.reward_message ?? '')) return 'no_message';
    if (!r.students.heartbeat_user_id) return 'no_heartbeat';
    return 'pending';
  };
  // What happened to a sent one: the reason it waited, or "Worked" when it went out automatically first time
  const happened = (r: Row) => {
    if (r.held_reason) return <Badge tone="bad" title={r.send_error ?? undefined}>{REASON[r.held_reason].label}</Badge>;
    return r.sent_by === 'Heartbeat (automatic)' ? <Badge tone="good">Worked</Badge> : <Badge tone="soft">Sent by hand</Badge>;
  };

  return (
    <>
      <PageTitle title="Rewards" sub="100 Post Challenge rewards: who reached a step and still needs their message on Heartbeat.">
        <nav className="flex gap-1">
          <Link href="/rewards" aria-current={show === 'due' ? 'page' : undefined} className="chip">To send ({due ?? 0})</Link>
          <Link href="/rewards?show=sent" aria-current={show === 'sent' ? 'page' : undefined} className="chip">Sent</Link>
        </nav>
      </PageTitle>
      {!rows.length ? (
        <Empty title={show === 'due' ? 'Nothing to send' : 'Nothing sent yet'}>
          Rewards appear here the day a student’s post count reaches 10, 15, 30, 35, 50, 55, 70, 75, 90 or 100.
        </Empty>
      ) : (
        <div className="card overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Student</th><th>Reward</th><th>Reached</th><th>{show === 'due' ? 'Why it’s here' : 'What happened'}</th>
                <th>Heartbeat e-mail</th><th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const reason = show === 'due' ? reasonNow(r) : null;
                const manual = show === 'sent' && r.sent_by !== 'Heartbeat (automatic)';
                return (
                  <tr key={`${r.student_id}-${r.step}`}>
                    <td><StudentCell id={r.student_id} handle={r.students.ig_handle} name={r.students.name} /></td>
                    <td><span className={`inline-flex items-center gap-1.5 font-extrabold whitespace-nowrap ${r.step === 100 ? 'text-brand' : ''}`}><span aria-hidden>{r.step === 100 ? '🏆' : '🎁'}</span>{r.step} posts</span></td>
                    <td className="text-ink-soft whitespace-nowrap">{day(r.reached_at)}</td>
                    <td>
                      {reason
                        ? <Badge tone={REASON[reason].tone} title={reason === 'failed' ? r.send_error ?? undefined : undefined}>{REASON[reason].label}</Badge>
                        : happened(r)}
                      {show === 'sent' && r.note && <span className="block text-xs text-ink-soft mt-1">{r.note}</span>}
                    </td>
                    <td className="text-ink-soft max-w-[13rem] truncate" title={r.students.email ?? undefined}>{r.students.email ?? "–"}</td>
                    <td>
                      <form action={markRewardSent} className="flex items-center gap-2 justify-end">
                        <input type="hidden" name="student_id" value={r.student_id} />
                        <input type="hidden" name="step" value={r.step} />
                        {show === 'due' ? (
                          <>
                            <input type="hidden" name="reason" value={reason!} />
                            <input name="note" placeholder="Note (optional)" className="field !w-32 !py-1 text-xs" aria-label="Note" />
                            <button className="btn !py-1.5 text-xs whitespace-nowrap">Mark as sent</button>
                          </>
                        ) : manual ? (
                          <>
                            <span className="text-xs text-ink-soft whitespace-nowrap" title={r.sent_by ?? undefined}>{day(r.sent_at)}</span>
                            <button name="undo" value="1" className="btn btn-quiet !py-1.5 text-xs">Undo</button>
                          </>
                        ) : null}
                      </form>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-ink-soft mt-3">
        Automatic reward messages on Heartbeat are {cfg?.reward_messages ? 'on' : 'off'}.
        Turn them {cfg?.reward_messages ? 'off' : 'on'} in <Link href="/settings" className="underline">Settings</Link>.
      </p>
    </>
  );
}
