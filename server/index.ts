import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';

if (fs.existsSync('.env') && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile('.env');
}

const PORT = Number.parseInt(process.env.PORT ?? '3001', 10);

let app: ReturnType<typeof createApp>;
try {
  app = createApp();
} catch (err) {
  const message = err instanceof Error ? err.message : 'Failed to initialize application';
  console.error(`[Startup Error] ${message}`);
  process.exit(1);
}

// Serve built React frontend in production
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const clientDistPath = path.resolve(__dirname, '../../dist');

if (process.env.NODE_ENV === 'production') {
  app.use(express.static(clientDistPath));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(clientDistPath, 'index.html'));
  });
}

app.listen(PORT, () => {
  console.log(`Annapoorna Tiffin Centre API listening on http://localhost:${PORT}`);
});
