const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApp } = require('../server');
const { FocusStore } = require('../lib/focus-store');

async function withServer(run) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'noto-api-test-'));
  const file = path.join(directory, 'stats.json');
  fs.writeFileSync(file, JSON.stringify({ version: 1, dailyTargetMinutes: 120, sessions: [], activeSession: null }));
  let now = new Date('2026-07-20T09:00:00-05:00');
  const store = new FocusStore(file, { now: () => new Date(now), id: () => 'api-session' });
  const server = createApp({ store }).listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await run({ base, setNow: (value) => { now = new Date(value); } });
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

async function json(url, options) {
  const response = await fetch(url, options);
  return { status: response.status, body: await response.json() };
}

test('dashboard and timer endpoints complete a focus workflow', async () => {
  await withServer(async ({ base, setNow }) => {
    let response = await json(`${base}/api/dashboard`);
    assert.equal(response.status, 200);
    assert.equal(response.body.totals.sessions, 0);

    response = await json(`${base}/api/timer/start`, { method: 'POST' });
    assert.equal(response.body.timer.status, 'running');
    setNow('2026-07-20T09:25:00-05:00');

    response = await json(`${base}/api/timer/finish`, { method: 'POST' });
    assert.equal(response.status, 200);
    assert.equal(response.body.totals.durationSeconds, 1500);
    assert.equal(response.body.activity[0].sessions, 1);
  });
});

test('API returns visible, actionable validation errors', async () => {
  await withServer(async ({ base }) => {
    let response = await json(`${base}/api/timer/pause`, { method: 'POST' });
    assert.equal(response.status, 409);
    assert.match(response.body.error, /no active focus session/i);

    response = await json(`${base}/api/settings/target`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ minutes: 0 })
    });
    assert.equal(response.status, 422);
    assert.match(response.body.error, /1,440 minutes/i);

    response = await json(`${base}/api/missing`);
    assert.equal(response.status, 404);
  });
});
