import * as THREE from 'three';
import type { ActionRegistry } from '../characters/ActionRegistry';
import { CardstockFactory, type CardstockStack } from './CardstockFactory';
import { FaceDiscRenderer } from './FaceDiscRenderer';
import {
  type ActionMode,
  type ExpressionId,
  PAPER_COLORS,
  computeDepthAttenuation,
  computeEyeLineGaze,
  constrainArmArc,
  evaluateBreathExpansion,
  evaluateCascadedExplodePulse,
  evaluateDeterministicBlink,
  evaluateFivePhaseJump,
  evaluateHeadLagTime,
  evaluateLipSyncViseme,
  evaluateSaccadicGaze,
  evaluateStackFanYaw,
  sampleSyntheticSpeechRms,
} from './paperKinematics';

interface DotBinding {
  id: number;
  name: string;
  boneName: string;
  secondaryBoneName?: string;
  secondaryBlend?: number;
  stack: CardstockStack;
  isFarSide: boolean;
  isHead?: boolean;
  isFoot?: boolean;
  isHand?: boolean;
  isShoulder?: boolean;
  side: -1 | 0 | 1;
  offsetY?: number;
}

const _tmpVecA = new THREE.Vector3();
const _tmpVecB = new THREE.Vector3();
const _camPos = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _toCam = new THREE.Vector3();
const _headQuat = new THREE.Quaternion();
const _targetQuat = new THREE.Quaternion();
const _dummyMat = new THREE.Matrix4();
const _upVec = new THREE.Vector3(0, 1, 0);

/**
 * Locked 13-Dot Canon Human rig driven by invisible Mixamo skeletal clips
 * (`base_silhouette.glb` + `ActionRegistry`).
 * Zero connecting limbs, zero bones rendered, beveled rainbow cardstock ring stacks,
 * dynamic ink expressions/visemes, far-side 15% depth darkening, and motion arc guides.
 */
export class PaperHumanRig {
  readonly root = new THREE.Group();
  readonly faceRenderer: FaceDiscRenderer;

  private readonly driverRoot: THREE.Object3D;
  private readonly mixer: THREE.AnimationMixer;
  private readonly lagDriverRoot: THREE.Object3D;
  private readonly lagMixer: THREE.AnimationMixer;
  private readonly actions = new Map<string, THREE.AnimationAction>();
  private readonly lagActions = new Map<string, THREE.AnimationAction>();
  private readonly bindings: DotBinding[] = [];
  private readonly headFaceMesh: THREE.Mesh;
  private readonly headStack: CardstockStack;
  private readonly hairTuftGroup: THREE.Group;
  private readonly bodyShadow: THREE.Mesh;
  private readonly footShadows: [THREE.Mesh, THREE.Mesh];
  private readonly motionArcGroup = new THREE.Group();
  private readonly factory: CardstockFactory;
  private readonly boneMap = new Map<string, THREE.Object3D>();
  private readonly lagHeadBone?: THREE.Object3D;

  private readonly baseJointR = 0.088;
  private readonly headR = 0.268; // ~3.0x canon head dot
  private readonly endEffectorR = 0.104; // ~1.18x canon doubled target rings
  private jumpHipBaseY = 0.90;
  private jumpFootBaseY = 0.05;

