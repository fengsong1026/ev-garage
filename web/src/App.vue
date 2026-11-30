<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { RouterView } from 'vue-router';
import AppNav from './components/AppNav.vue';
import { refreshVehicles } from './vehicle';

const apiState = ref<'loading' | 'ready' | 'error'>('loading');

onMounted(async () => {
  try {
    await refreshVehicles();
    apiState.value = 'ready';
  } catch (error) {
    console.error('[App] 读取车辆失败', error);
    apiState.value = 'error';
  }
});
</script>

<template>
  <div class="shell">
    <AppNav :api-state="apiState" />
    <RouterView />
  </div>
</template>