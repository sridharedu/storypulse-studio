import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { ActionRegistry } from '../characters/ActionRegistry';
import { DeterministicClock } from '../core/DeterministicClock';
import { CardstockFactory } from './CardstockFactory';
import {
  type PaperBirdRig,
  type PaperCobraRig,
  type PaperDogRig,
  type PaperTortoiseRig,
  loadCreatureRigs,
} from './PaperCreatureRigs';
import { PaperHumanRig } from './PaperHumanRig';
import {
  JOURNEY_DURATION_SEC,
  JOURNEY_TOTAL_FRAMES,
  type JourneyParticleCue,
  sampleJourneyAct,
} from './journeyAct';
import {
  ACTOR_BLUEPRINTS,
  type ActionMode,
  type ActorId,
  type CameraPreset,
  type ExpressionId,
  computeSandboxScrollSpeed,
  evaluateExplodePulse,
  sampleJourneyMood,
} from './paperKinematics';
import { PainterlyBotanicalStage } from '../stage/PainterlyBotanicalStage';

export type StudioMode = 'sandbox' | 'journey';

export interface StudioState {
  mode: StudioMode;
  actor: ActorId;
  action: ActionMode;
  expression: ExpressionId;
  autoBlink: boolean;
  lipSyncDemo: boolean;
  pulseZEnabled: boolean;
  explodedTarget: number; // 0 = auto pulse (when pulseZEnabled), >0 = manual override
  showMotionArcs: boolean;
  cameraPreset: CameraPreset;
  playing: boolean;
  frame: number;
  totalFrames: number;
}

export interface RuntimeCallbacks {
  onStateChange?: (
    state: StudioState,
    meta: { dotCount: number; jumpPhaseLabel: string | null; beatTitle: string | null; effectiveExplode: number }
  ) => void;
  onContextLost?: (lost: boolean) => void;
}

/**
 * Tactile Rainbow Paper Layers Studio Runtime (`v2.0`) — Smooth 24fps deterministic Three.js WebGL2 engine.
 * - Calibrated studio cardstock lighting: LinearToneMapping (exposure 1.0), top-left 45° key light,
 *   low ambient (<= 0.30) so vibrant matte cardstock dots pop at 100% contrast against rich dark twilight diorama.
 * - Zero-collision multi-actor staging, 5-phase ballistic leap, 3D folded beak Bird, and zero-HUD ?export=1 mode.
 */
export class RainbowStudioRuntime {
  readonly isSoftwareGl: boolean;
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  readonly sandboxClock = new DeterministicClock(24, 10.0); // 240 frames
  readonly journeyClock = new DeterministicClock(24, JOURNEY_DURATION_SEC); // 1200 frames
  readonly actionRegistry = new ActionRegistry();

  private readonly canvas: HTMLCanvasElement;
  private readonly callbacks: RuntimeCallbacks;
  private readonly factory: CardstockFactory;
  private readonly stage: PainterlyBotanicalStage;
  private readonly fadeMesh: THREE.Mesh;
  private readonly fadeMat: THREE.MeshBasicMaterial;
  private readonly vignetteMesh: THREE.Mesh;
  private readonly vignetteMat: THREE.ShaderMaterial;
  private readonly ambientLight: THREE.AmbientLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly keyLight: THREE.DirectionalLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly sandboxMood = sampleJourneyMood(14.0);

  private humanRig!: PaperHumanRig;
  private dogRig!: PaperDogRig;
  private cobraRig!: PaperCobraRig;
  private birdRig!: PaperBirdRig;
  private tortoiseRig!: PaperTortoiseRig;

  private state: StudioState = {
    mode: 'sandbox',
    actor: 'human',
    action: 'idle',
    expression: 'neutral',
    autoBlink: true,
    lipSyncDemo: false,
    pulseZEnabled: true,
    explodedTarget: 0,
    showMotionArcs: false,
    cameraPreset: 'front',
    playing: true,
    frame: 0,
    totalFrames: 240,
  };

