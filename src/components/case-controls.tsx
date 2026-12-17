'use client';

import { useState, useTransition } from 'react';
import { moveCase, saveNote, undoMove, undoNote } from '@/app/attention-actions';
import { statusStyle } from '@/components/attention';
import { useToast } from '@/components/undo-toast';
import {
  AUTOMATIC, BACK_REASONS, CHANNELS, LOST_REASONS, MOVES, SCHEDULE_DAYS, STATUS, STATUS_GROUPS, shortDate, type Status,
} from '@/lib/attention';

const plus = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const OPTION = 'rounded-full px-3 py-1 text-xs font-bold hover:brightness-95';

/** The status picker: all nine in order, only the allowed next steps can be picked. Picking saves at once. */
export function StatusPicker({ taskId, handle, status, due, today }: {
  taskId: number; handle: string; status: Status; due: string; today: string;
}) {
  const [open, setOpen] = useState(false);
  const [ask, setAsk] = useState<Status | null>(null);
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  const toast = useToast();

  const go = (to: Status, reason: string | null = null, day: string | null = null) => start(async () => {
    setError('');
    const res = await moveCase(taskId, to, reason, day);
    if (res.error) { setError(res.error); return; }
    setAsk(null);
    toast(`@${handle}: ${STATUS[to]}${day ? ` · ${shortDate(day)}` : ''}`, () => undoMove(res.id!));
  });
  const pick = (to: Status) => {
    setOpen(false);
    if (to === 'scheduled' || to === 'back' || to === 'lost') setAsk(to);
    else go(to);
  };
  const question = ask ?? (status === 'scheduled' ? 'scheduled' : null);   // the date can always be changed

  return (
    <div className="relative" onKeyDown={(e) => { if (e.key === 'Escape' && (open || ask)) { e.stopPropagation(); setOpen(false); setAsk(null); } }}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} disabled={pending}
        className="field flex items-center justify-between gap-2 text-left disabled:opacity-60">
        <span style={statusStyle(status)} className="rounded-full px-2.5 py-0.5 text-xs font-bold">
          {STATUS[status]}{status === 'scheduled' && ` · ${shortDate(due)}`}
        </span>
        <span className="text-ink-soft" aria-hidden>{pending ? 'Saving…' : '▾'}</span>
      </button>
      {open && (
        <div className="absolute inset-x-0 z-10 mt-1 card p-2 shadow-xl">
          {STATUS_GROUPS.map(([group, list]) => (
            <div key={group} className="py-1">
              <p className="px-2 text-[0.65rem] font-extrabold uppercase tracking-wide text-ink-soft">{group}</p>
              {list.map((s) => {
                const can = MOVES[status].includes(s);
                const why = can ? undefined : s === status ? 'Current status' : AUTOMATIC[s] ?? `Not a next step from ${STATUS[status]}`;
                return (
                  <button key={s} type="button" disabled={!can} title={why} onClick={() => pick(s)}
                    className="flex w-full items-center justify-between rounded-lg px-2 py-1 enabled:hover:bg-paper disabled:opacity-40">
                    <span style={statusStyle(s)} className="rounded-full px-2.5 py-0.5 text-xs font-bold">{STATUS[s]}</span>
                    {s === status ? <span className="text-xs text-ink-soft">now</span>
                      : !can && AUTOMATIC[s] && <span className="text-xs text-ink-soft">automatic</span>}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
      {question && !open && (
        <div className="flex flex-wrap items-center gap-2 mt-3">
          <span className="text-sm font-bold">{question === 'scheduled' ? 'Back in' : question === 'back' ? 'How?' : 'Why?'}</span>
          {question === 'scheduled' ? (
            <>
              {SCHEDULE_DAYS.map((n) => (
                <button key={n} type="button" disabled={pending} title={shortDate(plus(today, n))} style={statusStyle('scheduled')}
                  className={OPTION} onClick={() => go('scheduled', null, plus(today, n))}>{n} d</button>
              ))}
              <input type="date" min={plus(today, 1)} key={due} defaultValue={status === 'scheduled' ? due : ''} disabled={pending}
                className="field !w-auto !py-1 text-sm" aria-label="Come back on"
                onBlur={(e) => { const v = e.target.value; if (v > today && v !== due) go('scheduled', null, v); }}
                onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
            </>
          ) : Object.entries(question === 'back' ? BACK_REASONS : LOST_REASONS).map(([v, label]) => (
            <button key={v} type="button" disabled={pending} style={statusStyle(question)} className={OPTION} onClick={() => go(question, v)}>{label}</button>
          ))}
          {ask && <button type="button" onClick={() => setAsk(null)} className="text-xs text-ink-soft underline">Cancel</button>}
        </div>
      )}
      {error && <p role="alert" className="text-sm text-bad mt-2">{error}</p>}
    </div>
  );
}

export function NoteForm({ studentId, handle }: { studentId: string; handle: string }) {
  const [channel, setChannel] = useState<string>(CHANNELS[0]);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  const toast = useToast();
  const save = () => start(async () => {
    const res = await saveNote(studentId, channel, text);
    setError(res.error ?? '');
    if (res.error) return;
    setText('');
    toast(`Note saved for @${handle}`, () => undoNote(res.id!));
  });
  return (
    <div className="space-y-2">
      <select value={channel} onChange={(e) => setChannel(e.target.value)} className="field !w-auto" aria-label="Channel">
        {CHANNELS.map((c) => <option key={c}>{c}</option>)}
      </select>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={2000} placeholder="Write a note…" className="field" aria-label="Note" />
      <div className="flex items-center gap-3">
        <button type="button" onClick={save} disabled={pending || !text.trim()} className="btn">{pending ? 'Saving…' : 'Save note'}</button>
        {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      </div>
    </div>
  );
}
