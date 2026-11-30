<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import AppIcon from './AppIcon.vue';

const props = defineProps<{ open: boolean; initialTab?: 'export' | 'import' }>();
const emit = defineEmits<{ close: []; imported: [] }>();

type TTab = 'export' | 'import';

const tab = ref<TTab>('export');
const exportPassphrase = ref('');
const importPassphrase = ref('');
const showPassphrase = ref(false);
const encrypt = ref(true);
const file = ref<File | null>(null);
const replaceMode = ref(false);
const busy = ref(false);
const error = ref('');
const notice = ref('');
const dropActive = ref(false);
const dialogRef = ref<HTMLElement | null>(null);
const fileInput = ref<HTMLInputElement | null>(null);
let previouslyFocused: HTMLElement | null = null;

function reset(): void {
  tab.value = props.initialTab ?? 'export';
  exportPassphrase.value = '';
  importPassphrase.value = '';
  showPassphrase.value = false;
  encrypt.value = true;
  file.value = null;
  replaceMode.value = false;
  busy.value = false;
  error.value = '';
  notice.value = '';
  dropActive.value = false;
  if (fileInput.value) fileInput.value.value = '';
}

watch(
  () => props.open,
  async (open) => {
    if (!open) return;
    previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    reset();
    await nextTick();
    focusFirst();
  },
);

function focusables(): HTMLElement[] {
  const root = dialogRef.value;
  if (!root) return [];
  return [
    ...root.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]):not([tabindex="-1"]), select:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
    ),
  ].filter((element) => element.offsetParent !== null);
}

function focusFirst(): void {
  const activeTab = dialogRef.value?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
  (activeTab ?? focusables()[0])?.focus();
}

function close(): void {
  if (busy.value) return;
  emit('close');
  window.setTimeout(() => previouslyFocused?.focus(), 0);
}

function messageFor(reason: string | undefined): string {
  switch (reason) {
    case 'bad-passphrase':
      return '口令错误，或数据包已损坏。';
    case 'passphrase-required':
      return '请输入口令。';
    case 'not-a-package':
      return '这不是可识别的数据包。';
    case 'unsafe-archive':
      return '数据包含有不安全的路径或链接，已拒绝导入。';
    case 'too-large':
      return '数据包过大，已拒绝。';
    case 'manifest-unsupported':
      return '数据包版本不受支持。';
    case 'invalid-package':
      return '数据包缺少有效的 manifest 或 data/。';
    case 'archive-failed':
      return '无法读取数据包，文件可能已损坏。';
    case 'backup-failed':
      return '导入前备份失败，已中止导入，现有数据未改动。';
    case 'busy':
      return '已有导入或导出任务进行中，请稍后再试。';
    case 'forbidden':
      return '请求被本地安全策略拒绝。';
    default:
      return '操作失败，请先在终端运行 npm run replay。';
  }
}

async function readError(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { reason?: string };
    return messageFor(body.reason);
  } catch {
    return messageFor(undefined);
  }
}

function setFile(next: File | null): void {
  file.value = next;
  error.value = '';
  notice.value = '';
}

function onFile(event: Event): void {
  setFile((event.target as HTMLInputElement).files?.[0] ?? null);
}

function onDrop(event: DragEvent): void {
  dropActive.value = false;
  setFile(event.dataTransfer?.files?.[0] ?? null);
}

function download(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

async function doExport(): Promise<void> {
  if (busy.value) return;
  if (encrypt.value && !exportPassphrase.value) {
    error.value = '请输入加密口令。';
    return;
  }
  busy.value = true;
  error.value = '';
  notice.value = '';
  try {
    const response = await fetch('/api/package/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Garage-Csrf': '1' },
      body: JSON.stringify({ passphrase: exportPassphrase.value, encrypt: encrypt.value }),
    });
    if (!response.ok) {
      error.value = await readError(response);
      return;
    }
    const blob = await response.blob();
    const disposition = response.headers.get('Content-Disposition') ?? '';
    const match = /filename="([^"]+)"/.exec(disposition);
    const fallback = encrypt.value
      ? 'ev-garage-package.tar.gz.enc'
      : 'ev-garage-package.tar.gz';
    download(blob, match?.[1] ?? fallback);
    exportPassphrase.value = '';
    notice.value = encrypt.value
      ? '数据包已导出并加密。妥善保管口令，忘记后无法恢复。'
      : '数据包已导出，但未加密。请立即转移到安全位置。';
  } catch {
    error.value = '导出失败，请确认本地回放服务仍在运行。';
  } finally {
    busy.value = false;
  }
}

