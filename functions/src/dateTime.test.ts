import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLocalDateTime } from './dateTime.js';

const iso = (v: unknown, z?: unknown) => {
  const ms = parseLocalDateTime(v, z);
  return ms === null ? null : new Date(ms).toISOString();
};

test('wall-clock times are read in the event time zone', () => {
  assert.equal(iso('2026-12-25T23:59', 'Asia/Kolkata (IST)'), '2026-12-25T18:29:00.000Z');
  assert.equal(iso('2026-07-01T12:00', 'America/New_York'), '2026-07-01T16:00:00.000Z');
  assert.equal(iso('2026-12-25T23:59', 'not a zone'), '2026-12-25T18:29:00.000Z');
});

test('times with an offset are kept, and missing ones mean no limit', () => {
  assert.equal(iso('2026-12-25T10:00:00.000Z', 'Asia/Kolkata (IST)'), '2026-12-25T10:00:00.000Z');
  assert.equal(iso('', 'Asia/Kolkata (IST)'), null);
  assert.equal(iso(undefined), null);
  assert.equal(iso('soon'), null);
});
