import { statSync } from 'node:fs';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Wait until the session file has changed and then stopped changing briefly. */
export async function waitForFreshSession(sessionPath: string, initialMtime: number, timeoutMs = 120_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastMtime = initialMtime;
  let changedAt = 0;

  while (Date.now() < deadline) {
    let mtime = lastMtime;
    try {
      mtime = statSync(sessionPath).mtimeMs;
    } catch {
      // The addon writes atomically; a transient missing file is fine.
    }
    if (mtime !== lastMtime) {
      lastMtime = mtime;
      changedAt = Date.now();
    } else if (changedAt > 0 && Date.now() - changedAt >= 250) {
      return;
    }
    await sleep(150);
  }
  throw new Error('等待新会话超时');
}

export function sessionMtime(sessionPath: string): number {
  return statSync(sessionPath).mtimeMs;
}
