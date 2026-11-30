<script setup lang="ts">
import { ref } from 'vue';
import PackageDialog from '../components/PackageDialog.vue';

const open = ref(false);
</script>

<template>
  <main class="page">
    <h1>数据</h1>
    <p class="lead">
      数据包是版本 3，按车辆保存 <code>data/vehicles</code> 里的归档，默认口令加密。导入只接受这一版，并会先把现有数据加密备份到
      <code>backups/</code>。导入完成后本机会按归档重建数据库。
    </p>
    <p class="empty-note">换机器时：在这台 Mac 上导出，在新机器导入后运行 <code>npm run project</code>（导入时页面会自动重建）。</p>
    <button type="button" @click="open = true">导入 / 导出数据包</button>
    <PackageDialog :open="open" @close="open = false" @imported="open = false" />
  </main>
</template>
