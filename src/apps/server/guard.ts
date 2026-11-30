import type { IncomingMessage } from 'node:http';

const CSRF_HEADER = 'x-garage-csrf';

export function isLoopbackHost(host: string | undefined): boolean {
  if (!host) return false;
  const hostname = host.startsWith('[') ? host.slice(0, host.indexOf(']') + 1) : host.replace(/:\d+$/, '');
  return hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '[::1]';
}

/** Same-origin, loopback-only, custom-header guard against CSRF and DNS rebinding. */
export function isTrustedLocalRequest(req: IncomingMessage): boolean {
  if (!isLoopbackHost(req.headers.host)) return false;
  const origin = req.headers.origin;
  if (origin !== undefined) {
    if (origin === 'null') return false;
    try {
      const url = new URL(origin);
      if (url.protocol !== 'http:' || url.host !== req.headers.host || !isLoopbackHost(url.host)) {
        return false;
      }
    } catch {
      return false;
    }
  }
  return req.headers[CSRF_HEADER] === '1';
}
