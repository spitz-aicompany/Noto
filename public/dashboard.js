const TIMER_KEY = 'noto.activeTimer.v1';
const elements = Object.fromEntries([
  'app-message', 'timer-state', 'timer-display', 'timer-ring-progress', 'session-note',
  'start-button', 'pause-button', 'resume-button', 'finish-button', 'cancel-button',
  'rank-badge', 'rank-name', 'rank-message', 'rank-progress', 'total-hours',
  'current-streak', 'best-streak', 'today-duration', 'today-sessions',
  'total-duration', 'total-sessions', 'avg-7', 'avg-30', 'avg-total',
  'target-hours', 'target-progress', 'target-copy', 'edit-target-button',
  'target-form', 'target-input', 'cancel-target-button', 'activity-list',
  'history-count', 'header-date'
].map(id => [id, document.getElementById(id)]));

let stats = null;
let tickHandle = null;
let timerState = readTimer();

function idleTimer() {
  return { status: 'idle', startedAt: null, resumedAt: null, accumulatedMs: 0, note: '' };
}

function readTimer() {
  try {
    const saved = JSON.parse(localStorage.getItem(TIMER_KEY));
    if (saved && ['running', 'paused'].includes(saved.status) && Number.isFinite(saved.accumulatedMs)) return saved;
  } catch (_error) {
    localStorage.removeItem(TIMER_KEY);
  }
  return idleTimer();
}

function persistTimer() {
  if (timerState.status === 'idle') localStorage.removeItem(TIMER_KEY);
  else localStorage.setItem(TIMER_KEY, JSON.stringify(timerState));
}

function elapsedMs() {
  const runningMs = timerState.status === 'running' ? Math.max(0, Date.now() - Date.parse(timerState.resumedAt)) : 0;
  return Math.max(0, timerState.accumulatedMs + runningMs);
}

