<script setup lang="ts">
import { computed } from 'vue';
import { theme, toggleTheme } from '../theme';
import AppIcon from './AppIcon.vue';

const target = computed(() => (theme.value === 'dark' ? '浅色' : '深色'));
const label = computed(() => `切换到${target.value}主题`);
</script>

<template>
  <button type="button" class="icon-btn" :aria-label="label" :title="label" @click="toggleTheme">
    <AppIcon :name="theme === 'dark' ? 'sun' : 'moon'" :size="16" />
  </button>
</template>