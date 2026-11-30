export interface IShanghaiClock {
  dayKey: string;
  dateLabel: string;
  time: string;
  weekday: string;
}

export { formatDuration, formatKm } from '../ui/format';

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
