'use client';

import { useRouter } from 'next/navigation';

/** A table row that opens its link when clicked anywhere. Not a stretched ::after link: Safari ignores
    `position: relative` on a <tr>, so the last row's link would cover the whole page, menu included. */
export function ClickRow({ href, className = '', children }: { href: string; className?: string; children: React.ReactNode }) {
  const router = useRouter();
  return (
    <tr className={`cursor-pointer ${className}`}
      onClick={(e) => { if (!(e.target as Element).closest('a, button')) router.push(href, { scroll: false }); }}>
      {children}
    </tr>
  );
}
