import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import { HubTitle } from '@/components/hub';
import { RenameForm } from './form';

const STATUS: Record<string, { title: string; text: string }> = {
  checking: { title: 'Checking…', text: 'We’re looking up your new handle on Instagram. This takes a minute or two: refresh this page.' },
  approved: { title: 'Done ✓', text: 'Your new handle is saved. All your posts and stamps came with you.' },
  rejected: { title: 'Not changed', text: '' },   // the reason comes from the check, see below
};

/** Why a change didn't go through, naming the handle we looked for so a typo is easy to spot. */
function whyNot(handle: string, detail: string | null) {
  if (detail?.includes('Another student')) return `Another student already uses @${handle} here. If that’s you, message the team on Heartbeat.`;
  if (detail?.includes('couldn’t run')) return `We couldn’t reach Instagram just now. Please try again in a few minutes.`;
  return `We couldn’t find @${handle} on Instagram. Check the spelling (every letter counts) and try again.`;
}

export default async function Rename({ searchParams }: { searchParams: Promise<{ r?: string }> }) {
  const { r } = await searchParams;
  type Info = { status: string; new_handle: string; detail: string | null };
  let info: Info | null = null;
  if (r && /^[0-9a-f-]{36}$/.test(r)) {
    const db = await supabase();
    const { data } = await db.rpc('hub_rename_info', { rid: r });
    info = (data as Info | null) ?? null;
  }
  const s = info ? STATUS[info.status] : null;

  return (
    <>
      <p><Link href="/hub" className="glass inline-flex rounded-full px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-white/30">← Back to leaderboards</Link></p>
      <HubTitle>Changed your handle?</HubTitle>
      <div className="card p-6 mt-6 max-w-md mx-auto">
        {s ? (
          <div role="status">
            <p className="display text-3xl">{s.title}</p>
            <p className="text-sm mt-2">{info!.status === 'rejected' ? whyNot(info!.new_handle, info!.detail) : s.text}</p>
            {info!.status === 'rejected' && (
              <p className="mt-3 text-sm"><Link href="/hub/rename" className="font-bold text-brand underline">Try again</Link></p>
            )}
            <p className="mt-4 text-sm"><Link href="/hub" className="font-bold text-brand underline">Back to the Hub</Link></p>
          </div>
        ) : (
          <>
            <p className="text-sm text-ink-soft mb-4">
              Tell us your old and new Instagram handle. Your posts, rewards and stamps
              move over automatically.
            </p>
            <RenameForm />
          </>
        )}
      </div>
    </>
  );
}
