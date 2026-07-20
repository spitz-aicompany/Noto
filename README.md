# Noto

Noto is a calm, local-first focus timer and progress dashboard. It helps you run focused work sessions and turns the completed sessions into useful, visible momentum—without accounts, cloud services, or a frontend framework.

## What it does

- Runs start, pause, resume, finish, and cancel flows from one dashboard.
- Keeps an active timer across page refreshes.
- Persists completed sessions to `stats.json` using atomic file replacement.
- Derives today’s totals, daily averages, current and best streaks, rank progress, daily target progress, and a 30-day activity history.
- Validates timer transitions and daily targets, with clear errors in both the API and UI.
- Adapts from mobile to desktop and supports keyboard navigation, screen-reader status updates, reduced motion, and high-visibility focus states.

## Run locally

Noto requires Node.js 20 or newer.

```bash
npm install
npm start
```

Open [http://localhost:3000](http://localhost:3000). Data is stored in `stats.json` in the project root. To start fresh, stop the server and replace that file with:

```json
{
  "version": 1,
  "dailyTargetMinutes": 120,
  "sessions": [],
  "activeSession": null
}
```

## Use the timer

1. Select **Start focus**.
2. Pause and resume as needed. The elapsed focused time excludes time spent paused.
3. Select **Finish & save** to add the session to your totals and activity history, or **Cancel** to discard it.
4. Use **Edit target** in Daily progress to set a goal from 1 to 1,440 minutes.

A session must contain at least one second of focused time before it can be finished. All progress metrics update immediately after a session is saved.

## Verify changes

```bash
npm run check
npm test
```

The test suite uses temporary data files and does not modify your `stats.json`.

## API

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/dashboard` | Read timer state and all derived dashboard metrics |
| `POST` | `/api/timer/start` | Start a new session |
| `POST` | `/api/timer/pause` | Pause the running session |
| `POST` | `/api/timer/resume` | Resume the paused session |
| `POST` | `/api/timer/finish` | Finish and persist the active session |
| `POST` | `/api/timer/cancel` | Discard the active session |
| `PATCH` | `/api/settings/target` | Update the daily target with `{ "minutes": 90 }` |

## Stack

- Node.js and Express
- Vanilla HTML, CSS, and JavaScript
- JSON file persistence
- Node’s built-in test runner

## License

MIT
