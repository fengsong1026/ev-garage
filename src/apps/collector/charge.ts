import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chargeRemote, exportCharges } from '../../domains/charge/export';
import { tripRemote } from '../../domains/trip/export';
import { CReadOnlyClient } from '../../platform/http/client';
import { loadSession } from '../../platform/session';
import { todayInShanghai } from '../../platform/time';
import { vehicleDir } from '../../platform/vehicle';
import { sessionMtime, waitForFreshSession } from './fresh';
import { runForOwnedVehicles } from './owned';

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      session: { type: 'string', default: 'tools/mitm/output/session.json' },
      out: { type: 'string', default: 'data' },
      fresh: { type: 'boolean', default: false },
      probe: { type: 'boolean', default: false },
      vid: { type: 'string' },
      'max-pages': { type: 'string' },
      'max-month-stats': { type: 'string' },
    },
    allowPositionals: false,
  });

  const sessionPath = resolve(values.session ?? 'tools/mitm/output/session.json');
  const outDir = resolve(values.out ?? 'data');
  const maxPages = values['max-pages'] ? Number(values['max-pages']) : undefined;
  const maxMonthStats = values['max-month-stats'] ? Number(values['max-month-stats']) : undefined;
  if (maxPages !== undefined && (!Number.isInteger(maxPages) || maxPages <= 0)) {
    throw new Error('--max-pages 必须是正整数');
  }
  if (maxMonthStats !== undefined && (!Number.isInteger(maxMonthStats) || maxMonthStats < 0)) {
    throw new Error('--max-month-stats 必须是非负整数');
  }

  if (values.fresh === true) {
    console.log('[collectCharge] 等待新会话，请打开 App 的充电记录页面');
    await waitForFreshSession(sessionPath, sessionMtime(sessionPath));
  }
  const session = loadSession(sessionPath);
  const client = new CReadOnlyClient({ session });
  const listing = tripRemote(session, client);
  const remote = chargeRemote(session, client);
  const failed = await runForOwnedVehicles({
    post: listing.post.bind(listing),
    sessionVid: session.vid,
    onlyVid: values.vid,
    probe: values.probe === true,
    label: 'collectCharge',
    run: async (car) => {
      const report = await exportCharges({
        session,
        vid: car.vid,
        outDir: vehicleDir(outDir, car.vid),
        today: todayInShanghai(),
        maxPages,
        maxMonthStats,
        remote,
      });
      console.log('[collectCharge] 采集完成', {
        carModel: car.carModel ?? '',
        listPages: report.listPages,
        recordCount: report.recordCount,
        missingCount: report.missingCount,
        errorCount: report.errorCount,
        earliest: report.earliest,
        latest: report.latest,
      });
    },
  });
  if (failed) process.exitCode = 1;
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'unknown error';
  console.error('[collectCharge] 采集失败', message);
  process.exitCode = 1;
});
