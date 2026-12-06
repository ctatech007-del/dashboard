'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/** Keyboard for the task panel: Esc closes, ↑/↓ moves through the list (not while typing). */
export function PanelKeys({ prev, next, close }: { prev: string | null; next: string | null; close: string }) {
  const router = useRouter();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.closest('input, textarea, select');
      if (e.key === 'Escape') router.push(close, { scroll: false });
      else if (!typing && e.key === 'ArrowUp' && prev) { e.preventDefault(); router.push(prev, { scroll: false }); }
      else if (!typing && e.key === 'ArrowDown' && next) { e.preventDefault(); router.push(next, { scroll: false }); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [router, prev, next, close]);
  return null;
}
