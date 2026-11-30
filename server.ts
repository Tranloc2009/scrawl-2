import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { loadConfig } from './server/config';
import { initDatabase } from './server/db/database';
import { resolveConfinedPath } from './server/security/ssrf';
import { ScoutWorkerEngine } from './server/crawler/worker';
import { createApiRouter } from './server/routes/api';

async function startServer() {
  const config = loadConfig();
  const db = initDatabase(config.dbPath);
  const worker = new ScoutWorkerEngine(db, config);
  worker.start();

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '4mb' }));

  // Mount REST API
  app.use('/api', createApiRouter(db, config, worker));

  // Serve processed local store images safely (outside SQLite, strict path confinement)
  app.get('/media/*', (req, res) => {
    const relPath = String((req.params as Record<string, string>)[0] || '');
    try {
      const absPath = resolveConfinedPath(config.imageDir, relPath);
      if (!fs.existsSync(absPath) || !fs.statSync(absPath).isFile()) {
        res.status(404).end();
        return;
      }
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.sendFile(absPath);
    } catch {
      res.status(403).end();
    }
  });

  // Mount Vite middleware in development or serve built dist/ in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const desktop = process.env.SCOUT_DESKTOP === '1';
  const host = desktop || process.env.LOCALFIT_SCOUT_URL ? '127.0.0.1' : '0.0.0.0';
  const server = app.listen(config.port, host, () => {
    const address = server.address();
    if (address && typeof address !== 'string') {
      console.log(`[Localfit Scout Engine] Server listening on http://${host}:${address.port}`);
      if (desktop) process.send?.({ port: address.port });
    }
  });

  const gracefulShutdown = (signal: string) => {
    console.log(`[Localfit Scout Engine] Received ${signal}, shutting down gracefully...`);
    worker.stop();
    server.close(() => {
      try {
        db.close();
      } catch {
        // ignore
      }
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
  if (desktop) process.on('disconnect', () => gracefulShutdown('desktop closed'));
}

startServer().catch((err) => {
  console.error('[Localfit Scout Engine] Fatal startup error:', err);
  process.exit(1);
});
