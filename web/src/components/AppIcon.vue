<script setup lang="ts">
withDefaults(defineProps<{ name: string; size?: number }>(), { size: 18 });

const PATHS: Record<string, string[]> = {
  gauge: ['M4 18a9 9 0 1 1 16 0', 'M12 14l4-4', 'M12 14h.01'],
  route: ['M6 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4z', 'M18 4a2 2 0 1 0 0 4 2 2 0 0 0 0-4z', 'M8 18c6 0 2-12 8-12'],
  play: ['M8 5l11 7-11 7z'],
  pause: ['M9 5v14', 'M15 5v14'],
  bolt: ['M13 2L4 14h6l-1 8 9-12h-6l1-8z'],
  vault: ['M3 5h18v14H3z', 'M8 5v14', 'M14 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z', 'M14 12h.01'],
  car: ['M5 16l1.6-5h10.8L19 16', 'M4 16h16v3H4z', 'M7.5 19v-1.5', 'M16.5 19v-1.5', 'M6 16h.01', 'M18 16h.01'],
  chevron: ['M6 9l6 6 6-6'],
  search: ['M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z', 'M16.5 16.5L21 21'],
  close: ['M6 6l12 12', 'M18 6L6 18'],
  plus: ['M12 5v14', 'M5 12h14'],
  minus: ['M5 12h14'],
  volume: ['M4 10v4h4l5 4V6l-5 4H4z', 'M16 9a4 4 0 0 1 0 6'],
  layers: ['M12 3l9 5-9 5-9-5 9-5z', 'M3 12l9 5 9-5', 'M3 16l9 5 9-5'],
  crosshair: ['M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14z', 'M12 2v4', 'M12 18v4', 'M2 12h4', 'M18 12h4'],
  calendar: ['M4 6h16v15H4z', 'M4 10h16', 'M8 3v5', 'M16 3v5'],
  download: ['M12 3v12', 'M7 10l5 5 5-5', 'M4 20h16'],
  upload: ['M12 20V8', 'M7 13l5-5 5 5', 'M4 4h16'],
  shield: ['M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z', 'M9 12l2 2 4-4'],
  check: ['M5 12l4 4L19 6'],
  alert: ['M12 3l9 16H3L12 3z', 'M12 9v4', 'M12 16h.01'],
  clock: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M12 7v5l3 2'],
  'arrow-right': ['M4 12h16', 'M14 6l6 6-6 6'],
  refresh: ['M20 12a8 8 0 1 1-2.3-5.7', 'M20 4v5h-5'],
  lock: ['M6 10h12v11H6z', 'M9 10V7a3 3 0 0 1 6 0v3'],
  copy: ['M8 8h11v11H8z', 'M5 16V5h11'],
  sun: ['M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z', 'M12 2v2', 'M12 20v2', 'M2 12h2', 'M20 12h2', 'M5 5l1.5 1.5', 'M17.5 17.5L19 19', 'M19 5l-1.5 1.5', 'M6.5 17.5L5 19'],
  moon: ['M20 14.5A8.5 8.5 0 0 1 9.5 4 8 8 0 1 0 20 14.5z'],
};
</script>

<template>
  <svg
    class="icon"
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.5"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path v-for="(d, index) in PATHS[name] ?? []" :key="index" :d="d" />
  </svg>
</template>