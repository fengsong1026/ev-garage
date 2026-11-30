import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createAppServer } from '../src/apps/server/app';
import { isTrustedLocalRequest } from '../src/apps/server/guard';

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

function request(headers: IncomingMessage['headers']): IncomingMessage {
  return { headers } as IncomingMessage;
}

describe('local request guard', () => {
  it('requires a loopback host and the csrf header', () => {
    expect(
      isTrustedLocalRequest(
        request({ host: '127.0.0.1:43174', origin: 'http://127.0.0.1:43174', 'x-garage-csrf': '1' }),
      ),
    ).toBe(true);
    expect(isTrustedLocalRequest(request({ host: '127.0.0.1:43174', origin: 'http://127.0.0.1:43174' }))).toBe(false);
    expect(
      isTrustedLocalRequest(
        request({ host: 'evil.example', origin: 'http://evil.example', 'x-garage-csrf': '1' }),
      ),
    ).toBe(false);
  });

  it('serves an empty coverage projection for a new data directory', async () => {
    const root = await mkdtemp(join(tmpdir(), 'garage-server-'));
    roots.push(root);
    const server = createAppServer({ dataDir: join(root, 'data'), modelsDir: join(root, 'models') });
    const port = await new Promise<number>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const address = server.address();
        if (!address || typeof address === 'string') throw new Error('no port');
        resolve(address.port);
      });
    });
    try {
      const headers = { origin: `http://127.0.0.1:${port}`, 'x-garage-csrf': '1' };
      const denied = await fetch(`http://127.0.0.1:${port}/api/vehicles`);
      expect(denied.status).toBe(403);
      const allowed = await fetch(`http://127.0.0.1:${port}/api/vehicles`, { headers });
      expect(allowed.status).toBe(200);
      const body = (await allowed.json()) as { vehicles: unknown[] };
      expect(body.vehicles).toEqual([]);
      const unknown = await fetch(`http://127.0.0.1:${port}/api/vehicles/missing/coverage`, { headers });
      expect(unknown.status).toBe(404);
      await mkdir(join(root, 'data/vehicles/car-a'), { recursive: true });
      const coverage = await fetch(`http://127.0.0.1:${port}/api/vehicles/car-a/coverage`, { headers });
      expect(coverage.status).toBe(200);
      const projected = (await coverage.json()) as { domains: Array<{ domain: string; recordCount: number }> };
      expect(projected.domains.map((item) => item.domain).sort()).toEqual(['charge', 'trip']);
      expect(projected.domains.every((item) => item.recordCount === 0)).toBe(true);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});