async function doImport(): Promise<void> {
  if (busy.value) return;
  if (!file.value) {
    error.value = '请选择数据包文件。';
    return;
  }
  if (!importPassphrase.value) {
    error.value = '请输入口令：用于解密数据包，并加密导入前备份。';
    return;
  }
  busy.value = true;
  error.value = '';
  notice.value = '';
  try {
    const form = new FormData();
    form.append('file', file.value);
    form.append('passphrase', importPassphrase.value);
    form.append('mode', replaceMode.value ? 'replace' : 'merge');
    const response = await fetch('/api/package/import', {
      method: 'POST',
      headers: { 'X-Garage-Csrf': '1' },
      body: form,
    });
    if (!response.ok) {
      error.value = await readError(response);
      busy.value = false;
      return;
    }
    const body = (await response.json()) as {
      tripCount?: number;
      chargeCount?: number;
      backupFile?: string;
    };
    const backup = body.backupFile ? '，已生成导入前备份' : '';
    notice.value = replaceMode.value
      ? `已替换为数据包中的 ${body.tripCount ?? 0} 条行程、${body.chargeCount ?? 0} 条充电${backup}。页面即将刷新…`
      : `已合并 ${body.tripCount ?? 0} 条行程、${body.chargeCount ?? 0} 条充电，并重建了数据库${backup}。页面即将刷新…`;
    importPassphrase.value = '';
    window.setTimeout(() => {
      emit('imported');
      window.location.reload();
    }, 1600);
    // Keep busy=true so the dialog cannot be closed while the reload is pending.
  } catch {
    error.value = '导入失败，请确认本地回放服务仍在运行。';
    busy.value = false;
  }
}

function onTabKey(event: KeyboardEvent): void {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  event.preventDefault();
  tab.value = tab.value === 'export' ? 'import' : 'export';
  void nextTick(() => {
    document.getElementById(tab.value === 'export' ? 'tab-export' : 'tab-import')?.focus();
  });
}

function onKeydown(event: KeyboardEvent): void {
  if (!props.open) return;
  if (event.key === 'Escape') {
    close();
    return;
  }
  if (event.key !== 'Tab') return;

  const items = focusables();
  if (items.length === 0) return;
  const first = items[0]!;
  const last = items[items.length - 1]!;
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown));
</script>

