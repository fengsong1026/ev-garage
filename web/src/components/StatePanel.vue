<script setup lang="ts">
import AppIcon from './AppIcon.vue';

withDefaults(
  defineProps<{
    state: 'loading' | 'empty' | 'error';
    title?: string;
    detail?: string;
    compact?: boolean;
  }>(),
  { compact: false },
);
</script>

<template>
  <div
    class="state-panel"
    :class="{ 'state-panel--compact': compact }"
    :role="state === 'error' ? 'alert' : 'status'"
    :aria-busy="state === 'loading' ? 'true' : undefined"
  >
    <template v-if="state === 'loading'">
      <span class="state-icon"><AppIcon name="clock" :size="18" /></span>
      <h2 class="state-title">{{ title ?? '正在读取本机数据…' }}</h2>
      <div class="state-skeletons" aria-hidden="true">
        <span class="skeleton" />
        <span class="skeleton" />
        <span class="skeleton" />
      </div>
    </template>
    <template v-else>
      <span class="state-icon" :data-tone="state === 'error' ? 'danger' : undefined">
        <AppIcon :name="state === 'error' ? 'alert' : 'vault'" :size="18" />
      </span>
      <h2 class="state-title">{{ title ?? (state === 'error' ? '读取失败' : '还没有数据') }}</h2>
      <p v-if="detail" class="state-detail">{{ detail }}</p>
      <slot />
      <div v-if="$slots.actions" class="state-actions"><slot name="actions" /></div>
    </template>
  </div>
</template>

<style scoped>
.state-icon {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  color: var(--drive);
  background: var(--drive-soft);
  border: 1px solid color-mix(in srgb, var(--drive) 34%, transparent);
  border-radius: var(--radius-round);
}

.state-icon[data-tone="danger"] {
  color: var(--danger);
  background: color-mix(in srgb, var(--danger) 10%, transparent);
  border-color: color-mix(in srgb, var(--danger) 36%, transparent);
}

.state-skeletons {
  display: grid;
  gap: 6px;
  width: min(320px, 80%);
  margin-top: 2px;
}

.state-skeletons .skeleton:nth-child(1) {
  width: 100%;
  height: 12px;
}

.state-skeletons .skeleton:nth-child(2) {
  width: 84%;
  height: 12px;
}

.state-skeletons .skeleton:nth-child(3) {
  width: 62%;
  height: 12px;
}
</style>