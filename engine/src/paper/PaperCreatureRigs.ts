import * as THREE from 'three';
import type { ActionRegistry } from '../characters/ActionRegistry';
import { CardstockFactory, type CardstockStack } from './CardstockFactory';
import { DotFaceCanvas } from './DotFaceCanvas';
import {
  type ActionMode,
  type ExpressionId,
  PAPER_COLORS,
  clampNum,
  computeEyeLineGaze,
  evaluateCascadedExplodePulse,
  evaluateDeterministicBlink,
  evaluateFigure8FootArc,
  evaluateFivePhaseJump,
  evaluateLipSyncViseme,
  evaluateSaccadicGaze,
  evaluateStackFanYaw,
  sampleSyntheticSpeechRms,
} from './paperKinematics';

export interface CreatureEvalOptions {
  expression: ExpressionId;
  autoBlink: boolean;
  lipSyncDemo: boolean;
  explodedAmount: number;
  showMotionArcs: boolean;
  lookTarget?: { x: number; y: number } | null;
  pulseZEnabled?: boolean;
  manualExplode?: number | null;
  facingDir?: -1 | 1; // +1 faces right, -1 faces left
}

const _camPos = new THREE.Vector3();
const _upVec = new THREE.Vector3(0, 1, 0);
const _lookMat = new THREE.Matrix4();
const _tmpB = new THREE.Vector3();

function billboardStack(stack: CardstockStack, camera: THREE.Camera, roll = 0, explodedAmount = 0): void {
  camera.getWorldPosition(_camPos);
  stack.getWorldPosition(_tmpB);
  _lookMat.lookAt(_camPos, _tmpB, _upVec);
  stack.quaternion.setFromRotationMatrix(_lookMat);
  const fanYaw = evaluateStackFanYaw(explodedAmount);
  if (fanYaw > 0.002) {
    stack.rotateY(-fanYaw);
  }
  if (Math.abs(roll) > 1e-4) {
    stack.rotateZ(clampNum(roll, -0.35, 0.35));
  }
}

function buildMotionArcs(radiusX: number, centerY: number, colorHex = 0xf4e8c9): THREE.Group {
  const g = new THREE.Group();
  const mat = new THREE.LineDashedMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.52,
    dashSize: 0.055,
    gapSize: 0.045,
  });
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 28; i++) {
    const a = Math.PI * 0.1 + (Math.PI * 0.8 * i) / 28;
    pts.push(new THREE.Vector3(Math.cos(a) * radiusX, centerY + Math.sin(a) * (radiusX * 0.65), -0.15));
  }
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const line = new THREE.Line(geo, mat);
  line.computeLineDistances();
  g.add(line);
  return g;
}

/**
 * Dog / Quadruped (16 unmistakable disconnected cardstock dots):
 * - Raised quadruped torso at proper dog height (y = 0.75)
 * - 4 vertically separated legs: upper-knee disc + camera-facing oval lower-paw disc (NOT flat wheels!)
 * - Oversized Head disc with dog snout/nose ink face + 2 floating floppy ear discs
 * - High wagging 2-dot tail curving upward at the rear!
 */
export class PaperDogRig {
  readonly root = new THREE.Group();
  readonly faceRenderer: DotFaceCanvas;
  private readonly items: Array<{
    key: string;
    stack: CardstockStack;
    isHead?: boolean;
    isPaw?: boolean;
    isFar?: boolean;
  }> = [];
  private readonly headFaceMesh: THREE.Mesh;
  private readonly shadow: THREE.Mesh;
  private readonly pawShadows: THREE.Mesh[];
  private readonly motionArcs: THREE.Group;
  private readonly factory: CardstockFactory;

  constructor(_houndGltf: unknown, factory: CardstockFactory) {
    this.factory = factory;
    this.faceRenderer = new DotFaceCanvas(512, 4);

    const headBuilt = factory.buildRainbowHeadStack(0.245, this.faceRenderer.texture, 'dog_head');
    this.headFaceMesh = headBuilt.faceMesh;

    const specs: Array<{ key: string; stack: CardstockStack; isHead?: boolean; isPaw?: boolean; isFar?: boolean }> = [
      { key: 'head', stack: headBuilt.stack, isHead: true },
      // 2 distinct floating floppy ear discs flanking the head
      { key: 'earL', stack: factory.buildJointDot(0.105, PAPER_COLORS.coral, PAPER_COLORS.gold, true, 'dog_ear_l'), isFar: true },
      { key: 'earR', stack: factory.buildJointDot(0.112, PAPER_COLORS.coral, PAPER_COLORS.gold, false, 'dog_ear_r') },
      // Raised quadruped spine (y ≈ 0.75)
      { key: 'neck', stack: factory.buildJointDot(0.125, PAPER_COLORS.gold, PAPER_COLORS.coral, false, 'dog_neck') },
      { key: 'chest', stack: factory.buildTargetRingDot(0.165, PAPER_COLORS.coral, PAPER_COLORS.gold, PAPER_COLORS.green, false, false, 'dog_chest') },
      { key: 'hips', stack: factory.buildTargetRingDot(0.155, PAPER_COLORS.green, PAPER_COLORS.sky, PAPER_COLORS.violet, false, false, 'dog_hips') },
      // 4 legs split vertically into upper-knee + lower-paw disc pairs
      { key: 'frontKneeNear', stack: factory.buildJointDot(0.092, PAPER_COLORS.gold, PAPER_COLORS.green, false, 'dog_fkn') },
      { key: 'frontPawNear', stack: factory.buildTargetRingDot(0.102, PAPER_COLORS.coral, PAPER_COLORS.gold, PAPER_COLORS.sky, false, true, 'dog_fpn'), isPaw: true },
      { key: 'frontKneeFar', stack: factory.buildJointDot(0.088, PAPER_COLORS.gold, PAPER_COLORS.green, true, 'dog_fkf'), isFar: true },
      { key: 'frontPawFar', stack: factory.buildTargetRingDot(0.098, PAPER_COLORS.coral, PAPER_COLORS.gold, PAPER_COLORS.sky, true, true, 'dog_fpf'), isPaw: true, isFar: true },
      { key: 'rearKneeNear', stack: factory.buildJointDot(0.094, PAPER_COLORS.sky, PAPER_COLORS.violet, false, 'dog_rkn') },
      { key: 'rearPawNear', stack: factory.buildTargetRingDot(0.102, PAPER_COLORS.green, PAPER_COLORS.sky, PAPER_COLORS.violet, false, true, 'dog_rpn'), isPaw: true },
      { key: 'rearKneeFar', stack: factory.buildJointDot(0.090, PAPER_COLORS.sky, PAPER_COLORS.violet, true, 'dog_rkf'), isFar: true },
      { key: 'rearPawFar', stack: factory.buildTargetRingDot(0.098, PAPER_COLORS.green, PAPER_COLORS.sky, PAPER_COLORS.violet, true, true, 'dog_rpf'), isPaw: true, isFar: true },
      // High wagging 2-dot tail
      { key: 'tailBase', stack: factory.buildJointDot(0.086, PAPER_COLORS.violet, PAPER_COLORS.gold, false, 'dog_tail_0') },
      { key: 'tailTip', stack: factory.buildJointDot(0.072, PAPER_COLORS.coral, PAPER_COLORS.cream, false, 'dog_tail_1') },
    ];

    for (const s of specs) {
      this.items.push(s);
      this.root.add(s.stack);
    }

    this.shadow = factory.createContactShadowMesh(0.76, 0.52);
    this.shadow.position.set(0, 0.012, 0);
    this.root.add(this.shadow);

    this.pawShadows = [0, 1, 2, 3].map(() => {
      const m = factory.createContactShadowMesh(0.15, 0.44);
      m.position.y = 0.016;
      this.root.add(m);
      return m;
    });

    this.motionArcs = buildMotionArcs(0.85, 0.65, 0xf0b63a);
    this.motionArcs.visible = false;
    this.root.add(this.motionArcs);
  }

