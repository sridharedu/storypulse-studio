export interface AudioEnvelope {
  fps: number;
  durationSec: number;
  totalFrames: number;
  dialogueCues: Array<{ speaker: string; start: number; end: number }>;
  total: number[];
  voice: number[];
  thunder: number[];
  thunder_sfx?: number[];
  cobra: number[];
  cobra_hiss?: number[];
  hound: number[];
  hound_voice?: number[];
}

export interface RuntimeOptions {
  exportMode: boolean;
  sceneName: string;
  gateMode: string;
}

export class DeterministicClock {
  readonly fps: number;
  readonly totalFrames: number;

  constructor(fps = 24, durationSec = 72.0) {
    this.fps = fps;
    this.totalFrames = Math.max(1, Math.round(durationSec * fps));
  }

  frameToTime(frameIndex: number): number {
    const f = Math.max(0, Math.min(this.totalFrames - 1, Math.round(frameIndex)));
    return f / this.fps;
  }

  timeToFrame(t: number): number {
    return Math.max(0, Math.min(this.totalFrames - 1, Math.floor(t * this.fps)));
  }

  static parseRuntimeOptions(): RuntimeOptions {
    const params = new URLSearchParams(window.location.search);
    return {
      exportMode: params.get('export') === '1',
      sceneName: params.get('scene') || 'ep01_forbidden_jungle',
      gateMode: params.get('gate') || 'full',
    };
  }

  static sampleEnvelope(
    env: AudioEnvelope | null,
    frameIndex: number,
    channel: 'total' | 'voice' | 'thunder' | 'thunder_sfx' | 'cobra' | 'cobra_hiss' | 'hound' | 'hound_voice'
  ): number {
    if (!env) return 0;
    const arr = env[channel];
    if (!arr || !arr.length) return 0;
    const idx = Math.max(0, Math.min(arr.length - 1, frameIndex));
    return arr[idx] ?? 0;
  }
}
