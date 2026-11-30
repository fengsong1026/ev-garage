import { join } from 'node:path';
import { CReadOnlyClient } from '../../platform/http/client';
import type { IApiEnvelope } from '../../platform/envelope';
import { safeErrorCode } from '../../platform/errors';
import { safeSegment, writeJsonFile } from '../../platform/files';
import type { ISession } from '../../platform/session';
import { assertChargeCapture, readChargeBounds, spanFromChargeBounds } from './capture';
import {
  CHARGE_LIST_PATH,
  CHARGE_MONTH_STATS_PATH,
  CHARGE_MONTHS_PATH,
  CHARGE_RAW_DIR,
} from './endpoints';
import { chargeHeaders } from './headers';
import { walkChargePages } from './pagination';
import { parseChargeList } from './parse';
import type { IChargeRunReport } from './types';

export interface IChargeRemote {
  post<TData>(path: string, body: Record<string, unknown>): Promise<IApiEnvelope<TData>>;
}

export interface IChargeExportOptions {
  session: ISession;
  vid: string;
  /** One vehicle directory: `data/vehicles/<vid>`. */
  outDir: string;
  maxPages?: number;
  today: string;
  remote?: IChargeRemote;
  maxMonthStats?: number;
}

export function chargeRemote(session: ISession, client: CReadOnlyClient): IChargeRemote {
  return {
    post(path, body) {
      return client.post({
        origin: session.origin,
        path,
        headers: chargeHeaders(session, path),
        body,
      });
    },
  };
}

export async function exportCharges(options: IChargeExportOptions): Promise<IChargeRunReport> {
  assertChargeCapture(options.session);
  const remote = options.remote ?? chargeRemote(options.session, new CReadOnlyClient({ session: options.session }));
  const rawDir = join(options.outDir, CHARGE_RAW_DIR);
  const errors: Array<{ stage: string; code: string }> = [];

  const monthsEnvelope = await remote.post<Record<string, unknown>>(CHARGE_MONTHS_PATH, {
    vid: options.vid,
  });
  await writeJsonFile(join(rawDir, 'months.json'), monthsEnvelope);
  const span = spanFromChargeBounds(readChargeBounds(monthsEnvelope.data), options.today);

  const statMonths = options.maxMonthStats === 0 ? [] : span.months.slice(-(options.maxMonthStats ?? span.months.length));
  for (const month of statMonths) {
    const monthKey = month.replace('-', '');
    try {
      const stats = await remote.post<Record<string, unknown>>(CHARGE_MONTH_STATS_PATH, {
        vid: options.vid,
        month: monthKey,
      });
      await writeJsonFile(join(rawDir, 'month-stats', `${monthKey}.json`), stats);
    } catch (error) {
      errors.push({ stage: 'month-stats', code: safeErrorCode(error) });
    }
  }

  const walk = await walkChargePages(
    {
      listCharges: (cursor) =>
        remote.post<unknown>(CHARGE_LIST_PATH, {
          vid: options.vid,
          direction: 1,
          beginMonth: cursor,
        }),
    },
    {
      startCursor: span.startCursor,
      from: span.from,
      to: span.to,
      maxPages: options.maxPages,
      continueOnEmpty: true,
      parseList: (envelope, cursor) => {
        const page = parseChargeList(envelope, cursor);
        if (page.nextCursor && page.nextCursor < span.stopBefore) {
          return { ...page, nextCursor: null };
        }
        return page;
      },
      onPage: async (cursor, envelope) => {
        await writeJsonFile(join(rawDir, 'list', `${safeSegment(cursor)}.json`), envelope);
      },
    },
  );

  const dates = [...walk.records.values()]
    .map((record) => record.startDate)
    .filter((value): value is string => Boolean(value))
    .sort();

  const report: IChargeRunReport = {
    collectedAt: new Date().toISOString(),
    listPages: walk.pages,
    recordCount: walk.records.size,
    missingCount: 0,
    errorCount: errors.length,
    earliest: dates[0],
    latest: dates[dates.length - 1],
    errors: errors.slice(0, 100),
  };
  await writeJsonFile(join(rawDir, 'run.json'), report);
  return report;
}
