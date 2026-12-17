'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { deleteStudent, updateRoster, type RosterField } from '@/app/actions';
import { dmy, monthLabel, STATUS_LABEL } from '@/lib/format';

export interface RosterStudent {
  id: string; name: string; ig_handle: string; email: string | null; intake_month: string | null;
  start_date: string; contract_end: string | null; contract_months: number | null; status: string;
}

const COLS: { key: RosterField; label: string; w: string }[] = [
  { key: 'name', label: 'Name', w: 'w-[15%]' },
  { key: 'ig_handle', label: 'IG Handle', w: 'w-[15%]' },
  { key: 'email', label: 'Heartbeat E-mail', w: 'w-[16%]' },
  { key: 'intake_month', label: 'Intake', w: 'w-[10%]' },
  { key: 'start_date', label: 'Join date', w: 'w-[10%]' },
  { key: 'contract_end', label: 'Contract ends', w: 'w-[11%]' },
  { key: 'contract_months', label: 'Contract length', w: 'w-[11%]' },
  { key: 'status', label: 'Status', w: 'w-[12%]' },
];
const STATUS_TONE: Record<string, string> = { active: 'text-good', left: 'text-ink-soft', refunded: 'text-bad', removed: 'text-ink-soft', paused: 'text-amber' };
const FILTERS = [
  { key: 'active', label: 'Active', match: (s: string) => s === 'active' || s === 'paused' },
  { key: 'left', label: 'Former', match: (s: string) => s === 'left' },
  { key: 'refunded', label: 'Refund', match: (s: string) => s === 'refunded' },
  { key: 'removed', label: 'Removed', match: (s: string) => s === 'removed' },
  { key: 'all', label: 'All', match: () => true },
];
// Dragging one value down several rows makes no sense for these (they must be unique per student)
const NO_FILL: RosterField[] = ['name', 'ig_handle', 'email'];

/** How a cell reads, and what the edit box starts with. */
function shown(s: RosterStudent, k: RosterField): string {
  switch (k) {
    case 'ig_handle': return `@${s.ig_handle}`;
    case 'intake_month': return monthLabel(s.intake_month);
    case 'start_date': return dmy(s.start_date);
    case 'contract_end': return dmy(s.contract_end);
    case 'contract_months': return s.contract_months?.toString() ?? '';
    case 'status': return STATUS_LABEL[s.status] ?? s.status;
    default: return (s[k] as string | null) ?? '';
  }
}
/** The value in the shape the database stores, for showing an edit straight away. */
function stored(k: RosterField, v: string): unknown {
  const t = v.trim();
  if (k === 'ig_handle') return t.replace(/^@/, '').toLowerCase();
  if (k === 'email') return t.toLowerCase() || null;
  if (k === 'contract_months') return t ? Number(t) : null;
  if (k === 'start_date' || k === 'contract_end') {
    const m = t.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
    return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : t || null;
  }
  return t;
}

type Cell = { id: string; col: number };

