import { describe, expect, it } from 'vitest';
import type { IApiEnvelope } from '../src/platform/envelope';
import { walkChargePages } from '../src/domains/charge/pagination';
import type { IParsedChargePage } from '../src/domains/charge/types';

function envelope(page: IParsedChargePage): IApiEnvelope<unknown> {
  return { code: 0, data: page };
}

function clientFor(pages: Record<string, IParsedChargePage>) {
  const visited: string[] = [];
  return {
    visited,
    async listCharges(cursor: string): Promise<IApiEnvelope<unknown>> {
      visited.push(cursor);
      return envelope(pages[cursor] ?? { records: [], nextCursor: null });
    },
  };
}

describe('walkChargePages', () => {
  it('follows the parser cursor and deduplicates records', async () => {
    const pages: Record<string, ParsedChargePage> = {
      a: { records: [{ chargeId: 'c1', startDate: '2025-11-27' }], nextCursor: 'b' },
      b: {
        records: [
          { chargeId: 'c2', startDate: '2025-11-26' },
          { chargeId: 'c1', startDate: '2025-11-27' },
        ],
        nextCursor: 'c',
      },
      c: { records: [{ chargeId: 'c3', startDate: '2025-11-25' }], nextCursor: null },
    };
    const client = clientFor(pages);
    const result = await walkChargePages(client, {
      startCursor: 'a',
      parseList: (page) => page.data as IParsedChargePage,
    });

    expect(client.visited).toEqual(['a', 'b', 'c']);
    expect(result.pages).toBe(3);
    expect([...result.records.keys()]).toEqual(['c1', 'c2', 'c3']);
  });

  it('stops on an empty page', async () => {
    const client = clientFor({
      a: { records: [{ chargeId: 'c1' }], nextCursor: 'b' },
      b: { records: [], nextCursor: 'c' },
      c: { records: [{ chargeId: 'c3' }], nextCursor: null },
    });
    const result = await walkChargePages(client, {
      startCursor: 'a',
      parseList: (page) => page.data as IParsedChargePage,
    });

    expect(client.visited).toEqual(['a', 'b']);
    expect([...result.records.keys()]).toEqual(['c1']);
  });

  it('drops records outside the requested range', async () => {
    const client = clientFor({
      a: {
        records: [
          { chargeId: 'before', startDate: '2025-04-07' },
          { chargeId: 'inside', startDate: '2025-04-08' },
          { chargeId: 'undated' },
        ],
        nextCursor: null,
      },
    });
    const result = await walkChargePages(client, {
      startCursor: 'a',
      from: '2025-04-08',
      to: '2025-04-30',
      parseList: (page) => page.data as IParsedChargePage,
    });

    expect([...result.records.keys()]).toEqual(['inside', 'undated']);
  });

  it('stops when the next cursor was already requested', async () => {
    const client = clientFor({
      a: { records: [{ chargeId: 'c1' }], nextCursor: 'b' },
      b: { records: [{ chargeId: 'c2' }], nextCursor: 'a' },
    });
    const result = await walkChargePages(client, {
      startCursor: 'a',
      parseList: (page) => page.data as IParsedChargePage,
    });

    expect(client.visited).toEqual(['a', 'b']);
    expect(result.pages).toBe(2);
    expect([...result.records.keys()]).toEqual(['c1', 'c2']);
  });

  it('continues through an empty month when asked', async () => {
    const client = clientFor({
      '202511': { records: [{ chargeId: 'c1', startDate: '2025-11-02' }], nextCursor: '202510' },
      '202510': { records: [], nextCursor: '202509' },
      '202509': { records: [{ chargeId: 'c2', startDate: '2025-09-02' }], nextCursor: null },
    });
    const result = await walkChargePages(client, {
      startCursor: '202511',
      continueOnEmpty: true,
      parseList: (page) => page.data as IParsedChargePage,
    });

    expect(client.visited).toEqual(['202511', '202510', '202509']);
    expect([...result.records.keys()]).toEqual(['c1', 'c2']);
  });
});
