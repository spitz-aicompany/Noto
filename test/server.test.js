const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../server');

async function withServer(run) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'noto-test-'));
  const statsPath = path.join(directory, 'stats.json');
  fs.writeFileSync(statsPath, JSON.stringify({ version: 1, targetHours: 40, baselineSeconds: 0, sessions: [] }));
  const fixedNow = new Date('2026-08-24T12:00:00Z');
  const server = createApp({ statsPath, now: () => fixedNow }).listen(0);
  await new Promise(resolve => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try { await run({ baseUrl, statsPath }); }
  finally {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

test('session API rejects invalid input and atomically persists valid sessions', () => withServer(async ({ baseUrl, statsPath }) => {
  const invalid = await fetch(`${baseUrl}/api/sessions`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ durationSeconds: 0 })
  });
  assert.equal(invalid.status, 400);
  assert.match((await invalid.json()).error, /between/i);
  const valid = await fetch(`${baseUrl}/api/sessions`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ durationSeconds: 90, startedAt: '2026-08-24T11:58:30Z', endedAt: '2026-08-24T12:00:00Z', note: 'Test focus' })
  });
  assert.equal(valid.status, 201);
  const body = await valid.json();
  assert.equal(body.stats.totalSessions, 1);
  assert.equal(body.stats.today.seconds, 90);
  const persisted = JSON.parse(fs.readFileSync(statsPath, 'utf8'));
  assert.equal(persisted.sessions.length, 1);
  assert.equal(persisted.sessions[0].note, 'Test focus');
}));

test('target API validates input and persists the target', () => withServer(async ({ baseUrl, statsPath }) => {
  const invalid = await fetch(`${baseUrl}/api/target`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ targetHours: -1 })
  });
  assert.equal(invalid.status, 400);
  const valid = await fetch(`${baseUrl}/api/target`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ targetHours: 75.5 })
  });
  assert.equal(valid.status, 200);
  assert.equal((await valid.json()).targetHours, 75.5);
  assert.equal(JSON.parse(fs.readFileSync(statsPath, 'utf8')).targetHours, 75.5);
}));

test('API returns a visible, client-safe error for malformed JSON', () => withServer(async ({ baseUrl }) => {
  const response = await fetch(`${baseUrl}/api/sessions`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{broken'
  });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, 'Request body must be valid JSON.');
}));