  getDotCount(): number {
    return this.items.length; // 16 dots
  }

  evaluateAt(t: number, action: ActionMode, camera: THREE.Camera, opts: CreatureEvalOptions): { jumpPhaseLabel: string | null } {
    const dir = opts.facingDir ?? 1; // +1 faces right, -1 faces left
    let yJump = 0;
    let shScale = 1.0;
    let jumpPhaseLabel: string | null = null;

    if (action === 'jump') {
      const u = (((t % 1.45) + 1.45) % 1.45) / 1.45;
      const j = evaluateFivePhaseJump(u, 0.85);
      yJump = j.yOffset;
      shScale = j.shadowScale;
      jumpPhaseLabel = `${j.phase}. ${j.phaseLabel}`;
    }

    const isMoving = action === 'walk' || action === 'run';
    const isRun = action === 'run';
    const omega = isRun ? Math.PI * 3.8 : Math.PI * 2.4;
    const strideX = isMoving ? (isRun ? 0.28 : 0.18) : 0;
    const liftY = isMoving ? (isRun ? 0.22 : 0.12) : 0;
    const torsoBob = isMoving ? Math.abs(Math.sin(t * omega)) * (isRun ? 0.09 : 0.04) : Math.sin(t * 2.4) * 0.018;

    // Diagonal quadruped trot/bound phases (FrontNear + RearFar move together!)
    const fNear = isMoving ? evaluateFigure8FootArc(t * omega, strideX, liftY) : { x: 0, y: 0, pitch: 0 };
    const fFar = isMoving ? evaluateFigure8FootArc(t * omega + Math.PI, strideX, liftY) : { x: 0, y: 0, pitch: 0 };
    const rNear = isMoving ? evaluateFigure8FootArc(t * omega + Math.PI * 0.92, strideX, liftY) : { x: 0, y: 0, pitch: 0 };
    const rFar = isMoving ? evaluateFigure8FootArc(t * omega - Math.PI * 0.08, strideX, liftY) : { x: 0, y: 0, pitch: 0 };

    // Energetic high wagging tail
    const wagFreq = opts.expression === 'laugh' || action === 'run' ? 11.5 : 6.2;
    const wag = Math.sin(t * wagFreq);
    const earFlop = Math.sin(t * (isMoving ? omega : 3.2)) * (isMoving ? 0.06 : 0.025);

    const torsoY = 0.75 + torsoBob + yJump;
    const headY = torsoY + 0.36 + Math.sin(t * 2.6) * 0.02;

    const coords: Record<string, { x: number; y: number; z: number; pitch: number }> = {
      head: { x: dir * 0.56, y: headY, z: 0.09, pitch: opts.expression === 'curious' ? dir * 0.10 : wag * 0.04 },
      // Unmistakable floppy ear discs perched on upper crown/sides of head
      earL: { x: dir * 0.34, y: headY + 0.18 - earFlop, z: -0.02, pitch: -0.26 },
      earR: { x: dir * 0.75, y: headY + 0.14 + earFlop, z: 0.04, pitch: 0.28 },
      neck: { x: dir * 0.36, y: torsoY + 0.16, z: 0.04, pitch: 0 },
      chest: { x: dir * 0.16, y: torsoY + 0.02, z: 0.03, pitch: 0 },
      hips: { x: -dir * 0.22, y: torsoY, z: 0.02, pitch: 0 },

      // Front Near Leg (vertical knee + paw)
      frontKneeNear: { x: dir * 0.34 + dir * fNear.x * 0.55, y: 0.42 + fNear.y * 0.5 + yJump, z: 0.15, pitch: 0 },
      frontPawNear: { x: dir * 0.36 + dir * fNear.x, y: 0.115 + fNear.y + yJump, z: 0.16, pitch: dir * fNear.pitch },
      // Front Far Leg
      frontKneeFar: { x: dir * 0.24 + dir * fFar.x * 0.55, y: 0.42 + fFar.y * 0.5 + yJump, z: -0.14, pitch: 0 },
      frontPawFar: { x: dir * 0.26 + dir * fFar.x, y: 0.115 + fFar.y + yJump, z: -0.15, pitch: dir * fFar.pitch },
      // Rear Near Leg
      rearKneeNear: { x: -dir * 0.30 + dir * rNear.x * 0.55, y: 0.42 + rNear.y * 0.5 + yJump, z: 0.15, pitch: 0 },
      rearPawNear: { x: -dir * 0.32 + dir * rNear.x, y: 0.115 + rNear.y + yJump, z: 0.16, pitch: dir * rNear.pitch },
      // Rear Far Leg
      rearKneeFar: { x: -dir * 0.40 + dir * rFar.x * 0.55, y: 0.42 + rFar.y * 0.5 + yJump, z: -0.14, pitch: 0 },
      rearPawFar: { x: -dir * 0.42 + dir * rFar.x, y: 0.115 + rFar.y + yJump, z: -0.15, pitch: dir * rFar.pitch },

      // High wagging 2-dot tail curving proudly upward!
      tailBase: { x: -dir * 0.48 + wag * 0.05, y: torsoY + 0.18 + Math.abs(wag) * 0.04, z: -0.02, pitch: 0 },
      tailTip: { x: -dir * 0.62 + wag * 0.14, y: torsoY + 0.36 + Math.abs(wag) * 0.06, z: -0.04, pitch: 0 },
    };

    const pulseEnabled = opts.pulseZEnabled ?? true;
    const manualOverride = opts.manualExplode ?? null;

    let pawIdx = 0;
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      const c = coords[it.key];
      it.stack.position.set(c.x, c.y, c.z);

      const dotExplode = evaluateCascadedExplodePulse(
        opts.explodedAmount,
        t,
        i,
        this.items.length,
        pulseEnabled,
        manualOverride
      );
      billboardStack(it.stack, camera, c.pitch, dotExplode);

      if (it.isPaw) {
        // Thick, camera-facing rainbow oval paws (NEVER flat skateboard wheels!)
        it.stack.scale.set(1.10, 0.86, 1.0);
        if (pawIdx < 4) {
          const ps = this.pawShadows[pawIdx++];
          const h = Math.max(0, c.y - 0.115);
          const sc = Math.max(0.35, 1.0 - h * 0.55);
          ps.position.set(c.x, 0.016, c.z);
          ps.scale.set(sc, 1, sc * 0.82);
          (ps.material as THREE.MeshBasicMaterial).opacity = 0.46 * sc;
        }
      } else if (it.key === 'earL' || it.key === 'earR') {
        // Vertical floppy ear oval silhouette
        it.stack.scale.set(0.76, 1.24, 1.0);
      } else {
        it.stack.scale.setScalar(1.0);
      }

      this.factory.applyDimming(it.stack, it.isFar ? 0.82 : 1.0);
      this.factory.applyExplosion(it.stack, dotExplode, it.isHead ? this.headFaceMesh : undefined);
      this.factory.applyRimSheen(it.stack, opts.expression === 'laugh' ? 0.07 : 0, '#FFE3A8');
    }

