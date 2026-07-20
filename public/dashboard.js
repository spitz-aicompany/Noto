const TIMER_KEY = 'noto.activeTimer.v1';
const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const els = Object.fromEntries([...document.querySelectorAll('[id]')].map(element => [element.id, element]));
let timerState = loadTimer();
let ticker;

function loadTimer() {
  try {
    const value = JSON.parse(localStorage.getItem(TIMER_KEY));
    return value && ['running', 'paused'].includes(value.status) ? value : null;
  } catch { return null; }
}

function saveTimer() {
  if (timerState) localStorage.setItem(TIMER_KEY, JSON.stringify(timerState));
  else localStorage.removeItem(TIMER_KEY);
}

function elapsedSeconds() {
  if (!timerState) return 0;
  const running = timerState.status === 'running' ? Date.now() - timerState.resumedAt : 0;
  return Math.max(0, Math.floor((timerState.elapsedMs + running) / 1000));
}

function formatClock(seconds) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  return [hours, minutes, secs].map(value => String(value).padStart(2, '0')).join(':');
}

function formatDuration(seconds) {
  const roundedMinutes = Math.round(seconds / 60);
  if (seconds === 0) return '0m';
  if (roundedMinutes < 1) return `${seconds}s`;
  const hours = Math.floor(roundedMinutes / 60);
  const minutes = roundedMinutes % 60;
  return [hours ? `${hours}h` : '', minutes ? `${minutes}m` : ''].filter(Boolean).join(' ');
}

function setTimerUI() {
  clearInterval(ticker);
  const active = Boolean(timerState);
  const running = timerState?.status === 'running';
  els['timer-time'].textContent = formatClock(elapsedSeconds());
  els['timer-status'].textContent = running ? 'Focusing' : active ? 'Paused' : 'Ready';
  els['timer-status'].classList.toggle('is-running', running);
  els['start-button'].hidden = active;
  els['pause-button'].hidden = !active;
  els['pause-button'].textContent = running ? 'Pause' : 'Resume';
  els['finish-button'].hidden = !active;
  els['cancel-button'].hidden = !active;
  els['session-name'].disabled = active;
  els['timer-help'].textContent = running ? 'Stay with it. Finish when your focus block is complete.' : active ? 'Paused time is not counted.' : 'Start when you’re ready. Your timer survives a refresh.';
  if (running) ticker = setInterval(() => { els['timer-time'].textContent = formatClock(elapsedSeconds()); }, 250);
}

function startTimer() {
  timerState = { status: 'running', startedAt: new Date().toISOString(), resumedAt: Date.now(), elapsedMs: 0, label: els['session-name'].value.trim() };
  saveTimer();
  setTimerUI();
}

function togglePause() {
  if (timerState.status === 'running') {
    timerState.elapsedMs += Date.now() - timerState.resumedAt;
    timerState.status = 'paused';
  } else {
    timerState.resumedAt = Date.now();
    timerState.status = 'running';
  }
  saveTimer();
  setTimerUI();
}

function showToast(message, isError = false) {
  els.toast.textContent = message;
  els.toast.classList.toggle('error', isError);
  els.toast.classList.add('visible');
  setTimeout(() => els.toast.classList.remove('visible'), 4000);
}

async function request(url, options) {
  const response = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...options });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || 'Something went wrong. Please try again.');
  return body;
}

async function finishTimer() {
  const durationSeconds = elapsedSeconds();
  if (durationSeconds < 1) return showToast('Focus for at least one second before finishing.', true);
  els['finish-button'].disabled = true;
  try {
    const result = await request('/api/sessions', {
      method: 'POST',
      body: JSON.stringify({ startedAt: timerState.startedAt, endedAt: new Date().toISOString(), durationSeconds, label: timerState.label, timeZone: TIME_ZONE })
    });
    timerState = null;
    saveTimer();
    els['session-name'].value = '';
    setTimerUI();
    renderStats(result.stats);
    showToast('Session saved. Nice work.');
  } catch (error) { showToast(error.message, true); }
  finally { els['finish-button'].disabled = false; }
}

