const express = require('express');
const path = require('path');
const { FocusStore, StoreError } = require('./lib/focus-store');

function createApp(options = {}) {
  const app = express();
  const store = options.store || new FocusStore(options.statsPath || path.join(__dirname, 'stats.json'));

  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));
  app.use(express.static(path.join(__dirname, 'public')));

  const route = (handler) => (req, res, next) => {
    try {
      res.json(handler(req));
    } catch (error) {
      next(error);
    }
  };

  app.get('/api/dashboard', route(() => store.summary()));
  app.post('/api/timer/start', route(() => store.start()));
  app.post('/api/timer/pause', route(() => store.pause()));
  app.post('/api/timer/resume', route(() => store.resume()));
  app.post('/api/timer/finish', route(() => store.finish()));
  app.post('/api/timer/cancel', route(() => store.cancel()));
  app.patch('/api/settings/target', route((req) => store.updateTarget(req.body?.minutes)));

  app.use('/api', (req, res) => res.status(404).json({ error: 'API endpoint not found.' }));
  app.use((error, req, res, next) => {
    if (error instanceof StoreError) return res.status(error.status).json({ error: error.message });
    if (error instanceof SyntaxError && 'body' in error) return res.status(400).json({ error: 'Request body must be valid JSON.' });
    console.error(error);
    return res.status(500).json({ error: 'Noto could not save your changes. Please try again.' });
  });

  return app;
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  createApp().listen(port, () => console.log(`Noto is ready at http://localhost:${port}`));
}

module.exports = { createApp };