export function RosterGrid({ students, initialQuery = '', initialFilter = 'active' }: {
  students: RosterStudent[]; initialQuery?: string; initialFilter?: string;
}) {
  const [rows, setRows] = useState(students);
  useEffect(() => setRows(students), [students]);
  const [filter, setFilter] = useState(initialFilter);
  const [q, setQ] = useState(initialQuery);
  const [sel, setSel] = useState<Cell | null>(null);
  const [edit, setEdit] = useState<{ cell: Cell; value: string } | null>(null);
  const [fill, setFill] = useState<{ from: Cell; to: string } | null>(null);
  const [msg, setMsg] = useState<{ error?: string; message?: string } | null>(null);
  const [pending, start] = useTransition();
  const [doomed, setDoomed] = useState<RosterStudent | null>(null);   // asked to delete, not confirmed yet
  const tableRef = useRef<HTMLTableElement>(null);

  const list = useMemo(() => {
    const f = FILTERS.find((x) => x.key === filter) ?? FILTERS[0];
    const needle = q.trim().toLowerCase().replace(/^@/, '');
    return rows.filter((s) => f.match(s.status) && (!needle
      || [s.name, s.ig_handle, s.email ?? ''].some((v) => v.toLowerCase().includes(needle))));
  }, [rows, filter, q]);
  const ids = list.map((s) => s.id);

  /** Save edits: shown at once, put back if the server says no. */
  const save = (changes: { id: string; field: RosterField; value: string }[]) => {
    if (!changes.length) return;
    const before = rows;
    setRows((rs) => rs.map((s) => {
      const mine = changes.filter((c) => c.id === s.id);
      return mine.length ? mine.reduce((acc, c) => ({ ...acc, [c.field]: stored(c.field, c.value) }), s) : s;
    }));
    start(async () => {
      const res = await updateRoster(changes);
      setMsg(res ?? null);
      if (res?.error) setRows(before);
    });
  };

  const remove = (s: RosterStudent) => start(async () => {
    const res = await deleteStudent(s.id);
    setDoomed(null);
    setMsg(res?.error ? res : { message: `Deleted @${s.ig_handle}.` });
    if (!res?.error) setRows((rs) => rs.filter((x) => x.id !== s.id));
  });

  const commit = (moveDown = false) => {
    if (!edit) return;
    const s = rows.find((x) => x.id === edit.cell.id);
    const k = COLS[edit.cell.col].key;
    if (s && edit.value.trim() !== shown(s, k).trim()) save([{ id: s.id, field: k, value: edit.value }]);
    setEdit(null);
    if (moveDown) {
      const i = ids.indexOf(edit.cell.id);
      if (i >= 0 && i < ids.length - 1) setSel({ id: ids[i + 1], col: edit.cell.col });
    }
    tableRef.current?.focus({ preventScroll: true });
  };
  const startEdit = (cell: Cell, value?: string) => {
    const s = rows.find((x) => x.id === cell.id);
    if (!s || COLS[cell.col].key === 'status') return;
    setSel(cell);
    setEdit({ cell, value: value ?? shown(s, COLS[cell.col].key) });
  };

  // Keyboard: arrows move, Enter/F2 or typing edits, like a spreadsheet
  const onKey = (e: React.KeyboardEvent) => {
    if (edit || !sel) return;
    const r = ids.indexOf(sel.id);
    const move = (dr: number, dc: number) => {
      const nr = Math.min(ids.length - 1, Math.max(0, r + dr)), nc = Math.min(COLS.length - 1, Math.max(0, sel.col + dc));
      if (ids[nr]) setSel({ id: ids[nr], col: nc });
      e.preventDefault();
    };
    if (e.key === 'ArrowDown') move(1, 0);
    else if (e.key === 'ArrowUp') move(-1, 0);
    else if (e.key === 'ArrowRight' || (e.key === 'Tab' && !e.shiftKey)) move(0, 1);
    else if (e.key === 'ArrowLeft' || (e.key === 'Tab' && e.shiftKey)) move(0, -1);
    else if (e.key === 'Enter' || e.key === 'F2') { startEdit(sel); e.preventDefault(); }
    else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey) { startEdit(sel, e.key); e.preventDefault(); }
  };

  // Drag the corner of a selected cell down (or up) to copy its value into those rows
  useEffect(() => {
    if (!fill) return;
    const up = () => {
      const a = ids.indexOf(fill.from.id), b = ids.indexOf(fill.to);
      const src = rows.find((x) => x.id === fill.from.id);
      const k = COLS[fill.from.col].key;
      if (src && a >= 0 && b >= 0 && a !== b) {
        const value = shown(src, k);
        const span = ids.slice(Math.min(a, b), Math.max(a, b) + 1).filter((id) => id !== src.id);
        save(span.map((id) => ({ id, field: k, value })));
      }
      setFill(null);
    };
    window.addEventListener('mouseup', up);
    return () => window.removeEventListener('mouseup', up);
  });
  const inFill = (id: string, col: number) => {
    if (!fill || fill.from.col !== col) return false;
    const a = ids.indexOf(fill.from.id), b = ids.indexOf(fill.to), i = ids.indexOf(id);
    return i >= Math.min(a, b) && i <= Math.max(a, b);
  };

  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <h2 className="display text-2xl">Students ({list.length})</h2>
        <div className="flex flex-wrap items-center gap-2">
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search student"
            aria-label="Search student" className="field !w-56 !py-1.5" />
          <nav className="flex flex-wrap gap-1">
            {FILTERS.map((f) => (
              <button key={f.key} type="button" onClick={() => setFilter(f.key)} aria-current={filter === f.key ? 'page' : undefined} className="chip">{f.label}</button>
            ))}
          </nav>
        </div>
      </div>
      <p className="text-xs text-ink-soft mb-2 min-h-4" role="status">
        {pending ? 'Saving…' : msg?.error ? <span className="text-flag">{msg.error}</span> : msg?.message
          ?? 'Double-click a cell to change it (Enter saves, Esc cancels). Drag the corner of a selected cell to copy it to other rows.'}
      </p>
      <div className="card overflow-x-auto">
        <table ref={tableRef} tabIndex={0} onKeyDown={onKey} className={`table table-fixed min-w-[960px] select-none outline-none ${fill ? 'cursor-ns-resize' : ''}`}>
          <thead>
            <tr>{COLS.map((c) => <th key={c.key} className={`${c.w} !whitespace-normal`}>{c.label}</th>)}<th className="w-[7%]"><span className="sr-only">Delete</span></th></tr>
          </thead>
          <tbody>
            {list.map((s) => (
              <tr key={s.id} className="group">
                {COLS.map((c, col) => {
                  const cell = { id: s.id, col };
                  const selected = sel?.id === s.id && sel.col === col;
                  const editing = edit?.cell.id === s.id && edit.cell.col === col;
                  return (
                    <td key={c.key}
                      onMouseDown={() => { if (!editing) { if (edit) commit(); setSel(cell); } }}
                      onMouseEnter={() => fill && setFill({ ...fill, to: s.id })}
                      onDoubleClick={() => startEdit(cell)}
                      className={`relative !py-1.5 truncate ${selected ? 'outline-2 -outline-offset-2 outline-brand' : ''} ${inFill(s.id, col) ? 'bg-brand-soft' : ''}`}>
                      {c.key === 'status' ? (
                        <select value={s.status} aria-label={`Status of ${s.name}`}
                          onChange={(e) => save([{ id: s.id, field: 'status', value: e.target.value }])}
                          className={`w-full bg-transparent font-bold cursor-pointer ${STATUS_TONE[s.status] ?? ''}`}>
                          {Object.entries(STATUS_LABEL).filter(([k]) => k !== 'paused' || s.status === 'paused')
                            .map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                        </select>
                      ) : editing ? (
                        <input autoFocus value={edit.value} aria-label={`${c.label} of ${s.name}`}
                          type={c.key === 'contract_months' ? 'number' : 'text'}
                          placeholder={c.key === 'start_date' || c.key === 'contract_end' ? 'DD.MM.YYYY' : c.key === 'intake_month' ? 'Jan 2027' : undefined}
                          onChange={(e) => setEdit({ cell, value: e.target.value })}
                          onBlur={() => commit()}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') { e.preventDefault(); commit(true); }
                            if (e.key === 'Escape') { setEdit(null); tableRef.current?.focus({ preventScroll: true }); }
                          }}
                          className="field !py-0.5 !px-1.5 select-text" />
                      ) : c.key === 'name' ? (
                        <span className="inline-flex items-center gap-1.5 max-w-full">
                          <span className="truncate">{s.name}</span>
                          <Link href={`/students/${s.id}`} title="Open student page" onMouseDown={(e) => e.stopPropagation()}
                            className="opacity-0 group-hover:opacity-100 text-ink-soft hover:text-brand text-xs">↗</Link>
                        </span>
                      ) : (
                        <span className={c.key === 'ig_handle' ? 'underline underline-offset-4 decoration-rule' : ''} title={shown(s, c.key)}>
                          {shown(s, c.key) || <span className="text-ink-soft">–</span>}
                        </span>
                      )}
                      {selected && !editing && !NO_FILL.includes(c.key) && (
                        <span aria-hidden title="Drag to copy into other rows"
                          onMouseDown={(e) => { e.stopPropagation(); e.preventDefault(); setFill({ from: cell, to: s.id }); }}
                          className="absolute right-0 bottom-0 size-2.5 bg-brand cursor-ns-resize" />
                      )}
                    </td>
                  );
                })}
                <td className="!py-1.5 text-right">
                  <button type="button" onClick={() => setDoomed(s)} aria-label={`Delete ${s.name}`}
                    className="text-xs font-bold text-ink-soft hover:text-bad">Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!list.length && <p className="p-6 text-center text-ink-soft text-sm">No students match.</p>}
      </div>
      {doomed && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/50 p-4" onKeyDown={(e) => { if (e.key === 'Escape') setDoomed(null); }}>
          <div role="alertdialog" aria-modal="true" aria-labelledby="delete-title" className="card p-6 max-w-md">
            <h3 id="delete-title" className="display text-2xl">Delete {doomed.name} for good?</h3>
            <p className="text-sm mt-3">
              This removes @{doomed.ig_handle} with all posts, follower numbers, stamps, rewards and notes, here and on the Hub.
              It can’t be undone.
            </p>
            <p className="text-sm text-ink-soft mt-2">To keep their numbers, set the status to Former, Refund or Removed instead.</p>
            <div className="flex justify-end gap-2 mt-5">
              <button type="button" autoFocus onClick={() => setDoomed(null)} className="btn btn-quiet">Cancel</button>
              <button type="button" disabled={pending} onClick={() => remove(doomed)} className="btn !bg-bad">{pending ? 'Deleting…' : 'Delete for good'}</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
