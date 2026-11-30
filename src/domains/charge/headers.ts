import type { ISession } from '../../platform/session';
import { CHARGE_LIST_PATH } from './endpoints';

const DROPPED_HEADERS = new Set(['host', 'content-length', 'connection', 'proxy-connection', 'cookie']);

/** Charging calls use the headers captured for that exact path. */
export function chargeHeaders(session: ISession, path: string): Record<string, string> {
  const source = session.requestHeaders[path] ?? (path === CHARGE_LIST_PATH ? undefined : session.requestHeaders[CHARGE_LIST_PATH]);
  const headers: Record<string, string> = {};
  const chosen = source ?? session.headers;
  for (const [name, value] of Object.entries(chosen)) {
    if (DROPPED_HEADERS.has(name.toLowerCase())) continue;
    headers[name] = value;
  }
  return headers;
}
