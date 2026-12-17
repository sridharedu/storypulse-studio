import * as THREE from 'three';
import { clamp, lerp, smoothstep } from '../core/SeededRandom';

export interface CameraCue {
  t0: number;
  t1: number;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
  cut?: boolean;
  driftScale?: number;
}

export interface CameraKeyframe {
  t: number;
  x: number;
  y: number;
  z: number;
  ease?: 'linear' | 'easeInOutCubic' | 'cut';
}

/**
 * Narrow-FOV telephoto PerspectiveCamera(20, 16/9, 0.1, 200) positioned around z = 32:
 * - Supports both interval CameraCues and keyframed shots (linear | easeInOutCubic | cut).
 * - Deterministic handheld drift + RMS thunder_sfx[frame] camera shake + lightning uRimStrength spike.
 */
export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  private cues: CameraCue[] = [];
  private keyframes: CameraKeyframe[] = [];
  private baseCenterY = 1.45;
  private baseZ = 32.0;

  constructor(aspect = 16 / 9, centerY = 1.45, baseZ = 32.0) {
    this.camera = new THREE.PerspectiveCamera(20, aspect, 0.1, 200);
    this.baseCenterY = centerY;
    this.baseZ = baseZ;
    this.camera.position.set(0, centerY, baseZ);
    this.camera.lookAt(0, centerY, 0);
  }

  setCues(cues: CameraCue[]): void {
    this.cues = cues;
    this.keyframes = [];
  }

  setKeyframes(keyframes: CameraKeyframe[]): void {
    this.keyframes = keyframes.slice().sort((a, b) => a.t - b.t);
  }

  private _ease(u: number, mode: 'linear' | 'easeInOutCubic' | 'cut' = 'easeInOutCubic'): number {
    if (mode === 'cut') return u >= 1.0 ? 1.0 : 0.0;
    if (mode === 'linear') return u;
    return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
  }

  evaluateAt(
    t: number,
    thunderRms = 0,
    freezeImpact = false
  ): { rimStrengthSpike: number } {
    let x = 0;
    let y = this.baseCenterY;
    let z = this.baseZ;

    let driftScale = 1.0;
    if (this.keyframes.length > 0) {
      if (t <= this.keyframes[0].t) {
        ({ x, y, z } = this.keyframes[0]);
      } else if (t >= this.keyframes[this.keyframes.length - 1].t) {
        ({ x, y, z } = this.keyframes[this.keyframes.length - 1]);
      } else {
        for (let i = 0; i < this.keyframes.length - 1; i++) {
          const k0 = this.keyframes[i];
          const k1 = this.keyframes[i + 1];
          if (t >= k0.t && t <= k1.t) {
            const u = clamp((t - k0.t) / Math.max(1e-4, k1.t - k0.t), 0, 1);
            const s = this._ease(u, k1.ease ?? k0.ease ?? 'easeInOutCubic');
            x = lerp(k0.x, k1.x, s);
            y = lerp(k0.y, k1.y, s);
            z = lerp(k0.z, k1.z, s);
            break;
          }
        }
      }
    } else if (this.cues.length > 0) {
      let chosen = this.cues[this.cues.length - 1];
      let u = 1.0;
      for (let i = 0; i < this.cues.length; i++) {
        const c = this.cues[i];
        if (t < c.t1 || i === this.cues.length - 1) {
          chosen = c;
          u = clamp((t - c.t0) / Math.max(1e-4, c.t1 - c.t0), 0, 1);
          break;
        }
      }
      const s = smoothstep(0, 1, u);
      x = chosen.x0 + (chosen.x1 - chosen.x0) * s;
      y = chosen.y0 + (chosen.y1 - chosen.y0) * s;
      z = chosen.z0 + (chosen.z1 - chosen.z0) * s;
      driftScale = chosen.driftScale ?? 1.0;
    }

    // Subtle deterministic handheld Steadicam drift + RMS thunder_sfx shake (zeroed during impact freeze)
    let shakeX = 0;
    let shakeY = 0;
    if (!freezeImpact) {
      shakeX = Math.sin(t * 0.9 * driftScale) * 0.032 * driftScale + Math.sin(t * 28.0) * thunderRms * 0.24;
      shakeY = Math.cos(t * 0.72 * driftScale) * 0.022 * driftScale + Math.cos(t * 33.0) * thunderRms * 0.18;
    }

    this.camera.position.set(x + shakeX, y + shakeY, z);
    this.camera.lookAt(x + shakeX * 0.4, y + shakeY * 0.4, 0);

    // Peak lightning/thunder RMS spikes silhouette uRimStrength only on major flashes
    const rimStrengthSpike = freezeImpact ? 1.65 : thunderRms > 0.55 ? 1.4 : 0.0;
    return { rimStrengthSpike };
  }
}
