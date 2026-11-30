<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { apiGet } from '../api';
import { selectedVid } from '../vehicle';
import { loadChargeStats, fetchChargeStats } from '../ui/charge-stats';
import { formatRaw, parseNumericText, splitLocalDateTime } from '../ui/format';
import type { IChargeStatsLike } from '../ui/summary';
import { summarizeCharges } from '../ui/summary';
import AppIcon from '../components/AppIcon.vue';
import BarSeries from '../components/BarSeries.vue';
import DataTable from '../components/DataTable.vue';
import Metric from '../components/Metric.vue';
import PageHeader from '../components/PageHeader.vue';
import StatePanel from '../components/StatePanel.vue';
import StatusBadge from '../components/StatusBadge.vue';
import UiPanel from '../components/UiPanel.vue';

interface IMonthGroup {
  month: string;
  count: number;
}

interface IChargeRow {
  chargeId: string;
  startTimeLocal?: string;
  energy?: string;
  duration?: number;
  batteryEnergy?: string;
  chargeType?: string;
}

const status = ref<'loading' | 'empty' | 'error' | 'ready'>('loading');
const months = ref<IMonthGroup[]>([]);
const month = ref('');
const records = ref<IChargeRow[]>([]);
const allStats = ref<Record<string, IChargeStatsLike | null>>({});
const selectedStats = ref<IChargeStatsLike | null>(null);
const selectedLoading = ref(false);
const recordsError = ref(false);

let loadToken = 0;
let selectedToken = 0;
let controller: AbortController | null = null;

const columns = [
  { key: 'start', label: '开始', width: '126px' },
  { key: 'type', label: '类型', width: '78px' },
  { key: 'energy', label: '电量', align: 'right' as const, width: '86px' },
  { key: 'duration', label: '时长', align: 'right' as const, width: '76px' },
  { key: 'battery', label: '电池电量', align: 'right' as const, width: '90px' },
];

const summary = computed(() => summarizeCharges(months.value, allStats.value));
const selectedGroup = computed(() => months.value.find((item) => item.month === month.value));
const recordCount = computed(() => records.value.length || selectedGroup.value?.count || 0);
const headerMeta = computed(() => {
  const total = months.value.reduce((sum, item) => sum + item.count, 0);
  return `${months.value.length} 个月 · ${total} 次充电`;
});

const fallback = computed(() => {
  let energy = 0;
  let ac = 0;
  let dc = 0;
  for (const record of records.value) {
    const value = parseNumericText(record.energy);
    if (!Number.isFinite(value)) continue;
    energy += value;
    if (record.chargeType === 'ac') ac += value;
    if (record.chargeType === 'dc') dc += value;
  }
  return { energy, ac, dc };
});

const energyValue = computed(
  () => selectedStats.value?.totalChargeEnergy ?? (fallback.value.energy > 0 ? fallback.value.energy.toFixed(1) : '—'),
);
const priceValue = computed(() => selectedStats.value?.totalPrice ?? '—');
const acValue = computed(
  () => selectedStats.value?.totalAcEnergy ?? (fallback.value.ac > 0 ? fallback.value.ac.toFixed(1) : '—'),
);
const dcValue = computed(
  () => selectedStats.value?.totalDcEnergy ?? (fallback.value.dc > 0 ? fallback.value.dc.toFixed(1) : '—'),
);
const statsHint = computed(() =>
  selectedStats.value ? '接口原值' : '月统计未采集，按记录合计',
);

const chartItems = computed(() =>
  summary.value.months.slice(-12).map((point) => ({
    key: point.month,
    label: point.month.slice(5),
    value: point.dc,
    secondary: point.ac,
    missing: point.missing,
    title: point.month,
  })),
);

watch(selectedVid, (vid) => void loadMonths(vid), { immediate: true });

