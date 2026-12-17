import * as THREE from 'three';
import { ActionRegistry } from '../characters/ActionRegistry';
import { CharacterActor, type CharacterProfile } from '../characters/CharacterActor';
import { PredatorActor } from '../characters/PredatorActor';
import type { ActionSegment } from '../characters/TimelineEvaluator';
import { DeterministicClock, type AudioEnvelope, type RuntimeOptions } from './DeterministicClock';
import { clamp, smoothstep } from './SeededRandom';
import { AtmosphereSystem } from '../stage/AtmosphereSystem';
import { BiomeLoader } from '../stage/BiomeLoader';
import { CameraRig, type CameraCue } from '../stage/CameraRig';
import { LightingRig } from '../stage/LightingRig';
import { PropAnimator, type PropTimelineConfig } from '../stage/PropAnimator';
import { PuddleReflector } from '../stage/PuddleReflector';
import { PostProcessor } from '../stage/PostProcessor';

export interface SceneScreenplay {
  id: string;
  title: string;
  fps: number;
  durationSec: number;
  biome: string;
  cameraCues: CameraCue[];
  rajuSegments: ActionSegment[];
  meenaSegments: ActionSegment[];
  props?: PropTimelineConfig;
  outro?: {
    blackoutT: number;
    cardStartT: number;
    cardEndT: number;
  };
  houndTimeline: {
    startT: number;
    endT: number;
    x0: number;
    x1: number;
    appearT: number;
  };
  cobraTimeline: {
    crawlStartT: number;
    rearT: number;
    strikeT: number;
    x0: number;
    x1: number;
  };
  lightningBeats: Array<{ t: number; dur: number; intensity: number; freeze?: boolean }>;
}

/**
 * Main Three.js WebGL2 Studio Runtime — writes once, runs any declarative Scene JSON.
 */
export class StudioRuntime {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  clock: DeterministicClock;
  readonly biomeLoader = new BiomeLoader();
  readonly actionRegistry = new ActionRegistry();
  readonly lightingRig = new LightingRig();

  private cameraRig!: CameraRig;
  private atmosphere!: AtmosphereSystem;
  private puddleReflector: PuddleReflector | null = null;
  private postProcessor!: PostProcessor;
  private screenplay!: SceneScreenplay;
  private envelope: AudioEnvelope | null = null;

  private raju!: CharacterActor;
  private meena!: CharacterActor;
  private predators: PredatorActor | null = null;
  private propAnimator: PropAnimator | null = null;
  private eyeGlowTex!: THREE.Texture;

  private outroCardMesh: THREE.Mesh | null = null;
  private readonly width = 2560;
  private readonly height = 1440;
  private readonly opts: RuntimeOptions;

