<script setup lang="ts">
import { computed } from 'vue';

const props = withDefaults(
  defineProps<{
    values: number[];
    label: string;
    width?: number;
    height?: number;
    tone?: 'drive' | 'charge';
  }>(),
  { width: 96, height: 24, tone: 'drive' },
);

const points = computed(() => {
  const values = props.values.filter((value) => Number.isFinite(value));
  if (values.length === 0) return '';
  const padding = 2;
  const high = Math.max(...values);
  const low = Math.min(...values);
  const span = high - low || 1;
  const width = props.width - padding * 2;
  const height = props.height - padding * 2;
  return values
    .map((value, index) => {
      const x = padding + (values.length === 1 ? width / 2 : (index / (values.length - 1)) * width);
      const y = padding + height - ((value - low) / span) * height;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
});
</script>

<template>
  <svg
    class="sparkline"
    :data-tone="tone === 'drive' ? undefined : tone"
    :width="width"
    :height="height"
    :viewBox="`0 0 ${width} ${height}`"
    fill="none"
    role="img"
    :aria-label="label"
  >
    <polyline
      v-if="points"
      :points="points"
      stroke="currentColor"
      stroke-width="1.4"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  </svg>
</template>

<style scoped>
.sparkline {
  flex: 0 0 auto;
  color: var(--drive);
}

.sparkline[data-tone="charge"] {
  color: var(--charge);
}
</style>