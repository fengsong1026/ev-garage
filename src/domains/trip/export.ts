import { join } from 'node:path';
import type { IApiEnvelope } from '../../platform/envelope';
import { safeErrorCode } from '../../platform/errors';
import { stableDirName, writeJsonFile } from '../../platform/files';
import type { ISession } from '../../platform/session';
import { epochToIso, toLocalDateTime } from '../../platform/time';
import { monthStatKey, readTripCapture, spanFromTripMonths } from './capture';
import { formatMonthKey } from './dates';
import {
  TRIP_DETAIL_PATH,
  TRIP_LIST_PATH,
  TRIP_MONTH_STATS_PATH,
  TRIP_MONTHS_PATH,
  TRIP_RAW_DIR,
  TRIP_TRACK_PATH,
  TRIP_VEHICLES_PATH,
} from './endpoints';
import { tripHeaders } from './headers';
import { walkTripPages } from './pagination';
import type { IDayGroup, IMonthListing, IMonthsData, ITrackData, ITripRunReport } from './types';
import { parseOwnedCars } from './vehicles';
import { CReadOnlyClient } from '../../platform/http/client';

export interface ITripRemote {
  post<TData>(path: string, body: Record<string, unknown>): Promise<IApiEnvelope<TData>>;
}

export interface ITripExportOptions {
  session: ISession;
  vid: string;
  /** One vehicle directory: `data/vehicles/<vid>`. */
  outDir: string;
  maxPages?: number;
  maxTrips?: number;
  today: string;
  remote?: ITripRemote;
  /** When set, month stats are limited to this many months from the end of the range. */
  maxMonthStats?: number;
  /** Vehicle-list envelope already fetched for this session. */
  vehicles?: IApiEnvelope<Record<string, unknown>>;
}

export function tripRemote(session: ISession, client: CReadOnlyClient): ITripRemote {
  return {
    post(path, body) {
      return client.post({
        origin: session.origin,
        path,
        headers: tripHeaders(session, path),
        body,
      });
    },
  };
}

function asListings(data: IMonthsData | undefined): IMonthListing[] {
  return Array.isArray(data?.list) ? data.list : [];
}

function monthSample(session: ISession): string | undefined {
  const trip = session.domains.trip;
  if (!trip || typeof trip !== 'object' || Array.isArray(trip)) return undefined;
  const samples = (trip as { month_stat_samples?: unknown }).month_stat_samples;
  if (!Array.isArray(samples)) return undefined;
  const sample = samples.find((item) => item && typeof item === 'object' && typeof (item as { month?: unknown }).month === 'string') as
    | { month: string }
    | undefined;
  return sample?.month;
}

export async function exportTrips(options: ITripExportOptions): Promise<ITripRunReport> {
  const capture = readTripCapture(options.session);
  const remote = options.remote ?? tripRemote(options.session, new CReadOnlyClient({ session: options.session }));
  const rawDir = join(options.outDir, TRIP_RAW_DIR);
  const errors: Array<{ stage: string; code: string }> = [];

  const vehicles = options.vehicles ?? (await remote.post<Record<string, unknown>>(TRIP_VEHICLES_PATH, {}));
  const owned = parseOwnedCars(vehicles.data).cars.find((car) => car.vid === options.vid);
  if (!owned) throw new Error('指定的车辆不在名下车辆列表中');
  await writeJsonFile(join(rawDir, 'vehicles.json'), {
    code: vehicles.code,
    message: vehicles.message,
    data: { ownCarList: [owned.car] },
  });

  const monthsEnvelope = await remote.post<IMonthsData>(TRIP_MONTHS_PATH, { vid: options.vid });
  await writeJsonFile(join(rawDir, 'months.json'), monthsEnvelope);
  const span = spanFromTripMonths(asListings(monthsEnvelope.data), options.today);

  const walk = await walkTripPages(
    {
      listTrips: (beginDate, direction) =>
        remote.post<IDayGroup[]>(TRIP_LIST_PATH, {
          vid: options.vid,
          direction,
          beginDate,
        }),
    },
    {
      from: span.from,
      to: span.to,
      format: capture.format,
      direction: capture.direction,
      maxPages: options.maxPages,
      onPage: async (beginDate, envelope) => {
        await writeJsonFile(join(rawDir, 'list', `${beginDate}.json`), envelope);
      },
    },
  );

  const sample = monthSample(options.session);
  const statMonths = options.maxMonthStats === 0 ? [] : span.months.slice(-(options.maxMonthStats ?? span.months.length));
  for (const month of statMonths) {
    const monthKey = monthStatKey(month, sample);
    try {
      const envelope = await remote.post<Record<string, unknown>>(TRIP_MONTH_STATS_PATH, {
        vid: options.vid,
        month: monthKey,
      });
      await writeJsonFile(join(rawDir, 'month-stats', `${formatMonthKey(month)}.json`), envelope);
    } catch (error) {
      errors.push({ stage: 'month-stats', code: safeErrorCode(error) });
    }
  }

  const tripIds = [...new Set<string>([...walk.trips.keys(), ...walk.extraTripIds])];
  const limitedIds = options.maxTrips ? tripIds.slice(0, options.maxTrips) : tripIds;
  const detailOk = new Set<string>();
  const trackOk = new Set<string>();
  let processed = 0;

  for (const tripId of limitedIds) {
    processed += 1;
    const tripDir = join(rawDir, 'items', stableDirName(tripId));
    try {
      const detail = await remote.post<Record<string, unknown>>(TRIP_DETAIL_PATH, {
        vid: options.vid,
        tripId,
      });
      await writeJsonFile(join(tripDir, 'detail.json'), detail);
      detailOk.add(tripId);
    } catch (error) {
      errors.push({ stage: 'detail', code: safeErrorCode(error) });
    }
    try {
      const track = await remote.post<ITrackData>(TRIP_TRACK_PATH, {
        vid: options.vid,
        tripId,
      });
      await writeJsonFile(join(tripDir, 'track.json'), track);
      trackOk.add(tripId);
    } catch (error) {
      errors.push({ stage: 'track', code: safeErrorCode(error) });
    }
    if (processed % 25 === 0) {
      console.log('[exportTrips] 详情进度', { processed, total: limitedIds.length });
    }
  }

  const dates = tripIds
    .map((tripId) => epochToIso(walk.trips.get(tripId)?.tripStartTime))
    .map((value) => toLocalDateTime(value)?.slice(0, 10))
    .filter((value): value is string => Boolean(value))
    .sort();
  const missingCount = tripIds.filter((tripId) => !detailOk.has(tripId) || !trackOk.has(tripId)).length;

  const report: ITripRunReport = {
    collectedAt: new Date().toISOString(),
    listPages: walk.pages,
    recordCount: tripIds.length,
    missingCount,
    errorCount: errors.length,
    earliest: dates[0],
    latest: dates[dates.length - 1],
    errors: errors.slice(0, 100),
  };
  await writeJsonFile(join(rawDir, 'run.json'), report);
  return report;
}
