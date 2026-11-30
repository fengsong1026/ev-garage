import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { rebuildAllVehicles } from '../project';

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      out: { type: 'string', default: 'data' },
    },
    allowPositionals: false,
  });
  const outDir = resolve(values.out ?? 'data');
  const count = await rebuildAllVehicles(outDir);
  console.log('[project] 投影已重建', { count, database: true });
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'unknown error';
  console.error('[project] 重建失败', message);
  process.exitCode = 1;
});
