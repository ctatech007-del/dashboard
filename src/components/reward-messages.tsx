'use client';

import { useRef, useState } from 'react';
import { REWARD_STEPS } from '@/lib/stamps';
import { messageStatus, preview, type RewardMsg } from '@/lib/rewards';

type Row = RewardMsg & { key: number };
const TOKENS = ['{first_name}', '{post}', '{prize}', '{claim}'];
const STATUS_TONE = { Active: 'text-good', 'Link missing': 'text-bad', Off: 'text-ink-soft' } as const;

function Switch({ name, checked, onChange, label }: { name?: string; checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="inline-flex items-center gap-2.5 cursor-pointer font-semibold">
      <input type="checkbox" name={name} checked={checked} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span aria-hidden className="relative h-6 w-10 rounded-full bg-rule transition-colors peer-checked:bg-good peer-focus-visible:ring-2 peer-focus-visible:ring-brand
        after:absolute after:left-0.5 after:top-0.5 after:size-5 after:rounded-full after:bg-white after:transition-transform peer-checked:after:translate-x-4" />
      {label}
    </label>
  );
}

/** Text box with buttons that insert {first_name}, {post}, {prize} or {claim} where the cursor is. */
function MessageBox({ value, onChange, placeholder, extra }: {
  value: string; onChange: (v: string) => void; placeholder?: string; extra?: React.ReactNode;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const insert = (t: string) => {
    const el = ref.current;
    const at = el ? el.selectionStart : value.length, to = el ? el.selectionEnd : value.length;
    onChange(value.slice(0, at) + t + value.slice(to));
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(at + t.length, at + t.length); });
  };
  return (
    <>
      <textarea ref={ref} rows={7} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="field" />
      <div className="flex flex-wrap items-center gap-1.5 mt-2 text-xs">
        <span className="text-ink-soft">Insert:</span>
        {TOKENS.map((t) => (
          <button key={t} type="button" onClick={() => insert(t)} className="rounded-md border border-rule px-2 py-0.5 font-mono hover:border-brand">{t}</button>
        ))}
        {extra}
      </div>
    </>
  );
}

