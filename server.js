const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');

const DEFAULT_PORT = 3000;
const DEFAULT_STATS_PATH = path.join(__dirname, 'stats.json');
const MAX_SESSION_SECONDS = 24 * 60 * 60;

const RANKS = [
  { name: 'Iron', minHours: 0, color: 'iron' },
  { name: 'Copper', minHours: 10, color: 'copper' },
  { name: 'Bronze', minHours: 20, color: 'bronze' },
  { name: 'Silver', minHours: 40, color: 'silver' },
  { name: 'Gold', minHours: 75, color: 'gold' },
  { name: 'Platinum', minHours: 125, color: 'platinum' },
  { name: 'Titanium', minHours: 200, color: 'titanium' },
  { name: 'Crystal', minHours: 300, color: 'crystal' },
  { name: 'Pearl', minHours: 400, color: 'pearl' },
  { name: 'Sapphire', minHours: 500, color: 'sapphire' },
  { name: 'Ruby', minHours: 600, color: 'ruby' },
  { name: 'Emerald', minHours: 750, color: 'emerald' },
  { name: 'Diamond', minHours: 900, color: 'diamond' },
  { name: 'Obsidian', minHours: 1050, color: 'obsidian' },
  { name: 'Jade', minHours: 1200, color: 'jade' },
  { name: 'Amethyst', minHours: 1350, color: 'amethyst' },
  { name: 'Moonstone', minHours: 1500, color: 'moonstone' },
  { name: 'Meteorite', minHours: 1700, color: 'meteorite' },
  { name: 'Unobtainium', minHours: 2000, color: 'unobtainium' }
];

function localDateKey(value) {
  const date = new Date(value);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function dateFromKey(key) {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day);
}

function addDays(date, amount) {
  const result = new Date(date);
  result.setHours(12, 0, 0, 0);
  result.setDate(result.getDate() + amount);
  return result;
}

function dayDifference(leftKey, rightKey) {
  return Math.round((dateFromKey(rightKey) - dateFromKey(leftKey)) / 86_400_000);
}

function roundHours(seconds) {
  return Number((seconds / 3600).toFixed(2));
}

function normalizeStore(raw = {}) {
  const legacySeconds = Number.isFinite(raw.legacyTotalSeconds)
    ? Math.max(0, Math.round(raw.legacyTotalSeconds))
    : Number.isFinite(raw.totalHours)
      ? Math.max(0, Math.round(raw.totalHours * 3600))
      : 0;

  const targetHours = Number.isFinite(raw.targetHours)
    ? raw.targetHours
    : 200;

  const sessions = Array.isArray(raw.sessions)
    ? raw.sessions.filter((session) => (
      session
      && typeof session.id === 'string'
      && Number.isInteger(session.durationSeconds)
      && session.durationSeconds > 0
      && session.durationSeconds <= MAX_SESSION_SECONDS
      && !Number.isNaN(Date.parse(session.startedAt))
      && !Number.isNaN(Date.parse(session.endedAt))
      && Date.parse(session.endedAt) >= Date.parse(session.startedAt)
    )).map((session) => ({
      id: session.id,
      label: typeof session.label === 'string' ? session.label.slice(0, 80) : '',
      durationSeconds: session.durationSeconds,
      startedAt: new Date(session.startedAt).toISOString(),
      endedAt: new Date(session.endedAt).toISOString()
    }))
    : [];

  return {
    version: 1,
    targetHours: Math.min(10_000, Math.max(1, targetHours)),
    legacyTotalSeconds: legacySeconds,
    sessions
  };
}

