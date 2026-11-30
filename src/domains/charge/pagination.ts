import type { IApiEnvelope } from '../../platform/envelope';
import type { IChargeSummary, IParsedChargePage } from './types';

export interface IChargeListClient {
  listCharges(cursor: string): Promise<IApiEnvelope<unknown>>;
}

export interface IWalkChargeOptions {
  startCursor: string;
  from?: string;
  to?: string;
  maxPages?: number;
  /** Keep walking when a month page has no records but the parser supplies the next month. */
  continueOnEmpty?: boolean;
  parseList: (envelope: IApiEnvelope<unknown>, cursor: string) => IParsedChargePage;
  onPage?: (cursor: string, envelope: IApiEnvelope<unknown>) => Promise<void> | void;
}

export interface IWalkChargeResult {
  records: Map<string, IChargeSummary>;
  pages: number;
  cursors: string[];
}

function inRange(record: IChargeSummary, from?: string, to?: string): boolean {
  if (!record.startDate) return true;
  if (from && record.startDate < from) return false;
  if (to && record.startDate > to) return false;
  return true;
}

/**
 * Walk a charging list using the next cursor supplied by the confirmed parser.
 * An empty page, a missing next cursor, or a repeated cursor stops the walk.
 */
export async function walkChargePages(client: IChargeListClient, options: IWalkChargeOptions): Promise<IWalkChargeResult> {
  const records = new Map<string, IChargeSummary>();
  const cursors: string[] = [];
  const seen = new Set<string>();
  const maxPages = options.maxPages ?? 400;

  let cursor = options.startCursor;
  let pages = 0;

  for (let index = 0; index < maxPages; index += 1) {
    if (seen.has(cursor)) break;
    seen.add(cursor);

    const envelope = await client.listCharges(cursor);
    await options.onPage?.(cursor, envelope);
    pages += 1;
    cursors.push(cursor);

    const page = options.parseList(envelope, cursor);
    if (page.records.length === 0 && !options.continueOnEmpty) break;

    for (const record of page.records) {
      if (!record.chargeId) continue;
      if (!inRange(record, options.from, options.to)) continue;
      records.set(record.chargeId, record);
    }

    const next = page.nextCursor;
    if (!next || seen.has(next)) break;
    cursor = next;
  }

  return { records, pages, cursors };
}
