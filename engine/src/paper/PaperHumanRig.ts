import * as THREE from 'three';
import type { ActionRegistry } from '../characters/ActionRegistry';
import { CardstockFactory, type CardstockStack } from './CardstockFactory';
import { FaceDiscRenderer } from './FaceDiscRenderer';
import {
  type ActionMode,
  type ExpressionId,
  PAPER_COLORS,
  computeDepthAttenuation,
  computeOutwardArmOffset,
  evaluateBreathExpansion,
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

    // Subtle die-cut hair tuft silhouette tab peeking above head ring (echoing storybook PDF)
    this.hairTuftGroup = new THREE.Group();
    const tuftMat = factory.createPaperMaterial('#E07A55', 0.90);
    const tuftGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.016, 20);
    tuftGeo.rotateX(Math.PI * 0.5);
    const tuftL = new THREE.Mesh(tuftGeo, tuftMat);
    tuftL.position.set(-0.085, this.headR * 0.92, -0.01);
    const tuftR = new THREE.Mesh(tuftGeo, tuftMat);
    tuftR.scale.set(0.82, 0.82, 1);
    tuftR.position.set(0.065, this.headR * 0.97, -0.01);
    this.hairTuftGroup.add(tuftL, tuftR);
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

    // Sample hips depth and X center in local space for true outward clearance polarity
    let centerCamDepth = 0;
    let torsoCenterX = 0;
    if (hipsBone) {
      hipsBone.getWorldPosition(_tmpVecA);
      centerCamDepth = _tmpVecA.clone().sub(_camPos).dot(_toCam);
      this.root.worldToLocal(_tmpVecA);
      torsoCenterX = _tmpVecA.x;
    }

    let footShadowIdx = 0;
    for (const b of this.bindings) {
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

      // Convert world position to local rig space so root transform stays neutral
      this.root.worldToLocal(_tmpVecA);

      // Apply 2-frame lagged vertical bob to Dot 1 head during walk/run
      if (b.isHead && this.lagHeadBone && (action === 'walk' || action === 'run')) {
        this.lagHeadBone.getWorldPosition(_tmpVecB);
        this.root.worldToLocal(_tmpVecB);
        _tmpVecA.y = _tmpVecA.y * 0.45 + _tmpVecB.y * 0.55;
      }

      // Breathing shoulder expansion (2-3% on 3s sine cycle)
      if (b.isShoulder && action === 'idle') {
        _tmpVecA.x += Math.sign(_tmpVecA.x || b.side) * breath * 0.8;
        _tmpVecA.y += breath * 0.9;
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
        const outSign = _tmpVecA.x >= torsoCenterX ? 1 : -1;
        if (b.isHand) {
          _tmpVecA.y += jumpArmLift * 0.56;
          _tmpVecA.x += outSign * jumpArmLift * 0.22;
        }
        if (b.isFoot || b.name.includes('Knee')) {
          _tmpVecA.y += jumpKneeTuck * (b.isFoot ? 0.24 : 0.14);
        }
      }

      // Crisp idle slight head bob & natural stance poise
      if (b.isHead && action === 'idle') {
        _tmpVecA.y += Math.sin((t * Math.PI * 2) / 3.0) * 0.012;
      }

      _tmpVecA.y += groundLift + yJumpOffset + (b.offsetY ?? 0);

      // Guaranteed outward anatomical separation across ALL 13 dots so hands/elbows
      // NEVER fold inside the torso or overlap the hips!
      if (action === 'idle') {
        const sway = Math.sin(t * 2.1 + (b.boneName.includes('Left') ? 0 : Math.PI * 0.18)) * 0.018;
        const isLeftBone = b.boneName.includes('Left');
        const sideSign = isLeftBone ? 1 : -1; // Mixamo facing +Z: Left = +X, Right = -X
        if (b.isShoulder) {
          _tmpVecA.x = torsoCenterX + sideSign * (0.295 + breath * 0.8);
          _tmpVecA.y = Math.max(_tmpVecA.y, 1.43);
        } else if (b.name.includes('Elbow')) {
          _tmpVecA.x = torsoCenterX + sideSign * (0.445 + sway * 0.5);
          _tmpVecA.y = 1.15 + breath * 0.5;
        } else if (b.isHand) {
          _tmpVecA.x = torsoCenterX + sideSign * (0.575 + sway);
          _tmpVecA.y = 0.88 + Math.cos(t * 2.1) * 0.02;
        } else if (b.name.includes('Hip')) {
          _tmpVecA.x = torsoCenterX + sideSign * 0.145;
        } else if (b.name.includes('Knee')) {
          _tmpVecA.x = torsoCenterX + sideSign * 0.165;
        } else if (b.isFoot) {
          _tmpVecA.x = torsoCenterX + sideSign * 0.19;
        }
      } else {
        // Walk / Run / Jump: use real bone X relative to torsoCenterX so hands always clear hips
        if (b.isShoulder) {
          _tmpVecA.x = computeOutwardArmOffset(_tmpVecA.x, torsoCenterX, 0.23, 0.03);
        } else if (b.name.includes('Elbow')) {
          _tmpVecA.x = computeOutwardArmOffset(_tmpVecA.x, torsoCenterX, 0.30, 0.06);
        } else if (b.isHand) {
          _tmpVecA.x = computeOutwardArmOffset(_tmpVecA.x, torsoCenterX, 0.36, 0.10);
        }
      }

      b.stack.position.copy(_tmpVecA);

      // Camera-facing billboard with smooth oblique fan (gentle shimmer at 30-50%, full fan at 100%)
      _dummyMat.lookAt(_camPos, _tmpVecA.clone().add(baseRootPos), _upVec);
      _targetQuat.setFromRotationMatrix(_dummyMat);
      b.stack.quaternion.copy(_targetQuat);
      const fanYaw = evaluateStackFanYaw(opts.explodedAmount);
      if (fanYaw > 0.002) {
        b.stack.rotateY(-fanYaw);
      }

      if (b.isHead) {
        const subtleTilt = Math.sin(t * 1.1) * (action === 'idle' ? 0.05 : 0.03);
        _headQuat.setFromAxisAngle(new THREE.Vector3(0, 0, 1), subtleTilt);
        b.stack.quaternion.multiply(_headQuat);
        b.stack.scale.set(headScaleX, headScaleY, 1.0);
        this.factory.applyExplosion(b.stack, opts.explodedAmount, this.headFaceMesh);
      } else if (b.isFoot) {
        // Sleek oval-pitched foot discs echoing the PDF Expression & Stride Sheet
        const walkPitch =
          action === 'walk' || action === 'run'
            ? Math.sin((clipTime / clipDur) * Math.PI * 2 + (b.side < 0 ? 0 : Math.PI)) * 0.28
            : action === 'jump'
            ? -jumpArmLift * 0.35
            : 0.0;
        _headQuat.setFromAxisAngle(new THREE.Vector3(0, 0, 1), walkPitch);
        b.stack.quaternion.multiply(_headQuat);
        b.stack.scale.set(1.16, 0.56, 1.0);
        this.factory.applyExplosion(b.stack, opts.explodedAmount);
      } else {
        b.stack.scale.setScalar(1.0);
        this.factory.applyExplosion(b.stack, opts.explodedAmount);
      }

      // Compute depth relative to center torso for 12-18% far-side darkening
      _tmpVecB.copy(_tmpVecA).add(baseRootPos).sub(_camPos);
      const dotCamDepth = _tmpVecB.dot(_toCam);
      const relativeDepth = centerCamDepth - dotCamDepth; // negative = farther from camera
      const dim = b.isHead ? 1.0 : computeDepthAttenuation(relativeDepth, 0.32, 0.16);
      this.factory.applyDimming(b.stack, dim);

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

    // Expression, auto-blink, saccadic gaze & lip-sync viseme update
    const blinkAmt = opts.autoBlink ? evaluateDeterministicBlink(t, 17) : 0.0;
    const gaze = evaluateSaccadicGaze(t, 31);
    const activeExpr: ExpressionId =
      action === 'jump' && opts.expression === 'neutral' && jumpAutoExpr
        ? jumpAutoExpr
        : action === 'run' && opts.expression === 'neutral'
        ? 'sprint'
        : opts.expression;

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
      gazeX: gaze.x,
      gazeY: jumpGazeY !== null ? jumpGazeY : gaze.y,
      visemeOverride: viseme,
    });

    this.motionArcGroup.visible = opts.showMotionArcs;
    return { jumpPhaseLabel };
  }

  dispose(): void {
    this.faceRenderer.dispose();
  }
}
