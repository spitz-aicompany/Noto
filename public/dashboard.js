const TIMER_STORAGE_KEY = 'noto.activeTimer.v1';
const quotes = [
  '“Small, deliberate blocks of attention add up.”',
  '“Focus on the process, not just the outcome.”',
  '“A clear hour can change the shape of a day.”',
  '“Consistency turns effort into momentum.”'
];

const elements = {
  appMessage: document.getElementById('app-message'),
  appMessageText: document.getElementById('app-message-text'),
  retryButton: document.getElementById('retry-button'),
  timerStatus: document.getElementById('timer-status'),
  timerDisplay: document.getElementById('timer-display'),
  timerProgress: document.getElementById('timer-progress'),
  timerError: document.getElementById('timer-error'),
  sessionLabel: document.getElementById('session-label'),
  startButton: document.getElementById('start-button'),
  pauseButton: document.getElementById('pause-button'),
  resumeButton: document.getElementById('resume-button'),
  finishButton: document.getElementById('finish-button'),
  cancelButton: document.getElementById('cancel-button'),
  targetForm: document.getElementById('target-form'),
  targetInput: document.getElementById('target-input'),
  targetError: document.getElementById('target-error'),
  editTargetButton: document.getElementById('edit-target-button')
};

let stats = null;
let timerState = loadTimer();

function loadTimer() {
  try {
    const stored = JSON.parse(localStorage.getItem(TIMER_STORAGE_KEY));
    if (!stored || !['running', 'paused'].includes(stored.status)) return { status: 'idle' };
    if (!Number.isFinite(stored.accumulatedSeconds) || !stored.startedAt) return { status: 'idle' };
    return stored;
  } catch {
    localStorage.removeItem(TIMER_STORAGE_KEY);
    return { status: 'idle' };
  }
}

function saveTimer() {
  if (timerState.status === 'idle') {
    localStorage.removeItem(TIMER_STORAGE_KEY);
  } else {
    localStorage.setItem(TIMER_STORAGE_KEY, JSON.stringify(timerState));
  }
}

function elapsedSeconds() {
  const runningSeconds = timerState.status === 'running'
    ? Math.max(0, Math.floor((Date.now() - timerState.runStartedAt) / 1000))
    : 0;
  return Math.max(0, Math.floor((timerState.accumulatedSeconds || 0) + runningSeconds));
}

function formatClock(seconds) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainingSeconds = seconds % 60;
  return [hours, minutes, remainingSeconds].map((value) => String(value).padStart(2, '0')).join(':');
}

