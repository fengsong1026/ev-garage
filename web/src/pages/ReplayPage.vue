<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { useRoute } from 'vue-router';
import AppIcon from '../components/AppIcon.vue';
import FilmTimeline from '../components/FilmTimeline.vue';
import HudClock from '../components/HudClock.vue';
import SegmentedControl from '../components/SegmentedControl.vue';
import SpeedSpark from '../components/SpeedSpark.vue';
import { apiGet } from '../api';
import { selectedVid, vehicleApi } from '../vehicle';
import { formatKm, type IShanghaiClock } from '../replay/format';
import { createReplaySession, type IReplaySession, type IReplayView, type ISubtitle } from '../replay/session';
import { resolvePointTimes, type IRawPoint, type ISpeedPoint } from '../replay/timeline';
import type { IModelInfo, IModelsResponse, ITripDetail, ITripInput, TBasemap, TCoordMode, TDayPhase, TFollowMode, TPlaybackPhase } from '../replay/types';

interface IReplayResponse {
  ok: boolean;
  trips: Array<Omit<ITripInput, 'points'> & { points: IRawPoint[] }>;
}

const SCALES = [30, 120, 600, 3600];
const SCALE_OPTIONS = SCALES.map((value) => ({ value, label: `${value}×` }));
const FOLLOW_OPTIONS: Array<{ value: TFollowMode; label: string }> = [
  { value: 'chase', label: '跟随' },
  { value: 'north', label: '北向' },
  { value: 'top', label: '俯视' },
  { value: 'free', label: '自由' },
];
const BASEMAP_OPTIONS: Array<{ value: TBasemap; label: string }> = [
  { value: 'online', label: '在线底图' },
  { value: 'local', label: '本地底图' },
];
const COORD_OPTIONS: Array<{ value: TCoordMode; label: string }> = [
  { value: 'raw', label: '原始坐标' },
  { value: 'gcj-to-wgs', label: 'GCJ→WGS' },
];
const route = useRoute();
const status = ref<'loading' | 'empty' | 'error' | 'ready'>('loading');
const mapEl = ref<HTMLElement | null>(null);
const clock = ref<IShanghaiClock>({ dayKey: '', dateLabel: '—', time: '00:00:00', weekday: '' });
const speedKmh = ref(0);
const odometerKm = ref(0);
const phase = ref<TPlaybackPhase>('parked');
const dayPhase = ref<TDayPhase>('day');
const lapse = ref(false);
const ended = ref(false);
const playing = ref(false);
const scale = ref(120);
const compress = ref(true);
const sound = ref(false);
const follow = ref<TFollowMode>('north');
const basemap = ref<TBasemap>(loadBasemap());
const coordMode = ref<TCoordMode>(loadCoordMode());
const timeMs = ref(0);
const rangeStart = ref(0);
const rangeEnd = ref(1);
const tripMarks = shallowRef<Array<{ startMs: number; endMs: number }>>([]);
const spark = shallowRef<ISpeedPoint[]>([]);
const subtitle = ref<ISubtitle | null>(null);
const detailLine = ref('');
const models = ref<IModelInfo[]>([]);
const modelUrl = ref('');
const session = shallowRef<IReplaySession | null>(null);
let sparkTrip = -2;
let detailTrip = '';
let resumeAfterScrub = false;
const detailCache = new Map<string, string>();

const speedLabel = computed(() => String(Math.round(speedKmh.value)));
const odometerLabel = computed(() => formatKm(odometerKm.value));

function loadBasemap(): TBasemap {
  try {
    return localStorage.getItem('garage-basemap') === 'local' ? 'local' : 'online';
  } catch {
    return 'online';
  }
}

function loadCoordMode(): TCoordMode {
  try {
    return localStorage.getItem('garage-coord') === 'raw' ? 'raw' : 'gcj-to-wgs';
  } catch {
    return 'gcj-to-wgs';
  }
}

