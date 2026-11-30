<script setup lang="ts">
import { ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { apiGet } from '../api';
import { selectedVid, vehicleApi } from '../vehicle';

interface ITripRow {
  tripId: string;
  startTimeLocal?: string;
  mileageKm?: number;
  durationSec?: number;
  startLocation?: string;
  endLocation?: string;
  hasTrack: boolean;
}

const status = ref<'loading' | 'empty' | 'ready' | 'error'>('loading');
const trips = ref<ITripRow[]>([]);

watch(selectedVid, async (vid) => {
  if (!vid) {
    trips.value = [];
    status.value = 'empty';
    return;
  }
  status.value = 'loading';
  try {
    const body = await apiGet<{ trips: ITripRow[] }>(vehicleApi('/trip/trips'));
    trips.value = body.trips;
    status.value = body.trips.length === 0 ? 'empty' : 'ready';
  } catch (error) {
    console.error('[TripsPage] 读取行程失败', error);
    status.value = 'error';
  }
}, { immediate: true });

function minutes(value: number | undefined): string {
  if (typeof value !== 'number') return '—';
  return `${Math.round(value / 60)} 分钟`;
}
</script>

<template>
  <main class="page">
    <h1>行程</h1>
    <p v-if="status === 'loading'" class="lead">正在读取行程…</p>
    <p v-else-if="status === 'error'" class="lead">行程读不出来。确认本地 API 正在运行。</p>
    <p v-else-if="status === 'empty'" class="empty-note">
      还没有行程。打开 App 的行程页面生成会话后，运行 <code>npm run collect:trip</code>，再运行 <code>npm run project</code>。
    </p>
    <table v-else class="grid">
      <thead>
        <tr>
          <th>出发</th>
          <th>里程</th>
          <th>时长</th>
          <th>起终点</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="trip in trips" :key="trip.tripId">
          <td>{{ trip.startTimeLocal?.replace('T', ' ') ?? '—' }}</td>
          <td>{{ typeof trip.mileageKm === 'number' ? trip.mileageKm.toFixed(1) : '—' }} km</td>
          <td>{{ minutes(trip.durationSec) }}</td>
          <td>{{ trip.startLocation ?? '—' }} → {{ trip.endLocation ?? '—' }}</td>
          <td>
            <RouterLink v-if="trip.hasTrack" :to="{ path: '/replay', query: { trip: trip.tripId } }">回放</RouterLink>
          </td>
        </tr>
      </tbody>
    </table>
  </main>
</template>
