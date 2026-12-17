import test from 'node:test';
import assert from 'node:assert/strict';
import { dotColor, RULE_DEFAULTS, sortRows, type Case, type Row, type Status } from '../src/lib/attention.ts';

const row = (handle: string, status: Status, o: Partial<Row> = {}): Row => ({
  c: { student_id: handle, task_id: 1, status, tab: 'today', due_on: '2026-12-16', since: '2026-12-16', reason: null } as Case,
  handle, color: 'red', hb: 1, post: 1, hbKnown: true, postKnown: true, contract: null, contact: null, ...o,
});
const order = (rows: Row[]) => rows.map((r) => r.handle).join(' ');

test('dot: black only when red and the contract ends within the limit (0–30 days)', () => {
  assert.equal(dotColor('red', 30, RULE_DEFAULTS), 'black');
  assert.equal(dotColor('red', 0, RULE_DEFAULTS), 'black');
  assert.equal(dotColor('red', 31, RULE_DEFAULTS), 'red');
  assert.equal(dotColor('red', -1, RULE_DEFAULTS), 'red', 'already ended');
  assert.equal(dotColor('red', null, RULE_DEFAULTS), 'red');
  assert.equal(dotColor('yellow', 5, RULE_DEFAULTS), 'yellow');
});

test('Today without a chosen column: red and black together first, then status, then most days', () => {
  assert.equal(order(sortRows([
    row('yellow', 'new', { color: 'yellow' }), row('red-follow', 'follow_up'), row('red-new', 'new', { hb: 40 }),
    row('black-new', 'new', { color: 'black', hb: 50 }),
  ], 'today', null)), 'black-new red-new red-follow yellow');
});

test('sorting by a column: never counts as the most days, n/a as the fewest, and it reverses', () => {
  const rows = [row('ten', 'new', { post: 10 }), row('never', 'new', { post: null }), row('na', 'new', { post: null, postKnown: false })];
  assert.equal(order(sortRows(rows, 'today', { key: 'post', dir: 'desc' })), 'never ten na');
  assert.equal(order(sortRows(rows, 'today', { key: 'post', dir: 'asc' })), 'na ten never');
});
