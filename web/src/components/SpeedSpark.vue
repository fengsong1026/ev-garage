<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { ISpeedPoint } from '../replay/timeline';
import { theme } from '../theme';
import { readChartPalette } from '../ui/chart-palette';

const props = defineProps<{
  series: ISpeedPoint[];
  cursor: number;
}>();

const canvas = ref<HTMLCanvasElement | null>(null);
const PAD_LEFT = 36;
const PAD_RIGHT = 10;
const PAD_TOP = 10;
const PAD_BOTTOM = 8;
const CURSOR_RATE = 22;

let palette = readChartPalette();

let raf = 0;
let observer: ResizeObserver | undefined;
let width = 1;
let height = 1;
let dpr = 1;
let range: { start: number; end: number; maxV: number } | null = null;
let displayCursor = props.cursor;
let lastFrame = performance.now();
let lastDrawAt = 0;
let dirty = true;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function measure(): void {
  const element = canvas.value;
  if (!element) return;
  const rect = element.getBoundingClientRect();
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  width = Math.max(1, Math.floor(rect.width));
  height = Math.max(1, Math.floor(rect.height));
  element.width = Math.max(1, Math.floor(width * dpr));
  element.height = Math.max(1, Math.floor(height * dpr));
  dirty = true;
}

function updateRange(): void {
  if (props.series.length === 0) {
    range = null;
    return;
  }
  let start = Infinity;
  let end = -Infinity;
  let maxV = 0;
  for (const point of props.series) {
    if (!Number.isFinite(point.t) || !Number.isFinite(point.v)) continue;
    start = Math.min(start, point.t);
    end = Math.max(end, point.t);
    maxV = Math.max(maxV, point.v);
  }
  if (!(end > start)) {
    range = null;
    return;
  }
  range = { start, end, maxV: Math.max(10, Math.ceil((maxV * 1.12) / 10) * 10) };
}

function valueAt(timeMs: number): number | undefined {
  let last: ISpeedPoint | undefined;
  for (const point of props.series) {
    if (point.t <= timeMs) last = point;
    else break;
  }
  return last?.v;
}

function draw(): void {
  const element = canvas.value;
  if (!element) return;
  const ctx = element.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  if (!range) return;
  const activeRange = range;

  const plotWidth = Math.max(1, width - PAD_LEFT - PAD_RIGHT);
  const plotHeight = Math.max(1, height - PAD_TOP - PAD_BOTTOM);
  const xOf = (timeMs: number) =>
    PAD_LEFT + ((timeMs - activeRange.start) / (activeRange.end - activeRange.start)) * plotWidth;
  const yOf = (value: number) => PAD_TOP + (1 - value / activeRange.maxV) * plotHeight;

  ctx.strokeStyle = palette.grid;
  ctx.fillStyle = palette.label;
  ctx.font = '10px "Geist Mono Variable", ui-monospace, monospace';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (const value of [0, activeRange.maxV / 2, activeRange.maxV]) {
    const y = yOf(value);
    ctx.beginPath();
    ctx.moveTo(PAD_LEFT, y);
    ctx.lineTo(width - PAD_RIGHT, y);
    ctx.stroke();
    ctx.fillText(String(Math.round(value)), PAD_LEFT - 6, y);
  }

  const points = props.series.filter((point) => Number.isFinite(point.t) && Number.isFinite(point.v));
  if (points.length > 0) {
    ctx.beginPath();
    ctx.moveTo(xOf(points[0].t), yOf(points[0].v));
    for (let index = 1; index < points.length; index += 1) {
      ctx.lineTo(xOf(points[index].t), yOf(points[index].v));
    }
    const right = xOf(points[points.length - 1].t);
    const left = xOf(points[0].t);
    ctx.lineTo(right, yOf(0));
    ctx.lineTo(left, yOf(0));
    ctx.closePath();
    ctx.fillStyle = palette.driveFill;
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(xOf(points[0].t), yOf(points[0].v));
    for (let index = 1; index < points.length; index += 1) {
      ctx.lineTo(xOf(points[index].t), yOf(points[index].v));
    }
    ctx.strokeStyle = palette.drive;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  const cursorTime = clamp(displayCursor, range.start, range.end);
  const cursorX = xOf(cursorTime);
  ctx.strokeStyle = palette.cursor;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cursorX, PAD_TOP);
  ctx.lineTo(cursorX, height - PAD_BOTTOM);
  ctx.stroke();

  const current = valueAt(cursorTime);
  if (current !== undefined) {
    ctx.beginPath();
    ctx.arc(cursorX, yOf(current), 2.5, 0, Math.PI * 2);
    ctx.fillStyle = palette.cursor;
    ctx.fill();
  }
}

function frame(now: number): void {
  const dt = Math.min(0.1, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;
  const target = range ? clamp(props.cursor, range.start, range.end) : props.cursor;
  const delta = target - displayCursor;
  if (Math.abs(delta) > 0.5) {
    displayCursor += delta * (1 - Math.exp(-CURSOR_RATE * dt));
    if (Math.abs(target - displayCursor) < 0.5) displayCursor = target;
    dirty = true;
  }
  if (dirty && now - lastDrawAt >= 33) {
    dirty = false;
    lastDrawAt = now;
    draw();
  }
  raf = requestAnimationFrame(frame);
}

function refreshSeries(): void {
  updateRange();
  displayCursor = range ? clamp(props.cursor, range.start, range.end) : props.cursor;
  dirty = false;
  lastDrawAt = performance.now();
  draw();
}

onMounted(() => {
  measure();
  refreshSeries();
  observer = new ResizeObserver(() => {
    measure();
    lastDrawAt = performance.now();
    draw();
  });
  if (canvas.value) observer.observe(canvas.value);
  lastFrame = performance.now();
  raf = requestAnimationFrame(frame);
});

onBeforeUnmount(() => {
  cancelAnimationFrame(raf);
  observer?.disconnect();
});

watch(() => props.series, refreshSeries);
watch(
  theme,
  () => {
    palette = readChartPalette();
    lastDrawAt = performance.now();
    draw();
  },
  { flush: 'post' },
);
</script>

<template>
  <canvas ref="canvas" class="spark" role="img" aria-label="当前行程速度"></canvas>
</template>