async function loadMonths(vid: string): Promise<void> {
  loadToken += 1;
  const token = loadToken;
  controller?.abort();
  controller = new AbortController();
  const signal = controller.signal;

  if (!vid) {
    months.value = [];
    month.value = '';
    records.value = [];
    allStats.value = {};
    status.value = 'empty';
    return;
  }

  status.value = 'loading';
  records.value = [];
  selectedStats.value = null;
  allStats.value = {};

  try {
    const body = await apiGet<{ months: IMonthGroup[] }>(
      `/api/vehicles/${encodeURIComponent(vid)}/charge/months`,
      { signal },
    );
    if (token !== loadToken) return;
    months.value = body.months;
    if (body.months.length === 0) {
      status.value = 'empty';
      month.value = '';
      return;
    }

    const previousMonth = month.value;
    month.value = body.months.some((item) => item.month === previousMonth)
      ? previousMonth
      : body.months[0]!.month;
    status.value = 'ready';
    void loadSelected(month.value);

    const stats = await loadChargeStats(
      vid,
      body.months.map((item) => item.month),
      signal,
      4,
    );
    if (token !== loadToken) return;
    allStats.value = stats;
  } catch (error) {
    if (token !== loadToken) return;
    console.error('[ChargesPage] 读取月份失败', error);
    months.value = [];
    status.value = 'error';
  }
}

async function loadSelected(value: string): Promise<void> {
  selectedToken += 1;
  const token = selectedToken;
  const vid = selectedVid.value;
  if (!vid || !value) return;

  selectedLoading.value = true;
  recordsError.value = false;
  records.value = [];
  selectedStats.value = null;
  const [recordsResult, statsResult] = await Promise.allSettled([
    apiGet<{ records: IChargeRow[] }>(
      `/api/vehicles/${encodeURIComponent(vid)}/charge/records?month=${encodeURIComponent(value)}`,
    ),
    fetchChargeStats(vid, value),
  ]);
  if (token !== selectedToken) return;

  records.value =
    recordsResult.status === 'fulfilled'
      ? [...recordsResult.value.records].sort((a, b) =>
          (b.startTimeLocal ?? '').localeCompare(a.startTimeLocal ?? ''),
        )
      : [];
  selectedStats.value = statsResult.status === 'fulfilled' ? statsResult.value : null;
  recordsError.value = recordsResult.status === 'rejected';
  selectedLoading.value = false;
}

function reload(): void {
  void loadMonths(selectedVid.value);
}

function selectMonth(value: string): void {
  month.value = value;
  void loadSelected(value);
}

function clock(record: IChargeRow): { date: string; time: string; weekday: string } {
  return splitLocalDateTime(record.startTimeLocal);
}

function typeLabel(type: string | undefined): string {
  if (type === 'dc') return '直流';
  if (type === 'ac') return '交流';
  return type ?? '—';
}

function typeTone(type: string | undefined): 'charge' | 'neutral' {
  return type === 'dc' || type === 'ac' ? 'charge' : 'neutral';
}

function rowKey(record: IChargeRow): string {
  return record.chargeId;
}

function retrySelected(): void {
  void loadSelected(month.value);
}
</script>

<template>
  <main class="page">
    <div class="page-inner page-enter">
      <PageHeader title="充电" :meta="headerMeta" icon="bolt">
        <template #actions>
          <button type="button" class="btn btn--ghost btn--sm" @click="reload">
            <AppIcon name="refresh" :size="13" />
            刷新
          </button>
        </template>
      </PageHeader>

      <UiPanel v-if="status === 'loading'">
        <StatePanel state="loading" title="正在读取充电记录…" />
      </UiPanel>

      <UiPanel v-else-if="status === 'error'">
        <StatePanel
          state="error"
          title="充电记录读不出来"
          detail="确认本地 API 正在运行，然后重试。"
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
          title="还没有充电记录"
          detail="在 App 的充电记录页面生成会话后，运行采集和投影命令；也可以先用合成数据看看页面。"
        >
          <pre class="state-code">npm run collect:charge:fresh
