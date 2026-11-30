import { createReadStream, existsSync } from 'node:fs';
import { chmod, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { listChargeMonths, listChargesInMonth, readChargeMonthStats } from '../../domains/charge/query';
import { buildReplayCatalog, listTripRows, readTripDetail, readVehicleSummary } from '../../domains/trip/query';
import { rebuildAllVehicles, rebuildProjection } from '../project';
import { createDataPackage, importDataPackage, packageFileStamp } from '../../platform/package/data-package';
import { CPackageError, type TPackageErrorCode } from '../../platform/package/error';
import { MAX_UPLOAD_BYTES } from '../../platform/package/archive';
import { readCoverage } from '../../platform/projection';
import { DATABASE_FILE, openDatabase } from '../../platform/sqlite';
import { isVehicleId, listVehicleIds, vehicleDir, vehicleDirExists } from '../../platform/vehicle';
import { isTrustedLocalRequest } from './guard';

export interface IServerOptions {
  dataDir: string;
  modelsDir: string;
  backupDir?: string;
}

const MAX_JSON_BYTES = 64 * 1024;

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function statusForPackageError(code: TPackageErrorCode): number {
  switch (code) {
    case 'busy':
      return 409;
    case 'too-large':
      return 413;
    case 'bad-passphrase':
    case 'passphrase-required':
    case 'not-a-package':
    case 'invalid-package':
    case 'manifest-unsupported':
    case 'unsafe-archive':
    case 'archive-failed':
      return 400;
    default:
      return 500;
  }
}

async function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    size += buffer.length;
    if (size > limit) throw new CPackageError('too-large');
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
}

function parseExportBody(raw: Buffer): { passphrase: string; encrypt: boolean } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.toString('utf8'));
  } catch {
    throw new CPackageError('invalid-package');
  }
  const record = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  return {
    passphrase: typeof record.passphrase === 'string' ? record.passphrase : '',
    encrypt: record.encrypt !== false,
  };
}

async function listModels(modelsDir: string): Promise<Array<{ url: string; label: string }>> {
  try {
    const names = await readdir(modelsDir);
    return names
      .filter((name) => name.toLowerCase().endsWith('.glb') && !name.includes('..') && !name.includes('/'))
      .sort()
      .map((name) => ({ url: `/models/${name}`, label: name.replace(/\.glb$/i, '') }));
  } catch {
    return [];
  }
}

function vehicleRest(path: string): { vid: string; rest: string } | null {
  const prefix = '/api/vehicles/';
  if (!path.startsWith(prefix)) return null;
  const tail = path.slice(prefix.length);
  const slash = tail.indexOf('/');
  const encoded = slash === -1 ? tail : tail.slice(0, slash);
  const rest = slash === -1 ? '' : tail.slice(slash);
  try {
    return { vid: decodeURIComponent(encoded), rest };
  } catch {
    return null;
  }
}

