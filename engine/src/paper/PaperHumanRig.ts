import * as THREE from 'three';
import type { ActionRegistry } from '../characters/ActionRegistry';
import { CardstockFactory, type CardstockStack } from './CardstockFactory';
import { DotFaceCanvas } from './DotFaceCanvas';
import {
  type ActionMode,
  type ExpressionId,
  HUMAN_STANDING_HIP_Y,
  PAPER_COLORS,
  clampNum,
  computeDepthAttenuation,
  computeEyeLineGaze,
  evaluateBreathExpansion,
  evaluateCascadedExplodePulse,
  evaluateDeterministicBlink,
  evaluateFigure8FootArc,
  evaluateFivePhaseJump,
  evaluateHeadLagTime,
  evaluateLipSyncViseme,
  evaluateSaccadicGaze,
  evaluateStackFanYaw,
  lerpNum,
  sampleSyntheticSpeechRms,
} from './paperKinematics';

interface HumanDotNode {
  id: number;
  key:
    | 'head'
    | 'shL'
    | 'shR'
    | 'elL'
    | 'elR'
    | 'handL'
    | 'handR'
    | 'hipL'
    | 'hipR'
    | 'kneeL'
    | 'kneeR'
    | 'footL'
    | 'footR';
  stack: CardstockStack;
  side: -1 | 0 | 1; // -1 = Left (+X in front view or far/near in 3/4), +1 = Right
  isHead?: boolean;
  isFoot?: boolean;
  isHand?: boolean;
}

const _camPos = new THREE.Vector3();
const _toCam = new THREE.Vector3();
const _dummyMat = new THREE.Matrix4();
const _targetQuat = new THREE.Quaternion();
const _rollQuat = new THREE.Quaternion();
const _upVec = new THREE.Vector3(0, 1, 0);
const _zAxis = new THREE.Vector3(0, 0, 1);
const _tmpWorld = new THREE.Vector3();
const _dotPos = new THREE.Vector3();

/**
 * Locked 13-Dot Canon Human Rig (`v2.0`).
 * - Natural, balanced resting proportions (zero wide robotic triangle, zero pancake feet).
 * - All 13 discs stay camera-facing with ±18° max dynamic pitch/roll so oval feet always read
 *   as thick, full concentric rainbow cardstock ovals.
 * - True figure-8 gait arcs, counter-phase arm swings with 18% far-side depth attenuation,
 *   2-frame delayed vertical head follow-through bob, and full 5-phase ballistic jump (+1.8x hip height).
 */
export class PaperHumanRig {
  readonly root = new THREE.Group();
  readonly faceRenderer: DotFaceCanvas;

  private readonly nodes: HumanDotNode[] = [];
  private readonly headFaceMesh: THREE.Mesh;
  private readonly headStack: CardstockStack;
  private readonly bodyShadow: THREE.Mesh;
  private readonly footShadows: [THREE.Mesh, THREE.Mesh];
  private readonly motionArcGroup = new THREE.Group();
  private readonly factory: CardstockFactory;

  private readonly baseJointR = 0.088;
  private readonly headR = 0.272;
  private readonly endEffectorR = 0.106;