npm run project</pre>
          <template #actions>
            <button type="button" class="btn btn--primary" @click="reload">重试</button>
            <RouterLink class="btn" to="/">回到总览</RouterLink>
          </template>
        </StatePanel>
      </UiPanel>

      <template v-else>
        <div class="chip-row month-rail" aria-label="选择月份">
          <button
            v-for="item in months"
            :key="item.month"
            type="button"
            class="month-pill"
            :aria-pressed="item.month === month"
            @click="selectMonth(item.month)"
          >
            <span class="month-name">{{ item.month }}</span>
            <span class="month-count">{{ item.count }} 次</span>
          </button>
        </div>

        <section class="kpi-strip charges-kpi" aria-label="本月充电摘要">
          <div class="kpi-cell">
            <Metric label="本月电量" :value="formatRaw(energyValue)" :hint="statsHint" tone="charge" />
          </div>
          <div class="kpi-cell">
            <Metric label="本月金额" :value="formatRaw(priceValue)" :hint="statsHint" tone="charge" />
          </div>
          <div class="kpi-cell">
            <Metric label="充电次数" :value="recordCount" unit="次" />
          </div>
          <div class="kpi-cell">
            <Metric label="交流 / 直流" :value="`${formatRaw(acValue)} / ${formatRaw(dcValue)}`" />
          </div>
        </section>

        <UiPanel class="chart-panel" title="月度电量">
          <template #actions>
            <div class="chart-legend" aria-hidden="true">
              <span><i class="chart-swatch" data-tone="charge" />直流</span>
              <span><i class="chart-swatch" data-tone="charge-soft" />交流</span>
              <span><i class="chart-swatch" data-tone="muted" />缺统计</span>
            </div>
          </template>
          <div class="chart-scroll">
            <BarSeries
              :items="chartItems"
              :selected="month"
              label="最近 12 个月充电量"
              @select="selectMonth"
            />
          </div>
          <p class="chart-note">数值为接口原值；缺月统计的月份用虚线标记。</p>
        </UiPanel>

        <UiPanel flush class="sessions-panel" title="充电记录">
          <StatePanel
            v-if="selectedLoading"
            state="loading"
            compact
            title="正在读取本月记录…"
          />

          <StatePanel
            v-else-if="recordsError"
            state="error"
            compact
            title="本月记录读取失败"
            detail="月统计仍可查看，重试记录请求。"
          >
            <template #actions>
              <button type="button" class="btn btn--sm" @click="retrySelected">重试</button>
            </template>
          </StatePanel>

          <DataTable
            v-else
            :columns="columns"
            :rows="records"
            :row-key="rowKey"
            caption="充电记录"
            empty-text="这个月没有充电记录。"
          >
            <template #cell="{ row, column }">
              <template v-if="column.key === 'start'">
                <span class="cell-stack">
                  <span class="cell-date num">{{ clock(row).date }}</span>
                  <span class="cell-sub">{{ clock(row).weekday }} {{ clock(row).time }}</span>
                </span>
              </template>
              <template v-else-if="column.key === 'type'">
                <StatusBadge
                  :tone="typeTone(row.chargeType)"
                  :label="typeLabel(row.chargeType)"
                  :fill="row.chargeType === 'dc'"
                  :dot="false"
                />
              </template>
              <template v-else-if="column.key === 'energy'">
                {{ formatRaw(row.energy) }}
              </template>
              <template v-else-if="column.key === 'duration'">
                {{ formatRaw(row.duration) }}
              </template>
              <template v-else-if="column.key === 'battery'">
                {{ formatRaw(row.batteryEnergy) }}
              </template>
            </template>
          </DataTable>

          <p class="sessions-footnote">时长与电量为接口原值，单位未换算。</p>
        </UiPanel>
      </template>
    </div>
  </main>
</template>

<style scoped>
.month-rail {
  gap: 4px;
  margin-bottom: var(--space-3);
}

.month-pill {
  display: grid;
  gap: 1px;
  min-width: 74px;
  padding: 6px 9px;
  color: var(--text-3);
  background: transparent;
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  text-align: left;
}

.month-pill:hover {
  color: var(--text-2);
  background: var(--surface-2);
}

.month-pill[aria-pressed="true"] {
  color: var(--charge);
  background: var(--charge-soft);
  border-color: color-mix(in srgb, var(--charge) 40%, transparent);
}

.month-name {
  font-family: var(--font-mono);
  font-size: 11px;
}

.month-count {
  font-size: 9px;
}

.charges-kpi {
  margin-bottom: var(--space-4);
}

.chart-panel {
  margin-bottom: var(--space-4);
}

.chart-scroll {
  overflow-x: auto;
  padding-bottom: 2px;
}

.chart-scroll :deep(.bars) {
  min-width: 520px;
}

.chart-note {
  margin-top: 8px;
  color: var(--text-3);
  font-size: 10px;
}

.sessions-footnote {
  padding: 8px 14px 12px;
  color: var(--text-3);
  font-size: 10px;
  border-top: 1px solid var(--line);
}

.cell-stack {
  display: grid;
  gap: 1px;
}

.cell-date {
  color: var(--text-2);
  font-size: 12px;
}

.cell-sub {
  color: var(--text-3);
  font-size: 10px;
}

@media (max-width: 720px) {
  .month-pill {
    min-width: 68px;
  }
}
</style>