function calculateStreaks(dayKeys, now) {
  const keys = [...new Set(dayKeys)].sort();
  if (keys.length === 0) return { current: 0, best: 0 };

  let best = 1;
  let run = 1;
  for (let index = 1; index < keys.length; index += 1) {
    if (dayDifference(keys[index - 1], keys[index]) === 1) {
      run += 1;
      best = Math.max(best, run);
    } else {
      run = 1;
    }
  }

  const latest = keys.at(-1);
  const today = localDateKey(now);
  const yesterday = localDateKey(addDays(now, -1));
  if (latest !== today && latest !== yesterday) {
    return { current: 0, best };
  }

  let current = 1;
  for (let index = keys.length - 1; index > 0; index -= 1) {
    if (dayDifference(keys[index - 1], keys[index]) !== 1) break;
    current += 1;
  }

  return { current, best };
}

function calculateStats(store, now = new Date()) {
  const data = normalizeStore(store);
  const todayKey = localDateKey(now);
  const grouped = new Map();

  for (const session of data.sessions) {
    const key = localDateKey(session.endedAt);
    const day = grouped.get(key) || { sessions: 0, durationSeconds: 0 };
    day.sessions += 1;
    day.durationSeconds += session.durationSeconds;
    grouped.set(key, day);
  }

  const sessionSeconds = data.sessions.reduce((sum, session) => sum + session.durationSeconds, 0);
  const totalSeconds = data.legacyTotalSeconds + sessionSeconds;
  const exactTotalHours = totalSeconds / 3600;
  const totalHours = roundHours(totalSeconds);
  const currentRankIndex = RANKS.findLastIndex((rank) => exactTotalHours >= rank.minHours);
  const rank = RANKS[Math.max(0, currentRankIndex)];
  const nextRank = RANKS[currentRankIndex + 1] || null;
  const rankProgress = nextRank
    ? Math.min(100, ((exactTotalHours - rank.minHours) / (nextRank.minHours - rank.minHours)) * 100)
    : 100;

  const periodSeconds = (days) => {
    const earliest = localDateKey(addDays(now, -(days - 1)));
    return [...grouped.entries()]
      .filter(([key]) => key >= earliest && key <= todayKey)
      .reduce((sum, [, day]) => sum + day.durationSeconds, 0);
  };

  const activity = [];
  for (let offset = 13; offset >= 0; offset -= 1) {
    const date = addDays(now, -offset);
    const key = localDateKey(date);
    const day = grouped.get(key) || { sessions: 0, durationSeconds: 0 };
    activity.push({ date: key, ...day });
  }

  const firstSessionKey = data.sessions.length
    ? [...grouped.keys()].sort()[0]
    : todayKey;
  const trackedDays = Math.max(1, dayDifference(firstSessionKey, todayKey) + 1);
  const today = grouped.get(todayKey) || { sessions: 0, durationSeconds: 0 };

  return {
    targetHours: data.targetHours,
    totalSeconds,
    totalHours,
    totalSessions: data.sessions.length,
    today,
    streak: calculateStreaks([...grouped.keys()], now),
    averages: {
      last7Days: roundHours(periodSeconds(7) / 7),
      last30Days: roundHours(periodSeconds(30) / 30),
      allTime: roundHours(sessionSeconds / trackedDays)
    },
    rank: {
      ...rank,
      progress: Number(rankProgress.toFixed(1)),
      next: nextRank
        ? { name: nextRank.name, hoursRemaining: Number(Math.max(0, nextRank.minHours - exactTotalHours).toFixed(2)) }
        : null
    },
    targetProgress: Number(Math.min(100, (exactTotalHours / data.targetHours) * 100).toFixed(1)),
    activity,
    recentSessions: [...data.sessions]
      .sort((left, right) => new Date(right.endedAt) - new Date(left.endedAt))
      .slice(0, 8)
  };
}

class JsonStore {
  constructor(filePath = DEFAULT_STATS_PATH) {
    this.filePath = filePath;
  }

  read() {
    try {
      return normalizeStore(JSON.parse(fs.readFileSync(this.filePath, 'utf8')));
    } catch (error) {
      if (error.code === 'ENOENT') return normalizeStore();
      throw new Error(`Could not read focus data: ${error.message}`);
    }
  }

