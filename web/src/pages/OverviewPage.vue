<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { apiGet } from '../api';
import { selectedVid, vehicles } from '../vehicle';
import { loadChargeStats } from '../ui/charge-stats';
import {
  formatCount,
  formatDateRange,
  formatDuration,
  formatKm,
  formatRelativeTime,
  formatTimestamp,
  splitLocalDateTime,
} from '../ui/format';
import type { IChargeStatsLike } from '../ui/summary';
import { summarizeCharges, summarizeTrips } from '../ui/summary';
import AppIcon from '../components/AppIcon.vue';
import CopyButton from '../components/CopyButton.vue';
import DriveCalendar from '../components/DriveCalendar.vue';
import Metric from '../components/Metric.vue';
import Meter from '../components/Meter.vue';
import PageHeader from '../components/PageHeader.vue';
import RouteGlyph from '../components/RouteGlyph.vue';
import Sparkline from '../components/Sparkline.vue';
import StatePanel from '../components/StatePanel.vue';
import StatusBadge from '../components/StatusBadge.vue';
import UiPanel from '../components/UiPanel.vue';

interface ICoverageDomain {
  domain: string;
  earliest?: string;
  latest?: string;
  recordCount: number;
  missingCount: number;
  listPages: number;
  errorCount: number;
  collectedAt?: string;
  status: string;
}

interface ICoverageResponse {
  ok: boolean;
  vehicle: { carModel?: string } | null;
  domains: ICoverageDomain[];
}

interface ITripRow {
  tripId: string;
  startTimeLocal?: string;
  mileageKm?: number;
  durationSec?: number;
  startLocation?: string;
  endLocation?: string;
  hasDetail: boolean;
  hasTrack: boolean;
}

interface IMonthGroup {
  month: string;
  count: number;
}

const router = useRouter();
const status = ref<'loading' | 'empty' | 'error' | 'ready'>('loading');
const coverage = ref<ICoverageResponse | null>(null);
const trips = ref<ITripRow[]>([]);
const chargeMonths = ref<IMonthGroup[]>([]);
const statsByMonth = ref<Record<string, IChargeStatsLike | null>>({});
const coverageError = ref(false);
const tripsError = ref(false);
const chargesError = ref(false);
const year = ref('');

let loadToken = 0;
let controller: AbortController | null = null;

function apiFor(vid: string, path: string): string {
  return `/api/vehicles/${encodeURIComponent(vid)}${path}`;
}

const tripSummary = computed(() => summarizeTrips(trips.value));
const chargeSummary = computed(() => summarizeCharges(chargeMonths.value, statsByMonth.value));
const modelName = computed(
  () =>
    coverage.value?.vehicle?.carModel ??
    vehicles.value.find((item) => item.vid === selectedVid.value)?.carModel ??
    '车辆',
);

const tripDomain = computed(() => coverage.value?.domains.find((item) => item.domain === 'trip'));
const chargeDomain = computed(() => coverage.value?.domains.find((item) => item.domain === 'charge'));

const dataRange = computed(() =>
  formatDateRange(
    tripDomain.value?.earliest ?? tripSummary.value.earliest,
    tripDomain.value?.latest ?? tripSummary.value.latest,
  ),
);

const years = computed(() => {
  const values = new Set(tripSummary.value.days.map((day) => day.date.slice(0, 4)));
  return [...values].sort((a, b) => b.localeCompare(a));
});

const lastCollected = computed(() => {
  const values = (coverage.value?.domains ?? [])
    .map((domain) => domain.collectedAt)
    .filter((value): value is string => Boolean(value))
    .sort();
  return values[values.length - 1];
});

const relativeCollected = computed(() => formatRelativeTime(lastCollected.value));
const absoluteCollected = computed(() => formatTimestamp(lastCollected.value));

const recentTrips = computed(() =>
  [...trips.value]
    .filter((trip) => Boolean(trip.startTimeLocal))
    .sort((a, b) => (b.startTimeLocal ?? '').localeCompare(a.startTimeLocal ?? ''))
    .slice(0, 5),
);

const recentSpark = computed(() =>
  [...trips.value]
    .filter((trip) => Boolean(trip.startTimeLocal) && typeof trip.mileageKm === 'number')
    .sort((a, b) => (a.startTimeLocal ?? '').localeCompare(b.startTimeLocal ?? ''))
    .slice(-12)
    .map((trip) => trip.mileageKm ?? 0),
);

