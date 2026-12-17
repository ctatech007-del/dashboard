import { teamClient } from '@/lib/supabase';
import { saveSettings } from '@/app/actions';
import { ActionForm } from '@/components/forms';
import { cronToIst } from '@/lib/format';
import { SettingsTabs } from '@/components/settings-tabs';
import { RewardMessages } from '@/components/reward-messages';
import type { RewardMsg } from '@/lib/rewards';

export default async function Settings() {
  const { db } = await teamClient();
  const [{ data: cfg }, { data: msgs }] = await Promise.all([
    db.from('settings').select('*').single(),
    db.from('reward_messages').select('step, enabled, prize, link, message').order('step'),
  ]);
  const scrapeTime = cronToIst(cfg?.scrape_cron ?? '') ?? '06:00';

  return (
    <>
      <SettingsTabs on="general" />
      <section className="card p-5 max-w-3xl">
        <ActionForm action={saveSettings} submit="Save settings">
          <div className="space-y-5">
            <label className="block text-sm">
              <span className="block font-semibold">Google Sheet</span>
              <span className="block text-ink-soft mb-2">
                Paste the Sheet link. Share the Sheet with the service account email as an Editor first.
                It’s overwritten after every scrape, so don’t edit it by hand.
              </span>
              <input name="sheet_id" defaultValue={cfg?.sheet_id ?? ''} placeholder="https://docs.google.com/spreadsheets/d/…" className="field" />
            </label>
            {cfg?.sheet_id && (
              <p className="text-sm !mt-2">
                <a href={`https://docs.google.com/spreadsheets/d/${cfg.sheet_id}`} target="_blank" rel="noreferrer" className="font-bold text-brand hover:underline">Open the Sheet ↗</a>
              </p>
            )}
            <label className="block text-sm">
              <span className="block font-semibold">Alert emails</span>
              <span className="block text-ink-soft mb-2">
                Who gets an email when a scrape fails or profiles can’t be read. Separate with commas.
              </span>
              <input name="alert_emails" defaultValue={(cfg?.alert_emails ?? []).join(', ')}
                placeholder="you@creatortakeoff.com" className="field" />
            </label>
            <RewardMessages auto={cfg?.reward_messages ?? false} defaultText={cfg?.reward_message ?? ''}
              messages={(msgs ?? []) as RewardMsg[]} />
            <label className="block text-sm">
              <span className="block font-semibold">Daily scrape</span>
              <span className="block text-ink-soft mb-2">Time it runs every day, Indian time.</span>
              <input name="scrape_time" type="time" required defaultValue={scrapeTime}
                aria-label="Scrape time (IST)" className="field max-w-32" />
            </label>
          </div>
        </ActionForm>
      </section>
      <p className="text-sm text-ink-soft mt-6 max-w-3xl">
        Team members are invited from the Supabase dashboard (Authentication → Users → Invite). They get an
        email to set their own password; anyone can reset theirs from “Forgot password?” on the sign-in page.
      </p>
    </>
  );
}