    this.shadow.visible = this.root.position.y <= 0.25;
    this.shadow.scale.set(shScale, 1, shScale * 0.72);

    const headWorldX = this.root.position.x + coords.head.x * this.root.scale.x;
    const headWorldY = this.root.position.y + coords.head.y * this.root.scale.y;
    const saccade = evaluateSaccadicGaze(t, 53);
    const eyeLine = opts.lookTarget
      ? computeEyeLineGaze(headWorldX, headWorldY, opts.lookTarget.x, opts.lookTarget.y, 0.92)
      : saccade;
    const blink = opts.autoBlink ? evaluateDeterministicBlink(t, 41) : 0;
    const viseme = opts.lipSyncDemo ? evaluateLipSyncViseme(sampleSyntheticSpeechRms(t)) : null;

    this.faceRenderer.render({
      species: 'dog',
      expression: opts.expression,
      blinkAmt: blink,
      gazeX: opts.lookTarget ? eyeLine.x + saccade.x * 0.12 : saccade.x,
      gazeY: opts.lookTarget ? eyeLine.y + saccade.y * 0.10 : saccade.y,
      visemeOverride: viseme,
    });

    this.motionArcs.visible = opts.showMotionArcs;
    return { jumpPhaseLabel };
  }

  dispose(): void {
    this.faceRenderer.dispose();
  }
}

/**
 * King Cobra (15 disconnected tapering spine/coil/hood dots):
 * - Crisp, symmetrical flared rainbow hood discs behind head
 * - Clean, intentional tapering S-curve coil from neck down to tail tip on the ground
 *   (ZERO chaotic spilled-confetti pile!)
 */
export class PaperCobraRig {
  readonly root = new THREE.Group();
  readonly faceRenderer: DotFaceCanvas;
  private readonly spineStacks: CardstockStack[] = [];
  private readonly headStack: CardstockStack;
  private readonly headFaceMesh: THREE.Mesh;
  private readonly hoodL: CardstockStack;
  private readonly hoodR: CardstockStack;
  private readonly shadow: THREE.Mesh;
  private readonly motionArcs: THREE.Group;
  private readonly factory: CardstockFactory;

