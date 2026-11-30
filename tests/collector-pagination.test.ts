import { describe, expect, it } from 'vitest';
import type { IApiEnvelope } from '../src/platform/envelope';
import { walkTripPages } from '../src/domains/trip/pagination';
import type { IDayGroup } from '../src/domains/trip/types';

const pages: Record<string, IDayGroup[]> = {
  '20251127': [
    { dayStr: '20251123', carTripList: [{ tripId: 't1' }] },
    { dayStr: '20251124', carTripList: [{ tripId: 't2' }] },
    { dayStr: '20251125', carTripList: [{ tripId: 't3' }] },
    { dayStr: '20251126', carTripList: [{ tripId: 't4' }] },
    { dayStr: '20251127', carTripList: [{ tripId: 't5' }] },
  ],
  '20251122': [
    {
      dayStr: '20251122',
      carTripList: [{ tripId: 't6' }],
      timeLineList: [{ tripId: 't6' }, { tripId: 'timeline-only' }],
    },
  ],
  '20251121': [
    { dayStr: '20251119', carTripList: [{ tripId: 't7' }] },
    { dayStr: '20251120', carTripList: [{ tripId: 't8' }] },
    { dayStr: '20251121', carTripList: [{ tripId: 't9' }] },
  ],
  '20251118': [],
};

const client = {
  async listTrips(beginDate: string): Promise<IApiEnvelope<IDayGroup[]>> {
    return { code: 0, data: pages[beginDate] ?? [] };
  },
};

describe('walkTripPages', () => {
  it('walks backwards using first_day - 1 and deduplicates trips', async () => {
    const visited: string[] = [];
    const result = await walkTripPages(client, {
      from: '2025-04-08',
      to: '2025-11-27',
      format: 'compact',
      direction: 1,
      onPage: (beginDate) => {
        visited.push(beginDate);
      },
    });

    expect(visited).toEqual(['20251127', '20251122', '20251121', '20251118']);
    expect(result.pages).toBe(4);
    expect(result.days.size).toBe(9);
    expect(result.trips.size).toBe(9);
    expect([...result.extraTripIds]).toEqual(['timeline-only']);
  });

  it('filters days outside the requested range', async () => {
    const boundaryClient = {
      async listTrips(): Promise<IApiEnvelope<IDayGroup[]>> {
        return {
          code: 0,
          data: [
            { dayStr: '20250407', carTripList: [{ tripId: 'before' }] },
            { dayStr: '20250408', carTripList: [{ tripId: 'on-start' }] },
          ],
        };
      },
    };

    const result = await walkTripPages(boundaryClient, {
      from: '2025-04-08',
      to: '2025-04-30',
      format: 'compact',
      direction: 1,
    });

    expect([...result.trips.keys()]).toEqual(['on-start']);
    expect(result.days.has('2025-04-08')).toBe(true);
    expect(result.days.has('2025-04-07')).toBe(false);
  });
});