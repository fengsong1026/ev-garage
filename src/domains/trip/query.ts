import { lstat, readFile, realpath } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

export interface ITripListItem {
  tripId: string;
  startTime?: string;
  endTime?: string;
  startTimeLocal?: string;
  mileageKm?: number;
  durationSec?: number;
  startLocation?: string;
  endLocation?: string;
  hasDetail: boolean;
  hasTrack: boolean;
}

export interface IRawTrackPoint {
  times: string;
  lng: number;
  lat: number;
}

export interface IReplayTrip {
  tripId: string;
  startMs: number;
  endMs: number;
  mileageKm?: number;
  durationSec?: number;
  startLocation?: string;
  endLocation?: string;
  points: IRawTrackPoint[];
}

export interface ITripDetailFields {
  avgSpeed?: number;
  maxSpeed?: number;
  tripEnergyConsumption?: number;
  totalPowerConsumption?: number;
}

export interface IVehicleSummary {
  carModel?: string;
}

function optionalNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return undefined;
}

function optionalText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  if (!text || text.length > 200) return undefined;
  return text;
}

export function listTripRows(database: DatabaseSync): ITripListItem[] {
  const rows = database
    .prepare(
      `SELECT trip_id, start_time, end_time, start_time_local, mileage_km, duration_sec,
              start_location, end_location, has_detail, has_track
       FROM trip ORDER BY start_time`,
    )
    .all() as Array<Record<string, unknown>>;
  return rows.map((row) => ({
    tripId: String(row.trip_id),
    startTime: typeof row.start_time === 'string' ? row.start_time : undefined,
    endTime: typeof row.end_time === 'string' ? row.end_time : undefined,
    startTimeLocal: typeof row.start_time_local === 'string' ? row.start_time_local : undefined,
    mileageKm: optionalNumber(row.mileage_km),
    durationSec: optionalNumber(row.duration_sec),
    startLocation: optionalText(row.start_location),
    endLocation: optionalText(row.end_location),
    hasDetail: row.has_detail === 1,
    hasTrack: row.has_track === 1,
  }));
}

export function readVehicleSummary(database: DatabaseSync): IVehicleSummary | undefined {
  const row = database.prepare('SELECT car_model FROM vehicle LIMIT 1').get() as { car_model?: unknown } | undefined;
  if (!row) return undefined;
  return { carModel: typeof row.car_model === 'string' ? row.car_model : undefined };
}

async function readArchiveJson(dataDir: string, relativePath: string | null): Promise<unknown | null> {
  if (!relativePath || relativePath.includes('..') || relativePath.includes('\\')) return null;
  if (!relativePath.startsWith('raw/trip/items/') || !relativePath.endsWith('.json')) return null;
  const root = resolve(dataDir, 'raw', 'trip', 'items');
  const full = resolve(dataDir, relativePath);
  if (full !== root && !full.startsWith(`${root}${sep}`)) return null;
  try {
    const info = await lstat(full);
    if (!info.isFile() || info.isSymbolicLink()) return null;
    const realRoot = await realpath(root);
    const realFile = await realpath(full);
    if (realFile !== realRoot && !realFile.startsWith(`${realRoot}${sep}`)) return null;
    return JSON.parse(await readFile(full, 'utf8')) as unknown;
  } catch {
    return null;
  }
}

function trackPoints(payload: unknown): IRawTrackPoint[] {
  if (!payload || typeof payload !== 'object') return [];
  const data = (payload as { data?: { locationTrack?: unknown } }).data;
  if (!Array.isArray(data?.locationTrack)) return [];
  const points: IRawTrackPoint[] = [];
  for (const item of data.locationTrack) {
    if (!item || typeof item !== 'object') continue;
    const record = item as { times?: unknown; longitude?: unknown; latitude?: unknown };
    const lng = optionalNumber(record.longitude);
    const lat = optionalNumber(record.latitude);
    if (lng === undefined || lat === undefined) continue;
    const times = typeof record.times === 'number' || typeof record.times === 'string' ? String(record.times) : '';
    points.push({ times, lng, lat });
  }
  return points;
}

export async function readTripDetail(database: DatabaseSync, dataDir: string, tripId: string): Promise<ITripDetailFields | null> {
  if (!tripId || tripId.length > 200 || tripId.includes('..') || tripId.includes('/') || tripId.includes('\\')) {
    return null;
  }
  const row = database.prepare('SELECT detail_path FROM trip WHERE trip_id = ?').get(tripId) as
    | { detail_path?: string | null }
    | undefined;
  if (!row) return null;
  const payload = await readArchiveJson(dataDir, row.detail_path ?? null);
  const data =
    payload && typeof payload === 'object' && 'data' in payload ? (payload as { data?: unknown }).data : undefined;
  const record = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
  return {
    avgSpeed: optionalNumber(record.avgSpeed),
    maxSpeed: optionalNumber(record.maxSpeed),
    tripEnergyConsumption: optionalNumber(record.tripEnergyConsumption),
    totalPowerConsumption: optionalNumber(record.totalPowerConsumption),
  };
}

export async function buildReplayCatalog(database: DatabaseSync, dataDir: string): Promise<IReplayTrip[]> {
  const rows = database
    .prepare(
      `SELECT trip_id, start_time, end_time, mileage_km, duration_sec, start_location, end_location, track_path
       FROM trip WHERE has_track = 1 ORDER BY start_time`,
    )
    .all() as Array<Record<string, unknown>>;
  const trips: IReplayTrip[] = [];
  for (const row of rows) {
    const startMs = typeof row.start_time === 'string' ? Date.parse(row.start_time) : Number.NaN;
    const endMs = typeof row.end_time === 'string' ? Date.parse(row.end_time) : Number.NaN;
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) continue;
    const points = trackPoints(await readArchiveJson(dataDir, typeof row.track_path === 'string' ? row.track_path : null));
    if (points.length < 2) continue;
    trips.push({
      tripId: String(row.trip_id),
      startMs,
      endMs,
      mileageKm: optionalNumber(row.mileage_km),
      durationSec: optionalNumber(row.duration_sec),
      startLocation: optionalText(row.start_location),
      endLocation: optionalText(row.end_location),
      points,
    });
  }
  return trips;
}

export function tripArchiveRoot(dataDir: string): string {
  return join(dataDir, 'raw', 'trip', 'items');
}
