const express = require('express');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT) || 3000;
const DEFAULT_DATA = { version: 1, targetMinutes: 200 * 60, sessions: [] };

const RANKS = [
  ['Iron', 0], ['Copper', 10], ['Bronze', 20], ['Silver', 40],
  ['Gold', 75], ['Platinum', 125], ['Titanium', 200], ['Crystal', 300],
  ['Pearl', 400], ['Sapphire', 500], ['Ruby', 600], ['Emerald', 750],
  ['Diamond', 900], ['Obsidian', 1050], ['Jade', 1200], ['Amethyst', 1350],
  ['Moonstone', 1500], ['Meteorite', 1700], ['Unobtainium', 2000]
].map(([name, minHours]) => ({ name, minHours, color: name.toLowerCase() }));

function dateKey(value, timeZone = 'UTC') {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date(value));
  const part = type => parts.find(item => item.type === type).value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function dayDiff(later, earlier) {
  const a = Date.parse(`${later}T00:00:00Z`);
  const b = Date.parse(`${earlier}T00:00:00Z`);
  return Math.round((a - b) / 86400000);
}

function normalizeData(raw) {
  if (raw && raw.version === 1 && Array.isArray(raw.sessions)) {
    return {
      version: 1,
      targetMinutes: Number.isInteger(raw.targetMinutes) ? raw.targetMinutes : DEFAULT_DATA.targetMinutes,
      sessions: raw.sessions.filter(session =>
        session && typeof session.id === 'string' && Number.isInteger(session.durationSeconds)
      )
    };
  }
  // Preserve the old target when upgrading the original aggregate-only file.
  const targetHours = Number(raw?.targetHours);
  return { ...DEFAULT_DATA, targetMinutes: Number.isFinite(targetHours) ? Math.round(targetHours * 60) : DEFAULT_DATA.targetMinutes };
}

function readData(filePath) {
  try {
    return normalizeData(JSON.parse(fs.readFileSync(filePath, 'utf8')));
  } catch (error) {
    if (error.code === 'ENOENT') return structuredClone(DEFAULT_DATA);
    throw error;
  }
}

