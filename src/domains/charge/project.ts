import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { IApiEnvelope } from '../../platform/envelope';
import { writeCoverage } from '../../platform/projection';
import { toLocalDateTime } from '../../platform/time';
import { readChargeBounds, spanFromChargeBounds } from './capture';
import { CHARGE_RAW_DIR } from './endpoints';
import { parseChargeList } from './parse';
import type { IChargeRunReport } from './types';

export const CHARGE_SCHEMA = `
CREATE TABLE charge (
  charge_id TEXT PRIMARY KEY,
  start_time TEXT,
  start_date TEXT,
  start_time_local TEXT,
  energy TEXT,
  duration REAL,
  battery_energy TEXT,
  charge_type TEXT,
  list_path TEXT NOT NULL
);
`;

async function readJson(path: string): Promise<unknown | null> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as unknown;
  } catch {
    return null;
  }
}

async function listJsonFiles(dir: string): Promise<string[]> {
  try {
    const names = await readdir(dir);
    return names.filter((name) => name.endsWith('.json') && !name.endsWith('.tmp')).sort();
  } catch {
    return [];
  }
}

export async function projectCharges(database: DatabaseSync, dataDir: string): Promise<void> {
  database.exec(CHARGE_SCHEMA);
  const rawDir = join(dataDir, CHARGE_RAW_DIR);
  const insert = database.prepare(
    `INSERT OR REPLACE INTO charge (
      charge_id, start_time, start_date, start_time_local, energy, duration, battery_energy, charge_type, list_path
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );

  const records = new Map<string, { startTime?: string; startDate?: string; energy?: string; duration?: number; batteryEnergy?: string; chargeType?: string; listPath: string }>();
  let unreadable = 0;
  const listFiles = await listJsonFiles(join(rawDir, 'list'));
  for (const name of listFiles) {
    const envelope = (await readJson(join(rawDir, 'list', name))) as IApiEnvelope<unknown> | null;
    if (!envelope || typeof envelope !== 'object') {
      unreadable += 1;
      continue;
    }
    const page = parseChargeList(envelope);
    const listPath = `${CHARGE_RAW_DIR}/list/${name}`;
    for (const record of page.records) {
      records.set(record.chargeId, { ...record, listPath });
    }
  }

  for (const [chargeId, record] of records) {
    insert.run(
      chargeId,
      record.startTime ?? null,
      record.startDate ?? null,
      toLocalDateTime(record.startTime) ?? null,
      record.energy ?? null,
      record.duration ?? null,
      record.batteryEnergy ?? null,
      record.chargeType ?? null,
      record.listPath,
    );
  }

  const monthsEnvelope = await readJson(join(rawDir, 'months.json'));
  const monthsData =
    monthsEnvelope && typeof monthsEnvelope === 'object' && 'data' in monthsEnvelope
      ? (monthsEnvelope as { data?: unknown }).data
      : undefined;
  let missing: number;
  try {
    const span = spanFromChargeBounds(readChargeBounds(monthsData), '9999-12-31');
    const present = new Set(listFiles.map((name) => name.replace(/\.json$/, '')));
    missing = span.months.filter((month) => !present.has(month.replace('-', ''))).length;
  } catch {
    missing = 0;
  }

  const dates = [...records.values()]
    .map((record) => record.startDate)
    .filter((value): value is string => Boolean(value))
    .sort();
  const run = (await readJson(join(rawDir, 'run.json'))) as IChargeRunReport | null;
  const errorCount = (typeof run?.errorCount === 'number' ? run.errorCount : 0) + unreadable;
  const recordCount = records.size;
  writeCoverage(database, {
    domain: 'charge',
    earliest: dates[0],
    latest: dates[dates.length - 1],
    recordCount,
    missingCount: missing,
    listPages: listFiles.length,
    errorCount,
    collectedAt: typeof run?.collectedAt === 'string' ? run.collectedAt : undefined,
    status: recordCount === 0 && listFiles.length === 0 ? 'empty' : missing > 0 || errorCount > 0 ? 'partial' : 'ok',
  });
}
