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
  evaluateCascadedExplodePulse,
  evaluateDeterministicBlink,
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
}

const _camPos = new THREE.Vector3();
const _toCam = new THREE.Vector3();
const _upVec = new THREE.Vector3(0, 1, 0);
const _lookMat = new THREE.Matrix4();
const _tmpA = new THREE.Vector3();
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
    stack.rotateZ(roll);
  }
}

function buildMotionArcs(radiusX: number, centerY: number, colorHex = 0xf4efe0): THREE.Group {
  const g = new THREE.Group();
  const mat = new THREE.LineDashedMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.56,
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
 * Dog / Quadruped (16 disconnected cardstock dots) driven by invisible `hound_wolf.glb`.
 */
export class PaperDogRig {
  readonly root = new THREE.Group();
  readonly faceRenderer: FaceDiscRenderer;
  private readonly driverRoot: THREE.Object3D;
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<string, THREE.AnimationAction>();
  private readonly bindings: Array<{ bone: THREE.Object3D; stack: CardstockStack; isHead?: boolean; isPaw?: boolean; offsetY?: number }> = [];
  private readonly headFaceMesh?: THREE.Mesh;
  private readonly shadow: THREE.Mesh;
  private readonly motionArcs: THREE.Group;
  private readonly factory: CardstockFactory;

  constructor(houndGltf: { scene: THREE.Object3D; animations: THREE.AnimationClip[] }, factory: CardstockFactory) {
    this.factory = factory;
    this.faceRenderer = new FaceDiscRenderer(512, 4);
    this.driverRoot = houndGltf.scene;
    this.driverRoot.visible = false;
    this.driverRoot.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).visible = false;
    });
    this.root.add(this.driverRoot);

    this.mixer = new THREE.AnimationMixer(this.driverRoot);
    for (const clip of houndGltf.animations) {
      const a = this.mixer.clipAction(clip);
      a.loop = clip.name === 'pounce' ? THREE.LoopOnce : THREE.LoopRepeat;
      a.clampWhenFinished = true;
      this.actions.set(clip.name, a);
    }

    const jointSpecs: Array<{ boneName: string; kind: 'head' | 'spine' | 'hip' | 'paw' | 'tail' | 'jaw'; r: number; c1: string; c2: string }> = [
      { boneName: 'Hound_Head', kind: 'head', r: 0.23, c1: PAPER_COLORS.coral, c2: PAPER_COLORS.gold },
      { boneName: 'Hound_Jaw', kind: 'jaw', r: 0.08, c1: PAPER_COLORS.gold, c2: PAPER_COLORS.cream },
      { boneName: 'Hound_Neck', kind: 'spine', r: 0.11, c1: PAPER_COLORS.coral, c2: PAPER_COLORS.gold },
      { boneName: 'Hound_Chest', kind: 'spine', r: 0.135, c1: PAPER_COLORS.gold, c2: PAPER_COLORS.green },
      { boneName: 'Hound_Spine', kind: 'spine', r: 0.125, c1: PAPER_COLORS.green, c2: PAPER_COLORS.sky },
      { boneName: 'Hound_Hips', kind: 'hip', r: 0.13, c1: PAPER_COLORS.sky, c2: PAPER_COLORS.violet },
      { boneName: 'Hound_FrontUpLeg_L', kind: 'hip', r: 0.086, c1: PAPER_COLORS.coral, c2: PAPER_COLORS.gold },
      { boneName: 'Hound_FrontLeg_L', kind: 'paw', r: 0.095, c1: PAPER_COLORS.coral, c2: PAPER_COLORS.sky },
      { boneName: 'Hound_FrontUpLeg_R', kind: 'hip', r: 0.086, c1: PAPER_COLORS.coral, c2: PAPER_COLORS.gold },
      { boneName: 'Hound_FrontLeg_R', kind: 'paw', r: 0.095, c1: PAPER_COLORS.gold, c2: PAPER_COLORS.green },
      { boneName: 'Hound_RearUpLeg_L', kind: 'hip', r: 0.088, c1: PAPER_COLORS.green, c2: PAPER_COLORS.sky },
      { boneName: 'Hound_RearLeg_L', kind: 'paw', r: 0.095, c1: PAPER_COLORS.sky, c2: PAPER_COLORS.violet },
      { boneName: 'Hound_RearUpLeg_R', kind: 'hip', r: 0.088, c1: PAPER_COLORS.green, c2: PAPER_COLORS.sky },
      { boneName: 'Hound_RearLeg_R', kind: 'paw', r: 0.095, c1: PAPER_COLORS.violet, c2: PAPER_COLORS.gold },
      { boneName: 'Hound_Tail0', kind: 'tail', r: 0.072, c1: PAPER_COLORS.violet, c2: PAPER_COLORS.gold },
      { boneName: 'Hound_Tail1', kind: 'tail', r: 0.064, c1: PAPER_COLORS.coral, c2: PAPER_COLORS.cream },
    ];

    for (const sp of jointSpecs) {
      const bone = this.driverRoot.getObjectByName(sp.boneName);
      if (!bone) continue;
      let stack: CardstockStack;
      if (sp.kind === 'head') {
        const built = factory.buildRainbowHeadStack(sp.r, this.faceRenderer.texture, 'dog_head');
        stack = built.stack;
        this.headFaceMesh = built.faceMesh;
        // Die-cut dog ear discs flanking head
        const earL = factory.buildJointDot(0.088, PAPER_COLORS.coral, PAPER_COLORS.gold, false, 'dog_ear_l');
        earL.position.set(-0.18, 0.16, -0.02);
        const earR = factory.buildJointDot(0.088, PAPER_COLORS.coral, PAPER_COLORS.gold, false, 'dog_ear_r');
        earR.position.set(0.18, 0.16, -0.02);
        stack.add(earL, earR);
        this.bindings.push({ bone, stack, isHead: true, offsetY: 0.04 });
      } else if (sp.kind === 'paw') {
        stack = factory.buildTargetRingDot(sp.r, sp.c1, sp.c2, PAPER_COLORS.gold, false, false, sp.boneName);
        this.bindings.push({ bone, stack, isPaw: true });
      } else {
        stack = factory.buildJointDot(sp.r, sp.c1, sp.c2, false, sp.boneName);
        this.bindings.push({ bone, stack });
      }
      this.root.add(stack);
    }

    this.shadow = factory.createContactShadowMesh(0.76, 0.36);
    this.shadow.position.set(0, 0.008, 0);
    this.root.add(this.shadow);

    this.motionArcs = buildMotionArcs(0.85, 0.45, 0xf2b938);
    this.motionArcs.visible = false;
    this.root.add(this.motionArcs);
  }

  getDotCount(): number {
    return this.bindings.length;
  }

  evaluateAt(t: number, action: ActionMode, camera: THREE.Camera, opts: CreatureEvalOptions): { jumpPhaseLabel: string | null } {
    this.mixer.stopAllAction();
    this.actions.forEach((a) => {
      a.enabled = false;
      a.weight = 0;
    });

    const clipName =
      action === 'jump' ? 'pounce' : action === 'run' ? 'prowl' : action === 'walk' ? 'prowl' : 'halt_snarl';
    const act = this.actions.get(clipName) ?? this.actions.values().next().value;
    const dur = Math.max(0.1, act?.getClip().duration ?? 1.0);

    let yOff = 0;
    let shScale = 1.0;
    let jumpPhaseLabel: string | null = null;
    let cTime = ((t % dur) + dur) % dur;

    if (action === 'run') {
      cTime = ((t * 1.9) % dur + dur) % dur;
      this.driverRoot.rotation.set(0, -0.18, 0);
    } else if (action === 'walk') {
      cTime = ((t * 1.1) % dur + dur) % dur;
      this.driverRoot.rotation.set(0, -0.22, 0);
    } else if (action === 'jump') {
      const u = ((t % 1.45) + 1.45) % 1.45 / 1.45;
      const j = evaluateFivePhaseJump(u, 0.56);
      yOff = j.yOffset;
      shScale = j.shadowScale;
      cTime = Math.min(0.999, u) * dur;
      jumpPhaseLabel = `${j.phase}. ${j.phaseLabel}`;
      this.driverRoot.rotation.set(0, -0.16, 0);
    } else {
      this.driverRoot.rotation.set(0, -0.28, 0);
    }

    if (act) {
      act.reset().play();
      act.enabled = true;
      act.weight = 1.0;
      act.time = cTime;
    }
    this.driverRoot.position.set(0, 0, 0);
    this.driverRoot.scale.setScalar(1.0);
    this.mixer.update(0);
    this.driverRoot.updateMatrixWorld(true);

    let minY = Infinity;
    for (const b of this.bindings) {
      b.bone.getWorldPosition(_tmpA);
      if (b.isPaw) minY = Math.min(minY, _tmpA.y);
    }
    const groundLift = Number.isFinite(minY) ? -minY + 0.08 : 0;

    camera.getWorldPosition(_camPos);
    camera.getWorldDirection(_toCam).negate();
    const centerDepth = this.root.position.clone().sub(_camPos).dot(_toCam);

    const pulseEnabled = opts.pulseZEnabled ?? true;
    const manualOverride = opts.manualExplode ?? null;
    const wagOffset = opts.expression === 'laugh' ? Math.sin(t * 12.5) * 0.14 : Math.sin(t * 5.2) * 0.04;
    const headTilt = opts.expression === 'laugh' ? Math.sin(t * 4.5) * 0.09 : opts.expression === 'curious' ? 0.08 : 0;
    let headWorldX = this.root.position.x;
    let headWorldY = this.root.position.y + 0.72;

    for (let i = 0; i < this.bindings.length; i++) {
      const b = this.bindings[i];
      b.bone.getWorldPosition(_tmpA);
      this.root.worldToLocal(_tmpA);
      _tmpA.y += groundLift + yOff + (b.offsetY ?? 0);
      if (b.bone.name.includes('Tail')) {
        _tmpA.y += Math.abs(wagOffset) * 0.65;
        _tmpA.x += wagOffset * (b.bone.name.endsWith('1') ? 1.2 : 0.6);
      }
      b.stack.position.copy(_tmpA);
      if (b.isHead) {
        headWorldX = this.root.position.x + _tmpA.x * this.root.scale.x;
        headWorldY = this.root.position.y + _tmpA.y * this.root.scale.y;
      }
      const dotExplode = evaluateCascadedExplodePulse(opts.explodedAmount, t, i, this.bindings.length, pulseEnabled, manualOverride);
      billboardStack(b.stack, camera, b.isHead ? headTilt : 0, dotExplode);

      const d = b.stack.getWorldPosition(_tmpB).sub(_camPos).dot(_toCam);
      this.factory.applyDimming(b.stack, b.isHead ? 1.0 : computeDepthAttenuation(centerDepth - d, 0.35, 0.16));
      this.factory.applyExplosion(b.stack, dotExplode, b.isHead ? this.headFaceMesh : undefined);
      this.factory.applyRimSheen(b.stack, opts.expression === 'laugh' ? 0.10 : 0, '#FFE3A8');
    }

    this.shadow.visible = this.root.position.y <= 0.22;
    this.shadow.scale.set(shScale, 1, shScale * 0.72);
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
 * King Cobra (14 disconnected tapering spine/hood dots) driven by invisible `king_cobra.glb`.
 */
export class PaperCobraRig {
  readonly root = new THREE.Group();
  readonly faceRenderer: FaceDiscRenderer;
  private readonly driverRoot: THREE.Object3D;
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<string, THREE.AnimationAction>();
  private readonly bindings: Array<{ bone: THREE.Object3D; stack: CardstockStack; isHead?: boolean; isHood?: boolean }> = [];
  private readonly headFaceMesh?: THREE.Mesh;
  private readonly shadow: THREE.Mesh;
  private readonly motionArcs: THREE.Group;
  private readonly factory: CardstockFactory;

  constructor(cobraGltf: { scene: THREE.Object3D; animations: THREE.AnimationClip[] }, factory: CardstockFactory) {
    this.factory = factory;
    this.faceRenderer = new FaceDiscRenderer(512, 4);
    this.driverRoot = cobraGltf.scene;
    this.driverRoot.visible = false;
    this.driverRoot.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).visible = false;
    });
    this.root.add(this.driverRoot);

    this.mixer = new THREE.AnimationMixer(this.driverRoot);
    for (const clip of cobraGltf.animations) {
      const a = this.mixer.clipAction(clip);
      a.loop = clip.name === 'strike' ? THREE.LoopOnce : THREE.LoopRepeat;
      a.clampWhenFinished = true;
      this.actions.set(clip.name, a);
    }

    // 11 tapering spine discs + oversized hood-framed head + 2 flared hood mandala discs
    const palette = [
      PAPER_COLORS.violet,
      PAPER_COLORS.sky,
      PAPER_COLORS.green,
      PAPER_COLORS.gold,
      PAPER_COLORS.coral,
    ];
    for (let i = 0; i <= 10; i++) {
      const bone = this.driverRoot.getObjectByName(`Cobra_Spine_${String(i).padStart(2, '0')}`);
      if (!bone) continue;
      if (i === 10) {
        const built = factory.buildRainbowHeadStack(0.21, this.faceRenderer.texture, 'cobra_head');
        this.headFaceMesh = built.faceMesh;
        this.bindings.push({ bone, stack: built.stack, isHead: true });
        this.root.add(built.stack);
      } else {
        const t = i / 10;
        const r = 0.058 + t * 0.072;
        const c1 = palette[i % palette.length];
        const c2 = palette[(i + 2) % palette.length];
        const stack = factory.buildJointDot(r, c1, c2, false, `cobra_spine_${i}`);
        this.bindings.push({ bone, stack });
        this.root.add(stack);
      }
    }

    const hoodL = this.driverRoot.getObjectByName('Cobra_Hood_L');
    const hoodR = this.driverRoot.getObjectByName('Cobra_Hood_R');
    if (hoodL) {
      const stack = factory.buildTargetRingDot(0.19, PAPER_COLORS.coral, PAPER_COLORS.gold, PAPER_COLORS.green, false, false, 'cobra_hood_l');
      this.bindings.push({ bone: hoodL, stack, isHood: true });
      this.root.add(stack);
    }
    if (hoodR) {
      const stack = factory.buildTargetRingDot(0.19, PAPER_COLORS.coral, PAPER_COLORS.gold, PAPER_COLORS.green, false, false, 'cobra_hood_r');
      this.bindings.push({ bone: hoodR, stack, isHood: true });
      this.root.add(stack);
    }
    const jaw = this.driverRoot.getObjectByName('Cobra_Jaw');
    if (jaw) {
      const stack = factory.buildJointDot(0.068, PAPER_COLORS.gold, PAPER_COLORS.coral, false, 'cobra_jaw');
      this.bindings.push({ bone: jaw, stack });
      this.root.add(stack);
    }

    this.shadow = factory.createContactShadowMesh(0.72, 0.36);
    this.shadow.position.set(0, 0.008, 0);
    this.root.add(this.shadow);

    this.motionArcs = buildMotionArcs(0.75, 0.55, 0xe8624b);
    this.motionArcs.visible = false;
    this.root.add(this.motionArcs);
  }

  getDotCount(): number {
    return this.bindings.length;
  }

  evaluateAt(t: number, action: ActionMode, camera: THREE.Camera, opts: CreatureEvalOptions): { jumpPhaseLabel: string | null } {
    this.mixer.stopAllAction();
    this.actions.forEach((a) => {
      a.enabled = false;
      a.weight = 0;
    });

    const clipName =
      action === 'jump' ? 'strike' : action === 'run' ? 'flare_hood' : action === 'walk' ? 'hiss_open' : 'coiled_idle';
    const act = this.actions.get(clipName) ?? this.actions.values().next().value;
    const dur = Math.max(0.1, act?.getClip().duration ?? 1.0);
    let cTime = ((t % dur) + dur) % dur;
    let jumpPhaseLabel: string | null = null;

    if (action === 'jump') {
      const u = ((t % 1.4) + 1.4) % 1.4 / 1.4;
      cTime = Math.min(0.999, u) * dur;
      const j = evaluateFivePhaseJump(u, 0.35);
      jumpPhaseLabel = `${j.phase}. ${j.phaseLabel}`;
    }

    if (act) {
      act.reset().play();
      act.enabled = true;
      act.weight = 1.0;
      act.time = cTime;
    }

    this.driverRoot.position.set(0, 0, 0);
    this.driverRoot.rotation.set(0, 0.32, 0);
    this.driverRoot.scale.setScalar(1.0);
    this.mixer.update(0);
    this.driverRoot.updateMatrixWorld(true);

    let minY = Infinity;
    for (const b of this.bindings) {
      b.bone.getWorldPosition(_tmpA);
      minY = Math.min(minY, _tmpA.y);
    }
    const groundLift = Number.isFinite(minY) ? -minY + 0.08 : 0;

    camera.getWorldPosition(_camPos);
    camera.getWorldDirection(_toCam).negate();

    // Find head bone world position to anchor hood rings symmetrically behind the cobra face
    let headPos = new THREE.Vector3(0, 1.05, 0);
    for (const b of this.bindings) {
      if (b.isHead) {
        b.bone.getWorldPosition(headPos);
        this.root.worldToLocal(headPos);
        headPos.y += groundLift;
      }
    }

    const pulseEnabled = opts.pulseZEnabled ?? true;
    const manualOverride = opts.manualExplode ?? null;
    const threatSway = action === 'run' || action === 'jump' ? Math.sin(t * 5.4) * 0.08 : Math.sin(t * 2.1) * 0.03;
    const sheen = action === 'run' || action === 'jump' ? 0.11 : 0;

    let hoodIdx = 0;
    for (let i = 0; i < this.bindings.length; i++) {
      const b = this.bindings[i];
      b.bone.getWorldPosition(_tmpA);
      this.root.worldToLocal(_tmpA);
      _tmpA.y += groundLift;
      // Add graceful sinusoidal slither weave on walk/run
      if (action === 'walk' || action === 'run') {
        const wave = Math.sin(t * (action === 'run' ? 6.2 : 3.4) + _tmpA.y * 3.0) * 0.08;
        _tmpA.x += wave;
      }

      const dotExplode = evaluateCascadedExplodePulse(opts.explodedAmount, t, i, this.bindings.length, pulseEnabled, manualOverride);

      if (b.isHood) {
        const side = hoodIdx === 0 ? -1 : 1;
        hoodIdx++;
        const flare = action === 'run' || action === 'jump' ? 1.28 + Math.sin(t * 6.0) * 0.05 : 1.05;
        // Symmetrically frame cobra head behind face along camera depth vector
        _tmpA.copy(headPos);
        _tmpA.x += side * 0.22 * flare + threatSway * 0.4;
        _tmpA.y -= 0.02;
        _tmpA.addScaledVector(_toCam, -0.18);
        b.stack.position.copy(_tmpA);
        billboardStack(b.stack, camera, side * -0.18 + threatSway * 0.5, dotExplode);
        b.stack.scale.set(1.06 * flare, 1.38 * flare, 1.0);
        this.factory.applyDimming(b.stack, 0.90);
      } else if (b.isHead) {
        _tmpA.x += threatSway * 0.45;
        _tmpA.addScaledVector(_toCam, 0.08);
        b.stack.position.copy(_tmpA);
        billboardStack(b.stack, camera, threatSway * 0.6, dotExplode);
        this.factory.applyDimming(b.stack, 1.0);
      } else if (b.bone.name === 'Cobra_Jaw') {
        _tmpA.copy(headPos);
        _tmpA.x += threatSway * 0.45;
        _tmpA.y -= 0.26;
        _tmpA.addScaledVector(_toCam, -0.06);
        b.stack.position.copy(_tmpA);
        billboardStack(b.stack, camera, 0, dotExplode);
        this.factory.applyDimming(b.stack, 0.94);
      } else {
        b.stack.position.copy(_tmpA);
        billboardStack(b.stack, camera, 0, dotExplode);
      }
      this.factory.applyExplosion(b.stack, dotExplode, b.isHead ? this.headFaceMesh : undefined);
      this.factory.applyRimSheen(b.stack, sheen, '#FFB399');
    }

    const saccade = evaluateSaccadicGaze(t, 71);
    const eyeLine = opts.lookTarget
      ? computeEyeLineGaze(
          this.root.position.x + headPos.x * this.root.scale.x,
          this.root.position.y + headPos.y * this.root.scale.y,
          opts.lookTarget.x,
          opts.lookTarget.y,
          0.95
        )
      : saccade;
    const blink = opts.autoBlink ? evaluateDeterministicBlink(t, 59) : 0;
    this.faceRenderer.render({
      species: 'cobra',
      expression: action === 'jump' || action === 'run' ? 'shout' : opts.expression,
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
 * Procedural Bird (12 disconnected cardstock dots): oversized head + beak dot,
 * chest, belly, tail fan, 2 inner wing arcs, 2 mid wings, 2 doubled wingtips, 2 feet.
 */
export class PaperBirdRig {
  readonly root = new THREE.Group();
  readonly faceRenderer: FaceDiscRenderer;
  private readonly dots: Record<string, CardstockStack> = {};
  private readonly headFaceMesh: THREE.Mesh;
  private readonly shadow: THREE.Mesh;
  private readonly motionArcs: THREE.Group;
  private readonly factory: CardstockFactory;

  constructor(factory: CardstockFactory) {
    this.factory = factory;
    this.faceRenderer = new FaceDiscRenderer(512, 4);

    const headBuilt = factory.buildRainbowHeadStack(0.24, this.faceRenderer.texture, 'bird_head');
    this.headFaceMesh = headBuilt.faceMesh;
    this.dots.head = headBuilt.stack;
    this.dots.beak = factory.buildJointDot(0.068, PAPER_COLORS.gold, PAPER_COLORS.coral, false, 'bird_beak');
    this.dots.chest = factory.buildJointDot(0.155, PAPER_COLORS.sky, PAPER_COLORS.gold, false, 'bird_chest');
    this.dots.belly = factory.buildJointDot(0.13, PAPER_COLORS.green, PAPER_COLORS.cream, false, 'bird_belly');
    this.dots.tail = factory.buildTargetRingDot(0.125, PAPER_COLORS.violet, PAPER_COLORS.sky, PAPER_COLORS.coral, false, false, 'bird_tail');
    this.dots.wingInL = factory.buildJointDot(0.11, PAPER_COLORS.coral, PAPER_COLORS.gold, false, 'bird_wing_in_l');
    this.dots.wingInR = factory.buildJointDot(0.11, PAPER_COLORS.coral, PAPER_COLORS.gold, false, 'bird_wing_in_r');
    this.dots.wingMidL = factory.buildJointDot(0.095, PAPER_COLORS.gold, PAPER_COLORS.green, false, 'bird_wing_mid_l');
    this.dots.wingMidR = factory.buildJointDot(0.095, PAPER_COLORS.gold, PAPER_COLORS.green, false, 'bird_wing_mid_r');
    this.dots.wingTipL = factory.buildTargetRingDot(0.105, PAPER_COLORS.sky, PAPER_COLORS.violet, PAPER_COLORS.gold, false, false, 'bird_tip_l');
    this.dots.wingTipR = factory.buildTargetRingDot(0.105, PAPER_COLORS.sky, PAPER_COLORS.violet, PAPER_COLORS.gold, false, false, 'bird_tip_r');
    this.dots.footL = factory.buildJointDot(0.072, PAPER_COLORS.coral, PAPER_COLORS.gold, false, 'bird_foot_l');
    // Combine beak dot inside head group count or keep exact 12 standalone bodies:
    Object.entries(this.dots).forEach(([k, st]) => {
      if (k !== 'beak') this.root.add(st);
    });
    // Mount beak accent on outer side rim so the cream face disc artwork stays crystal clear
    this.dots.beak.position.set(0.215, -0.02, -0.01);
    this.dots.beak.scale.setScalar(0.82);
    this.dots.head.add(this.dots.beak);

    this.dots.footR = factory.buildJointDot(0.072, PAPER_COLORS.coral, PAPER_COLORS.gold, false, 'bird_foot_r');
    this.root.add(this.dots.footR);

    this.shadow = factory.createContactShadowMesh(0.42, 0.34);
    this.shadow.position.set(0, 0.008, 0);
    this.root.add(this.shadow);

    this.motionArcs = buildMotionArcs(0.95, 0.92, 0x45a7d5);
    this.motionArcs.visible = false;
    this.root.add(this.motionArcs);
  }

  getDotCount(): number {
    return 12;
  }

  evaluateAt(t: number, action: ActionMode, camera: THREE.Camera, opts: CreatureEvalOptions): { jumpPhaseLabel: string | null } {
    const hopFreq = action === 'run' ? 6.5 : action === 'walk' ? 3.2 : 1.5;
    const bob =
      action === 'walk' ? Math.abs(Math.sin(t * hopFreq)) * 0.24 :
      action === 'run' ? Math.abs(Math.sin(t * hopFreq)) * 0.34 :
      Math.sin(t * 2.1) * 0.035;

    let lift = bob;
    let flapAng = action === 'idle' ? 0.15 + Math.sin(t * 2.1) * 0.10 : Math.sin(t * (action === 'run' ? 14 : 9)) * 0.92;
    let shScale = 1.0 - bob * 0.55;
    let jumpPhaseLabel: string | null = null;

    if (action === 'jump') {
      const u = ((t % 1.6) + 1.6) % 1.6 / 1.6;
      const j = evaluateFivePhaseJump(u, 0.65);
      lift = 0.08 + j.yOffset;
      flapAng = Math.sin(t * 16.0) * 1.15;
      shScale = j.shadowScale;
      jumpPhaseLabel = `${j.phase}. ${j.phaseLabel}`;
    }

    const by = 0.62 + lift;
    this.dots.chest.position.set(0, by, 0.04);
    this.dots.belly.position.set(0, by - 0.18, 0.0);
    this.dots.head.position.set(0, by + 0.36 + Math.sin(t * 2.8) * 0.02, 0.09);
    this.dots.tail.position.set(0, by - 0.08, -0.22);

    for (const s of [-1, 1] as const) {
      const suf = s < 0 ? 'L' : 'R';
      const wIn = this.dots[`wingIn${suf}`];
      const wMid = this.dots[`wingMid${suf}`];
      const wTip = this.dots[`wingTip${suf}`];
      wIn.position.set(s * 0.29, by + 0.08 + Math.sin(flapAng) * 0.14, -0.02);
      wMid.position.set(s * 0.51, by + 0.16 + Math.sin(flapAng) * 0.30, -0.05);
      wTip.position.set(s * 0.74, by + 0.24 + Math.sin(flapAng) * 0.48, -0.08);
    }

    const footY = action === 'jump' ? by - 0.34 : 0.08 + (action === 'walk' ? Math.max(0, Math.sin(t * hopFreq)) * 0.12 : 0);
    this.dots.footL.position.set(-0.14, footY, 0.03);
    this.dots.footR.position.set(0.14, footY, 0.03);

    const pulseEnabled = opts.pulseZEnabled ?? true;
    const manualOverride = opts.manualExplode ?? null;
    const entries = Object.entries(this.dots).filter(([k]) => k !== 'beak');
    entries.forEach(([k, st], i) => {
      const dotExplode = evaluateCascadedExplodePulse(opts.explodedAmount, t, i, entries.length, pulseEnabled, manualOverride);
      const tilt = k === 'head' ? Math.sin(t * 2.8) * 0.08 : 0;
      billboardStack(st, camera, tilt, dotExplode);
      this.factory.applyExplosion(st, dotExplode, k === 'head' ? this.headFaceMesh : undefined);
      this.factory.applyDimming(st, k === 'tail' ? 0.85 : 1.0);
      this.factory.applyRimSheen(st, opts.expression === 'laugh' ? 0.09 : 0, '#FFF1B8');
    });
    this.dots.footL.scale.set(1.25, 0.62, 1.0);
    this.dots.footR.scale.set(1.25, 0.62, 1.0);

    this.shadow.visible = this.root.position.y <= 0.45;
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
 * Procedural Tortoise (13 disconnected cardstock dots): domed mandala shell stack,
 * calm slow-blinking head, 4 lumbering leg pads, tail accent.
 */
export class PaperTortoiseRig {
  readonly root = new THREE.Group();
  readonly faceRenderer: FaceDiscRenderer;
  private readonly items: Array<{ key: string; stack: CardstockStack; isHead?: boolean; isFar?: boolean }> = [];
  private readonly headFaceMesh: THREE.Mesh;
  private readonly shadow: THREE.Mesh;
  private readonly motionArcs: THREE.Group;
  private readonly factory: CardstockFactory;

  constructor(factory: CardstockFactory) {
    this.factory = factory;
    this.faceRenderer = new FaceDiscRenderer(512, 4);

    const headBuilt = factory.buildRainbowHeadStack(0.185, this.faceRenderer.texture, 'tort_head');
    this.headFaceMesh = headBuilt.faceMesh;

    const specs: Array<{ key: string; stack: CardstockStack; isHead?: boolean; isFar?: boolean }> = [
      { key: 'head', stack: headBuilt.stack, isHead: true },
      { key: 'shellCenter', stack: factory.buildTargetRingDot(0.28, PAPER_COLORS.coral, PAPER_COLORS.gold, PAPER_COLORS.green, false, false, 'tort_shell_center') },
      { key: 'shellTop', stack: factory.buildJointDot(0.16, PAPER_COLORS.gold, PAPER_COLORS.cream, false, 'tort_shell_top') },
      { key: 'shellL', stack: factory.buildJointDot(0.19, PAPER_COLORS.green, PAPER_COLORS.sky, false, 'tort_shell_l') },
      { key: 'shellR', stack: factory.buildJointDot(0.19, PAPER_COLORS.green, PAPER_COLORS.violet, false, 'tort_shell_r') },
      { key: 'rimFL', stack: factory.buildJointDot(0.11, PAPER_COLORS.sky, PAPER_COLORS.gold, false, 'tort_rim_fl') },
      { key: 'rimFR', stack: factory.buildJointDot(0.11, PAPER_COLORS.sky, PAPER_COLORS.gold, true, 'tort_rim_fr'), isFar: true },
      { key: 'rimBL', stack: factory.buildJointDot(0.11, PAPER_COLORS.violet, PAPER_COLORS.coral, false, 'tort_rim_bl') },
      { key: 'legFL', stack: factory.buildTargetRingDot(0.095, PAPER_COLORS.coral, PAPER_COLORS.gold, PAPER_COLORS.green, false, true, 'tort_leg_fl') },
      { key: 'legFR', stack: factory.buildTargetRingDot(0.095, PAPER_COLORS.coral, PAPER_COLORS.gold, PAPER_COLORS.green, true, true, 'tort_leg_fr'), isFar: true },
      { key: 'legBL', stack: factory.buildTargetRingDot(0.095, PAPER_COLORS.green, PAPER_COLORS.sky, PAPER_COLORS.violet, false, true, 'tort_leg_bl') },
      { key: 'legBR', stack: factory.buildTargetRingDot(0.095, PAPER_COLORS.green, PAPER_COLORS.sky, PAPER_COLORS.violet, true, true, 'tort_leg_br'), isFar: true },
      { key: 'tail', stack: factory.buildJointDot(0.068, PAPER_COLORS.gold, PAPER_COLORS.coral, false, 'tort_tail') },
    ];
    for (const s of specs) {
      this.items.push(s);
      this.root.add(s.stack);
    }

    this.shadow = factory.createContactShadowMesh(0.76, 0.36);
    this.shadow.position.set(0, 0.008, 0);
    this.root.add(this.shadow);

    this.motionArcs = buildMotionArcs(0.68, 0.32, 0x66b463);
    this.motionArcs.visible = false;
    this.root.add(this.motionArcs);
  }

  getDotCount(): number {
    return this.items.length;
  }

  evaluateAt(t: number, action: ActionMode, camera: THREE.Camera, opts: CreatureEvalOptions): { jumpPhaseLabel: string | null } {
    const freq = action === 'run' ? 4.2 : action === 'walk' ? 2.1 : 0.9;
    const wobble = action === 'idle' ? 0 : Math.sin(t * freq) * 0.04;
    let yOff = 0;
    let shScale = 1.0;
    let jumpPhaseLabel: string | null = null;
    if (action === 'jump') {
      const u = ((t % 1.8) + 1.8) % 1.8 / 1.8;
      const j = evaluateFivePhaseJump(u, 0.44);
      yOff = j.yOffset;
      shScale = j.shadowScale;
      jumpPhaseLabel = `${j.phase}. ${j.phaseLabel}`;
    }

    const stepA = action === 'idle' ? 0 : Math.sin(t * freq) * 0.09;
    const stepB = -stepA;
    const peek = action === 'idle' ? 0.04 * Math.sin(t * 1.4) : 0.0;

    const coords: Record<string, [number, number, number]> = {
      head: [0.58 + peek, 0.38 + yOff + Math.sin(t * 1.4) * 0.02, 0.05],
      shellCenter: [0.0, 0.46 + yOff + Math.abs(wobble), 0.04],
      shellTop: [0.0, 0.72 + yOff + Math.abs(wobble), 0.02],
      shellL: [-0.26, 0.42 + yOff, 0.01],
      shellR: [0.26, 0.42 + yOff, 0.01],
      rimFL: [0.24, 0.25 + yOff, 0.08],
      rimFR: [0.24, 0.25 + yOff, -0.08],
      rimBL: [-0.26, 0.25 + yOff, 0.06],
      legFL: [0.34 + stepA, 0.09 + yOff + Math.max(0, stepA) * 0.35, 0.14],
      legFR: [0.34 + stepB, 0.09 + yOff + Math.max(0, stepB) * 0.35, -0.14],
      legBL: [-0.30 + stepB, 0.09 + yOff + Math.max(0, stepB) * 0.35, 0.14],
      legBR: [-0.30 + stepA, 0.09 + yOff + Math.max(0, stepA) * 0.35, -0.14],
      tail: [-0.56, 0.22 + yOff + wobble * 0.5, 0.0],
    };

    const pulseEnabled = opts.pulseZEnabled ?? true;
    const manualOverride = opts.manualExplode ?? null;
    const breath = Math.sin(t * 1.35) * 0.016;
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      const [x, y, z] = coords[it.key];
      const shellBob = it.key.startsWith('shell') ? breath : 0;
      it.stack.position.set(x, y + shellBob, z);
      const dotExplode = evaluateCascadedExplodePulse(opts.explodedAmount, t, i, this.items.length, pulseEnabled, manualOverride);
      billboardStack(it.stack, camera, it.key.startsWith('shell') ? wobble * 0.4 : 0, dotExplode);
      if (it.key.startsWith('leg')) {
        it.stack.scale.set(1.25, 0.65, 1.0);
      }
      this.factory.applyExplosion(it.stack, dotExplode, it.isHead ? this.headFaceMesh : undefined);
      this.factory.applyDimming(it.stack, it.isFar ? 0.84 : 1.0);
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
  registry: ActionRegistry,
  factory: CardstockFactory
): Promise<{
  dog: PaperDogRig;
  cobra: PaperCobraRig;
  bird: PaperBirdRig;
  tortoise: PaperTortoiseRig;
}> {
  const [houndGltf, cobraGltf] = await Promise.all([
    registry.loadGlb('/assets/rigs/quadruped/hound_wolf.glb'),
    registry.loadGlb('/assets/rigs/serpent/king_cobra.glb'),
  ]);
  return {
    dog: new PaperDogRig(houndGltf, factory),
    cobra: new PaperCobraRig(cobraGltf, factory),
    bird: new PaperBirdRig(factory),
    tortoise: new PaperTortoiseRig(factory),
  };
}
