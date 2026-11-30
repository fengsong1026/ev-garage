import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { rebuildProjection } from '../src/apps/project';
import { writeJsonFile } from '../src/platform/files';
import { stableDirName } from '../src/platform/files';

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe('rebuildProjection', () => {
  it('builds summaries from raw archives and can be rebuilt after the database is removed', async () => {
    const root = await mkdtemp(join(tmpdir(), 'garage-project-'));
    roots.push(root);
    await writeJsonFile(join(root, 'raw/trip/vehicles.json'), {
      code: 0,
      data: { ownCarList: [{ vid: 'fixture', carModel: 'test-car', vin: 'hidden' }] },
    });
    await writeJsonFile(join(root, 'raw/trip/list/20251127.json'), {
      code: 0,
      data: [
        {
          dayStr: '20251127',
          carTripList: [
            {
              tripId: 'alpha',
              tripStartTime: 1_763_000_000_000,
              tripEndTime: 1_763_000_600_000,
              drivingMileage: 12000,
              drivingDuration: 600000,
              startLocation: 'A',
              endLocation: 'B',
            },
          ],
        },
      ],
    });
    const item = stableDirName('alpha');
    await writeJsonFile(join(root, 'raw/trip/items', item, 'detail.json'), { code: 0, data: { avgSpeed: 30 } });
    await writeJsonFile(join(root, 'raw/trip/items', item, 'track.json'), {
      code: 0,
      data: {
        locationTrack: [
          { times: '1', longitude: 121.1, latitude: 31.1 },
          { times: '2', longitude: 121.2, latitude: 31.2 },
        ],
      },
    });
    await writeJsonFile(join(root, 'raw/charge/list/202511.json'), {
      code: 0,
      data: [{ month: '202511', list: [{ chargeId: 'c1', startTime: 1_763_000_000_000, energy: '1', type: 'DC', duration: 3, batteryEnergy: '2' }] }],
    });

    const databasePath = await rebuildProjection(root);
    const inspect = (path: string) => {
      const database = new DatabaseSync(path, { readOnly: true });
      try {
        const columns = database.prepare('PRAGMA table_info(trip)').all() as Array<{ name: string }>;
        const trip = database.prepare('SELECT mileage_km, track_path, has_track FROM trip').get() as {
          mileage_km: number;
          track_path: string;
          has_track: number;
        };
        const charge = database.prepare('SELECT COUNT(*) AS count FROM charge').get() as { count: number };
        const vehicle = database.prepare('SELECT car_model FROM vehicle').get() as { car_model: string };
        return { columns: columns.map((column) => column.name), trip, charge, vehicle };
      } finally {
        database.close();
      }
    };

    const first = inspect(databasePath);
    expect(first.columns).not.toContain('longitude');
    expect(first.trip.mileage_km).toBe(12);
    expect(first.trip.has_track).toBe(1);
    expect(first.trip.track_path).toContain('track.json');
    expect(first.charge.count).toBe(1);
    expect(first.vehicle.car_model).toBe('test-car');

    await rm(databasePath);
    const second = inspect(await rebuildProjection(root));
    expect(second.trip.mileage_km).toBe(12);
    expect(second.charge.count).toBe(1);
  });
});
