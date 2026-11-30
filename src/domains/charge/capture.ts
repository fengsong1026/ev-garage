import { monthsBetween } from '../../platform/calendar';
import type { ISession } from '../../platform/session';
import { CHARGE_LIST_PATH } from './endpoints';
import type { IChargeBounds, IChargeSpan } from './types';

export class CMissingChargeCaptureError extends Error {
  constructor() {
    super('缺少充电记录页面的会话样本，请重新打开 App 的充电记录页面后再运行 npm run collect:charge');
    this.name = 'CMissingChargeCaptureError';
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function padMonth(value: string): string | null {
  if (!/^\d{1,2}$/.test(value)) return null;
  const month = Number(value);
  if (month < 1 || month > 12) return null;
  return String(month).padStart(2, '0');
}

function compact(year: string, month: string): string | null {
  const padded = padMonth(month);
  if (!/^\d{4}$/.test(year) || !padded) return null;
  return `${year}${padded}`;
}

function isoMonth(yyyymm: string): string {
  return `${yyyymm.slice(0, 4)}-${yyyymm.slice(4, 6)}`;
}

function lastDay(yyyymm: string): string {
  const year = Number(yyyymm.slice(0, 4));
  const month = Number(yyyymm.slice(4, 6));
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
}

/** The charge command needs a list sample captured on the charging page. */
export function assertChargeCapture(session: ISession): void {
  const charge = asRecord(session.domains.charge);
  const samples = Array.isArray(charge?.list_samples) ? charge.list_samples : [];
  const sample = samples.map(asRecord).find((item) => {
    return (
      item !== null &&
      item.path === CHARGE_LIST_PATH &&
      item.cursor_kind === 'month' &&
      typeof item.cursor === 'string' &&
      item.direction === 1
    );
  });
  if (!sample || !session.requestHeaders[CHARGE_LIST_PATH]) {
    throw new CMissingChargeCaptureError();
  }
}

/** Range comes from queryMonths. The walk starts at the latest returned month. */
export function spanFromChargeBounds(bounds: IChargeBounds, today: string): IChargeSpan {
  const begin = bounds.beginYear && bounds.beginMonth ? compact(bounds.beginYear, bounds.beginMonth) : null;
  const end = bounds.endYear && bounds.endMonth ? compact(bounds.endYear, bounds.endMonth) : null;
  if (!begin || !end || begin > end) throw new CMissingChargeCaptureError();

  const todayCursor = `${today.slice(0, 4)}${today.slice(5, 7)}`;
  const startCursor = end < todayCursor ? end : todayCursor;
  if (startCursor < begin) throw new CMissingChargeCaptureError();

  const from = `${isoMonth(begin)}-01`;
  const to = startCursor === todayCursor ? today : lastDay(startCursor);
  return {
    from,
    to,
    startCursor,
    stopBefore: begin,
    months: monthsBetween(from, to),
  };
}

export function readChargeBounds(data: unknown): IChargeBounds {
  const record = asRecord(data);
  const bounds: IChargeBounds = {};
  if (!record) return bounds;
  for (const key of ['beginYear', 'endYear', 'beginMonth', 'endMonth'] as const) {
    if (typeof record[key] === 'string') bounds[key] = record[key];
  }
  return bounds;
}