const tripTotal = computed(() => tripDomain.value?.recordCount ?? tripSummary.value.count);
const tripMissing = computed(() => tripDomain.value?.missingCount ?? 0);
const tripComplete = computed(() => Math.max(0, tripTotal.value - tripMissing.value));
const chargeMonthsWithList = computed(() => chargeDomain.value?.listPages ?? 0);
const chargeMonthsMissing = computed(() => chargeDomain.value?.missingCount ?? 0);
const chargeMonthTotal = computed(() => chargeMonthsWithList.value + chargeMonthsMissing.value);
const chargeStatsAvailable = computed(
  () => chargeSummary.value.months.filter((month) => !month.missing).length,
);

const partialError = computed(() => coverageError.value || tripsError.value || chargesError.value);

const healthTone = computed<'ok' | 'warn' | 'danger'>(() => {
  if (coverageError.value) return 'danger';
  const domains = coverage.value?.domains ?? [];
  if (domains.some((domain) => domain.errorCount > 0)) return 'danger';
  if (domains.some((domain) => domain.missingCount > 0)) return 'warn';
  return 'ok';
});

const healthLabel = computed(() => {
  if (coverageError.value) return '读取失败';
  if (healthTone.value === 'danger') return '有错误';
  if (healthTone.value === 'warn') return '部分缺失';
  return '完整';
});

const headerMeta = computed(() => `${modelName.value} · ${dataRange.value}`);

watch(
  years,
  (list) => {
    if (list.length === 0) {
      year.value = String(new Date().getFullYear());
      return;
    }
    if (!list.includes(year.value)) year.value = list[0]!;
  },
  { immediate: true },
);

watch(selectedVid, (vid) => void load(vid), { immediate: true });

onBeforeUnmount(() => controller?.abort());

async function load(vid: string): Promise<void> {
  loadToken += 1;
  const token = loadToken;
  controller?.abort();
  controller = new AbortController();
  const signal = controller.signal;

  coverageError.value = false;
  tripsError.value = false;
  chargesError.value = false;

  if (!vid) {
    coverage.value = null;
    trips.value = [];
    chargeMonths.value = [];
    statsByMonth.value = {};
    status.value = 'empty';
    return;
  }

  status.value = 'loading';
  const [coverageResult, tripsResult, monthsResult] = await Promise.allSettled([
    apiGet<ICoverageResponse>(apiFor(vid, '/coverage'), { signal }),
    apiGet<{ trips: ITripRow[] }>(apiFor(vid, '/trip/trips'), { signal }),
    apiGet<{ months: IMonthGroup[] }>(apiFor(vid, '/charge/months'), { signal }),
  ]);
  if (token !== loadToken) return;

  coverage.value = coverageResult.status === 'fulfilled' ? coverageResult.value : null;
  trips.value = tripsResult.status === 'fulfilled' ? tripsResult.value.trips : [];
  chargeMonths.value = monthsResult.status === 'fulfilled' ? monthsResult.value.months : [];
  coverageError.value = coverageResult.status === 'rejected';
  tripsError.value = tripsResult.status === 'rejected';
  chargesError.value = monthsResult.status === 'rejected';

  if (chargeMonths.value.length > 0) {
    statsByMonth.value = await loadChargeStats(
      vid,
      chargeMonths.value.map((month) => month.month),
      signal,
      4,
    );
    if (token !== loadToken) return;
  } else {
    statsByMonth.value = {};
  }

  const allFailed =
    coverageResult.status === 'rejected' &&
    tripsResult.status === 'rejected' &&
    monthsResult.status === 'rejected';
  if (allFailed) {
    status.value = 'error';
    return;
  }

  const hasRecords =
    (coverage.value?.domains ?? []).some((domain) => domain.recordCount > 0) ||
    trips.value.length > 0 ||
    chargeMonths.value.length > 0;
  status.value = hasRecords ? 'ready' : 'empty';
}

function reload(): void {
  void load(selectedVid.value);
}

function replayLink(trip: ITripRow): { path: string; query: { trip: string } } {
  return { path: '/replay', query: { trip: trip.tripId } };
}

function openMonth(month: string): void {
  void router.push({ path: '/trips', query: { month } });
}

function tripClock(trip: ITripRow): { date: string; time: string; weekday: string } {
  return splitLocalDateTime(trip.startTimeLocal);
}

function tripDuration(trip: ITripRow): string {
  return formatDuration(trip.durationSec);
}
</script>

