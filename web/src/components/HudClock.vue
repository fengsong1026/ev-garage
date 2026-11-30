<script setup lang="ts">
import type { IShanghaiClock } from '../replay/format';
import type { TDayPhase, TPlaybackPhase } from '../replay/types';

defineProps<{
  clock: IShanghaiClock;
  dayPhase: TDayPhase;
  phase: TPlaybackPhase;
  lapse: boolean;
  ended: boolean;
}>();

const phaseLabel: Record<TDayPhase, string> = {
  night: '夜晚',
  twilight: '黄昏',
  day: '白天',
};
</script>

<template>
  <header class="clock">
    <div class="clock-row">
      <span class="phase-icon" :data-phase="dayPhase" aria-hidden="true"></span>
      <p class="clock-time">{{ clock.time }}</p>
    </div>
    <p class="clock-date">{{ clock.dateLabel }} {{ clock.weekday }} · {{ phaseLabel[dayPhase] }}</p>
    <p v-if="ended" class="clock-chip">已到最后行程</p>
    <p v-else-if="lapse" class="clock-chip">驻车快进</p>
    <p v-else-if="phase === 'parked'" class="clock-chip">驻车</p>
    <p v-else-if="phase === 'gap-hole'" class="clock-chip">轨迹缺口</p>
  </header>
</template>
