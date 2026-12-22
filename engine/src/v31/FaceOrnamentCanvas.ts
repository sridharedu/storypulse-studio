import * as THREE from 'three';
import { type FaceOrnamentSpec } from './schema';

export interface FaceChannelState {
  open_state: number; // 0 = closed blink, 1 = fully open
  aim_vec2: [number, number]; // [-1..1, -1..1]
  drive_rms: number; // 0..1 audio mouth aperture
  mood: 'neutral' | 'curious' | 'joy' | 'focus' | 'alert';
}

/**
 * Neutral-channel procedural face ornament canvas driven strictly by `FaceOrnamentSpec`
 * and v3.1 expression channels (`open_state`, `aim_vec2`, `drive_rms`).
 * Zero hardcoded species logic inside the actor runtime.
 */
export class FaceOrnamentCanvas {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  readonly texture: THREE.CanvasTexture;
  private readonly spec: FaceOrnamentSpec;
  private lastKey = '';

  constructor(spec: FaceOrnamentSpec, size = 512, maxAnisotropy = 4) {
    this.spec = spec;
    this.canvas = document.createElement('canvas');
    this.canvas.width = size;
    this.canvas.height = size;
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = Math.max(1, maxAnisotropy);
    this.render({ open_state: 1, aim_vec2: [0, 0], drive_rms: 0, mood: 'neutral' });
  }

