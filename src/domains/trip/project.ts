import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { IApiEnvelope } from '../../platform/envelope';
import { stableDirName } from '../../platform/files';
import { writeCoverage } from '../../platform/projection';
import { epochToIso, toLocalDateTime } from '../../platform/time';
import { TRIP_RAW_DIR } from './endpoints';
import type { IDayGroup, ITripRunReport, ITripSummary } from './types';
import { metersToKm, millisToSeconds } from './units';

export const TRIP_SCHEMA = `
CREATE TABLE vehicle (
  vid TEXT PRIMARY KEY,
  car_model TEXT
);
CREATE TABLE trip (
  trip_id TEXT PRIMARY KEY,
  start_time TEXT,
  end_time TEXT,
  start_time_local TEXT,
  end_time_local TEXT,
  mileage_meters REAL,
  duration_ms REAL,
  mileage_km REAL,
  duration_sec REAL,
  start_location TEXT,
  end_location TEXT,
  has_detail INTEGER NOT NULL,
  has_track INTEGER NOT NULL,
  track_path TEXT,
  detail_path TEXT,
  partial INTEGER NOT NULL
);
`;

async function readJson(path: string): Promise<unknown | null> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as unknown;
  } catch {
    return null;
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

async function listJsonFiles(dir: string): Promise<string[]> {
  try {
    const names = await readdir(dir);
    return names.filter((name) => name.endsWith('.json') && !name.endsWith('.tmp')).sort();
  } catch {
    return [];
  }
}

export async function projectTrips(database: DatabaseSync, dataDir: string): Promise<void> {
  database.exec(TRIP_SCHEMA);
  const rawDir = join(dataDir, TRIP_RAW_DIR);
  const insertVehicle = database.prepare('INSERT OR REPLACE INTO vehicle (vid, car_model) VALUES (?, ?)');
  const vehicles = await readJson(join(rawDir, 'vehicles.json'));
  const vehicleData = asRecord(asRecord(vehicles)?.data);
  const own = Array.isArray(vehicleData?.ownCarList) ? vehicleData.ownCarList : [];
  for (const item of own) {
    const car = asRecord(item);
    if (!car || typeof car.vid !== 'string' || car.vid.length === 0) continue;
    const model = typeof car.carModel === 'string' ? car.carModel : null;
    insertVehicle.run(car.vid, model);
  }

  const trips = new Map<string, ITripSummary | undefined>();
  let unreadable = 0;
  for (const name of await listJsonFiles(join(rawDir, 'list'))) {
    const envelope = (await readJson(join(rawDir, 'list', name))) as IApiEnvelope<IDayGroup[]> | null;
    if (!envelope || !Array.isArray(envelope.data)) {
      unreadable += 1;
      continue;
    }
    for (const day of envelope.data) {
      for (const trip of day.carTripList ?? []) {
        if (trip?.tripId) trips.set(trip.tripId, trip);
      }
      for (const item of day.timeLineList ?? []) {
        if (item?.tripId && !trips.has(item.tripId)) trips.set(item.tripId, undefined);
      }
    }
  }

  const insertTrip = database.prepare(
    `INSERT INTO trip (
      trip_id, start_time, end_time, start_time_local, end_time_local,
      mileage_meters, duration_ms, mileage_km, duration_sec,
      start_location, end_location, has_detail, has_track, track_path, detail_path, partial
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );

  let missing = 0;
  const dates: string[] = [];
  for (const [tripId, summary] of trips) {
    const dirName = stableDirName(tripId);
    const detailRelative = `${TRIP_RAW_DIR}/items/${dirName}/detail.json`;
    const trackRelative = `${TRIP_RAW_DIR}/items/${dirName}/track.json`;
    const hasDetail = (await readJson(join(dataDir, detailRelative))) !== null;
    const hasTrack = (await readJson(join(dataDir, trackRelative))) !== null;
    if (!hasDetail || !hasTrack) missing += 1;
    const startTime = epochToIso(summary?.tripStartTime);
    const endTime = epochToIso(summary?.tripEndTime);
    const startLocal = toLocalDateTime(startTime);
    const day = startLocal?.slice(0, 10);
    if (day) dates.push(day);
    insertTrip.run(
      tripId,
      startTime ?? null,
      endTime ?? null,
      startLocal ?? null,
      toLocalDateTime(endTime) ?? null,
      summary?.drivingMileage ?? null,
      summary?.drivingDuration ?? null,
      metersToKm(summary?.drivingMileage) ?? null,
      millisToSeconds(summary?.drivingDuration) ?? null,
      summary?.startLocation ?? null,
      summary?.endLocation ?? null,
      hasDetail ? 1 : 0,
      hasTrack ? 1 : 0,
      hasTrack ? trackRelative : null,
      hasDetail ? detailRelative : null,
      summary ? 0 : 1,
    );
  }

  const run = (await readJson(join(rawDir, 'run.json'))) as ITripRunReport | null;
  const errorCount = (typeof run?.errorCount === 'number' ? run.errorCount : 0) + unreadable;
  dates.sort();
  const recordCount = trips.size;
  writeCoverage(database, {
    domain: 'trip',
    earliest: dates[0],
    latest: dates[dates.length - 1],
    recordCount,
    missingCount: missing,
    listPages: (await listJsonFiles(join(rawDir, 'list'))).length,
    errorCount,
    collectedAt: typeof run?.collectedAt === 'string' ? run.collectedAt : undefined,
    status: recordCount === 0 ? 'empty' : missing > 0 || errorCount > 0 ? 'partial' : 'ok',
  });
}