function writeData(filePath, data) {
  const tempPath = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tempPath, `${JSON.stringify(data, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tempPath, filePath);
}

function calculateStats(data, now = new Date(), timeZone = 'UTC') {
  const sessions = [...data.sessions].sort((a, b) => Date.parse(b.endedAt) - Date.parse(a.endedAt));
  const totalSeconds = sessions.reduce((sum, session) => sum + session.durationSeconds, 0);
  const totalHours = totalSeconds / 3600;
  const today = dateKey(now, timeZone);
  const byDay = new Map();

  for (const session of sessions) {
    const key = dateKey(session.endedAt, timeZone);
    byDay.set(key, (byDay.get(key) || 0) + session.durationSeconds);
  }

  const averageFor = days => {
    let seconds = 0;
    for (let offset = 0; offset < days; offset += 1) {
      const date = new Date(`${today}T00:00:00Z`);
      date.setUTCDate(date.getUTCDate() - offset);
      seconds += byDay.get(dateKey(date)) || 0;
    }
    return seconds / days / 60;
  };

  const activeDates = [...byDay.keys()].sort().reverse();
  let bestStreak = 0;
  let run = 0;
  let previous = null;
  for (const key of [...activeDates].reverse()) {
    run = previous && dayDiff(key, previous) === 1 ? run + 1 : 1;
    bestStreak = Math.max(bestStreak, run);
    previous = key;
  }

  let currentStreak = 0;
  if (activeDates.length && dayDiff(today, activeDates[0]) <= 1) {
    currentStreak = 1;
    for (let index = 1; index < activeDates.length; index += 1) {
      if (dayDiff(activeDates[index - 1], activeDates[index]) !== 1) break;
      currentStreak += 1;
    }
  }

  const rankIndex = RANKS.reduce((result, rank, index) => totalHours >= rank.minHours ? index : result, 0);
  const rank = RANKS[rankIndex];
  const nextRank = RANKS[rankIndex + 1] || null;
  const rankProgress = nextRank
    ? ((totalHours - rank.minHours) / (nextRank.minHours - rank.minHours)) * 100
    : 100;
  const todaySessions = sessions.filter(session => dateKey(session.endedAt, timeZone) === today);
  const todaySeconds = todaySessions.reduce((sum, session) => sum + session.durationSeconds, 0);

  return {
    totalSeconds,
    totalSessions: sessions.length,
    targetMinutes: data.targetMinutes,
    targetProgress: Math.min(100, (totalSeconds / 60 / data.targetMinutes) * 100),
    today: { sessions: todaySessions.length, durationSeconds: todaySeconds },
    averages: {
      last7DaysMinutes: averageFor(7),
      last30DaysMinutes: averageFor(30),
      activeDayMinutes: activeDates.length ? totalSeconds / activeDates.length / 60 : 0
    },
    streak: { current: currentStreak, best: bestStreak },
    rank: {
      ...rank,
      nextName: nextRank?.name || null,
      hoursToNext: nextRank ? Math.max(0, nextRank.minHours - totalHours) : 0,
      progress: Math.max(0, Math.min(100, rankProgress))
    },
    sessions: sessions.slice(0, 30)
  };
}

function validDate(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function getTimeZone(value) {
  if (typeof value !== 'string' || value.length > 80) return 'UTC';
  try { new Intl.DateTimeFormat('en', { timeZone: value }).format(); return value; }
  catch { return 'UTC'; }
}

function createApp(options = {}) {
  const app = express();
  const filePath = options.statsPath || path.join(__dirname, 'stats.json');
  const publicPath = options.publicPath || path.join(__dirname, 'public');
  const now = options.now || (() => new Date());

  app.use(express.json({ limit: '16kb' }));
  app.use(express.static(publicPath));

  app.get('/api/stats', (req, res, next) => {
    try { res.json(calculateStats(readData(filePath), now(), getTimeZone(req.query.timeZone))); } catch (error) { next(error); }
  });

  app.post('/api/sessions', (req, res, next) => {
    try {
      const { startedAt, endedAt, durationSeconds, label = '' } = req.body || {};
      const cleanLabel = typeof label === 'string' ? label.trim() : '';
      if (!validDate(startedAt) || !validDate(endedAt) || !Number.isInteger(durationSeconds) ||
          durationSeconds < 1 || durationSeconds > 86400 || Date.parse(endedAt) < Date.parse(startedAt) ||
          cleanLabel.length > 80) {
        return res.status(400).json({ error: 'Provide a valid session between 1 second and 24 hours.' });
      }
      const data = readData(filePath);
      const session = {
        id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`,
        startedAt: new Date(startedAt).toISOString(),
        endedAt: new Date(endedAt).toISOString(),
        durationSeconds,
        ...(cleanLabel ? { label: cleanLabel } : {})
      };
      data.sessions.push(session);
      writeData(filePath, data);
      res.status(201).json({ session, stats: calculateStats(data, now(), getTimeZone(req.body.timeZone)) });
    } catch (error) { next(error); }
  });

  app.put('/api/target', (req, res, next) => {
    try {
      const targetHours = Number(req.body?.targetHours);
      if (!Number.isInteger(targetHours) || targetHours < 1 || targetHours > 10000) {
        return res.status(400).json({ error: 'Target must be between 1 and 10,000 hours.' });
      }
      const data = readData(filePath);
      data.targetMinutes = Math.round(targetHours * 60);
      writeData(filePath, data);
      res.json(calculateStats(data, now(), getTimeZone(req.body.timeZone)));
    } catch (error) { next(error); }
  });

  app.use((error, req, res, next) => {
    const status = error.status === 400 ? 400 : 500;
    if (status === 500) console.error(error);
    res.status(status).json({ error: status === 400 ? 'The request contains invalid JSON.' : 'Noto could not save your data. Please try again.' });
  });

  return app;
}

if (require.main === module) {
  createApp().listen(PORT, () => console.log(`Noto is running at http://localhost:${PORT}`));
}

module.exports = { createApp, calculateStats, normalizeData, RANKS };
