const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const RANKS = [
  ['Iron', 0, 'iron'], ['Copper', 10, 'copper'], ['Bronze', 20, 'bronze'],
  ['Silver', 40, 'silver'], ['Gold', 75, 'gold'], ['Platinum', 125, 'platinum'],
  ['Titanium', 200, 'titanium'], ['Crystal', 300, 'crystal'], ['Pearl', 400, 'pearl'],
  ['Sapphire', 500, 'sapphire'], ['Ruby', 600, 'ruby'], ['Emerald', 750, 'emerald'],
  ['Diamond', 900, 'diamond'], ['Obsidian', 1050, 'obsidian'], ['Jade', 1200, 'jade'],
  ['Amethyst', 1350, 'amethyst'], ['Moonstone', 1500, 'moonstone'],
  ['Meteorite', 1700, 'meteorite'], ['Unobtainium', 2000, 'unobtainium']
].map(([name, minHours, color]) => ({ name, minHours, color }));

class StoreError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function dateKey(value) {
  const date = new Date(value);
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}

function addDays(key, amount) {
  const [year, month, day] = key.split('-').map(Number);
  const date = new Date(year, month - 1, day + amount, 12);
  return dateKey(date);
}

function emptyData() {
  return { version: 1, dailyTargetMinutes: 120, sessions: [], activeSession: null };
}

function normalizeData(value) {
  const data = value && typeof value === 'object' ? value : {};
  const sessions = Array.isArray(data.sessions) ? data.sessions.filter((session) => (
    session && typeof session.id === 'string' && Number.isFinite(session.durationSeconds) &&
    session.durationSeconds >= 1 && !Number.isNaN(Date.parse(session.startedAt)) &&
    !Number.isNaN(Date.parse(session.endedAt))
  )).map((session) => ({
    id: session.id,
    startedAt: new Date(session.startedAt).toISOString(),
    endedAt: new Date(session.endedAt).toISOString(),
    durationSeconds: Math.round(session.durationSeconds)
  })) : [];

  const target = Number(data.dailyTargetMinutes);
  return {
    version: 1,
    dailyTargetMinutes: Number.isInteger(target) && target >= 1 && target <= 1440 ? target : 120,
    sessions,
    activeSession: normalizeActiveSession(data.activeSession)
  };
}

function normalizeActiveSession(session) {
  if (!session || typeof session !== 'object' || !['running', 'paused'].includes(session.status)) return null;
  if (typeof session.id !== 'string' || !Number.isFinite(session.accumulatedSeconds) || session.accumulatedSeconds < 0) return null;
  if (Number.isNaN(Date.parse(session.startedAt))) return null;
  if (session.status === 'running' && Number.isNaN(Date.parse(session.resumedAt))) return null;
  return {
    id: session.id,
    status: session.status,
    startedAt: new Date(session.startedAt).toISOString(),
    resumedAt: session.status === 'running' ? new Date(session.resumedAt).toISOString() : null,
    accumulatedSeconds: session.accumulatedSeconds
  };
}

class FocusStore {
  constructor(filePath, options = {}) {
    this.filePath = filePath;
    this.now = options.now || (() => new Date());
    this.id = options.id || (() => crypto.randomUUID());
    this.data = this.load();
  }

  load() {
    try {
      return normalizeData(JSON.parse(fs.readFileSync(this.filePath, 'utf8')));
    } catch (error) {
      if (error.code === 'ENOENT') {
        const data = emptyData();
        this.persist(data);
        return data;
      }
      if (error instanceof SyntaxError) throw new Error(`Invalid JSON in ${this.filePath}`);
      throw error;
    }
  }