<template>
  <div v-if="open" class="dialog-backdrop" @click.self="close">
    <section
      ref="dialogRef"
      class="dialog-card"
      role="dialog"
      aria-modal="true"
      aria-labelledby="package-title"
      aria-describedby="package-warning"
    >
      <header class="dialog-head">
        <div>
          <p class="dialog-kicker">VAULT / PACKAGE V3</p>
          <h2 id="package-title" class="dialog-title">行程数据包</h2>
        </div>
        <button
          type="button"
          class="icon-btn"
          :disabled="busy"
          aria-label="关闭"
          @click="close"
        >
          <AppIcon name="close" :size="16" />
        </button>
      </header>

      <div class="dialog-tabs" role="tablist" aria-label="数据包操作">
        <button
          id="tab-export"
          type="button"
          role="tab"
          aria-controls="panel-export"
          :aria-selected="tab === 'export'"
          :tabindex="tab === 'export' ? 0 : -1"
          :disabled="busy"
          @click="tab = 'export'"
          @keydown="onTabKey"
        >
          导出
        </button>
        <button
          id="tab-import"
          type="button"
          role="tab"
          aria-controls="panel-import"
          :aria-selected="tab === 'import'"
          :tabindex="tab === 'import' ? 0 : -1"
          :disabled="busy"
          @click="tab = 'import'"
          @keydown="onTabKey"
        >
          导入
        </button>
      </div>

      <p id="package-warning" class="dialog-warn">
        <AppIcon name="shield" :size="14" />
        数据包包含 VIN、车牌和精确 GPS，仅在本机保存。请勿上传云盘、网盘或发送给他人。
      </p>

      <div
        v-if="tab === 'export'"
        id="panel-export"
        class="dialog-panel"
        role="tabpanel"
        aria-labelledby="tab-export"
      >
        <label class="check">
          <input v-model="encrypt" type="checkbox" :disabled="busy" />
          使用口令加密（推荐）
        </label>
        <p v-if="!encrypt" class="dialog-danger">
          不加密导出会把完整行程和车辆信息暴露为明文，仅在受控环境下使用。
        </p>

        <label class="field" for="package-export-passphrase">
          <span>口令{{ encrypt ? '（必填）' : '（不加密时无需填写）' }}</span>
        </label>
        <div class="field-row">
          <input
            id="package-export-passphrase"
            v-model="exportPassphrase"
            class="input"
            :type="showPassphrase ? 'text' : 'password'"
            :disabled="busy"
            autocomplete="off"
            spellcheck="false"
            placeholder="用于加密数据包"
          />
          <button
            type="button"
            class="btn btn--ghost btn--sm"
            :disabled="busy"
            @click="showPassphrase = !showPassphrase"
          >
            {{ showPassphrase ? '隐藏' : '显示' }}
          </button>
        </div>
        <p class="dialog-hint">
          加密格式与 <code>openssl enc -aes-256-cbc -pbkdf2</code> 兼容。口令不会保存，忘记后无法恢复。
        </p>

        <button type="button" class="btn btn--primary dialog-submit" :disabled="busy" @click="doExport">
          {{ busy ? '正在打包…' : '导出并下载' }}
        </button>
      </div>

      <div
        v-else
        id="panel-import"
        class="dialog-panel"
        role="tabpanel"
        aria-labelledby="tab-import"
      >
        <div
          class="dropzone"
          :data-active="dropActive ? 'true' : undefined"
          @dragover.prevent="dropActive = true"
          @dragleave.prevent="dropActive = false"
          @drop.prevent="onDrop"
        >
          <input
            id="package-file"
            ref="fileInput"
            class="file-input"
            type="file"
            tabindex="-1"
            accept=".enc,.gz,.tgz,.tar.gz,application/gzip,application/octet-stream"
            :disabled="busy"
            @change="onFile"
          />
          <button type="button" class="drop-label" :disabled="busy" @click="fileInput?.click()">
            <AppIcon name="upload" :size="18" />
            <span class="drop-title">{{ file?.name ?? '选择或拖入数据包' }}</span>
            <span class="drop-sub">.tar.gz / .tar.gz.enc</span>
          </button>
        </div>

        <label class="field" for="package-import-passphrase">
          <span>口令（解密数据包，并加密导入前备份）</span>
        </label>
        <div class="field-row">
          <input
            id="package-import-passphrase"
            v-model="importPassphrase"
            class="input"
            :type="showPassphrase ? 'text' : 'password'"
            :disabled="busy"
            autocomplete="off"
            spellcheck="false"
            placeholder="导出口令或备份口令"
          />
          <button
            type="button"
            class="btn btn--ghost btn--sm"
            :disabled="busy"
            @click="showPassphrase = !showPassphrase"
          >
            {{ showPassphrase ? '隐藏' : '显示' }}
          </button>
        </div>

        <label class="check">
          <input v-model="replaceMode" type="checkbox" :disabled="busy" />
          清空现有 data/ 后覆盖（默认按文件合并）
        </label>
        <p v-if="replaceMode" class="dialog-danger">
          覆盖会删除本机独有的归档，只保留数据包中的快照。导入前会自动在 backups/ 生成加密备份。
        </p>
        <p v-else class="dialog-hint">
          合并会保留本机独有文件；相同路径以数据包为准，然后按归档重建数据库。
        </p>

        <button type="button" class="btn btn--primary dialog-submit" :disabled="busy" @click="doImport">
          {{ busy ? '正在导入…' : '导入数据包' }}
        </button>
      </div>

      <p v-if="error" class="dialog-error" role="alert">{{ error }}</p>
      <p v-if="notice" class="dialog-notice" role="status">{{ notice }}</p>
    </section>
  </div>
</template>

