import * as THREE from 'three';
import type { ActionRegistry } from './ActionRegistry';
import { createLimboSilhouetteMaterial, type LimboMaterialUniforms } from './LimboSilhouetteMat';
import { clamp, lerp, smoothstep } from '../core/SeededRandom';

export interface HoundTimeline {
  appearT: number;
  startT: number;
  endT: number;
  x0: number;
  x1: number;
}

export interface CobraTimeline {
  crawlStartT: number;
  rearT: number;
  strikeT: number;
  x0: number;
  x1: number;
}

/**
 * Manages King Cobra (`king_cobra.glb`) and Stalking Hound (`hound_wolf.glb`) on z = 0:
 * - Applies LimboSilhouetteMat + muted smoky crimson PredatorEye (#d62828) with bloom.
 * - Binds `hound_voice[frame]` to Wolf jaw & eye-bloom, and `cobra_hiss[frame]` to Cobra hood flare.
 */
export class PredatorActor {
  readonly group = new THREE.Group();
  readonly uniformsList: LimboMaterialUniforms[] = [];

  private cobraGroup: THREE.Object3D | null = null;
  private cobraMixer: THREE.AnimationMixer | null = null;
  private cobraActions = new Map<string, THREE.AnimationAction>();
  private cobraHoodL?: THREE.Object3D;
  private cobraHoodR?: THREE.Object3D;
  private cobraEyeGlow?: THREE.Sprite;
  private cobraUniforms?: LimboMaterialUniforms;

  private houndGroup: THREE.Object3D | null = null;
  private houndMixer: THREE.AnimationMixer | null = null;
  private houndActions = new Map<string, THREE.AnimationAction>();
  private houndJaw?: THREE.Object3D;
  private houndEyeGlow?: THREE.Sprite;
  private houndUniforms?: LimboMaterialUniforms;

  async load(registry: ActionRegistry, eyeGlowTex: THREE.Texture): Promise<void> {
    const [cobraGltf, houndGltf] = await Promise.all([
      registry.loadGlb('/assets/rigs/serpent/king_cobra.glb'),
      registry.loadGlb('/assets/rigs/quadruped/hound_wolf.glb'),
    ]);

    const eyeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#d62828') });
    const stripAndAssign = (mesh: THREE.Mesh, mat: THREE.Material) => {
      const oldMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const om of oldMats) {
        if (om && om !== mat) {
          const mAny = om as THREE.MeshStandardMaterial;
          mAny.map?.dispose();
          mAny.normalMap?.dispose();
          mAny.roughnessMap?.dispose();
          mAny.metalnessMap?.dispose();
          om.dispose();
        }
      }
      mesh.material = mat;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.frustumCulled = false;
    };