  render(ch: FaceChannelState): void {
    const qOpen = Math.round(Math.max(0, Math.min(1, ch.open_state)) * 16) / 16;
    const qAx = Math.round(Math.max(-1, Math.min(1, ch.aim_vec2[0])) * 20) / 20;
    const qAy = Math.round(Math.max(-1, Math.min(1, ch.aim_vec2[1])) * 20) / 20;
    const qRms = Math.round(Math.max(0, Math.min(1, ch.drive_rms)) * 16) / 16;
    const key = `${qOpen}|${qAx}|${qAy}|${qRms}|${ch.mood}`;
    if (key === this.lastKey) return;
    this.lastKey = key;

    const { ctx, canvas, spec } = this;
    const s = canvas.width;
    const cx = s * 0.5;
    const cy = s * 0.5;
    const ink = spec.primary_ink ?? '#1D242B';
    const card = spec.card_hex ?? '#F4E8C9';
    const accent = spec.accent_hex ?? '#E85D4A';
    const cheek = spec.cheek_hex ?? '#E87664';

    ctx.clearRect(0, 0, s, s);
    ctx.fillStyle = card;
    ctx.fillRect(0, 0, s, s);

    // Subtle warm paper rim shading around outer perimeter (never draws forehead crescents!)
    const rim = ctx.createRadialGradient(cx, cy - s * 0.03, s * 0.28, cx, cy, s * 0.51);
    rim.addColorStop(0.0, 'rgba(255, 252, 240, 0.24)');
    rim.addColorStop(0.76, 'rgba(222, 200, 162, 0.06)');
    rim.addColorStop(1.0, 'rgba(138, 114, 82, 0.30)');
    ctx.fillStyle = rim;
    ctx.fillRect(0, 0, s, s);

    // Light cellulose speckles
    ctx.fillStyle = 'rgba(125, 102, 74, 0.07)';
    for (let i = 0; i < 40; i++) {
      ctx.fillRect(((i * 197 + 41) % 480) + 16, ((i * 313 + 73) % 480) + 16, 3, 2);
    }

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const gx = qAx * s * 0.044;
    const gy = -qAy * s * 0.036;
    const isBlink = qOpen < 0.22;
    const openScale = Math.max(0.14, qOpen);
    const kind = spec.kind;

    // Optional snout patch for canine style
    if (kind === 'canine') {
      ctx.fillStyle = 'rgba(255, 250, 236, 0.72)';
      ctx.beginPath();
      ctx.ellipse(cx, cy + s * 0.135, s * 0.21, s * 0.145, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Warm rosy cheek ovals (except serpent)
    if (kind !== 'serpent' && kind !== 'minimal') {
      ctx.fillStyle = cheek;
      ctx.globalAlpha = kind === 'canine' ? 0.32 : 0.40;
      ctx.beginPath();
      ctx.ellipse(cx - s * 0.24, cy + s * 0.075, s * 0.084, s * 0.052, 0, 0, Math.PI * 2);
      ctx.ellipse(cx + s * 0.24, cy + s * 0.075, s * 0.084, s * 0.052, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1.0;
    }

    // Eyes driven by open_state + aim_vec2
    const eyeY = cy - s * (kind === 'canine' ? 0.092 : 0.062);
    const eyeX = s * 0.175;
    const eyePositions = kind === 'cyclops' ? [0] : [-1, 1];

    for (const side of eyePositions) {
      const ex = cx + side * eyeX;
      ctx.strokeStyle = ink;
      ctx.fillStyle = ink;

      if (isBlink) {
        ctx.lineWidth = s * 0.032;
        ctx.beginPath();
        if (kind === 'serpent') {
          ctx.moveTo(ex - s * 0.068, eyeY);
          ctx.lineTo(ex + s * 0.068, eyeY);
        } else {
          ctx.arc(ex, eyeY + s * 0.012, s * 0.072, Math.PI * 0.14, Math.PI * 0.86, false);
        }
        ctx.stroke();
      } else if (ch.mood === 'joy') {
        ctx.lineWidth = s * 0.034;
        ctx.beginPath();
        ctx.arc(ex, eyeY + s * 0.04, s * 0.076, Math.PI * 1.14, Math.PI * 1.86, false);
        ctx.stroke();
      } else if (kind === 'serpent') {
        ctx.fillStyle = accent;
        ctx.lineWidth = s * 0.020;
        ctx.beginPath();
        ctx.ellipse(ex, eyeY, s * 0.075, s * 0.056 * openScale, side * -0.22, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = ink;
        ctx.beginPath();
        ctx.ellipse(ex + gx * 0.65, eyeY + gy * 0.55, s * 0.024, s * 0.046 * openScale, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const rx = s * (kind === 'cyclops' ? 0.095 : kind === 'canine' ? 0.056 : 0.064);
        const ry = s * (ch.mood === 'alert' ? 0.082 : kind === 'canine' ? 0.058 : 0.074) * openScale;
        ctx.fillStyle = ink;
        ctx.beginPath();
        ctx.ellipse(ex + gx * 0.8, eyeY + gy * 0.8, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        if (openScale > 0.35) {
          ctx.fillStyle = '#FFFDF7';
          ctx.beginPath();
          ctx.arc(
            ex + gx * 0.8 - rx * 0.34,
            eyeY + gy * 0.8 - ry * 0.34,
            rx * 0.30,
            0,
            Math.PI * 2
          );
          ctx.fill();
        }
      }

      // Expressive ink brows reacting to mood & gaze
      if (kind !== 'serpent' && kind !== 'avian' && kind !== 'minimal') {
        ctx.strokeStyle = ink;
        ctx.lineWidth = s * 0.026;
        if (kind === 'canine') {
          ctx.fillStyle = '#6A4738';
          ctx.beginPath();
          ctx.ellipse(ex, eyeY - s * 0.102, s * 0.044, s * 0.022, side * -0.14, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.beginPath();
          if (ch.mood === 'focus') {
            ctx.moveTo(ex - side * s * 0.074, eyeY - s * 0.148);
            ctx.lineTo(ex + side * s * 0.072, eyeY - s * 0.104);
          } else if (ch.mood === 'curious') {
            const lift = side === 1 ? -s * 0.036 : s * 0.008;
            ctx.arc(ex, eyeY - s * 0.095 + lift, s * 0.070, Math.PI * 1.16, Math.PI * 1.84, false);
          } else {
            ctx.arc(ex, eyeY - s * 0.096, s * 0.068, Math.PI * 1.18, Math.PI * 1.82, false);
          }
          ctx.stroke();
        }
      }
    }

    // Center ornament / mouth driven by drive_rms
    const mouthY = cy + s * 0.168;
    ctx.strokeStyle = ink;
    ctx.lineWidth = s * 0.028;

    if (kind === 'avian') {
      ctx.fillStyle = accent;
      ctx.lineWidth = s * 0.020;
      ctx.beginPath();
      ctx.moveTo(cx, cy + s * 0.025);
      ctx.lineTo(cx + s * 0.095, cy + s * 0.105);
      ctx.lineTo(cx, cy + s * (0.18 + qRms * 0.05));
      ctx.lineTo(cx - s * 0.095, cy + s * 0.105);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (kind === 'canine') {
      ctx.fillStyle = ink;
      ctx.beginPath();
      ctx.ellipse(cx, cy + s * 0.052, s * 0.092, s * 0.064, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.beginPath();
      ctx.ellipse(cx - s * 0.026, cy + s * 0.032, s * 0.026, s * 0.014, -0.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(cx, cy + s * 0.112);
      ctx.lineTo(cx, cy + s * 0.165);
      ctx.quadraticCurveTo(cx - s * 0.075, cy + s * 0.22, cx - s * 0.135, cy + s * 0.145);
      ctx.moveTo(cx, cy + s * 0.165);
      ctx.quadraticCurveTo(cx + s * 0.075, cy + s * 0.22, cx + s * 0.135, cy + s * 0.145);
      ctx.stroke();

      if (qRms > 0.35 || ch.mood === 'joy') {
        ctx.fillStyle = accent;
        ctx.beginPath();
        ctx.ellipse(cx, cy + s * 0.235, s * 0.062, s * (0.055 + qRms * 0.04), 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    } else if (kind === 'serpent') {
      if (qRms > 0.25 || ch.mood === 'alert' || ch.mood === 'joy') {
        ctx.strokeStyle = '#E85D4A';
        ctx.lineWidth = s * 0.026;
        ctx.beginPath();
        ctx.moveTo(cx, cy + s * 0.12);
        ctx.lineTo(cx, cy + s * (0.26 + qRms * 0.06));
        ctx.lineTo(cx - s * 0.052, cy + s * 0.34);
        ctx.moveTo(cx, cy + s * (0.26 + qRms * 0.06));
        ctx.lineTo(cx + s * 0.052, cy + s * 0.34);
        ctx.stroke();
      }
      ctx.strokeStyle = ink;
      ctx.beginPath();
      ctx.arc(cx, cy + s * 0.03, s * 0.14, Math.PI * 0.20, Math.PI * 0.80, false);
      ctx.stroke();
    } else {
      // Universal 4-viseme mouth driven by drive_rms (closed -> o -> e -> ah)
      if (qRms >= 0.65 || ch.mood === 'joy') {
        ctx.fillStyle = '#872F2A';
        ctx.beginPath();
        ctx.moveTo(cx - s * 0.135, mouthY - s * 0.036);
        ctx.quadraticCurveTo(cx, mouthY - s * 0.056, cx + s * 0.135, mouthY - s * 0.036);
        ctx.quadraticCurveTo(cx + s * 0.115, mouthY + s * 0.122, cx, mouthY + s * 0.122);
        ctx.quadraticCurveTo(cx - s * 0.115, mouthY + s * 0.122, cx - s * 0.135, mouthY - s * 0.036);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#FFFDF7';
        ctx.fillRect(cx - s * 0.095, mouthY - s * 0.032, s * 0.19, s * 0.028);
        ctx.fillStyle = '#E8766A';
        ctx.beginPath();
        ctx.ellipse(cx, mouthY + s * 0.08, s * 0.068, s * 0.034, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (qRms >= 0.36) {
        ctx.fillStyle = '#872F2A';
        ctx.beginPath();
        ctx.roundRect(cx - s * 0.12, mouthY - s * 0.032, s * 0.24, s * 0.074, s * 0.037);
        ctx.fill();
        ctx.fillStyle = '#FFFDF7';
        ctx.fillRect(cx - s * 0.095, mouthY - s * 0.022, s * 0.19, s * 0.024);
        ctx.stroke();
      } else if (qRms >= 0.14) {
        ctx.fillStyle = '#872F2A';
        ctx.beginPath();
        ctx.ellipse(cx, mouthY + s * 0.015, s * 0.064, s * 0.078, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (ch.mood === 'focus') {
        ctx.beginPath();
        ctx.moveTo(cx - s * 0.10, mouthY + s * 0.01);
        ctx.quadraticCurveTo(cx, mouthY - s * 0.02, cx + s * 0.10, mouthY + s * 0.01);
        ctx.stroke();
      } else if (ch.mood === 'curious') {
        ctx.beginPath();
        ctx.moveTo(cx - s * 0.07, mouthY + s * 0.018);
        ctx.quadraticCurveTo(cx + s * 0.02, mouthY + s * 0.05, cx + s * 0.09, mouthY - s * 0.012);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(cx, mouthY - s * 0.065, s * 0.132, Math.PI * 0.17, Math.PI * 0.83, false);
        ctx.stroke();
      }
    }

    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
  }
}