  constructor(_cobraGltf: unknown, factory: CardstockFactory) {
    this.factory = factory;
    this.faceRenderer = new DotFaceCanvas(512, 4);

    // 1. Oversized Cobra Head (Dot 1)
    const headBuilt = factory.buildRainbowHeadStack(0.22, this.faceRenderer.texture, 'cobra_head');
    this.headStack = headBuilt.stack;
    this.headFaceMesh = headBuilt.faceMesh;
    this.root.add(this.headStack);

    // 2-3. Symmetrical Flared Rainbow Hood Discs (Dots 2 & 3)
    this.hoodL = factory.buildTargetRingDot(0.215, PAPER_COLORS.coral, PAPER_COLORS.gold, PAPER_COLORS.green, false, false, 'cobra_hood_l');
    this.hoodR = factory.buildTargetRingDot(0.215, PAPER_COLORS.coral, PAPER_COLORS.gold, PAPER_COLORS.green, false, false, 'cobra_hood_r');
    this.root.add(this.hoodL, this.hoodR);

    // 4-15. 12 Smoothly Tapering S-Curve Spine/Coil Discs (neck -> coiled tail tip)
    const palette = [
      PAPER_COLORS.coral,
      PAPER_COLORS.gold,
      PAPER_COLORS.green,
      PAPER_COLORS.sky,
      PAPER_COLORS.violet,
    ];
    for (let i = 0; i < 12; i++) {
      const u = i / 11; // 0 = upper neck just below head, 1 = tail tip
      const r = 0.132 - u * 0.074; // Smooth taper: 0.132 -> 0.058
      const c1 = palette[i % palette.length];
      const c2 = palette[(i + 2) % palette.length];
      const stack = factory.buildJointDot(r, c1, c2, false, `cobra_spine_${i}`);
      this.spineStacks.push(stack);
      this.root.add(stack);
    }

    this.shadow = factory.createContactShadowMesh(0.74, 0.54);
    this.shadow.position.set(0, 0.012, 0);
    this.root.add(this.shadow);

    this.motionArcs = buildMotionArcs(0.75, 0.65, 0xe85d4a);
    this.motionArcs.visible = false;
    this.root.add(this.motionArcs);
  }

  getDotCount(): number {
    return 1 + 2 + this.spineStacks.length; // 15 dots
  }

  evaluateAt(t: number, action: ActionMode, camera: THREE.Camera, opts: CreatureEvalOptions): { jumpPhaseLabel: string | null } {
    const dir = opts.facingDir ?? -1; // -1 faces left toward Human, +1 faces right
    let jumpPhaseLabel: string | null = null;
    let strikeThrust = 0;

    if (action === 'jump') {
      const u = (((t % 1.4) + 1.4) % 1.4) / 1.4;
      const j = evaluateFivePhaseJump(u, 0.4);
      jumpPhaseLabel = `${j.phase}. ${j.phaseLabel}`;
      strikeThrust = Math.sin(u * Math.PI) * 0.28;
    }

    const pulseEnabled = opts.pulseZEnabled ?? true;
    const manualOverride = opts.manualExplode ?? null;
    const isFlaring = action === 'run' || action === 'jump';
    const swayFreq = isFlaring ? 4.8 : action === 'walk' ? 3.2 : 1.9;
    const swayAmp = isFlaring ? 0.11 : action === 'walk' ? 0.12 : 0.05;
    const headSway = Math.sin(t * swayFreq) * swayAmp;

    // Raised Cobra Head position
    const headX = dir * (0.14 + strikeThrust) + headSway;
    const headY = (isFlaring ? 1.34 : 1.24) + Math.cos(t * swayFreq * 0.5) * 0.04;
    const headZ = 0.14;

    const totalDots = this.getDotCount();
    const headExplode = evaluateCascadedExplodePulse(opts.explodedAmount, t, 0, totalDots, pulseEnabled, manualOverride);
    this.headStack.position.set(headX, headY, headZ);
    billboardStack(this.headStack, camera, headSway * 0.55, headExplode);
    this.factory.applyDimming(this.headStack, 1.0);
    this.factory.applyExplosion(this.headStack, headExplode, this.headFaceMesh);
    this.factory.applyRimSheen(this.headStack, isFlaring ? 0.09 : 0, '#FFB399');

    // Symmetrical Flared Rainbow Hood Discs framing the head cleanly behind
    const hoodFlare = isFlaring ? 1.24 + Math.sin(t * 6.0) * 0.04 : 1.06;
    const hoodExplode = evaluateCascadedExplodePulse(opts.explodedAmount, t, 1, totalDots, pulseEnabled, manualOverride);

    this.hoodL.position.set(headX - 0.23 * hoodFlare, headY - 0.05, headZ - 0.14);
    billboardStack(this.hoodL, camera, 0.16 + headSway * 0.4, hoodExplode);
    this.hoodL.scale.set(1.06 * hoodFlare, 1.38 * hoodFlare, 1.0);
    this.factory.applyDimming(this.hoodL, 0.92);
    this.factory.applyExplosion(this.hoodL, hoodExplode);

    this.hoodR.position.set(headX + 0.23 * hoodFlare, headY - 0.05, headZ - 0.14);
    billboardStack(this.hoodR, camera, -0.16 + headSway * 0.4, hoodExplode);
    this.hoodR.scale.set(1.06 * hoodFlare, 1.38 * hoodFlare, 1.0);
    this.factory.applyDimming(this.hoodR, 0.92);
    this.factory.applyExplosion(this.hoodR, hoodExplode);

    // 12 Spine/Coil Discs arranged along a crisp, intentional S-curve coil (NO spilled confetti!)
    // Upper 5 segments form an elegant vertical S-neck; lower 7 form a neat ground spiral coil.
    const slitherPhase = action === 'walk' || action === 'run' ? t * 4.5 : t * 1.6;
    for (let i = 0; i < this.spineStacks.length; i++) {
      const stack = this.spineStacks[i];
      const u = (i + 1) / 12; // 0.083 (neck) -> 1.0 (tail tip)
      let sx = 0;
      let sy = 0;
      let sz = 0;

      if (i < 5) {
        // Upright S-curve neck flowing smoothly from below head down to coil base
        const nu = (i + 1) / 5.5;
        sy = headY - 0.22 - nu * (headY - 0.36);
        const sCurve = Math.sin(nu * Math.PI * 1.15) * 0.24 * -dir;
        const wave = Math.sin(slitherPhase - nu * 2.4) * (action === 'walk' ? 0.06 : 0.03);
        sx = headX * (1 - nu * 0.55) + sCurve + wave;
        sz = 0.06 - nu * 0.08;
      } else {
        // Intentional, rhythmic horizontal S-coil resting cleanly on the ground (y = 0.28 -> 0.10)
        const cu = (i - 5) / 6; // 0..1 along coil
        const coilAngle = cu * Math.PI * 1.85;
        const coilRadX = 0.46 - cu * 0.10;
        sx = Math.cos(coilAngle) * coilRadX * -dir + Math.sin(slitherPhase - cu * 3.0) * 0.03;
        sy = 0.28 - cu * 0.17 + Math.sin(coilAngle) * 0.03;
        sz = Math.sin(coilAngle) * 0.18;
      }

      stack.position.set(sx, sy, sz);
      const dotExplode = evaluateCascadedExplodePulse(opts.explodedAmount, t, i + 3, totalDots, pulseEnabled, manualOverride);
      billboardStack(stack, camera, 0, dotExplode);
      const dim = sz < -0.05 ? 0.85 : 1.0 - u * 0.06;
      this.factory.applyDimming(stack, dim);
      this.factory.applyExplosion(stack, dotExplode);
      this.factory.applyRimSheen(stack, isFlaring ? 0.05 : 0, '#FFB399');
    }

    const headWorldX = this.root.position.x + headX * this.root.scale.x;
    const headWorldY = this.root.position.y + headY * this.root.scale.y;
    const saccade = evaluateSaccadicGaze(t, 71);
    const eyeLine = opts.lookTarget
      ? computeEyeLineGaze(headWorldX, headWorldY, opts.lookTarget.x, opts.lookTarget.y, 0.95)
      : saccade;
    const blink = opts.autoBlink ? evaluateDeterministicBlink(t, 59) : 0;
    this.faceRenderer.render({
      species: 'cobra',
      expression: isFlaring ? 'shout' : opts.expression,
      blinkAmt: blink,
      gazeX: opts.lookTarget ? eyeLine.x + saccade.x * 0.1 : saccade.x,
      gazeY: opts.lookTarget ? eyeLine.y + saccade.y * 0.1 : saccade.y,
    });
    this.motionArcs.visible = opts.showMotionArcs;
    return { jumpPhaseLabel };
  }

