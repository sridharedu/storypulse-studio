import * as THREE from 'three';
import type { ActionRegistry } from './ActionRegistry';
import { createLimboSilhouetteMaterial, type LimboMaterialUniforms } from './LimboSilhouetteMat';
import {
  TimelineEvaluator,
  type ActionSegment,
  type ActorFacing,
  type TimelineCommand,
} from './TimelineEvaluator';
import { TwoBoneIK } from './TwoBoneIK';

export interface CharacterProfile {
  id: string;
  displayName: string;
  heightMeters: number;
  proportions: { scaleX: number; scaleY: number; scaleZ: number };
  boneScales?: Record<string, [number, number, number]>;
  accessories: {
    hairTuft?: boolean;
    skirt: boolean;
    ponytail: boolean;
    scarf: boolean;
    flashlightHand: string | null;
  };
  eyes: {
    color: string;
    radius: number;
    bloom: number;
    offset: [number, number, number];
    separation: number;
  };
}

/**
 * Reusable stateless 2.5D humanoid character actor.
 * - Loads `base_silhouette.glb` + profile JSON, toggles `acc_*` silhouette props.
 * - Exposes fluent timeline API (.idle, .walk, .run, .lowJump, .jump, .highJump, .sweep, .crouch, .freeze, .turn)
 *   as well as declarative `setSegments()` screenplay support.
 * - Evaluates AnimationMixer + analytic TwoBoneIK strictly deterministically at any time `t`.
 */
export class CharacterActor {
  readonly profile: CharacterProfile;
  readonly root = new THREE.Group();
  readonly uniforms: LimboMaterialUniforms;
  private readonly silhouetteMat: THREE.MeshBasicMaterial;
  private readonly mixer: THREE.AnimationMixer;
  private readonly registry: ActionRegistry;
  private readonly modelRoot: THREE.Object3D;
  private readonly clipActions = new Map<string, THREE.AnimationAction>();
  private readonly headBone?: THREE.Object3D;
  private readonly rightArmBone?: THREE.Object3D;
  private readonly rightForeArmBone?: THREE.Object3D;
  private readonly rightHandBone?: THREE.Object3D;
  private readonly torchTip: THREE.Object3D;
  private readonly eyePinMat: THREE.MeshBasicMaterial;
  private readonly eyeHaloMat: THREE.SpriteMaterial;

  private segments: ActionSegment[] = [];
  private fluentCommands: TimelineCommand[] = [];
  private compiledTimeline: TimelineEvaluator | null = null;
  private startX = 0;
  private startZ = 0;
  private startFacing: ActorFacing = 1;
  private aimTargetWorld: THREE.Vector3 | null = null;