<template>
  <main class="page">
    <div class="page-inner page-enter">
      <PageHeader title="总览" :meta="headerMeta" icon="gauge">
        <template #actions>
          <button type="button" class="btn btn--ghost btn--sm" @click="reload">
            <AppIcon name="refresh" :size="13" />
            刷新
          </button>
        </template>
      </PageHeader>

      <UiPanel v-if="status === 'loading'">
        <StatePanel state="loading" title="正在读取本机归档…" />
      </UiPanel>

      <UiPanel v-else-if="status === 'error'">
        <StatePanel
          state="error"
          title="本地 API 没有响应"
          detail="请在这台 Mac 上启动本地回放服务，然后重试。"
        >
          <pre class="state-code">npm run replay</pre>
          <template #actions>
            <button type="button" class="btn btn--primary" @click="reload">重试</button>
          </template>
        </StatePanel>
      </UiPanel>

      <UiPanel v-else-if="status === 'empty'">
        <StatePanel
          state="empty"
          title="还没有采集结果"
          detail="先在本机启动脱敏抓包，在 App 里分别打开行程和充电页面，然后运行下面三步。也可以先用合成数据看看界面。"
        >
          <pre class="state-code">npm run capture:session
npm run collect:trip:fresh
npm run collect:charge:fresh
npm run project</pre>
          <template #actions>
            <CopyButton text="npm run collect:trip:fresh" label="复制行程命令" />
            <CopyButton text="npm run demo" label="复制示例命令" />
            <RouterLink class="btn" to="/data">查看数据页</RouterLink>
          </template>
        </StatePanel>
      </UiPanel>

      <template v-else>
        <p v-if="partialError" class="partial-note" role="status">
          部分数据读取失败，已显示可用部分。
          <button type="button" class="btn btn--ghost btn--sm" @click="reload">重试</button>
        </p>

        <section class="kpi-strip" aria-label="归档摘要">
          <span class="kpi-rail" aria-hidden="true">ARCHIVE</span>
          <div class="kpi-cell">
            <Metric label="总里程" :value="formatKm(tripSummary.totalKm)" unit="km" size="lg" />
          </div>
          <div class="kpi-cell">
            <Metric
              label="累计充电"
              :value="formatCount(chargeSummary.totalEnergy)"
              hint="接口原值"
              tone="charge"
              size="lg"
            />
          </div>
          <div class="kpi-cell">
            <Metric label="行程" :value="formatCount(tripSummary.count)" unit="次" />
          </div>
          <div class="kpi-cell">
            <Metric
              label="充电"
              :value="formatCount(chargeSummary.totalCount)"
              unit="次"
              tone="charge"
            />
          </div>
          <div class="kpi-cell">
            <Metric label="平均单程" :value="formatKm(tripSummary.avgKm)" unit="km" />
          </div>
          <div class="kpi-cell">
            <Metric label="最近采集" :value="relativeCollected" :hint="absoluteCollected" />
          </div>
        </section>

        <div class="overview-grid">
          <UiPanel class="calendar-panel" title="行车日历">
            <DriveCalendar
              :days="tripSummary.days"
              :years="years"
              :year="year"
              @update:year="year = $event"
              @select-month="openMonth"
            />
          </UiPanel>

          <UiPanel class="health-panel" title="采集健康度">
            <template #actions>
              <StatusBadge :tone="healthTone" :label="healthLabel" />
            </template>

            <StatePanel
              v-if="coverageError"
              state="error"
              compact
              title="覆盖率读取失败"
              detail="行程与充电数据仍可查看，重试可恢复覆盖率面板。"
            >
              <template #actions>
                <button type="button" class="btn btn--sm" @click="reload">重试</button>
              </template>
            </StatePanel>

            <div v-else class="health-list">
              <Meter
                label="行程记录"
                :value="tripComplete"
                :max="Math.max(tripTotal, 1)"
                :text="`${tripComplete}/${tripTotal}`"
                :hint="`缺失 ${tripMissing} 段详情或轨迹`"
              />
              <Meter
                label="充电月份"
                :value="chargeMonthsWithList"
                :max="Math.max(chargeMonthTotal, 1)"
                :text="`${chargeMonthsWithList}/${chargeMonthTotal} 月`"
                :hint="`月统计可用 ${chargeStatsAvailable}/${chargeMonths.length} 个月`"
                tone="charge"
              />

              <dl class="health-meta">
                <div>
                  <dt>最近采集</dt>
                  <dd :title="absoluteCollected">{{ relativeCollected }}</dd>
                </div>
                <div>
                  <dt>数据范围</dt>
                  <dd>{{ dataRange }}</dd>
                </div>
                <div>
                  <dt>错误</dt>
                  <dd>
                    {{ (coverage?.domains ?? []).reduce((sum, item) => sum + item.errorCount, 0) }}
                  </dd>
                </div>
              </dl>

              <RouterLink class="health-link" to="/data">
                查看数据与备份
                <AppIcon name="arrow-right" :size="13" />
              </RouterLink>
            </div>
          </UiPanel>

          <UiPanel class="recent-panel" title="最近行程">
            <template #actions>
              <Sparkline
                v-if="recentSpark.length > 1"
                :values="recentSpark"
                label="最近 12 段行程里程"
                :width="72"
                :height="20"
              />
              <RouterLink class="panel-link" to="/trips">
                全部行程
                <AppIcon name="arrow-right" :size="12" />
              </RouterLink>
            </template>

            <div v-if="recentTrips.length" class="recent-list">
              <div v-for="trip in recentTrips" :key="trip.tripId" class="recent-row">
                <span class="recent-date num">{{ tripClock(trip).date }}</span>
                <span class="recent-week">{{ tripClock(trip).weekday }}</span>
                <span class="recent-route">
                  <RouteGlyph :has-track="trip.hasTrack" />
                  <span class="recent-route-text">
                    {{ trip.startLocation ?? '—' }} → {{ trip.endLocation ?? '—' }}
                  </span>
                </span>
                <span class="recent-km num">{{ formatKm(trip.mileageKm) }} km</span>
                <span class="recent-time num">{{ tripDuration(trip) }}</span>
                <RouterLink
                  v-if="trip.hasTrack"
                  class="recent-action"
                  :to="replayLink(trip)"
                  :aria-label="`回放 ${trip.startLocation ?? ''} 到 ${trip.endLocation ?? ''}`"
                >
                  <AppIcon name="play" :size="13" />
                </RouterLink>
                <span v-else class="recent-action recent-action--empty">—</span>
              </div>
            </div>
            <p v-else class="muted recent-empty">还没有行程记录。</p>
          </UiPanel>
        </div>
      </template>
    </div>
  </main>
