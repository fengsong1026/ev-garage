import { apiGet } from '../api';
import type { IChargeStatsLike } from './summary';

interface IChargeStatsResponse {
  ok: boolean;
  stats: IChargeStatsLike | null;
}

const cache = new Map<string, IChargeStatsLike | null>();
const inflight = new Map<string, Promise<IChargeStatsLike | null>>();

export function clearChargeStatsCache(): void {
  cache.clear();
  inflight.clear();
}

/** Cache successful responses (including a genuine null), never network failures. */
export async function fetchChargeStats(
  vid: string,
  month: string,
  signal?: AbortSignal,
): Promise<IChargeStatsLike | null> {
  const key = `${vid}:${month}`;
  if (cache.has(key)) return cache.get(key) ?? null;

  const pending = inflight.get(key);
  if (pending) return pending;

  const request = apiGet<IChargeStatsResponse>(
    `/api/vehicles/${encodeURIComponent(vid)}/charge/stats?month=${encodeURIComponent(month)}`,
    { signal },
  )
    .then((body) => {
      const stats = body.stats ?? null;
      cache.set(key, stats);
      return stats;
    })
    .finally(() => {
      inflight.delete(key);
    });

  inflight.set(key, request);
  return request;
}

/** Load a range with bounded concurrency; a failed month resolves to null. */
export async function loadChargeStats(
  vid: string,
  months: string[],
  signal?: AbortSignal,
  concurrency = 4,
): Promise<Record<string, IChargeStatsLike | null>> {
  const result: Record<string, IChargeStatsLike | null> = {};
  let cursor = 0;

  async function worker(): Promise<void> {
    while (!signal?.aborted) {
      const index = cursor;
      cursor += 1;
      const month = months[index];
      if (!month) return;
      try {
        result[month] = await fetchChargeStats(vid, month, signal);
      } catch {
        result[month] = null;
      }
    }
  }

  const workers = Array.from(
    { length: Math.min(Math.max(1, concurrency), months.length) },
    () => worker(),
  );
  await Promise.all(workers);
  return result;
}