  constructor(profile: CharacterProfile, registry: ActionRegistry, eyeGlowTex: THREE.Texture) {
    this.profile = profile;
    this.registry = registry;
    this.modelRoot = registry.instantiateHumanoidRoot();

    const matBundle = createLimboSilhouetteMaterial();
    this.silhouetteMat = matBundle.material;
    this.uniforms = matBundle.uniforms;

    const jointSolidMat = new THREE.MeshBasicMaterial({ color: 0x040406 });
    this.modelRoot.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        const oldMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const om of oldMats) {
          if (om) {
            const mAny = om as THREE.MeshStandardMaterial;
            mAny.map?.dispose();
            mAny.normalMap?.dispose();
            mAny.roughnessMap?.dispose();
            mAny.metalnessMap?.dispose();
            om.dispose();
          }
        }
        // Keep internal joint ball-seams pure flat obsidian #040406 (zero internal armor lines)
        mesh.material = mesh.name.includes('Joints') ? jointSolidMat : this.silhouetteMat;
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        mesh.frustumCulled = false;
      }
    });

    // Apply heightMeters normalization + per-character proportions
    const heightScale = (profile.heightMeters || 1.72) / 1.72;
    const p = profile.proportions;
    this.modelRoot.scale.set(p.scaleX * heightScale, p.scaleY * heightScale, p.scaleZ * heightScale);

    // Optional boneScales from profile JSON
    if (profile.boneScales) {
      for (const [bName, sc] of Object.entries(profile.boneScales)) {
        const bone = this.modelRoot.getObjectByName(bName);
        if (bone) bone.scale.set(sc[0], sc[1], sc[2]);
      }
    }
    this.root.add(this.modelRoot);

    this.headBone = this.modelRoot.getObjectByName('mixamorigHead');
    this.rightArmBone = this.modelRoot.getObjectByName('mixamorigRightArm');
    this.rightForeArmBone = this.modelRoot.getObjectByName('mixamorigRightForeArm');
    this.rightHandBone = profile.accessories.flashlightHand
      ? this.modelRoot.getObjectByName(profile.accessories.flashlightHand.replace(':', ''))
      : undefined;

    // Toggle embedded Blender acc_* silhouette meshes if present, or attach cleanly
    this._configureAccessories();

    // Locate FlashlightTip empty exported on acc_flashlight_prop (or mount fallback on RightHand)
    const exportedTip = this.modelRoot.getObjectByName('FlashlightTip');
    if (exportedTip) {
      this.torchTip = exportedTip;
    } else {
      this.torchTip = new THREE.Object3D();
      this.torchTip.position.set(0, 0.02, 0.18);
      this.rightHandBone?.add(this.torchTip);
    }

    // Strict LIMBO Human Eye Grammar: tiny stark pale-white pinprick (#eef5ff)
    this.eyePinMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#eef5ff') });
    this.eyeHaloMat = new THREE.SpriteMaterial({
      map: eyeGlowTex,
      color: new THREE.Color('#eef5ff'),
      transparent: true,
      opacity: profile.eyes.bloom,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this._attachEyes();

    this.mixer = new THREE.AnimationMixer(this.modelRoot);
  }

  private _configureAccessories(): void {
    const hairObj = this.modelRoot.getObjectByName('acc_raju_hair_tuft');
    const ponyObj = this.modelRoot.getObjectByName('acc_meena_ponytail');
    const skirtObj = this.modelRoot.getObjectByName('acc_meena_skirt');
    const torchObj = this.modelRoot.getObjectByName('acc_flashlight_prop');

    const wantHair = this.profile.accessories.hairTuft ?? this.profile.id === 'raju';
    if (hairObj) hairObj.visible = wantHair;
    if (ponyObj) ponyObj.visible = this.profile.accessories.ponytail;
    if (skirtObj) skirtObj.visible = this.profile.accessories.skirt;
    if (torchObj) torchObj.visible = Boolean(this.profile.accessories.flashlightHand);

    // Seamless solid obsidian torso bridges eliminating Mixamo waist/chest gaps
    const spine = this.modelRoot.getObjectByName('mixamorigSpine');
    if (spine) {
      const waistBridge = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.145, 0.34, 12), this.silhouetteMat);
      waistBridge.position.set(0, 0.08, 0);
      waistBridge.castShadow = false;
      waistBridge.receiveShadow = false;
      spine.add(waistBridge);
    }
    const hips = this.modelRoot.getObjectByName('mixamorigHips');
    if (hips) {
      const pelvisBridge = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.13, 0.22, 12), this.silhouetteMat);
      pelvisBridge.position.set(0, 0.02, 0);
      pelvisBridge.castShadow = false;
      pelvisBridge.receiveShadow = false;
      hips.add(pelvisBridge);
    }

    // Optional flowing neck scarf on Spine2
    if (this.profile.accessories.scarf) {
      const spine2 = this.modelRoot.getObjectByName('mixamorigSpine2');
      if (spine2) {
        const scarfGeo = new THREE.BoxGeometry(0.08, 0.045, 0.26);
        const scarf = new THREE.Mesh(scarfGeo, this.silhouetteMat);
        scarf.position.set(0, 0.14, -0.13);
        scarf.rotation.x = -0.35;
        spine2.add(scarf);
      }
    }
  }

  private _attachEyes(): void {
    if (!this.headBone) return;
    const r = this.profile.eyes.radius;
    const [ox, oy, oz] = this.profile.eyes.offset;
    const eyeGeo = new THREE.SphereGeometry(r, 8, 8);
    for (const side of [-1, 1]) {
      const pin = new THREE.Mesh(eyeGeo, this.eyePinMat);
      pin.position.set(ox * side, oy, oz);
      const halo = new THREE.Sprite(this.eyeHaloMat);
      halo.scale.set(r * 7.5, r * 7.5, 1);
      pin.add(halo);
      this.headBone.add(pin);
    }
  }

  // --- Fluent Timeline Builder API ---
  setStartPose(x: number, z = 0, facing: ActorFacing = 1): this {
    this.startX = x;
    this.startZ = z;
    this.startFacing = facing;
    this.compiledTimeline = null;
    return this;
  }

  clearTimeline(): this {
    this.fluentCommands = [];
    this.compiledTimeline = null;
    return this;
  }

  idle(duration = 1.0, upperSweep = false): this {
    this.fluentCommands.push({ kind: 'idle', duration, upperSweep });
    this.compiledTimeline = null;
    return this;
  }

  walk(targetX: number, duration = 2.0, upperSweep = false): this {
    this.fluentCommands.push({ kind: 'walk', targetX, duration, upperSweep });
    this.compiledTimeline = null;
    return this;
  }

  run(targetX: number, duration = 1.2, upperSweep = false): this {
    this.fluentCommands.push({ kind: 'run', targetX, duration, upperSweep });
    this.compiledTimeline = null;
    return this;
  }

  lowJump(targetX?: number, duration = 0.55): this {
    this.fluentCommands.push({ kind: 'lowJump', targetX, duration });
    this.compiledTimeline = null;
    return this;
  }

  jump(targetX?: number, duration = 0.75): this {
    this.fluentCommands.push({ kind: 'jump', targetX, duration });
    this.compiledTimeline = null;
    return this;
  }

  highJump(targetX?: number, duration = 1.05): this {
    this.fluentCommands.push({ kind: 'highJump', targetX, duration });
    this.compiledTimeline = null;
    return this;
  }

  sweep(duration = 2.0): this {
    this.fluentCommands.push({ kind: 'sweep', duration, upperSweep: true });
    this.compiledTimeline = null;
    return this;
  }

  crouch(duration = 1.5): this {
    this.fluentCommands.push({ kind: 'crouch', duration });
    this.compiledTimeline = null;
    return this;
  }

  freeze(duration = 0.5): this {
    this.fluentCommands.push({ kind: 'freeze', duration });
    this.compiledTimeline = null;
    return this;
  }

  turn(facing: ActorFacing, duration = 0.35): this {
    this.fluentCommands.push({ kind: 'turn', facing, duration });
    this.compiledTimeline = null;
    return this;
  }

  setAimTarget(target: THREE.Vector3 | null): this {
    this.aimTargetWorld = target;
    return this;
  }

  setSegments(segments: ActionSegment[]): void {
    this.segments = segments;
  }

  getFlashlightTipWorld(out = new THREE.Vector3()): THREE.Vector3 {
    this.root.updateMatrixWorld(true);
    return this.torchTip.getWorldPosition(out);
  }

  private _getOrCreateAction(actionId: string): THREE.AnimationAction | null {
    const existing = this.clipActions.get(actionId);
    if (existing) return existing;
    const loaded = this.registry.getAction(actionId);
    if (!loaded) return null;
    const act = this.mixer.clipAction(loaded.clip);
    const isOneShot = !loaded.spec.loop || actionId === 'hiding';
    act.loop = isOneShot ? THREE.LoopOnce : THREE.LoopRepeat;
    act.clampWhenFinished = true;
    this.clipActions.set(actionId, act);
    return act;
  }

  evaluateAt(
    t: number,
    groundYFn: (x: number) => number = () => 0,
    zPlane = 0.0,
    lightningAmt = 0.0
  ): { x: number; y: number; facing: 1 | -1; torchOrigin: THREE.Vector3 | null; torchTarget: THREE.Vector3 | null; torchPower: number } {
    this.mixer.stopAllAction();
    this.clipActions.forEach((act) => {
      act.enabled = false;
      act.weight = 0;
    });

    let poseX = 0;
    let poseY = groundYFn(0);
    let poseZ = zPlane;
    let poseFacing: ActorFacing = 1;
    let torchPower = 0.85;
    let torchAimOffset: [number, number] = [4.2, -0.35];
    let hasUpperSweep = false;

    if (this.fluentCommands.length > 0 && this.segments.length === 0) {
      if (!this.compiledTimeline) {
        this.compiledTimeline = TimelineEvaluator.compile(this.fluentCommands, {
          startX: this.startX,
          startZ: this.startZ,
          startFacing: this.startFacing,
          getStrideMeters: (id) => this.registry.getAction(id)?.spec.strideMeters ?? 1.32,
        });
      }
      const tr = this.compiledTimeline.sampleTransformAt(t, groundYFn);
      const ac = this.compiledTimeline.sampleActionsAt(
        t,
        (id) => this.registry.getAction(id)?.clip.duration ?? 1.0
      );

      poseX = tr.x;
      poseY = tr.y;
      poseZ = tr.z || zPlane;
      poseFacing = tr.facing;
      this.root.position.set(poseX, poseY, poseZ);
      this.root.rotation.set(0, tr.facingYaw, 0);

      const bAct = this._getOrCreateAction(ac.baseClip);
      if (bAct) {
        bAct.reset().play();
        bAct.enabled = true;
        bAct.weight = ac.baseWeight;
        bAct.time = ac.baseTime;
      }
      if (ac.crossfadeClip && ac.crossfadeWeight > 0.01) {
        const cfAct = this._getOrCreateAction(ac.crossfadeClip);
        if (cfAct) {
          cfAct.reset().play();
          cfAct.enabled = true;
          cfAct.weight = ac.crossfadeWeight;
          cfAct.time = ac.crossfadeTime;
        }
      }
      if (ac.upperClip && ac.upperWeight > 0.01) {
        const uAct = this._getOrCreateAction(ac.upperClip);
        if (uAct) {
          uAct.reset().play();
          uAct.enabled = true;
          uAct.weight = ac.upperWeight;
          uAct.time = ac.upperTime;
          hasUpperSweep = true;
        }
      }
    } else {
      const pose = TimelineEvaluator.evaluateHumanoidSegments(
        t,
        this.segments,
        (id) => this.registry.getAction(id)?.spec.strideMeters ?? 0,
        (id) => this.registry.getAction(id)?.clip.duration ?? 1.0
      );
      if (pose.hidden) {
        this.root.visible = false;
        return { x: pose.x, y: 0, facing: pose.facing, torchOrigin: null, torchTarget: null, torchPower: 0 };
      }
      this.root.visible = true;
      const gy = groundYFn(pose.x);
      poseX = pose.x;
      poseY = gy + pose.yOffset;
      poseFacing = pose.facing;
      torchPower = pose.torchPower;
      torchAimOffset = pose.torchAimOffset;

      this.root.position.set(poseX, poseY, zPlane);
      this.root.rotation.set(0, poseFacing >= 0 ? Math.PI * 0.5 : -Math.PI * 0.5, 0);

      const baseAct = this._getOrCreateAction(pose.baseAction);
      if (baseAct) {
        baseAct.reset().play();
        baseAct.enabled = true;
        baseAct.weight = 1.0;
        baseAct.time = pose.baseTime;
      }
      if (pose.upperAction && pose.upperWeight > 0.01) {
        const upperAct = this._getOrCreateAction(pose.upperAction);
        if (upperAct) {
          upperAct.reset().play();
          upperAct.enabled = true;
          upperAct.weight = pose.upperWeight * 5.0; // dominant upper-body torch pose over idle/walk arm rest
          upperAct.time = pose.upperTime;
          hasUpperSweep = true;
        }
      }
    }

    this.mixer.update(0);

    let torchOrigin: THREE.Vector3 | null = null;
    let torchTarget: THREE.Vector3 | null = null;
    if (this.rightHandBone) {
      this.root.updateMatrixWorld(true);
      torchOrigin = this.torchTip.getWorldPosition(new THREE.Vector3());
      torchTarget =
        this.aimTargetWorld?.clone() ??
        new THREE.Vector3(
          poseX + poseFacing * Math.abs(torchAimOffset[0]),
          poseY + 1.05 + torchAimOffset[1],
          poseZ
        );

      if (this.aimTargetWorld) {
        TwoBoneIK.solveArmIK(this.rightArmBone, this.rightForeArmBone, this.rightHandBone, torchTarget, 0.85);
        this.root.updateMatrixWorld(true);
        torchOrigin = this.torchTip.getWorldPosition(new THREE.Vector3());
      } else if (hasUpperSweep) {
        TwoBoneIK.aimShoulderPitch(this.rightArmBone, torchOrigin, torchTarget, 0.22);
      }

      const minFrontX = poseX + poseFacing * 0.22;
      if ((poseFacing >= 0 && torchOrigin.x < minFrontX) || (poseFacing < 0 && torchOrigin.x > minFrontX)) {
        torchOrigin.set(minFrontX, poseY + 1.05, poseZ + 0.05);
      }
    }

    this.uniforms.uLightning.value = lightningAmt;
    return {
      x: poseX,
      y: poseY,
      facing: poseFacing,
      torchOrigin,
      torchTarget,
      torchPower,
    };
  }
}