  persist(data = this.data) {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const temporaryPath = `${this.filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    try {
      fs.writeFileSync(temporaryPath, `${JSON.stringify(data, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(temporaryPath, this.filePath);
    } finally {
      if (fs.existsSync(temporaryPath)) fs.unlinkSync(temporaryPath);
    }
  }

  elapsedSeconds(now = this.now()) {
    const active = this.data.activeSession;
    if (!active) return 0;
    const live = active.status === 'running' ? Math.max(0, (now.getTime() - Date.parse(active.resumedAt)) / 1000) : 0;
    return Math.floor(active.accumulatedSeconds + live);
  }

  start() {
    if (this.data.activeSession) throw new StoreError('A focus session is already active.', 409);
    const now = this.now().toISOString();
    this.data.activeSession = { id: this.id(), status: 'running', startedAt: now, resumedAt: now, accumulatedSeconds: 0 };
    this.persist();
    return this.summary();
  }

  pause() {
    const active = this.requireActive('running');
    active.accumulatedSeconds = this.elapsedSeconds();
    active.status = 'paused';
    active.resumedAt = null;
    this.persist();
    return this.summary();
  }

  resume() {
    const active = this.requireActive('paused');
    active.status = 'running';
    active.resumedAt = this.now().toISOString();
    this.persist();
    return this.summary();
  }

  finish() {
    const active = this.requireActive();
    const now = this.now();
    const durationSeconds = this.elapsedSeconds(now);
    if (durationSeconds < 1) throw new StoreError('Focus for at least one second before finishing.', 422);
    this.data.sessions.push({ id: active.id, startedAt: active.startedAt, endedAt: now.toISOString(), durationSeconds });
    this.data.activeSession = null;
    this.persist();
    return this.summary();
  }

  cancel() {
    this.requireActive();
    this.data.activeSession = null;
    this.persist();
    return this.summary();
  }

  updateTarget(value) {
    const target = Number(value);
    if (!Number.isInteger(target) || target < 1 || target > 1440) {
      throw new StoreError('Daily target must be a whole number from 1 to 1,440 minutes.', 422);
    }
    this.data.dailyTargetMinutes = target;
    this.persist();
    return this.summary();
  }

  requireActive(status) {
    const active = this.data.activeSession;
    if (!active) throw new StoreError('There is no active focus session.', 409);
    if (status && active.status !== status) throw new StoreError(`The focus session must be ${status}.`, 409);
    return active;
  }

  summary() {
    const now = this.now();
    const today = dateKey(now);
    const byDay = new Map();
    let totalSeconds = 0;
    for (const session of this.data.sessions) {
      totalSeconds += session.durationSeconds;
      const key = dateKey(session.endedAt);
      const entry = byDay.get(key) || { date: key, sessions: 0, durationSeconds: 0 };
      entry.sessions += 1;
      entry.durationSeconds += session.durationSeconds;
      byDay.set(key, entry);
    }

    const rollingAverage = (days) => {
      let seconds = 0;
      for (let offset = 0; offset < days; offset += 1) seconds += byDay.get(addDays(today, -offset))?.durationSeconds || 0;
      return Math.round(seconds / days);
    };
    const activeDates = [...byDay.keys()].sort();
    let best = 0;
    let run = 0;
    let previous = null;
    for (const key of activeDates) {
      run = previous && addDays(previous, 1) === key ? run + 1 : 1;
      best = Math.max(best, run);
      previous = key;
    }
    const latest = activeDates.at(-1);
    let current = 0;
    if (latest && [today, addDays(today, -1)].includes(latest)) {
      current = 1;
      let cursor = latest;
      while (byDay.has(addDays(cursor, -1))) {
        current += 1;
        cursor = addDays(cursor, -1);
      }
    }
    const spanDays = activeDates.length ? Math.max(1, Math.round((new Date(`${today}T12:00:00`) - new Date(`${activeDates[0]}T12:00:00`)) / 86400000) + 1) : 1;
    const totalHours = totalSeconds / 3600;
    const rankIndex = RANKS.reduce((found, rank, index) => totalHours >= rank.minHours ? index : found, 0);
    const rank = RANKS[rankIndex];
    const nextRank = RANKS[rankIndex + 1] || null;
    const rankProgress = nextRank ? Math.min(100, ((totalHours - rank.minHours) / (nextRank.minHours - rank.minHours)) * 100) : 100;
    const todayEntry = byDay.get(today) || { sessions: 0, durationSeconds: 0 };
    const active = this.data.activeSession;

    return {
      timer: active ? { ...active, elapsedSeconds: this.elapsedSeconds(now), serverNow: now.toISOString() } : null,
      today: { date: today, sessions: todayEntry.sessions, durationSeconds: todayEntry.durationSeconds },
      totals: { sessions: this.data.sessions.length, durationSeconds: totalSeconds },
      averages: { last7DaysSeconds: rollingAverage(7), last30DaysSeconds: rollingAverage(30), allTimeSeconds: Math.round(totalSeconds / spanDays) },
      streak: { current, best },
      rank: { ...rank, next: nextRank, progressPercent: Math.round(rankProgress * 10) / 10, hoursToNext: nextRank ? Math.max(0, nextRank.minHours - totalHours) : 0 },
      target: { minutes: this.data.dailyTargetMinutes, progressPercent: Math.min(100, Math.round((todayEntry.durationSeconds / (this.data.dailyTargetMinutes * 60)) * 1000) / 10) },
      activity: [...byDay.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 30),
      recentSessions: [...this.data.sessions].sort((a, b) => b.endedAt.localeCompare(a.endedAt)).slice(0, 20)
    };
  }
}

module.exports = { FocusStore, StoreError, RANKS, dateKey, emptyData };
