<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { listShanghaiMidnights, shanghaiDayKey } from '../replay/format';
import { theme } from '../theme';
import { readChartPalette } from '../ui/chart-palette';

const props = defineProps<{
  startMs: number;
  endMs: number;
  timeMs: number;
  trips: Array<{ startMs: number; endMs: number }>;
}>();

const emit = defineEmits<{
  seek: [ms: number];
  scrub: [active: boolean];
}>();

const canvas = ref<HTMLCanvasElement | null>(null);
let palette = readChartPalette();

function draw(): void {
  const surface = canvas.value;
  if (!surface) return;
  const rect = surface.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  surface.width = Math.max(1, Math.floor(rect.width * dpr));
  surface.height = Math.max(1, Math.floor(rect.height * dpr));
  const ctx = surface.getContext('2d');
  if (!ctx) return;
  const width = surface.width;
  const height = surface.height;
  ctx.clearRect(0, 0, width, height);
  const span = Math.max(1, props.endMs - props.startMs);
  const xOf = (ms: number) => ((ms - props.startMs) / span) * width;
  ctx.fillStyle = palette.driveDim;
  for (const trip of props.trips) {
    const x = xOf(trip.startMs);
    const w = Math.max(1.5 * dpr, xOf(trip.endMs) - x);
    ctx.fillRect(x, height * 0.28, w, height * 0.44);
  }
  ctx.strokeStyle = palette.grid;
  ctx.lineWidth = dpr;
  ctx.fillStyle = palette.label;
  ctx.font = `${11 * dpr}px "Geist Mono Variable", ui-monospace, monospace`;
  let lastMonth = '';
  for (const mark of listShanghaiMidnights(props.startMs, props.endMs)) {
    const x = xOf(mark);
    ctx.beginPath();
    ctx.moveTo(x, height * 0.18);
    ctx.lineTo(x, height * 0.82);
    ctx.stroke();
    const key = shanghaiDayKey(mark);
    const month = key.slice(0, 7);
    if (month !== lastMonth) {
      lastMonth = month;
      ctx.fillText(month.slice(5), x + 4 * dpr, height * 0.9);
    }
  }
  const playhead = xOf(props.timeMs);
  ctx.strokeStyle = palette.cursor;
  ctx.lineWidth = 2 * dpr;
  ctx.beginPath();
  ctx.moveTo(playhead, 0);
  ctx.lineTo(playhead, height);
  ctx.stroke();
}

function onInput(event: Event): void {
  const value = Number((event.target as HTMLInputElement).value);
  if (Number.isFinite(value)) emit('seek', value);
}

let scrubbing = false;
function startScrub(): void {
  if (scrubbing) return;
  scrubbing = true;
  emit('scrub', true);
}
function endScrub(): void {
  if (!scrubbing) return;
  scrubbing = false;
  emit('scrub', false);
}

onMounted(() => {
  draw();
  window.addEventListener('pointerup', endScrub);
  window.addEventListener('resize', draw);
});
onBeforeUnmount(() => {
  window.removeEventListener('pointerup', endScrub);
  window.removeEventListener('resize', draw);
});
watch(() => [props.timeMs, props.startMs, props.endMs, props.trips], draw);
watch(
  theme,
  () => {
    palette = readChartPalette();
    draw();
  },
  { flush: 'post' },
);
</script>

<template>
  <div class="film">
    <canvas ref="canvas" class="film-canvas" aria-hidden="true"></canvas>
    <input
      class="film-range"
      type="range"
      :min="startMs"
      :max="Math.max(endMs, startMs + 1)"
      :value="timeMs"
      step="1000"
      aria-label="模拟时间"
      @pointerdown="startScrub"
      @input="onInput"
      @change="endScrub"
    />
  </div>
</template>
