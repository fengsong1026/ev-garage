const WEEKDAY_LABELS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

const COUNT_FORMAT = new Intl.NumberFormat('zh-CN');

const TIMESTAMP_FORMAT = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Same convention as the replay HUD: one decimal below 100 km, grouped whole above. */
export function formatKm(km: number | undefined): string {
  if (km === undefined || !Number.isFinite(km)) return '—';
  if (km >= 100) return COUNT_FORMAT.format(Math.round(km));
  return km.toFixed(1);
}

export function formatDuration(seconds: number | undefined): string {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return '—';
  const total = Math.round(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.round((total % 3600) / 60);
  if (hours > 0) return `${hours} 小时 ${minutes} 分`;
  return `${Math.max(minutes, total > 0 ? 1 : 0)} 分钟`;
}

export function formatCount(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return '—';
  return COUNT_FORMAT.format(value);
}

export function formatDateRange(earliest?: string, latest?: string): string {
  if (!earliest && !latest) return '暂无数据';
  const from = earliest?.slice(0, 7).replace('-', '.') ?? '—';
  const to = latest?.slice(0, 7).replace('-', '.') ?? '—';
  return `${from} — ${to}`;
}

export function formatMonthLabel(month: string): string {
  const [year, value] = month.split('-');
  if (!year || !value) return month;
  return `${year} 年 ${Number(value)} 月`;
}

export function formatMonthShort(month: string): string {
  return month.slice(5);
}

export function formatShortDate(date?: string): string {
  if (!date) return '—';
  return date.slice(5);
}

export function splitLocalDateTime(local?: string): { date: string; time: string; weekday: string } {
  if (!local) return { date: '—', time: '', weekday: '' };
  const [datePart = '—', timePart = ''] = local.split('T');
  const [year, month, day] = datePart.split('-').map(Number);
  if (!year || !month || !day) return { date: datePart, time: timePart.slice(0, 5), weekday: '' };
  const weekday = WEEKDAY_LABELS[new Date(Date.UTC(year, month - 1, day, 12)).getUTCDay()] ?? '';
  return { date: datePart.slice(5), time: timePart.slice(0, 5), weekday };
}

export function formatTimestamp(iso?: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return TIMESTAMP_FORMAT.format(date).replace(/\//g, '-');
}

export function formatRelativeTime(iso: string | undefined, now = Date.now()): string {
  if (!iso) return '—';
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return '—';
  const diff = Math.max(0, now - then);
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} 天前`;
  return new Date(then).toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' });
}

/** Charge fields are raw API strings with no guaranteed unit. */
export function parseNumericText(value: string | undefined): number {
  if (value === undefined || value === '') return Number.NaN;
  return Number.parseFloat(value);
}

export function formatRaw(value: string | number | undefined): string {
  if (value === undefined || value === null || value === '') return '—';
  return String(value);
}