function formatClock(milliseconds) {
  const seconds = Math.floor(milliseconds / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainder = seconds % 60;
  return hours
    ? `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
    : `${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`;
}

function formatDuration(seconds, includeSeconds = false) {
  const wholeSeconds = Math.max(0, Math.round(seconds));
  const hours = Math.floor(wholeSeconds / 3600);
  const minutes = Math.floor((wholeSeconds % 3600) / 60);
  if (hours) return minutes ? `${hours}h ${minutes}m` : `${hours}h`;
  if (minutes) return `${minutes}m`;
  return includeSeconds && wholeSeconds ? `${wholeSeconds}s` : '0m';
}

function formatAverage(hours) {
  return formatDuration(hours * 3600);
}

function showMessage(message, type = 'error') {
  elements['app-message'].textContent = message;
  elements['app-message'].className = `message${type === 'success' ? ' success' : ''}`;
  elements['app-message'].hidden = false;
  elements['app-message'].scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function clearMessage() {
  elements['app-message'].hidden = true;
  elements['app-message'].textContent = '';
}

async function request(url, options) {
  const response = await fetch(url, options);
  let body = {};
  try { body = await response.json(); } catch (_error) { /* handled below */ }
  if (!response.ok) throw new Error(body.error || 'Noto could not complete that request.');
  return body;
}

function renderTimer() {
  const milliseconds = elapsedMs();
  elements['timer-display'].textContent = formatClock(milliseconds);
  const circumference = 653.45;
  const minuteProgress = (milliseconds % 60000) / 60000;
  elements['timer-ring-progress'].style.strokeDashoffset = String(circumference * (1 - minuteProgress));
  const running = timerState.status === 'running';
  const paused = timerState.status === 'paused';
  elements['timer-state'].textContent = running ? 'Focusing' : paused ? 'Paused' : 'Ready';
  elements['timer-state'].className = `status-pill${running ? ' active' : paused ? ' paused' : ''}`;
  elements['start-button'].hidden = running || paused;
  elements['pause-button'].hidden = !running;
  elements['resume-button'].hidden = !paused;
  elements['finish-button'].hidden = !running && !paused;
  elements['cancel-button'].hidden = !running && !paused;
  elements['session-note'].disabled = running || paused;
  if ((running || paused) && elements['session-note'].value !== timerState.note) elements['session-note'].value = timerState.note || '';
  clearInterval(tickHandle);
  if (running) tickHandle = setInterval(renderTimer, 250);
}

function startTimer() {
  clearMessage();
  const now = new Date().toISOString();
  timerState = { status: 'running', startedAt: now, resumedAt: now, accumulatedMs: 0, note: elements['session-note'].value.trim() };
  persistTimer();
  renderTimer();
}

function pauseTimer() {
  timerState.accumulatedMs = elapsedMs();
  timerState.status = 'paused';
  timerState.resumedAt = null;
  persistTimer();
  renderTimer();
}

function resumeTimer() {
  timerState.status = 'running';
  timerState.resumedAt = new Date().toISOString();
  persistTimer();
  renderTimer();
}

function resetTimer() {
  timerState = idleTimer();
  persistTimer();
  elements['session-note'].value = '';
  renderTimer();
}

async function finishTimer() {
  clearMessage();
  const durationSeconds = Math.floor(elapsedMs() / 1000);
  if (durationSeconds < 1) {
    showMessage('Focus for at least one second before finishing the session.');
    return;
  }
  setTimerBusy(true);
  try {
    const result = await request('/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        durationSeconds,
        startedAt: timerState.startedAt,
        endedAt: new Date().toISOString(),
        note: timerState.note
      })
    });
    resetTimer();
    renderStats(result.stats);
    showMessage(`Session saved — ${formatDuration(durationSeconds, true)} of focused work.`, 'success');
  } catch (error) {
    showMessage(error.message);
  } finally {
    setTimerBusy(false);
  }
}

function setTimerBusy(busy) {
  ['pause-button', 'resume-button', 'finish-button', 'cancel-button'].forEach(id => { elements[id].disabled = busy; });
}

function cancelTimer() {
  const duration = formatDuration(elapsedMs() / 1000, true);
  resetTimer();
  showMessage(`Session canceled${duration !== '0m' ? ` after ${duration}` : ''}. Nothing was saved.`, 'success');
}

function renderStats(data) {
  stats = data;
  elements['rank-name'].textContent = data.rank.name;
  elements['rank-badge'].className = `rank-badge ${data.rank.color}`;
  elements['rank-message'].textContent = data.rank.nextName ? `${data.rank.hoursToNext}h to ${data.rank.nextName}` : 'Highest rank achieved';
  elements['rank-progress'].style.width = `${data.rank.progress}%`;
  elements['total-hours'].textContent = formatDuration(data.totalSeconds);
  elements['current-streak'].textContent = data.streak.current;
  elements['best-streak'].textContent = data.streak.best;
  elements['today-duration'].textContent = formatDuration(data.today.seconds);
  elements['today-sessions'].textContent = `${data.today.sessions} ${data.today.sessions === 1 ? 'session' : 'sessions'}`;
  elements['total-duration'].textContent = formatDuration(data.totalSeconds);
  elements['total-sessions'].textContent = `${data.totalSessions} ${data.totalSessions === 1 ? 'session' : 'sessions'}`;
  elements['avg-7'].textContent = formatAverage(data.averages.last7DaysHours);
  elements['avg-30'].textContent = formatAverage(data.averages.last30DaysHours);
  elements['avg-total'].textContent = formatAverage(data.averages.allTimeHours);
  elements['target-hours'].textContent = data.targetHours;
  elements['target-input'].value = data.targetHours;
  elements['target-progress'].style.width = `${data.targetProgress}%`;
  elements['target-copy'].textContent = `${Math.round(data.targetProgress)}% complete · ${formatDuration(data.totalSeconds)} logged`;
  renderActivity(data.activity);
}

function renderActivity(activity) {
  elements['history-count'].textContent = `${stats.totalSessions} ${stats.totalSessions === 1 ? 'session' : 'sessions'}`;
  elements['activity-list'].replaceChildren();
  if (!activity.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'Finish your first focus session and it will appear here.';
    elements['activity-list'].append(empty);
    return;
  }
  activity.forEach(session => {
    const row = document.createElement('div');
    row.className = 'activity-item';
    const icon = document.createElement('span');
    icon.className = 'activity-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = '✓';
    const main = document.createElement('div');
    main.className = 'activity-main';
    const title = document.createElement('strong');
    title.textContent = session.note || 'Focus session';
    const date = document.createElement('span');
    date.textContent = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(session.endedAt));
    main.append(title, date);
    const time = document.createElement('div');
    time.className = 'activity-time';
    const duration = document.createElement('strong');
    duration.textContent = formatDuration(session.durationSeconds, true);
    const label = document.createElement('span');
    label.textContent = 'completed';
    time.append(duration, label);
    row.append(icon, main, time);
    elements['activity-list'].append(row);
  });
}

async function loadStats() {
  try {
    renderStats(await request('/api/stats'));
  } catch (error) {
    showMessage(`Could not load your focus data. ${error.message}`);
  }
}

function showTargetForm(show) {
  elements['target-form'].hidden = !show;
  elements['edit-target-button'].hidden = show;
  if (show) {
    elements['target-input'].value = stats.targetHours;
    elements['target-input'].focus();
  }
}

async function saveTarget(event) {
  event.preventDefault();
  clearMessage();
  const submit = elements['target-form'].querySelector('[type="submit"]');
  submit.disabled = true;
  try {
    const data = await request('/api/target', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetHours: Number(elements['target-input'].value) })
    });
    renderStats(data);
    showTargetForm(false);
    showMessage('Focus target updated.', 'success');
  } catch (error) {
    showMessage(error.message);
  } finally {
    submit.disabled = false;
  }
}

elements['start-button'].addEventListener('click', startTimer);
elements['pause-button'].addEventListener('click', pauseTimer);
elements['resume-button'].addEventListener('click', resumeTimer);
elements['finish-button'].addEventListener('click', finishTimer);
elements['cancel-button'].addEventListener('click', cancelTimer);
elements['edit-target-button'].addEventListener('click', () => showTargetForm(true));
elements['cancel-target-button'].addEventListener('click', () => showTargetForm(false));
elements['target-form'].addEventListener('submit', saveTarget);
elements['header-date'].textContent = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date());
renderTimer();
loadStats();
