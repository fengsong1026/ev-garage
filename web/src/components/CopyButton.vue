<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';
import AppIcon from './AppIcon.vue';

const props = withDefaults(defineProps<{ text: string; label?: string }>(), { label: '复制' });

const state = ref<'idle' | 'copied' | 'failed'>('idle');
let timer: number | undefined;

function resetLater(): void {
  window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    state.value = 'idle';
  }, 1800);
}

async function copy(): Promise<void> {
  try {
    await navigator.clipboard.writeText(props.text);
    state.value = 'copied';
  } catch {
    state.value = 'failed';
  }
  resetLater();
}

onBeforeUnmount(() => window.clearTimeout(timer));
</script>

<template>
  <button
    type="button"
    class="btn btn--ghost btn--sm"
    :title="state === 'failed' ? '无法访问剪贴板，请手动复制' : text"
    @click="copy"
  >
    <AppIcon :name="state === 'copied' ? 'check' : 'copy'" :size="13" />
    {{ state === 'copied' ? '已复制' : state === 'failed' ? '复制失败' : label }}
  </button>
</template>