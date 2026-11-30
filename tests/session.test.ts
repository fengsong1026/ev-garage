import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CMissingChargeCaptureError, assertChargeCapture } from '../src/domains/charge/capture';
import { CHARGE_LIST_PATH } from '../src/domains/charge/endpoints';
import { CMissingTripCaptureError, readTripCapture } from '../src/domains/trip/capture';
import { TRIP_LIST_PATH } from '../src/domains/trip/endpoints';
import { loadSession } from '../src/platform/session';

const dirs: string[] = [];

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function writeSession(value: unknown, mode = 0o600): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'garage-session-'));
  dirs.push(dir);
  const path = join(dir, 'session.json');
  await writeFile(path, `${JSON.stringify(value)}\n`, { mode });
  await chmod(path, mode);
  return path;
}

const base = {
  schema: 'garage-session/v2',
  origin: 'https://example.test',
  headers: { accept: 'application/json' },
  cookie: 'a=b',
  vid: 'fixture',
  request_headers: {
    [TRIP_LIST_PATH]: { accept: 'application/json' },
  },
  domains: {
    trip: { list_samples: [{ begin_date: '20251127', direction: 1 }] },
    charge: {},
  },
};

describe('loadSession', () => {
  it('loads a v2 session and leaves domain notes for the caller', async () => {
    const session = loadSession(await writeSession(base));
    expect(session.domains.trip).toBeTruthy();
    expect(readTripCapture(session).direction).toBe(1);
    expect(() => assertChargeCapture(session)).toThrow(CMissingChargeCaptureError);
  });

  it('rejects an older schema and a permissive file', async () => {
    const oldSchema = await writeSession({ ...base, schema: 'xiaomi-session/v1' });
    expect(() => loadSession(oldSchema)).toThrow('Session schema is not supported');
    const permissive = await writeSession(base, 0o644);
    expect(() => loadSession(permissive)).toThrow('too permissive');
  });

  it('tells the trip command to reopen the trip page when the sample is missing', async () => {
    const session = loadSession(await writeSession({ ...base, domains: { trip: {}, charge: {} } }));
    expect(() => readTripCapture(session)).toThrow(CMissingTripCaptureError);
  });

  it('accepts a complete charging sample', async () => {
    const session = loadSession(
      await writeSession({
        ...base,
        request_headers: {
          ...base.request_headers,
          [CHARGE_LIST_PATH]: { accept: 'application/json' },
        },
        domains: {
          ...base.domains,
          charge: {
            list_samples: [
              { path: CHARGE_LIST_PATH, cursor: '202511', cursor_kind: 'month', direction: 1 },
              { path: CHARGE_LIST_PATH, cursor_kind: 'month' },
            ],
          },
        },
      }),
    );
    expect(() => assertChargeCapture(session)).not.toThrow();
  });
});
