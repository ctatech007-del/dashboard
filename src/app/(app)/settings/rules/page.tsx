import { teamClient } from '@/lib/supabase';
import { istToday } from '@/lib/period';
import { dueCounts, getRules } from '@/lib/attention-data';
import { RULE_DEFAULTS, type Rules } from '@/lib/attention';
import { saveRules } from '@/app/attention-actions';
import { ActionForm } from '@/components/forms';
import { SettingsTabs } from '@/components/settings-tabs';

export default async function RulesPage() {
  const { db } = await teamClient();
  const [r, due] = await Promise.all([getRules(db), dueCounts(db, istToday())]);
  const n = (k: keyof Rules, label: string) => (
    <input type="number" name={k} min={1} max={730} defaultValue={r[k]} key={r[k]} required aria-label={label}
      className="field !w-20 !py-1 mx-1.5 text-center font-extrabold inline-block" />
  );
  const line = 'leading-10';

  return (
    <>
      <SettingsTabs on="attention" />
      <ActionForm action={saveRules} submit="Save changes" className="card p-6 max-w-3xl">
        <h2 className="display text-2xl mb-2">Limits</h2>
        <p className={line}>A student counts as inactive on Heartbeat after {n('checkin_heartbeat_days', 'Heartbeat limit in days')} days.</p>
        <p className={line}>A student counts as not posting after {n('checkin_post_days', 'Post limit in days')} days.</p>
        <p className={line}>The contract end is shown in red when it ends in {n('contract_red_days', 'Contract limit in days')} days or less.</p>
        <h2 className="display text-2xl mt-6 mb-2">Relapsed</h2>
        <p className={line}>A student counts as “Relapsed” when they slip again within {n('relapse_days', 'Relapse window in days')} days after Back on track.</p>
        <p className="text-sm text-ink-soft mt-4 border-t border-rule pt-3">
          Today: <strong className="text-ink tnum">{due.total}</strong> {due.total === 1 ? 'check-in' : 'check-ins'} due with the saved limits.
          {' '}The standard is {RULE_DEFAULTS.checkin_heartbeat_days}, {RULE_DEFAULTS.checkin_post_days}, {RULE_DEFAULTS.contract_red_days} and {RULE_DEFAULTS.relapse_days} days.
        </p>
      </ActionForm>
    </>
  );
}
