const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp, calculateStats, loadStore } = require('../server');

function session(localDate, durationSeconds = 1800, title = '') {
  return {
    id: `session-${localDate}-${durationSeconds}`,
    title,
    durationSeconds,
    startedAt: `${localDate}T09:00:00.000Z`,
    endedAt: `${localDate}T09:30:00.000Z`,
    localDate
  };
}

async function withServer(fn) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'noto-test-'));
  const statsPath = path.join(directory, 'stats.json');
  const now = () => new Date('2026-08-25T23:00:00.000Z');
  const server = createApp({ statsPath, now }).listen(0);
  await new Promise(resolve => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn({ baseUrl, statsPath });
  } finally {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

test('calculates totals, daily averages, streaks, ranks, and activity', () => {
  const store = {
    version: 2,
    targetMinutes: 1200,
    baselineMinutes: 600,
    baselineSessions: 1,
    sessions: [
      session('2026-08-23', 3600),
      session('2026-08-24', 1800),
      session('2026-08-25', 5400, 'Ship the MVP')
    ]
  };
  const stats = calculateStats(store, new Date('2026-08-25T23:00:00Z'), '2026-08-25');
  assert.equal(stats.totalMinutes, 780);
  assert.equal(stats.totalSessions, 4);
  assert.deepEqual(stats.today, { sessions: 1, durationMinutes: 90 });
  assert.deepEqual(stats.streak, { current: 3, best: 3 });
  assert.equal(stats.averages.last7Days, 25.7);
  assert.equal(stats.averages.activeDay, 60);
  assert.equal(stats.rank.name, 'Copper');
  assert.equal(stats.rank.nextName, 'Bronze');
  assert.equal(stats.activityHistory[0].title, 'Ship the MVP');
});

test('persists a valid session and returns refreshed stats', async () => {
  await withServer(async ({ baseUrl, statsPath }) => {
    const response = await fetch(`${baseUrl}/api/sessions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        title: 'Write tests',
        durationSeconds: 125,
        startedAt: '2026-08-25T17:00:00.000Z',
        endedAt: '2026-08-25T17:02:05.000Z',
        localDate: '2026-08-25'
      })
    });
    assert.equal(response.status, 201);
    const payload = await response.json();
    assert.equal(payload.stats.totalSessions, 1);
    assert.equal(payload.stats.today.sessions, 1);
    assert.equal(payload.stats.activityHistory[0].title, 'Write tests');
    assert.equal(loadStore(statsPath).sessions[0].durationSeconds, 125);

    const statsResponse = await fetch(`${baseUrl}/api/stats?localDate=2026-08-25`);
    const persisted = await statsResponse.json();
    assert.equal(persisted.totalSessions, 1);
    assert.equal(persisted.today.durationMinutes, 2.1);
  });
});

test('rejects invalid sessions without modifying persisted data', async () => {
  await withServer(async ({ baseUrl, statsPath }) => {
    const response = await fetch(`${baseUrl}/api/sessions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        title: 'x'.repeat(81),
        durationSeconds: 0,
        startedAt: 'not-a-date',
        endedAt: 'also-not-a-date',
        localDate: '08/25/2026'
      })
    });
    assert.equal(response.status, 400);
    const payload = await response.json();
    assert.equal(payload.error, 'Invalid session');
    assert.ok(payload.details.length >= 4);
    assert.equal(fs.existsSync(statsPath), false);
  });
});

test('rejects calendar dates that only look valid', async () => {
  await withServer(async ({ baseUrl }) => {
    const response = await fetch(`${baseUrl}/api/sessions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        durationSeconds: 60,
        startedAt: '2026-02-28T10:00:00.000Z',
        endedAt: '2026-02-28T10:01:00.000Z',
        localDate: '2026-02-31'
      })
    });
    assert.equal(response.status, 400);
    const payload = await response.json();
    assert.match(payload.details.join(' '), /localDate/);
  });
});

test('validates and atomically persists target updates', async () => {
  await withServer(async ({ baseUrl, statsPath }) => {
    const invalid = await fetch(`${baseUrl}/api/settings/target`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ targetHours: -5 })
    });
    assert.equal(invalid.status, 400);

    const valid = await fetch(`${baseUrl}/api/settings/target`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ targetHours: 42.5, localDate: '2026-08-25' })
    });
    assert.equal(valid.status, 200);
    const payload = await valid.json();
    assert.equal(payload.targetHours, 42.5);
    assert.equal(loadStore(statsPath).targetMinutes, 2550);
    assert.deepEqual(fs.readdirSync(path.dirname(statsPath)).sort(), ['stats.json']);
  });
});

test('migrates the original stats shape without losing historical total time', () => {
  const migrated = calculateStats({
    version: 2,
    targetMinutes: 12000,
    baselineMinutes: 840,
    baselineSessions: 0,
    sessions: []
  }, new Date('2026-08-25T12:00:00Z'), '2026-08-25');
  assert.equal(migrated.totalHours, 14);
  assert.equal(migrated.rank.name, 'Copper');
});