  constructor(registry: ActionRegistry, factory: CardstockFactory) {
    this.factory = factory;
    this.faceRenderer = new FaceDiscRenderer(512, 4);

    // Primary invisible Mixamo skeleton driver
    this.driverRoot = registry.instantiateHumanoidRoot();
    this.driverRoot.visible = false; // Strictly hidden: only drives dot transforms!
    this.driverRoot.traverse((o) => {
      if ((o as THREE.Object3D).name) this.boneMap.set(o.name, o);
    });
    this.root.add(this.driverRoot);
    this.mixer = new THREE.AnimationMixer(this.driverRoot);

    // Secondary invisible driver sampled 2 frames behind for authentic head bob lag
    this.lagDriverRoot = registry.instantiateHumanoidRoot();
    this.lagDriverRoot.visible = false;
    this.lagHeadBone = this.lagDriverRoot.getObjectByName('mixamorigHead');
    this.root.add(this.lagDriverRoot);
    this.lagMixer = new THREE.AnimationMixer(this.lagDriverRoot);

    for (const id of ['idle_shiver', 'walk', 'run', 'jump_base', 'laughing']) {
      const loaded = registry.getAction(id);
      if (loaded) {
        const a = this.mixer.clipAction(loaded.clip);
        a.loop = id === 'jump_base' ? THREE.LoopOnce : THREE.LoopRepeat;
        a.clampWhenFinished = true;
        this.actions.set(id, a);

        const la = this.lagMixer.clipAction(loaded.clip);
        la.loop = id === 'jump_base' ? THREE.LoopOnce : THREE.LoopRepeat;
        la.clampWhenFinished = true;
        this.lagActions.set(id, la);
      }
    }

    // Measure rest hip & foot height of jump_base at t=0 so vertical jump height isn't double-counted
    const jAct = this.actions.get('jump_base');
    if (jAct) {
      jAct.reset().play();
      jAct.enabled = true;
      jAct.weight = 1.0;
      jAct.time = 0;
      this.mixer.update(0);
      this.driverRoot.updateMatrixWorld(true);
      const hips = this.boneMap.get('mixamorigHips');
      const lF = this.boneMap.get('mixamorigLeftFoot');
      const rF = this.boneMap.get('mixamorigRightFoot');
      if (hips) {
        hips.getWorldPosition(_tmpVecA);
        this.jumpHipBaseY = _tmpVecA.y;
      }
      if (lF && rF) {
        lF.getWorldPosition(_tmpVecA);
        rF.getWorldPosition(_tmpVecB);
        this.jumpFootBaseY = Math.min(_tmpVecA.y, _tmpVecB.y);
      }
      this.mixer.stopAllAction();
    }

    // Build exact 13 canon rainbow cardstock dots
    const headBuilt = factory.buildRainbowHeadStack(this.headR, this.faceRenderer.texture, 'dot_01_head');
    this.headStack = headBuilt.stack;
    this.headFaceMesh = headBuilt.faceMesh;

    // Layered die-cut cardstock hair curls crowning the rainbow head ring
    this.hairTuftGroup = new THREE.Group();
    const tuftCoral = factory.createPaperMaterial('#DF6F52', 0.90);
    const tuftGold = factory.createPaperMaterial('#F0BA4C', 0.90);
    const tuftGeo = new THREE.CylinderGeometry(0.056, 0.056, 0.014, 22);
    tuftGeo.rotateX(Math.PI * 0.5);
    const tuftL = new THREE.Mesh(tuftGeo, tuftCoral);
    tuftL.scale.set(1.06, 0.88, 1);
    tuftL.position.set(-0.088, this.headR * 0.93, -0.012);
    const tuftC = new THREE.Mesh(tuftGeo, tuftGold);
    tuftC.scale.set(0.95, 1.05, 1);
    tuftC.position.set(-0.008, this.headR * 1.02, -0.004);
    const tuftR = new THREE.Mesh(tuftGeo, tuftCoral);
    tuftR.scale.set(0.84, 0.80, 1);
    tuftR.position.set(0.072, this.headR * 0.95, -0.014);
    this.hairTuftGroup.add(tuftL, tuftC, tuftR);
    this.headStack.add(this.hairTuftGroup);

    const defs: Array<{
      id: number;
      name: string;
      boneName: string;
      secondaryBoneName?: string;
      secondaryBlend?: number;
      stack: CardstockStack;
      side: -1 | 0 | 1;
      isHead?: boolean;
      isFoot?: boolean;
      isHand?: boolean;
      isShoulder?: boolean;
      offsetY?: number;
    }> = [
      // Dot 1: Head (3.0x 4-ring rainbow + cream face)
      { id: 1, name: 'Head', boneName: 'mixamorigHead', stack: this.headStack, side: 0, isHead: true, offsetY: 0.21 },
      // Dots 2-3: Shoulders (2-layer joint dots)
      {
        id: 2, name: 'LeftShoulder', boneName: 'mixamorigLeftArm',
        stack: factory.buildJointDot(this.baseJointR * 1.05, PAPER_COLORS.coral, PAPER_COLORS.sky, false, 'dot_02_sh_l'),
        side: -1, isShoulder: true,
      },
      {
        id: 3, name: 'RightShoulder', boneName: 'mixamorigRightArm',
        stack: factory.buildJointDot(this.baseJointR * 1.05, PAPER_COLORS.coral, PAPER_COLORS.gold, false, 'dot_03_sh_r'),
        side: 1, isShoulder: true,
      },
      // Dots 4-5: Elbows
      {
        id: 4, name: 'LeftElbow', boneName: 'mixamorigLeftForeArm',
        stack: factory.buildJointDot(this.baseJointR * 0.92, PAPER_COLORS.gold, PAPER_COLORS.green, false, 'dot_04_el_l'),
        side: -1,
      },
      {
        id: 5, name: 'RightElbow', boneName: 'mixamorigRightForeArm',
        stack: factory.buildJointDot(this.baseJointR * 0.92, PAPER_COLORS.gold, PAPER_COLORS.violet, false, 'dot_05_el_r'),
        side: 1,
      },
      // Dots 6-7: Hands (doubled concentric target rings 1.15x)
      {
        id: 6, name: 'LeftHand', boneName: 'mixamorigLeftHand',
        stack: factory.buildTargetRingDot(this.endEffectorR, PAPER_COLORS.coral, PAPER_COLORS.gold, PAPER_COLORS.sky, false, false, 'dot_06_hand_l'),
        side: -1, isHand: true,
      },
      {
        id: 7, name: 'RightHand', boneName: 'mixamorigRightHand',
        stack: factory.buildTargetRingDot(this.endEffectorR, PAPER_COLORS.coral, PAPER_COLORS.green, PAPER_COLORS.violet, false, false, 'dot_07_hand_r'),
        side: 1, isHand: true,
      },
      // Dots 8-9: Hips
      {
        id: 8, name: 'LeftHip', boneName: 'mixamorigLeftUpLeg',
        stack: factory.buildJointDot(this.baseJointR * 1.08, PAPER_COLORS.green, PAPER_COLORS.gold, false, 'dot_08_hip_l'),
        side: -1,
      },
      {
        id: 9, name: 'RightHip', boneName: 'mixamorigRightUpLeg',
        stack: factory.buildJointDot(this.baseJointR * 1.08, PAPER_COLORS.green, PAPER_COLORS.sky, false, 'dot_09_hip_r'),
        side: 1,
      },
      // Dots 10-11: Knees
      {
        id: 10, name: 'LeftKnee', boneName: 'mixamorigLeftLeg',
        stack: factory.buildJointDot(this.baseJointR * 0.95, PAPER_COLORS.sky, PAPER_COLORS.violet, false, 'dot_10_knee_l'),
        side: -1,
      },
      {
        id: 11, name: 'RightKnee', boneName: 'mixamorigRightLeg',
        stack: factory.buildJointDot(this.baseJointR * 0.95, PAPER_COLORS.sky, PAPER_COLORS.coral, false, 'dot_11_knee_r'),
        side: 1,
      },
      // Dots 12-13: Feet (oval-pitched doubled concentric target rings)
      {
        id: 12, name: 'LeftFoot', boneName: 'mixamorigLeftFoot', secondaryBoneName: 'mixamorigLeftToeBase', secondaryBlend: 0.42,
        stack: factory.buildTargetRingDot(this.endEffectorR * 1.12, PAPER_COLORS.coral, PAPER_COLORS.gold, PAPER_COLORS.green, false, true, 'dot_12_foot_l'),
        side: -1, isFoot: true,
      },
      {
        id: 13, name: 'RightFoot', boneName: 'mixamorigRightFoot', secondaryBoneName: 'mixamorigRightToeBase', secondaryBlend: 0.42,
        stack: factory.buildTargetRingDot(this.endEffectorR * 1.12, PAPER_COLORS.violet, PAPER_COLORS.sky, PAPER_COLORS.gold, false, true, 'dot_13_foot_r'),
        side: 1, isFoot: true,
      },
    ];

    defs.forEach((d) => {
      this.bindings.push({ ...d, isFarSide: false });
      this.root.add(d.stack);
    });

    // Soft grounded floor contact shadow + individual foot contact shadows
    this.bodyShadow = factory.createContactShadowMesh(0.46, 0.36);
    this.bodyShadow.position.set(0, 0.008, 0);
    this.root.add(this.bodyShadow);

    this.footShadows = [
      factory.createContactShadowMesh(0.18, 0.32),
      factory.createContactShadowMesh(0.18, 0.32),
    ];
    this.footShadows[0].position.y = 0.010;
    this.footShadows[1].position.y = 0.010;
    this.root.add(this.footShadows[0], this.footShadows[1]);

    // Delicate 3D pendulum swing & ballistic arc inspection overlay (hidden unless toggled)
    this._buildMotionArcGuides();
    this.motionArcGroup.visible = false;
    this.root.add(this.motionArcGroup);
  }

