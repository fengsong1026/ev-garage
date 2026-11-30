<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { apiGet } from '../api';
import { selectedVid } from '../vehicle';
import { formatDuration, formatKm, formatMonthLabel, splitLocalDateTime } from '../ui/format';
import { summarizeTrips } from '../ui/summary';
import AppIcon from '../components/AppIcon.vue';
import DataTable from '../components/DataTable.vue';
import PageHeader from '../components/PageHeader.vue';
import RouteGlyph from '../components/RouteGlyph.vue';
import StatePanel from '../components/StatePanel.vue';
import StatusBadge from '../components/StatusBadge.vue';
import UiPanel from '../components/UiPanel.vue';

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

const route = useRoute();
const router = useRouter();

const status = ref<'loading' | 'empty' | 'error' | 'ready'>('loading');
const trips = ref<ITripRow[]>([]);
const search = ref('');
const activeMonth = ref('all');
let loadToken = 0;

const columns = [
  { key: 'start', label: '出发', width: '112px' },
  { key: 'route', label: '路线' },
  { key: 'km', label: '里程', align: 'right' as const, width: '76px' },
  { key: 'duration', label: '时长', align: 'right' as const, width: '104px' },
  { key: 'track', label: '轨迹', width: '86px' },
  { key: 'action', label: '', width: '48px' },
];

const allSummary = computed(() => summarizeTrips(trips.value));
const months = computed(() => [...allSummary.value.months].reverse());

const filtered = computed(() => {
  const query = search.value.trim().toLocaleLowerCase('zh-CN');
  return [...trips.value]
    .filter((trip) => {
      if (activeMonth.value !== 'all' && (trip.startTimeLocal ?? '').slice(0, 7) !== activeMonth.value) {
        return false;
      }
      if (!query) return true;
      return `${trip.startLocation ?? ''} ${trip.endLocation ?? ''}`
        .toLocaleLowerCase('zh-CN')
        .includes(query);
    })
    .sort((a, b) => (b.startTimeLocal ?? '').localeCompare(a.startTimeLocal ?? ''));
});

const summary = computed(() => summarizeTrips(filtered.value));

const groups = computed(() => {
  const buckets = new Map<string, ITripRow[]>();
  for (const trip of filtered.value) {
    const month = trip.startTimeLocal?.slice(0, 7) ?? '未知月份';
    const rows = buckets.get(month) ?? [];
    rows.push(trip);
    buckets.set(month, rows);
  }
  return [...buckets.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([month, rows]) => ({
      key: month,
      label: month === '未知月份' ? month : formatMonthLabel(month),
      meta: `${rows.length} 次 · ${formatKm(rows.reduce((sum, trip) => sum + (trip.mileageKm ?? 0), 0))} km`,
      rows,
    }));
});

const headerMeta = computed(() => {
  if (status.value !== 'ready') return '';
  if (summary.value.count === 0) return '没有匹配的行程';
  return `${summary.value.count} 次 · ${formatKm(summary.value.totalKm)} km · ${formatDuration(summary.value.totalDurationSec)}`;
});

watch(selectedVid, (vid) => void load(vid), { immediate: true });
watch(
  () => route.query.month,
  () => syncFromQuery(),
);

async function load(vid: string): Promise<void> {
  loadToken += 1;
  const token = loadToken;
  if (!vid) {
    trips.value = [];
    status.value = 'empty';
    return;
  }

  status.value = 'loading';
  try {
    const body = await apiGet<{ trips: ITripRow[] }>(
      `/api/vehicles/${encodeURIComponent(vid)}/trip/trips`,
    );
    if (token !== loadToken) return;
    trips.value = body.trips;
    status.value = body.trips.length === 0 ? 'empty' : 'ready';
    syncFromQuery();
  } catch (error) {
    if (token !== loadToken) return;
    console.error('[TripsPage] 读取行程失败', error);
    trips.value = [];
    status.value = 'error';
  }
}

function syncFromQuery(): void {
  const requested = typeof route.query.month === 'string' ? route.query.month : '';
  activeMonth.value =
    requested && months.value.some((month) => month.month === requested) ? requested : 'all';
}

function selectMonth(month: string): void {
  activeMonth.value = month;
  void router.replace({
    path: '/trips',
    query: month === 'all' ? {} : { month },
  });
}

function reload(): void {
  void load(selectedVid.value);
}

function tripClock(trip: ITripRow): { date: string; time: string; weekday: string } {
  return splitLocalDateTime(trip.startTimeLocal);
}

function replayLink(trip: ITripRow): { path: string; query: { trip: string } } {
  return { path: '/replay', query: { trip: trip.tripId } };
}

function rowKey(trip: ITripRow): string {
  return trip.tripId;
}
</script>