  constructor(_registry: ActionRegistry, factory: CardstockFactory) {
    this.factory = factory;
    this.faceRenderer = new DotFaceCanvas(512, 4);

    // Build exact 13 canon rainbow cardstock dots (pure concentric stacks, zero hair-arch glitches!)
    const headBuilt = factory.buildRainbowHeadStack(this.headR, this.faceRenderer.texture, 'dot_01_head');
    this.headStack = headBuilt.stack;
    this.headFaceMesh = headBuilt.faceMesh;

    const defs: HumanDotNode[] = [
      { id: 1, key: 'head', stack: this.headStack, side: 0, isHead: true },
      {
        id: 2,
        key: 'shL',
        stack: factory.buildJointDot(this.baseJointR * 1.04, PAPER_COLORS.coral, PAPER_COLORS.sky, false, 'dot_02_sh_l'),
        side: -1,
      },
      {
        id: 3,
        key: 'shR',
        stack: factory.buildJointDot(this.baseJointR * 1.04, PAPER_COLORS.coral, PAPER_COLORS.gold, false, 'dot_03_sh_r'),
        side: 1,
      },
      {
        id: 4,
        key: 'elL',
        stack: factory.buildJointDot(this.baseJointR * 0.92, PAPER_COLORS.gold, PAPER_COLORS.green, false, 'dot_04_el_l'),
        side: -1,
      },
      {
        id: 5,
        key: 'elR',
        stack: factory.buildJointDot(this.baseJointR * 0.92, PAPER_COLORS.gold, PAPER_COLORS.violet, false, 'dot_05_el_r'),
        side: 1,
      },
      {
        id: 6,
        key: 'handL',
        stack: factory.buildTargetRingDot(
          this.endEffectorR,
          PAPER_COLORS.coral,
          PAPER_COLORS.gold,
          PAPER_COLORS.sky,
          false,
          false,
          'dot_06_hand_l'
        ),
        side: -1,
        isHand: true,
      },
      {
        id: 7,
        key: 'handR',
        stack: factory.buildTargetRingDot(
          this.endEffectorR,
          PAPER_COLORS.coral,
          PAPER_COLORS.green,
          PAPER_COLORS.violet,
          false,
          false,
          'dot_07_hand_r'
        ),
        side: 1,
        isHand: true,
      },
      {
        id: 8,
        key: 'hipL',
        stack: factory.buildJointDot(this.baseJointR * 1.06, PAPER_COLORS.green, PAPER_COLORS.gold, false, 'dot_08_hip_l'),
        side: -1,
      },
      {
        id: 9,
        key: 'hipR',
        stack: factory.buildJointDot(this.baseJointR * 1.06, PAPER_COLORS.green, PAPER_COLORS.sky, false, 'dot_09_hip_r'),
        side: 1,
      },
      {
        id: 10,
        key: 'kneeL',
        stack: factory.buildJointDot(this.baseJointR * 0.94, PAPER_COLORS.sky, PAPER_COLORS.violet, false, 'dot_10_knee_l'),
        side: -1,
      },
      {
        id: 11,
        key: 'kneeR',
        stack: factory.buildJointDot(this.baseJointR * 0.94, PAPER_COLORS.sky, PAPER_COLORS.coral, false, 'dot_11_knee_r'),
        side: 1,
      },
      {
        id: 12,
        key: 'footL',
        stack: factory.buildTargetRingDot(
          this.endEffectorR * 1.12,
          PAPER_COLORS.coral,
          PAPER_COLORS.gold,
          PAPER_COLORS.green,
          false,
          true,
          'dot_12_foot_l'
        ),
        side: -1,
        isFoot: true,
      },
      {
        id: 13,
        key: 'footR',
        stack: factory.buildTargetRingDot(
          this.endEffectorR * 1.12,
          PAPER_COLORS.violet,
          PAPER_COLORS.sky,
          PAPER_COLORS.gold,
          false,
          true,
          'dot_13_foot_r'
        ),
        side: 1,
        isFoot: true,
      },
    ];

    defs.forEach((n) => {
      this.nodes.push(n);
      this.root.add(n.stack);
    });

    // Strong grounded dark contact shadows on the slate-charcoal cardstock floor
    this.bodyShadow = factory.createContactShadowMesh(0.46, 0.56);
    this.bodyShadow.position.set(0, 0.012, 0);
    this.root.add(this.bodyShadow);

    this.footShadows = [
      factory.createContactShadowMesh(0.20, 0.52),
      factory.createContactShadowMesh(0.20, 0.52),
    ];
    this.footShadows[0].position.y = 0.016;
    this.footShadows[1].position.y = 0.016;
    this.root.add(this.footShadows[0], this.footShadows[1]);

    this._buildMotionArcGuides();
    this.motionArcGroup.visible = false;
    this.root.add(this.motionArcGroup);
  }