  private manualExplodedCurrent = 0;
  private lastEffectiveExplode = 0.34;
  private camGoalPos = new THREE.Vector3(0, 1.12, 8.8);
  private camGoalTarget = new THREE.Vector3(0, 0.96, 0);
  private camTransitionActive = false;

  private frameId = 0;
  private isTimer = false;
  private disposed = false;
  private lastTickTs = 0;
  private lastRenderTs = 0;
  private fracFrame = 0;
  private lastJumpPhase: string | null = null;
  private lastBeatTitle: string | null = null;
  private exportMode = false;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private ready = false;

  constructor(canvas: HTMLCanvasElement, callbacks: RuntimeCallbacks = {}) {
    this.canvas = canvas;
    this.callbacks = callbacks;

    const params = new URLSearchParams(window.location.search);
    this.exportMode = params.get('export') === '1';
    if (params.get('act') === 'journey') {
      this.state.mode = 'journey';
      this.state.totalFrames = JOURNEY_TOTAL_FRAMES;
    }

    this.isSoftwareGl = RainbowStudioRuntime.detectSoftwareGl();

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // LinearToneMapping at exposure 1.0 preserves rich saturated matte cardstock pigments without bleaching!
    this.renderer.toneMapping = THREE.LinearToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const w = window.innerWidth || 1280;
    const h = window.innerHeight || 720;
    this.renderer.setSize(w, h, false);

    // Rich dark twilight slate backdrop for 100% figure-ground separation
    this.scene.background = new THREE.Color('#1E3447');
    this.scene.fog = new THREE.FogExp2('#263E51', 0.0068);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRT.texture;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(26, w / Math.max(1, h), 0.1, 100);
    this.camera.position.copy(this.camGoalPos);
    this.scene.add(this.camera);

    // Subtle stop-motion cardstock grain & soft dark studio vignette (zero white-wash!)
    this.vignetteMat = new THREE.ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv;
        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }
        void main() {
          vec2 d = vUv - 0.5;
          float vig = smoothstep(0.44, 0.94, length(d * vec2(1.10, 1.04)));
          float grain = (hash(floor(vUv * vec2(640.0, 360.0)) + floor(uTime * 12.0)) - 0.5) * 0.032;
          vec3 tint = vec3(0.06, 0.10, 0.14);
          float alpha = vig * 0.24 + abs(grain) * 0.40;
          gl_FragColor = vec4(tint, alpha);
        }
      `,
    });
    this.vignetteMesh = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), this.vignetteMat);
    this.vignetteMesh.position.set(0, 0, -0.45);
    this.vignetteMesh.renderOrder = 998;
    this.camera.add(this.vignetteMesh);

    // Smooth camera-attached twilight slate fade plane for 50s act outro
    this.fadeMat = new THREE.MeshBasicMaterial({
      color: 0x182836,
      transparent: true,
      opacity: 0,
      depthTest: false,
      depthWrite: false,
    });
    this.fadeMesh = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), this.fadeMat);
    this.fadeMesh.position.set(0, 0, -0.42);
    this.fadeMesh.renderOrder = 999;
    this.fadeMesh.visible = false;
    this.camera.add(this.fadeMesh);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false;
    this.controls.minDistance = 1.8;
    this.controls.maxDistance = 18.0;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.minPolarAngle = Math.PI * 0.16;
    this.controls.target.copy(this.camGoalTarget);
    this.controls.addEventListener('start', () => {
      this.camTransitionActive = false;
    });

    // Calibrated Stop-Motion Studio Lighting:
    // - Low AmbientLight (<= 0.35) + gentle Hemisphere bounce so dark cardstock shadow folds stay rich
    // - Single crisp top-left 45° DirectionalLight key casting grounded shadows across the stage
    // - Subtle cool right-rear rim separating cardstock edges from twilight backdrop
    this.ambientLight = new THREE.AmbientLight('#9CB4C8', 0.28);
    this.hemiLight = new THREE.HemisphereLight('#86ACC8', '#1E2D38', 0.22);
    this.keyLight = new THREE.DirectionalLight('#FFF3DC', 1.12);
    this.keyLight.position.set(-4.6, 6.8, 5.2); // Top-left 45° studio softbox key!
    this.keyLight.castShadow = !this.isSoftwareGl;
    if (this.keyLight.castShadow) {
      this.keyLight.shadow.mapSize.set(1024, 1024);
      this.keyLight.shadow.camera.near = 1;
      this.keyLight.shadow.camera.far = 24;
      const d = 5.8;
      this.keyLight.shadow.camera.left = -d;
      this.keyLight.shadow.camera.right = d;
      this.keyLight.shadow.camera.top = d;
      this.keyLight.shadow.camera.bottom = -d;
      this.keyLight.shadow.bias = -0.0005;
      this.keyLight.shadow.normalBias = 0.02;
    }
    this.rimLight = new THREE.DirectionalLight('#84C2DA', 0.34);
    this.rimLight.position.set(4.4, 3.8, -4.4);
    this.scene.add(this.ambientLight, this.hemiLight, this.keyLight, this.rimLight);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.factory = new CardstockFactory(maxAniso);
    this.stage = new PainterlyBotanicalStage(maxAniso);
    this.scene.add(this.stage.group);

    this.canvas.addEventListener('webglcontextlost', this._onContextLost, false);
    this.canvas.addEventListener('webglcontextrestored', this._onContextRestored, false);
    window.addEventListener('resize', this._onResize);
  }

  private static detectSoftwareGl(): boolean {
    try {
      const probe = document.createElement('canvas');
      const gl = probe.getContext('webgl2') || probe.getContext('webgl');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    } catch {
      return false;
    }
  }

  private _onContextLost = (e: Event): void => {
    e.preventDefault();
    this.callbacks.onContextLost?.(true);
  };

  private _onContextRestored = (): void => {
    this.callbacks.onContextLost?.(false);
    this.renderAtFrame(this.state.frame);
  };

  private _onResize = (): void => {
    if (this.disposed) return;
    const w = window.innerWidth || 1280;
    const h = window.innerHeight || 720;
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    if (this.ready && !this.state.playing) {
      this.renderAtFrame(this.state.frame);
    }
  };

  private _activeClock(): DeterministicClock {
    return this.state.mode === 'journey' ? this.journeyClock : this.sandboxClock;
  }

  async init(): Promise<void> {
    // Instant procedural rig initialization (zero blocking GLB network fetches!)
    const creatures = await loadCreatureRigs(this.actionRegistry, this.factory);

    this.humanRig = new PaperHumanRig(this.actionRegistry, this.factory);
    this.dogRig = creatures.dog;
    this.cobraRig = creatures.cobra;
    this.birdRig = creatures.bird;
    this.tortoiseRig = creatures.tortoise;

    this.scene.add(
      this.humanRig.root,
      this.dogRig.root,
      this.cobraRig.root,
      this.birdRig.root,
      this.tortoiseRig.root
    );

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this._applyActorVisibility();
    this._computeCameraGoals(this.state.cameraPreset, this.state.actor, this.state.action);
    this.camera.position.copy(this.camGoalPos);
    this.controls.target.copy(this.camGoalTarget);
    this.controls.update();

    this.ready = true;
    this.renderAtFrame(0);
    this._emitState();

    if (!this.exportMode) {
      this.lastTickTs = performance.now();
      this.lastRenderTs = performance.now();
      this._scheduleNext();
    }
  }

  getState(): StudioState {
    return { ...this.state };
  }

  getActiveDotCount(): number {
    if (this.state.mode === 'journey') return 69; // 13 + 12 + 16 + 15 + 13
    return ACTOR_BLUEPRINTS[this.state.actor].dotCount;
  }

  private _applyActorVisibility(): void {
    if (this.state.mode === 'journey') return;
    this.humanRig.root.visible = this.state.actor === 'human';
    this.dogRig.root.visible = this.state.actor === 'dog';
    this.cobraRig.root.visible = this.state.actor === 'cobra';
    this.birdRig.root.visible = this.state.actor === 'bird';
    this.tortoiseRig.root.visible = this.state.actor === 'tortoise';

    this.humanRig.root.position.set(0, 0, 0);
    this.humanRig.root.scale.setScalar(1);
    this.dogRig.root.position.set(0, 0, 0);
    this.dogRig.root.scale.setScalar(1);
    this.cobraRig.root.position.set(0, 0, 0);
    this.cobraRig.root.scale.setScalar(1);
    this.birdRig.root.position.set(0, 0, 0);
    this.birdRig.root.scale.setScalar(1);
    this.tortoiseRig.root.position.set(0, 0, 0);
    this.tortoiseRig.root.scale.setScalar(1);
  }

  private _applyMoodToScene(mood: typeof this.sandboxMood): void {
    this.stage.applyMood(mood);
    (this.scene.background as THREE.Color).set(mood.skyTopHex);
    (this.scene.fog as THREE.FogExp2).color.set(mood.fogHex);
    this.keyLight.color.set(mood.keyLightHex);
    this.keyLight.intensity = mood.keyIntensity;
    this.hemiLight.color.set(mood.hemiSkyHex);
    this.hemiLight.groundColor.set(mood.hemiGroundHex);
    this.rimLight.color.set(mood.rimHex);
  }

  private _computeCameraGoals(preset: CameraPreset, actor: ActorId, action: ActionMode = this.state.action): void {
    const bp = ACTOR_BLUEPRINTS[actor];
    const distMap: Record<ActorId, number> = {
      human: action === 'jump' ? 11.4 : 8.6,
      bird: 6.4,
      dog: 6.8,
      cobra: 6.8,
      tortoise: 5.6,
    };
    const targetYMap: Record<ActorId, number> = {
      human: action === 'jump' ? 1.48 : 0.96,
      bird: 1.05,
      dog: 0.68,
      cobra: 0.72,
      tortoise: 0.42,
    };
    const baseDist = distMap[actor];
    const targetY = targetYMap[actor];

    if (preset === 'closeup') {
      const cy = bp.closeupY;
      this.camGoalTarget.set(0, cy, 0);
      this.camGoalPos.set(0.20, cy + 0.04, actor === 'human' ? 2.55 : 2.35);
    } else if (preset === 'threeQuarter') {
      this.camGoalTarget.set(0, targetY, 0);
      this.camGoalPos.set(baseDist * 0.52, targetY + 0.42, baseDist * 0.80);
    } else {
      this.camGoalTarget.set(0, targetY, 0);
      this.camGoalPos.set(0, targetY + 0.14, baseDist);
    }
  }

  setMode(mode: StudioMode): void {
    if (!this.ready || this.state.mode === mode) return;
    this.state.mode = mode;
    this.state.frame = 0;
    this.fracFrame = 0;
    this.state.totalFrames = mode === 'journey' ? JOURNEY_TOTAL_FRAMES : this.sandboxClock.totalFrames;
    this.fadeMesh.visible = false;
    this.fadeMat.opacity = 0;
    this.camera.fov = 26;
    this.camera.updateProjectionMatrix();
    if (mode === 'sandbox') {
      this._applyActorVisibility();
      this._computeCameraGoals(this.state.cameraPreset, this.state.actor, this.state.action);
      this.camera.position.copy(this.camGoalPos);
      this.controls.target.copy(this.camGoalTarget);
      this.controls.update();
    }
    this.renderAtFrame(0);
    this._emitState();
  }

  setActor(actor: ActorId): void {
    if (!this.ready) return;
    if (this.state.mode === 'journey') {
      this.state.mode = 'sandbox';
      this.state.totalFrames = this.sandboxClock.totalFrames;
      this.fadeMesh.visible = false;
      this.fadeMat.opacity = 0;
      this.camera.fov = 26;
      this.camera.updateProjectionMatrix();
    }
    this.state.actor = actor;
    this._applyActorVisibility();
    this._computeCameraGoals(this.state.cameraPreset, actor, this.state.action);
    if (this.exportMode || !this.state.playing) {
      this.camera.position.copy(this.camGoalPos);
      this.controls.target.copy(this.camGoalTarget);
      this.controls.update();
      this.camTransitionActive = false;
    } else {
      this.camTransitionActive = true;
    }
    this.renderAtFrame(this.state.frame);
    this._emitState();
  }

  setAction(action: ActionMode): void {
    if (!this.ready) return;
    if (this.state.mode === 'journey') {
      this.state.mode = 'sandbox';
      this.state.totalFrames = this.sandboxClock.totalFrames;
      this.fadeMesh.visible = false;
      this.fadeMat.opacity = 0;
      this.camera.fov = 26;
      this.camera.updateProjectionMatrix();
      this._applyActorVisibility();
    }
    this.state.action = action;
    this._computeCameraGoals(this.state.cameraPreset, this.state.actor, action);
    if (this.exportMode || !this.state.playing) {
      this.camera.position.copy(this.camGoalPos);
      this.controls.target.copy(this.camGoalTarget);
      this.controls.update();
      this.camTransitionActive = false;
    } else {
      this.camTransitionActive = true;
    }
    this.state.frame = 0;
    this.fracFrame = 0;
    this.renderAtFrame(0);
    this._emitState();
  }

  setExpression(expression: ExpressionId): void {
    this.state.expression = expression;
    if (this.ready) this.renderAtFrame(this.state.frame);
    this._emitState();
  }

  setAutoBlink(enabled: boolean): void {
    this.state.autoBlink = enabled;
    if (this.ready) this.renderAtFrame(this.state.frame);
    this._emitState();
  }

  setLipSyncDemo(enabled: boolean): void {
    this.state.lipSyncDemo = enabled;
    if (this.ready) this.renderAtFrame(this.state.frame);
    this._emitState();
  }

  setPulseZEnabled(enabled: boolean): void {
    this.state.pulseZEnabled = enabled;
    if (this.ready) this.renderAtFrame(this.state.frame);
    this._emitState();
  }

  setExplodedTarget(amount: number): void {
    const clamped = Math.max(0, Math.min(1, amount));
    this.state.explodedTarget = clamped;
    if (this.exportMode || !this.state.playing) {
      this.manualExplodedCurrent = clamped;
    }
    if (this.ready) this.renderAtFrame(this.state.frame);
    this._emitState();
  }

  setShowMotionArcs(show: boolean): void {
    this.state.showMotionArcs = show;
    if (this.ready) this.renderAtFrame(this.state.frame);
    this._emitState();
  }

  setCameraPreset(preset: CameraPreset): void {
    this.state.cameraPreset = preset;
    if (this.state.mode === 'journey') return;
    this._computeCameraGoals(preset, this.state.actor, this.state.action);
    if (this.exportMode || !this.state.playing) {
      this.camera.position.copy(this.camGoalPos);
      this.controls.target.copy(this.camGoalTarget);
      this.controls.update();
      this.camTransitionActive = false;
      this.renderAtFrame(this.state.frame);
    } else {
      this.camTransitionActive = true;
    }
    this._emitState();
  }

  setPlaying(playing: boolean): void {
    this.state.playing = playing;
    this.lastTickTs = performance.now();
    this._emitState();
  }

  seekFrame(frameIndex: number): void {
    const total = this._activeClock().totalFrames;
    const f = ((Math.round(frameIndex) % total) + total) % total;
    this.state.frame = f;
    this.fracFrame = f;
    if (this.ready) this.renderAtFrame(f);
    this._emitState();
  }

  private _emitState(): void {
    this.callbacks.onStateChange?.(this.getState(), {
      dotCount: this.getActiveDotCount(),
      jumpPhaseLabel: this.lastJumpPhase,
      beatTitle: this.lastBeatTitle,
      effectiveExplode: this.lastEffectiveExplode,
    });
  }

  renderAtFrame(frameIndex: number): void {
    if (!this.ready) return;
    const clk = this._activeClock();
    const f = Math.max(0, Math.min(clk.totalFrames - 1, Math.round(frameIndex)));
    this.state.frame = f;
    const t = clk.frameToTime(f);
    this.vignetteMat.uniforms.uTime.value = t;

    const manual = this.manualExplodedCurrent > 0.001 ? this.manualExplodedCurrent : null;

    if (this.state.mode === 'journey') {
      const j = sampleJourneyAct(t);
      this.lastBeatTitle = j.beatTitle;
      this.lastEffectiveExplode =
        manual !== null ? manual : this.state.pulseZEnabled ? j.explodePulse : 0;

      this._applyMoodToScene(j.mood);

      // Dynamic camera choreography + subtle Dutch tilt
      this.camera.position.set(j.cameraPos.x, j.cameraPos.y, j.cameraPos.z);
      this.controls.target.set(j.cameraTarget.x, j.cameraTarget.y, j.cameraTarget.z);
      this.camera.fov = j.cameraFov;
      this.camera.updateProjectionMatrix();
      this.controls.update();
      if (Math.abs(j.cameraRoll) > 1e-4) {
        this.camera.rotateZ(j.cameraRoll);
      }

      // 5-layer matte cardstock parallax scroll + corner fern framing anchored to viewport corners
      this.stage.update(t, j.scrollX, j.particleCues, this.camera);

      if (j.fadeOut > 0.005) {
        this.fadeMesh.visible = true;
        this.fadeMat.opacity = j.fadeOut;
      } else {
        this.fadeMesh.visible = false;
        this.fadeMat.opacity = 0;
      }

      const expl = this.lastEffectiveExplode;
      const arcs = this.state.showMotionArcs;

      this.humanRig.root.visible = j.human.visible;
      this.humanRig.root.position.set(j.human.x, j.human.yOffset, j.human.z);
      this.humanRig.root.scale.setScalar(j.human.scale);
      const hRes = this.humanRig.evaluateAt(t, j.human.action, this.camera, {
        expression: j.human.expression,
        autoBlink: true,
        lipSyncDemo: j.human.lipSync,
        explodedAmount: expl,
        showMotionArcs: arcs,
        jumpUOverride: j.humanJumpU,
        lookTarget: j.human.lookTarget,
        pulseZEnabled: this.state.pulseZEnabled,
        manualExplode: manual,
      });
      this.lastJumpPhase = hRes.jumpPhaseLabel;

      this.birdRig.root.visible = j.bird.visible;
      if (j.bird.visible) {
        this.birdRig.root.position.set(j.bird.x, j.bird.yOffset, j.bird.z);
        this.birdRig.root.scale.setScalar(j.bird.scale);
        this.birdRig.evaluateAt(t, j.bird.action, this.camera, {
          expression: j.bird.expression,
          autoBlink: true,
          lipSyncDemo: false,
          explodedAmount: expl * 0.85,
          showMotionArcs: false,
          lookTarget: j.bird.lookTarget,
          pulseZEnabled: this.state.pulseZEnabled,
          manualExplode: manual,
          facingDir: j.bird.facingDir,
        });
      }

      this.dogRig.root.visible = j.dog.visible;
      if (j.dog.visible) {
        this.dogRig.root.position.set(j.dog.x, j.dog.yOffset, j.dog.z);
        this.dogRig.root.scale.setScalar(j.dog.scale);
        this.dogRig.evaluateAt(t, j.dog.action, this.camera, {
          expression: j.dog.expression,
          autoBlink: true,
          lipSyncDemo: false,
          explodedAmount: expl * 0.82,
          showMotionArcs: false,
          lookTarget: j.dog.lookTarget,
          pulseZEnabled: this.state.pulseZEnabled,
          manualExplode: manual,
          facingDir: j.dog.facingDir,
        });
      }

      this.cobraRig.root.visible = j.cobra.visible;
      if (j.cobra.visible) {
        this.cobraRig.root.position.set(j.cobra.x, j.cobra.yOffset, j.cobra.z);
        this.cobraRig.root.scale.setScalar(j.cobra.scale);
        this.cobraRig.evaluateAt(t, j.cobra.action, this.camera, {
          expression: j.cobra.expression,
          autoBlink: true,
          lipSyncDemo: false,
          explodedAmount: expl * 0.80,
          showMotionArcs: false,
          lookTarget: j.cobra.lookTarget,
          pulseZEnabled: this.state.pulseZEnabled,
          manualExplode: manual,
          facingDir: j.cobra.facingDir,
        });
      }

      this.tortoiseRig.root.visible = j.tortoise.visible;
      if (j.tortoise.visible) {
        this.tortoiseRig.root.position.set(j.tortoise.x, j.tortoise.yOffset, j.tortoise.z);
        this.tortoiseRig.root.scale.setScalar(j.tortoise.scale);
        this.tortoiseRig.evaluateAt(t, j.tortoise.action, this.camera, {
          expression: j.tortoise.expression,
          autoBlink: true,
          lipSyncDemo: false,
          explodedAmount: expl * 0.78,
          showMotionArcs: false,
          lookTarget: j.tortoise.lookTarget,
          pulseZEnabled: this.state.pulseZEnabled,
          manualExplode: manual,
          facingDir: j.tortoise.facingDir,
        });
      }

      this.renderer.render(this.scene, this.camera);
      return;
    }

    // ─── SANDBOX MODE ───
    this.lastBeatTitle = null;
    this.fadeMesh.visible = false;
    this.fadeMat.opacity = 0;
    this._applyMoodToScene(this.sandboxMood);

    const scrollX = t * computeSandboxScrollSpeed(this.state.action);
    const sbCues: JourneyParticleCue[] = [];
    if (this.state.action === 'walk' || this.state.action === 'run') {
      sbCues.push({ kind: 'dust', x: -0.18, y: 0.08, z: 0.12, intensity: this.state.action === 'run' ? 0.85 : 0.45 });
    } else if (this.state.action === 'jump') {
      sbCues.push({ kind: 'dust', x: 0, y: 0.08, z: 0.12, intensity: 0.72 });
      sbCues.push({ kind: 'petal', x: 0, y: 1.85, z: 0.12, intensity: 0.65 });
    }
    if (this.state.expression === 'laugh') {
      sbCues.push({ kind: 'petal', x: 0, y: 1.65, z: 0.18, intensity: 0.78 });
    }

    if (!this.camTransitionActive && this.state.cameraPreset === 'front') {
      const leadX = this.state.action === 'run' ? 0.30 : this.state.action === 'walk' ? 0.18 : 0.0;
      const swayAmt = this.state.action === 'run' ? 0.14 : this.state.action === 'walk' ? 0.09 : 0.04;
      const bobAmt =
        this.state.action === 'run'
          ? Math.abs(Math.sin(t * 7.8)) * 0.032
          : this.state.action === 'walk'
          ? Math.abs(Math.sin(t * 5.2)) * 0.016
          : 0;
      this.camera.position.x = this.camGoalPos.x + leadX + Math.sin(t * 0.9) * swayAmt;
      this.camera.position.y = this.camGoalPos.y + bobAmt + Math.sin(t * 1.3) * (swayAmt * 0.24);
      this.controls.target.x = this.camGoalTarget.x + leadX * 0.6;
      this.controls.update();
    }

    this.stage.update(t, scrollX, sbCues, this.camera);

    const effectiveExplode = evaluateExplodePulse(
      t,
      this.state.action,
      this.state.expression,
      this.state.pulseZEnabled,
      manual
    );
    this.lastEffectiveExplode = effectiveExplode;

    const commonOpts = {
      expression: this.state.expression,
      autoBlink: this.state.autoBlink,
      lipSyncDemo: this.state.lipSyncDemo,
      explodedAmount: effectiveExplode,
      showMotionArcs: this.state.showMotionArcs,
      pulseZEnabled: this.state.pulseZEnabled,
      manualExplode: manual,
    };

    let res: { jumpPhaseLabel: string | null } = { jumpPhaseLabel: null };
    if (this.state.actor === 'human') {
      res = this.humanRig.evaluateAt(t, this.state.action, this.camera, commonOpts);
    } else if (this.state.actor === 'dog') {
      res = this.dogRig.evaluateAt(t, this.state.action, this.camera, { ...commonOpts, facingDir: 1 });
    } else if (this.state.actor === 'cobra') {
      res = this.cobraRig.evaluateAt(t, this.state.action, this.camera, { ...commonOpts, facingDir: -1 });
    } else if (this.state.actor === 'bird') {
      res = this.birdRig.evaluateAt(t, this.state.action, this.camera, { ...commonOpts, facingDir: 1 });
    } else if (this.state.actor === 'tortoise') {
      res = this.tortoiseRig.evaluateAt(t, this.state.action, this.camera, { ...commonOpts, facingDir: -1 });
    }

    this.lastJumpPhase = res.jumpPhaseLabel;
    this.renderer.render(this.scene, this.camera);
  }

  private _afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.isTimer = true;
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const st = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (st === gl.UNSIGNALED) {
        this.isTimer = true;
        this.frameId = window.setTimeout(poll, 6);
      } else {
        if (sync) gl.deleteSync(sync);
        this.isTimer = true;
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.isTimer = true;
    this.frameId = window.setTimeout(poll, 6);
  }

  private _scheduleNext(): void {
    if (this.disposed || this.exportMode) return;
    if (this.isSoftwareGl) {
      this._afterDraw(this._tick);
    } else {
      this.isTimer = false;
      this.frameId = requestAnimationFrame(this._tick);
    }
  }

  private _tick = (): void => {
    if (this.disposed || !this.ready) return;
    const now = performance.now();
    const dt = Math.min(0.12, Math.max(0.001, (now - this.lastRenderTs) / 1000));
    this.lastRenderTs = now;

    if (Math.abs(this.manualExplodedCurrent - this.state.explodedTarget) > 0.002) {
      this.manualExplodedCurrent = THREE.MathUtils.damp(this.manualExplodedCurrent, this.state.explodedTarget, 8.5, dt);
    } else {
      this.manualExplodedCurrent = this.state.explodedTarget;
    }

    if (this.camTransitionActive && this.state.mode === 'sandbox') {
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, this.camGoalPos.x, 7.5, dt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, this.camGoalPos.y, 7.5, dt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, this.camGoalPos.z, 7.5, dt);
      this.controls.target.x = THREE.MathUtils.damp(this.controls.target.x, this.camGoalTarget.x, 7.5, dt);
      this.controls.target.y = THREE.MathUtils.damp(this.controls.target.y, this.camGoalTarget.y, 7.5, dt);
      this.controls.target.z = THREE.MathUtils.damp(this.controls.target.z, this.camGoalTarget.z, 7.5, dt);

      if (
        this.camera.position.distanceTo(this.camGoalPos) < 0.01 &&
        this.controls.target.distanceTo(this.camGoalTarget) < 0.01
      ) {
        this.camera.position.copy(this.camGoalPos);
        this.controls.target.copy(this.camGoalTarget);
        this.camTransitionActive = false;
      }
    }

    this.controls.update();

    if (this.state.playing) {
      const elapsed = Math.min(0.15, (now - this.lastTickTs) / 1000);
      this.lastTickTs = now;
      const total = this._activeClock().totalFrames;
      this.fracFrame = (this.fracFrame + elapsed * 24.0) % total;
      const nextFrame = Math.floor(this.fracFrame);
      if (
        nextFrame !== this.state.frame ||
        this.camTransitionActive ||
        Math.abs(this.manualExplodedCurrent - this.state.explodedTarget) > 0.002
      ) {
        this.renderAtFrame(nextFrame);
        this._emitState();
      }
    } else if (
      this.camTransitionActive ||
      Math.abs(this.manualExplodedCurrent - this.state.explodedTarget) > 0.002
    ) {
      this.renderAtFrame(this.state.frame);
    }

    this._scheduleNext();
  };

  dispose(): void {
    this.disposed = true;
    if (this.isTimer) clearTimeout(this.frameId);
    else cancelAnimationFrame(this.frameId);
    window.removeEventListener('resize', this._onResize);
    this.canvas.removeEventListener('webglcontextlost', this._onContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this._onContextRestored);
    this.controls.dispose();
    this.humanRig?.dispose();
    this.dogRig?.dispose();
    this.cobraRig?.dispose();
    this.birdRig?.dispose();
    this.tortoiseRig?.dispose();
    this.stage.dispose();
    this.factory.dispose();
    this.vignetteMesh.geometry.dispose();
    this.vignetteMat.dispose();
    this.fadeMesh.geometry.dispose();
    this.fadeMat.dispose();
    this.envRT?.dispose();
    this.renderer.dispose();
  }
}
