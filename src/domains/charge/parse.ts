import type { IApiEnvelope } from '../../platform/envelope';
import { epochToIso, toLocalDateTime } from '../../platform/time';
import type { IChargeSummary, IParsedChargePage } from './types';

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

/** Previous YYYYMM. Returns null when the input is not a real month. */
export function previousCompactMonth(yyyymm: string): string | null {
  if (!/^\d{6}$/.test(yyyymm)) return null;
  const year = Number(yyyymm.slice(0, 4));
  const month = Number(yyyymm.slice(4, 6));
  if (month < 1 || month > 12) return null;
  if (month === 1) return `${year - 1}12`;
  return `${year}${String(month - 1).padStart(2, '0')}`;
}

function compactMonth(value: unknown): string | undefined {
  return typeof value === 'string' && /^\d{6}$/.test(value) ? value : undefined;
}

/**
 * List page confirmed by capture: one month group, records embedded in list[].
 * An empty month still yields the previous month so gaps do not end the walk.
 */
export function parseChargeList(envelope: IApiEnvelope<unknown>, cursor?: string): IParsedChargePage {
  const groups = Array.isArray(envelope.data) ? envelope.data : [];
  const records: IChargeSummary[] = [];
  const months: string[] = [];

  for (const groupValue of groups) {
    const group = asRecord(groupValue);
    if (!group) continue;
    const month = compactMonth(group.month);
    if (month) months.push(month);
    const list = Array.isArray(group.list) ? group.list : [];
    for (const itemValue of list) {
      const item = asRecord(itemValue);
      if (!item || typeof item.chargeId !== 'string' || item.chargeId.length === 0) continue;
      const startTime = epochToIso(item.startTime);
      records.push({
        chargeId: item.chargeId,
        startTime,
        startDate: toLocalDateTime(startTime)?.slice(0, 10),
        energy: typeof item.energy === 'string' ? item.energy : undefined,
        duration: typeof item.duration === 'number' && Number.isFinite(item.duration) ? item.duration : undefined,
        batteryEnergy: typeof item.batteryEnergy === 'string' ? item.batteryEnergy : undefined,
        chargeType: typeof item.type === 'string' ? item.type : undefined,
      });
    }
  }

  const month = months.sort()[0] ?? compactMonth(cursor);
  return {
    records,
    nextCursor: month ? previousCompactMonth(month) : null,
  };
}
