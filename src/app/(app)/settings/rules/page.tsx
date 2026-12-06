import Link from 'next/link';
import { teamClient } from '@/lib/supabase';
import { addDays, istToday } from '@/lib/period';
import { dueCounts } from '@/lib/followups-data';
import { RULE_DEFAULTS, RULE_KEYS, type Rules } from '@/lib/followups';
import { saveRules } from '@/app/followup-actions';
import { ActionForm } from '@/components/forms';
import { PageTitle } from '@/components/ui';

export default async function RulesPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { db } = await teamClient();
  const tab = (await searchParams).tab === 'renewals' ? 'renewals' : 'attention';
  const today = istToday();
  const [{ data: cfg }, counts] = await Promise.all([
    db.from('settings').select(RULE_KEYS.join(', ')).single(),
    dueCounts(db, today),
  ]);
  const r: Rules = { ...RULE_DEFAULTS, ...((cfg ?? {}) as Partial<Rules>) };
  // Same window as the Pipeline tab: ending within pipeline_days, or ended up to 30 days ago
  const { count: pipeline } = await db.from('students').select('id', { count: 'exact', head: true }).eq('status', 'active')
    .gte('contract_end', addDays(today, -30)).lte('contract_end', addDays(today, r.pipeline_days));
  const n = (k: keyof Rules) => (
    <input type="number" name={k} min={0} max={730} defaultValue={r[k]} required
      className="field !w-20 !py-1 mx-1.5 text-center font-extrabold inline-block" aria-label={k.replace(/_/g, ' ')} />
  );
  const line = 'leading-10';

  return (
    <>
      <PageTitle title="Needs attention rules" sub={<Link href="/settings" className="underline">← Settings</Link>} />
      <nav className="flex gap-1.5 mb-4">
        <Link href="/settings/rules" aria-current={tab === 'attention' ? 'page' : undefined} className="chip">Needs attention</Link>
        <Link href="/settings/rules?tab=renewals" aria-current={tab === 'renewals' ? 'page' : undefined} className="chip">Renewals</Link>
      </nav>
      <ActionForm action={saveRules} submit="Save changes" className="card p-6 max-w-3xl">
        {tab === 'attention' ? (
          <>
            <h2 className="display text-2xl mb-2">Check-ins</h2>
            <p className={line}>A check-in is created when a student has not been on Heartbeat for {n('checkin_heartbeat_days')} days.</p>
            <p className={line}>A check-in is created when a student has not posted for {n('checkin_post_days')} days.</p>
            <p className={line}>A student turns red (instead of yellow) after {n('red_days')} days without Heartbeat or posts (or when both signals are hit).</p>
            <p className={line}>Days are shown with a strong red background from {n('strong_red_days')} days on.</p>
            <h2 className="display text-2xl mt-6 mb-2">After a contact</h2>
            <p className={line}>When you close a conversation as “Scheduled”, “Check again on” is set to {n('schedule_days')} days later by default.</p>
            <h2 className="display text-2xl mt-6 mb-2">Relapsed</h2>
            <p className={line}>A student counts as “Relapsed” when they slip again within {n('relapse_days')} days after you confirmed them as back on track.</p>
            <p className="text-sm text-ink-soft mt-4 border-t border-rule pt-3">
              <span className="font-extrabold uppercase text-xs tracking-wide mr-2">Today</span>
              <strong className="text-ink tnum">{counts.checkins.overdue + counts.checkins.today}</strong> check-ins due
            </p>
          </>
        ) : (
          <>
            <h2 className="display text-2xl mb-2">Tasks</h2>
            <p className={line}>“Renewal: Initiate” is created {n('renewal_days')} days before the contract ends.</p>
            <p className={line}>The contract is shown with a strong red background when it ends in {n('contract_red_days')} days or less.</p>
            <h2 className="display text-2xl mt-6 mb-2">Pipeline</h2>
            <p className={line}>The pipeline shows contracts that end within the next {n('pipeline_days')} days.</p>
            <p className="text-sm text-ink-soft mt-4 border-t border-rule pt-3">
              <span className="font-extrabold uppercase text-xs tracking-wide mr-2">Today</span>
              <strong className="text-ink tnum">{counts.renewals.overdue + counts.renewals.today}</strong> renewal tasks due
              {pipeline !== null && <> · <strong className="text-ink tnum">{pipeline}</strong> in the pipeline</>}
            </p>
          </>
        )}
      </ActionForm>
    </>
  );
}
