<script setup lang="ts">
import { onMounted } from 'vue';
import { RouterLink, RouterView } from 'vue-router';
import { refreshVehicles, selectedVid, vehicleLabel, vehicles } from './vehicle';

onMounted(() => {
  refreshVehicles().catch((error: unknown) => {
    console.error('[App] 读取车辆失败', error);
  });
});
</script>

<template>
  <div class="shell">
    <nav class="nav">
      <RouterLink to="/">总览</RouterLink>
      <RouterLink to="/trips">行程</RouterLink>
      <RouterLink to="/replay">回放</RouterLink>
      <RouterLink to="/charges">充电</RouterLink>
      <RouterLink to="/data">数据</RouterLink>
      <select v-if="vehicles.length" v-model="selectedVid" aria-label="车辆">
        <option v-for="(car, index) in vehicles" :key="car.vid" :value="car.vid">
          {{ vehicleLabel(car, index, vehicles) }}
        </option>
      </select>
    </nav>
    <RouterView />
  </div>
</template>