  private _buildMotionArcGuides(): void {
    const lineMat = new THREE.LineDashedMaterial({
      color: 0xf4efe0,
      transparent: true,
      opacity: 0.55,
      dashSize: 0.055,
      gapSize: 0.045,
    });
    const arcMat = new THREE.LineDashedMaterial({
      color: 0xf2b938,
      transparent: true,
      opacity: 0.72,
      dashSize: 0.07,
      gapSize: 0.05,
    });

    // Arm pendulum swing arc
    const makeArc = (cx: number, cy: number, cz: number, r: number, a0: number, a1: number, mat: THREE.LineDashedMaterial) => {
      const pts: THREE.Vector3[] = [];
      const steps = 28;
      for (let i = 0; i <= steps; i++) {
        const a = a0 + (a1 - a0) * (i / steps);
        pts.push(new THREE.Vector3(cx + Math.cos(a) * r, cy + Math.sin(a) * r, cz));
      }
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const line = new THREE.Line(geo, mat);
      line.computeLineDistances();
      return line;
    };

    // Delicate structural plumb lines & pendulum arcs matching PDF page 2 diagram
    this.motionArcGroup.add(
      makeArc(0.0, 1.32, -0.08, 0.52, -Math.PI * 0.85, -Math.PI * 0.15, lineMat),
      makeArc(0.0, 0.84, -0.08, 0.82, -Math.PI * 0.78, -Math.PI * 0.22, lineMat),
      makeArc(0.0, 0.05, -0.14, 1.15, Math.PI * 0.18, Math.PI * 0.82, arcMat)
    );

    // Subtle vertical center plumb axis
    const plumbGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0.02, -0.10),
      new THREE.Vector3(0, 1.98, -0.10),
    ]);
    const plumb = new THREE.Line(plumbGeo, lineMat);
    plumb.computeLineDistances();
    this.motionArcGroup.add(plumb);
  }

  getDotCount(): number {
    return this.bindings.length;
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
    const clipName =
      action === 'run' ? 'run' : action === 'walk' ? 'walk' : action === 'jump' ? 'jump_base' : 'idle_shiver';

    // Reset all actions deterministically
    this.mixer.stopAllAction();
    this.lagMixer.stopAllAction();
    this.actions.forEach((a) => {
      a.enabled = false;
      a.weight = 0;
    });
    this.lagActions.forEach((a) => {
      a.enabled = false;
      a.weight = 0;
    });

    const act = this.actions.get(clipName) ?? this.actions.values().next().value;
    const lagAct = this.lagActions.get(clipName) ?? this.lagActions.values().next().value;
    const clipDur = Math.max(0.1, act?.getClip().duration ?? 1.0);

    let yJumpOffset = 0;
    let headScaleX = 1.0;
    let headScaleY = 1.0;
    let bodyShadowScale = 1.0;
    let bodyShadowOpacity = 0.36;
    let jumpPhaseLabel: string | null = null;
    let jumpAutoExpr: ExpressionId | null = null;
    let jumpGazeY: number | null = null;
    let jumpStretchY = 1.0;
    let jumpArmLift = 0.0;
    let jumpKneeTuck = 0.0;
    let facingYaw = 0.08;
    let torsoLean = 0.0;
    let clipTime = ((t % clipDur) + clipDur) % clipDur;
    let lagClipTime = ((evaluateHeadLagTime(t, 24) % clipDur) + clipDur) % clipDur;

    if (action === 'walk') {
      facingYaw = 0.52; // Balanced 3/4 side view keeping face crisp & far-side dimming visible
      clipTime = ((t * 0.92) % clipDur + clipDur) % clipDur;
      lagClipTime = ((evaluateHeadLagTime(t * 0.92, 24) % clipDur) + clipDur) % clipDur;
    } else if (action === 'run') {
      facingYaw = 0.66;
      torsoLean = 0.28; // ~16 deg forward sprint lean
      clipTime = ((t * 1.15) % clipDur + clipDur) % clipDur;
      lagClipTime = ((evaluateHeadLagTime(t * 1.15, 24) % clipDur) + clipDur) % clipDur;
      // Footfall head squash-and-stretch (0.94 / 1.06)
      const strideWave = Math.abs(Math.sin((clipTime / clipDur) * Math.PI * 2));
      const impact = Math.pow(1 - strideWave, 3.0);
      headScaleY = 1.0 - 0.06 * impact;
      headScaleX = 1.0 + 0.06 * impact;
    } else if (action === 'jump') {
      facingYaw = 0.26;
      const jumpPeriod = 1.65;
      const u =
        opts.jumpUOverride !== null && opts.jumpUOverride !== undefined
          ? Math.max(0, Math.min(0.999, opts.jumpUOverride))
          : (((t % jumpPeriod) + jumpPeriod) % jumpPeriod) / jumpPeriod;
      const j = evaluateFivePhaseJump(u, 0.68);
      yJumpOffset = j.yOffset;
      headScaleX = j.headScaleX;
      headScaleY = j.headScaleY;
      bodyShadowScale = j.shadowScale;
      bodyShadowOpacity = j.shadowOpacity;
      jumpPhaseLabel = `${j.phase}. ${j.phaseLabel}`;
      jumpAutoExpr = j.autoExpression;
      jumpGazeY = j.gazeY;
      jumpStretchY = j.verticalStretch;
      jumpArmLift = j.armLift;
      jumpKneeTuck = j.kneeTuck;
      clipTime = Math.min(0.999, u) * clipDur;
      lagClipTime = Math.min(0.999, Math.max(0, u - 0.04)) * clipDur;
    } else {
      facingYaw = 0.06;
    }

    if (act) {
      act.reset().play();
      act.enabled = true;
      act.weight = 1.0;
      act.time = clipTime;
    }
    if (lagAct) {
      lagAct.reset().play();
      lagAct.enabled = true;
      lagAct.weight = 1.0;
      lagAct.time = lagClipTime;
    }

    this.driverRoot.position.set(0, 0, 0);
    this.driverRoot.rotation.set(torsoLean * 0.25, facingYaw, 0);
    this.lagDriverRoot.position.set(0, 0, 0);
    this.lagDriverRoot.rotation.set(torsoLean * 0.25, facingYaw, 0);

    this.mixer.update(0);
    this.lagMixer.update(0);
    this.driverRoot.updateMatrixWorld(true);
    this.lagDriverRoot.updateMatrixWorld(true);

    // Measure lowest foot bone Y so grounded stances always kiss y = 0 cleanly;
    // during jump, cancel the clip's own root-hips Y lift so evaluateFivePhaseJump owns height cleanly.
    const lFootB = this.boneMap.get('mixamorigLeftFoot');
    const rFootB = this.boneMap.get('mixamorigRightFoot');
    const hipsBone = this.boneMap.get('mixamorigHips');
    let groundLift = 0;
    if (lFootB && rFootB && action !== 'jump') {
      lFootB.getWorldPosition(_tmpVecA);
      rFootB.getWorldPosition(_tmpVecB);
      groundLift = -Math.min(_tmpVecA.y, _tmpVecB.y) + 0.06;
    } else if (action === 'jump') {
      let clipHipDelta = 0;
      if (hipsBone) {
        hipsBone.getWorldPosition(_tmpVecA);
        clipHipDelta = _tmpVecA.y - this.jumpHipBaseY;
      }
      groundLift = -this.jumpFootBaseY + 0.06 - clipHipDelta;
    }

    // Camera basis for billboard orientation and far-side depth dimming
    camera.getWorldPosition(_camPos);
    camera.getWorldDirection(_toCam).negate();
    _camRight.crossVectors(_upVec, _toCam).normalize();
    const breath = action === 'idle' ? evaluateBreathExpansion(t) : 0.0;
    const baseRootPos = this.root.position;
    const pulseEnabled = opts.pulseZEnabled ?? true;
    const manualOverride = opts.manualExplode ?? null;

    // Sample hips depth and X center in local space for true outward clearance polarity
    let centerCamDepth = 0;
    let torsoCenterX = 0;
    if (hipsBone) {
      hipsBone.getWorldPosition(_tmpVecA);
      centerCamDepth = _tmpVecA.clone().sub(_camPos).dot(_toCam);
      this.root.worldToLocal(_tmpVecA);
      torsoCenterX = _tmpVecA.x;
    }

    // Track shoulder world/local pivots first so arm dots obey exact arc radii from shoulders
    const shoulderAnchors = new Map<'L' | 'R', { x: number; y: number }>();
    const elbowAnchors = new Map<'L' | 'R', { x: number; y: number }>();

    // Determine active expression early so rim sheen & micro-squash respond cleanly
    const activeExpr: ExpressionId =
      action === 'jump' && opts.expression === 'neutral' && jumpAutoExpr
        ? jumpAutoExpr
        : action === 'run' && opts.expression === 'neutral'
        ? 'sprint'
        : opts.expression;
    const sheenAmt =
      activeExpr === 'laugh'
        ? 0.14
        : activeExpr === 'shout'
        ? 0.10
        : action === 'jump' && opts.jumpUOverride !== null && opts.jumpUOverride !== undefined && opts.jumpUOverride > 0.34 && opts.jumpUOverride < 0.66
        ? 0.15
        : 0;
    const sheenTint = activeExpr === 'shout' ? '#FFBDA0' : '#FFE4A6';

    // Subtle idle contrapposto sway (gentle weight shift right-to-left)
    const weightShift = action === 'idle' ? 0.022 + Math.sin(t * 1.15) * 0.012 : 0;
    const headLocalPos = { x: torsoCenterX, y: 1.66 };

    // Order bindings logically: head -> shoulders -> elbows -> hands -> hips -> knees -> feet
    let footShadowIdx = 0;
    for (let idx = 0; idx < this.bindings.length; idx++) {
      const b = this.bindings[idx];
      const bone = this.boneMap.get(b.boneName);
      if (!bone) continue;
      bone.getWorldPosition(_tmpVecA);

      if (b.secondaryBoneName && b.secondaryBlend) {
        const sb = this.boneMap.get(b.secondaryBoneName);
        if (sb) {
          sb.getWorldPosition(_tmpVecB);
          _tmpVecA.lerp(_tmpVecB, b.secondaryBlend);
        }
      }

      this.root.worldToLocal(_tmpVecA);

      // Apply 2-frame lagged vertical bob to Dot 1 head during walk/run
      if (b.isHead && this.lagHeadBone && (action === 'walk' || action === 'run')) {
        this.lagHeadBone.getWorldPosition(_tmpVecB);
        this.root.worldToLocal(_tmpVecB);
        _tmpVecA.y = _tmpVecA.y * 0.45 + _tmpVecB.y * 0.55;
      }

      // Forward sprint lean applied in Z-facing-right space
      if (action === 'run') {
        const hipRef = 0.88;
        const dy = Math.max(0, _tmpVecA.y - hipRef);
        _tmpVecA.x += Math.sin(torsoLean) * dy * 0.65;
      }

      // 5-phase jump vertical stretch, arm throw & knee tuck (using true outward X sign!)
      if (action === 'jump') {
        const hipY = 0.85;
        _tmpVecA.y = hipY + (_tmpVecA.y - hipY) * jumpStretchY;
        const outSign = b.boneName.includes('Left') ? 1 : -1;
        if (b.isHand) {
          _tmpVecA.y += jumpArmLift * 0.56;
          _tmpVecA.x += outSign * jumpArmLift * 0.24;
        }
        if (b.isFoot || b.name.includes('Knee')) {
          _tmpVecA.y += jumpKneeTuck * (b.isFoot ? 0.24 : 0.14);
        }
      }

      _tmpVecA.y += groundLift + yJumpOffset + (b.offsetY ?? 0);

      const isLeftBone = b.boneName.includes('Left');
      const sideKey: 'L' | 'R' = isLeftBone ? 'L' : 'R';
      const sideSign: -1 | 1 = isLeftBone ? 1 : -1; // Mixamo facing +Z: Left = +X, Right = -X

      if (action === 'idle') {
        // Open, graceful contrapposto A-stance with smooth un-clamped shoulder breathing
        // and arc-preserved arm hangs leaving wide negative space clear of the hips!
        const armSwing = Math.sin(t * 1.9 + (isLeftBone ? 0 : 0.45)) * 0.022;
        const shoulderYBase = 1.44 + breath * 1.05 + (isLeftBone ? 0.014 : -0.012);
        const shoulderXBase = torsoCenterX + weightShift + sideSign * (0.295 + breath * 0.65);

        if (b.isHead) {
          _tmpVecA.x = torsoCenterX + weightShift * 0.55;
          _tmpVecA.y = 1.78 + breath * 0.9 + Math.sin((t * Math.PI * 2) / 3.0) * 0.012;
          headLocalPos.x = _tmpVecA.x;
          headLocalPos.y = _tmpVecA.y;
        } else if (b.isShoulder) {
          _tmpVecA.x = shoulderXBase;
          _tmpVecA.y = shoulderYBase;
          shoulderAnchors.set(sideKey, { x: _tmpVecA.x, y: _tmpVecA.y });
        } else if (b.name.includes('Elbow')) {
          const sh = shoulderAnchors.get(sideKey) ?? { x: shoulderXBase, y: shoulderYBase };
          const targetAngle = sideSign * (isLeftBone ? 0.46 : 0.40) + armSwing * 0.65;
          const upperLen = 0.31;
          _tmpVecA.x = sh.x + Math.sin(targetAngle) * upperLen;
          _tmpVecA.y = sh.y - Math.cos(targetAngle) * upperLen;
          elbowAnchors.set(sideKey, { x: _tmpVecA.x, y: _tmpVecA.y });
        } else if (b.isHand) {
          const el = elbowAnchors.get(sideKey) ?? {
            x: shoulderXBase + sideSign * 0.14,
            y: shoulderYBase - 0.28,
          };
          const forearmAngle = sideSign * (isLeftBone ? 0.36 : 0.30) + armSwing;
          const foreLen = 0.295;
          _tmpVecA.x = el.x + Math.sin(forearmAngle) * foreLen;
          _tmpVecA.y = el.y - Math.cos(forearmAngle) * foreLen;
        } else if (b.name.includes('Hip')) {
          _tmpVecA.x = torsoCenterX + weightShift * 0.9 + sideSign * 0.145;
          _tmpVecA.y = 0.94 + (isLeftBone ? -0.018 : 0.014);
        } else if (b.name.includes('Knee')) {
          _tmpVecA.x = torsoCenterX + weightShift * 0.4 + sideSign * (isLeftBone ? 0.19 : 0.165);
          _tmpVecA.y = 0.52 + (isLeftBone ? 0.012 : 0.0);
        } else if (b.isFoot) {
          _tmpVecA.x = torsoCenterX + sideSign * (isLeftBone ? 0.23 : 0.195);
          _tmpVecA.y = 0.068;
        }
      } else {
        // Walk / Run / Jump: arc-constrained shoulder->elbow->hand spacing keeping hands unmistakably clear
        if (b.isHead) {
          headLocalPos.x = _tmpVecA.x;
          headLocalPos.y = _tmpVecA.y;
        } else if (b.isShoulder) {
          const delta = Math.max(Math.abs(_tmpVecA.x - torsoCenterX), 0.245);
          _tmpVecA.x = torsoCenterX + sideSign * delta;
          shoulderAnchors.set(sideKey, { x: _tmpVecA.x, y: _tmpVecA.y });
        } else if (b.name.includes('Elbow')) {
          const sh = shoulderAnchors.get(sideKey) ?? { x: torsoCenterX + sideSign * 0.25, y: 1.40 };
          const constrained = constrainArmArc(
            sh.x,
            sh.y,
            _tmpVecA.x + sideSign * 0.06,
            _tmpVecA.y,
            0.24,
            0.34,
            torsoCenterX,
            0.32,
            sideSign
          );
          _tmpVecA.x = constrained.x;
          _tmpVecA.y = constrained.y;
          elbowAnchors.set(sideKey, { x: _tmpVecA.x, y: _tmpVecA.y });
        } else if (b.isHand) {
          const el = elbowAnchors.get(sideKey) ?? { x: torsoCenterX + sideSign * 0.34, y: 1.12 };
          const constrained = constrainArmArc(
            el.x,
            el.y,
            _tmpVecA.x + sideSign * 0.10,
            _tmpVecA.y,
            0.23,
            0.34,
            torsoCenterX,
            0.39,
            sideSign
          );
          _tmpVecA.x = constrained.x;
          _tmpVecA.y = constrained.y;
        }
      }

      if (b.isFoot && (action === 'walk' || action === 'run')) {
        _tmpVecA.y = Math.max(0.088, _tmpVecA.y);
      }
      b.stack.position.copy(_tmpVecA);

      // Cascaded accordion Z-wave ripple during 30%-50% creative pulse (uniform CAD on manual slider)
      const dotExplode = evaluateCascadedExplodePulse(
        opts.explodedAmount,
        t,
        idx,
        this.bindings.length,
        pulseEnabled,
        manualOverride
      );

      // Camera-facing billboard with smooth oblique fan (gentle shimmer at 30-50%, full fan at 100%)
      _dummyMat.lookAt(_camPos, _tmpVecA.clone().add(baseRootPos), _upVec);
      _targetQuat.setFromRotationMatrix(_dummyMat);
      b.stack.quaternion.copy(_targetQuat);
      const fanYaw = evaluateStackFanYaw(dotExplode);
      if (fanYaw > 0.002) {
        b.stack.rotateY(-fanYaw);
      }

      if (b.isHead) {
        const lookTurn = opts.lookTarget
          ? Math.max(-0.14, Math.min(0.14, (opts.lookTarget.x - (baseRootPos.x + _tmpVecA.x)) * 0.045))
          : 0;
        const subtleTilt = Math.sin(t * 1.1) * (action === 'idle' ? 0.045 : 0.025) - lookTurn;
        _headQuat.setFromAxisAngle(new THREE.Vector3(0, 0, 1), subtleTilt);
        b.stack.quaternion.multiply(_headQuat);
        // Subtle laugh bounce micro-squash
        const laughSquash = activeExpr === 'laugh' ? Math.sin(t * 11.5) * 0.022 : 0;
        b.stack.scale.set(headScaleX + laughSquash, headScaleY - laughSquash, 1.0);
        this.factory.applyExplosion(b.stack, dotExplode, this.headFaceMesh);
      } else if (b.isFoot) {
        const walkPitch =
          action === 'walk' || action === 'run'
            ? Math.sin((clipTime / clipDur) * Math.PI * 2 + (b.side < 0 ? 0 : Math.PI)) * 0.28
            : action === 'jump'
            ? -jumpArmLift * 0.35
            : isLeftBone
            ? 0.04
            : -0.02;
        _headQuat.setFromAxisAngle(new THREE.Vector3(0, 0, 1), walkPitch);
        b.stack.quaternion.multiply(_headQuat);
        b.stack.scale.set(1.16, 0.56, 1.0);
        this.factory.applyExplosion(b.stack, dotExplode);
      } else {
        b.stack.scale.setScalar(1.0);
        this.factory.applyExplosion(b.stack, dotExplode);
      }

      // Compute depth relative to center torso for 12-18% far-side darkening
      _tmpVecB.copy(_tmpVecA).add(baseRootPos).sub(_camPos);
      const dotCamDepth = _tmpVecB.dot(_toCam);
      const relativeDepth = centerCamDepth - dotCamDepth;
      const dim = b.isHead ? 1.0 : computeDepthAttenuation(relativeDepth, 0.32, 0.16);
      this.factory.applyDimming(b.stack, dim);
      this.factory.applyRimSheen(b.stack, b.isHead ? sheenAmt : sheenAmt * 0.55, sheenTint);

      // Update per-foot contact shadows cleanly on ground mat
      if (b.isFoot && footShadowIdx < 2) {
        const fs = this.footShadows[footShadowIdx++];
        const footH = Math.max(0, _tmpVecA.y - 0.06);
        const hRatio = Math.min(1, footH / 0.9);
        const s = 1.0 - 0.62 * hRatio;
        fs.position.set(_tmpVecA.x, 0.011, _tmpVecA.z);
        fs.scale.set(s * 1.15, 1, s * 0.85);
        (fs.material as THREE.MeshBasicMaterial).opacity = 0.34 * (1 - 0.72 * hRatio);
      }
    }

    // Main body shadow shrinks dynamically to 35% at jump apex
    this.bodyShadow.scale.set(bodyShadowScale, 1, bodyShadowScale * 0.82);
    (this.bodyShadow.material as THREE.MeshBasicMaterial).opacity = bodyShadowOpacity;

    // Expression, auto-blink, eye-line gaze (toward encounter target if set, else natural saccades) & lip-sync viseme
    const blinkAmt = opts.autoBlink ? evaluateDeterministicBlink(t, 17) : 0.0;
    const saccade = evaluateSaccadicGaze(t, 31);
    const eyeLine = opts.lookTarget
      ? computeEyeLineGaze(
          baseRootPos.x + headLocalPos.x,
          baseRootPos.y + headLocalPos.y,
          opts.lookTarget.x,
          opts.lookTarget.y,
          0.95
        )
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
