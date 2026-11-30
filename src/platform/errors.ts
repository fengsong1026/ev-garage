/** Keep only status words. Never keep a response body, cookie, or record id. */
export function safeErrorCode(error: unknown): string {
  if (!(error instanceof Error)) return 'unknown';
  const match = /(?:Session rejected|HTTP \d+|API code \d+|Invalid JSON|Network request failed)[^\n]*/.exec(
    error.message,
  );
  return (match?.[0] ?? error.name).slice(0, 120);
}