<template>
  <main class="page">
    <div class="page-inner page-enter">
      <PageHeader title="行程" :meta="headerMeta" icon="route">
        <template #actions>
          <div class="search">
            <AppIcon name="search" :size="14" class="search-icon" />
            <input
              v-model="search"
              class="input"
              type="search"
              placeholder="搜索起终点"
              aria-label="搜索起终点"
            />
          </div>
        </template>
      </PageHeader>

      <UiPanel v-if="status === 'loading'">
        <StatePanel state="loading" title="正在读取行程…" />
      </UiPanel>

      <UiPanel v-else-if="status === 'error'">
        <StatePanel
          state="error"
          title="行程读不出来"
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
          title="还没有行程"
          detail="在 App 的行程页面生成会话后，运行采集和投影命令；也可以先用合成数据看看页面。"
        >
          <pre class="state-code">npm run collect:trip:fresh
npm run project</pre>
          <template #actions>
            <button type="button" class="btn btn--primary" @click="reload">重试</button>
            <RouterLink class="btn" to="/">回到总览</RouterLink>
          </template>
        </StatePanel>
      </UiPanel>

      <template v-else>
        <div class="toolbar trips-toolbar">
          <div class="chip-row" aria-label="按月份筛选">
            <button
              type="button"
              class="chip"
              :aria-pressed="activeMonth === 'all'"
              @click="selectMonth('all')"
            >
              全部
              <span class="chip-count">{{ allSummary.count }}</span>
            </button>
            <button
              v-for="month in months"
              :key="month.month"
              type="button"
              class="chip"
              :aria-pressed="activeMonth === month.month"
              @click="selectMonth(month.month)"
            >
              {{ month.month }}
              <span class="chip-count">{{ month.count }}</span>
            </button>
          </div>
          <span class="toolbar-spacer" />
          <span class="trips-meta">
            有轨迹 {{ summary.withTrack }} · 缺详情 {{ summary.count - summary.withDetail }}
          </span>
        </div>

        <UiPanel flush>
          <DataTable
            :columns="columns"
            :groups="groups"
            :row-key="rowKey"
            caption="行程台账"
            empty-text="没有匹配的行程。"
          >
            <template #cell="{ row, column }">
              <template v-if="column.key === 'start'">
                <span class="cell-stack">
                  <span class="cell-date num">{{ tripClock(row).date }}</span>
                  <span class="cell-sub">{{ tripClock(row).weekday }} {{ tripClock(row).time }}</span>
                </span>
              </template>
              <template v-else-if="column.key === 'route'">
                <span class="route-cell">
                  <RouteGlyph :has-track="row.hasTrack" />
                  <span class="route-text">
                    {{ row.startLocation ?? '—' }} → {{ row.endLocation ?? '—' }}
                  </span>
                </span>
                <span v-if="!row.hasDetail" class="cell-sub">缺详情</span>
              </template>
              <template v-else-if="column.key === 'km'">
                {{ formatKm(row.mileageKm) }}
              </template>
              <template v-else-if="column.key === 'duration'">
                {{ formatDuration(row.durationSec) }}
              </template>
              <template v-else-if="column.key === 'track'">
                <StatusBadge
                  :tone="row.hasTrack ? 'drive' : 'neutral'"
                  :label="row.hasTrack ? '可回放' : '无轨迹'"
                  :dot="false"
                />
              </template>
              <template v-else-if="column.key === 'action'">
                <RouterLink
                  v-if="row.hasTrack"
                  class="row-action"
                  :to="replayLink(row)"
                  :aria-label="`回放 ${row.startLocation ?? ''} 到 ${row.endLocation ?? ''}`"
                >
                  <AppIcon name="play" :size="13" />
                </RouterLink>
                <span v-else class="muted">—</span>
              </template>
            </template>
          </DataTable>
        </UiPanel>
      </template>
    </div>
  </main>
</template>

<style scoped>
.trips-toolbar {
  margin-bottom: var(--space-3);
}

.trips-toolbar .chip-row {
  flex: 1;
  min-width: 0;
}

.chip-count {
  margin-left: 4px;
  color: var(--text-3);
  font-family: var(--font-mono);
  font-size: 10px;
}

.chip[aria-pressed="true"] .chip-count {
  color: var(--drive);
}

.trips-meta {
  color: var(--text-3);
  font-size: 11px;
  white-space: nowrap;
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

.route-cell {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.route-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.row-action {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  color: var(--drive);
  border: 1px solid color-mix(in srgb, var(--drive) 34%, transparent);
  border-radius: var(--radius-control);
  text-decoration: none;
}

.row-action:hover {
  background: var(--drive-soft);
}

@media (max-width: 720px) {
  .row-action {
    width: var(--touch);
    height: var(--touch);
  }

  .route-text {
    white-space: normal;
  }
}
</style>