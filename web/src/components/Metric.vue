<script setup lang="ts">
withDefaults(
  defineProps<{
    label: string;
    value: string | number;
    unit?: string;
    hint?: string;
    tone?: 'default' | 'drive' | 'charge' | 'danger';
    size?: 'md' | 'lg';
  }>(),
  { tone: 'default', size: 'md' },
);
</script>

<template>
  <div class="metric" :data-tone="tone === 'default' ? undefined : tone">
    <span class="metric-label">{{ label }}</span>
    <span class="metric-value" :class="{ 'metric-value--lg': size === 'lg' }">
      {{ value }}<span v-if="unit" class="metric-unit">{{ unit }}</span>
    </span>
    <span v-if="hint" class="metric-hint">{{ hint }}</span>
  </div>
</template>