import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dmy, monthLabel, parseDay, parseMonth } from '../src/lib/format.ts';

test('roster dates: DD.MM.YYYY as the team types them, plus the CSV formats', () => {
  assert.equal(parseDay('04.12.2026'), '2026-12-04');
  assert.equal(parseDay('4/12/2026'), '2026-12-04');
  assert.equal(parseDay('2026-12-04'), '2026-12-04');
  assert.equal(parseDay('2026/12/4'), '2026-12-04');
  assert.equal(parseDay('31.02.2026'), null);
  assert.equal(parseDay('tomorrow'), null);
  assert.equal(dmy('2026-12-04'), '04.12.2026');
});

test('intake months', () => {
  assert.equal(parseMonth('Dec 2026'), '2026-12-01');
  assert.equal(parseMonth('january 2027'), '2027-01-01');
  assert.equal(parseMonth('12.2026'), '2026-12-01');
  assert.equal(parseMonth('2026-12'), '2026-12-01');
  assert.equal(parseMonth('15.12.2026'), '2026-12-01');
  assert.equal(parseMonth('Dez 2026'), null);
  assert.equal(monthLabel('2026-12-01'), 'Dec 2026');
});
