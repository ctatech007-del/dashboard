'use client';

import { createContext, useCallback, useContext, useRef, useState } from 'react';

type Undo = () => Promise<{ error?: string }>;
const Ctx = createContext<(text: string, undo?: Undo) => void>(() => {});
export const useToast = () => useContext(Ctx);

/** A message at the bottom with Undo, for 8 seconds. Lives above the panel, so it survives closing it. */
export function ToastArea({ children }: { children: React.ReactNode }) {
  const [toast, setToast] = useState<{ text: string; undo?: Undo } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const show = useCallback((text: string, undo?: Undo) => {
    clearTimeout(timer.current);
    setToast({ text, undo });
    timer.current = setTimeout(() => setToast(null), 8000);
  }, []);
  const undo = async () => {
    const u = toast?.undo;
    setToast(null);
    const res = await u?.();
    show(res?.error ?? 'Undone.');
  };
  return (
    <Ctx.Provider value={show}>
      {children}
      <div role="status" className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50">
        {toast && (
          <p className="flex items-center gap-4 rounded-full bg-ink text-white text-sm px-5 py-2.5 shadow-2xl">
            {toast.text}
            {toast.undo && <button type="button" onClick={undo} className="font-extrabold text-[#f2c45a] hover:underline">Undo</button>}
            <button type="button" onClick={() => setToast(null)} aria-label="Dismiss" className="text-white/70 hover:text-white">×</button>
          </p>
        )}
      </div>
    </Ctx.Provider>
  );
}