<style scoped>
.dialog-backdrop {
  position: fixed;
  inset: 0;
  z-index: var(--z-modal);
  display: grid;
  place-items: center;
  padding: 24px;
  background: var(--scrim);
  backdrop-filter: blur(6px);
}

.dialog-card {
  width: min(560px, calc(100vw - 32px));
  max-height: min(86vh, 760px);
  overflow-y: auto;
  padding: 18px 20px 20px;
  color: var(--text);
  background: var(--surface);
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-dialog);
  box-shadow: var(--shadow-float);
}

.dialog-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.dialog-kicker {
  margin-bottom: 3px;
  color: var(--text-3);
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.08em;
}

.dialog-title {
  font-size: 20px;
  font-weight: 600;
}

.dialog-tabs {
  display: flex;
  gap: 2px;
  margin: 14px 0 12px;
  padding: 3px;
  background: var(--surface-2);
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
}

.dialog-tabs button {
  flex: 1;
  height: 28px;
  color: var(--text-3);
  background: transparent;
  border: 0;
  border-radius: 3px;
  font-size: var(--text-sm);
}

.dialog-tabs button[aria-selected="true"] {
  color: var(--drive);
  background: var(--drive-soft);
}

.dialog-warn {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin: 0 0 12px;
  padding: 9px 11px;
  color: var(--warn);
  background: color-mix(in srgb, var(--warn) 8%, transparent);
  border: 1px solid color-mix(in srgb, var(--warn) 28%, transparent);
  border-radius: var(--radius-control);
  font-size: 12px;
  line-height: 1.55;
}

.dialog-warn :deep(.icon) {
  flex: 0 0 auto;
  margin-top: 1px;
}

.dialog-panel {
  display: grid;
  gap: 9px;
}

.field-row {
  display: flex;
  gap: 8px;
}

.field-row .input {
  flex: 1;
  min-width: 0;
}

.dialog-danger {
  margin: 0;
  padding: 8px 10px;
  color: var(--danger);
  background: color-mix(in srgb, var(--danger) 8%, transparent);
  border: 1px solid color-mix(in srgb, var(--danger) 30%, transparent);
  border-radius: var(--radius-control);
  font-size: 12px;
  line-height: 1.5;
}

.dialog-hint {
  margin: 0;
  color: var(--text-3);
  font-size: 11px;
  line-height: 1.55;
}

.dialog-hint code {
  font-family: var(--font-mono);
  font-size: 10px;
}

.dialog-submit {
  justify-self: start;
  margin-top: 4px;
}

.dropzone {
  position: relative;
  border: 1px dashed var(--line-strong);
  border-radius: var(--radius-control);
  transition: border-color var(--dur-fast) var(--ease), background var(--dur-fast) var(--ease);
}

.dropzone[data-active="true"] {
  background: var(--drive-soft);
  border-color: var(--drive);
}

.file-input {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  opacity: 0;
}

.drop-label {
  display: grid;
  justify-items: center;
  gap: 3px;
  width: 100%;
  padding: 16px 12px;
  color: var(--text-3);
  background: transparent;
  border: 0;
  text-align: center;
  cursor: pointer;
}

.drop-title {
  color: var(--text-2);
  font-size: 12px;
  word-break: break-all;
}

.drop-sub {
  font-family: var(--font-mono);
  font-size: 10px;
}

.dialog-error,
.dialog-notice {
  margin: 10px 0 0;
  padding: 9px 11px;
  border-radius: var(--radius-control);
  font-size: 12px;
  line-height: 1.5;
}

.dialog-error {
  color: var(--danger);
  background: color-mix(in srgb, var(--danger) 9%, transparent);
  border: 1px solid color-mix(in srgb, var(--danger) 32%, transparent);
}

.dialog-notice {
  color: var(--ok);
  background: color-mix(in srgb, var(--ok) 9%, transparent);
  border: 1px solid color-mix(in srgb, var(--ok) 30%, transparent);
}

@media (max-width: 560px) {
  .dialog-backdrop {
    padding: 12px;
    align-items: end;
  }

  .dialog-card {
    width: 100%;
    max-height: 92dvh;
    border-radius: var(--radius-dialog) var(--radius-dialog) 0 0;
  }
}
</style>