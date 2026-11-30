import { parseNumericText } from './format';

export interface ISummaryTrip {
  startTimeLocal?: string;
  mileageKm?: number;
  durationSec?: number;
  hasDetail?: boolean;
  hasTrack?: boolean;
}

export interface ITripSummary {
  count: number;
  totalKm: number;
  totalDurationSec: number;
  avgKm: number;
  withTrack: number;
  withDetail: number;
  earliest?: string;
  latest?: string;
  months: Array<{ month: string; count: number; km: number }>;
  days: Array<{ date: string; km: number; trips: number }>;
}

export function summarizeTrips(trips: ISummaryTrip[]): ITripSummary {
  let totalKm = 0;
  let totalDurationSec = 0;
  let mileageCount = 0;
  let withTrack = 0;
  let withDetail = 0;
  let earliest: string | undefined;
  let latest: string | undefined;

  const months = new Map<string, { count: number; km: number }>();
  const days = new Map<string, { km: number; trips: number }>();

  for (const trip of trips) {
    if (trip.hasTrack) withTrack += 1;
    if (trip.hasDetail) withDetail += 1;

    const local = trip.startTimeLocal;
    if (!local) continue;
    const month = local.slice(0, 7);
    const day = local.slice(0, 10);

    if (typeof trip.mileageKm === 'number' && Number.isFinite(trip.mileageKm)) {
      totalKm += trip.mileageKm;
      mileageCount += 1;
    }
    if (typeof trip.durationSec === 'number' && Number.isFinite(trip.durationSec)) {
      totalDurationSec += trip.durationSec;
    }

    if (!earliest || local < earliest) earliest = local;
    if (!latest || local > latest) latest = local;

    const monthEntry = months.get(month) ?? { count: 0, km: 0 };
    monthEntry.count += 1;
    monthEntry.km += typeof trip.mileageKm === 'number' && Number.isFinite(trip.mileageKm) ? trip.mileageKm : 0;
    months.set(month, monthEntry);

    const dayEntry = days.get(day) ?? { km: 0, trips: 0 };
    dayEntry.trips += 1;
    dayEntry.km += typeof trip.mileageKm === 'number' && Number.isFinite(trip.mileageKm) ? trip.mileageKm : 0;
    days.set(day, dayEntry);
  }

  return {
    count: trips.length,
    totalKm,
    totalDurationSec,
    avgKm: mileageCount > 0 ? totalKm / mileageCount : 0,
    withTrack,
    withDetail,
    earliest,
    latest,
    months: [...months.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, entry]) => ({ month, ...entry })),
    days: [...days.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, entry]) => ({ date, ...entry })),
  };
}

export interface ISummaryChargeMonth {
  month: string;
  count: number;
}

export interface IChargeStatsLike {
  totalChargeEnergy?: string;
  totalPrice?: string;
  totalAcEnergy?: string;
  totalDcEnergy?: string;
}

export interface IChargeMonthPoint {
  month: string;
  count: number;
  energy: number;
  price: number;
  ac: number;
  dc: number;
  missing: boolean;
}

export interface IChargeSummary {
  months: IChargeMonthPoint[];
  totalEnergy: number;
  totalPrice: number;
  totalCount: number;
  totalAc: number;
  totalDc: number;
}

