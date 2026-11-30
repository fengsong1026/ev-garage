export { monthsBetween } from '../../platform/calendar';

export type TBeginDateFormat = 'compact' | 'iso' | 'slash' | 'month';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function parseISODate(value: string): Date {
  if (!ISO_DATE.test(value)) throw new Error('Invalid ISO date');
  return new Date(`${value}T00:00:00Z`);
}

export function addDays(value: string, delta: number): string {
  const date = parseISODate(value);
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

/** Convert the API's dayStr (usually YYYYMMDD) to ISO; null if unknown. */
export function normalizeDayStr(value: string): string | null {
  if (/^\d{8}$/.test(value)) {
    return `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;
  }
  return ISO_DATE.test(value) ? value : null;
}

export function detectBeginDateFormat(sample: string): TBeginDateFormat {
  if (/^\d{8}$/.test(sample)) return 'compact';
  if (ISO_DATE.test(sample)) return 'iso';
  if (/^\d{4}\/\d{2}\/\d{2}$/.test(sample)) return 'slash';
  if (/^\d{4}-\d{2}$/.test(sample)) return 'month';
  throw new Error('Unsupported beginDate format; re-run session capture');
}

export function formatBeginDate(isoDate: string, format: TBeginDateFormat): string {
  const [year, month, day] = isoDate.split('-');
  switch (format) {
    case 'compact':
      return `${year}${month}${day}`;
    case 'iso':
      return isoDate;
    case 'slash':
      return `${year}/${month}/${day}`;
    case 'month':
      return `${year}-${month}`;
  }
}

export function formatMonthKey(month: string): string {
  return month.replace('-', '');
}

export function lastDayOfMonth(month: string): string {
  const [yearText, monthText] = month.split('-');
  const year = Number(yearText);
  const monthNumber = Number(monthText);
  const date = new Date(Date.UTC(year, monthNumber, 0));
  return date.toISOString().slice(0, 10);
}