function formatDuration(seconds, includeSeconds = false) {
  const safeSeconds = Math.max(0, Math.round(seconds || 0));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const remainder = safeSeconds % 60;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m${includeSeconds && remainder ? ` ${remainder}s` : ''}`;
  return includeSeconds ? `${remainder}s` : '0m';
}

function hoursToDuration(hours) {
  return formatDuration(Math.round(Number(hours || 0) * 3600));
}

function setHidden(element, hidden) {
  element.hidden = hidden;
}

function setTimerError(message = '') {
  elements.timerError.textContent = message;
  setHidden(elements.timerError, !message);
}

function showAppMessage(message, type = 'error', retry = false) {
  elements.appMessage.dataset.type = type;
  elements.appMessageText.textContent = message;
  setHidden(elements.appMessage, false);
  setHidden(elements.retryButton, !retry);
}

function hideAppMessage() {
  setHidden(elements.appMessage, true);
  setHidden(elements.retryButton, true);
}

function updateTimerUi() {
  const seconds = elapsedSeconds();
  const isIdle = timerState.status === 'idle';
  const isRunning = timerState.status === 'running';
  const isPaused = timerState.status === 'paused';
  const statuses = { idle: 'Ready', running: 'Focusing', paused: 'Paused' };

  elements.timerDisplay.textContent = formatClock(seconds);
  elements.timerStatus.textContent = statuses[timerState.status] || 'Ready';
  elements.timerStatus.dataset.state = timerState.status;
  elements.sessionLabel.disabled = !isIdle;
  if (!isIdle && elements.sessionLabel.value !== (timerState.label || '')) {
    elements.sessionLabel.value = timerState.label || '';
  }

  setHidden(elements.startButton, !isIdle);
  setHidden(elements.pauseButton, !isRunning);
  setHidden(elements.resumeButton, !isPaused);
  setHidden(elements.finishButton, isIdle);
  setHidden(elements.cancelButton, isIdle);

  const circumference = 2 * Math.PI * 105;
  const minuteProgress = (seconds % 3600) / 3600;
  elements.timerProgress.style.strokeDasharray = circumference;
  elements.timerProgress.style.strokeDashoffset = circumference * (1 - minuteProgress);
  document.title = isIdle ? 'Noto · Focus dashboard' : `${formatClock(seconds)} · Noto`;
}

function startTimer() {
  setTimerError();
  const now = Date.now();
  timerState = {
    status: 'running',
    startedAt: new Date(now).toISOString(),
    runStartedAt: now,
    accumulatedSeconds: 0,
    label: elements.sessionLabel.value.trim()
  };
  saveTimer();
  updateTimerUi();
}

function pauseTimer() {
  timerState.accumulatedSeconds = elapsedSeconds();
  timerState.status = 'paused';
  timerState.runStartedAt = null;
  saveTimer();
  updateTimerUi();
}

function resumeTimer() {
  timerState.status = 'running';
  timerState.runStartedAt = Date.now();
  saveTimer();
  updateTimerUi();
}

function clearTimer() {
  timerState = { status: 'idle' };
  saveTimer();
  elements.sessionLabel.value = '';
  setTimerError();
  updateTimerUi();
}

async function finishTimer() {
  const durationSeconds = elapsedSeconds();
  if (durationSeconds < 1) {
    setTimerError('Let the timer run for at least one second before saving.');
    return;
  }

  setTimerError();
  const controls = [elements.pauseButton, elements.resumeButton, elements.finishButton, elements.cancelButton];
  controls.forEach((button) => { button.disabled = true; });
  elements.finishButton.textContent = 'Saving…';

  try {
    const response = await fetch('/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        label: timerState.label || '',
        durationSeconds,
        startedAt: timerState.startedAt,
        endedAt: new Date().toISOString()
      })
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'The session could not be saved.');

    clearTimer();
    renderStats(payload.stats);
    showAppMessage(`Saved ${formatDuration(durationSeconds, true)} of focused time.`, 'success');
  } catch (error) {
    setTimerError(`${error.message} Your timer is still here—try finishing again.`);
  } finally {
    controls.forEach((button) => { button.disabled = false; });
    elements.finishButton.innerHTML = '<span aria-hidden="true">✓</span> Finish & save';
    updateTimerUi();
  }
}

function cancelTimer() {
  if (window.confirm('Cancel this timer? The elapsed time will not be saved.')) {
    clearTimer();
  }
}

async function loadStats() {
  hideAppMessage();
  try {
    const response = await fetch('/api/stats', { headers: { Accept: 'application/json' } });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'Dashboard data could not be loaded.');
    renderStats(payload);
  } catch (error) {
    showAppMessage(`${error.message} Check that the Noto server is running.`, 'error', true);
  }
}

function setProgress(element, value) {
  const progress = Math.min(100, Math.max(0, Number(value) || 0));
  element.style.width = `${progress}%`;
  const track = element.parentElement;
  track.setAttribute('aria-valuenow', String(Math.round(progress)));
}

function renderActivity(days) {
  const chart = document.getElementById('activity-chart');
  chart.replaceChildren();
  const maximum = Math.max(60, ...days.map((day) => day.durationSeconds));

  for (const day of days) {
    const date = new Date(`${day.date}T12:00:00`);
    const item = document.createElement('div');
    const bar = document.createElement('div');
    const label = document.createElement('span');
    const readableDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(date);
    const height = day.durationSeconds ? Math.max(8, (day.durationSeconds / maximum) * 100) : 3;

    item.className = 'activity-day';
    item.setAttribute('aria-label', `${readableDate}: ${formatDuration(day.durationSeconds, true)}, ${day.sessions} sessions`);
    bar.className = `activity-bar${day.durationSeconds ? '' : ' empty'}`;
    bar.style.height = `${height}%`;
    bar.title = `${readableDate} · ${formatDuration(day.durationSeconds, true)}`;
    label.textContent = date.toLocaleDateString(undefined, { weekday: 'narrow' });
    item.append(bar, label);
    chart.append(item);
  }
}

function renderHistory(sessions) {
  const list = document.getElementById('session-history');
  const empty = document.getElementById('empty-history');
  list.replaceChildren();
  setHidden(empty, sessions.length > 0);
  document.getElementById('history-count').textContent = `${sessions.length} recent`;

  for (const session of sessions) {
    const item = document.createElement('li');
    const icon = document.createElement('span');
    const copy = document.createElement('div');
    const label = document.createElement('strong');
    const date = document.createElement('span');
    const duration = document.createElement('time');
    const endedAt = new Date(session.endedAt);

    icon.className = 'session-icon';
    icon.textContent = '✓';
    label.textContent = session.label || 'Focus session';
    date.textContent = endedAt.toLocaleString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    });
    duration.textContent = formatDuration(session.durationSeconds, true);
    copy.append(label, date);
    item.append(icon, copy, duration);
    list.append(item);
  }
}

function renderStats(data) {
  stats = data;
  document.getElementById('today-duration').textContent = formatDuration(data.today.durationSeconds, true);
  document.getElementById('today-sessions').textContent = data.today.sessions;
  document.getElementById('day-streak').textContent = data.streak.current;
  document.getElementById('best-streak').textContent = data.streak.best;
  document.getElementById('total-hours').textContent = `${data.totalHours.toLocaleString()}h total`;
  document.getElementById('target-session-copy').textContent = `${data.totalSessions} saved ${data.totalSessions === 1 ? 'session' : 'sessions'}`;
  document.getElementById('rank-name').textContent = data.rank.name;
  document.getElementById('rank-icon').className = `rank-icon ${data.rank.color}`;
  document.getElementById('rank-message').textContent = data.rank.next
    ? `${data.rank.next.hoursRemaining.toLocaleString()} hours to ${data.rank.next.name}`
    : 'Highest rank achieved. Remarkable focus.';
  document.getElementById('avg-7').textContent = hoursToDuration(data.averages.last7Days);
  document.getElementById('avg-30').textContent = hoursToDuration(data.averages.last30Days);
  document.getElementById('avg-total').textContent = hoursToDuration(data.averages.allTime);
  document.getElementById('target-hours').textContent = data.targetHours.toLocaleString();
  document.getElementById('target-percent').textContent = `${Math.round(data.targetProgress)}%`;
  elements.targetInput.value = data.targetHours;
  setProgress(document.getElementById('level-bar'), data.rank.progress);
  setProgress(document.getElementById('target-progress'), data.targetProgress);
  renderActivity(data.activity);
  renderHistory(data.recentSessions);
}

function toggleTargetForm(forceOpen) {
  const willOpen = typeof forceOpen === 'boolean' ? forceOpen : elements.targetForm.hidden;
  setHidden(elements.targetForm, !willOpen);
  elements.editTargetButton.setAttribute('aria-expanded', String(willOpen));
  elements.editTargetButton.textContent = willOpen ? 'Close' : 'Edit';
  if (willOpen) elements.targetInput.focus();
}

async function saveTarget(event) {
  event.preventDefault();
  const targetHours = Number(elements.targetInput.value);
  elements.targetError.textContent = '';
  setHidden(elements.targetError, true);

  if (!Number.isFinite(targetHours) || targetHours < 1 || targetHours > 10000) {
    elements.targetError.textContent = 'Enter a target from 1 to 10,000 hours.';
    setHidden(elements.targetError, false);
    return;
  }

  const submitButton = elements.targetForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  submitButton.textContent = 'Saving…';
  try {
    const response = await fetch('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetHours })
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'Target could not be saved.');
    renderStats(payload);
    toggleTargetForm(false);
    showAppMessage('Focus target updated.', 'success');
  } catch (error) {
    elements.targetError.textContent = error.message;
    setHidden(elements.targetError, false);
  } finally {
    submitButton.disabled = false;
    submitButton.textContent = 'Save';
  }
}

elements.startButton.addEventListener('click', startTimer);
elements.pauseButton.addEventListener('click', pauseTimer);
elements.resumeButton.addEventListener('click', resumeTimer);
elements.finishButton.addEventListener('click', finishTimer);
elements.cancelButton.addEventListener('click', cancelTimer);
elements.retryButton.addEventListener('click', loadStats);
elements.editTargetButton.addEventListener('click', () => toggleTargetForm());
elements.targetForm.addEventListener('submit', saveTarget);
document.addEventListener('visibilitychange', updateTimerUi);

document.getElementById('today-date').textContent = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric'
}).format(new Date());
document.getElementById('daily-quote').textContent = quotes[new Date().getDate() % quotes.length];

updateTimerUi();
loadStats();
setInterval(updateTimerUi, 250);
