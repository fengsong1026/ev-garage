import { resolve } from 'node:path';
import { createAppServer } from './app';

export function startServer(): void {
  const port = Number(process.env.GARAGE_API_PORT ?? 43173);
  const dataDir = resolve(process.env.GARAGE_DATA_DIR ?? 'data');
  const modelsDir = resolve(process.env.GARAGE_MODELS_DIR ?? 'web/public/models');
  const backupDir = resolve(process.env.GARAGE_BACKUP_DIR ?? 'backups');
  const server = createAppServer({ dataDir, modelsDir, backupDir });
  server.listen(port, '127.0.0.1', () => {
    console.log('[startServer] 本机 API 已监听', { port });
  });
}

const entry = process.argv[1] ?? '';
if (entry.endsWith('server/main.ts') || entry.endsWith('server/main.js')) {
  startServer();
}