</template>

<style scoped>
.partial-note {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
  padding: 8px 12px;
  color: var(--warn);
  background: color-mix(in srgb, var(--warn) 8%, transparent);
  border: 1px solid color-mix(in srgb, var(--warn) 28%, transparent);
  border-radius: var(--radius-control);
  font-size: var(--text-sm);
}

.overview-grid {
  display: grid;
  grid-template-columns: minmax(0, 7fr) minmax(0, 5fr);
  gap: var(--space-4);
  margin-top: var(--space-4);
}

.calendar-panel {
  min-width: 0;
}

.health-panel {
  min-width: 0;
}

.recent-panel {
  grid-column: 1 / -1;
}

.health-list {
  display: grid;
  gap: var(--space-4);
}

.health-meta {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--space-3);
  margin: 0;
  padding-top: var(--space-3);
  border-top: 1px solid var(--line);
}

.health-meta div {
  display: grid;
  gap: 2px;
}

.health-meta dt {
  color: var(--text-3);
  font-size: 10px;
  letter-spacing: 0.04em;
}

.health-meta dd {
  margin: 0;
  color: var(--text-2);
  font-size: 12px;
}

.health-link,
.panel-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--text-3);
  font-size: 12px;
  text-decoration: none;
}

.health-link:hover,
.panel-link:hover {
  color: var(--drive);
}

.recent-list {
  display: grid;
}

.recent-row {
  display: grid;
  grid-template-columns: 52px 36px minmax(0, 1fr) 76px 92px 32px;
  align-items: center;
  gap: 10px;
  padding: 9px 0;
  border-bottom: 1px solid var(--line);
}

.recent-row:last-child {
  border-bottom: 0;
}

.recent-date {
  color: var(--text-2);
  font-size: 12px;
}

.recent-week {
  color: var(--text-3);
  font-size: 11px;
}

.recent-route {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.recent-route-text {
  overflow: hidden;
  color: var(--text-2);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.recent-km,
.recent-time {
  color: var(--text-2);
  font-size: 11px;
  text-align: right;
}

.recent-action {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  color: var(--drive);
  border: 1px solid color-mix(in srgb, var(--drive) 34%, transparent);
  border-radius: var(--radius-control);
  text-decoration: none;
}

.recent-action:hover {
  background: var(--drive-soft);
}

.recent-action--empty {
  color: var(--text-3);
  border-color: transparent;
}

.recent-empty {
  padding: var(--space-4) 0;
  font-size: var(--text-sm);
}

@media (max-width: 1100px) {
  .overview-grid {
    grid-template-columns: 1fr;
  }

  .recent-panel {
    grid-column: auto;
  }
}

@media (max-width: 720px) {
  .health-meta {
    grid-template-columns: 1fr;
  }

  .recent-row {
    grid-template-columns: 52px minmax(0, 1fr) auto;
    gap: 4px 8px;
    padding: 12px 0;
  }

  .recent-week {
    display: none;
  }

  .recent-route {
    grid-column: 1 / -1;
    grid-row: 2;
  }

  .recent-km {
    grid-column: 2;
    grid-row: 1;
    text-align: right;
  }

  .recent-time {
    display: none;
  }

  .recent-action {
    grid-column: 3;
    grid-row: 1 / span 2;
    width: var(--touch);
    height: var(--touch);
  }
}
</style>