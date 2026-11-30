<script setup lang="ts">
import { computed } from 'vue';
import { buildDriveCalendar } from '../ui/summary';
import { formatKm } from '../ui/format';

const props = defineProps<{
  days: Array<{ date: string; km: number; trips: number }>;
  years: string[];
  year: string;
}>();

const emit = defineEmits<{
  'update:year': [year: string];
  'select-month': [month: string];
}>();

const calendar = computed(() => buildDriveCalendar(props.year, props.days));
const today = new Date().toISOString().slice(0, 10);
const weekdayLabels = ['一', '', '三', '', '五', '', '日'];

const summary = computed(
  () =>
    `${props.year} 年 · ${calendar.value.activeDays} 天有行程 · ${calendar.value.yearTrips} 次 · ${formatKm(calendar.value.yearKm)} km`,
);

function titleFor(date: string, km: number, trips: number): string {
  if (trips === 0) return `${date} · 无行程`;
  if (km <= 0) return `${date} · ${trips} 次 · 里程未记录`;
  return `${date} · ${trips} 次 · ${formatKm(km)} km`;
}
</script>

<template>
  <div class="calendar">
    <div class="calendar-top">
      <div v-if="years.length > 1" class="year-switch">
        <button
          v-for="item in years"
          :key="item"
          type="button"
          class="chip"
          :aria-pressed="item === year"
          @click="emit('update:year', item)"
        >
          {{ item }}
        </button>
      </div>
      <span v-else class="calendar-year">{{ year }}</span>

      <div class="calendar-legend" aria-hidden="true">
        <span>每日里程</span>
        <span class="legend-cell" data-level="0" />
        <span class="legend-cell" data-level="1" />
        <span class="legend-cell" data-level="2" />
        <span class="legend-cell" data-level="3" />
        <span class="legend-cell" data-level="4" />
        <span>多</span>
      </div>
    </div>

    <div class="calendar-scroll">
      <div class="calendar-body">
        <div class="weekday-col" aria-hidden="true">
          <span v-for="(label, index) in weekdayLabels" :key="index">{{ label }}</span>
        </div>

        <div class="calendar-main">
          <div
            class="month-row"
            :style="{ gridTemplateColumns: `repeat(${calendar.weeks}, var(--cell))` }"
          >
            <button
              v-for="month in calendar.monthLabels"
              :key="month.key"
              type="button"
              class="month-label"
              :style="{ gridColumn: `${month.week + 1} / span ${month.span}` }"
              :title="`查看 ${month.key} 行程`"
              @click="emit('select-month', month.key)"
            >
              {{ month.label }}
            </button>
          </div>

          <div
            class="day-grid"
            role="img"
            :aria-label="summary"
            :style="{ gridTemplateColumns: `repeat(${calendar.weeks}, var(--cell))` }"
          >
            <span
              v-for="cell in calendar.cells"
              :key="cell.date"
              class="day-cell"
              :data-level="cell.level"
              :data-today="cell.date === today ? 'true' : undefined"
              :style="{ gridColumn: cell.week + 1, gridRow: cell.weekday + 1 }"
              :title="titleFor(cell.date, cell.km, cell.trips)"
            />
          </div>
        </div>
      </div>
    </div>

    <p class="calendar-summary">{{ summary }}</p>
  </div>
</template>

<style scoped>
.calendar {
  --cell: 10px;
  display: grid;
  gap: 10px;
}

.calendar-top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.year-switch {
  display: flex;
  gap: 4px;
}

.calendar-year {
  color: var(--text-2);
  font-family: var(--font-mono);
  font-size: var(--text-sm);
}

.calendar-legend {
  display: flex;
  align-items: center;
  gap: 4px;
  color: var(--text-3);
  font-size: 10px;
}

.legend-cell {
  width: 8px;
  height: 8px;
  border-radius: 1px;
  background: var(--surface-2);
}

.legend-cell[data-level="1"] {
  background: color-mix(in srgb, var(--drive) 24%, var(--surface-2));
}

.legend-cell[data-level="2"] {
  background: color-mix(in srgb, var(--drive) 44%, var(--surface-2));
}

.legend-cell[data-level="3"] {
  background: color-mix(in srgb, var(--drive) 66%, var(--surface-2));
}

.legend-cell[data-level="4"] {
  background: color-mix(in srgb, var(--drive) 92%, var(--surface-2));
}

.calendar-scroll {
  overflow-x: auto;
  padding-bottom: 2px;
}

.calendar-body {
  display: flex;
  gap: 6px;
  min-width: max-content;
}

.weekday-col {
  display: grid;
  grid-template-rows: repeat(7, var(--cell));
  gap: 2px;
  width: 12px;
  padding-top: 20px;
  color: var(--text-3);
  font-size: 8px;
  line-height: var(--cell);
  text-align: center;
}

.calendar-main {
  display: grid;
  gap: 4px;
  min-width: max-content;
}

.month-row {
  display: grid;
  column-gap: 2px;
  height: 16px;
  align-items: end;
}

.month-label {
  padding: 0;
  overflow: visible;
  color: var(--text-3);
  background: transparent;
  border: 0;
  font-size: 9px;
  line-height: 1;
  text-align: left;
  white-space: nowrap;
}

.month-label:hover {
  color: var(--drive);
}

.day-grid {
  display: grid;
  grid-template-rows: repeat(7, var(--cell));
  gap: 2px;
}

.day-cell {
  width: var(--cell);
  height: var(--cell);
  background: var(--surface-2);
  border-radius: 2px;
  transition: background var(--dur-fast) var(--ease);
}

.day-cell[data-level="1"] {
  background: color-mix(in srgb, var(--drive) 24%, var(--surface-2));
}

.day-cell[data-level="2"] {
  background: color-mix(in srgb, var(--drive) 44%, var(--surface-2));
}

.day-cell[data-level="3"] {
  background: color-mix(in srgb, var(--drive) 66%, var(--surface-2));
}

.day-cell[data-level="4"] {
  background: color-mix(in srgb, var(--drive) 92%, var(--surface-2));
}

.day-cell[data-today="true"] {
  outline: 1px solid var(--text-3);
  outline-offset: 0;
}

.calendar-summary {
  color: var(--text-3);
  font-size: 11px;
}

@media (max-width: 720px) {
  .calendar {
    --cell: 9px;
  }
}
</style>