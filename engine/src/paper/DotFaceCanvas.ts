import * as THREE from 'three';
import { type ExpressionId, type MouthViseme, PAPER_COLORS } from './paperKinematics';

export type FaceSpecies = 'human' | 'bird' | 'dog' | 'cobra' | 'tortoise';

export interface FaceDrawParams {
  species: FaceSpecies;
  expression: ExpressionId;
  blinkAmt: number; // 0 = open, 1 = closed (3-frame squash close)
  gazeX: number; // -1..1
  gazeY: number; // -1..1
  visemeOverride?: MouthViseme | null;
}

const INK = '#1D242B';
const CREAM_FACE = '#F4E8C9';

/**
 * Crisp, high-contrast hand-drawn charcoal-ink face renderer (`DotFaceCanvas`).
 * - Zero forehead crescent / bowl-cut artifacts.
 * - Bold ink eyes, expressive brows, rosy pastel-coral cheek ovals, and 4 crisp
 *   mouth visemes (`closed`, `o`, `e`, `ah`) scaled to fill ~65% of the warm
 *   cream center disc (`#f4e8c9`) for crystal-clear legibility even in wide shots.
 */
export class DotFaceCanvas {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  readonly texture: THREE.CanvasTexture;
  private lastKey = '';

  constructor(size = 512, maxAnisotropy = 4) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = size;
    this.canvas.height = size;
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = Math.max(1, maxAnisotropy);
    this.render({
      species: 'human',
      expression: 'neutral',
      blinkAmt: 0,
      gazeX: 0,
      gazeY: 0,
    });
  }

  render(p: FaceDrawParams): void {
    const qBlink = Math.round(p.blinkAmt * 12) / 12;
    const qGx = Math.round(p.gazeX * 16) / 16;
    const qGy = Math.round(p.gazeY * 16) / 16;
    const key = `${p.species}|${p.expression}|${qBlink}|${qGx}|${qGy}|${p.visemeOverride ?? ''}`;
    if (key === this.lastKey) return;
    this.lastKey = key;

    const { ctx, canvas } = this;
    const s = canvas.width;
    const cx = s * 0.5;
    const cy = s * 0.5;

    // Warm matte cream cardstock center disc (#f4e8c9)
    ctx.clearRect(0, 0, s, s);
    ctx.fillStyle = CREAM_FACE;
    ctx.fillRect(0, 0, s, s);

    // Subtle warm paper rim shading around outer 18% perimeter (never covers forehead!)
    const edgeGrad = ctx.createRadialGradient(cx, cy - s * 0.03, s * 0.28, cx, cy, s * 0.51);
    edgeGrad.addColorStop(0.0, 'rgba(255, 250, 236, 0.22)');
    edgeGrad.addColorStop(0.76, 'rgba(226, 206, 168, 0.06)');
    edgeGrad.addColorStop(1.0, 'rgba(148, 124, 92, 0.30)');
    ctx.fillStyle = edgeGrad;
    ctx.fillRect(0, 0, s, s);

    // Light deterministic paper fiber speckles on face card
    ctx.fillStyle = 'rgba(130, 108, 82, 0.07)';
    for (let i = 0; i < 42; i++) {
      const fx = ((i * 197 + 41) % 480) + 16;
      const fy = ((i * 313 + 73) % 480) + 16;
      ctx.fillRect(fx, fy, 3, 2);
    }

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const gx = qGx * s * 0.034;
    const gy = -qGy * s * 0.030;

    if (p.species === 'bird') {
      this._drawBirdFace(cx, cy, s, p.expression, qBlink, gx, gy);
    } else if (p.species === 'dog') {
      this._drawDogFace(cx, cy, s, p.expression, qBlink, gx, gy, p.visemeOverride);
    } else if (p.species === 'cobra') {
      this._drawCobraFace(cx, cy, s, p.expression, qBlink, gx, gy);
    } else if (p.species === 'tortoise') {
      this._drawTortoiseFace(cx, cy, s, p.expression, qBlink, gx, gy);
    } else {
      this._drawHumanFace(cx, cy, s, p.expression, qBlink, gx, gy, p.visemeOverride);
    }

    this.texture.needsUpdate = true;
  }

  private _drawHumanFace(
    cx: number,
    cy: number,
    s: number,
    expr: ExpressionId,
    blinkAmt: number,
    gx: number,
    gy: number,
    visemeOverride?: MouthViseme | null
  ): void {
    const ctx = this.ctx;
    const isBlink = expr === 'blink' || blinkAmt > 0.65;
    const squashOpen = expr === 'blink' ? 0.0 : Math.max(0.14, 1.0 - blinkAmt * 0.92);

    // Rosy pastel-coral cheek ovals (generous, warm, wide-shot readable)
    ctx.fillStyle = 'rgba(232, 118, 100, 0.42)';
    ctx.beginPath();
    ctx.ellipse(cx - s * 0.255, cy + s * 0.075, s * 0.088, s * 0.056, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + s * 0.255, cy + s * 0.075, s * 0.088, s * 0.056, 0, 0, Math.PI * 2);
    ctx.fill();

    // Bold eyes scaled cleanly to fill ~65% of the cream face disc
    const eyeY = cy - s * 0.065;
    const eyeX = s * 0.175;
    const lookX = expr === 'curious' ? s * 0.028 : gx;
    const lookY = expr === 'curious' ? -s * 0.012 : gy;

    ctx.strokeStyle = INK;
    ctx.fillStyle = INK;

    for (const side of [-1, 1]) {
      const ex = cx + side * eyeX;

      if (isBlink) {
        // Clean 3-frame squash-close gentle arc
        ctx.lineWidth = s * 0.032;
        ctx.beginPath();
        ctx.arc(ex, eyeY + s * 0.012, s * 0.072, Math.PI * 0.14, Math.PI * 0.86, false);
        ctx.stroke();
      } else if (expr === 'laugh') {
        // Joyful crescent-eye laugh arcs
        ctx.lineWidth = s * 0.034;
        ctx.beginPath();
        ctx.arc(ex, eyeY + s * 0.042, s * 0.078, Math.PI * 1.14, Math.PI * 1.86, false);
        ctx.stroke();
      } else {
        // Bold charcoal-ink eyes with crisp white glint (readable even in wide shots!)
        const rx = s * 0.064;
        const ry = (expr === 'viseme_o' || expr === 'shout' ? s * 0.082 : s * 0.074) * squashOpen;

        ctx.fillStyle = INK;
        ctx.beginPath();
        ctx.ellipse(ex + lookX * 0.7, eyeY + lookY * 0.7, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();

        // Crisp paper highlight glint
        if (squashOpen > 0.35) {
          ctx.fillStyle = '#FFFDF7';
          ctx.beginPath();
          ctx.arc(ex + lookX * 0.7 - s * 0.022, eyeY + lookY * 0.7 - s * 0.024 * squashOpen, s * 0.020, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Expressive charcoal-ink eyebrows (clear above eyes, ZERO forehead crescent!)
      ctx.strokeStyle = INK;
      ctx.lineWidth = s * 0.028;
      ctx.beginPath();
      if (expr === 'sprint') {
        // Determined crouch / sprint angled brows
        ctx.moveTo(ex - side * s * 0.076, eyeY - s * 0.148);
        ctx.lineTo(ex + side * s * 0.072, eyeY - s * 0.102);
      } else if (expr === 'viseme_o' || expr === 'shout') {
        ctx.arc(ex, eyeY - s * 0.105, s * 0.074, Math.PI * 1.16, Math.PI * 1.84, false);
      } else if (expr === 'curious') {
        const lift = side === 1 ? -s * 0.036 : s * 0.008;
        ctx.arc(ex, eyeY - s * 0.095 + lift, s * 0.070, Math.PI * 1.16, Math.PI * 1.84, false);
      } else if (expr === 'laugh') {
        ctx.arc(ex, eyeY - s * 0.095, s * 0.074, Math.PI * 1.14, Math.PI * 1.86, false);
      } else {
        ctx.arc(ex, eyeY - s * 0.095, s * 0.070, Math.PI * 1.18, Math.PI * 1.82, false);
      }
      ctx.stroke();
    }

    // Crisp mouth / 4 RMS-driven visemes (`closed`, `o`, `e`, `ah`, plus `shout`)
    const mouthY = cy + s * 0.168;
    let viseme: MouthViseme = 'closed';
    if (visemeOverride && visemeOverride !== 'closed') {
      viseme = visemeOverride;
    } else if (expr === 'viseme_o') {
      viseme = 'o';
    } else if (expr === 'viseme_ah') {
      viseme = 'ah';
    } else if (expr === 'shout' || expr === 'laugh') {
      viseme = 'shout';
    }

    ctx.strokeStyle = INK;
    ctx.lineWidth = s * 0.028;

    if (viseme === 'o') {
      ctx.fillStyle = '#872F2A';
      ctx.beginPath();
      ctx.ellipse(cx, mouthY + s * 0.015, s * 0.068, s * 0.082, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (viseme === 'e') {
      // Crisp wide 'E' viseme smile
      ctx.fillStyle = '#872F2A';
      ctx.beginPath();
      ctx.roundRect(cx - s * 0.125, mouthY - s * 0.032, s * 0.25, s * 0.076, s * 0.038);
      ctx.fill();
      ctx.fillStyle = '#FFFDF7';
      ctx.fillRect(cx - s * 0.098, mouthY - s * 0.022, s * 0.196, s * 0.026);
      ctx.stroke();
    } else if (viseme === 'ah') {
      ctx.fillStyle = '#872F2A';
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.122, mouthY - s * 0.034);
      ctx.quadraticCurveTo(cx, mouthY - s * 0.052, cx + s * 0.122, mouthY - s * 0.034);
      ctx.quadraticCurveTo(cx + s * 0.105, mouthY + s * 0.118, cx, mouthY + s * 0.118);
      ctx.quadraticCurveTo(cx - s * 0.105, mouthY + s * 0.118, cx - s * 0.122, mouthY - s * 0.034);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#E8766A';
      ctx.beginPath();
      ctx.ellipse(cx, mouthY + s * 0.074, s * 0.062, s * 0.034, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (viseme === 'shout') {
      ctx.fillStyle = '#872F2A';
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.155, mouthY - s * 0.044);
      ctx.quadraticCurveTo(cx, mouthY - s * 0.062, cx + s * 0.155, mouthY - s * 0.044);
      ctx.quadraticCurveTo(cx + s * 0.135, mouthY + s * 0.138, cx, mouthY + s * 0.138);
      ctx.quadraticCurveTo(cx - s * 0.135, mouthY + s * 0.138, cx - s * 0.155, mouthY - s * 0.044);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#FFFDF7';
      ctx.fillRect(cx - s * 0.108, mouthY - s * 0.038, s * 0.216, s * 0.034);
      ctx.fillStyle = '#E8766A';
      ctx.beginPath();
      ctx.ellipse(cx, mouthY + s * 0.092, s * 0.078, s * 0.038, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (expr === 'sprint') {
      // Focused determined mouth
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.105, mouthY + s * 0.010);
      ctx.quadraticCurveTo(cx, mouthY - s * 0.022, cx + s * 0.105, mouthY + s * 0.010);
      ctx.stroke();
    } else if (expr === 'curious') {
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.075, mouthY + s * 0.018);
      ctx.quadraticCurveTo(cx + s * 0.020, mouthY + s * 0.054, cx + s * 0.095, mouthY - s * 0.012);
      ctx.stroke();
    } else {
      // Warm bold smile
      ctx.beginPath();
      ctx.arc(cx, mouthY - s * 0.065, s * 0.135, Math.PI * 0.17, Math.PI * 0.83, false);
      ctx.stroke();
    }
  }

  private _drawBirdFace(
    cx: number,
    cy: number,
    s: number,
    expr: ExpressionId,
    blinkAmt: number,
    gx: number,
    gy: number
  ): void {
    const ctx = this.ctx;
    const isBlink = expr === 'blink' || blinkAmt > 0.65;

    ctx.fillStyle = 'rgba(232, 118, 100, 0.42)';
    ctx.beginPath();
    ctx.ellipse(cx - s * 0.20, cy + s * 0.09, s * 0.088, s * 0.058, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + s * 0.20, cy + s * 0.09, s * 0.088, s * 0.058, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = INK;
    for (const side of [-1, 1]) {
      const ex = cx + side * s * 0.165;
      if (isBlink || expr === 'laugh') {
        ctx.lineWidth = s * 0.032;
        ctx.beginPath();
        ctx.arc(ex, cy - s * 0.025, s * 0.068, Math.PI * 1.12, Math.PI * 1.88, false);
        ctx.stroke();
      } else {
        ctx.fillStyle = INK;
        ctx.beginPath();
        ctx.arc(ex + gx * 0.8, cy - s * 0.06 + gy * 0.8, s * 0.062, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFFDF7';
        ctx.beginPath();
        ctx.arc(ex + gx * 0.8 - s * 0.020, cy - s * 0.082 + gy * 0.8, s * 0.020, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Crisp little beak bridge highlight on front face (3D folded beak protrudes to side!)
    ctx.fillStyle = PAPER_COLORS.gold;
    ctx.strokeStyle = INK;
    ctx.lineWidth = s * 0.020;
    ctx.beginPath();
    ctx.moveTo(cx, cy + s * 0.025);
    ctx.lineTo(cx + s * 0.095, cy + s * 0.105);
    ctx.lineTo(cx, cy + s * 0.185);
    ctx.lineTo(cx - s * 0.095, cy + s * 0.105);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  private _drawDogFace(
    cx: number,
    cy: number,
    s: number,
    expr: ExpressionId,
    blinkAmt: number,
    gx: number,
    gy: number,
    visemeOverride?: MouthViseme | null
  ): void {
    const ctx = this.ctx;
    const isBlink = expr === 'blink' || blinkAmt > 0.65;
    ctx.strokeStyle = INK;

    // Warm dog snout patch for immediate silhouette readability
    ctx.fillStyle = 'rgba(255, 250, 236, 0.72)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + s * 0.135, s * 0.21, s * 0.145, 0, 0, Math.PI * 2);
    ctx.fill();

    // Rosy cheeks
    ctx.fillStyle = 'rgba(232, 118, 100, 0.34)';
    ctx.beginPath();
    ctx.ellipse(cx - s * 0.25, cy + s * 0.055, s * 0.068, s * 0.044, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + s * 0.25, cy + s * 0.055, s * 0.068, s * 0.044, 0, 0, Math.PI * 2);
    ctx.fill();

    // Friendly dog eyes + lively brows
    for (const side of [-1, 1]) {
      const ex = cx + side * s * 0.175;
      if (isBlink || expr === 'laugh') {
        ctx.lineWidth = s * 0.032;
        ctx.beginPath();
        ctx.arc(ex, cy - s * 0.075, s * 0.066, Math.PI * 1.12, Math.PI * 1.88, false);
        ctx.stroke();
      } else {
        ctx.fillStyle = INK;
        ctx.beginPath();
        ctx.arc(ex + gx * 0.8, cy - s * 0.095 + gy * 0.8, s * 0.056, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFFDF7';
        ctx.beginPath();
        ctx.arc(ex + gx * 0.8 - s * 0.018, cy - s * 0.114 + gy * 0.8, s * 0.018, 0, Math.PI * 2);
        ctx.fill();
      }
      // Friendly rounded dog eyebrow spot
      ctx.fillStyle = '#6A4738';
      ctx.beginPath();
      ctx.ellipse(ex, cy - s * 0.195, s * 0.045, s * 0.022, side * -0.14, 0, Math.PI * 2);
      ctx.fill();
    }

    // Bold dark button dog nose with specular dot
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.ellipse(cx, cy + s * 0.052, s * 0.092, s * 0.064, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.beginPath();
    ctx.ellipse(cx - s * 0.026, cy + s * 0.032, s * 0.026, s * 0.014, -0.2, 0, Math.PI * 2);
    ctx.fill();

    // Happy dog muzzle smile or panting tongue
    const mouthOpen =
      visemeOverride === 'ah' ||
      visemeOverride === 'shout' ||
      expr === 'shout' ||
      expr === 'laugh';
    ctx.lineWidth = s * 0.026;
    ctx.beginPath();
    ctx.moveTo(cx, cy + s * 0.112);
    ctx.lineTo(cx, cy + s * 0.165);
    ctx.moveTo(cx, cy + s * 0.165);
    ctx.quadraticCurveTo(cx - s * 0.075, cy + s * 0.22, cx - s * 0.135, cy + s * 0.145);
    ctx.moveTo(cx, cy + s * 0.165);
    ctx.quadraticCurveTo(cx + s * 0.075, cy + s * 0.22, cx + s * 0.135, cy + s * 0.145);
    ctx.stroke();

    if (mouthOpen) {
      ctx.fillStyle = '#E86E68';
      ctx.beginPath();
      ctx.ellipse(cx, cy + s * 0.235, s * 0.064, s * 0.076, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  private _drawCobraFace(
    cx: number,
    cy: number,
    s: number,
    expr: ExpressionId,
    blinkAmt: number,
    gx: number,
    gy: number
  ): void {
    const ctx = this.ctx;
    const isBlink = expr === 'blink' || blinkAmt > 0.65;
    ctx.strokeStyle = INK;

    for (const side of [-1, 1]) {
      const ex = cx + side * s * 0.175;
      if (isBlink) {
        ctx.lineWidth = s * 0.028;
        ctx.beginPath();
        ctx.moveTo(ex - s * 0.068, cy - s * 0.055);
        ctx.lineTo(ex + s * 0.068, cy - s * 0.055);
        ctx.stroke();
      } else {
        ctx.fillStyle = PAPER_COLORS.gold;
        ctx.lineWidth = s * 0.020;
        ctx.beginPath();
        ctx.ellipse(ex, cy - s * 0.06, s * 0.075, s * 0.056, side * -0.22, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = INK;
        ctx.beginPath();
        ctx.ellipse(ex + gx * 0.6, cy - s * 0.06 + gy * 0.5, s * 0.024, s * 0.048, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Playful forked coral tongue peek when hissing/flaring
    if (expr === 'shout' || expr === 'viseme_ah' || expr === 'sprint' || expr === 'laugh') {
      ctx.strokeStyle = PAPER_COLORS.coral;
      ctx.lineWidth = s * 0.028;
      ctx.beginPath();
      ctx.moveTo(cx, cy + s * 0.12);
      ctx.lineTo(cx, cy + s * 0.28);
      ctx.lineTo(cx - s * 0.055, cy + s * 0.35);
      ctx.moveTo(cx, cy + s * 0.28);
      ctx.lineTo(cx + s * 0.055, cy + s * 0.35);
      ctx.stroke();
    }

    ctx.strokeStyle = INK;
    ctx.lineWidth = s * 0.026;
    ctx.beginPath();
    ctx.arc(cx, cy + s * 0.03, s * 0.14, Math.PI * 0.20, Math.PI * 0.80, false);
    ctx.stroke();
  }

  private _drawTortoiseFace(
    cx: number,
    cy: number,
    s: number,
    expr: ExpressionId,
    blinkAmt: number,
    gx: number,
    gy: number
  ): void {
    const ctx = this.ctx;
    const isBlink = expr === 'blink' || blinkAmt > 0.65;
    ctx.strokeStyle = INK;

    ctx.fillStyle = 'rgba(232, 118, 100, 0.36)';
    ctx.beginPath();
    ctx.ellipse(cx - s * 0.22, cy + s * 0.07, s * 0.078, s * 0.050, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + s * 0.22, cy + s * 0.07, s * 0.078, s * 0.050, 0, 0, Math.PI * 2);
    ctx.fill();

    // Wise gentle tortoise eyes with warm upper eyelids
    for (const side of [-1, 1]) {
      const ex = cx + side * s * 0.165;
      if (isBlink || expr === 'laugh') {
        ctx.lineWidth = s * 0.030;
        ctx.beginPath();
        ctx.arc(ex, cy - s * 0.025, s * 0.064, Math.PI * 1.15, Math.PI * 1.85, false);
        ctx.stroke();
      } else {
        ctx.fillStyle = INK;
        ctx.beginPath();
        ctx.arc(ex + gx * 0.6, cy - s * 0.055 + gy * 0.6, s * 0.052, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFFDF7';
        ctx.beginPath();
        ctx.arc(ex + gx * 0.6 - s * 0.016, cy - s * 0.072 + gy * 0.6, s * 0.017, 0, Math.PI * 2);
        ctx.fill();

        // Wise relaxed brow arc
        ctx.lineWidth = s * 0.022;
        ctx.beginPath();
        ctx.arc(ex, cy - s * 0.115, s * 0.064, Math.PI * 1.15, Math.PI * 1.85, false);
        ctx.stroke();
      }
    }

    ctx.lineWidth = s * 0.028;
    ctx.beginPath();
    ctx.arc(cx, cy + s * 0.015, s * 0.135, Math.PI * 0.18, Math.PI * 0.82, false);
    ctx.stroke();
  }

  dispose(): void {
    this.texture.dispose();
  }
}

export { DotFaceCanvas as FaceDiscRenderer };