  private _buildMotionArcGuides(): void {
    const lineMat = new THREE.LineDashedMaterial({
      color: 0xf4e8c9,
      transparent: true,
      opacity: 0.48,
      dashSize: 0.055,
      gapSize: 0.045,
    });
    const arcMat = new THREE.LineDashedMaterial({
      color: 0xf0b63a,
      transparent: true,
      opacity: 0.72,
      dashSize: 0.07,
      gapSize: 0.05,
    });

    const makeArc = (cx: number, cy: number, cz: number, r: number, a0: number, a1: number, mat: THREE.LineDashedMaterial) => {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 28; i++) {
        const a = a0 + (a1 - a0) * (i / 28);
        pts.push(new THREE.Vector3(cx + Math.cos(a) * r, cy + Math.sin(a) * r, cz));
      }
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const line = new THREE.Line(geo, mat);
      line.computeLineDistances();
      return line;
    };

    this.motionArcGroup.add(
      makeArc(0.0, 1.34, -0.10, 0.50, -Math.PI * 0.85, -Math.PI * 0.15, lineMat),
      makeArc(0.0, 0.86, -0.10, 0.78, -Math.PI * 0.78, -Math.PI * 0.22, lineMat),
      makeArc(0.0, 0.08, -0.16, 1.68, Math.PI * 0.16, Math.PI * 0.84, arcMat)
    );
  }

  getDotCount(): number {
    return this.nodes.length;
  }

  /**
   * Computes vertical hip/head bounce at time `sampleT` so the head disc cleanly
   * follows 2 frames behind walk/run locomotion.
   */
  private _sampleLocomotionBob(sampleT: number, action: ActionMode): number {
    if (action === 'walk') {
      const cycle = sampleT * Math.PI * 2.1; // ~1.05 steps/sec per side
      return Math.abs(Math.sin(cycle)) * 0.055;
    }
    if (action === 'run') {
      const cycle = sampleT * Math.PI * 3.2;
      return Math.abs(Math.sin(cycle)) * 0.115;
    }
    return 0;
  }

  evaluateAt(
    t: number,
    action: ActionMode,
    camera: THREE.Camera,
    opts: {
      expression: ExpressionId;
      autoBlink: boolean;
      lipSyncDemo: boolean;
      explodedAmount: number;
      showMotionArcs: boolean;
      envelopeVoiceRms?: number;
      jumpUOverride?: number | null;
      lookTarget?: { x: number; y: number } | null;
      pulseZEnabled?: boolean;
      manualExplode?: number | null;
    }
  ): { jumpPhaseLabel: string | null } {
    const breath = action === 'idle' ? evaluateBreathExpansion(t) : 0;
    const coords: Record<HumanDotNode['key'], { x: number; y: number; z: number; pitch: number; farBias: number }> = {
      head: { x: 0, y: 1.72, z: 0.03, pitch: 0, farBias: 0 },
      shL: { x: -0.23, y: 1.38, z: 0.01, pitch: 0, farBias: 0 },
      shR: { x: 0.23, y: 1.38, z: 0.01, pitch: 0, farBias: 0 },
      elL: { x: -0.30, y: 1.09, z: 0.01, pitch: 0, farBias: 0 },
      elR: { x: 0.30, y: 1.09, z: 0.01, pitch: 0, farBias: 0 },
      handL: { x: -0.33, y: 0.79, z: 0.02, pitch: 0, farBias: 0 },
      handR: { x: 0.33, y: 0.79, z: 0.02, pitch: 0, farBias: 0 },
      hipL: { x: -0.135, y: HUMAN_STANDING_HIP_Y, z: 0.0, pitch: 0, farBias: 0 },
      hipR: { x: 0.135, y: HUMAN_STANDING_HIP_Y, z: 0.0, pitch: 0, farBias: 0 },
      kneeL: { x: -0.15, y: 0.51, z: 0.01, pitch: 0, farBias: 0 },
      kneeR: { x: 0.15, y: 0.51, z: 0.01, pitch: 0, farBias: 0 },
      footL: { x: -0.165, y: 0.115, z: 0.01, pitch: 0, farBias: 0 },
      footR: { x: 0.165, y: 0.115, z: 0.01, pitch: 0, farBias: 0 },
    };

    let headScaleX = 1.0;
    let headScaleY = 1.0;
    let bodyShadowScale = 1.0;
    let bodyShadowOpacity = 0.56;
    let jumpPhaseLabel: string | null = null;
    let jumpAutoExpr: ExpressionId | null = null;
    let jumpGazeY: number | null = null;
    let jumpExplodeOverride: number | null = null;

    if (action === 'idle') {
      // Natural, relaxed proportions matching our locked reference (zero stiff wide triangle!)
      const sway = Math.sin(t * 1.25) * 0.014;
      const armBreath = Math.sin(t * 1.85) * 0.016;
      coords.head.x = sway * 0.7;
      coords.head.y = 1.72 + breath * 0.8 + Math.sin(t * 2.1) * 0.010;

      coords.shL.x = -0.23 - breath * 0.45 + sway;
      coords.shL.y = 1.38 + breath * 0.9 + 0.008;
      coords.shR.x = 0.23 + breath * 0.45 + sway;
      coords.shR.y = 1.38 + breath * 0.9 - 0.008;

      coords.elL.x = -0.305 + sway * 0.8 - armBreath * 0.5;
      coords.elL.y = 1.09 + breath * 0.4;
      coords.elR.x = 0.305 + sway * 0.8 + armBreath * 0.5;
      coords.elR.y = 1.09 + breath * 0.4;

      // Doubled hands rest comfortably just outside hip line (±0.335 vs hip ±0.135)
      coords.handL.x = -0.335 + sway * 0.6 - armBreath;
      coords.handL.y = 0.79 + Math.sin(t * 1.85) * 0.012;
      coords.handR.x = 0.335 + sway * 0.6 + armBreath;
      coords.handR.y = 0.79 - Math.sin(t * 1.85) * 0.012;

      coords.hipL.x = -0.135 + sway * 0.7;
      coords.hipL.y = HUMAN_STANDING_HIP_Y - 0.008;
      coords.hipR.x = 0.135 + sway * 0.7;
      coords.hipR.y = HUMAN_STANDING_HIP_Y + 0.008;

      coords.kneeL.x = -0.150 + sway * 0.35;
      coords.kneeL.y = 0.51;
      coords.kneeR.x = 0.150 + sway * 0.35;
      coords.kneeR.y = 0.51;

      coords.footL.x = -0.165;
      coords.footL.y = 0.115;
      coords.footL.pitch = 0.04;
      coords.footR.x = 0.165;
      coords.footR.y = 0.115;
      coords.footR.pitch = -0.03;
    } else if (action === 'walk' || action === 'run') {
      // 3/4 profile facing right (+X): Right side = near (+Z), Left side = far (-Z, 18% dimmed!)
      const isRun = action === 'run';
      const omega = isRun ? Math.PI * 3.2 : Math.PI * 2.1;
      const phaseNear = t * omega;
      const phaseFar = phaseNear + Math.PI;
      const strideHalfX = isRun ? 0.42 : 0.27;
      const liftH = isRun ? 0.28 : 0.15;
      const forwardLean = isRun ? 0.16 : 0.06;

      const hipBob = this._sampleLocomotionBob(t, action);
      const headLagBob = this._sampleLocomotionBob(evaluateHeadLagTime(t, 24), action);

      // Subtle squash on run footfall impact
      if (isRun) {
        const impact = Math.pow(1 - Math.abs(Math.sin(phaseNear)), 3.0);
        headScaleX = 1.0 + 0.055 * impact;
        headScaleY = 1.0 - 0.055 * impact;
      }

      // True figure-8 foot lift arcs with heel-strike & toe-off pitch (clamped ±18°)
      const fNear = evaluateFigure8FootArc(phaseNear, strideHalfX, liftH);
      const fFar = evaluateFigure8FootArc(phaseFar, strideHalfX, liftH);

      const hipBaseY = (isRun ? 0.87 : HUMAN_STANDING_HIP_Y) + hipBob;
      const shBaseY = hipBaseY + 0.48;

      // Hips (3/4 profile: near side forward in Z, far side behind in Z)
      coords.hipR = { x: 0.05, y: hipBaseY, z: 0.11, pitch: 0, farBias: 0 };
      coords.hipL = { x: -0.05, y: hipBaseY + 0.01, z: -0.14, pitch: 0, farBias: 1 };

      // Feet
      coords.footR = { x: 0.05 + fNear.x, y: 0.115 + fNear.y, z: 0.13, pitch: fNear.pitch, farBias: 0 };
      coords.footL = { x: -0.05 + fFar.x, y: 0.115 + fFar.y, z: -0.15, pitch: fFar.pitch, farBias: 1 };

      // Knees bend naturally forward (+X) halfway between hip and foot with lift bend
      const solveKnee = (hx: number, hy: number, fx: number, fy: number, lift: number, z: number, far: number) => {
        const midX = (hx + fx) * 0.5;
        const midY = (hy + fy) * 0.5;
        const bendForward = 0.09 + (lift / Math.max(0.05, liftH)) * (isRun ? 0.18 : 0.11);
        return { x: midX + bendForward, y: midY + 0.02, z, pitch: 0, farBias: far };
      };
      coords.kneeR = solveKnee(coords.hipR.x, coords.hipR.y, coords.footR.x, coords.footR.y, fNear.y, 0.12, 0);
      coords.kneeL = solveKnee(coords.hipL.x, coords.hipL.y, coords.footL.x, coords.footL.y, fFar.y, -0.14, 1);

      // Shoulders with forward stride lean
      coords.shR = { x: forwardLean + 0.09, y: shBaseY, z: 0.12, pitch: 0, farBias: 0 };
      coords.shL = { x: forwardLean - 0.10, y: shBaseY + 0.01, z: -0.15, pitch: 0, farBias: 1 };

      // Counter-phase arm swings (near arm swings opposite to near leg!)
      const armAmp = isRun ? 0.72 : 0.44;
      const armAngR = Math.cos(phaseNear) * armAmp;
      const armAngL = Math.cos(phaseFar) * armAmp;
      const upperArm = 0.29;
      const foreArm = 0.28;
      const elbowBend = isRun ? 0.82 : 0.36;

      const solveArm = (shX: number, shY: number, ang: number, z: number, far: number) => {
        const elX = shX + Math.sin(ang) * upperArm;
        const elY = shY - Math.cos(ang) * upperArm;
        const fAng = ang + elbowBend;
        const hX = elX + Math.sin(fAng) * foreArm;
        const hY = elY - Math.cos(fAng) * foreArm;
        return {
          el: { x: elX, y: elY, z: z + (far ? -0.02 : 0.03), pitch: 0, farBias: far },
          hand: { x: hX, y: hY, z: z + (far ? -0.04 : 0.05), pitch: 0, farBias: far },
        };
      };
      const armR = solveArm(coords.shR.x, coords.shR.y, armAngR, 0.13, 0);
      const armL = solveArm(coords.shL.x, coords.shL.y, armAngL, -0.16, 1);
      coords.elR = armR.el;
      coords.handR = armR.hand;
      coords.elL = armL.el;
      coords.handL = armL.hand;

      // Oversized Head with 2-frame delayed vertical follow-through bob!
      coords.head = {
        x: forwardLean * 1.25,
        y: (isRun ? 1.67 : 1.72) + headLagBob,
        z: 0.04,
        pitch: 0,
        farBias: 0,
      };
    } else if (action === 'jump') {
      // ─── 5-Phase Ballistic Jump (28-frame normalized cycle, +1.8x standing hip height!) ───
      const jumpPeriod = 1.75;
      const u =
        opts.jumpUOverride !== null && opts.jumpUOverride !== undefined
          ? clampNum(opts.jumpUOverride, 0, 0.999)
          : (((t % jumpPeriod) + jumpPeriod) % jumpPeriod) / jumpPeriod;

      const peakH = HUMAN_STANDING_HIP_Y * 1.8; // +1.62 world units -> hip clears y=2.52!
      const j = evaluateFivePhaseJump(u, peakH);

      headScaleX = j.headScaleX;
      headScaleY = j.headScaleY;
      bodyShadowScale = j.shadowScale;
      bodyShadowOpacity = j.shadowOpacity;
      jumpPhaseLabel = `${j.phase}. ${j.phaseLabel}`;
      jumpAutoExpr = j.autoExpression;
      jumpGazeY = j.gazeY;
      jumpExplodeOverride = j.jumpExplode;

      const yAir = j.yOffset;
      const stretch = j.verticalStretch;
      const crouchFactor = Math.max(0, 1.0 - stretch); // 0.35 at full crouch, 0.20 at landing

      // Grounded feet during Phases 1 & 5, tucked & reaching during airborne Phases 2-4
      const footY = 0.115 + yAir + j.kneeTuck * 0.44;
      const hipY = 0.115 + (HUMAN_STANDING_HIP_Y - 0.115) * stretch + yAir;
      const shY = hipY + 0.48 * lerpNum(0.86, 1.08, clampNum((stretch - 0.65) / 0.47, 0, 1));
      const headY = shY + 0.34 * lerpNum(0.90, 1.06, clampNum((stretch - 0.65) / 0.47, 0, 1));

      // Knees bend wide during crouch & tuck cleanly upward toward chest at apex
      const kneeOut = 0.155 + j.kneeSpread * 0.13 + j.kneeTuck * 0.07;
      const kneeY = lerpNum(footY, hipY, 0.50) + j.kneeTuck * 0.22 - crouchFactor * 0.05;

      // Arms coil back-down on anticipation crouch, then throw high above shoulders on launch/apex!
      const armUp = j.armLift;
      const shX = 0.23;
      const elX = 0.30 + Math.max(0, armUp) * 0.09 + crouchFactor * 0.08;
      const elY = shY + lerpNum(-0.26, 0.22, clampNum((armUp + 0.45) / 1.45, 0, 1));
      const handX = 0.33 + Math.max(0, armUp) * 0.13 + crouchFactor * 0.10;
      const handY = shY + lerpNum(-0.48, 0.44, clampNum((armUp + 0.45) / 1.45, 0, 1));

      const footOut = 0.165 + j.kneeSpread * 0.06 - j.kneeTuck * 0.02;
      const footPitch = clampNum(j.footPitch, -0.31, 0.31);

      coords.head = { x: 0, y: headY, z: 0.04, pitch: 0, farBias: 0 };
      coords.shL = { x: -shX, y: shY, z: 0.0, pitch: 0, farBias: 0 };
      coords.shR = { x: shX, y: shY, z: 0.02, pitch: 0, farBias: 0 };
      coords.elL = { x: -elX, y: elY, z: 0.01, pitch: 0, farBias: 0 };
      coords.elR = { x: elX, y: elY, z: 0.03, pitch: 0, farBias: 0 };
      coords.handL = { x: -handX, y: handY, z: 0.02, pitch: 0, farBias: 0 };
      coords.handR = { x: handX, y: handY, z: 0.04, pitch: 0, farBias: 0 };
      coords.hipL = { x: -0.14, y: hipY, z: 0.0, pitch: 0, farBias: 0 };
      coords.hipR = { x: 0.14, y: hipY, z: 0.01, pitch: 0, farBias: 0 };
      coords.kneeL = { x: -kneeOut, y: kneeY, z: 0.04, pitch: 0, farBias: 0 };
      coords.kneeR = { x: kneeOut, y: kneeY, z: 0.05, pitch: 0, farBias: 0 };
      coords.footL = { x: -footOut, y: footY, z: 0.02, pitch: -footPitch, farBias: 0 };
      coords.footR = { x: footOut, y: footY, z: 0.03, pitch: footPitch, farBias: 0 };
    }

    // Active expression + subtle rim sheen
    const activeExpr: ExpressionId =
      action === 'jump' && opts.expression === 'neutral' && jumpAutoExpr
        ? jumpAutoExpr
        : action === 'run' && opts.expression === 'neutral'
        ? 'sprint'
        : opts.expression;
    const sheenAmt =
      activeExpr === 'laugh'
        ? 0.08
        : activeExpr === 'shout'
        ? 0.07
        : action === 'jump' && jumpPhaseLabel?.startsWith('3.')
        ? 0.09
        : 0;
    const sheenTint = activeExpr === 'shout' ? '#FFC2A8' : '#FFE4A6';

    camera.getWorldPosition(_camPos);
    camera.getWorldDirection(_toCam).negate();
    const baseRootPos = this.root.position;
    const pulseEnabled = opts.pulseZEnabled ?? true;
    const manualOverride = opts.manualExplode ?? null;

    // Reference torso depth for 18% far-side depth attenuation
    _tmpWorld.set(0, HUMAN_STANDING_HIP_Y, 0).add(baseRootPos).sub(_camPos);
    const centerCamDepth = _tmpWorld.dot(_toCam);

    let footShadowIdx = 0;
    for (let i = 0; i < this.nodes.length; i++) {
      const node = this.nodes[i];
      const c = coords[node.key];
      _dotPos.set(c.x, c.y, c.z);
      node.stack.position.copy(_dotPos);

      // Jump phase controls Z-ring bloom (35-45% at apex, tightening back to 5% on descent)
      const baseExplode =
        manualOverride !== null && manualOverride > 0.001
          ? manualOverride
          : jumpExplodeOverride !== null
          ? jumpExplodeOverride
          : opts.explodedAmount;
      const dotExplode = evaluateCascadedExplodePulse(
        baseExplode,
        t,
        i,
        this.nodes.length,
        pulseEnabled || jumpExplodeOverride !== null,
        manualOverride
      );

      // Camera-facing billboard for ALL 13 dots (NO flat XZ pancake rotation!)
      _tmpWorld.copy(_dotPos).multiplyScalar(this.root.scale.x).add(baseRootPos);
      _dummyMat.lookAt(_camPos, _tmpWorld, _upVec);
      _targetQuat.setFromRotationMatrix(_dummyMat);
      node.stack.quaternion.copy(_targetQuat);

      const fanYaw = evaluateStackFanYaw(dotExplode);
      if (fanYaw > 0.002) {
        node.stack.rotateY(-fanYaw);
      }

      if (node.isHead) {
        const lookTurn = opts.lookTarget
          ? clampNum((opts.lookTarget.x - _tmpWorld.x) * 0.04, -0.14, 0.14)
          : 0;
        const subtleTilt = Math.sin(t * 1.15) * (action === 'idle' ? 0.04 : 0.025) - lookTurn;
        _rollQuat.setFromAxisAngle(_zAxis, clampNum(subtleTilt, -0.25, 0.25));
        node.stack.quaternion.multiply(_rollQuat);

        const laughSquash = activeExpr === 'laugh' ? Math.sin(t * 11.5) * 0.022 : 0;
        node.stack.scale.set(headScaleX + laughSquash, headScaleY - laughSquash, 1.0);
        this.factory.applyExplosion(node.stack, dotExplode, this.headFaceMesh);
      } else if (node.isFoot) {
        // Thick, full camera-facing concentric rainbow ovals with ±18° max dynamic stride pitch
        _rollQuat.setFromAxisAngle(_zAxis, clampNum(c.pitch, -0.31, 0.31));
        node.stack.quaternion.multiply(_rollQuat);
        node.stack.scale.set(1.16, 0.84, 1.0);
        this.factory.applyExplosion(node.stack, dotExplode);
      } else {
        node.stack.scale.setScalar(1.0);
        this.factory.applyExplosion(node.stack, dotExplode);
      }

      // 18% far-side depth dimming when limbs cross in walk/run or 3/4 view
      _tmpWorld.copy(_dotPos).multiplyScalar(this.root.scale.x).add(baseRootPos).sub(_camPos);
      const dotDepth = _tmpWorld.dot(_toCam);
      const relDepth = centerCamDepth - dotDepth;
      let dim = node.isHead ? 1.0 : computeDepthAttenuation(relDepth, 0.26, 0.18);
      if (!node.isHead && c.farBias > 0.5) {
        dim = Math.min(dim, 0.82); // Guaranteed crisp 18% far-side darkening in side/3/4 stride!
      }
      this.factory.applyDimming(node.stack, dim);
      this.factory.applyRimSheen(node.stack, node.isHead ? sheenAmt : sheenAmt * 0.5, sheenTint);

      // Update per-foot grounded contact shadows
      if (node.isFoot && footShadowIdx < 2) {
        const fs = this.footShadows[footShadowIdx++];
        const footH = Math.max(0, c.y - 0.115);
        const hRatio = Math.min(1, footH / 1.5);
        const sc = 1.0 - 0.65 * hRatio;
        fs.position.set(c.x, 0.016, c.z);
        fs.scale.set(sc * 1.12, 1, sc * 0.84);
        (fs.material as THREE.MeshBasicMaterial).opacity = 0.52 * (1 - 0.72 * hRatio);
      }
    }

    // Main body contact shadow shrinks cleanly to 35% at jump apex
    this.bodyShadow.scale.set(bodyShadowScale, 1, bodyShadowScale * 0.80);
    (this.bodyShadow.material as THREE.MeshBasicMaterial).opacity = bodyShadowOpacity;

    // Expression, 3-frame squash blink, saccadic / eye-line tracking & 4-viseme lip-sync
    const blinkAmt = opts.autoBlink ? evaluateDeterministicBlink(t, 17) : 0.0;
    const saccade = evaluateSaccadicGaze(t, 31);
    const headWorldX = baseRootPos.x + coords.head.x * this.root.scale.x;
    const headWorldY = baseRootPos.y + coords.head.y * this.root.scale.y;
    const eyeLine = opts.lookTarget
      ? computeEyeLineGaze(headWorldX, headWorldY, opts.lookTarget.x, opts.lookTarget.y, 0.95)
      : saccade;

    const finalGazeX = opts.lookTarget ? eyeLine.x + saccade.x * 0.14 : saccade.x;
    const finalGazeY =
      jumpGazeY !== null
        ? jumpGazeY
        : opts.lookTarget
        ? eyeLine.y + saccade.y * 0.12
        : saccade.y;

    const rms = opts.lipSyncDemo
      ? opts.envelopeVoiceRms && opts.envelopeVoiceRms > 0.02
        ? opts.envelopeVoiceRms
        : sampleSyntheticSpeechRms(t)
      : 0;
    const viseme = opts.lipSyncDemo ? evaluateLipSyncViseme(rms) : null;

    this.faceRenderer.render({
      species: 'human',
      expression: activeExpr,
      blinkAmt,
      gazeX: finalGazeX,
      gazeY: finalGazeY,
      visemeOverride: viseme,
    });

    this.motionArcGroup.visible = opts.showMotionArcs;
    return { jumpPhaseLabel };
  }

  dispose(): void {
    this.faceRenderer.dispose();
  }
}
