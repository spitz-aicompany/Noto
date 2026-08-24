const express = require('express');
const path = require('path');
const { JsonStore } = require('./store');
const { calculateStats, validateSession, validateTarget } = require('./stats-engine');

function createApp(options = {}) {
  const statsPath = options.statsPath || path.join(__dirname, 'stats.json');
  const store = options.store || new JsonStore(statsPath);
  const now = options.now || (() => new Date());
  const app = express();

  app.use(express.json({ limit: '16kb' }));
  app.use(express.static(path.join(__dirname, 'public')));

  app.get('/api/stats', (_req, res) => res.json(calculateStats(store.get(), now())));

  app.post('/api/sessions', async (req, res, next) => {
    const validation = validateSession(req.body, now());
    if (!validation.ok) return res.status(400).json({ error: validation.error });
    try {
      const session = {
        id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`,
        ...validation.value
      };
      const data = await store.update(current => ({
        ...current,
        sessions: [...current.sessions, session]
      }));
      return res.status(201).json({ session, stats: calculateStats(data, now()) });
    } catch (error) {
      return next(error);
    }
  });

  app.put('/api/target', async (req, res, next) => {
    const validation = validateTarget(req.body && req.body.targetHours);
    if (!validation.ok) return res.status(400).json({ error: validation.error });
    try {
      const data = await store.update(current => ({ ...current, targetHours: validation.value }));
      return res.json(calculateStats(data, now()));
    } catch (error) {
      return next(error);
    }
  });

  app.use('/api', (_req, res) => res.status(404).json({ error: 'API endpoint not found.' }));
  app.use((error, _req, res, _next) => {
    if (error && error.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Request body must be valid JSON.' });
    }
    console.error(error);
    return res.status(500).json({ error: 'Noto could not save your data. Please try again.' });
  });
  return app;
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  createApp().listen(port, () => console.log(`Noto is ready at http://localhost:${port}`));
}

module.exports = { createApp };