function applyView(view: IReplayView): void {
  clock.value = view.clock;
  speedKmh.value = view.speedKmh;
  odometerKm.value = view.odometerKm;
  phase.value = view.phase;
  dayPhase.value = view.dayPhase;
  lapse.value = view.lapse;
  ended.value = view.ended;
  playing.value = view.playing;
  scale.value = view.scale;
  compress.value = view.compress;
  timeMs.value = view.timeMs;
  subtitle.value = view.subtitle;
  if (view.tripIndex !== sparkTrip) {
    sparkTrip = view.tripIndex;
    spark.value = view.spark;
  }
  if (view.tripId !== detailTrip) {
    detailTrip = view.tripId ?? '';
    void loadDetail(view.tripId);
  }
}

async function loadDetail(tripId: string | undefined): Promise<void> {
  if (!tripId) {
    detailLine.value = '';
    return;
  }
  const cached = detailCache.get(tripId);
  if (cached !== undefined) {
    detailLine.value = cached;
    return;
  }
  try {
    const response = await fetch(vehicleApi(`/trip/trips/${encodeURIComponent(tripId)}`), {
      headers: { 'X-Garage-Csrf': '1' },
    });
    if (!response.ok) {
      detailCache.set(tripId, '');
      if (detailTrip === tripId) detailLine.value = '';
      return;
    }
    const body = (await response.json()) as { detail?: ITripDetail };
    const detail = body.detail;
    const parts: string[] = [];
    if (typeof detail?.avgSpeed === 'number') parts.push(`详情均速 ${Math.round(detail.avgSpeed)}`);
    if (typeof detail?.maxSpeed === 'number') parts.push(`最高 ${Math.round(detail.maxSpeed)}`);
    if (typeof detail?.tripEnergyConsumption === 'number') parts.push(`能耗 ${detail.tripEnergyConsumption.toFixed(1)}`);
    const line = parts.join(' · ');
    detailCache.set(tripId, line);
    if (detailTrip === tripId) detailLine.value = line;
  } catch {
    detailCache.set(tripId, '');
    if (detailTrip === tripId) detailLine.value = '';
  }
}

function onKey(event: KeyboardEvent): void {
  const target = event.target;
  if (target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement) return;
  if (!session.value) return;
  if (event.code === 'Space') {
    if (target instanceof HTMLButtonElement) return;
    event.preventDefault();
    session.value.toggle();
  } else if (event.code === 'ArrowRight') {
    event.preventDefault();
    session.value.seek(timeMs.value + (event.shiftKey ? 3_600_000 : 5 * 60_000));
  } else if (event.code === 'ArrowLeft') {
    event.preventDefault();
    session.value.seek(timeMs.value - (event.shiftKey ? 3_600_000 : 5 * 60_000));
  } else if (event.key === ']') {
    session.value.stepScale(1);
  } else if (event.key === '[') {
    session.value.stepScale(-1);
  }
}

function setBasemap(mode: TBasemap): void {
  basemap.value = mode;
  try {
    localStorage.setItem('garage-basemap', mode);
  } catch {
    console.error('[ReplayPage] 无法记住底图选择');
  }
  session.value?.setBasemap(mode);
}

function setCoordMode(mode: TCoordMode): void {
  coordMode.value = mode;
  try {
    localStorage.setItem('garage-coord', mode);
  } catch {
    console.error('[ReplayPage] 无法记住坐标选择');
  }
  session.value?.setCoordMode(mode);
}

function setFollow(mode: TFollowMode): void {
  follow.value = mode;
  session.value?.setFollow(mode);
}

function setScale(value: string | number): void {
  session.value?.setScale(Number(value));
}

function setFollowValue(value: string | number): void {
  setFollow(value as TFollowMode);
}

function setBasemapValue(value: string | number): void {
  setBasemap(value as TBasemap);
}

