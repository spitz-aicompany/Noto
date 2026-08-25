(() => {
  'use strict';
  const STORAGE_KEY = 'noto.activeTimer.v1';
  const $ = id => document.getElementById(id);
  const elements = {
    alert: $('app-alert'), timerTitle: $('timer-title'), timerStatus: $('timer-status'), display: $('timer-display'),
    ring: $('ring-progress'), title: $('session-title'), start: $('start-button'), pause: $('pause-button'),
    finish: $('finish-button'), cancel: $('cancel-button'), note: $('timer-note'), targetForm: $('target-form'),
    targetInput: $('target-hours'), targetError: $('target-error')
  };
  const circumference = 2 * Math.PI * 112;
  let timer = null;
  elements.ring.style.strokeDasharray = String(circumference);
  $('header-date').textContent = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date());

  function localDate(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function formatDuration(totalMinutes, compact = false) {
    const rawMinutes = Math.max(0, Number(totalMinutes) || 0);
    const minutes = Math.round(rawMinutes);
    if (rawMinutes > 0 && minutes === 0) return '<1m';
    const hours = Math.floor(minutes / 60);
    const remainder = minutes % 60;
    if (!hours) return `${remainder}m`;
    if (!remainder) return `${hours}h`;
    return compact ? `${hours}h ${remainder}m` : `${hours} hr ${remainder} min`;
  }

  function formatClock(seconds) {
    const safe = Math.max(0, Math.floor(seconds));
    const hours = Math.floor(safe / 3600);
    const minutes = Math.floor((safe % 3600) / 60);
    const secs = safe % 60;
    return hours
      ? `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
      : `${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  async function request(url, options) {
    const response = await fetch(url, { ...options, headers: { 'Content-Type': 'application/json', ...(options?.headers || {}) } });
    let payload = {};
    try { payload = await response.json(); } catch (_) { /* Use the generic error below. */ }
    if (!response.ok) throw new Error(payload.details?.join('. ') || payload.error || 'Something went wrong');
    return payload;
  }

  function showAlert(message) {
    elements.alert.textContent = message;
    elements.alert.hidden = false;
    elements.alert.focus();
  }
  function clearAlert() { elements.alert.hidden = true; elements.alert.textContent = ''; }
  function elapsedSeconds() {
    if (!timer) return 0;
    const active = timer.accumulatedMs + (timer.state === 'running' ? Date.now() - timer.resumedAt : 0);
    return Math.max(0, Math.floor(active / 1000));
  }
  function saveTimer() {
    if (timer) localStorage.setItem(STORAGE_KEY, JSON.stringify(timer));
    else localStorage.removeItem(STORAGE_KEY);
  }
  function renderTimer() {
    const seconds = elapsedSeconds();
    elements.display.textContent = formatClock(seconds);
    elements.ring.style.strokeDashoffset = String(circumference * (1 - ((seconds % 3600) / 3600)));
    const active = Boolean(timer);
    const running = timer?.state === 'running';
    elements.title.disabled = active;
    elements.start.hidden = active;
    elements.pause.hidden = !active;
    elements.finish.hidden = !active;
    elements.cancel.hidden = !active;
    elements.pause.textContent = running ? 'Pause' : 'Resume';
    elements.timerStatus.textContent = running ? 'Focusing' : active ? 'Paused' : 'Ready';
    elements.timerStatus.classList.toggle('active', running);
    elements.timerTitle.textContent = running ? 'You’re in focus mode' : active ? 'Session paused' : 'Ready when you are';
    elements.note.textContent = running ? 'Stay with the task. You can pause whenever you need.'
      : active ? 'Paused time is not added to your session.' : 'Your session is saved only when you finish it.';
  }
  function restoreTimer() {
    try {
      const stored = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (stored && ['running', 'paused'].includes(stored.state) && Number.isFinite(stored.accumulatedMs) &&
          Number.isFinite(stored.resumedAt) && typeof stored.startedAt === 'string') {
        timer = stored;
        elements.title.value = stored.title || '';
      }
    } catch (_) { localStorage.removeItem(STORAGE_KEY); }
    renderTimer();
    window.setInterval(() => { if (timer?.state === 'running') { renderTimer(); saveTimer(); } }, 1000);
  }

  elements.start.addEventListener('click', () => {
    clearAlert();
    const now = Date.now();
    timer = { state: 'running', title: elements.title.value.trim(), startedAt: new Date(now).toISOString(), resumedAt: now, accumulatedMs: 0 };
    saveTimer();
    renderTimer();
  });
  elements.pause.addEventListener('click', () => {
    if (!timer) return;
    if (timer.state === 'running') {
      timer.accumulatedMs += Date.now() - timer.resumedAt;
      timer.state = 'paused';
    } else {
      timer.state = 'running';
      timer.resumedAt = Date.now();
    }
    saveTimer();
    renderTimer();
  });
  elements.cancel.addEventListener('click', () => {
    if (!timer) return;
    if (elapsedSeconds() >= 60 && !window.confirm('Cancel this session? Its time will not be saved.')) return;
    timer = null;
    elements.title.value = '';
    saveTimer();
    renderTimer();
  });
  elements.finish.addEventListener('click', async () => {
    if (!timer) return;
    const durationSeconds = elapsedSeconds();
    if (durationSeconds < 1) {
      elements.note.textContent = 'Focus for at least one second before finishing.';
      return;
    }
    clearAlert();
    elements.finish.disabled = true;
    elements.finish.textContent = 'Saving…';
    try {
      const payload = await request('/api/sessions', {
        method: 'POST',
        body: JSON.stringify({ durationSeconds, startedAt: timer.startedAt, endedAt: new Date().toISOString(), localDate: localDate(), title: timer.title })
      });
      timer = null;
      elements.title.value = '';
      saveTimer();
      renderTimer();
      renderStats(payload.stats);
      elements.note.textContent = 'Session saved. Nice work.';
    } catch (error) {
      showAlert(`Your session is still here, but it could not be saved. ${error.message}`);
    } finally {
      elements.finish.disabled = false;
      elements.finish.textContent = 'Finish & save';
    }
  });

  function renderActivity(sessions) {
    const container = $('activity-history');
    if (!sessions.length) {
      container.innerHTML = '<div class="empty-state"><span aria-hidden="true">◷</span><strong>No sessions yet</strong><p>Finish your first focus session and it will appear here.</p></div>';
      return;
    }
    container.replaceChildren(...sessions.map(session => {
      const row = document.createElement('div');
      row.className = 'activity-row';
      const title = document.createElement('div');
      const marker = document.createElement('span');
      marker.className = 'activity-marker';
      marker.setAttribute('aria-hidden', 'true');
      marker.textContent = '✓';
      const text = document.createElement('span');
      const strong = document.createElement('strong');
      strong.textContent = session.title || 'Focus session';
      const small = document.createElement('small');
      small.textContent = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(session.endedAt));
      text.append(strong, small);
      title.append(marker, text);
      const duration = document.createElement('b');
      duration.textContent = formatDuration(session.durationSeconds / 60, true);
      row.append(title, duration);
      return row;
    }));
  }

  function renderStats(data) {
    $('rank-name').textContent = data.rank.name;
    $('rank-chip').className = `rank-chip ${data.rank.color}`;
    $('total-hours').textContent = formatDuration(data.totalMinutes, true);
    $('rank-message').textContent = data.rank.nextName ? `${data.rank.hoursToNext} hours to ${data.rank.nextName}` : 'Highest rank achieved';
    $('rank-progress').style.width = `${data.rank.progress}%`;
    $('rank-progress').parentElement.setAttribute('aria-valuenow', String(Math.round(data.rank.progress)));
    $('day-streak').textContent = data.streak.current;
    $('best-streak').textContent = data.streak.best;
    $('today-sessions').textContent = data.today.sessions;
    $('today-duration').textContent = formatDuration(data.today.durationMinutes, true);
    $('avg-7').textContent = `${formatDuration(data.averages.last7Days, true)} / day`;
    $('avg-30').textContent = `${formatDuration(data.averages.last30Days, true)} / day`;
    $('avg-total').textContent = `${formatDuration(data.averages.activeDay, true)} / day`;
    $('target-summary').textContent = `${formatDuration(data.totalMinutes, true)} of ${data.targetHours}h`;
    $('target-percent').textContent = `${Math.round(data.targetProgress)}%`;
    $('target-progress').style.width = `${data.targetProgress}%`;
    $('target-progress').parentElement.setAttribute('aria-valuenow', String(Math.round(data.targetProgress)));
    elements.targetInput.value = data.targetHours;
    $('total-sessions').textContent = `${data.totalSessions} ${data.totalSessions === 1 ? 'session' : 'sessions'}`;
    renderActivity(data.activityHistory);
  }

  elements.targetForm.addEventListener('submit', async event => {
    event.preventDefault();
    elements.targetError.textContent = '';
    const value = Number(elements.targetInput.value);
    if (!Number.isFinite(value) || value <= 0 || value > 10000) {
      elements.targetError.textContent = 'Enter a target between 0.1 and 10,000 hours.';
      elements.targetInput.focus();
      return;
    }
    const submit = elements.targetForm.querySelector('button');
    submit.disabled = true;
    try { renderStats(await request('/api/settings/target', { method: 'PUT', body: JSON.stringify({ targetHours: value, localDate: localDate() }) })); }
    catch (error) { elements.targetError.textContent = error.message; }
    finally { submit.disabled = false; }
  });

  async function loadStats() {
    clearAlert();
    try { renderStats(await request(`/api/stats?localDate=${localDate()}`)); }
    catch (error) { showAlert(`We couldn’t load your focus data. ${error.message}`); }
  }
  restoreTimer();
  loadStats();
  window.addEventListener('beforeunload', saveTimer);
})();
