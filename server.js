const express = require('express');
const fs = require('fs');
const path = require('path');

const DEFAULT_PORT = Number(process.env.PORT) || 3000;
const DEFAULT_STATS_PATH = path.join(__dirname, 'stats.json');
const MAX_SESSION_SECONDS = 24 * 60 * 60;
const ranks = [
  ['Iron', 0, 'iron'], ['Copper', 10, 'copper'], ['Bronze', 20, 'bronze'],
  ['Silver', 40, 'silver'], ['Gold', 75, 'gold'], ['Platinum', 125, 'platinum'],
  ['Titanium', 200, 'titanium'], ['Crystal', 300, 'crystal'], ['Pearl', 400, 'pearl'],
  ['Sapphire', 500, 'sapphire'], ['Ruby', 600, 'ruby'], ['Emerald', 750, 'emerald'],
  ['Diamond', 900, 'diamond'], ['Obsidian', 1050, 'obsidian'], ['Jade', 1200, 'jade'],
  ['Amethyst', 1350, 'amethyst'], ['Moonstone', 1500, 'moonstone'],
  ['Meteorite', 1700, 'meteorite'], ['Unobtainium', 2000, 'unobtainium']
].map(([name, minHours, color]) => ({ name, minHours, color }));

function defaultStore() {
  return { version: 2, targetMinutes: 12000, baselineMinutes: 0, baselineSessions: 0, sessions: [] };
}

function isValidDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value));
}

function isValidLocalDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

function normalizeStore(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Data file must contain a JSON object');
  const sessions = Array.isArray(raw.sessions)
    ? raw.sessions.filter(session => session && Number.isInteger(session.durationSeconds) &&
      session.durationSeconds > 0 && session.durationSeconds <= MAX_SESSION_SECONDS &&
      isValidDate(session.startedAt) && isValidDate(session.endedAt))
    : [];
  return {
    version: 2,
    targetMinutes: Number.isFinite(raw.targetMinutes) && raw.targetMinutes > 0
      ? Math.round(raw.targetMinutes)
      : Math.max(1, Math.round((Number(raw.targetHours) || 200) * 60)),
    baselineMinutes: Number.isFinite(raw.baselineMinutes)
      ? Math.max(0, Math.round(raw.baselineMinutes))
      : (sessions.length ? 0 : Math.max(0, Math.round((Number(raw.totalHours) || 0) * 60))),
    baselineSessions: Number.isInteger(raw.baselineSessions)
      ? Math.max(0, raw.baselineSessions)
      : (sessions.length ? 0 : Math.max(0, Number(raw.totalSessions) || 0)),
    sessions
  };
}

function loadStore(statsPath) {
  try {
    return normalizeStore(JSON.parse(fs.readFileSync(statsPath, 'utf8')));
  } catch (error) {
    if (error.code === 'ENOENT') return defaultStore();
    throw error;
  }
}

