import * as THREE from 'three';
import { type ExpressionId, type MouthViseme, PAPER_COLORS } from './paperKinematics';

export type FaceSpecies = 'human' | 'bird' | 'dog' | 'cobra' | 'tortoise';

export interface FaceDrawParams {
  species: FaceSpecies;
  expression: ExpressionId;
  blinkAmt: number; // 0 = open, 1 = closed
  gazeX: number; // -1..1
  gazeY: number; // -1..1
  visemeOverride?: MouthViseme | null;
}

/**
 * Renders crisp hand-drawn ink artwork onto Dot 1's cream cardstock face disc
 * matching the Expression & Viseme Atlas in the Rainbow Paper Layers visual bible.
 * Dirty-checks parameters so software WebGL never re-uploads identical frames.
 */
export class FaceDiscRenderer {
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

    // Warm cream cardstock face base
    ctx.clearRect(0, 0, s, s);
    ctx.fillStyle = PAPER_COLORS.cream;
    ctx.fillRect(0, 0, s, s);

    // Subtle warm radial paper depth around perimeter
    const edgeGrad = ctx.createRadialGradient(cx, cy - s * 0.04, s * 0.22, cx, cy, s * 0.52);
    edgeGrad.addColorStop(0, 'rgba(255, 250, 238, 0.22)');
    edgeGrad.addColorStop(0.76, 'rgba(232, 214, 186, 0.08)');
    edgeGrad.addColorStop(1, 'rgba(182, 158, 128, 0.28)');
    ctx.fillStyle = edgeGrad;
    ctx.fillRect(0, 0, s, s);

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const effectiveExpr: ExpressionId = qBlink > 0.62 ? 'blink' : p.expression;
    const gx = qGx * s * 0.024;
    const gy = -qGy * s * 0.022;

    if (p.species === 'bird') {
      this._drawBirdFace(cx, cy, s, effectiveExpr, gx, gy);
    } else if (p.species === 'dog') {
      this._drawDogFace(cx, cy, s, effectiveExpr, gx, gy, p.visemeOverride);
    } else if (p.species === 'cobra') {
      this._drawCobraFace(cx, cy, s, effectiveExpr, gx, gy);
    } else if (p.species === 'tortoise') {
      this._drawTortoiseFace(cx, cy, s, effectiveExpr, gx, gy);
    } else {
      this._drawHumanFace(cx, cy, s, effectiveExpr, gx, gy, p.visemeOverride);
    }