    // 1. King Cobra
    const { material: cMat, uniforms: cUniforms } = createLimboSilhouetteMaterial();
    this.cobraUniforms = cUniforms;
    this.uniformsList.push(cUniforms);
    this.cobraGroup = cobraGltf.scene;
    this.cobraGroup.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const mesh = o as THREE.Mesh;
        stripAndAssign(mesh, mesh.name === 'eye_L' || mesh.name === 'eye_R' ? eyeMat : cMat);
      }
    });

    this.cobraMixer = new THREE.AnimationMixer(this.cobraGroup);
    for (const clip of cobraGltf.animations) {
      const a = this.cobraMixer.clipAction(clip);
      a.play();
      a.weight = 0;
      this.cobraActions.set(clip.name, a);
    }

    this.cobraHoodL = this.cobraGroup.getObjectByName('Cobra_Hood_L');
    this.cobraHoodR = this.cobraGroup.getObjectByName('Cobra_Hood_R');

    const cHead = this.cobraGroup.getObjectByName('Cobra_Spine_10');
    if (cHead) {
      this.cobraEyeGlow = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: eyeGlowTex,
          color: '#d62828',
          transparent: true,
          opacity: 0.72,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      this.cobraEyeGlow.scale.set(0.28, 0.28, 1);
      this.cobraEyeGlow.position.set(0.08, 0.03, 0.04);
      cHead.add(this.cobraEyeGlow);
    }
    this.cobraGroup.scale.setScalar(1.15);
    this.group.add(this.cobraGroup);

    // 2. Stalking Black Wolf (100% pure pitch-black obsidian silhouette)
    const { material: hMat, uniforms: hUniforms } = createLimboSilhouetteMaterial();
    this.houndUniforms = hUniforms;
    this.uniformsList.push(hUniforms);
    this.houndGroup = houndGltf.scene;
    this.houndGroup.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const mesh = o as THREE.Mesh;
        stripAndAssign(mesh, mesh.name === 'eye_L' || mesh.name === 'eye_R' ? eyeMat : hMat);
      }
    });

    this.houndMixer = new THREE.AnimationMixer(this.houndGroup);
    for (const clip of houndGltf.animations) {
      const a = this.houndMixer.clipAction(clip);
      a.play();
      a.weight = 0;
      this.houndActions.set(clip.name, a);
    }

    this.houndJaw = this.houndGroup.getObjectByName('Hound_Jaw');
    const eyeLMesh = this.houndGroup.getObjectByName('eye_L') as THREE.Mesh | undefined;
    const hHead = this.houndGroup.getObjectByName('Hound_Head');
    this.houndEyeGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: eyeGlowTex,
        color: '#ff2b2b',
        transparent: true,
        opacity: 0.90,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.houndEyeGlow.scale.set(0.13, 0.13, 1);
    if (eyeLMesh && eyeLMesh.geometry) {
      eyeLMesh.geometry.computeBoundingBox();
      const c = new THREE.Vector3();
      eyeLMesh.geometry.boundingBox?.getCenter(c);
      this.houndEyeGlow.position.copy(c);
      eyeLMesh.add(this.houndEyeGlow);
    } else if (hHead) {
      this.houndEyeGlow.position.set(0.14, 0.04, 0.06);
      hHead.add(this.houndEyeGlow);
    }
    this.houndGroup.scale.setScalar(1.08);
    this.group.add(this.houndGroup);
  }

  evaluateAt(
    t: number,
    groundY: (x: number) => number,
    houndTl: HoundTimeline,
    cobraTl: CobraTimeline,
    cobraHissRms: number,
    houndVoiceRms: number,
    lightningAmt: number
  ): void {
    // Stalking Hound evaluation + hound_voice[frame] jaw/eye-bloom binding
    if (this.houndGroup && this.houndMixer) {
      const vis = t >= houndTl.appearT;
      this.houndGroup.visible = vis;
      if (vis) {
        const u = clamp((t - houndTl.startT) / Math.max(0.1, houndTl.endT - houndTl.startT), 0, 1);
        const hx = lerp(houndTl.x0, houndTl.x1, smoothstep(0, 1, u));
        this.houndGroup.position.set(hx, groundY(hx), -0.05);
        this.houndGroup.rotation.set(0, Math.PI, 0);

        this.houndActions.forEach((a) => {
          a.enabled = false;
          a.weight = 0;
        });
        const walking = t >= houndTl.startT && t < houndTl.endT;
        const pouncing = t >= cobraTl.strikeT;
        const clipName = pouncing && this.houndActions.has('pounce')
          ? 'pounce'
          : walking && this.houndActions.has('prowl')
          ? 'prowl'
          : this.houndActions.has('halt_snarl')
          ? 'halt_snarl'
          : 'idle_snarl';
        const act = this.houndActions.get(clipName) ?? this.houndActions.values().next().value;
        if (act) {
          act.enabled = true;
          act.weight = 1;
          act.time = pouncing
            ? clamp((t - cobraTl.strikeT) / 1.5, 0, 0.99) * act.getClip().duration
            : walking
            ? ((Math.abs(hx - houndTl.x0) / 1.25) % 1) * act.getClip().duration
            : ((t * (1 + houndVoiceRms * 0.28)) % act.getClip().duration);
        }
        if (pouncing) {
          const pu = clamp((t - cobraTl.strikeT) / 1.5, 0, 1);
          this.houndGroup.position.x = lerp(hx, hx - 1.4, smoothstep(0, 1, pu));
          this.houndGroup.position.y = groundY(this.houndGroup.position.x) + 4 * 0.45 * pu * (1 - pu);
        }
        this.houndMixer.update(0);

        // Bind hound_voice[frame] to Wolf jaw opening & crimson eye bloom
        if (this.houndJaw) {
          this.houndJaw.rotation.z = -houndVoiceRms * 0.42;
        }
        if (this.houndEyeGlow) {
          const blinkOpen = Math.min(1, Math.max(0, (t - houndTl.appearT) / 0.8));
          (this.houndEyeGlow.material as THREE.SpriteMaterial).opacity =
            blinkOpen * clamp(0.85 + houndVoiceRms * 0.15, 0.70, 1.0);
          const sc = (0.13 + houndVoiceRms * 0.11) * (0.4 + 0.6 * blinkOpen);
          this.houndEyeGlow.scale.set(sc, sc, 1);
        }
      }
    }

    // King Cobra evaluation + cobra_hiss[frame] hood flare & crimson eye bloom binding
    if (this.cobraGroup && this.cobraMixer) {
      const vis = t >= cobraTl.crawlStartT;
      this.cobraGroup.visible = vis;
      if (vis) {
        const crawlU = clamp((t - cobraTl.crawlStartT) / Math.max(0.1, cobraTl.rearT - cobraTl.crawlStartT), 0, 1);
        const cx = lerp(cobraTl.x0, cobraTl.x1, smoothstep(0, 1, crawlU));
        this.cobraGroup.position.set(cx, groundY(cx) - 0.10, 0.02);
        this.cobraGroup.rotation.set(0, 0.34, 0); // subtle 3/4 turn toward camera so wide flared hood silhouette pops!
        this.cobraGroup.scale.setScalar(1.22 + cobraHissRms * 0.05 + lightningAmt * 0.02);

        this.cobraActions.forEach((a) => {
          a.enabled = false;
          a.weight = 0;
        });

        let clipName = 'coiled_idle';
        let clipTime = 0;
        if (t < cobraTl.rearT) {
          clipName = this.cobraActions.has('flare_hood') ? 'flare_hood' : 'coiled_idle';
          const act = this.cobraActions.get(clipName);
          if (act) clipTime = clamp(crawlU, 0, 0.99) * act.getClip().duration;
        } else if (t >= cobraTl.strikeT && t < cobraTl.strikeT + 1.0) {
          clipName = this.cobraActions.has('strike') ? 'strike' : 'coiled_idle';
          const act = this.cobraActions.get(clipName);
          if (act) clipTime = clamp((t - cobraTl.strikeT) / 1.0, 0, 0.99) * act.getClip().duration;
        } else if (cobraHissRms > 0.25 && this.cobraActions.has('hiss_open')) {
          clipName = 'hiss_open';
          const act = this.cobraActions.get(clipName);
          if (act) clipTime = (t % act.getClip().duration);
        } else {
          const act = this.cobraActions.get(clipName) ?? this.cobraActions.values().next().value;
          if (act) clipTime = (t % act.getClip().duration);
        }

        const active = this.cobraActions.get(clipName) ?? this.cobraActions.values().next().value;
        if (active) {
          active.enabled = true;
          active.weight = 1;
          active.time = clipTime;
        }
        this.cobraMixer.update(0);

        // Bind cobra_hiss[frame] directly to Cobra hood flare bones + crimson eye bloom
        const flare = cobraHissRms * 0.45;
        if (this.cobraHoodL) this.cobraHoodL.rotation.z += flare;
        if (this.cobraHoodR) this.cobraHoodR.rotation.z -= flare;
        if (this.cobraEyeGlow) {
          (this.cobraEyeGlow.material as THREE.SpriteMaterial).opacity = clamp(0.60 + cobraHissRms * 0.40, 0.5, 1.0);
          const sc = 0.24 + cobraHissRms * 0.18;
          this.cobraEyeGlow.scale.set(sc, sc, 1);
        }
      }
    }
  }

  getBeamHitTargets(): Array<{ pos: THREE.Vector3; uniforms: LimboMaterialUniforms; visible: boolean }> {
    const res: Array<{ pos: THREE.Vector3; uniforms: LimboMaterialUniforms; visible: boolean }> = [];
    if (this.cobraGroup && this.cobraUniforms) {
      res.push({
        pos: this.cobraGroup.position.clone().add(new THREE.Vector3(0, 1.2, 0)),
        uniforms: this.cobraUniforms,
        visible: this.cobraGroup.visible,
      });
    }
    if (this.houndGroup && this.houndUniforms) {
      res.push({
        pos: this.houndGroup.position.clone().add(new THREE.Vector3(0, 0.55, 0)),
        uniforms: this.houndUniforms,
        visible: this.houndGroup.visible,
      });
    }
    return res;
  }
}