function persistStore(statsPath, store) {
  fs.mkdirSync(path.dirname(statsPath), { recursive: true });
  const temporaryPath = `${statsPath}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(temporaryPath, `${JSON.stringify(store, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(temporaryPath, statsPath);
  } finally {
    if (fs.existsSync(temporaryPath)) fs.unlinkSync(temporaryPath);
  }
}

function dateKey(date) {
  return date.toISOString().slice(0, 10);
}

function addUtcDays(date, days) {
  const copy = new Date(date);
  copy.setUTCDate(copy.getUTCDate() + days);
  return copy;
}

function calculateStreak(activeDays, today) {
  if (!activeDays.size) return { current: 0, best: 0 };
  const sorted = [...activeDays].sort();
  let best = 1;
  let run = 1;
  for (let index = 1; index < sorted.length; index += 1) {
    const previous = new Date(`${sorted[index - 1]}T00:00:00Z`);
    const current = new Date(`${sorted[index]}T00:00:00Z`);
    run = (current - previous === 86400000) ? run + 1 : 1;
    best = Math.max(best, run);
  }
  const todayKey = dateKey(today);
  const yesterdayKey = dateKey(addUtcDays(today, -1));
  let cursor = activeDays.has(todayKey) ? todayKey : (activeDays.has(yesterdayKey) ? yesterdayKey : null);
  let current = 0;
  while (cursor && activeDays.has(cursor)) {
    current += 1;
    cursor = dateKey(addUtcDays(new Date(`${cursor}T00:00:00Z`), -1));
  }
  return { current, best };
}

function calculateStats(store, now = new Date(), currentLocalDate = dateKey(now)) {
  const sessionSeconds = store.sessions.reduce((sum, session) => sum + session.durationSeconds, 0);
  const totalMinutes = store.baselineMinutes + (sessionSeconds / 60);
  const totalHours = totalMinutes / 60;
  const totalSessions = store.baselineSessions + store.sessions.length;
  const todayKey = isValidLocalDate(currentLocalDate) ? currentLocalDate : dateKey(now);
  const activeDays = new Set(store.sessions.map(session => session.localDate || session.endedAt.slice(0, 10)));
  const sessionsForDay = key => store.sessions.filter(session => (session.localDate || session.endedAt.slice(0, 10)) === key);
  const minutesInWindow = days => {
    const localToday = new Date(`${todayKey}T12:00:00Z`);
    const keys = new Set(Array.from({ length: days }, (_, offset) => dateKey(addUtcDays(localToday, -offset))));
    return store.sessions.reduce((sum, session) => keys.has(session.localDate || session.endedAt.slice(0, 10))
      ? sum + (session.durationSeconds / 60) : sum, 0);
  };
  const todaySessions = sessionsForDay(todayKey);
  const rank = ranks.reduce((current, candidate) => totalHours >= candidate.minHours ? candidate : current, ranks[0]);
  const rankIndex = ranks.findIndex(candidate => candidate.name === rank.name);
  const nextRank = ranks[rankIndex + 1] || null;
  return {
    totalMinutes: Math.round(totalMinutes * 10) / 10,
    totalHours: Math.round(totalHours * 100) / 100,
    totalSessions,
    targetHours: store.targetMinutes / 60,
    targetProgress: Math.min(100, (totalMinutes / store.targetMinutes) * 100),
    today: {
      sessions: todaySessions.length,
      durationMinutes: Math.round(todaySessions.reduce((sum, session) => sum + session.durationSeconds / 60, 0) * 10) / 10
    },
    averages: {
      last7Days: Math.round((minutesInWindow(7) / 7) * 10) / 10,
      last30Days: Math.round((minutesInWindow(30) / 30) * 10) / 10,
      activeDay: activeDays.size ? Math.round((sessionSeconds / 60 / activeDays.size) * 10) / 10 : 0
    },
    streak: calculateStreak(activeDays, new Date(`${todayKey}T12:00:00Z`)),
    rank: {
      ...rank,
      nextName: nextRank?.name || null,
      hoursToNext: nextRank ? Math.max(0, Math.round((nextRank.minHours - totalHours) * 10) / 10) : 0,
      progress: nextRank ? Math.min(100, ((totalHours - rank.minHours) / (nextRank.minHours - rank.minHours)) * 100) : 100
    },
    activityHistory: [...store.sessions].sort((a, b) => Date.parse(b.endedAt) - Date.parse(a.endedAt)).slice(0, 50)
  };
}

function createApp(options = {}) {
  const statsPath = options.statsPath || DEFAULT_STATS_PATH;
  const now = options.now || (() => new Date());
  const app = express();
  app.use(express.json({ limit: '16kb' }));

  app.get(['/api/stats', '/stats'], (req, res, next) => {
    try {
      const today = isValidLocalDate(req.query.localDate) ? req.query.localDate : dateKey(now());
      res.json(calculateStats(loadStore(statsPath), now(), today));
    } catch (error) { next(error); }
  });

  app.post('/api/sessions', (req, res, next) => {
    try {
      const { durationSeconds, startedAt, endedAt, localDate, title = '' } = req.body || {};
      const issues = [];
      if (!Number.isInteger(durationSeconds) || durationSeconds < 1 || durationSeconds > MAX_SESSION_SECONDS) {
        issues.push('durationSeconds must be a whole number between 1 and 86400');
      }
      if (!isValidDate(startedAt)) issues.push('startedAt must be a valid ISO date');
      if (!isValidDate(endedAt)) issues.push('endedAt must be a valid ISO date');
      if (isValidDate(startedAt) && isValidDate(endedAt) && Date.parse(startedAt) > Date.parse(endedAt)) {
        issues.push('startedAt must be before endedAt');
      }
      if (localDate !== undefined && !isValidLocalDate(localDate)) issues.push('localDate must use YYYY-MM-DD');
      if (typeof title !== 'string' || title.trim().length > 80) issues.push('title must be 80 characters or fewer');
      if (issues.length) return res.status(400).json({ error: 'Invalid session', details: issues });
      const store = loadStore(statsPath);
      const session = {
        id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
        title: title.trim(), durationSeconds, startedAt, endedAt,
        localDate: localDate || endedAt.slice(0, 10)
      };
      store.sessions.push(session);
      persistStore(statsPath, store);
      return res.status(201).json({ session, stats: calculateStats(store, now(), session.localDate) });
    } catch (error) { return next(error); }
  });

  app.put('/api/settings/target', (req, res, next) => {
    try {
      const targetHours = Number(req.body?.targetHours);
      if (!Number.isFinite(targetHours) || targetHours <= 0 || targetHours > 10000) {
        return res.status(400).json({ error: 'Target hours must be a number between 0 and 10,000' });
      }
      const store = loadStore(statsPath);
      store.targetMinutes = Math.round(targetHours * 60);
      persistStore(statsPath, store);
      const today = isValidLocalDate(req.body?.localDate) ? req.body.localDate : dateKey(now());
      return res.json(calculateStats(store, now(), today));
    } catch (error) { return next(error); }
  });

  app.use(express.static(path.join(__dirname, 'public')));
  app.use((req, res) => res.status(404).json({ error: 'Not found' }));
  app.use((error, req, res, next) => {
    console.error(error);
    res.status(500).json({ error: 'Noto could not save your data. Please try again.' });
  });
  return app;
}

if (require.main === module) {
  createApp().listen(DEFAULT_PORT, () => console.log(`Noto is running at http://localhost:${DEFAULT_PORT}`));
}

module.exports = { createApp, calculateStats, calculateStreak, loadStore, normalizeStore, persistStore, ranks };