    this.texture.needsUpdate = true;
  }

  private _drawHumanFace(
    cx: number,
    cy: number,
    s: number,
    expr: ExpressionId,
    gx: number,
    gy: number,
    visemeOverride?: MouthViseme | null
  ): void {
    const ctx = this.ctx;

    // Gentle storybook hair fringe at top of cream disc
    ctx.fillStyle = '#533A2E';
    ctx.beginPath();
    ctx.arc(cx, cy - s * 0.06, s * 0.43, Math.PI * 1.12, Math.PI * 1.88, false);
    ctx.quadraticCurveTo(cx + s * 0.16, cy - s * 0.20, cx + s * 0.02, cy - s * 0.30);
    ctx.quadraticCurveTo(cx - s * 0.12, cy - s * 0.18, cx - s * 0.38, cy - s * 0.26);
    ctx.closePath();
    ctx.fill();

    // Rosy cheek blushes
    ctx.fillStyle = 'rgba(232, 132, 114, 0.34)';
    ctx.beginPath();
    ctx.ellipse(cx - s * 0.20, cy + s * 0.075, s * 0.068, s * 0.042, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + s * 0.20, cy + s * 0.075, s * 0.068, s * 0.042, 0, 0, Math.PI * 2);
    ctx.fill();

    // Eyes
    const eyeY = cy - s * 0.025;
    const eyeX = s * 0.145;
    const lookX = expr === 'curious' ? s * 0.022 : gx;
    const lookY = expr === 'curious' ? -s * 0.008 : gy;

    ctx.strokeStyle = PAPER_COLORS.ink;
    ctx.fillStyle = PAPER_COLORS.ink;

    for (const side of [-1, 1]) {
      const ex = cx + side * eyeX;

      if (expr === 'blink') {
        ctx.lineWidth = s * 0.022;
        ctx.beginPath();
        ctx.arc(ex, eyeY + s * 0.012, s * 0.052, Math.PI * 0.15, Math.PI * 0.85, false);
        ctx.stroke();
      } else if (expr === 'laugh' || expr === 'shout') {
        ctx.lineWidth = s * 0.024;
        ctx.beginPath();
        ctx.arc(ex, eyeY + s * 0.036, s * 0.056, Math.PI * 1.15, Math.PI * 1.85, false);
        ctx.stroke();
      } else {
        // White sclera dot for lively storybook look
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.ellipse(ex, eyeY, s * 0.056, expr === 'viseme_o' ? s * 0.066 : s * 0.058, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = s * 0.012;
        ctx.stroke();

        // Dark ink pupil tracking gaze
        ctx.fillStyle = PAPER_COLORS.ink;
        ctx.beginPath();
        ctx.arc(ex + lookX, eyeY + lookY, expr === 'viseme_o' ? s * 0.030 : s * 0.036, 0, Math.PI * 2);
        ctx.fill();

        // Crisp paper highlight glint
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(ex + lookX - s * 0.013, eyeY + lookY - s * 0.014, s * 0.012, 0, Math.PI * 2);
        ctx.fill();
      }

      // Eyebrows
      ctx.strokeStyle = '#3E2B22';
      ctx.lineWidth = s * 0.018;
      ctx.beginPath();
      if (expr === 'sprint') {
        ctx.moveTo(ex - side * s * 0.052, eyeY - s * 0.105);
        ctx.lineTo(ex + side * s * 0.052, eyeY - s * 0.072);
      } else if (expr === 'viseme_o') {
        ctx.arc(ex, eyeY - s * 0.088, s * 0.055, Math.PI * 1.18, Math.PI * 1.82, false);
      } else if (expr === 'curious') {
        const lift = side === 1 ? -s * 0.025 : 0.008 * s;
        ctx.arc(ex, eyeY - s * 0.065 + lift, s * 0.052, Math.PI * 1.18, Math.PI * 1.82, false);
      } else {
        ctx.arc(ex, eyeY - s * 0.068, s * 0.052, Math.PI * 1.2, Math.PI * 1.8, false);
      }
      ctx.stroke();
    }

    // Small button nose stroke
    ctx.strokeStyle = 'rgba(43, 37, 35, 0.55)';
    ctx.lineWidth = s * 0.012;
    ctx.beginPath();
    ctx.arc(cx, cy + s * 0.058, s * 0.016, Math.PI * 0.15, Math.PI * 0.85, false);
    ctx.stroke();

    // Mouth / Viseme renderer
    const mouthY = cy + s * 0.165;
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

    ctx.strokeStyle = PAPER_COLORS.ink;
    ctx.lineWidth = s * 0.018;

    if (viseme === 'o') {
      ctx.fillStyle = '#8F3631';
      ctx.beginPath();
      ctx.ellipse(cx, mouthY + s * 0.012, s * 0.048, s * 0.062, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (viseme === 'ah') {
      ctx.fillStyle = '#8F3631';
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.088, mouthY - s * 0.022);
      ctx.quadraticCurveTo(cx, mouthY - s * 0.035, cx + s * 0.088, mouthY - s * 0.022);
      ctx.quadraticCurveTo(cx + s * 0.072, mouthY + s * 0.095, cx, mouthY + s * 0.095);
      ctx.quadraticCurveTo(cx - s * 0.072, mouthY + s * 0.095, cx - s * 0.088, mouthY - s * 0.022);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#E87E74';
      ctx.beginPath();
      ctx.ellipse(cx, mouthY + s * 0.062, s * 0.044, s * 0.026, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (viseme === 'shout') {
      ctx.fillStyle = '#8F3631';
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.125, mouthY - s * 0.035);
      ctx.quadraticCurveTo(cx, mouthY - s * 0.05, cx + s * 0.125, mouthY - s * 0.035);
      ctx.quadraticCurveTo(cx + s * 0.11, mouthY + s * 0.12, cx, mouthY + s * 0.12);
      ctx.quadraticCurveTo(cx - s * 0.11, mouthY + s * 0.12, cx - s * 0.125, mouthY - s * 0.035);
      ctx.closePath();
      ctx.fill();
      // Upper teeth ribbon
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(cx - s * 0.085, mouthY - s * 0.032, s * 0.17, s * 0.028);
      // Warm tongue
      ctx.fillStyle = '#E87E74';
      ctx.beginPath();
      ctx.ellipse(cx, mouthY + s * 0.080, s * 0.062, s * 0.030, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (expr === 'sprint') {
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.082, mouthY + s * 0.008);
      ctx.quadraticCurveTo(cx, mouthY - s * 0.012, cx + s * 0.082, mouthY + s * 0.008);
      ctx.stroke();
    } else if (expr === 'curious') {
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.055, mouthY + s * 0.012);
      ctx.quadraticCurveTo(cx + s * 0.015, mouthY + s * 0.042, cx + s * 0.072, mouthY - s * 0.006);
      ctx.stroke();
    } else {
      // Friendly warm smile (neutral & blink)
      ctx.beginPath();
      ctx.arc(cx, mouthY - s * 0.045, s * 0.095, Math.PI * 0.18, Math.PI * 0.82, false);
      ctx.stroke();
    }
  }

  private _drawBirdFace(cx: number, cy: number, s: number, expr: ExpressionId, gx: number, gy: number): void {
    const ctx = this.ctx;
    // Soft cheek patch
    ctx.fillStyle = 'rgba(232, 132, 114, 0.30)';
    ctx.beginPath();
    ctx.ellipse(cx - s * 0.14, cy + s * 0.08, s * 0.075, s * 0.05, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + s * 0.14, cy + s * 0.08, s * 0.075, s * 0.05, 0, 0, Math.PI * 2);
    ctx.fill();

    // Expressive eyes
    ctx.strokeStyle = PAPER_COLORS.ink;
    for (const side of [-1, 1]) {
      const ex = cx + side * s * 0.135;
      if (expr === 'blink' || expr === 'laugh') {
        ctx.lineWidth = s * 0.024;
        ctx.beginPath();
        ctx.arc(ex, cy - s * 0.015, s * 0.052, Math.PI * 1.1, Math.PI * 1.9, false);
        ctx.stroke();
      } else {
        ctx.fillStyle = PAPER_COLORS.ink;
        ctx.beginPath();
        ctx.arc(ex + gx, cy - s * 0.04 + gy, s * 0.046, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(ex + gx - s * 0.015, cy - s * 0.055 + gy, s * 0.015, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Little coral-gold painted beak diamond in center
    ctx.fillStyle = PAPER_COLORS.gold;
    ctx.strokeStyle = PAPER_COLORS.ink;
    ctx.lineWidth = s * 0.014;
    ctx.beginPath();
    ctx.moveTo(cx, cy + s * 0.02);
    ctx.lineTo(cx + s * 0.075, cy + s * 0.09);
    ctx.lineTo(cx, cy + s * 0.165);
    ctx.lineTo(cx - s * 0.075, cy + s * 0.09);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  private _drawDogFace(
    cx: number,
    cy: number,
    s: number,
    expr: ExpressionId,
    gx: number,
    gy: number,
    visemeOverride?: MouthViseme | null
  ): void {
    const ctx = this.ctx;
    ctx.strokeStyle = PAPER_COLORS.ink;

    // Eyes
    for (const side of [-1, 1]) {
      const ex = cx + side * s * 0.145;
      if (expr === 'blink' || expr === 'laugh') {
        ctx.lineWidth = s * 0.024;
        ctx.beginPath();
        ctx.arc(ex, cy - s * 0.045, s * 0.052, Math.PI * 1.1, Math.PI * 1.9, false);
        ctx.stroke();
      } else {
        ctx.fillStyle = PAPER_COLORS.ink;
        ctx.beginPath();
        ctx.arc(ex + gx, cy - s * 0.065 + gy, s * 0.042, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(ex + gx - s * 0.014, cy - s * 0.08 + gy, s * 0.014, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Button snout
    ctx.fillStyle = '#3B2C26';
    ctx.beginPath();
    ctx.ellipse(cx, cy + s * 0.055, s * 0.068, s * 0.048, 0, 0, Math.PI * 2);
    ctx.fill();

    // Friendly dog muzzle smile or bark viseme
    const mouthOpen = visemeOverride === 'ah' || visemeOverride === 'shout' || expr === 'shout' || expr === 'laugh';
    ctx.lineWidth = s * 0.018;
    if (mouthOpen) {
      ctx.fillStyle = PAPER_COLORS.blush;
      ctx.beginPath();
      ctx.ellipse(cx, cy + s * 0.18, s * 0.065, s * 0.075, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(cx, cy + s * 0.102);
      ctx.lineTo(cx, cy + s * 0.145);
      ctx.moveTo(cx, cy + s * 0.145);
      ctx.quadraticCurveTo(cx - s * 0.06, cy + s * 0.19, cx - s * 0.10, cy + s * 0.13);
      ctx.moveTo(cx, cy + s * 0.145);
      ctx.quadraticCurveTo(cx + s * 0.06, cy + s * 0.19, cx + s * 0.10, cy + s * 0.13);
      ctx.stroke();
    }
  }

  private _drawCobraFace(cx: number, cy: number, s: number, expr: ExpressionId, gx: number, gy: number): void {
    const ctx = this.ctx;
    ctx.strokeStyle = PAPER_COLORS.ink;

    // Expressive angled serpent eyes
    for (const side of [-1, 1]) {
      const ex = cx + side * s * 0.145;
      if (expr === 'blink') {
        ctx.lineWidth = s * 0.022;
        ctx.beginPath();
        ctx.moveTo(ex - s * 0.05, cy - s * 0.04);
        ctx.lineTo(ex + s * 0.05, cy - s * 0.04);
        ctx.stroke();
      } else {
        ctx.fillStyle = PAPER_COLORS.gold;
        ctx.lineWidth = s * 0.014;
        ctx.beginPath();
        ctx.ellipse(ex, cy - s * 0.045, s * 0.055, s * 0.042, side * -0.18, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = PAPER_COLORS.ink;
        ctx.beginPath();
        ctx.ellipse(ex + gx * 0.7, cy - s * 0.045 + gy * 0.5, s * 0.018, s * 0.036, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Playful forked coral tongue peek when laughing/hissing
    if (expr === 'shout' || expr === 'viseme_ah' || expr === 'sprint' || expr === 'laugh') {
      ctx.strokeStyle = PAPER_COLORS.coral;
      ctx.lineWidth = s * 0.022;
      ctx.beginPath();
      ctx.moveTo(cx, cy + s * 0.11);
      ctx.lineTo(cx, cy + s * 0.24);
      ctx.lineTo(cx - s * 0.042, cy + s * 0.30);
      ctx.moveTo(cx, cy + s * 0.24);
      ctx.lineTo(cx + s * 0.042, cy + s * 0.30);
      ctx.stroke();
    }

    // Clean curve mouth
    ctx.strokeStyle = PAPER_COLORS.ink;
    ctx.lineWidth = s * 0.018;
    ctx.beginPath();
    ctx.arc(cx, cy + s * 0.04, s * 0.11, Math.PI * 0.22, Math.PI * 0.78, false);
    ctx.stroke();
  }

  private _drawTortoiseFace(cx: number, cy: number, s: number, expr: ExpressionId, gx: number, gy: number): void {
    const ctx = this.ctx;
    ctx.strokeStyle = PAPER_COLORS.ink;

    // Warm rosy cheeks
    ctx.fillStyle = 'rgba(232, 132, 114, 0.26)';
    ctx.beginPath();
    ctx.ellipse(cx - s * 0.18, cy + s * 0.06, s * 0.06, s * 0.04, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + s * 0.18, cy + s * 0.06, s * 0.06, s * 0.04, 0, 0, Math.PI * 2);
    ctx.fill();

    // Gentle sleepy eyes
    for (const side of [-1, 1]) {
      const ex = cx + side * s * 0.135;
      if (expr === 'blink' || expr === 'laugh') {
        ctx.lineWidth = s * 0.022;
        ctx.beginPath();
        ctx.arc(ex, cy - s * 0.02, s * 0.048, Math.PI * 1.15, Math.PI * 1.85, false);
        ctx.stroke();
      } else {
        ctx.fillStyle = PAPER_COLORS.ink;
        ctx.beginPath();
        ctx.arc(ex + gx * 0.6, cy - s * 0.045 + gy * 0.6, s * 0.036, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(ex + gx * 0.6 - s * 0.012, cy - s * 0.056 + gy * 0.6, s * 0.011, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Sweet calm smile
    ctx.lineWidth = s * 0.018;
    ctx.beginPath();
    ctx.arc(cx, cy + s * 0.01, s * 0.105, Math.PI * 0.2, Math.PI * 0.8, false);
    ctx.stroke();
  }

  dispose(): void {
    this.texture.dispose();
  }
}
