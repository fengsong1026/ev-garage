<script setup lang="ts">
withDefaults(
  defineProps<{
    tone: 'ok' | 'warn' | 'danger' | 'neutral' | 'drive' | 'charge';
    label: string;
    dot?: boolean;
    fill?: boolean;
  }>(),
  { dot: true, fill: false },
);
</script>

<template>
  <span
    class="badge"
    :data-tone="tone === 'neutral' ? undefined : tone"
    :data-fill="fill ? 'true' : undefined"
  >
    <span v-if="dot" class="badge-dot" aria-hidden="true" />
    {{ label }}
  </span>
</template>