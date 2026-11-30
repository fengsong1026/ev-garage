<script setup lang="ts">
import { computed } from 'vue';

interface IBarItem {
  key?: string;
  label: string;
  value: number;
  secondary?: number;
  missing?: boolean;
  title?: string;
}

const props = defineProps<{
  items: IBarItem[];
  selected?: string;
  label: string;
}>();

const emit = defineEmits<{ select: [key: string] }>();

const max = computed(() => {
  const values = props.items
    .filter((item) => !item.missing)
    .map((item) => (item.value || 0) + (item.secondary || 0));
  return Math.max(1, ...values);
});

function itemKey(item: IBarItem): string {
  return item.key ?? item.label;
}

function barHeight(value: number | undefined): number {
  if (!value || !Number.isFinite(value)) return 0;
  return Math.max(1.5, (value / max.value) * 100);
}

function total(item: IBarItem): number {
  return (item.value || 0) + (item.secondary || 0);
}

function labelFor(item: IBarItem): string {
  const title = item.title ?? item.label;
  if (item.missing) return `${title}，无月统计`;
  return `${title}，直流 ${item.value}，交流 ${item.secondary ?? 0}，合计 ${total(item)}`;
}

function valueText(item: IBarItem): string {
  if (item.missing) return '—';
  const sum = total(item);
  return sum > 0 ? sum.toFixed(1) : '0';
}
</script>

<template>
  <div class="bar-series" role="group" :aria-label="label">
    <div class="bars">
      <button
        v-for="(item, index) in items"
        :key="itemKey(item)"
        type="button"
        class="bar-col"
        :aria-pressed="selected === itemKey(item)"
        :aria-label="labelFor(item)"
        :title="item.title ?? item.label"
        @click="emit('select', itemKey(item))"
      >
        <span class="bar-total">{{ valueText(item) }}</span>
        <span class="bar-stack bar-rise" :style="{ animationDelay: `${index * 18}ms` }">
          <span v-if="item.missing" class="bar-missing" />
          <template v-else>
            <span class="bar-secondary" :style="{ height: `${barHeight(item.secondary)}%` }" />
            <span class="bar-primary" :style="{ height: `${barHeight(item.value)}%` }" />
          </template>
        </span>
        <span class="bar-label">{{ item.label }}</span>
      </button>
    </div>

    <table class="sr-only">
      <caption>{{ label }}</caption>
      <thead>
        <tr>
          <th scope="col">月份</th>
          <th scope="col">直流</th>
          <th scope="col">交流</th>
          <th scope="col">合计</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="item in items" :key="itemKey(item)">
          <td>{{ item.title ?? item.label }}</td>
          <td>{{ item.value }}</td>
          <td>{{ item.secondary ?? 0 }}</td>
          <td>{{ valueText(item) }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.bar-series {
  min-width: 0;
}

.bars {
  display: flex;
  align-items: stretch;
  justify-content: center;
  gap: 6px;
  height: 172px;
}

.bar-col {
  display: grid;
  flex: 1 1 40px;
  grid-template-rows: 14px 1fr 16px;
  gap: 3px;
  min-width: 16px;
  max-width: 64px;
  padding: 0;
  color: inherit;
  background: transparent;
  border: 0;
}

.bar-total {
  color: var(--text-3);
  font-family: var(--font-mono);
  font-size: 9px;
  opacity: 0;
  transition: opacity var(--dur-fast) var(--ease);
}

.bar-col:hover .bar-total,
.bar-col[aria-pressed="true"] .bar-total {
  opacity: 1;
}

.bar-stack {
  display: flex;
  flex-direction: column-reverse;
  align-self: end;
  justify-content: flex-start;
  width: 100%;
  max-width: 26px;
  height: 100%;
  margin: 0 auto;
  transform-origin: bottom;
}

.bar-primary {
  width: 100%;
  background: var(--charge);
  border-radius: 1px 1px 0 0;
}

.bar-secondary {
  width: 100%;
  background: color-mix(in srgb, var(--charge) 55%, var(--surface));
}

.bar-missing {
  align-self: flex-end;
  width: 100%;
  height: 2px;
  border-top: 1px dashed var(--line-strong);
}

.bar-label {
  color: var(--text-3);
  font-family: var(--font-mono);
  font-size: 9px;
  line-height: 16px;
  white-space: nowrap;
}

.bar-col:hover .bar-label,
.bar-col[aria-pressed="true"] .bar-label {
  color: var(--charge);
}

.bar-col[aria-pressed="true"] .bar-stack {
  outline: 1px solid color-mix(in srgb, var(--charge) 48%, transparent);
  outline-offset: 2px;
}

@media (max-width: 720px) {
  .bars {
    height: 140px;
  }
}
</style>