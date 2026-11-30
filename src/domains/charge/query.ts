import { lstat, readFile, realpath } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

export interface IChargeListItem {
  chargeId: string;
  startTime?: string;
  startDate?: string;
  startTimeLocal?: string;
  energy?: string;
  duration?: number;
  batteryEnergy?: string;
  chargeType?: string;
}

export interface IChargeMonthGroup {
  month: string;
  count: number;
}

export interface IChargeMonthStats {
  month: string;
  totalChargeEnergy?: string;
  totalPrice?: string;
  totalAcEnergy?: string;
  totalDcEnergy?: string;
}

function optionalNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function optionalText(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

export function listChargeMonths(database: DatabaseSync): IChargeMonthGroup[] {
  const rows = database
    .prepare(
      `SELECT substr(start_date, 1, 7) AS month, COUNT(*) AS count
       FROM charge
       WHERE start_date IS NOT NULL
       GROUP BY month
       ORDER BY month DESC`,
    )
    .all() as Array<{ month: string; count: number }>;
  return rows.filter((row) => typeof row.month === 'string' && row.month.length === 7);
}

export function listChargesInMonth(database: DatabaseSync, month: string): IChargeListItem[] {
  if (!/^\d{4}-\d{2}$/.test(month)) return [];
  const rows = database
    .prepare(
      `SELECT charge_id, start_time, start_date, start_time_local, energy, duration, battery_energy, charge_type
       FROM charge
       WHERE start_date >= ? AND start_date < ?
       ORDER BY start_time`,
    )
    .all(`${month}-01`, nextMonth(month)) as Array<Record<string, unknown>>;
  return rows.map((row) => ({
    chargeId: String(row.charge_id),
    startTime: optionalText(row.start_time),
    startDate: optionalText(row.start_date),
    startTimeLocal: optionalText(row.start_time_local),
    energy: optionalText(row.energy),
    duration: optionalNumber(row.duration),
    batteryEnergy: optionalText(row.battery_energy),
    chargeType: optionalText(row.charge_type),
  }));
}

function nextMonth(month: string): string {
  const year = Number(month.slice(0, 4));
  const monthNumber = Number(month.slice(5, 7));
  if (monthNumber === 12) return `${year + 1}-01-01`;
  return `${year}-${String(monthNumber + 1).padStart(2, '0')}-01`;
}

export async function readChargeMonthStats(dataDir: string, month: string): Promise<IChargeMonthStats | null> {
  if (!/^\d{4}-\d{2}$/.test(month)) return null;
  const relative = `raw/charge/month-stats/${month.replace('-', '')}.json`;
  const root = resolve(dataDir, 'raw', 'charge', 'month-stats');
  const full = resolve(dataDir, relative);
  if (!full.startsWith(`${root}${sep}`)) return null;
  try {
    const info = await lstat(full);
    if (!info.isFile() || info.isSymbolicLink()) return null;
    const realRoot = await realpath(root);
    const realFile = await realpath(full);
    if (!realFile.startsWith(`${realRoot}${sep}`)) return null;
    const payload = JSON.parse(await readFile(full, 'utf8')) as { data?: Record<string, unknown> };
    const data = payload.data ?? {};
    return {
      month,
      totalChargeEnergy: optionalText(data.totalChargeEnergy),
      totalPrice: optionalText(data.totalPrice),
      totalAcEnergy: optionalText(data.totalAcEnergy),
      totalDcEnergy: optionalText(data.totalDcEnergy),
    };
  } catch {
    return null;
  }
}
