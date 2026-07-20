const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { FocusStore } = require('../lib/focus-store');

function fixture(initial = { version: 1, dailyTargetMinutes: 120, sessions: [], activeSession: null }) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'noto-test-'));
  const file = path.join(directory, 'stats.json');
  fs.writeFileSync(file, JSON.stringify(initial));
  let now = new Date('2026-07-18T10:00:00-05:00');
  let id = 0;
  const store = new FocusStore(file, { now: () => new Date(now), id: () => `session-${++id}` });
  return {
    store,
    file,
    setNow(value) { now = new Date(value); },
    cleanup() { fs.rmSync(directory, { recursive: true, force: true }); }
  };
}

test('timer supports start, pause, resume, finish, and durable persistence', (t) => {
  const context = fixture();
  t.after(context.cleanup);

  assert.equal(context.store.start().timer.status, 'running');
  context.setNow('2026-07-18T10:10:00-05:00');
  assert.equal(context.store.pause().timer.elapsedSeconds, 600);
  context.setNow('2026-07-18T10:40:00-05:00');
  assert.equal(context.store.resume().timer.status, 'running');
  context.setNow('2026-07-18T11:00:00-05:00');

  const result = context.store.finish();
  assert.equal(result.timer, null);
  assert.equal(result.totals.sessions, 1);
  assert.equal(result.totals.durationSeconds, 1800);
  assert.equal(result.today.durationSeconds, 1800);

  const reloaded = new FocusStore(context.file, { now: () => new Date('2026-07-18T11:00:00-05:00') });
  assert.equal(reloaded.summary().totals.durationSeconds, 1800);
  assert.equal(fs.readdirSync(path.dirname(context.file)).filter((name) => name.endsWith('.tmp')).length, 0);
});

test('cancel discards an active session and invalid transitions are rejected', (t) => {
  const context = fixture();
  t.after(context.cleanup);

  assert.throws(() => context.store.pause(), /no active focus session/i);
  context.store.start();
  context.setNow('2026-07-18T10:05:00-05:00');
  const result = context.store.cancel();
  assert.equal(result.timer, null);
  assert.equal(result.totals.sessions, 0);
});

test('derived metrics calculate rolling averages, streaks, rank, target, and history', (t) => {
  const context = fixture({
    version: 1,
    dailyTargetMinutes: 60,
    activeSession: null,
    sessions: [
      { id: 'a', startedAt: '2026-07-16T09:00:00-05:00', endedAt: '2026-07-16T10:00:00-05:00', durationSeconds: 3600 },
      { id: 'b', startedAt: '2026-07-17T09:00:00-05:00', endedAt: '2026-07-17T11:00:00-05:00', durationSeconds: 7200 },
      { id: 'c', startedAt: '2026-07-18T09:00:00-05:00', endedAt: '2026-07-18T10:00:00-05:00', durationSeconds: 3600 },
      { id: 'd', startedAt: '2026-07-18T10:00:00-05:00', endedAt: '2026-07-18T16:00:00-05:00', durationSeconds: 21600 }
    ]
  });
  t.after(context.cleanup);

  const result = context.store.summary();
  assert.deepEqual(result.streak, { current: 3, best: 3 });
  assert.equal(result.totals.sessions, 4);
  assert.equal(result.totals.durationSeconds, 36000);
  assert.equal(result.today.sessions, 2);
  assert.equal(result.averages.last7DaysSeconds, 5143);
  assert.equal(result.averages.last30DaysSeconds, 1200);
  assert.equal(result.averages.allTimeSeconds, 12000);
  assert.equal(result.rank.name, 'Copper');
  assert.equal(result.target.progressPercent, 100);
  assert.equal(result.activity.length, 3);
  assert.equal(result.activity[0].date, '2026-07-18');
});

test('daily target validation accepts only whole minutes in range', (t) => {
  const context = fixture();
  t.after(context.cleanup);

  assert.equal(context.store.updateTarget(90).target.minutes, 90);
  for (const invalid of [0, 1441, 2.5, 'abc', null]) {
    assert.throws(() => context.store.updateTarget(invalid), /whole number/i);
  }
});
