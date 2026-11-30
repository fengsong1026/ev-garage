<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { apiGet } from '../api';
import { selectedVid, vehicles } from '../vehicle';
import { formatCount, formatDateRange } from '../ui/format';
import AppIcon from '../components/AppIcon.vue';
import CopyButton from '../components/CopyButton.vue';
import PackageDialog from '../components/PackageDialog.vue';
import PageHeader from '../components/PageHeader.vue';
import StatePanel from '../components/StatePanel.vue';
import UiPanel from '../components/UiPanel.vue';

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

const dialogOpen = ref(false);
const initialTab = ref<'export' | 'import'>('export');
const coverage = ref<ICoverageResponse | null>(null);
const coverageState = ref<'loading' | 'ready' | 'error'>('loading');
let loadToken = 0;

const tripDomain = computed(() => coverage.value?.domains.find((item) => item.domain === 'trip'));
const chargeDomain = computed(() => coverage.value?.domains.find((item) => item.domain === 'charge'));
const modelName = computed(
  () =>
    coverage.value?.vehicle?.carModel ??
    vehicles.value.find((item) => item.vid === selectedVid.value)?.carModel ??
    '—',
);
const dataRange = computed(() =>
  formatDateRange(tripDomain.value?.earliest, tripDomain.value?.latest),
);

watch(selectedVid, (vid) => void loadCoverage(vid), { immediate: true });

async function loadCoverage(vid: string): Promise<void> {
  loadToken += 1;
  const token = loadToken;
  if (!vid) {
    coverage.value = null;
    coverageState.value = 'ready';
    return;
  }
  coverageState.value = 'loading';
  try {
    const body = await apiGet<ICoverageResponse>(
      `/api/vehicles/${encodeURIComponent(vid)}/coverage`,
    );
    if (token !== loadToken) return;
    coverage.value = body;
    coverageState.value = 'ready';
  } catch (error) {
    if (token !== loadToken) return;
    console.error('[DataPage] 读取归档摘要失败', error);
    coverage.value = null;
    coverageState.value = 'error';
  }
}

function openDialog(tab: 'export' | 'import'): void {
  initialTab.value = tab;
  dialogOpen.value = true;
}
</script>

<template>
  <main class="page">
    <div class="page-inner page-enter">
      <PageHeader
        title="数据"
        meta="本机数据仓 · 导入与导出只经过 127.0.0.1"
        icon="vault"
      />

      <div class="vault-grid">
        <UiPanel title="导出数据包">
          <div class="action-card">
            <span class="action-icon"><AppIcon name="download" :size="20" /></span>
            <div class="action-copy">
              <p class="action-title">把数据带走</p>
              <p class="action-text">
                打包版本 3 的 <code>data/vehicles</code> 归档，默认口令加密。数据包包含 VIN、车牌和精确
                GPS，只应保存在本机或你信任的离线介质。
              </p>
            </div>
            <button type="button" class="btn btn--primary" @click="openDialog('export')">
              <AppIcon name="download" :size="14" />
              导出数据包
            </button>
          </div>
        </UiPanel>

        <UiPanel title="导入数据包" tone="amber">
          <div class="action-card">
            <span class="action-icon" data-tone="charge"><AppIcon name="upload" :size="20" /></span>
            <div class="action-copy">
              <p class="action-title">从备份恢复</p>
              <p class="action-text">
                只接受版本 3。默认按车辆目录合并；覆盖模式会先加密备份现有
                <code>data/</code>，再换成包内快照并重建数据库。
              </p>
            </div>
            <button type="button" class="btn" @click="openDialog('import')">
              <AppIcon name="upload" :size="14" />
              导入数据包
            </button>
          </div>
        </UiPanel>
      </div>

      <div class="vault-lower">
        <UiPanel title="当前归档">
          <StatePanel
            v-if="coverageState === 'loading'"
            state="loading"
            compact
            title="正在读取归档摘要…"
          />
          <StatePanel
            v-else-if="coverageState === 'error'"
            state="error"
            compact
            title="归档摘要读取失败"
            detail="数据包操作不依赖这个摘要，可以继续导出或导入。"
          />
          <div v-else class="archive-meta">
            <div>
              <span class="archive-label">本机车辆</span>
              <span class="archive-value num">{{ formatCount(vehicles.length) }}</span>
            </div>
            <div>
              <span class="archive-label">当前车辆</span>
              <span class="archive-value">{{ modelName }}</span>
            </div>
            <div>
              <span class="archive-label">行程</span>
              <span class="archive-value num">{{ formatCount(tripDomain?.recordCount ?? 0) }}</span>
            </div>
            <div>
              <span class="archive-label">充电</span>
              <span class="archive-value num">{{ formatCount(chargeDomain?.recordCount ?? 0) }}</span>
            </div>
            <div>
              <span class="archive-label">数据范围</span>
              <span class="archive-value">{{ dataRange }}</span>
            </div>
          </div>
          <p class="archive-note">
            数据包覆盖本机所有车辆；上面的数字只描述当前选中的车辆。
          </p>
        </UiPanel>

        <UiPanel title="安全边界">
          <ul class="security-list">
            <li>
              <AppIcon name="shield" :size="15" />
              <span>数据包包含 VIN、车牌和精确 GPS。不要上传云盘、网盘，也不要发到聊天。</span>
            </li>
            <li>
              <AppIcon name="lock" :size="15" />
              <span>默认使用 AES-256 口令加密；口令不写盘、不进日志，忘记后无法恢复。</span>
            </li>
            <li>
              <AppIcon name="vault" :size="15" />
              <span>导入前自动在 <code>backups/</code> 生成加密备份；备份失败会中止导入。</span>
            </li>
          </ul>

          <div class="command-row">
            <code class="command">BACKUP_PASSPHRASE='你的备份口令' npm run backup</code>
            <CopyButton
              text="BACKUP_PASSPHRASE='你的备份口令' npm run backup"
              label="复制备份命令"
            />
          </div>
        </UiPanel>
      </div>

      <p class="vault-footnote">
        换机器时：在这台 Mac 上导出，在新机器导入后按页面提示重建数据库。整目录备份仍用
        <code>npm run backup</code>。
      </p>

      <PackageDialog
        :open="dialogOpen"
        :initial-tab="initialTab"
        @close="dialogOpen = false"
        @imported="dialogOpen = false"
      />
    </div>
  </main>