  dispose(): void {
    this.faceRenderer.dispose();
  }
}

/**
 * Procedural Bird (12 disconnected cardstock dots):
 * - Oversized Head disc with crisp 3D layered folded-paper triangular beak pointing in flight direction
 * - Swept sinusoidal feather-arc wings flapping in an elliptical figure-8 stroke (NEVER a rigid + cross!)
 * - Fanned tail disc + tucked aerial feet
 */
export class PaperBirdRig {
  readonly root = new THREE.Group();
  readonly faceRenderer: DotFaceCanvas;
  private readonly dots: Record<string, CardstockStack> = {};
  private readonly headFaceMesh: THREE.Mesh;
  private readonly foldedBeak: THREE.Group;
  private readonly shadow: THREE.Mesh;
  private readonly motionArcs: THREE.Group;
  private readonly factory: CardstockFactory;

  constructor(factory: CardstockFactory) {
    this.factory = factory;
    this.faceRenderer = new DotFaceCanvas(512, 4);

    const headBuilt = factory.buildRainbowHeadStack(0.225, this.faceRenderer.texture, 'bird_head');
    this.headFaceMesh = headBuilt.faceMesh;
    this.dots.head = headBuilt.stack;

    // Crisp 3D layered folded-paper triangular beak mounted cleanly on head rim!
    this.foldedBeak = factory.buildFoldedBeak(0.18);
    this.foldedBeak.position.set(0.20, -0.02, 0.08);
    this.dots.head.add(this.foldedBeak);

    this.dots.chest = factory.buildTargetRingDot(0.16, PAPER_COLORS.sky, PAPER_COLORS.gold, PAPER_COLORS.coral, false, false, 'bird_chest');
    this.dots.belly = factory.buildJointDot(0.132, PAPER_COLORS.green, PAPER_COLORS.cream, false, 'bird_belly');
    this.dots.tail = factory.buildTargetRingDot(0.138, PAPER_COLORS.violet, PAPER_COLORS.sky, PAPER_COLORS.coral, false, false, 'bird_tail');

    // 6 swept feather-arc wing dots (inner, mid, outer tips)
    this.dots.wingInL = factory.buildJointDot(0.118, PAPER_COLORS.coral, PAPER_COLORS.gold, true, 'bird_wing_in_l');
    this.dots.wingInR = factory.buildJointDot(0.122, PAPER_COLORS.coral, PAPER_COLORS.gold, false, 'bird_wing_in_r');
    this.dots.wingMidL = factory.buildJointDot(0.104, PAPER_COLORS.gold, PAPER_COLORS.green, true, 'bird_wing_mid_l');
    this.dots.wingMidR = factory.buildJointDot(0.108, PAPER_COLORS.gold, PAPER_COLORS.green, false, 'bird_wing_mid_r');
    this.dots.wingTipL = factory.buildTargetRingDot(0.098, PAPER_COLORS.sky, PAPER_COLORS.violet, PAPER_COLORS.gold, true, false, 'bird_tip_l');
    this.dots.wingTipR = factory.buildTargetRingDot(0.102, PAPER_COLORS.sky, PAPER_COLORS.violet, PAPER_COLORS.gold, false, false, 'bird_tip_r');

    // 2 small tucked avian feet
    this.dots.footL = factory.buildJointDot(0.064, PAPER_COLORS.gold, PAPER_COLORS.coral, true, 'bird_foot_l');
    this.dots.footR = factory.buildJointDot(0.064, PAPER_COLORS.gold, PAPER_COLORS.coral, false, 'bird_foot_r');

    Object.values(this.dots).forEach((st) => this.root.add(st));

    this.shadow = factory.createContactShadowMesh(0.42, 0.42);
    this.shadow.position.set(0, 0.012, 0);
    this.root.add(this.shadow);

    this.motionArcs = buildMotionArcs(0.95, 1.05, 0x3da2d4);
    this.motionArcs.visible = false;
    this.root.add(this.motionArcs);
  }

