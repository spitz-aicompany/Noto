const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp, calculateStats } = require('../server');

function fixture() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'noto-test-'));
  const statsPath = path.join(directory, 'stats.json');
  fs.writeFileSync(statsPath, JSON.stringify({ version: 1, targetMinutes: 600, sessions: [] }));
  const app = createApp({ statsPath, now: () => new Date('2026-07-20T12:00:00Z') });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, statsPath, close: () => server.close() };
}

test('session endpoint persists a valid session and updates totals', async t => {
  const app = fixture();
  t.after(app.close);
  const response = await fetch(`${app.base}/api/sessions`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ startedAt: '2026-07-20T10:00:00Z', endedAt: '2026-07-20T10:25:00Z', durationSeconds: 1500, label: 'Write tests' })
  });
  assert.equal(response.status, 201);
  const body = await response.json();
  assert.equal(body.stats.totalSessions, 1);
  assert.equal(body.stats.today.durationSeconds, 1500);
  assert.equal(JSON.parse(fs.readFileSync(app.statsPath)).sessions[0].label, 'Write tests');
});

test('invalid sessions are rejected without changing storage', async t => {
  const app = fixture();
  t.after(app.close);
  const response = await fetch(`${app.base}/api/sessions`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ startedAt: 'nope', endedAt: '2026-07-20T10:00:00Z', durationSeconds: -3 })
  });
  assert.equal(response.status, 400);
  assert.equal(JSON.parse(fs.readFileSync(app.statsPath)).sessions.length, 0);
});

test('malformed JSON receives a useful client error', async t => {
  const app = fixture();
  t.after(app.close);
  const response = await fetch(`${app.base}/api/sessions`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{broken'
  });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, 'The request contains invalid JSON.');
});

test('target endpoint validates and persists target hours', async t => {
  const app = fixture();
  t.after(app.close);
  const invalid = await fetch(`${app.base}/api/target`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: '{"targetHours":0}' });
  assert.equal(invalid.status, 400);
  const fractional = await fetch(`${app.base}/api/target`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: '{"targetHours":1.5}' });
  assert.equal(fractional.status, 400);
  const valid = await fetch(`${app.base}/api/target`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: '{"targetHours":42}' });
  assert.equal(valid.status, 200);
  assert.equal(JSON.parse(fs.readFileSync(app.statsPath)).targetMinutes, 2520);
});

test('today follows the user time zone near a UTC date boundary', () => {
  const data = { version: 1, targetMinutes: 1200, sessions: [{
    id: 'local-day', startedAt: '2026-07-20T23:45:00Z', endedAt: '2026-07-21T00:15:00Z', durationSeconds: 1800
  }] };
  const chicago = calculateStats(data, new Date('2026-07-21T01:00:00Z'), 'America/Chicago');
  assert.equal(chicago.today.sessions, 1);
  assert.equal(chicago.streak.current, 1);
});

test('derived stats calculate averages, streaks, rank, and target progress', () => {
  const sessions = ['2026-07-17', '2026-07-18', '2026-07-19', '2026-07-20'].map((date, index) => ({
    id: String(index), startedAt: `${date}T09:00:00Z`, endedAt: `${date}T10:00:00Z`, durationSeconds: index === 3 ? 72000 : 3600
  }));
  const stats = calculateStats({ version: 1, targetMinutes: 1440, sessions }, new Date('2026-07-20T12:00:00Z'));
  assert.equal(stats.totalSeconds, 82800);
  assert.equal(stats.streak.current, 4);
  assert.equal(stats.streak.best, 4);
  assert.equal(stats.rank.name, 'Bronze');
  assert.equal(Math.round(stats.averages.last7DaysMinutes), 197);
  assert.equal(Math.round(stats.targetProgress), 96);
});

test('stats endpoint returns a stable empty-state schema', async t => {
  const app = fixture();
  t.after(app.close);
  const response = await fetch(`${app.base}/api/stats`);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body.streak, { current: 0, best: 0 });
  assert.equal(body.rank.name, 'Iron');
  assert.deepEqual(body.sessions, []);
});
