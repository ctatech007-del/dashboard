'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const MAIN = [
  { href: '/', label: 'Overview', match: (p: string) => p === '/' },
  { href: '/students', label: 'Students', match: (p: string) => p.startsWith('/students') },
  { href: '/attention', label: 'Needs attention', match: (p: string) => p.startsWith('/attention'), badge: 'attention' },
  { href: '/renewals', label: 'Renewals', match: (p: string) => p.startsWith('/renewals'), badge: 'renewals' },
  { href: '/leaderboard', label: 'Leaderboard', match: (p: string) => p.startsWith('/leaderboard') },
  { href: '/viral', label: 'Viral Reels', match: (p: string) => p.startsWith('/viral') },
];
// Not for daily use: below the divider, as the client asked
const TOOLS = [
  { href: '/troubleshooting', label: 'Troubleshooting', match: (p: string) => p.startsWith('/troubleshooting') },
  { href: '/rewards', label: 'Rewards', match: (p: string) => p.startsWith('/rewards') },
  { href: '/roster', label: 'Roster', match: (p: string) => p.startsWith('/roster') },
  { href: '/settings', label: 'Settings', match: (p: string) => p.startsWith('/settings') },
];

/** Sidebar on desktop, a scrolling row on phones. */
export function NavLinks({ attention, renewals }: { attention: number; renewals: number }) {
  const path = usePathname();
  const item = (i: (typeof MAIN)[number] | (typeof TOOLS)[number]) => {
    const active = i.match(path);
    return (
      <Link
        key={i.href}
        href={i.href}
        aria-current={active ? 'page' : undefined}
        className={`flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm font-bold whitespace-nowrap ${
          active ? 'bg-brand text-white shadow' : 'text-white/85 hover:bg-white/10 hover:text-white'}`}
      >
        {i.label}
        {'badge' in i && (i.badge === 'renewals' ? renewals : attention) > 0 && (
          <span className={`tnum text-xs rounded-full px-1.5 min-w-5 text-center ${active ? 'bg-white text-brand' : 'bg-[#e8584f] text-white'}`}>
            {i.badge === 'renewals' ? renewals : attention}
          </span>
        )}
      </Link>
    );
  };
  return (
    <nav aria-label="Main" className="flex md:flex-col gap-1 overflow-x-auto md:overflow-visible">
      {MAIN.map(item)}
      <hr className="hidden md:block border-white/15 my-3" />
      {TOOLS.map(item)}
      <a href="/hub" target="_blank" rel="noreferrer"
        className="rounded-lg px-3 py-2 text-sm font-bold whitespace-nowrap text-[#f2c45a] hover:bg-white/10">Student Hub ↗</a>
    </nav>
  );
}
