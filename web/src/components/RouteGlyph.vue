<script setup lang="ts">
defineProps<{ hasTrack: boolean }>();
</script>

<template>
  <svg
    class="route-glyph"
    :data-track="hasTrack ? 'true' : 'false'"
    width="28"
    height="12"
    viewBox="0 0 28 12"
    fill="none"
    stroke="currentColor"
    stroke-width="1.4"
    aria-hidden="true"
  >
    <circle cx="3" cy="6" r="2" />
    <path d="M6 6h16" :stroke-dasharray="hasTrack ? '0' : '2 3'" />
    <circle cx="25" cy="6" r="2" :fill="hasTrack ? 'currentColor' : 'none'" />
  </svg>
</template>

<style scoped>
.route-glyph {
  flex: 0 0 auto;
  color: var(--text-3);
}

.route-glyph[data-track="true"] {
  color: var(--drive);
}
</style>