</template>

<style scoped>
.vault-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-4);
}

.action-card {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 12px 14px;
  align-items: start;
}

.action-icon {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  color: var(--drive);
  background: var(--drive-soft);
  border: 1px solid color-mix(in srgb, var(--drive) 32%, transparent);
  border-radius: var(--radius-control);
}

.action-icon[data-tone="charge"] {
  color: var(--charge);
  background: var(--charge-soft);
  border-color: color-mix(in srgb, var(--charge) 34%, transparent);
}

.action-copy {
  display: grid;
  gap: 4px;
}

.action-title {
  color: var(--text);
  font-size: var(--text-md);
  font-weight: 600;
}

.action-text {
  color: var(--text-3);
  font-size: var(--text-sm);
  line-height: 1.6;
}

.action-card > .btn {
  grid-column: 1 / -1;
  justify-self: start;
  margin-top: 4px;
}

.vault-lower {
  display: grid;
  grid-template-columns: minmax(0, 5fr) minmax(0, 7fr);
  gap: var(--space-4);
  margin-top: var(--space-4);
}

.archive-meta {
  display: grid;
  gap: 8px;
}

.archive-meta > div {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 7px;
  border-bottom: 1px solid var(--line);
}

.archive-meta > div:last-of-type {
  border-bottom: 0;
}

.archive-label {
  color: var(--text-3);
  font-size: 11px;
}

.archive-value {
  color: var(--text-2);
  font-size: 12px;
  text-align: right;
}

.archive-note {
  margin-top: 10px;
  color: var(--text-3);
  font-size: 10px;
  line-height: 1.55;
}

.security-list {
  display: grid;
  gap: 9px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.security-list li {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  color: var(--text-2);
  font-size: 12px;
  line-height: 1.55;
}

.security-list li :deep(.icon) {
  flex: 0 0 auto;
  margin-top: 2px;
  color: var(--drive);
}

.command-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid var(--line);
}

.command {
  flex: 1;
  min-width: 0;
  padding: 7px 9px;
  overflow-x: auto;
  color: var(--text-2);
  background: var(--bg);
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  font-size: 11px;
  white-space: nowrap;
}

.vault-footnote {
  margin-top: var(--space-4);
  color: var(--text-3);
  font-size: 11px;
}

@media (max-width: 1000px) {
  .vault-grid,
  .vault-lower {
    grid-template-columns: 1fr;
  }
}
</style>