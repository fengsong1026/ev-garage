<script setup lang="ts">
import { ref, watch } from 'vue';
import { apiGet } from '../api';
import { selectedVid, vehicleApi } from '../vehicle';

interface ICoverageDomain {
  domain: string;
  earliest?: string;
  latest?: string;
  recordCount: number;
  missingCount: number;
  listPages: number;
  errorCount: number;
  collectedAt?: string;
  status: string;
}

interface ICoverageResponse {
  ok: boolean;
  vehicle: { carModel?: string } | null;
  domains: ICoverageDomain[];
}

const status = ref<'loading' | 'empty' | 'ready' | 'error'>('loading');
const vehicle = ref<string>('');
const domains = ref<ICoverageDomain[]>([]);

const labels: Record<string, string> = { trip: '行程', charge: '充电' };

watch(selectedVid, async (vid) => {
  if (!vid) {
    vehicle.value = '';
    domains.value = [];
    status.value = 'empty';
    return;
  }
  status.value = 'loading';
  try {
    const body = await apiGet<ICoverageResponse>(vehicleApi('/coverage'));
    vehicle.value = body.vehicle?.carModel ?? '';
    domains.value = body.domains;
    const hasRecords = body.domains.some((item) => item.recordCount > 0);
    status.value = hasRecords ? 'ready' : 'empty';
  } catch (error) {
    console.error('[OverviewPage] 读取覆盖率失败', error);
    status.value = 'error';
  }
}, { immediate: true });
</script>

<template>
  <main class="page">
    <h1>总览</h1>
    <p v-if="status === 'loading'" class="lead">正在读取本机数据…</p>
    <p v-else-if="status === 'error'" class="lead">本地 API 没有响应。请在这台 Mac 上运行 <code>npm run replay</code>。</p>
    <template v-else-if="status === 'empty'">
      <p class="empty-note">
        还没有采集结果。下一步：启动脱敏抓包，在手机上分别打开自己的行程页面和充电记录页面，然后运行
        <code>npm run collect:trip</code> 与 <code>npm run collect:charge</code>，再运行 <code>npm run project</code>。
      </p>
    </template>
    <template v-else>
      <p v-if="vehicle" class="lead">车型 {{ vehicle }}</p>
      <div class="cards">
        <article v-for="item in domains" :key="item.domain" class="card">
          <h2>{{ labels[item.domain] ?? item.domain }}</h2>
          <p>记录 {{ item.recordCount }}</p>
          <p>缺失 {{ item.missingCount }}</p>
          <p>最早 {{ item.earliest ?? '—' }}</p>
          <p>最晚 {{ item.latest ?? '—' }}</p>
          <p>最近采集 {{ item.collectedAt ? item.collectedAt.slice(0, 19).replace('T', ' ') : '—' }}</p>
          <p>结果 {{ item.status }} · 错误 {{ item.errorCount }}</p>
        </article>
      </div>
    </template>
  </main>
</template>
