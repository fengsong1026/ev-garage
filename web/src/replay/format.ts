export interface IShanghaiClock {
  dayKey: string;
  dateLabel: string;
  time: string;
  weekday: string;
}

const DAY_KEY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const DATE_LABEL = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: 'long',
  day: 'numeric',
});

const CLOCK = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

const WEEKDAY = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  weekday: 'short',
});

export function shanghaiDayKey(ms: number): string {
  return DAY_KEY.format(ms);
}

export function formatShanghai(ms: number): IShanghaiClock {
  const date = new Date(ms);
  return {
    dayKey: DAY_KEY.format(date),
    dateLabel: DATE_LABEL.format(date),
    time: CLOCK.format(date),
    weekday: WEEKDAY.format(date),
  };
}

/** Local midnights in Asia/Shanghai. The zone has no daylight-saving shift. */
export function listShanghaiMidnights(startMs: number, endMs: number): number[] {
  const marks: number[] = [];
  let cursor = Date.parse(`${shanghaiDayKey(startMs)}T00:00:00+08:00`);
  const limit = endMs + 86_400_000;
  while (cursor <= limit && marks.length < 500) {
    if (cursor >= startMs - 86_400_000) marks.push(cursor);
    cursor += 86_400_000;
  }
  return marks;
}

export function formatDuration(seconds: number | undefined): string {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return '—';
  const total = Math.round(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.round((total % 3600) / 60);
  if (hours > 0) return `${hours} 小时 ${minutes} 分`;
  return `${Math.max(minutes, total > 0 ? 1 : 0)} 分钟`;
}

export function formatKm(km: number): string {
  if (!Number.isFinite(km)) return '0';
  if (km >= 100) return km.toFixed(0);
  return km.toFixed(1);
}