  write(data) {
    const normalized = normalizeStore(data);
    const temporaryPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    try {
      fs.writeFileSync(temporaryPath, `${JSON.stringify(normalized, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(temporaryPath, this.filePath);
    } catch (error) {
      try {
        fs.unlinkSync(temporaryPath);
      } catch {
        // The temporary file may not have been created.
      }
      throw new Error(`Could not save focus data: ${error.message}`);
    }
    return normalized;
  }
}

function validateSession(body) {
  const errors = {};
  const durationSeconds = Number(body?.durationSeconds);
  const startedAt = new Date(body?.startedAt);
  const endedAt = new Date(body?.endedAt);
  const label = typeof body?.label === 'string' ? body.label.trim() : '';

  if (!Number.isInteger(durationSeconds) || durationSeconds < 1 || durationSeconds > MAX_SESSION_SECONDS) {
    errors.durationSeconds = 'Duration must be between 1 second and 24 hours.';
  }
  if (Number.isNaN(startedAt.getTime())) errors.startedAt = 'Start time must be a valid date.';
  if (Number.isNaN(endedAt.getTime())) errors.endedAt = 'End time must be a valid date.';
  if (!errors.startedAt && !errors.endedAt && endedAt < startedAt) {
    errors.endedAt = 'End time cannot be before start time.';
  }
  if (label.length > 80) errors.label = 'Session name must be 80 characters or fewer.';

  return {
    errors,
    value: {
      id: crypto.randomUUID(),
      label,
      durationSeconds,
      startedAt: Number.isNaN(startedAt.getTime()) ? null : startedAt.toISOString(),
      endedAt: Number.isNaN(endedAt.getTime()) ? null : endedAt.toISOString()
    }
  };
}

function createApp(options = {}) {
  const app = express();
  const store = options.store || new JsonStore(options.statsPath);
  const now = options.now || (() => new Date());

  app.use(express.json({ limit: '16kb' }));
  app.use(express.static(path.join(__dirname, 'public')));

  app.get(['/api/stats', '/stats'], (request, response, next) => {
    try {
      response.json(calculateStats(store.read(), now()));
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/sessions', (request, response, next) => {
    const { errors, value } = validateSession(request.body);
    if (Object.keys(errors).length > 0) {
      return response.status(400).json({ error: 'Please correct the session details.', fields: errors });
    }

    try {
      const data = store.read();
      data.sessions.push(value);
      store.write(data);
      return response.status(201).json({ session: value, stats: calculateStats(data, now()) });
    } catch (error) {
      return next(error);
    }
  });

  app.patch('/api/settings', (request, response, next) => {
    const targetHours = Number(request.body?.targetHours);
    if (!Number.isFinite(targetHours) || targetHours < 1 || targetHours > 10_000) {
      return response.status(400).json({
        error: 'Target hours must be a number between 1 and 10,000.',
        fields: { targetHours: 'Enter a target from 1 to 10,000 hours.' }
      });
    }

    try {
      const data = store.read();
      data.targetHours = Number(targetHours.toFixed(2));
      store.write(data);
      return response.json(calculateStats(data, now()));
    } catch (error) {
      return next(error);
    }
  });

  app.use('/api', (request, response) => {
    response.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use((error, request, response, next) => {
    if (response.headersSent) return next(error);
    const status = error instanceof SyntaxError && error.type === 'entity.parse.failed' ? 400 : 500;
    return response.status(status).json({
      error: status === 400 ? 'Request body must be valid JSON.' : 'Focus data could not be saved. Please try again.'
    });
  });

  return app;
}

if (require.main === module) {
  const port = Number(process.env.PORT) || DEFAULT_PORT;
  createApp().listen(port, () => {
    console.log(`Noto is ready at http://localhost:${port}`);
  });
}

module.exports = {
  JsonStore,
  RANKS,
  calculateStats,
  createApp,
  normalizeStore,
  validateSession
};