  constructor(canvas: HTMLCanvasElement, opts: RuntimeOptions) {
    this.opts = opts;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    this.renderer.setSize(this.width, this.height, false);
    this.renderer.setPixelRatio(1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.clock = new DeterministicClock(24, 72.0);
  }

  private _createRadialGlowTexture(): THREE.Texture {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
    g.addColorStop(0, 'rgba(255,255,255,1.0)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.45)');
    g.addColorStop(1, 'rgba(255,255,255,0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private _createOutroCardTexture(): THREE.Texture {
    const c = document.createElement('canvas');
    c.width = 1536;
    c.height = 640;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);

    // Subtle dark vignette backdrop behind logotype (radius < 320px keeps edges 100% seam-free)
    const bg = ctx.createRadialGradient(768, 320, 30, 768, 320, 310);
    bg.addColorStop(0, 'rgba(5, 5, 7, 0.88)');
    bg.addColorStop(0.60, 'rgba(5, 5, 7, 0.45)');
    bg.addColorStop(1, 'rgba(5, 5, 7, 0.0)');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, c.width, c.height);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Silver moonlit brand logotype: `eeZstories` with crimson #d62828 predator eye dot over 'i'
    ctx.shadowColor = 'rgba(207, 216, 227, 0.45)';
    ctx.shadowBlur = 24;
    ctx.fillStyle = '#eef5ff';
    ctx.font = '700 112px Georgia, "Times New Roman", serif';
    ctx.fillText('eeZstories', 768, 212);

    // Crimson predator-eye ember centered cleanly over the 'i' tittle in eeZstories
    const eyeX = 920;
    const eyeY = 171;
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#050507';
    ctx.beginPath();
    ctx.arc(eyeX, eyeY, 15, 0, Math.PI * 2);
    ctx.fill();
    const eyeGlow = ctx.createRadialGradient(eyeX, eyeY, 2, eyeX, eyeY, 22);
    eyeGlow.addColorStop(0, 'rgba(214, 40, 40, 0.95)');
    eyeGlow.addColorStop(0.45, 'rgba(214, 40, 40, 0.35)');
    eyeGlow.addColorStop(1, 'rgba(214, 40, 40, 0.0)');
    ctx.shadowBlur = 0;
    ctx.fillStyle = eyeGlow;
    ctx.beginPath();
    ctx.arc(eyeX, eyeY, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ff4b4b';
    ctx.beginPath();
    ctx.arc(eyeX, eyeY, 5, 0, Math.PI * 2);
    ctx.fill();

    // Story subtitle
    ctx.fillStyle = '#cfd8e3';
    ctx.font = '600 28px system-ui, -apple-system, sans-serif';
    ctx.fillText('THE FORBIDDEN JUNGLE   ·   FULL STORY COMING SOON', 768, 306);

    // Thin silver hairline divider
    const lineGrad = ctx.createLinearGradient(420, 0, 1116, 0);
    lineGrad.addColorStop(0, 'rgba(207, 216, 227, 0.0)');
    lineGrad.addColorStop(0.5, 'rgba(207, 216, 227, 0.55)');
    lineGrad.addColorStop(1, 'rgba(207, 216, 227, 0.0)');
    ctx.strokeStyle = lineGrad;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(420, 356);
    ctx.lineTo(1116, 356);
    ctx.stroke();

    // Clever in-theme horror CTA
    ctx.fillStyle = '#9aa5b4';
    ctx.font = 'italic 500 27px Georgia, serif';
    ctx.fillText("Don't walk the dark alone...", 768, 408);

    // Etched silver outline YouTube Subscribe badge (100% LIMBO aesthetic)
    const bx = 428;
    const by = 456;
    const bw = 680;
    const bh = 66;
    ctx.fillStyle = 'rgba(12, 14, 18, 0.78)';
    ctx.strokeStyle = 'rgba(207, 216, 227, 0.72)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 33);
    ctx.fill();
    ctx.stroke();

    // Small crimson pulse dot beside subscribe text
    ctx.fillStyle = '#d62828';
    ctx.beginPath();
    ctx.arc(bx + 42, by + bh / 2, 7, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#eef5ff';
    ctx.font = '600 24px system-ui, -apple-system, sans-serif';
    ctx.fillText('SUBSCRIBE  ·  BEFORE THE NEXT SHADOW MOVES', 782, by + bh / 2 + 1);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  async init(): Promise<void> {
    this.scene.background = new THREE.Color('#050507');
    this.scene.add(this.lightingRig.group);
    this.eyeGlowTex = this._createRadialGlowTexture();

    const loader = new THREE.TextureLoader();
    const loadTex = (url: string, wrap = false) =>
      new Promise<THREE.Texture>((resolve, reject) => {
        loader.load(
          url,
          (t) => {
            t.colorSpace = THREE.SRGBColorSpace;
            if (wrap) {
              t.wrapS = THREE.RepeatWrapping;
              t.wrapT = THREE.RepeatWrapping;
            }
            resolve(t);
          },
          undefined,
          reject
        );
      });

    const grainPaths = Array.from({ length: 8 }, (_, i) => `/assets/textures/film_grain_pack/grain_${String(i).padStart(2, '0')}.png`);
    const [screenRes, envRes, rajuRes, meenaRes, biomeManifest, fogTex, _actionLib, ...grainTexs] = await Promise.all([
      fetch(`/scenes/${this.opts.sceneName}/scene.json`),
      fetch(`/scenes/${this.opts.sceneName}/audio_envelope.json`).catch(() => null),
      fetch('/assets/rigs/humanoid/profiles/raju.json'),
      fetch('/assets/rigs/humanoid/profiles/meena.json'),
      this.biomeLoader.load('/assets/biomes/limbo_forest'),
      loadTex('/assets/textures/fog_perlin_seamless.png', true),
      this.actionRegistry.loadHumanoidLibrary('/assets/rigs/humanoid'),
      ...grainPaths.map((p) => loadTex(p, true)),
    ]);

    this.screenplay = (await screenRes.json()) as SceneScreenplay;
    this.clock = new DeterministicClock(this.screenplay.fps || 24, this.screenplay.durationSec || 120.0);
    if (envRes && envRes.ok) {
      this.envelope = (await envRes.json()) as AudioEnvelope;
    }

    const camDef = biomeManifest.cameraDefaults;
    this.cameraRig = new CameraRig(16 / 9, camDef.centerY, camDef.cameraZ);
    this.cameraRig.camera.layers.enableAll();
    this.cameraRig.setCues(this.screenplay.cameraCues);

    this.atmosphere = new AtmosphereSystem(fogTex, 450);
    this.postProcessor = new PostProcessor(this.renderer, this.scene, this.cameraRig.camera, this.width, this.height, grainTexs);

    // Mount biome and puddle reflector (hidden only if ?gate=gate1 wants clean silhouette ground)
    this.scene.add(this.biomeLoader.group);
    if (this.opts.gateMode === 'gate1') {
      // Gate 1: clean neutral LIMBO silhouette backdrop + crisp flat stage line
      const l1 = this.biomeLoader.planeMeshes.get('L1_trees');
      const l2 = this.biomeLoader.planeMeshes.get('L2_banyan');
      const l4 = this.biomeLoader.planeMeshes.get('L4_foreground');
      if (l1) l1.visible = false;
      if (l2) l2.visible = false;
      if (l4) l4.visible = false;
    } else {
      this.scene.add(this.atmosphere.group);
      if (this.biomeLoader.puddleMaskTexture) {
        const visH = camDef.visibleHeightAtZ0 * 1.04;
        const plateW = visH * (biomeManifest.plateResolution[0] / biomeManifest.plateResolution[1]);
        this.puddleReflector = new PuddleReflector(
          plateW,
          visH,
          camDef.centerY,
          this.biomeLoader.getGroundY(0) - 0.14,
          this.biomeLoader.puddleMaskTexture
        );
        this.scene.add(this.puddleReflector.mesh);
      }
    }

    // Humanoid cast (Raju + Meena sharing master ActionRegistry)
    const rajuProf = (await rajuRes.json()) as CharacterProfile;
    const meenaProf = (await meenaRes.json()) as CharacterProfile;
    this.raju = new CharacterActor(rajuProf, this.actionRegistry, this.eyeGlowTex);
    this.meena = new CharacterActor(meenaProf, this.actionRegistry, this.eyeGlowTex);
    this.scene.add(this.raju.root, this.meena.root);

    if (this.opts.gateMode === 'gate1') {
      // Gate 1 verification sequence: fluent walk -> sweep -> lowJump -> highJump -> freeze
      this.raju
        .setStartPose(-5.5, 0.15, 1)
        .walk(-1.0, 4.5, true)
        .lowJump(0.4, 0.55)
        .highJump(3.2, 1.05)
        .freeze(3.9);
      this.meena
        .setStartPose(-6.8, -0.15, 1)
        .walk(-2.4, 4.5)
        .jump(-0.6, 0.75)
        .idle(4.75);
      this.cameraRig.setCues([{ t0: 0, t1: 10, x0: 0, x1: 0, y0: 0.6, y1: 0.6, z0: 27, z1: 27 }]);
    } else if (this.opts.gateMode === 'demo') {
      // Full limbo_forest stage demo exercising fluent character API + puddles + rain + mist
      this.raju
        .setStartPose(-5.0, 0.15, 1)
        .walk(-0.8, 4.2, true)
        .sweep(1.5)
        .lowJump(0.4, 0.55)
        .highJump(2.8, 1.05)
        .freeze(2.7);
      this.meena
        .setStartPose(-6.2, -0.15, 1)
        .walk(-2.1, 4.2)
        .idle(1.5)
        .jump(-0.4, 0.75)
        .crouch(3.55);
      this.cameraRig.setCues([{ t0: 0, t1: 10, x0: -0.6, x1: 0.8, y0: 1.15, y1: 1.25, z0: 30, z1: 27 }]);
    } else {
      this.raju.setSegments(this.screenplay.rajuSegments);
      this.meena.setSegments(this.screenplay.meenaSegments);
    }

    // Creature Cast (King Cobra + Stalking Wolf) + Scene Props (Spider & Night Bird)
    if (this.opts.gateMode !== 'gate1' && this.opts.gateMode !== 'gate2' && this.opts.gateMode !== 'demo') {
      this.predators = new PredatorActor();
      this.propAnimator = new PropAnimator();
      await Promise.all([
        this.predators.load(this.actionRegistry, this.eyeGlowTex),
        this.propAnimator.load('/assets/props'),
      ]);
      this.propAnimator.setConfig(this.screenplay.props);
      this.scene.add(this.predators.group, this.propAnimator.group);
    }

    // Outro Brand End Card (strictly hidden until 64.0s-72.0s)
    const cardMat = new THREE.MeshBasicMaterial({
      map: this._createOutroCardTexture(),
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.outroCardMesh = new THREE.Mesh(new THREE.PlaneGeometry(11.4, 4.75), cardMat);
    this.outroCardMesh.position.set(0, 1.48, 3.8);
    this.outroCardMesh.layers.set(1); // Layer 1 only: strictly excluded from Layer 0 puddle reflections!
    this.outroCardMesh.visible = false;
    this.scene.add(this.outroCardMesh);
  }

  renderAtFrame(frameIndex: number): void {
    const f = Math.max(0, Math.min(this.clock.totalFrames - 1, Math.round(frameIndex)));
    const t = this.clock.frameToTime(f);
    const thunderRms =
      DeterministicClock.sampleEnvelope(this.envelope, f, 'thunder_sfx') ||
      DeterministicClock.sampleEnvelope(this.envelope, f, 'thunder');
    const cobraRms =
      DeterministicClock.sampleEnvelope(this.envelope, f, 'cobra_hiss') ||
      DeterministicClock.sampleEnvelope(this.envelope, f, 'cobra');
    const houndRms =
      DeterministicClock.sampleEnvelope(this.envelope, f, 'hound_voice') ||
      DeterministicClock.sampleEnvelope(this.envelope, f, 'hound');

    let lightningAmt = thunderRms * 0.85;
    let freezeImpact = false;
    for (const lb of this.screenplay.lightningBeats) {
      if (t >= lb.t && t <= lb.t + lb.dur) {
        const u = (t - lb.t) / lb.dur;
        lightningAmt = Math.max(lightningAmt, Math.sin(u * Math.PI) * lb.intensity);
        if (lb.freeze) freezeImpact = true;
      }
    }

    const durSec = this.screenplay.durationSec || 115.0;
    const blackoutT = this.screenplay.outro?.blackoutT ?? 107.0;
    const inOutroBlackout = this.opts.gateMode === 'full' && t >= blackoutT;

    // 1. Toggle stage visibility cleanly at 1:47.0 hard cut to pitch black
    this.biomeLoader.group.visible = !inOutroBlackout;
    this.lightingRig.group.visible = !inOutroBlackout;
    if (this.puddleReflector) this.puddleReflector.mesh.visible = !inOutroBlackout && this.opts.gateMode !== 'gate1';
    if (this.atmosphere) this.atmosphere.group.visible = !inOutroBlackout && this.opts.gateMode !== 'gate1';
    if (this.predators) this.predators.group.visible = !inOutroBlackout;
    if (this.propAnimator) this.propAnimator.group.visible = !inOutroBlackout;

    if (inOutroBlackout) {
      this.raju.root.visible = false;
      this.meena.root.visible = false;
      this.scene.background = new THREE.Color('#000000');

      const cardStartT = this.screenplay.outro?.cardStartT ?? 108.5;
      const cardEndT = this.screenplay.outro?.cardEndT ?? 113.5;
      let fade = 0.0;
      if (this.outroCardMesh) {
        if (t < cardStartT) {
          this.outroCardMesh.visible = false;
          fade = 0.0;
        } else {
          const fadeIn = smoothstep(cardStartT, cardStartT + 1.2, t);
          const fadeOut = 1.0 - smoothstep(cardEndT, durSec - 0.1, t);
          const cardVis = fadeIn * fadeOut;
          this.outroCardMesh.visible = cardVis > 0.01;
          this.cameraRig.evaluateAt(t, 0, true);
          this.outroCardMesh.position.set(
            this.cameraRig.camera.position.x,
            this.cameraRig.camera.position.y,
            this.cameraRig.camera.position.z - 22.0
          );
          (this.outroCardMesh.material as THREE.MeshBasicMaterial).opacity = cardVis;
          fade = fadeOut;
        }
      }
      this.postProcessor.render(this.renderer, this.scene, this.cameraRig.camera, f, fade, 0.35, 0.0);
      return;
    }

    this.scene.background = new THREE.Color('#040406');

    // Spike L0 luminous silver-grey sky brightness cleanly during lightning flashes
    const skyMesh = this.biomeLoader.planeMeshes.get('L0_sky');
    if (skyMesh) {
      const skyMat = skyMesh.material as THREE.MeshBasicMaterial;
      const boost = 1.0 + lightningAmt * 0.95;
      skyMat.color.setRGB(boost, boost, boost);
    }

    const groundY = (x: number) => this.biomeLoader.getGroundY(x) - 0.12;
    const rajuState = this.raju.evaluateAt(t, groundY, 0.15, lightningAmt);
    this.meena.evaluateAt(t, groundY, -0.15, lightningAmt);

    const { rimStrengthSpike } = this.cameraRig.evaluateAt(t, thunderRms, freezeImpact);

    // Evaluate Cobra & Wolf first so flashlight beam alignment dynamically boosts hit predator rim-light
    if (this.predators) {
      this.predators.evaluateAt(
        t,
        groundY,
        this.screenplay.houndTimeline,
        this.screenplay.cobraTimeline,
        cobraRms,
        houndRms,
        lightningAmt
      );
    }

    // Pure-LIMBO obsidian silhouettes (#040406, max 0.14 normal rim -> spikes to 1.4+ on lightning)
    const baseRim = 0.12;
    const allUniforms = [
      this.raju.uniforms,
      this.meena.uniforms,
      ...(this.predators ? this.predators.uniformsList : []),
    ];
    this.lightingRig.updateSilhouetteUniforms(
      allUniforms,
      rajuState.torchOrigin,
      rajuState.torchTarget,
      rajuState.torchPower,
      lightningAmt,
      baseRim
    );
    if (rimStrengthSpike > 1.2 && (lightningAmt > 0.15 || freezeImpact)) {
      for (const u of allUniforms) u.uRimStrength.value = Math.max(u.uRimStrength.value, Math.min(1.5, rimStrengthSpike));
    }

    // Dynamically boost rim-light on whichever predator Raju's flashlight cone points toward
    if (this.predators && rajuState.torchOrigin && rajuState.torchTarget && rajuState.torchPower > 0.05) {
      const beamDir = rajuState.torchTarget.clone().sub(rajuState.torchOrigin).normalize();
      for (const pred of this.predators.getBeamHitTargets()) {
        if (!pred.visible) continue;
        const toPred = pred.pos.clone().sub(rajuState.torchOrigin).normalize();
        const align = Math.max(0, beamDir.dot(toPred));
        if (align > 0.72) {
          const hitStrength = ((align - 0.72) / 0.28) * 0.42 * rajuState.torchPower;
          pred.uniforms.uRimStrength.value = Math.min(1.5, pred.uniforms.uRimStrength.value + hitStrength);
        }
      }
    }

    this.lightingRig.evaluateAt(
      rajuState.torchOrigin,
      rajuState.torchTarget,
      rajuState.torchPower,
      lightningAmt,
      t,
      this.cameraRig.camera.position.x
    );

    // Weather Arc: 0% dry dead-still until 36.2s -> sudden 100% downpour (36.2-37.4s) -> 50% drizzle (83.0-107.0s)
    let rainIntensity = 0.0;
    if (this.opts.gateMode === 'demo') {
      rainIntensity = 0.65;
    } else if (t >= 36.2) {
      const surge = smoothstep(36.2, 37.4, t);
      const easeOut = 1.0 - smoothstep(83.0, 84.5, t) * 0.5;
      rainIntensity = clamp(surge * easeOut, 0.0, 1.0);
    }
    if (this.opts.gateMode !== 'gate1') {
      this.atmosphere.evaluateAt(t, rainIntensity, lightningAmt);
    }

    if (this.propAnimator) {
      this.propAnimator.evaluateAt(t, lightningAmt);
    }

    // Half-res puddle reflections strictly on Layer 0 (never HUD/outro cards!)
    if (this.puddleReflector && this.opts.gateMode !== 'gate1') {
      this.puddleReflector.renderReflection(this.renderer, this.scene, this.cameraRig.camera, t, rainIntensity);
    }

    if (this.outroCardMesh) {
      this.outroCardMesh.visible = false;
    }

    // Smooth fade to pitch black right before 107.0s cut + Shot 11 tightening vignette
    const preFade = this.opts.gateMode === 'full' ? 1.0 - smoothstep(blackoutT - 0.35, blackoutT, t) : 1.0;
    const vignette = this.opts.gateMode === 'full' ? 0.35 + smoothstep(98.0, 107.0, t) * 0.30 : 0.35;
    let whiteout = 0.0;
    if (this.opts.gateMode === 'full' && t >= 106.58 && t <= 106.72) {
      whiteout = Math.sin(((t - 106.58) / 0.14) * Math.PI) * 0.92;
    }

    this.postProcessor.render(this.renderer, this.scene, this.cameraRig.camera, f, preFade, vignette, whiteout);
  }
}
