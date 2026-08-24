# Noto

Noto is a local-first focus timer and progress dashboard built with Node, Express, and vanilla JavaScript. The timer lives directly on the dashboard, so starting focused work and seeing its impact are part of one workflow.

## Features

- Start, pause, resume, finish, or cancel a focus session from the dashboard
- Restore an in-progress timer after a reload or accidental tab close
- Persist completed sessions to JSON using queued, atomic writes
- Calculate today/all-time totals, 7-day and 30-day daily averages, current/best streaks, rank progress, target progress, and recent activity
- Edit the long-term focus target with client- and server-side validation
- Responsive, keyboard-accessible UI with visible loading, validation, save, and error states

## Run locally

Requirements: Node.js 18 or newer.

```bash
npm install
npm start
```

Open [http://localhost:3000](http://localhost:3000).

## Use Noto

1. Optionally describe what you are working on.
2. Select **Start focus**. Pause and resume as needed.
3. Select **Finish & save** to add the elapsed time to your dashboard, or **Cancel** to discard it.
4. Use **Edit target** to change your long-term hours goal.

Only finished sessions are recorded. Active timer state is held in browser storage so it can survive a reload; completed sessions and the target are stored in `stats.json`. The `baselineSeconds` value preserves totals imported from Noto's earlier data format but does not create fictional activity history.

## Data and API

`stats.json` uses this shape:

```json
{
  "version": 1,
  "targetHours": 200,
  "baselineSeconds": 50400,
  "sessions": []
}
```

The app exposes:

- `GET /api/stats` — calculated dashboard data
- `POST /api/sessions` — validate and save a completed session
- `PUT /api/target` — validate and update the hours target

Writes go to a temporary file and are renamed into place only after completion. Updates are queued to avoid overlapping writes.

## Tests

```bash
npm test
```

The test suite covers metric calculation, streak behavior, rank/target progress, request validation, and on-disk API persistence.
