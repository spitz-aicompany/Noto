const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateStats, validateSession, validateTarget } = require('../stats-engine');

const now = new Date('2026-08-24T12:00:00');

test('calculates totals, daily averages, streaks, rank, target, and activity', () => {
  const data = {
    targetHours: 20,
    baselineSeconds: 36000,
    sessions: [
      { id: 'a', durationSeconds: 3600, startedAt: '2026-08-23T09:00:00', endedAt: '2026-08-23T10:00:00', note: 'Plan' },
      { id: 'b', durationSeconds: 1800, startedAt: '2026-08-24T08:00:00', endedAt: '2026-08-24T08:30:00', note: 'Build' },
      { id: 'c', durationSeconds: 1800, startedAt: '2026-08-24T10:00:00', endedAt: '2026-08-24T10:30:00', note: '' }
    ]
  };
  const result = calculateStats(data, now);
  assert.equal(result.totalSeconds, 43200);
  assert.equal(result.totalSessions, 3);
  assert.deepEqual(result.today, { sessions: 2, seconds: 3600 });
  assert.equal(result.averages.last7DaysHours, 0.3);
  assert.equal(result.averages.last30DaysHours, 0.1);
  assert.equal(result.averages.allTimeHours, 1);
  assert.deepEqual(result.streak, { current: 2, best: 2 });
  assert.equal(result.rank.name, 'Copper');
  assert.equal(result.rank.hoursToNext, 8);
  assert.equal(result.targetProgress, 60);
  assert.deepEqual(result.activity.map(session => session.id), ['c', 'b', 'a']);
});

test('keeps a current streak alive when the most recent session was yesterday', () => {
  const result = calculateStats({
    targetHours: 40,
    baselineSeconds: 0,
    sessions: [{ id: 'a', durationSeconds: 60, startedAt: '2026-08-23T10:00:00', endedAt: '2026-08-23T10:01:00' }]
  }, now);
  assert.equal(result.streak.current, 1);
});

test('validates session fields and normalizes valid input', () => {
  assert.match(validateSession({}, now).error, /duration/i);
  assert.match(validateSession({ durationSeconds: 0, startedAt: now, endedAt: now }, now).error, /between/i);
  assert.match(validateSession({ durationSeconds: 1, startedAt: 'bad', endedAt: now }, now).error, /valid/i);
  assert.match(validateSession({ durationSeconds: 1, startedAt: now, endedAt: now, note: 'x'.repeat(81) }, now).error, /80/);
  const valid = validateSession({ durationSeconds: 90, startedAt: '2026-08-24T10:00:00', endedAt: '2026-08-24T10:01:30', note: '  Read  ' }, now);
  assert.equal(valid.ok, true);
  assert.equal(valid.value.note, 'Read');
});

test('validates and rounds target hours', () => {
  assert.equal(validateTarget(0).ok, false);
  assert.equal(validateTarget(10001).ok, false);
  assert.deepEqual(validateTarget(12.26), { ok: true, value: 12.3 });
});
