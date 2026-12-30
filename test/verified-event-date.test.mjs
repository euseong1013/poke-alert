import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseVerifiedEventCalendarDate } from '../src/lib/verifiedEventDate.ts';

test('parses a fully labeled Korean schedule date', () => {
  assert.equal(parseVerifiedEventCalendarDate('2027년 1월 3일(일) 오후 1시'), '2027-01-03');
});

test('parses an explicit ISO or dotted date embedded in schedule text', () => {
  assert.equal(parseVerifiedEventCalendarDate('개최일: 2027-02-08 10:00'), '2027-02-08');
  assert.equal(parseVerifiedEventCalendarDate('2027. 2. 8. (월)'), '2027-02-08');
});

test('does not invent a date from partial, malformed, or ambiguous text', () => {
  assert.equal(parseVerifiedEventCalendarDate('2027년 2월'), undefined);
  assert.equal(parseVerifiedEventCalendarDate('2월 8일'), undefined);
  assert.equal(parseVerifiedEventCalendarDate('2027년 2월 30일'), undefined);
  assert.equal(parseVerifiedEventCalendarDate('2027-02-29'), undefined);
  assert.equal(parseVerifiedEventCalendarDate('2027-02.08'), undefined);
  assert.equal(parseVerifiedEventCalendarDate('오후 1시부터 진행'), undefined);
  assert.equal(parseVerifiedEventCalendarDate(null), undefined);
});
