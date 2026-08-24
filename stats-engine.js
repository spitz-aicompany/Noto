const RANKS = [
  ['Iron', 0, 'iron'], ['Copper', 10, 'copper'], ['Bronze', 20, 'bronze'],
  ['Silver', 40, 'silver'], ['Gold', 75, 'gold'], ['Platinum', 125, 'platinum'],
  ['Titanium', 200, 'titanium'], ['Crystal', 300, 'crystal'], ['Pearl', 400, 'pearl'],
  ['Sapphire', 500, 'sapphire'], ['Ruby', 600, 'ruby'], ['Emerald', 750, 'emerald'],
  ['Diamond', 900, 'diamond'], ['Obsidian', 1050, 'obsidian'], ['Jade', 1200, 'jade'],
  ['Amethyst', 1350, 'amethyst'], ['Moonstone', 1500, 'moonstone'],
  ['Meteorite', 1700, 'meteorite'], ['Unobtainium', 2000, 'unobtainium']
].map(([name, minHours, color]) => ({ name, minHours, color }));

function dateKey(value) {
  const date = new Date(value);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function shiftDays(date, amount) {
  const shifted = new Date(date);
  shifted.setHours(12, 0, 0, 0);
  shifted.setDate(shifted.getDate() + amount);
  return shifted;
}

function roundHours(seconds) {
  return Math.round((seconds / 3600) * 10) / 10;
}

function calculateStats(data, now = new Date()) {
  const sessions = data.sessions
    .filter(session => Number.isFinite(session.durationSeconds) && !Number.isNaN(Date.parse(session.endedAt)))
    .slice()
    .sort((a, b) => Date.parse(b.endedAt) - Date.parse(a.endedAt));
  const daily = new Map();
  for (const session of sessions) {
    const key = dateKey(session.endedAt);
    daily.set(key, (daily.get(key) || 0) + session.durationSeconds);
  }

  const todayKey = dateKey(now);
  const todaySessions = sessions.filter(session => dateKey(session.endedAt) === todayKey);
  const sessionSeconds = sessions.reduce((sum, session) => sum + session.durationSeconds, 0);
  const totalSeconds = (data.baselineSeconds || 0) + sessionSeconds;
  const averageFor = days => {
    let seconds = 0;
    for (let offset = 0; offset < days; offset += 1) seconds += daily.get(dateKey(shiftDays(now, -offset))) || 0;
    return roundHours(seconds / days);
  };

  let allTimeDays = 0;
  if (sessions.length) {
    const first = new Date(sessions[sessions.length - 1].endedAt);
    const start = new Date(first.getFullYear(), first.getMonth(), first.getDate());
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    allTimeDays = Math.max(1, Math.round((end - start) / 86400000) + 1);
  }

  let currentStreak = 0;
  let cursor = daily.has(todayKey) ? now : shiftDays(now, -1);
  while (daily.has(dateKey(cursor))) {
    currentStreak += 1;
    cursor = shiftDays(cursor, -1);
  }
  const sortedDays = [...daily.keys()].sort();
  let bestStreak = 0;
  let run = 0;
  let previous = null;
  for (const day of sortedDays) {
    run = previous && dateKey(shiftDays(new Date(`${previous}T12:00:00`), 1)) === day ? run + 1 : 1;
    bestStreak = Math.max(bestStreak, run);
    previous = day;
  }

  const totalHours = totalSeconds / 3600;
  let rankIndex = 0;
  RANKS.forEach((rank, index) => { if (totalHours >= rank.minHours) rankIndex = index; });
  const rank = RANKS[rankIndex];
  const nextRank = RANKS[rankIndex + 1] || null;
  const rankProgress = nextRank ? Math.min(100, ((totalHours - rank.minHours) / (nextRank.minHours - rank.minHours)) * 100) : 100;
  const targetHours = data.targetHours;

  return {
    targetHours,
    targetProgress: Math.min(100, (totalHours / targetHours) * 100),
    totalSeconds,
    totalSessions: sessions.length,
    today: { sessions: todaySessions.length, seconds: todaySessions.reduce((sum, session) => sum + session.durationSeconds, 0) },
    averages: {
      last7DaysHours: averageFor(7),
      last30DaysHours: averageFor(30),
      allTimeHours: allTimeDays ? roundHours(sessionSeconds / allTimeDays) : 0
    },
    streak: { current: currentStreak, best: bestStreak },
    rank: {
      ...rank,
      progress: Math.round(rankProgress),
      nextName: nextRank && nextRank.name,
      hoursToNext: nextRank ? Math.max(0, Math.ceil((nextRank.minHours - totalHours) * 10) / 10) : 0
    },
    activity: sessions.slice(0, 20)
  };
}

function validateSession(input, now = new Date()) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, error: 'Session details are required.' };
  const durationSeconds = Number(input.durationSeconds);
  if (!Number.isInteger(durationSeconds) || durationSeconds < 1 || durationSeconds > 86400) {
    return { ok: false, error: 'Session duration must be between 1 second and 24 hours.' };
  }
  const startedAt = new Date(input.startedAt);
  const endedAt = new Date(input.endedAt);
  if (Number.isNaN(startedAt.valueOf()) || Number.isNaN(endedAt.valueOf()) || endedAt < startedAt) {
    return { ok: false, error: 'Session start and end times must be valid.' };
  }
  if (endedAt.getTime() > now.getTime() + 60000) return { ok: false, error: 'Session end time cannot be in the future.' };
  const note = typeof input.note === 'string' ? input.note.trim() : '';
  if (note.length > 80) return { ok: false, error: 'Session note must be 80 characters or fewer.' };
  return { ok: true, value: { durationSeconds, startedAt: startedAt.toISOString(), endedAt: endedAt.toISOString(), note } };
}

function validateTarget(value) {
  const target = Number(value);
  if (!Number.isFinite(target) || target < 1 || target > 10000) return { ok: false, error: 'Target must be between 1 and 10,000 hours.' };
  return { ok: true, value: Math.round(target * 10) / 10 };
}

module.exports = { RANKS, calculateStats, dateKey, validateSession, validateTarget };
