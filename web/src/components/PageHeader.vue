<script setup lang="ts">
import AppIcon from './AppIcon.vue';

defineProps<{ title: string; meta?: string; icon?: string }>();
</script>

<template>
  <header class="page-header">
    <div class="page-heading">
      <span v-if="icon" class="page-icon"><AppIcon :name="icon" :size="18" /></span>
      <div class="page-heading-copy">
        <h1 class="page-title">{{ title }}</h1>
        <p v-if="meta" class="page-meta">{{ meta }}</p>
      </div>
    </div>
    <div v-if="$slots.actions" class="page-actions"><slot name="actions" /></div>
  </header>
</template>

<style scoped>
.page-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: var(--space-3);
  padding-bottom: 14px;
  margin-bottom: var(--space-5);
  border-bottom: 1px solid var(--line);
}

.page-heading {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.page-icon {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  color: var(--drive);
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-control);
  background: var(--drive-soft);
}

.page-heading-copy {
  display: grid;
  gap: 3px;
  min-width: 0;
}

.page-title {
  font-size: var(--text-xl);
  font-weight: 600;
  letter-spacing: -0.01em;
}

.page-meta {
  color: var(--text-3);
  font-size: var(--text-sm);
}

.page-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

@media (max-width: 800px) {
  .page-header {
    align-items: flex-start;
  }

  .page-title {
    font-size: 20px;
  }
}
</style>