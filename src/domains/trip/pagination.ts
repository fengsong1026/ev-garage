import type { IApiEnvelope } from '../../platform/envelope';
import { addDays, formatBeginDate, normalizeDayStr, type TBeginDateFormat } from './dates';
import type { IDayGroup, ITripSummary } from './types';

export interface ITripListClient {
  listTrips(beginDate: string, direction: number): Promise<IApiEnvelope<IDayGroup[]>>;
}

export interface IWalkTripOptions {
  from: string;
  to: string;
  format: TBeginDateFormat;
  direction: number;
  maxPages?: number;
  onPage?: (beginDate: string, envelope: IApiEnvelope<IDayGroup[]>) => Promise<void> | void;
}

export interface IWalkTripResult {
  days: Map<string, IDayGroup>;
  trips: Map<string, ITripSummary>;
  extraTripIds: Set<string>;
  pages: number;
}

/**
 * Walk the trip list backwards from `to` to `from`.
 * Cursor rule confirmed by capture: next beginDate = first returned day - 1.
 */
export async function walkTripPages(client: ITripListClient, options: IWalkTripOptions): Promise<IWalkTripResult> {
  const days = new Map<string, IDayGroup>();
  const trips = new Map<string, ITripSummary>();
  const extraTripIds = new Set<string>();
  const seenCursors = new Set<string>();

  let cursor = options.to;
  let pages = 0;
  const maxPages = options.maxPages ?? 400;

  for (let index = 0; index < maxPages; index += 1) {
    if (seenCursors.has(cursor)) break;
    seenCursors.add(cursor);

    const beginDate = formatBeginDate(cursor, options.format);
    const envelope = await client.listTrips(beginDate, options.direction);
    await options.onPage?.(beginDate, envelope);
    pages += 1;

    const pageDays: Array<{ iso: string; day: IDayGroup }> = [];
    for (const day of envelope.data ?? []) {
      const iso = normalizeDayStr(day.dayStr);
      if (iso) pageDays.push({ iso, day });
    }
    if (pageDays.length === 0) break;

    for (const { iso, day } of pageDays) {
      if (iso < options.from || iso > options.to) continue;
      days.set(iso, day);
      for (const trip of day.carTripList ?? []) {
        if (trip.tripId) trips.set(trip.tripId, trip);
      }
      for (const item of day.timeLineList ?? []) {
        if (item.tripId && !trips.has(item.tripId)) extraTripIds.add(item.tripId);
      }
    }

    const inRange = pageDays.filter(({ iso }) => iso >= options.from && iso <= options.to);
    const firstDay = (inRange.length > 0 ? inRange : pageDays).map(({ iso }) => iso).sort()[0];
    if (!firstDay) break;

    const next = addDays(firstDay, -1);
    if (next < options.from || next >= cursor) break;
    cursor = next;
  }

  return { days, trips, extraTripIds, pages };
}
