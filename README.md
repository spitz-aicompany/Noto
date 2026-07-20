# Noto

Noto is a focused, local-first productivity timer and session tracker. Start, pause, resume, finish, or cancel a focus block from one responsive dashboard; completed sessions become a durable activity history and roll into totals, calendar-day averages, streaks, ranks, and a configurable long-term target.

## Run locally

Requires Node.js 18 or newer.

```bash
npm install
npm start
```

Open [http://localhost:3000](http://localhost:3000). Data is stored in `stats.json`. The running timer is kept in the browser so refreshing the page does not lose an active or paused session.

To use another port:

```bash
PORT=4000 npm start
```

## Use Noto

1. Optionally name the work you are about to do, then select **Start focus**.
2. Pause and resume as needed. Paused time is excluded.
3. Select **Finish & save** to add the session to your history, or **Cancel** to discard it.
4. Edit the long-term target from its card. Targets must be between 1 and 10,000 hours.

Ranks are based on total focused time. Seven- and 30-day averages include inactive calendar days; the active-day average only includes dates with a completed session. A current streak remains active through the day after the latest session, giving you the rest of today to keep it going.

## Test

```bash
npm test
```

The test suite covers session validation and persistence, target updates, aggregate calculations, streaks, averages, ranks, and the empty dashboard response.

## Data and API

Noto uses a small Express server and vanilla HTML, CSS, and JavaScript. Writes to `stats.json` use a temporary file and atomic rename to avoid leaving partial JSON behind.

- `GET /api/stats` returns calculated dashboard data and recent sessions.
- `POST /api/sessions` validates and saves a completed session.
- `PUT /api/target` validates and updates the long-term hours target.

Keep `stats.json` backed up if the history matters to you. Noto is currently single-user and local; it does not include authentication or cloud sync.

## License

MIT
