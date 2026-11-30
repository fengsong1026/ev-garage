import type { IApiEnvelope } from '../envelope';
import type { ISession } from '../session';

export interface IReadOnlyCall {
  origin: string;
  path: string;
  headers: Record<string, string>;
  body: unknown;
}

export interface IHttpClientOptions {
  session: ISession;
  delayMs?: number;
  maxAttempts?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  sleepImpl?: (ms: number) => Promise<void>;
}

interface ICookieRecord {
  name: string;
  value: string;
  domain: string;
  path: string;
}

const DROPPED_HEADERS = new Set(['host', 'content-length', 'connection', 'proxy-connection', 'cookie']);

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseCookieHeader(value: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const part of value.split(';')) {
    const separator = part.indexOf('=');
    if (separator <= 0) continue;
    result[part.slice(0, separator).trim()] = part.slice(separator + 1).trim();
  }
  return result;
}

function domainMatches(host: string, domain: string): boolean {
  const normalized = domain.replace(/^\./, '').toLowerCase();
  return host === normalized || host.endsWith(`.${normalized}`);
}

function isSuccessCode(code: number): boolean {
  return code === 0 || (code >= 200 && code < 300);
}

/**
 * Read-only POST client. The caller supplies the path, headers, and body.
 * Success codes, 401/403, rate limiting, and cookie rotation stay here.
 */
export class CReadOnlyClient {
  private readonly cookies = new Map<string, ICookieRecord>();
  private readonly delayMs: number;
  private readonly maxAttempts: number;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly sleepImpl: (ms: number) => Promise<void>;

  constructor(options: IHttpClientOptions) {
    this.delayMs = options.delayMs ?? 350;
    this.maxAttempts = options.maxAttempts ?? 3;
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.sleepImpl = options.sleepImpl ?? defaultSleep;

    const host = new URL(options.session.origin).hostname.toLowerCase();
    const seed = options.session.cookieJar ?? parseCookieHeader(options.session.cookie ?? '');
    for (const [name, value] of Object.entries(seed)) {
      this.cookies.set(`${host}\t/\t${name}`, { name, value, domain: host, path: '/' });
    }
  }

  async post<TData>(call: IReadOnlyCall): Promise<IApiEnvelope<TData>> {
    await this.sleepImpl(this.delayMs);

    const url = new URL(call.path, call.origin);
    const headers: Record<string, string> = {};
    for (const [name, value] of Object.entries(call.headers)) {
      if (DROPPED_HEADERS.has(name.toLowerCase())) continue;
      headers[name] = value;
    }
    const cookie = this.cookieHeaderFor(url);
    if (cookie) headers.cookie = cookie;
    headers['content-type'] = 'application/json';

    const response = await this.fetchWithRetry(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(call.body),
    });

    this.mergeSetCookies(response, url);

    if (response.status === 401 || response.status === 403) {
      console.error('[CReadOnlyClient.post] 会话被拒绝', { status: response.status });
      throw new Error(`Session rejected (HTTP ${response.status})`);
    }
    if (!response.ok) {
      console.error('[CReadOnlyClient.post] 请求失败', { status: response.status });
      throw new Error(`HTTP ${response.status}`);
    }

    let envelope: IApiEnvelope<TData>;
    try {
      envelope = (await response.json()) as IApiEnvelope<TData>;
    } catch {
      throw new Error('Invalid JSON response');
    }
    if (typeof envelope.code !== 'number') {
      throw new Error('Missing response code');
    }
    if (!isSuccessCode(envelope.code)) {
      console.error('[CReadOnlyClient.post] 业务码失败', { status: envelope.code });
      throw new Error(`API code ${envelope.code}`);
    }
    return envelope;
  }

  private cookieHeaderFor(url: URL): string {
    const host = url.hostname.toLowerCase();
    const pathname = url.pathname || '/';
    const chosen = new Map<string, ICookieRecord>();

    for (const cookie of this.cookies.values()) {
      if (!domainMatches(host, cookie.domain)) continue;
      if (!pathname.startsWith(cookie.path)) continue;

      const existing = chosen.get(cookie.name);
      const better =
        !existing ||
        cookie.domain.length > existing.domain.length ||
        (cookie.domain.length === existing.domain.length && cookie.path.length > existing.path.length);
      if (better) chosen.set(cookie.name, cookie);
    }

    return [...chosen.values()].map((cookie) => `${cookie.name}=${cookie.value}`).join('; ');
  }

  private mergeSetCookies(response: Response, requestUrl: URL): void {
    const rawCookies = response.headers.getSetCookie();
    for (const raw of rawCookies) {
      const parts = raw.split(';');
      const pair = (parts.shift() ?? '').trim();
      const separator = pair.indexOf('=');
      if (separator <= 0) continue;

      const name = pair.slice(0, separator).trim();
      const value = pair.slice(separator + 1).trim();
      const attributes: Record<string, string> = {};
      for (const attribute of parts) {
        const index = attribute.indexOf('=');
        if (index === -1) {
          attributes[attribute.trim().toLowerCase()] = '';
        } else {
          attributes[attribute.slice(0, index).trim().toLowerCase()] = attribute.slice(index + 1).trim();
        }
      }

      const domain = (attributes.domain ?? requestUrl.hostname).toLowerCase();
      const cookiePath = attributes.path ?? '/';
      const key = `${domain}\t${cookiePath}\t${name}`;

      const maxAge = attributes['max-age'] !== undefined ? Number(attributes['max-age']) : undefined;
      const expires = attributes.expires ? Date.parse(attributes.expires) : undefined;
      const expired =
        (maxAge !== undefined && Number.isFinite(maxAge) && maxAge <= 0) ||
        (expires !== undefined && Number.isFinite(expires) && expires <= Date.now());

      if (expired) {
        this.cookies.delete(key);
      } else {
        this.cookies.set(key, { name, value, domain, path: cookiePath });
      }
    }
  }

  private async fetchWithRetry(url: URL, init: RequestInit): Promise<Response> {
    for (let attempt = 0; attempt < this.maxAttempts; attempt += 1) {
      try {
        const response = await this.fetchImpl(url, {
          ...init,
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        if ((response.status === 429 || response.status >= 500) && attempt < this.maxAttempts - 1) {
          await this.sleepImpl(1000 * 2 ** attempt);
          continue;
        }
        return response;
      } catch {
        if (attempt < this.maxAttempts - 1) {
          await this.sleepImpl(1000 * 2 ** attempt);
        }
      }
    }
    console.error('[CReadOnlyClient.post] 网络失败');
    throw new Error('Network request failed after retries');
  }
}
