<script setup lang="ts">
import { computed } from 'vue';

const props = withDefaults(
  defineProps<{
    label: string;
    value: number;
    max: number;
    tone?: 'drive' | 'charge' | 'danger' | 'warn';
    text?: string;
    hint?: string;
  }>(),
  { tone: 'drive' },
);

const percent = computed(() => {
  if (!Number.isFinite(props.value) || !Number.isFinite(props.max) || props.max <= 0) return 0;
  return Math.max(0, Math.min(100, (props.value / props.max) * 100));
});

const display = computed(() => props.text ?? `${Math.round(percent.value)}%`);
</script>

<template>
  <div class="meter" :data-tone="tone === 'drive' ? undefined : tone">
    <div class="meter-head">
      <span class="meter-label">{{ label }}</span>
      <span class="meter-value">{{ display }}</span>
    </div>
    <div class="meter-track" role="img" :aria-label="`${label}：${display}`">
      <div class="meter-fill" :style="{ width: `${percent}%` }" />
    </div>
    <p v-if="hint" class="metric-hint">{{ hint }}</p>
  </div>
</template>