  getDotCount(): number {
    return Object.keys(this.dots).length; // 12 dots
  }

  evaluateAt(t: number, action: ActionMode, camera: THREE.Camera, opts: CreatureEvalOptions): { jumpPhaseLabel: string | null } {
    const dir = opts.facingDir ?? 1; // +1 faces right, -1 faces left
    const flapFreq = action === 'run' ? 9.5 : action === 'jump' ? 11.5 : action === 'walk' ? 6.8 : 4.2;
    const flapPhase = t * flapFreq;
    let jumpPhaseLabel: string | null = null;
    let soarBoost = 0;

    if (action === 'jump') {
      const u = (((t % 1.6) + 1.6) % 1.6) / 1.6;
      const j = evaluateFivePhaseJump(u, 0.65);
      soarBoost = j.yOffset;
      jumpPhaseLabel = `${j.phase}. ${j.phaseLabel}`;
    }

    // Hovering flight body altitude (in Sandbox hovers cleanly at y ≈ 0.95; in Journey Act root.y lifts into sky lane y=2.6..3.4!)
    const baseFlightY = this.root.position.y > 0.6 ? 0.0 : 0.96;
    const flightBob = Math.sin(flapPhase - 0.6) * 0.085 + soarBoost;
    const by = baseFlightY + flightBob;

    // Graceful aerodynamic forward flight posture (head forward, chest central, belly & fanned tail swept back!)
    this.dots.head.position.set(dir * 0.30, by + 0.24 + Math.sin(t * 3.0) * 0.02, 0.10);
    this.dots.chest.position.set(dir * 0.04, by + 0.02, 0.04);
    this.dots.belly.position.set(-dir * 0.14, by - 0.12, 0.0);
    this.dots.tail.position.set(-dir * 0.44, by - 0.04 + Math.sin(flapPhase - 1.2) * 0.05, -0.06);

    // Orient folded-paper beak strictly in flight direction (rotate instead of negative scale to preserve outward normals)
    this.foldedBeak.position.set(dir * 0.20, -0.02, 0.08);
    this.foldedBeak.rotation.z = dir < 0 ? Math.PI : 0;
    this.foldedBeak.scale.set(1, 1, 1);

    // Swept sinusoidal feather-arc wings flapping in an elliptical figure-8 stroke!
    // Left/far wing and Right/near wing arch gracefully upward & backward like real flying bird wings
    const strokeAmp = action === 'idle' ? 0.62 : 0.98;
    const evalWing = (phaseOffset: number, sideSign: -1 | 1, zBase: number) => {
      const p0 = flapPhase + phaseOffset;
      const p1 = flapPhase + phaseOffset - 0.45; // secondary feather lag
      const p2 = flapPhase + phaseOffset - 0.90; // primary tip lag

      // Figure-8 elliptical sweep: forward-down on downstroke, back-up on upstroke
      const wInX = dir * (-0.02 + Math.cos(p0) * 0.06) + sideSign * 0.16;
      const wInY = by + 0.22 + Math.sin(p0) * 0.14 * strokeAmp;

      const wMidX = dir * (-0.14 + Math.cos(p1) * 0.10) + sideSign * 0.36;
      const wMidY = by + 0.38 + Math.sin(p1) * 0.28 * strokeAmp;

      const wTipX = dir * (-0.30 + Math.cos(p2) * 0.14) + sideSign * 0.56;
      const wTipY = by + 0.48 + Math.sin(p2) * 0.44 * strokeAmp;

      return {
        inPos: [wInX, wInY, zBase] as const,
        midPos: [wMidX, wMidY, zBase - 0.03] as const,
        tipPos: [wTipX, wTipY, zBase - 0.06] as const,
      };
    };

    const nearWing = evalWing(0, -dir as -1 | 1, 0.11);
    const farWing = evalWing(0.18, dir as -1 | 1, -0.14);

    this.dots.wingInR.position.set(nearWing.inPos[0], nearWing.inPos[1], nearWing.inPos[2]);
    this.dots.wingMidR.position.set(nearWing.midPos[0], nearWing.midPos[1], nearWing.midPos[2]);
    this.dots.wingTipR.position.set(nearWing.tipPos[0], nearWing.tipPos[1], nearWing.tipPos[2]);

    this.dots.wingInL.position.set(farWing.inPos[0], farWing.inPos[1], farWing.inPos[2]);
    this.dots.wingMidL.position.set(farWing.midPos[0], farWing.midPos[1], farWing.midPos[2]);
    this.dots.wingTipL.position.set(farWing.tipPos[0], farWing.tipPos[1], farWing.tipPos[2]);

    // Tucked avian feet beneath belly
    this.dots.footL.position.set(-dir * 0.18, by - 0.28, -0.06);
    this.dots.footR.position.set(-dir * 0.06, by - 0.29, 0.06);

    const pulseEnabled = opts.pulseZEnabled ?? true;
    const manualOverride = opts.manualExplode ?? null;
    const entries = Object.entries(this.dots);
    entries.forEach(([k, st], i) => {
      const dotExplode = evaluateCascadedExplodePulse(opts.explodedAmount, t, i, entries.length, pulseEnabled, manualOverride);
      const tilt = k === 'head' ? Math.sin(t * 2.8) * 0.06 : k === 'tail' ? dir * 0.18 : 0;
      billboardStack(st, camera, tilt, dotExplode);
      this.factory.applyExplosion(st, dotExplode, k === 'head' ? this.headFaceMesh : undefined);
      const isFar = k.endsWith('L') || k === 'tail';
      this.factory.applyDimming(st, isFar ? 0.82 : 1.0);
      this.factory.applyRimSheen(st, opts.expression === 'laugh' ? 0.07 : 0, '#FFF1B8');
    });

    // Subtle swept oval shape on wing feathers & fanned tail
    this.dots.wingMidR.scale.set(1.18, 0.82, 1.0);
    this.dots.wingMidL.scale.set(1.18, 0.82, 1.0);
    this.dots.wingTipR.scale.set(1.26, 0.76, 1.0);
    this.dots.wingTipL.scale.set(1.26, 0.76, 1.0);
    this.dots.tail.scale.set(1.22, 0.86, 1.0);
    this.dots.footL.scale.set(1.08, 0.84, 1.0);
    this.dots.footR.scale.set(1.08, 0.84, 1.0);

    // Hide ground shadow when flying high in upper sky lane
    this.shadow.visible = this.root.position.y <= 0.45;
    const shScale = Math.max(0.35, 0.85 - flightBob * 0.4);
    this.shadow.scale.set(shScale, 1, shScale * 0.72);

    const saccade = evaluateSaccadicGaze(t, 91);
    const eyeLine = opts.lookTarget
      ? computeEyeLineGaze(
          this.root.position.x + this.dots.head.position.x * this.root.scale.x,
          this.root.position.y + this.dots.head.position.y * this.root.scale.y,
          opts.lookTarget.x,
          opts.lookTarget.y,
          0.92
        )
      : saccade;
    const blink = opts.autoBlink ? evaluateDeterministicBlink(t, 83) : 0;
    this.faceRenderer.render({
      species: 'bird',
      expression: action === 'jump' ? 'laugh' : opts.expression,
      blinkAmt: blink,
      gazeX: opts.lookTarget ? eyeLine.x + saccade.x * 0.14 : saccade.x,
      gazeY: opts.lookTarget ? eyeLine.y + saccade.y * 0.10 : saccade.y,
    });
    this.motionArcs.visible = opts.showMotionArcs;
    return { jumpPhaseLabel };
  }

