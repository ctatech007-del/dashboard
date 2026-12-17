import Link from 'next/link';

/** The switch at the top of both Settings pages. */
export function SettingsTabs({ on }: { on: 'general' | 'attention' }) {
  return (
    <>
      <h1 className="display text-4xl mb-4">Settings</h1>
      <nav aria-label="Settings" className="flex gap-1.5 mb-6">
        <Link href="/settings" aria-current={on === 'general' ? 'page' : undefined} className="chip">General</Link>
        <Link href="/settings/rules" aria-current={on === 'attention' ? 'page' : undefined} className="chip">Needs attention</Link>
      </nav>
    </>
  );
}
