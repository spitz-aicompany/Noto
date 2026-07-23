const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { afterEach, describe, test } = require('node:test');
const {
  JsonStore,
  calculateStats,
  createApp,
  normalizeStore,
  validateSession
} = require('../server');

const servers = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))));
});

function session(id, date, durationSeconds = 1800, label = '') {
  const endedAt = new Date(date);
  const startedAt = new Date(endedAt.getTime() - durationSeconds * 1000);
  return {
    id,
    label,
    durationSeconds,
    startedAt: startedAt.toISOString(),
    endedAt: endedAt.toISOString()
  };
}

function createMemoryStore(initial = {}) {
  let data = normalizeStore(initial);
  return {
    read() {
      return structuredClone(data);
    },
    write(next) {
      data = normalizeStore(next);
      return structuredClone(data);
    }
  };
}

async function startTestServer(store, now) {
  const server = createApp({ store, now }).listen(0);
  servers.push(server);
  await new Promise((resolve) => server.once('listening', resolve));
  return `http://127.0.0.1:${server.address().port}`;
}

describe('focus calculations', () => {
  test('calculates totals, period averages, streaks, ranks, and history from sessions', () => {
    const now = new Date('2026-07-23T12:00:00-05:00');
    const store = {
      version: 1,
      targetHours: 20,
      legacyTotalSeconds: 9 * 3600,
      sessions: [
        session('one', '2026-07-21T10:30:00-05:00', 3600, 'Research'),
        session('two', '2026-07-22T10:30:00-05:00', 7200, 'Draft'),
        session('three', '2026-07-23T10:30:00-05:00', 1800, 'Review')
      ]
    };

    const stats = calculateStats(store, now);

    assert.equal(stats.totalSessions, 3);
    assert.equal(stats.totalSeconds, 45_000);
    assert.equal(stats.totalHours, 12.5);
    assert.deepEqual(stats.today, { sessions: 1, durationSeconds: 1800 });
    assert.deepEqual(stats.streak, { current: 3, best: 3 });
    assert.equal(stats.rank.name, 'Copper');
    assert.equal(stats.rank.next.name, 'Bronze');
    assert.equal(stats.rank.next.hoursRemaining, 7.5);
    assert.equal(stats.averages.last7Days, 0.5);
    assert.equal(stats.averages.last30Days, 0.12);
    assert.equal(stats.averages.allTime, 1.17);
    assert.equal(stats.targetProgress, 62.5);
    assert.equal(stats.activity.length, 14);
    assert.equal(stats.recentSessions[0].label, 'Review');
  });

  test('current streak remains active when the latest session was yesterday', () => {
    const stats = calculateStats({
      sessions: [
        session('one', '2026-07-20T12:00:00-05:00'),
        session('two', '2026-07-21T12:00:00-05:00'),
        session('three', '2026-07-22T12:00:00-05:00')
      ]
    }, new Date('2026-07-23T12:00:00-05:00'));

    assert.deepEqual(stats.streak, { current: 3, best: 3 });
  });

  test('an old run contributes to best streak but not current streak', () => {
    const stats = calculateStats({
      sessions: [
        session('one', '2026-07-10T12:00:00-05:00'),
        session('two', '2026-07-11T12:00:00-05:00')
      ]
    }, new Date('2026-07-23T12:00:00-05:00'));

    assert.deepEqual(stats.streak, { current: 0, best: 2 });
  });
});

describe('input validation', () => {
  test('rejects invalid session fields', () => {
    const result = validateSession({
      label: 'x'.repeat(81),
      durationSeconds: 0,
      startedAt: 'not-a-date',
      endedAt: 'also-not-a-date'
    });

    assert.deepEqual(Object.keys(result.errors).sort(), ['durationSeconds', 'endedAt', 'label', 'startedAt']);
  });

  test('accepts and normalizes a valid session', () => {
    const result = validateSession({
      label: '  Deep work  ',
      durationSeconds: 65,
      startedAt: '2026-07-23T14:00:00.000Z',
      endedAt: '2026-07-23T14:01:05.000Z'
    });

    assert.deepEqual(result.errors, {});
    assert.equal(result.value.label, 'Deep work');
    assert.equal(result.value.durationSeconds, 65);
    assert.match(result.value.id, /^[\da-f-]{36}$/);
  });
});

describe('JSON persistence', () => {
  test('round-trips normalized focus data without leaving temporary files', () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'noto-test-'));
    const filePath = path.join(directory, 'stats.json');
    const store = new JsonStore(filePath);
    const data = {
      targetHours: 50,
      legacyTotalSeconds: 3600,
      sessions: [session('one', '2026-07-23T12:00:00-05:00', 90)]
    };

    store.write(data);

    assert.deepEqual(store.read(), normalizeStore(data));
    assert.deepEqual(fs.readdirSync(directory), ['stats.json']);
    fs.rmSync(directory, { recursive: true, force: true });
  });
});

describe('API', () => {
  test('persists a completed session and returns updated calculated stats', async () => {
    const store = createMemoryStore({ targetHours: 10 });
    const now = () => new Date('2026-07-23T12:00:00-05:00');
    const baseUrl = await startTestServer(store, now);

    const response = await fetch(`${baseUrl}/api/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        label: 'Test the dashboard',
        durationSeconds: 75,
        startedAt: '2026-07-23T16:58:45.000Z',
        endedAt: '2026-07-23T17:00:00.000Z'
      })
    });
    const payload = await response.json();

    assert.equal(response.status, 201);
    assert.equal(payload.session.label, 'Test the dashboard');
    assert.equal(payload.stats.totalSessions, 1);
    assert.deepEqual(payload.stats.today, { sessions: 1, durationSeconds: 75 });

    const statsResponse = await fetch(`${baseUrl}/api/stats`);
    const stats = await statsResponse.json();
    assert.equal(stats.totalSessions, 1);
    assert.equal(stats.recentSessions[0].durationSeconds, 75);
  });

  test('returns visible field errors for invalid sessions and settings', async () => {
    const baseUrl = await startTestServer(createMemoryStore(), () => new Date());
    const sessionResponse = await fetch(`${baseUrl}/api/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ durationSeconds: -2 })
    });
    const sessionPayload = await sessionResponse.json();
    assert.equal(sessionResponse.status, 400);
    assert.ok(sessionPayload.fields.durationSeconds);

    const targetResponse = await fetch(`${baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetHours: 0 })
    });
    const targetPayload = await targetResponse.json();
    assert.equal(targetResponse.status, 400);
    assert.ok(targetPayload.fields.targetHours);
  });

  test('updates the persisted target', async () => {
    const store = createMemoryStore({ targetHours: 20 });
    const baseUrl = await startTestServer(store, () => new Date('2026-07-23T12:00:00-05:00'));
    const response = await fetch(`${baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetHours: 250 })
    });
    const payload = await response.json();

    assert.equal(response.status, 200);
    assert.equal(payload.targetHours, 250);
    assert.equal(store.read().targetHours, 250);
  });
});
