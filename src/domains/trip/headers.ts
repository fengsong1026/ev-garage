import type { ISession } from '../../platform/session';
import { TRIP_LIST_PATH } from './endpoints';

const DROPPED_HEADERS = new Set(['host', 'content-length', 'connection', 'proxy-connection', 'cookie']);

/** Prefer the captured headers for this path. Trip reads can reuse the list headers. */
export function tripHeaders(session: ISession, path: string): Record<string, string> {
  const source =
    session.requestHeaders[path] ??
    (path.startsWith('/mobile/trip/') ? session.requestHeaders[TRIP_LIST_PATH] : undefined) ??
    session.headers;
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(source)) {
    if (DROPPED_HEADERS.has(name.toLowerCase())) continue;
    headers[name] = value;
  }
  return headers;
}
