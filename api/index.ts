import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApp } from '../server/app.js';

let cachedApp: ReturnType<typeof createApp> | null = null;

export default function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    if (!cachedApp) {
      cachedApp = createApp();
    }
    return cachedApp(req as Parameters<ReturnType<typeof createApp>>[0], res as Parameters<ReturnType<typeof createApp>>[1]);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Server initialization failed.';
    console.error('[Vercel Handler Error]', message);
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: message }));
  }
}
