import { readFileSync, statSync } from 'node:fs';

export const SESSION_SCHEMA = 'garage-session/v2';

export interface ISession {
  origin: string;
  vid: string;
  headers: Record<string, string>;
  cookie?: string;
  cookieJar?: Record<string, string>;
  requestHeaders: Record<string, Record<string, string>>;
  carModel?: string;
  capturedAt?: string;
  /** Per-domain capture notes. The platform does not interpret the values. */
  domains: Record<string, unknown>;
}

function asStringRecord(value: unknown): Record<string, string> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const entries = Object.entries(value);
  if (!entries.every(([, child]) => typeof child === 'string')) return null;
  return Object.fromEntries(entries);
}

function asNestedStringRecord(value: unknown): Record<string, Record<string, string>> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const result: Record<string, Record<string, string>> = {};
  for (const [key, child] of Object.entries(value)) {
    const record = asStringRecord(child);
    if (record) result[key] = record;
  }
  return result;
}

function asDomainBag(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}

/**
 * Load a session file produced by tools/mitm/session_capture_addon.py.
 * Refuses world-readable files and any schema other than the current one.
 * Never log the cookie or vid.
 */
export function loadSession(path: string): ISession {
  const mode = statSync(path).mode & 0o777;
  if ((mode & 0o077) !== 0) {
    throw new Error(`Session file is too permissive (${mode.toString(8)}); chmod 600 it first`);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    throw new Error('Cannot read session file');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Session file must be an object');
  }

  const data = parsed as Record<string, unknown>;
  if (data.schema !== SESSION_SCHEMA) {
    throw new Error('Session schema is not supported; run npm run capture:session again');
  }

  const origin = data.origin;
  const vid = data.vid;
  const headers = asStringRecord(data.headers);
  const cookie = typeof data.cookie === 'string' ? data.cookie : undefined;

  if (typeof origin !== 'string' || !/^https?:\/\//.test(origin)) {
    throw new Error('Session is missing a valid origin');
  }
  if (typeof vid !== 'string' || vid.length === 0) {
    throw new Error('Session is missing vid; re-run npm run capture:session');
  }
  if (!headers) {
    throw new Error('Session is missing request headers');
  }
  if (!cookie && !Object.keys(headers).some((key) => key.toLowerCase() === 'authorization')) {
    throw new Error('Session has no cookie or authorization header; re-capture');
  }

  return {
    origin,
    vid,
    headers,
    cookie,
    cookieJar: asStringRecord(data.cookie_jar) ?? undefined,
    requestHeaders: asNestedStringRecord(data.request_headers),
    carModel: typeof data.car_model === 'string' ? data.car_model : undefined,
    capturedAt: typeof data.captured_at === 'string' ? data.captured_at : undefined,
    domains: asDomainBag(data.domains),
  };
}
