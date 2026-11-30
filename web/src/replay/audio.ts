export interface IDriveAudio {
  setEnabled(on: boolean): void;
  setDriving(speedKmh: number, active: boolean): void;
  close(): void;
}

/** Quiet synthesized hum. Stays silent until the listener turns it on. */
export function createDriveAudio(): IDriveAudio {
  let context: AudioContext | null = null;
  let oscillator: OscillatorNode | null = null;
  let filter: BiquadFilterNode | null = null;
  let gain: GainNode | null = null;
  let enabled = false;

  function ensure(): void {
    if (context) return;
    context = new AudioContext();
    oscillator = context.createOscillator();
    filter = context.createBiquadFilter();
    gain = context.createGain();
    oscillator.type = 'sawtooth';
    oscillator.frequency.value = 46;
    filter.type = 'lowpass';
    filter.frequency.value = 180;
    gain.gain.value = 0;
    oscillator.connect(filter);
    filter.connect(gain);
    gain.connect(context.destination);
    oscillator.start();
  }

  return {
    setEnabled(on) {
      enabled = on;
      if (!on) {
        if (context && gain) gain.gain.setTargetAtTime(0, context.currentTime, 0.05);
        return;
      }
      ensure();
      void context?.resume().catch(() => {
        console.error('[audio] 音频上下文无法恢复');
      });
    },
    setDriving(speedKmh, active) {
      if (!enabled || !context || !oscillator || !filter || !gain) return;
      const moving = active && speedKmh > 1;
      const volume = moving ? Math.min(0.028, 0.006 + speedKmh / 9000) : 0;
      gain.gain.setTargetAtTime(volume, context.currentTime, 0.08);
      oscillator.frequency.setTargetAtTime(40 + Math.min(speedKmh, 160) * 0.32, context.currentTime, 0.1);
      filter.frequency.setTargetAtTime(160 + Math.min(speedKmh, 160) * 3.5, context.currentTime, 0.1);
    },
    close() {
      oscillator?.stop();
      void context?.close();
      context = null;
      oscillator = null;
      filter = null;
      gain = null;
    },
  };
}