export function RewardMessages({ auto, defaultText, messages }: { auto: boolean; defaultText: string; messages: RewardMsg[] }) {
  const [on, setOn] = useState(auto);
  const [def, setDef] = useState(defaultText);
  const [rows, setRows] = useState<Row[]>(() => [...messages].sort((a, b) => a.step - b.step).map((m, key) => ({ ...m, key })));
  const [open, setOpen] = useState<number | null>(null);
  const used = new Set(rows.map((r) => r.step));
  const patch = (key: number, p: Partial<RewardMsg>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)));
  const add = () => {
    const step = REWARD_STEPS.find((s) => !used.has(s));
    if (step === undefined) return;
    const key = Math.max(0, ...rows.map((r) => r.key)) + 1;
    setRows((rs) => [...rs, { key, step, enabled: true, prize: '', link: '', message: null }].sort((a, b) => a.step - b.step));
    setOpen(key);
  };

  return (
    <fieldset className="text-sm rounded-lg border border-rule p-4 space-y-4">
      <legend className="px-1 font-semibold">Reward messages on Heartbeat</legend>
      <p className="text-ink-soft">
        The rewards shown in the Student Hub are fixed and currently sit at post {REWARD_STEPS.slice(0, -1).join(', ')} and {REWARD_STEPS.at(-1)}.
      </p>
      <Switch name="reward_messages" checked={on} onChange={setOn} label="Send messages automatically" />
      <p className="-mt-2 text-xs text-ink-soft">Only for rewards reached after it’s switched on. Rewards reached while it’s off are sent by hand from the Rewards page.</p>

      <details className="rounded-lg border border-rule">
        <summary className="cursor-pointer px-4 py-3 font-semibold">Default message</summary>
        <div className="px-4 pb-4">
          <MessageBox value={def} onChange={setDef} />
          <input type="hidden" name="reward_message" value={def} />
        </div>
      </details>

      <div className="flex items-center justify-between">
        <span className="font-semibold">Messages</span>
        {used.size < REWARD_STEPS.length && (
          <button type="button" onClick={add} className="btn btn-quiet !py-1 text-xs">+ Add message</button>
        )}
      </div>
      <input type="hidden" name="reward_rows" value={JSON.stringify(rows.map((r) => ({ step: r.step, enabled: r.enabled, prize: r.prize, link: r.link, message: r.message })))} />
      {!rows.length && <p className="text-ink-soft">No messages yet. Rewards without a message aren’t sent automatically.</p>}
      <ul className="space-y-2">
        {rows.map((r) => {
          const status = messageStatus(r, def);
          const isOpen = open === r.key;
          return (
            <li key={r.key} className={`rounded-lg border ${isOpen ? 'border-brand' : 'border-rule'}`}>
              <button type="button" onClick={() => setOpen(isOpen ? null : r.key)} aria-expanded={isOpen}
                className={`w-full grid grid-cols-[4.5rem_1fr_auto_6.5rem_1rem] items-center gap-3 px-4 py-3 text-left ${r.enabled ? '' : 'opacity-60'}`}>
                <span className="font-bold tnum">Post {r.step}</span>
                <span className={`truncate ${r.prize ? '' : 'text-ink-soft'}`}>{r.prize || 'No prize name'}</span>
                <span className="text-ink-soft hidden sm:inline">{r.message === null ? 'Default message' : 'Own message'}</span>
                <span className={`font-bold ${STATUS_TONE[status]}`}>{status}</span>
                <span aria-hidden className="text-ink-soft text-xs">{isOpen ? '▲' : '▼'}</span>
              </button>
              {isOpen && (
                <div className="px-4 pb-4 space-y-3 border-t border-rule pt-3">
                  <Switch checked={r.enabled} onChange={(v) => patch(r.key, { enabled: v })} label={r.enabled ? 'Message is on' : 'Message is off'} />
                  <div className="grid gap-3 sm:grid-cols-[8rem_1fr_2fr]">
                    <label className="block">
                      <span className="block text-ink-soft mb-1">Post number</span>
                      <select value={r.step} onChange={(e) => patch(r.key, { step: Number(e.target.value) })} className="field">
                        {REWARD_STEPS.filter((s) => s === r.step || !used.has(s)).map((s) => <option key={s} value={s}>Post {s}</option>)}
                      </select>
                    </label>
                    <label className="block">
                      <span className="block text-ink-soft mb-1">Prize</span>
                      <input value={r.prize ?? ''} onChange={(e) => patch(r.key, { prize: e.target.value })} className="field" />
                    </label>
                    <label className="block">
                      <span className="block text-ink-soft mb-1">Prize link</span>
                      <input type="url" value={r.link ?? ''} onChange={(e) => patch(r.key, { link: e.target.value })} placeholder="https://…" className="field" />
                    </label>
                  </div>
                  <div>
                    <span className="block font-semibold mb-1">Message</span>
                    <MessageBox
                      value={r.message ?? ''}
                      onChange={(v) => patch(r.key, { message: v })}
                      placeholder="Uses the default message. Type here to write its own."
                      extra={r.message !== null && (
                        <button type="button" onClick={() => patch(r.key, { message: null })}
                          className="rounded-md border border-rule px-2 py-0.5 font-mono hover:border-brand">Use default message</button>
                      )}
                    />
                  </div>
                  <div>
                    <span className="block text-ink-soft mb-1">Preview</span>
                    <p className="rounded-lg bg-brand-soft px-4 py-3 whitespace-pre-line">
                      {(preview(r.message ?? def, r.step, r.prize) || '–').split('{claim}').flatMap((part, i) => i === 0 ? [part] : [
                        r.link?.trim()
                          ? <a key={i} href={r.link.trim()} target="_blank" rel="noreferrer" className="font-semibold text-brand underline">Click here to claim it</a>
                          : <span key={i} className="text-bad" title="Add a prize link">Click here to claim it (no link yet)</span>,
                        part,
                      ])}
                    </p>
                  </div>
                  <button type="button" onClick={() => { setRows((rs) => rs.filter((x) => x.key !== r.key)); setOpen(null); }}
                    className="text-brand font-bold text-sm hover:underline">Remove</button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-ink-soft">
        Sent as a direct message from the account that created the Heartbeat API key, within 3 hours of the daily
        update that counts the reward. A message with <code>{'{claim}'}</code> waits until it has a prize link.
        Rewards that can’t go out wait on the Rewards page with the reason. Remember to save.
      </p>
    </fieldset>
  );
}