function cancelTimer() {
  if (elapsedSeconds() > 0 && !window.confirm('Cancel this session? Its time will not be saved.')) return;
  timerState = null;
  saveTimer();
  els['session-name'].value = '';
  setTimerUI();
  showToast('Session canceled.');
}

function plural(count, word) { return `${count} ${word}${count === 1 ? '' : 's'}`; }

function renderStats(stats) {
  els['rank-name'].textContent = stats.rank.name;
  els['rank-badge'].className = `rank-badge ${stats.rank.color}`;
  els['rank-progress'].style.width = `${stats.rank.progress}%`;
  els['rank-message'].textContent = stats.rank.nextName
    ? `${formatDuration(Math.round(stats.rank.hoursToNext * 3600))} until ${stats.rank.nextName}`
    : 'You reached Noto’s highest rank.';
  els['current-streak'].textContent = stats.streak.current;
  els['best-streak'].textContent = stats.streak.best;
  els['today-time'].textContent = formatDuration(stats.today.durationSeconds);
  els['today-sessions'].textContent = plural(stats.today.sessions, 'session');
  els['total-time'].textContent = formatDuration(stats.totalSeconds);
  els['total-sessions'].textContent = plural(stats.totalSessions, 'session');
  els['average-7'].textContent = formatDuration(Math.round(stats.averages.last7DaysMinutes * 60));
  els['average-30'].textContent = formatDuration(Math.round(stats.averages.last30DaysMinutes * 60));
  els['average-active'].textContent = formatDuration(Math.round(stats.averages.activeDayMinutes * 60));
  els['target-value'].textContent = Math.round(stats.targetMinutes / 60);
  els['target-progress'].style.width = `${stats.targetProgress}%`;
  els['target-message'].textContent = `${Math.round(stats.targetProgress)}% complete · ${formatDuration(stats.totalSeconds)} logged`;
  els['activity-count'].textContent = plural(stats.totalSessions, 'session');
  els['empty-activity'].hidden = stats.sessions.length > 0;
  els['activity-list'].replaceChildren(...stats.sessions.map(session => {
    const item = document.createElement('li');
    const details = document.createElement('div');
    const title = document.createElement('strong');
    const date = document.createElement('span');
    const duration = document.createElement('b');
    title.textContent = session.label || 'Focus session';
    date.textContent = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(session.endedAt));
    duration.textContent = formatDuration(session.durationSeconds);
    details.append(title, date);
    item.append(details, duration);
    return item;
  }));
}

async function loadStats() {
  try { renderStats(await request(`/api/stats?timeZone=${encodeURIComponent(TIME_ZONE)}`)); }
  catch (error) { showToast(`Couldn’t load your progress. ${error.message}`, true); }
}

els['start-button'].addEventListener('click', startTimer);
els['pause-button'].addEventListener('click', togglePause);
els['finish-button'].addEventListener('click', finishTimer);
els['cancel-button'].addEventListener('click', cancelTimer);
els['edit-target'].addEventListener('click', () => {
  els['target-input'].value = els['target-value'].textContent;
  els['target-form'].hidden = false;
  els['edit-target'].hidden = true;
  els['target-input'].focus();
});
els['cancel-target'].addEventListener('click', () => {
  els['target-form'].hidden = true;
  els['edit-target'].hidden = false;
  els['target-error'].textContent = '';
});
els['target-form'].addEventListener('submit', async event => {
  event.preventDefault();
  const targetHours = Number(els['target-input'].value);
  if (!Number.isInteger(targetHours) || targetHours < 1 || targetHours > 10000) {
    els['target-error'].textContent = 'Enter a whole number between 1 and 10,000.';
    return;
  }
  try {
    renderStats(await request('/api/target', { method: 'PUT', body: JSON.stringify({ targetHours, timeZone: TIME_ZONE }) }));
    els['target-form'].hidden = true;
    els['edit-target'].hidden = false;
    els['target-error'].textContent = '';
    showToast('Focus target updated.');
  } catch (error) { els['target-error'].textContent = error.message; }
});

if (timerState) els['session-name'].value = timerState.label || '';
setTimerUI();
loadStats();
