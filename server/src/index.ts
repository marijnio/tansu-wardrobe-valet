import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import './services/sharpConfig.js';
import { config } from './config.js';
import { getDb } from './db/index.js';
import { getSettings } from './db/repositories.js';
import { authMiddleware } from './middleware/auth.js';
import { garmentRoutes } from './routes/garments.js';
import { outfitRoutes } from './routes/outfits.js';
import { systemRoutes } from './routes/system.js';
import { valetChatRoutes } from './routes/valetChat.js';
import { valetRoutes } from './routes/valets.js';
import {
  LlmError,
  getResolvedLlmSettings,
  isGeminiNeonAvailable,
  resolveEffectiveLlmMode,
} from './services/llm.js';
import { reconcileValetRoster } from './services/valets.js';

// Initialize SQLite database & migrations at startup
getDb();
reconcileValetRoster();

const app = new Hono();

app.onError((err, c) => {
  if (err instanceof LlmError) {
    console.error(
      `[tansu-server] LLM error (${err.status}) on ${c.req.method} ${c.req.path}:`,
      err.message
    );
    return c.json({ error: err.message }, err.status);
  }
  console.error(
    `[tansu-server] Unhandled error on ${c.req.method} ${c.req.path}:`,
    err
  );
  return c.json({ error: 'Internal server error' }, 500);
});

// Enforce optional password auth across /api/*
app.use('/api/*', authMiddleware);

// Mount modular API routes under /api
const api = new Hono();
api.route('/', systemRoutes);
api.route('/', valetRoutes);
api.route('/', garmentRoutes);
api.route('/', outfitRoutes);
api.route('/', valetChatRoutes);
app.route('/api', api);

// Serve static SPA and assets in production when client/dist exists
if (fs.existsSync(config.clientDistDir)) {
  app.use(
    '*',
    serveStatic({
      root: path.relative(process.cwd(), config.clientDistDir) || '.',
    })
  );

  // SPA fallback for client-side routes (non-/api paths)
  const indexHtmlPath = path.join(config.clientDistDir, 'index.html');
  app.get('*', (c) => {
    if (c.req.path.startsWith('/api')) {
      return c.json({ error: 'Not found' }, 404);
    }
    const html = fs.readFileSync(indexHtmlPath, 'utf8');
    return c.html(html);
  });
} else {
  // Dev mode fallback when Vite serves the frontend separately
  app.use(
    '/assets/*',
    serveStatic({
      root: path.relative(
        process.cwd(),
        path.join(config.clientPublicAssetsDir, '..')
      ),
    })
  );
}

const startupSettings = getSettings();
const effectiveDefaultMode = resolveEffectiveLlmMode(startupSettings);
const llmInfo = getResolvedLlmSettings({ llmMode: effectiveDefaultMode });
const neonNote =
  isGeminiNeonAvailable() && llmInfo.model !== 'gemini-4-neon'
    ? ' (gemini-4-neon available)'
    : '';
console.log(
  `[tansu] Starting server on port ${config.port} | auth=${config.authMode} | llm=${llmInfo.provider} (${llmInfo.configured ? llmInfo.model : 'not configured'})${neonNote} | data=${config.dataDir}`
);

const server = serve({
  fetch: app.fetch,
  port: config.port,
});

if (server instanceof http.Server) {
  // Keep connections alive slightly longer than typical reverse-proxy timeouts
  // (e.g., Synology DSM nginx 60s) to avoid intermittent 502 keep-alive races.
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
}
