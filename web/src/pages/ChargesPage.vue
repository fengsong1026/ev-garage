<script setup lang="ts">
import { ref, watch } from 'vue';
import { apiGet } from '../api';
import { selectedVid, vehicleApi } from '../vehicle';

interface IMonthGroup {
  month: string;
  count: number;
}

interface IChargeRow {
  chargeId: string;
  startTimeLocal?: string;
  energy?: string;
  duration?: number;
  batteryEnergy?: string;
  chargeType?: string;
}

interface IChargeStats {
  month: string;
  totalChargeEnergy?: string;
  totalPrice?: string;
  totalAcEnergy?: string;
  totalDcEnergy?: string;
}

const status = ref<'loading' | 'empty' | 'ready' | 'error'>('loading');
const months = ref<IMonthGroup[]>([]);
const month = ref('');
const records = ref<IChargeRow[]>([]);
const stats = ref<IChargeStats | null>(null);

watch(selectedVid, async (vid) => {
  records.value = [];
  stats.value = null;
  if (!vid) {
    months.value = [];
    month.value = '';
    status.value = 'empty';
    return;
  }
  status.value = 'loading';
  try {
    const body = await apiGet<{ months: IMonthGroup[] }>(vehicleApi('/charge/months'));
    months.value = body.months;
    month.value = body.months[0]?.month ?? '';
    status.value = body.months.length === 0 ? 'empty' : 'ready';
  } catch (error) {
    console.error('[ChargesPage] 读取月份失败', error);
    status.value = 'error';
  }
}, { immediate: true });

watch(month, async (value) => {
  if (!value || !selectedVid.value) return;
  try {
    const [list, statBody] = await Promise.all([
      apiGet<{ records: IChargeRow[] }>(vehicleApi(`/charge/records?month=${encodeURIComponent(value)}`)),
      apiGet<{ stats: IChargeStats | null }>(vehicleApi(`/charge/stats?month=${encodeURIComponent(value)}`)),
    ]);
    records.value = list.records;
    stats.value = statBody.stats;
  } catch (error) {
    console.error('[ChargesPage] 读取记录失败', error);
  }
});
</script>

<template>
  <main class="page">
    <h1>充电</h1>
    <p v-if="status === 'loading'" class="lead">正在读取充电记录…</p>
    <p v-else-if="status === 'error'" class="lead">充电记录读不出来。确认本地 API 正在运行。</p>
    <p v-else-if="status === 'empty'" class="empty-note">
      还没有充电记录。打开 App 的充电记录页面生成会话后，运行 <code>npm run collect:charge</code>，再运行 <code>npm run project</code>。
    </p>
    <template v-else>
      <div class="month-row">
        <label for="charge-month">月份</label>
        <select id="charge-month" v-model="month">
          <option v-for="item in months" :key="item.month" :value="item.month">{{ item.month }}（{{ item.count }}）</option>
        </select>
      </div>
      <div v-if="stats" class="cards">
        <article class="card">
          <h2>月统计</h2>
          <p>电量 {{ stats.totalChargeEnergy ?? '—' }}</p>
          <p>金额 {{ stats.totalPrice ?? '—' }}</p>
          <p>交流 {{ stats.totalAcEnergy ?? '—' }} · 直流 {{ stats.totalDcEnergy ?? '—' }}</p>
        </article>
      </div>
      <table class="grid">
        <thead>
          <tr>
            <th>开始</th>
            <th>类型</th>
            <th>电量</th>
            <th>时长</th>
            <th>电池电量</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in records" :key="row.chargeId">
            <td>{{ row.startTimeLocal?.replace('T', ' ') ?? '—' }}</td>
            <td>{{ row.chargeType ?? '—' }}</td>
            <td>{{ row.energy ?? '—' }}</td>
            <td>{{ typeof row.duration === 'number' ? row.duration : '—' }}</td>
            <td>{{ row.batteryEnergy ?? '—' }}</td>
          </tr>
        </tbody>
      </table>
    </template>
  </main>
</template>
