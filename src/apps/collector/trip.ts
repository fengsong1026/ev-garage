import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { exportTrips, tripRemote } from '../../domains/trip/export';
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
      'max-trips': { type: 'string' },
      'max-month-stats': { type: 'string' },
    },
    allowPositionals: false,
  });

  const sessionPath = resolve(values.session ?? 'tools/mitm/output/session.json');
  const outDir = resolve(values.out ?? 'data');
  const maxPages = values['max-pages'] ? Number(values['max-pages']) : undefined;
  const maxTrips = values['max-trips'] ? Number(values['max-trips']) : undefined;
  const maxMonthStats = values['max-month-stats'] ? Number(values['max-month-stats']) : undefined;
  if (maxPages !== undefined && (!Number.isInteger(maxPages) || maxPages <= 0)) {
    throw new Error('--max-pages 必须是正整数');
  }
  if (maxTrips !== undefined && (!Number.isInteger(maxTrips) || maxTrips <= 0)) {
    throw new Error('--max-trips 必须是正整数');
  }
  if (maxMonthStats !== undefined && (!Number.isInteger(maxMonthStats) || maxMonthStats < 0)) {
    throw new Error('--max-month-stats 必须是非负整数');
  }

  if (values.fresh === true) {
    console.log('[collectTrip] 等待新会话，请打开 App 的行程页面');
    await waitForFreshSession(sessionPath, sessionMtime(sessionPath));
  }
  const session = loadSession(sessionPath);
  const remote = tripRemote(session, new CReadOnlyClient({ session }));
  const failed = await runForOwnedVehicles({
    post: remote.post.bind(remote),
    sessionVid: session.vid,
    onlyVid: values.vid,
    probe: values.probe === true,
    label: 'collectTrip',
    run: async (car, vehicles) => {
      const report = await exportTrips({
        session,
        vid: car.vid,
        outDir: vehicleDir(outDir, car.vid),
        today: todayInShanghai(),
        maxPages,
        maxTrips,
        maxMonthStats,
        remote,
        vehicles,
      });
      console.log('[collectTrip] 采集完成', {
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
  console.error('[collectTrip] 采集失败', message);
  process.exitCode = 1;
});