function finite(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

export function summarizeCharges(
  months: ISummaryChargeMonth[],
  statsByMonth: Record<string, IChargeStatsLike | null | undefined>,
): IChargeSummary {
  let totalEnergy = 0;
  let totalPrice = 0;
  let totalCount = 0;
  let totalAc = 0;
  let totalDc = 0;

  const points = months.map((month) => {
    const stats = statsByMonth[month.month];
    const energy = finite(parseNumericText(stats?.totalChargeEnergy));
    const price = finite(parseNumericText(stats?.totalPrice));
    const ac = finite(parseNumericText(stats?.totalAcEnergy));
    const dc = finite(parseNumericText(stats?.totalDcEnergy));

    totalEnergy += energy;
    totalPrice += price;
    totalCount += month.count;
    totalAc += ac;
    totalDc += dc;

    return {
      month: month.month,
      count: month.count,
      energy,
      price,
      ac,
      dc,
      missing: !stats,
    };
  });

  return {
    months: points.sort((a, b) => a.month.localeCompare(b.month)),
    totalEnergy,
    totalPrice,
    totalCount,
    totalAc,
    totalDc,
  };
}

export interface ICalendarCell {
  date: string;
  month: number;
  week: number;
  weekday: number;
  km: number;
  trips: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export interface ICalendarMonthLabel {
  key: string;
  label: string;
  week: number;
  span: number;
}

export interface ICalendarModel {
  weeks: number;
  cells: ICalendarCell[];
  monthLabels: ICalendarMonthLabel[];
  activeDays: number;
  yearTrips: number;
  yearKm: number;
}

function quantile(sorted: number[], ratio: number): number {
  if (sorted.length === 0) return 0;
  const index = (sorted.length - 1) * ratio;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  if (lower === upper) return sorted[lower]!;
  const weight = index - lower;
  return sorted[lower]! * (1 - weight) + sorted[upper]! * weight;
}

function levelFor(
  km: number,
  trips: number,
  thresholds: [number, number, number],
): ICalendarCell['level'] {
  if (trips === 0) return 0;
  if (km <= thresholds[0]) return 1;
  if (km <= thresholds[1]) return 2;
  if (km <= thresholds[2]) return 3;
  return 4;
}

/** Build a Monday-first year grid using UTC arithmetic only. */
export function buildDriveCalendar(
  year: string,
  days: Array<{ date: string; km: number; trips: number }>,
): ICalendarModel {
  const yearNumber = Number(year);
  const byDate = new Map(days.map((day) => [day.date, day]));
  const first = Date.UTC(yearNumber, 0, 1);
  const startWeekday = (new Date(first).getUTCDay() + 6) % 7;
  const daysInYear = Math.round((Date.UTC(yearNumber + 1, 0, 1) - first) / 86_400_000);
  const weeks = Math.ceil((startWeekday + daysInYear) / 7);

  const cells: ICalendarCell[] = [];
  let activeDays = 0;
  let yearTrips = 0;
  let yearKm = 0;

  for (let index = 0; index < daysInYear; index += 1) {
    const date = new Date(first + index * 86_400_000);
    const key = date.toISOString().slice(0, 10);
    const entry = byDate.get(key);
    const km = entry?.km ?? 0;
    const trips = entry?.trips ?? 0;
    if (trips > 0) {
      activeDays += 1;
      yearTrips += trips;
      yearKm += km;
    }
    cells.push({
      date: key,
      month: date.getUTCMonth(),
      week: Math.floor((startWeekday + index) / 7),
      weekday: (startWeekday + index) % 7,
      km,
      trips,
      level: 0,
    });
  }

  const activeKm = cells
    .filter((cell) => cell.trips > 0 && cell.km > 0)
    .map((cell) => cell.km)
    .sort((a, b) => a - b);
  const thresholds: [number, number, number] = [
    Math.max(0.1, quantile(activeKm, 0.25)),
    Math.max(0.1, quantile(activeKm, 0.5)),
    Math.max(0.1, quantile(activeKm, 0.75)),
  ];
  for (const cell of cells) {
    cell.level = levelFor(cell.km, cell.trips, thresholds);
  }

  const monthLabels: ICalendarMonthLabel[] = [];
  for (let month = 0; month < 12; month += 1) {
    const monthStart = Date.UTC(yearNumber, month, 1);
    const monthIndex = Math.round((monthStart - first) / 86_400_000);
    const week = Math.floor((startWeekday + monthIndex) / 7);
    const nextStart = Date.UTC(yearNumber, month + 1, 1);
    const nextIndex = Math.round((nextStart - first) / 86_400_000);
    const nextWeek = Math.floor((startWeekday + nextIndex) / 7);
    monthLabels.push({
      key: `${year}-${String(month + 1).padStart(2, '0')}`,
      label: `${month + 1}月`,
      week,
      span: Math.max(1, Math.min(4, nextWeek - week)),
    });
  }

  return { weeks, cells, monthLabels, activeDays, yearTrips, yearKm };
}