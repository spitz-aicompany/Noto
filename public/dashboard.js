const elements = Object.fromEntries([...document.querySelectorAll('[id]')].map((element) => [element.id, element]));
const controls = ['start-button', 'pause-button', 'resume-button', 'finish-button', 'cancel-button'].map((id) => elements[id]);
const ringLength = 2 * Math.PI * 104;
let state = null;
let timerTicker = null;
let requestInFlight = false;

function formatDuration(seconds, compact = true) {
  const roundedMinutes = Math.round(seconds / 60);
  if (seconds > 0 && roundedMinutes === 0) return '<1m';
  if (roundedMinutes < 60) return `${roundedMinutes}m`;
  const hours = Math.floor(roundedMinutes / 60);
  const minutes = roundedMinutes % 60;
  return minutes && compact ? `${hours}h ${minutes}m` : `${hours}h`;
}

function formatTimer(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const remainder = total % 60;
  return hours > 0
    ? `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
    : `${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`;
}

function timerElapsed() {
  if (!state?.timer) return 0;
  if (state.timer.status === 'paused') return state.timer.elapsedSeconds;
  const syncedAt = Date.parse(state.timer.serverNow);
  return state.timer.elapsedSeconds + Math.max(0, (Date.now() - syncedAt) / 1000);
}

function updateTimerDisplay() {
  const elapsed = timerElapsed();
  elements['timer-display'].textContent = formatTimer(elapsed);
  const targetSeconds = Math.max(60, (state?.target.minutes || 120) * 60);
  const progress = Math.min(1, elapsed / targetSeconds);
  elements['timer-ring-progress'].style.strokeDashoffset = String(ringLength * (1 - progress));
}

function setTimerControls(timer) {
  const status = timer?.status || 'idle';
  elements['timer-state'].dataset.state = status;
  elements['timer-state'].textContent = status === 'idle' ? 'Ready' : status;
  elements['timer-title'].textContent = status === 'running' ? 'Stay with it.' : status === 'paused' ? 'Take a breath.' : 'Settle in.';
  elements['timer-caption'].textContent = status === 'running' ? 'Focus session in progress' : status === 'paused' ? 'Session paused' : 'Ready when you are';
  elements['start-button'].hidden = status !== 'idle';
  elements['pause-button'].hidden = status !== 'running';
  elements['resume-button'].hidden = status !== 'paused';
  elements['finish-button'].hidden = status === 'idle';
  elements['cancel-button'].hidden = status === 'idle';
  clearInterval(timerTicker);
  timerTicker = status === 'running' ? setInterval(updateTimerDisplay, 250) : null;
  updateTimerDisplay();
}

function setProgress(element, percent) {
  const safePercent = Math.min(100, Math.max(0, Number(percent) || 0));
  element.style.width = `${safePercent}%`;
  element.parentElement.setAttribute('aria-valuenow', String(Math.round(safePercent)));
}

function renderActivity(activity) {
  const hasActivity = activity.length > 0;
  elements['activity-empty'].hidden = hasActivity;
  elements['activity-list'].hidden = !hasActivity;
  if (!hasActivity) {
    elements['activity-list'].replaceChildren();
    return;
  }
  const formatter = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  const items = activity.map((day) => {
    const item = document.createElement('li');
    item.className = 'activity-item';
    const date = document.createElement('span');
    date.className = 'activity-date';
    date.textContent = formatter.format(new Date(`${day.date}T12:00:00`));
    const meta = document.createElement('span');
    meta.className = 'activity-meta';
    meta.textContent = `${day.sessions} ${day.sessions === 1 ? 'session' : 'sessions'}`;
    const duration = document.createElement('span');
    duration.className = 'activity-duration';
    duration.textContent = formatDuration(day.durationSeconds);
    item.append(date, meta, duration);
    return item;
  });
  elements['activity-list'].replaceChildren(...items);
}

function render(data) {
  state = data;
  const totalHours = data.totals.durationSeconds / 3600;
  const rank = data.rank;
  elements['rank-name'].textContent = rank.name;
  elements['rank-badge'].className = `rank-badge ${rank.color}`;
  elements['rank-hours'].textContent = `${formatDuration(data.totals.durationSeconds)} focused`;
  elements['rank-next'].textContent = rank.next ? `${formatDuration(rank.hoursToNext * 3600)} to ${rank.next.name}` : 'Highest rank reached';
  elements['rank-message'].textContent = data.totals.sessions === 0
    ? 'Your first finished session starts the climb.'
    : rank.next ? `Keep your rhythm—${rank.next.name} is the next milestone.` : 'You have reached Noto’s highest rank.';
  setProgress(elements['rank-progress'], rank.progressPercent);

  elements['today-duration'].textContent = formatDuration(data.today.durationSeconds);
  elements['today-sessions'].textContent = String(data.today.sessions);
  elements['target-label'].textContent = `${formatDuration(data.today.durationSeconds)} / ${formatDuration(data.target.minutes * 60)}`;
  elements['target-input'].value = String(data.target.minutes);
  setProgress(elements['target-progress'], data.target.progressPercent);
  elements['current-streak'].textContent = `${data.streak.current} ${data.streak.current === 1 ? 'day' : 'days'}`;
  elements['best-streak'].textContent = `${data.streak.best} ${data.streak.best === 1 ? 'day' : 'days'}`;
  elements['average-7'].textContent = formatDuration(data.averages.last7DaysSeconds);
  elements['average-30'].textContent = formatDuration(data.averages.last30DaysSeconds);
  elements['average-total'].textContent = formatDuration(data.averages.allTimeSeconds);
  elements['total-duration'].textContent = formatDuration(data.totals.durationSeconds);
  elements['total-sessions'].textContent = `${data.totals.sessions} ${data.totals.sessions === 1 ? 'session' : 'sessions'}`;
  renderActivity(data.activity);
  setTimerControls(data.timer);
  document.title = data.timer?.status === 'running' ? `${formatTimer(timerElapsed())} — Noto` : 'Noto — Focus with intention';
}

function showError(message) {
  elements['error-message'].textContent = message;
  elements['error-banner'].hidden = false;
  elements['error-banner'].scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function clearError() {
  elements['error-banner'].hidden = true;
  elements['error-message'].textContent = '';
}

async function request(url, options = {}) {
  const response = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...options });
  let payload;
  try { payload = await response.json(); } catch { payload = null; }
  if (!response.ok) throw new Error(payload?.error || 'Noto could not complete that request.');
  return payload;
}

async function perform(action, successText) {
  if (requestInFlight) return;
  requestInFlight = true;
  controls.forEach((button) => { button.disabled = true; });
  clearError();
  try {
    render(await request(`/api/timer/${action}`, { method: 'POST' }));
    elements['success-message'].textContent = successText;
  } catch (error) {
    showError(error.message);
  } finally {
    requestInFlight = false;
    controls.forEach((button) => { button.disabled = false; });
  }
}

elements['start-button'].addEventListener('click', () => perform('start', 'Focus session started.'));
elements['pause-button'].addEventListener('click', () => perform('pause', 'Focus session paused.'));
elements['resume-button'].addEventListener('click', () => perform('resume', 'Focus session resumed.'));
elements['finish-button'].addEventListener('click', () => perform('finish', 'Focus session finished and saved.'));
elements['cancel-button'].addEventListener('click', () => {
  if (window.confirm('Cancel this session? Its elapsed time will not be saved.')) perform('cancel', 'Focus session cancelled.');
});
elements['dismiss-error'].addEventListener('click', clearError);
elements['edit-target-button'].addEventListener('click', () => {
  const opening = elements['target-form'].hidden;
  elements['target-form'].hidden = !opening;
  elements['edit-target-button'].setAttribute('aria-expanded', String(opening));
  elements['edit-target-button'].textContent = opening ? 'Close' : 'Edit target';
  if (opening) elements['target-input'].focus();
});
elements['target-form'].addEventListener('submit', async (event) => {
  event.preventDefault();
  const minutes = Number(elements['target-input'].value);
  elements['target-error'].textContent = '';
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) {
    elements['target-error'].textContent = 'Enter a whole number from 1 to 1,440.';
    elements['target-input'].focus();
    return;
  }
  try {
    render(await request('/api/settings/target', { method: 'PATCH', body: JSON.stringify({ minutes }) }));
    elements['target-form'].hidden = true;
    elements['edit-target-button'].setAttribute('aria-expanded', 'false');
    elements['edit-target-button'].textContent = 'Edit target';
    elements['success-message'].textContent = 'Daily target updated.';
  } catch (error) {
    elements['target-error'].textContent = error.message;
  }
});

elements['today-label'].textContent = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'short', day: 'numeric' }).format(new Date());
request('/api/dashboard').then(render).catch((error) => showError(`${error.message} Refresh the page to try again.`));
