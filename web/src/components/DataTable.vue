<script setup lang="ts" generic="T">
import { computed } from 'vue';

interface ITableColumn {
  key: string;
  label: string;
  align?: 'left' | 'right';
  width?: string;
  hideOnMobile?: boolean;
}

interface ITableGroup<T> {
  key: string;
  label: string;
  meta?: string;
  rows: T[];
}

const props = withDefaults(
  defineProps<{
    columns: ITableColumn[];
    rows?: T[];
    groups?: ITableGroup<T>[];
    rowKey: (row: T) => string;
    caption?: string;
    emptyText?: string;
  }>(),
  { rows: () => [], groups: undefined, emptyText: '没有记录' },
);

const isEmpty = computed(() =>
  props.groups ? props.groups.every((group) => group.rows.length === 0) : props.rows.length === 0,
);

function cellValue(row: T, key: string): unknown {
  return (row as Record<string, unknown>)[key];
}
</script>

<template>
  <div class="table-wrap">
    <table class="ledger">
      <caption class="sr-only">{{ caption ?? '' }}</caption>
      <thead>
        <tr>
          <th
            v-for="column in columns"
            :key="column.key"
            scope="col"
            :class="column.align === 'right' ? 'num' : undefined"
            :style="column.width ? { width: column.width } : undefined"
          >
            {{ column.label }}
          </th>
        </tr>
      </thead>

      <template v-if="groups">
        <tbody v-for="group in groups" :key="group.key">
          <tr class="month-group-row">
            <td :colspan="columns.length">
              <strong>{{ group.label }}</strong>
              <span v-if="group.meta"> · {{ group.meta }}</span>
            </td>
          </tr>
          <tr v-for="row in group.rows" :key="rowKey(row)">
            <td
              v-for="column in columns"
              :key="column.key"
              :data-col="column.key"
              :data-label="column.label"
              :class="[
                column.align === 'right' ? 'num' : '',
                column.hideOnMobile ? 'hide-mobile' : '',
              ]"
            >
              <slot name="cell" :row="row" :column="column" :value="cellValue(row, column.key)">
                {{ cellValue(row, column.key) }}
              </slot>
            </td>
          </tr>
        </tbody>
      </template>

      <tbody v-else>
        <tr v-for="row in rows" :key="rowKey(row)">
          <td
            v-for="column in columns"
            :key="column.key"
            :data-col="column.key"
            :data-label="column.label"
            :class="[
              column.align === 'right' ? 'num' : '',
              column.hideOnMobile ? 'hide-mobile' : '',
            ]"
          >
            <slot name="cell" :row="row" :column="column" :value="cellValue(row, column.key)">
              {{ cellValue(row, column.key) }}
            </slot>
          </td>
        </tr>
      </tbody>
    </table>

    <p v-if="isEmpty" class="table-empty">{{ emptyText }}</p>
  </div>
</template>

<style scoped>
.table-empty {
  padding: var(--space-5) var(--space-4);
  color: var(--text-3);
  font-size: var(--text-sm);
  text-align: center;
}
</style>