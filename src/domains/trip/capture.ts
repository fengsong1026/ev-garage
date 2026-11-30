import type { ISession } from '../../platform/session';
import { monthsBetween } from '../../platform/calendar';
import { detectBeginDateFormat, formatMonthKey, lastDayOfMonth, type TBeginDateFormat } from './dates';
import { TRIP_LIST_PATH } from './endpoints';
import type { IMonthListing, ITripSpan } from './types';

export interface ITripCapture {
  direction: number;
  format: TBeginDateFormat;
}

export class CMissingTripCaptureError extends Error {
  constructor() {
    super('缺少行程页面的会话样本，请重新打开 App 的行程页面后再运行 npm run collect:trip');
    this.name = 'CMissingTripCaptureError';
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

/** The trip command needs a list sample captured on the trip page. */
export function readTripCapture(session: ISession): ITripCapture {
  const trip = asRecord(session.domains.trip);
  const samples = Array.isArray(trip?.list_samples) ? trip.list_samples : [];
  const sample = samples.map(asRecord).find((item) => {
    return item !== null && typeof item.begin_date === 'string' && typeof item.direction === 'number';
  });
  if (!sample || typeof sample.begin_date !== 'string' || typeof sample.direction !== 'number') {
    throw new CMissingTripCaptureError();
  }
  if (!session.requestHeaders[TRIP_LIST_PATH]) {
    throw new CMissingTripCaptureError();
  }
  return {
    direction: sample.direction,
    format: detectBeginDateFormat(sample.begin_date),
  };
}

function padMonth(value: string): string | null {
  if (!/^\d{1,2}$/.test(value)) return null;
  const month = Number(value);
  if (month < 1 || month > 12) return null;
  return String(month).padStart(2, '0');
}

/**
 * Range comes from queryTripMonths. The end is today so the current month,
 * which that endpoint may omit, is still requested.
 */
export function spanFromTripMonths(list: IMonthListing[], today: string): ITripSpan {
  const months = new Set<string>();
  for (const entry of list) {
    if (!entry.year || !/^\d{4}$/.test(entry.year) || !Array.isArray(entry.months)) continue;
    for (const month of entry.months) {
      const padded = typeof month === 'string' ? padMonth(month) : null;
      if (padded) months.add(`${entry.year}-${padded}`);
    }
  }
  const ordered = [...months].sort();
  const first = ordered[0];
  if (!first) {
    throw new CMissingTripCaptureError();
  }
  const from = `${first}-01`;
  const to = today >= from ? today : lastDayOfMonth(ordered[ordered.length - 1] ?? first);
  return { from, to, months: monthsBetween(from, to) };
}

export function monthStatKey(month: string, sample: string | undefined): string {
  if (sample && /^\d{4}-\d{2}$/.test(sample)) return month;
  if (sample && /^\d{6}$/.test(sample)) return formatMonthKey(month);
  return formatMonthKey(month);
}
