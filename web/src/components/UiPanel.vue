<script setup lang="ts">
defineProps<{
  title?: string;
  tone?: 'neutral' | 'amber';
  flush?: boolean;
}>();
</script>

<template>
  <section class="ui-panel" :data-tone="tone === 'amber' ? 'amber' : undefined">
    <header v-if="title || $slots.actions" class="ui-panel-head">
      <div class="ui-panel-title">{{ title }}<slot name="label" /></div>
      <span v-if="$slots.actions" class="ui-panel-rule" aria-hidden="true" />
      <div v-if="$slots.actions" class="ui-panel-actions"><slot name="actions" /></div>
    </header>
    <div class="ui-panel-body" :class="{ 'ui-panel-body--flush': flush }">
      <slot />
    </div>
  </section>
</template>