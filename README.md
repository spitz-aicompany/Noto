# Noto

Noto is a minimalist focus timer and progress dashboard for building consistent deep-work habits. The timer lives directly on the dashboard, so starting a session and seeing its impact are one continuous workflow.

## What it does

- Starts, pauses, resumes, finishes, and cancels focus sessions from the dashboard
- Restores an active timer after a refresh or accidental tab close
- Persists completed sessions to a local JSON store
- Calculates total time, daily averages, current and best streaks, ranks, targets, and recent activity
- Validates API input and shows save/load errors without discarding an active timer
- Adapts to desktop and mobile layouts and supports keyboard navigation and reduced motion

## Run locally

Noto requires Node.js 18 or newer.

```bash
npm install
npm start
```

Open [http://localhost:3000](http://localhost:3000).

The app stores data in `stats.json`. The included file preserves the original project's 14-hour historical baseline. New completed sessions are appended to its `sessions` array. Writes use a temporary file and atomic rename so an interrupted write does not leave partial JSON.

## Using the dashboard

1. Optionally name the task in **What are you focusing on?**
2. Select **Start focus**.
3. Use **Pause** and **Resume** as needed; paused time is excluded.
4. Select **Finish & save** to persist the session and refresh every dashboard metric.
5. Select **Cancel** to discard the active session.

The previous `/timer.html` URL redirects to the integrated timer on the dashboard.

Daily averages include zero-focus days in their 7- and 30-day windows. The active-day average includes only dates with saved sessions. A current streak remains active through the day after the most recent focus day, so a user does not lose yesterday's streak before they have had a chance to focus today.

## Tests

```bash
npm test
```

The test suite covers metric calculations, streaks and ranks, session validation and persistence, target validation and persistence, activity history, and migration of the original totals.

## API

- `GET /api/stats?localDate=YYYY-MM-DD` — calculated dashboard data
- `POST /api/sessions` — validate and persist a completed session
- `PUT /api/settings/target` — update the focus-hour target

## Stack

- Node.js and Express
- Vanilla HTML, CSS, and JavaScript
- JSON file persistence
- Node's built-in test runner

## License

MIT