  dispose(): void {
    this.faceRenderer.dispose();
  }
}

/**
 * Procedural Tortoise (13 unmistakable disconnected cardstock dots):
 * - 5 shell discs in a tight, unmistakable arched dome crowned by a large central rainbow mandala disc
 * - 4 sturdy short camera-facing foot discs below
 * - Extending wise Head disc on the LEFT (orientable via facingDir, default -1 = left!)
 * - Neck, under-plastron, and short right tail accent.
 */
export class PaperTortoiseRig {
  readonly root = new THREE.Group();
  readonly faceRenderer: DotFaceCanvas;
  private readonly items: Array<{ key: string; stack: CardstockStack; isHead?: boolean; isLeg?: boolean; isFar?: boolean }> = [];
  private readonly headFaceMesh: THREE.Mesh;
  private readonly shadow: THREE.Mesh;
  private readonly motionArcs: THREE.Group;
  private readonly factory: CardstockFactory;

  constructor(factory: CardstockFactory) {
    this.factory = factory;
    this.faceRenderer = new DotFaceCanvas(512, 4);

    const headBuilt = factory.buildRainbowHeadStack(0.195, this.faceRenderer.texture, 'tort_head');
    this.headFaceMesh = headBuilt.faceMesh;

    const specs: Array<{ key: string; stack: CardstockStack; isHead?: boolean; isLeg?: boolean; isFar?: boolean }> = [
      // Extending wise Head on left + Neck
      { key: 'head', stack: headBuilt.stack, isHead: true },
      { key: 'neck', stack: factory.buildJointDot(0.105, PAPER_COLORS.green, PAPER_COLORS.gold, false, 'tort_neck') },
      // 5 arched-dome shell discs crowned by large central rainbow mandala
      { key: 'shellCenter', stack: factory.buildTargetRingDot(0.285, PAPER_COLORS.coral, PAPER_COLORS.gold, PAPER_COLORS.green, false, false, 'tort_shell_center') },
      { key: 'shellTop', stack: factory.buildJointDot(0.165, PAPER_COLORS.gold, PAPER_COLORS.cream, false, 'tort_shell_top') },
      { key: 'shellFrontArch', stack: factory.buildJointDot(0.185, PAPER_COLORS.green, PAPER_COLORS.sky, false, 'tort_shell_fa') },
      { key: 'shellBackArch', stack: factory.buildJointDot(0.185, PAPER_COLORS.green, PAPER_COLORS.violet, false, 'tort_shell_ba') },
      { key: 'shellRearRim', stack: factory.buildJointDot(0.145, PAPER_COLORS.sky, PAPER_COLORS.violet, false, 'tort_shell_rr') },
      // Under-plastron belly disc
      { key: 'plastron', stack: factory.buildJointDot(0.13, PAPER_COLORS.gold, PAPER_COLORS.cream, false, 'tort_plastron') },
      // 4 sturdy short camera-facing foot discs
      { key: 'legFL', stack: factory.buildTargetRingDot(0.102, PAPER_COLORS.coral, PAPER_COLORS.gold, PAPER_COLORS.green, false, true, 'tort_leg_fl'), isLeg: true },
      { key: 'legFR', stack: factory.buildTargetRingDot(0.098, PAPER_COLORS.coral, PAPER_COLORS.gold, PAPER_COLORS.green, true, true, 'tort_leg_fr'), isLeg: true, isFar: true },
      { key: 'legBL', stack: factory.buildTargetRingDot(0.102, PAPER_COLORS.green, PAPER_COLORS.sky, PAPER_COLORS.violet, false, true, 'tort_leg_bl'), isLeg: true },
      { key: 'legBR', stack: factory.buildTargetRingDot(0.098, PAPER_COLORS.green, PAPER_COLORS.sky, PAPER_COLORS.violet, true, true, 'tort_leg_br'), isLeg: true, isFar: true },
      // Short tail on opposite side from head
      { key: 'tail', stack: factory.buildJointDot(0.072, PAPER_COLORS.gold, PAPER_COLORS.coral, false, 'tort_tail') },
    ];
    for (const s of specs) {
      this.items.push(s);
      this.root.add(s.stack);
    }

    this.shadow = factory.createContactShadowMesh(0.78, 0.56);
    this.shadow.position.set(0, 0.012, 0);
    this.root.add(this.shadow);

    this.motionArcs = buildMotionArcs(0.68, 0.36, 0x4fb065);
    this.motionArcs.visible = false;
    this.root.add(this.motionArcs);
  }