function setCoordValue(value: string | number): void {
  setCoordMode(value as TCoordMode);
}

function onScrub(active: boolean): void {
  if (active) {
    resumeAfterScrub = playing.value;
    session.value?.setPlaying(false);
    return;
  }
  if (resumeAfterScrub) session.value?.setPlaying(true);
}

function onModel(event: Event): void {
  const value = (event.target as HTMLSelectElement).value;
  modelUrl.value = value;
  session.value?.setModel(value || null);
}

function onCompress(event: Event): void {
  session.value?.setCompress((event.target as HTMLInputElement).checked);
}

function onSound(event: Event): void {
  sound.value = (event.target as HTMLInputElement).checked;
  session.value?.setSound(sound.value);
}

async function loadReplay(): Promise<void> {
  session.value?.destroy();
  session.value = null;
  detailCache.clear();
  detailLine.value = '';
  if (!selectedVid.value) {
    status.value = 'empty';
    return;
  }
  status.value = 'loading';
  const requested = new URLSearchParams(window.location.search).get('model') ?? modelUrl.value;
  try {
    const [catalog, modelBody] = await Promise.all([
      apiGet<IReplayResponse>(vehicleApi('/trip/replay')),
      apiGet<IModelsResponse>('/api/models'),
    ]);
    models.value = modelBody.models ?? [];
    modelUrl.value = requested;
    const trips = catalog.trips
      .map((trip) => ({ ...trip, points: resolvePointTimes(trip.points, trip.startMs, trip.endMs) }))
      .filter((trip) => trip.points.length >= 2);
    if (trips.length === 0) {
      status.value = 'empty';
      return;
    }
    tripMarks.value = trips.map((trip) => ({ startMs: trip.startMs, endMs: trip.endMs }));
    rangeStart.value = trips[0]?.startMs ?? 0;
    rangeEnd.value = trips[trips.length - 1]?.endMs ?? rangeStart.value + 1;
    status.value = 'ready';
    await nextTick();
    if (!mapEl.value) {
      status.value = 'error';
      return;
    }
    session.value = createReplaySession({
      container: mapEl.value,
      trips,
      basemap: basemap.value,
      coordMode: coordMode.value,
      modelUrl: requested || null,
      onView: applyView,
      onFollow: (mode) => {
        follow.value = mode;
      },
    });
    const focus = typeof route.query.trip === 'string' ? trips.find((trip) => trip.tripId === route.query.trip) : undefined;
    if (focus) session.value.seek(focus.startMs);
    console.log('[ReplayPage] 行程已载入', { trips: trips.length, models: models.value.length });
  } catch (error) {
    console.error('[ReplayPage] 读取失败', error);
    status.value = 'error';
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKey);
});

watch(selectedVid, () => {
  void loadReplay();
}, { immediate: true });

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey);
  session.value?.destroy();
  session.value = null;
});
</script>

