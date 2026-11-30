<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';

const props = defineProps<{ open: boolean }>();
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
const fileInput = ref<HTMLInputElement | null>(null);

function reset(): void {
  tab.value = 'export';
  exportPassphrase.value = '';
  importPassphrase.value = '';
  showPassphrase.value = false;
  encrypt.value = true;
  file.value = null;
  replaceMode.value = false;
  busy.value = false;
  error.value = '';
  notice.value = '';
  if (fileInput.value) fileInput.value.value = '';
}

watch(
  () => props.open,
  (open) => {
    if (open) reset();
  },
);

function close(): void {
  if (busy.value) return;
  emit('close');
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

function onFile(event: Event): void {
  file.value = (event.target as HTMLInputElement).files?.[0] ?? null;
  error.value = '';
  notice.value = '';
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

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && props.open) close();
}

onMounted(() => window.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown));
</script>

<template>
  <div v-if="open" class="modal-backdrop" @click.self="close">
    <section class="modal-card" role="dialog" aria-modal="true" aria-labelledby="package-title">
      <header class="modal-head">
        <h2 id="package-title">行程数据包</h2>
        <button type="button" class="modal-close" :disabled="busy" aria-label="关闭" @click="close">×</button>
      </header>

      <div class="modal-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          :aria-selected="tab === 'export'"
          :disabled="busy"
          @click="tab = 'export'"
        >
          导出
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="tab === 'import'"
          :disabled="busy"
          @click="tab = 'import'"
        >
          导入
        </button>
      </div>

      <p class="modal-warn">
        数据包包含 VIN、车牌和精确 GPS，仅在本机保存。请勿上传云盘、网盘或发送给他人。
      </p>

      <div v-if="tab === 'export'" class="modal-body">
        <label class="pick">
          <input v-model="encrypt" type="checkbox" :disabled="busy" />
          使用口令加密（推荐）
        </label>
        <p v-if="!encrypt" class="modal-danger">不加密导出会把完整行程和车辆信息暴露为明文，仅在受控环境下使用。</p>

        <label class="field" for="package-export-passphrase">
          <span>口令{{ encrypt ? '（必填）' : '（不加密时无需填写）' }}</span>
        </label>
        <div class="field-row">
          <input
            id="package-export-passphrase"
            v-model="exportPassphrase"
            :type="showPassphrase ? 'text' : 'password'"
            :disabled="busy"
            autocomplete="off"
            spellcheck="false"
            placeholder="用于加密数据包"
          />
          <button type="button" class="ghost" :disabled="busy" @click="showPassphrase = !showPassphrase">
            {{ showPassphrase ? '隐藏' : '显示' }}
          </button>
        </div>
        <p class="modal-hint">
          加密格式与 <code>openssl enc -aes-256-cbc -pbkdf2</code> 兼容。口令不会保存，忘记后无法恢复。
        </p>

        <button type="button" class="primary" :disabled="busy" @click="doExport">
          {{ busy ? '正在打包…' : '导出并下载' }}
        </button>
      </div>

      <div v-else class="modal-body">
        <label class="field" for="package-file"><span>数据包文件</span></label>
        <input
          id="package-file"
          ref="fileInput"
          class="file"
          type="file"
          accept=".enc,.gz,.tgz,.tar.gz,application/gzip,application/octet-stream"
          :disabled="busy"
          @change="onFile"
        />

        <label class="field" for="package-import-passphrase">
          <span>口令（解密数据包，并加密导入前备份）</span>
        </label>
        <div class="field-row">
          <input
            id="package-import-passphrase"
            v-model="importPassphrase"
            :type="showPassphrase ? 'text' : 'password'"
            :disabled="busy"
            autocomplete="off"
            spellcheck="false"
            placeholder="导出口令或备份口令"
          />
          <button type="button" class="ghost" :disabled="busy" @click="showPassphrase = !showPassphrase">
            {{ showPassphrase ? '隐藏' : '显示' }}
          </button>
        </div>

        <label class="pick">
          <input v-model="replaceMode" type="checkbox" :disabled="busy" />
          清空现有 data/ 后覆盖（默认按文件合并）
        </label>
        <p v-if="replaceMode" class="modal-danger">
          覆盖会删除本机独有的归档，只保留数据包中的快照。导入前会自动在 backups/ 生成加密备份。
        </p>
        <p v-else class="modal-hint">
          合并会保留本机独有文件；相同路径以数据包为准，然后按归档重建数据库。
        </p>

        <button type="button" class="primary" :disabled="busy" @click="doImport">
          {{ busy ? '正在导入…' : '导入数据包' }}
        </button>
      </div>

      <p v-if="error" class="modal-error" role="alert">{{ error }}</p>
      <p v-if="notice" class="modal-notice" role="status">{{ notice }}</p>
    </section>
  </div>
</template>
