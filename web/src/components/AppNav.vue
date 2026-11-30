<script setup lang="ts">
import { RouterLink } from 'vue-router';
import { selectedVid, vehicleLabel, vehicles } from '../vehicle';
import AppIcon from './AppIcon.vue';
import ThemeToggle from './ThemeToggle.vue';

defineProps<{ apiState: 'loading' | 'ready' | 'error' }>();

const NAV = [
  { to: '/', label: '总览', icon: 'gauge' },
  { to: '/trips', label: '行程', icon: 'route' },
  { to: '/replay', label: '回放', icon: 'play' },
  { to: '/charges', label: '充电', icon: 'bolt' },
  { to: '/data', label: '数据', icon: 'vault' },
];
</script>

<template>
  <header class="topbar">
    <RouterLink to="/" class="brand" aria-label="ev-garage 总览">
      <span class="brand-mark"><AppIcon name="gauge" :size="18" /></span>
      <span class="brand-copy">
        <span class="brand-word">EV GARAGE</span>
        <span class="brand-sub">车辆档案</span>
      </span>
    </RouterLink>

    <nav class="topnav" aria-label="主导航">
      <RouterLink v-for="item in NAV" :key="item.to" :to="item.to" class="topnav-link">
        <AppIcon :name="item.icon" :size="15" />
        <span>{{ item.label }}</span>
      </RouterLink>
    </nav>

    <div class="topbar-end">
      <span class="status-chip" :data-state="apiState">
        <span class="status-dot" aria-hidden="true" />
        {{ apiState === 'error' ? '本机 API 未连接' : '本地 · 只读' }}
      </span>

      <ThemeToggle />

      <label v-if="vehicles.length" class="vehicle-picker">
        <AppIcon name="car" :size="14" class="pick-car" />
        <select v-model="selectedVid" aria-label="车辆">
          <option v-for="(car, index) in vehicles" :key="car.vid" :value="car.vid">
            {{ vehicleLabel(car, index, vehicles) }}
          </option>
        </select>
        <AppIcon name="chevron" :size="12" class="pick-chevron" />
      </label>
    </div>
  </header>
</template>