export function createAppServer(options: IServerOptions): Server {
  const databases = new Map<string, DatabaseSync>();

  function closeDatabases(): void {
    for (const database of databases.values()) database.close();
    databases.clear();
  }

  async function projection(vid: string): Promise<DatabaseSync | null> {
    if (!isVehicleId(vid) || !(await vehicleDirExists(options.dataDir, vid))) return null;
    const directory = vehicleDir(options.dataDir, vid);
    const databasePath = join(directory, DATABASE_FILE);
    const existing = databases.get(vid);
    if (existing && existsSync(databasePath)) return existing;
    existing?.close();
    if (!existsSync(databasePath)) await rebuildProjection(directory);
    const opened = openDatabase(databasePath);
    databases.set(vid, opened);
    return opened;
  }

  async function refreshProjection(): Promise<void> {
    closeDatabases();
    await rebuildAllVehicles(options.dataDir);
  }

  async function coverageCounts(): Promise<{ tripCount: number; chargeCount: number }> {
    let tripCount = 0;
    let chargeCount = 0;
    for (const vid of await listVehicleIds(options.dataDir)) {
      const db = await projection(vid);
      if (!db) continue;
      const coverage = readCoverage(db);
      tripCount += coverage.find((row) => row.domain === 'trip')?.recordCount ?? 0;
      chargeCount += coverage.find((row) => row.domain === 'charge')?.recordCount ?? 0;
    }
    return { tripCount, chargeCount };
  }

  async function handlePackageExport(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const { passphrase, encrypt } = parseExportBody(await readBody(req, MAX_JSON_BYTES));
    const dir = await mkdtemp(join(tmpdir(), 'garage-export-'));
    try {
      await chmod(dir, 0o700);
      const filename = `ev-garage-package-${packageFileStamp()}${encrypt ? '.tar.gz.enc' : '.tar.gz'}`;
      const outFile = join(dir, filename);
      await createDataPackage({ dataDir: options.dataDir, outFile, passphrase, encrypt });
      const info = await stat(outFile);
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Length', String(info.size));
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Cache-Control', 'no-store');
      res.on('close', () => {
        void rm(dir, { recursive: true, force: true });
      });
      const stream = createReadStream(outFile);
      stream.on('error', () => {
        res.destroy();
        void rm(dir, { recursive: true, force: true });
      });
      stream.pipe(res);
    } catch (error) {
      await rm(dir, { recursive: true, force: true });
      throw error;
    }
  }

  async function handlePackageImport(req: IncomingMessage): Promise<{ backupFile?: string; tripCount: number; chargeCount: number }> {
    const contentType = req.headers['content-type'] ?? '';
    if (!contentType.toLowerCase().startsWith('multipart/form-data')) {
      throw new CPackageError('invalid-package');
    }
    const raw = await readBody(req, MAX_UPLOAD_BYTES + 1024 * 1024);
    const form = await new Response(new Uint8Array(raw), {
      headers: { 'content-type': contentType },
    }).formData();
    const file = form.get('file');
    const passphrase = typeof form.get('passphrase') === 'string' ? String(form.get('passphrase')) : '';
    const mode = form.get('mode') === 'replace' ? 'replace' : 'merge';
    if (!(file instanceof File) || file.size === 0) throw new CPackageError('invalid-package');
    if (file.size > MAX_UPLOAD_BYTES) throw new CPackageError('too-large');

    const dir = await mkdtemp(join(tmpdir(), 'garage-upload-'));
    try {
      await chmod(dir, 0o700);
      const archivePath = join(dir, 'upload.bin');
      await writeFile(archivePath, Buffer.from(await file.arrayBuffer()), { mode: 0o600 });
      await chmod(archivePath, 0o600);
      const result = await importDataPackage({
        dataDir: options.dataDir,
        archivePath,
        passphrase,
        mode,
        backupDir: options.backupDir,
      });
      await refreshProjection();
      const counts = await coverageCounts();
      return {
        backupFile: result.backupFile ? basename(result.backupFile) : undefined,
        ...counts,
      };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const path = url.pathname;
    void (async () => {
      if (!path.startsWith('/api/')) {
        sendJson(res, 404, { ok: false, reason: 'missing' });
        return;
      }
      if (!isTrustedLocalRequest(req)) {
        sendJson(res, 403, { ok: false, reason: 'forbidden' });
        return;
      }

      if (path === '/api/package/export' || path === '/api/package/import') {
        if (req.method !== 'POST') {
          sendJson(res, 405, { ok: false, reason: 'method' });
          return;
        }
        if (path.endsWith('/export')) {
          await handlePackageExport(req, res);
          return;
        }
        const result = await handlePackageImport(req);
        sendJson(res, 200, { ok: true, ...result });
        return;
      }

      if (req.method !== 'GET') {
        sendJson(res, 405, { ok: false, reason: 'method' });
        return;
      }

      if (path === '/api/models') {
        sendJson(res, 200, { models: await listModels(options.modelsDir) });
        return;
      }
      if (path === '/api/vehicles') {
        const vehicles = [];
        for (const vid of await listVehicleIds(options.dataDir)) {
          const db = await projection(vid);
          const summary = db ? readVehicleSummary(db) : undefined;
          vehicles.push({ vid, carModel: summary?.carModel });
        }
        sendJson(res, 200, { ok: true, vehicles });
        return;
      }

      const matched = vehicleRest(path);
      if (!matched) {
        sendJson(res, 404, { ok: false, reason: 'missing' });
        return;
      }
      const db = await projection(matched.vid);
      if (!db) {
        sendJson(res, 404, { ok: false, reason: 'missing' });
        return;
      }
      const directory = vehicleDir(options.dataDir, matched.vid);
      const rest = matched.rest;
      if (rest === '/coverage') {
        sendJson(res, 200, {
          ok: true,
          vehicle: readVehicleSummary(db) ?? null,
          domains: readCoverage(db),
        });
        return;
      }
      if (rest === '/trip/trips') {
        sendJson(res, 200, { ok: true, trips: listTripRows(db) });
        return;
      }
      if (rest === '/trip/replay') {
        sendJson(res, 200, { ok: true, trips: await buildReplayCatalog(db, directory) });
        return;
      }
      if (rest.startsWith('/trip/trips/')) {
        const tripId = decodeURIComponent(rest.slice('/trip/trips/'.length));
        const detail = await readTripDetail(db, directory, tripId);
        if (!detail) {
          sendJson(res, 404, { ok: false, reason: 'missing' });
          return;
        }
        sendJson(res, 200, { ok: true, detail });
        return;
      }
      if (rest === '/charge/months') {
        sendJson(res, 200, { ok: true, months: listChargeMonths(db) });
        return;
      }
      if (rest === '/charge/records') {
        const month = url.searchParams.get('month') ?? '';
        sendJson(res, 200, { ok: true, month, records: listChargesInMonth(db, month) });
        return;
      }
      if (rest === '/charge/stats') {
        const month = url.searchParams.get('month') ?? '';
        const stats = await readChargeMonthStats(directory, month);
        sendJson(res, 200, { ok: true, stats });
        return;
      }
      sendJson(res, 404, { ok: false, reason: 'missing' });
    })().catch((error: unknown) => {
      const code = error instanceof CPackageError ? error.code : null;
      console.error('[createAppServer] 请求失败', code ?? 'error');
      if (!res.headersSent) {
        sendJson(res, code ? statusForPackageError(code) : 500, { ok: false, reason: code ?? 'error' });
      } else {
        res.destroy();
      }
    });
  });
  server.on('close', closeDatabases);
  return server;
}