<template>
  <div class="page page-replay">
    <div class="replay" :data-phase="dayPhase">
      <div v-show="status === 'ready'" ref="mapEl" class="map"></div>
      <div class="sky" :data-phase="dayPhase"></div>
      <div class="grade" :data-phase="dayPhase"></div>

      <section v-if="status === 'loading'" class="gate">
        <p>正在读取本机行程…</p>
      </section>
      <section v-else-if="status === 'empty'" class="gate">
        <h1>还没有可回放的行程</h1>
        <p>打开 App 的行程页面生成会话，运行 <code>npm run collect:trip</code>，再运行 <code>npm run project</code>。</p>
      </section>
      <section v-else-if="status === 'error'" class="gate">
        <h1>行程读不出来</h1>
        <p>确认本机 API 正在运行，并且已经用 <code>npm run project</code> 从归档重建过数据库。</p>
      </section>

      <template v-else>
        <HudClock :clock="clock" :day-phase="dayPhase" :phase="phase" :lapse="lapse" :ended="ended" />

        <div class="hud-instruments">
          <aside class="panel speed-panel">
            <p class="speed-value">{{ speedLabel }}</p>
            <p class="speed-unit">km/h · 轨迹推算</p>
            <p class="odo">累计 {{ odometerLabel }} km</p>
            <div class="speed-tape" aria-hidden="true">
              <span>0</span>
              <span>60</span>
              <span>120</span>
              <span>180</span>
            </div>
          </aside>

          <aside class="panel control-panel">
            <div class="hud-group">
              <p class="hud-group-label">播放</p>
              <button type="button" class="hud-btn hud-btn--primary" @click="session?.toggle()">
                <AppIcon :name="playing ? 'pause' : 'play'" :size="14" />
                {{ playing ? '暂停' : '播放' }}
              </button>
              <p class="hud-group-label">倍率</p>
              <SegmentedControl
                :model-value="scale"
                :options="SCALE_OPTIONS"
                label="播放倍率"
                @update:model-value="setScale"
              />
            </div>

            <div class="hud-group">
              <p class="hud-group-label">视角</p>
              <SegmentedControl
                :model-value="follow"
                :options="FOLLOW_OPTIONS"
                label="视角模式"
                @update:model-value="setFollowValue"
              />
              <div class="hud-row">
                <button
                  type="button"
                  class="hud-btn hud-btn--icon"
                  title="缩小"
                  aria-label="缩小"
                  @click="session?.zoomBy(-1)"
                >
                  <AppIcon name="minus" :size="14" />
                </button>
                <button
                  type="button"
                  class="hud-btn hud-btn--icon"
                  title="放大"
                  aria-label="放大"
                  @click="session?.zoomBy(1)"
                >
                  <AppIcon name="plus" :size="14" />
                </button>
              </div>
              <p v-if="follow === 'free'" class="hud-hint">
                自由视角：车会在屏幕里移动；点「跟随」回到车后
              </p>
            </div>

            <div class="hud-group">
              <p class="hud-group-label">地图</p>
              <SegmentedControl
                :model-value="basemap"
                :options="BASEMAP_OPTIONS"
                label="底图"
                @update:model-value="setBasemapValue"
              />
              <SegmentedControl
                :model-value="coordMode"
                :options="COORD_OPTIONS"
                label="坐标模式"
                @update:model-value="setCoordValue"
              />
            </div>

            <div class="hud-group">
              <p class="hud-group-label">选项</p>
              <div class="hud-row">
                <label class="hud-check">
                  <input :checked="compress" type="checkbox" @change="onCompress" />
                  夜间快进
                </label>
                <label class="hud-check">
                  <input :checked="sound" type="checkbox" @change="onSound" />
                  声音
                </label>
              </div>

              <label class="hud-select-label">
                车模
                <select class="hud-select" :value="modelUrl" @change="onModel">
                  <option value="">程序化 SU7 · 珍珠白</option>
                  <option v-for="model in models" :key="model.url" :value="model.url">
                    {{ model.label }}
                  </option>
                </select>
              </label>

              <details class="hud-hint">
                <summary>快捷键</summary>
                <p>空格播放 · ← → 微调 · [ ] 速度 · 滚轮/＋－缩放</p>
              </details>
            </div>
          </aside>
        </div>

        <div v-if="subtitle" class="subtitle">
          <p>{{ subtitle.title }}</p>
          <p v-if="subtitle.route">{{ subtitle.route }}</p>
          <p v-if="detailLine">{{ detailLine }}</p>
        </div>

        <footer class="dock">
          <SpeedSpark v-if="spark.length > 1" :series="spark" :cursor="timeMs" />
          <FilmTimeline
            :start-ms="rangeStart"
            :end-ms="rangeEnd"
            :time-ms="timeMs"
            :trips="tripMarks"
            @seek="session?.seek($event)"
            @scrub="onScrub"
          />
        </footer>
      </template>
    </div>
  </div>
</template>