  getDotCount(): number {
    return this.items.length; // 13 dots
  }

  evaluateAt(t: number, action: ActionMode, camera: THREE.Camera, opts: CreatureEvalOptions): { jumpPhaseLabel: string | null } {
    const dir = opts.facingDir ?? -1; // Default -1: extending wise head on the LEFT!
    const freq = action === 'run' ? 4.2 : action === 'walk' ? 2.1 : 0.9;
    const wobble = action === 'idle' ? 0 : Math.sin(t * freq) * 0.035;
    let yOff = 0;
    let shScale = 1.0;
    let jumpPhaseLabel: string | null = null;

    if (action === 'jump') {
      const u = (((t % 1.8) + 1.8) % 1.8) / 1.8;
      const j = evaluateFivePhaseJump(u, 0.44);
      yOff = j.yOffset;
      shScale = j.shadowScale;
      jumpPhaseLabel = `${j.phase}. ${j.phaseLabel}`;
    }

    const stepA = action === 'idle' ? 0 : Math.sin(t * freq) * 0.09;
    const stepB = -stepA;
    const peek = Math.sin(t * 1.35) * 0.04;
    const breath = Math.sin(t * 1.35) * 0.014;

    const coords: Record<string, [number, number, number]> = {
      // Extending wise head on the LEFT (when dir = -1)
      head: [dir * (0.62 + peek), 0.39 + yOff + Math.sin(t * 1.4) * 0.018, 0.08],
      neck: [dir * (0.41 + peek * 0.5), 0.33 + yOff, 0.03],
      // Tight, unmistakable 5-disc arched dome shell crowned by central mandala
      shellCenter: [0.0, 0.47 + yOff + Math.abs(wobble) + breath, 0.06],
      shellTop: [0.0, 0.74 + yOff + Math.abs(wobble) + breath, 0.02],
      shellFrontArch: [dir * 0.26, 0.54 + yOff + breath * 0.8, 0.02],
      shellBackArch: [-dir * 0.26, 0.54 + yOff + breath * 0.8, 0.02],
      shellRearRim: [-dir * 0.36, 0.34 + yOff, 0.0],
      // Under-plastron
      plastron: [0.0, 0.24 + yOff, 0.01],
      // 4 sturdy short camera-facing foot discs below
      legFL: [dir * 0.30 + stepA, 0.115 + yOff + Math.max(0, stepA) * 0.38, 0.14],
      legFR: [dir * 0.22 + stepB, 0.115 + yOff + Math.max(0, stepB) * 0.38, -0.14],
      legBL: [-dir * 0.28 + stepB, 0.115 + yOff + Math.max(0, stepB) * 0.38, 0.14],
      legBR: [-dir * 0.36 + stepA, 0.115 + yOff + Math.max(0, stepA) * 0.38, -0.14],
      tail: [-dir * 0.54, 0.24 + yOff + wobble * 0.4, 0.0],
    };

    const pulseEnabled = opts.pulseZEnabled ?? true;
    const manualOverride = opts.manualExplode ?? null;
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      const [x, y, z] = coords[it.key];
      it.stack.position.set(x, y, z);
      const dotExplode = evaluateCascadedExplodePulse(opts.explodedAmount, t, i, this.items.length, pulseEnabled, manualOverride);
      billboardStack(it.stack, camera, it.key.startsWith('shell') ? wobble * 0.35 : 0, dotExplode);
      if (it.isLeg) {
        // Sturdy thick camera-facing tortoise feet (NOT flat slivers!)
        it.stack.scale.set(1.12, 0.86, 1.0);
      } else {
        it.stack.scale.setScalar(1.0);
      }
      this.factory.applyExplosion(it.stack, dotExplode, it.isHead ? this.headFaceMesh : undefined);
      this.factory.applyDimming(it.stack, it.isFar ? 0.82 : 1.0);
    }

    this.shadow.scale.set(shScale, 1, shScale * 0.72);
    const saccade = evaluateSaccadicGaze(t, 107);
    const eyeLine = opts.lookTarget
      ? computeEyeLineGaze(
          this.root.position.x + coords.head[0] * this.root.scale.x,
          this.root.position.y + coords.head[1] * this.root.scale.y,
          opts.lookTarget.x,
          opts.lookTarget.y,
          0.90
        )
      : saccade;
    const blink = opts.autoBlink ? evaluateDeterministicBlink(t, 97) : 0;
    this.faceRenderer.render({
      species: 'tortoise',
      expression: opts.expression,
      blinkAmt: blink,
      gazeX: opts.lookTarget ? eyeLine.x + saccade.x * 0.12 : saccade.x,
      gazeY: opts.lookTarget ? eyeLine.y + saccade.y * 0.08 : saccade.y,
    });
    this.motionArcs.visible = opts.showMotionArcs;
    return { jumpPhaseLabel };
  }

  dispose(): void {
    this.faceRenderer.dispose();
  }
}

export async function loadCreatureRigs(
  _registry: ActionRegistry,
  factory: CardstockFactory
): Promise<{
  dog: PaperDogRig;
  cobra: PaperCobraRig;
  bird: PaperBirdRig;
  tortoise: PaperTortoiseRig;
}> {
  return {
    dog: new PaperDogRig(null, factory),
    cobra: new PaperCobraRig(null, factory),
    bird: new PaperBirdRig(factory),
    tortoise: new PaperTortoiseRig(factory),
  };
}
