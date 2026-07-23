# Noto

Noto is a focused, session-based productivity tracker. Its single dashboard combines a persistent timer with daily progress, averages, streaks, ranks, targets, and a 14-day activity history.

## What it does

- Starts, pauses, resumes, finishes, and cancels focus sessions from the dashboard
- Restores an active or paused timer after a browser refresh
- Persists completed sessions to a local JSON file
- Calculates today’s focus, lifetime totals, 7- and 30-day daily averages, all-time average, current and best streaks, rank progress, and target progress
- Shows a 14-day activity chart and recent session history
- Lets you update the lifetime focus target
- Provides server- and client-side validation with visible error states
- Uses atomic file replacement to avoid partially written JSON

## Requirements

- Node.js 20 or newer
- npm

## Run locally

```bash
npm install
npm start
```

Open [http://localhost:3000](http://localhost:3000). The legacy `/timer.html` route redirects to the dashboard because the timer is now integrated there.

Completed sessions are stored in `stats.json`. Noto keeps the repository’s original 14-hour total as `legacyTotalSeconds`; new session history and time are added to that baseline. Daily averages and activity history use saved sessions because the baseline has no date information. To start with an empty profile, stop the server and set `legacyTotalSeconds` to `0` and `sessions` to `[]`.

To use a different port:

```bash
PORT=4000 npm start
```

## Test

```bash
npm test
```

The test suite covers calculations, validation, atomic JSON persistence, session creation, target updates, and API error responses.

## Data format

`stats.json` is intentionally simple and local:

```json
{
  "version": 1,
  "targetHours": 200,
  "legacyTotalSeconds": 50400,
  "sessions": [
    {
      "id": "generated-uuid",
      "label": "Write project outline",
      "durationSeconds": 1500,
      "startedAt": "2026-07-23T14:00:00.000Z",
      "endedAt": "2026-07-23T14:25:00.000Z"
    }
  ]
}
```

## API

- `GET /api/stats` — calculated dashboard data
- `POST /api/sessions` — validate and save a completed session
- `PATCH /api/settings` — update `targetHours`

The old `GET /stats` endpoint remains as a read-only compatibility alias.

## Tech stack

- Node.js and Express
- Vanilla JavaScript
- HTML and CSS
- Node’s built-in test runner

## License

MIT
