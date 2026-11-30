import { createServer, type Server } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CReadOnlyClient } from '../src/platform/http/client';
import type { ISession } from '../src/platform/session';

const servers: Server[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
  vi.restoreAllMocks();
});

function listen(server: Server): Promise<number> {
  servers.push(server);
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('no port');
      resolve(address.port);
    });
  });
}

function session(origin: string): ISession {
  return {
    origin,
    vid: 'fixture',
    headers: { accept: 'application/json' },
    cookie: 'seed=1',
    requestHeaders: {},
    domains: {},
  };
}

describe('CReadOnlyClient', () => {
  it('accepts code 0 and code 200, and rotates the cookie', async () => {
    const seen: string[] = [];
    let calls = 0;
    const port = await listen(
      createServer((req, res) => {
        seen.push(req.headers.cookie ?? '');
        calls += 1;
        const code = calls === 1 ? 0 : 200;
        res.setHeader('set-cookie', 'rotated=yes; Path=/');
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ code, data: { ok: true } }));
      }),
    );
    const client = new CReadOnlyClient({
      session: session(`http://127.0.0.1:${port}`),
      delayMs: 0,
      sleepImpl: async () => undefined,
    });
    const first = await client.post<{ ok: boolean }>({
      origin: `http://127.0.0.1:${port}`,
      path: '/fixture/read',
      headers: {},
      body: { marker: 'secret-body-marker' },
    });
    const second = await client.post<{ ok: boolean }>({
      origin: `http://127.0.0.1:${port}`,
      path: '/fixture/read',
      headers: {},
      body: { marker: 'secret-body-marker' },
    });
    expect(first.code).toBe(0);
    expect(second.code).toBe(200);
    expect(seen[0]).toContain('seed=1');
    expect(seen[1]).toContain('rotated=yes');
  });

  it('stops on 401 and logs only the status', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const port = await listen(
      createServer((_req, res) => {
        res.statusCode = 401;
        res.end('secret-body-marker');
      }),
    );
    const client = new CReadOnlyClient({
      session: session(`http://127.0.0.1:${port}`),
      delayMs: 0,
      sleepImpl: async () => undefined,
    });
    await expect(
      client.post({
        origin: `http://127.0.0.1:${port}`,
        path: '/fixture/read',
        headers: {},
        body: { marker: 'secret-body-marker' },
      }),
    ).rejects.toThrow('Session rejected (HTTP 401)');
    const logged = JSON.stringify(error.mock.calls);
    expect(logged).toContain('401');
    expect(logged).not.toContain('secret-body-marker');
    expect(logged).not.toContain('seed=1');
  });

  it('retries 429 and then accepts the response', async () => {
    let calls = 0;
    const port = await listen(
      createServer((_req, res) => {
        calls += 1;
        if (calls === 1) {
          res.statusCode = 429;
          res.end('later');
          return;
        }
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ code: 0, data: { ok: true } }));
      }),
    );
    const client = new CReadOnlyClient({
      session: session(`http://127.0.0.1:${port}`),
      delayMs: 0,
      sleepImpl: async () => undefined,
    });
    const body = await client.post<{ ok: boolean }>({
      origin: `http://127.0.0.1:${port}`,
      path: '/fixture/read',
      headers: {},
      body: {},
    });
    expect(body.data.ok).toBe(true);
    expect(calls).toBe(2);
  });
});
