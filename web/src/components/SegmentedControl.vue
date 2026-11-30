<script setup lang="ts">
import AppIcon from './AppIcon.vue';

defineProps<{
  modelValue: string | number;
  options: Array<{ value: string | number; label: string; icon?: string; title?: string }>;
  label: string;
}>();

const emit = defineEmits<{ 'update:modelValue': [value: string | number] }>();
</script>

<template>
  <div class="seg" role="group" :aria-label="label">
    <button
      v-for="option in options"
      :key="option.value"
      type="button"
      :aria-pressed="option.value === modelValue"
      :title="option.title"
      @click="emit('update:modelValue', option.value)"
    >
      <AppIcon v-if="option.icon" :name="option.icon" :size="13" />
      {{ option.label }}
    </button>
  </div>
</template>