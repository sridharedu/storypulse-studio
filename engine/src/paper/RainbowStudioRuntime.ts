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
  ACTOR_BLUEPRINTS,
  type ActionMode,
  type ActorId,
  type CameraPreset,
  type ExpressionId,
  PAPER_COLORS,
} from './paperKinematics';
import { PainterlyBotanicalStage } from '../stage/PainterlyBotanicalStage';

export interface StudioState {
  actor: ActorId;
  action: ActionMode;
  expression: ExpressionId;
  autoBlink: boolean;
  lipSyncDemo: boolean;
  explodedTarget: number; // 0..1
  showMotionArcs: boolean;
  cameraPreset: CameraPreset;
  playing: boolean;
  frame: number;
  totalFrames: number;
}

export interface RuntimeCallbacks {
  onStateChange?: (state: StudioState, meta: { dotCount: number; jumpPhaseLabel: string | null }) => void;
  onContextLost?: (lost: boolean) => void;
}

/**
 * Rainbow Paper Layers Studio Runtime — Smooth 24fps native deterministic Three.js WebGL2 engine.
 * Preserves ActionRegistry + Mixamo/Blender .glb motion drivers, DeterministicClock, and
 * window.renderAtFrame(frameIndex) for ?export=1 deterministic capture.
 */
export class RainbowStudioRuntime {
  readonly isSoftwareGl: boolean;
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  readonly clock = new DeterministicClock(24, 10.0); // 240-frame smooth seamless preview loop
  readonly actionRegistry = new ActionRegistry();

  private readonly canvas: HTMLCanvasElement;
  private readonly callbacks: RuntimeCallbacks;
  private readonly factory: CardstockFactory;
  private readonly stage: PainterlyBotanicalStage;

  private humanRig!: PaperHumanRig;
  private dogRig!: PaperDogRig;
  private cobraRig!: PaperCobraRig;
  private birdRig!: PaperBirdRig;
  private tortoiseRig!: PaperTortoiseRig;

  private state: StudioState = {
    actor: 'human',
    action: 'idle',
    expression: 'neutral',
    autoBlink: true,
    lipSyncDemo: false,
    explodedTarget: 0,
    showMotionArcs: false,
    cameraPreset: 'front',
    playing: true,
    frame: 0,
    totalFrames: 240,
  };

  private explodedCurrent = 0;
  private camGoalPos = new THREE.Vector3(0, 1.04, 8.8);
  private camGoalTarget = new THREE.Vector3(0, 0.92, 0);
  private camTransitionActive = false;

  private frameId = 0;
  private isTimer = false;
  private disposed = false;
  private lastTickTs = 0;
  private lastRenderTs = 0;
  private fracFrame = 0;
  private lastJumpPhase: string | null = null;
  private exportMode = false;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private ready = false;

  constructor(canvas: HTMLCanvasElement, callbacks: RuntimeCallbacks = {}) {
    this.canvas = canvas;
    this.callbacks = callbacks;

    const params = new URLSearchParams(window.location.search);
    this.exportMode = params.get('export') === '1';

    this.isSoftwareGl = RainbowStudioRuntime.detectSoftwareGl();

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const w = window.innerWidth || 1280;
    const h = window.innerHeight || 720;
    this.renderer.setSize(w, h, false);

    this.scene.background = new THREE.Color(PAPER_COLORS.slateDark);
    this.scene.fog = new THREE.FogExp2('#335061', 0.026);

    // Subtle procedural studio environment reflections (gentle for matte cardstock)
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRT.texture;
    pmrem.dispose();

    // Telephoto perspective camera preserving crisp 2.5D layered silhouettes + Z parallax
    this.camera = new THREE.PerspectiveCamera(26, w / Math.max(1, h), 0.1, 100);
    this.camera.position.copy(this.camGoalPos);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false;
    this.controls.minDistance = 1.8;
    this.controls.maxDistance = 15.0;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.minPolarAngle = Math.PI * 0.18;
    this.controls.target.copy(this.camGoalTarget);
    this.controls.addEventListener('start', () => {
      // Cancel preset glide when user manually orbits
      this.camTransitionActive = false;
    });

    // Warm key light + cool sky/ground hemisphere + soft paper rim backlight
    const hemi = new THREE.HemisphereLight('#DCE6E8', '#233642', 0.92);
    const key = new THREE.DirectionalLight('#FFF1DA', 1.45);
    key.position.set(3.2, 6.2, 5.4);
    key.castShadow = !this.isSoftwareGl;
    if (key.castShadow) {
      key.shadow.mapSize.set(1024, 1024);
      key.shadow.camera.near = 1;
      key.shadow.camera.far = 20;
      const d = 3.2;
      key.shadow.camera.left = -d;
      key.shadow.camera.right = d;
      key.shadow.camera.top = d;
      key.shadow.camera.bottom = -d;
      key.shadow.bias = -0.0005;
      key.shadow.normalBias = 0.02;
    }
    const rim = new THREE.DirectionalLight('#A6CCD8', 0.62);
    rim.position.set(-4.0, 3.6, -4.2);
    this.scene.add(hemi, key, rim);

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

  async init(): Promise<void> {
    // Load existing Mixamo humanoid library + creature GLB drivers
    await this.actionRegistry.loadHumanoidLibrary('/assets/rigs/humanoid');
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
    this._computeCameraGoals(this.state.cameraPreset, this.state.actor);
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
    return ACTOR_BLUEPRINTS[this.state.actor].dotCount;
  }

  private _applyActorVisibility(): void {
    this.humanRig.root.visible = this.state.actor === 'human';
    this.dogRig.root.visible = this.state.actor === 'dog';
    this.cobraRig.root.visible = this.state.actor === 'cobra';
    this.birdRig.root.visible = this.state.actor === 'bird';
    this.tortoiseRig.root.visible = this.state.actor === 'tortoise';
  }

  private _computeCameraGoals(preset: CameraPreset, actor: ActorId): void {
    const bp = ACTOR_BLUEPRINTS[actor];
    const distMap: Record<ActorId, number> = {
      human: 8.8,
      bird: 6.9,
      dog: 6.6,
      cobra: 6.4,
      tortoise: 5.5,
    };
    const targetYMap: Record<ActorId, number> = {
      human: 0.92,
      bird: 0.72,
      dog: 0.36,
      cobra: 0.58,
      tortoise: 0.28,
    };
    const baseDist = distMap[actor];
    const targetY = targetYMap[actor];

    if (preset === 'closeup') {
      const cy = bp.closeupY - 0.08;
      this.camGoalTarget.set(0, cy, 0);
      this.camGoalPos.set(0.28, cy + 0.04, actor === 'human' ? 2.65 : 2.35);
    } else if (preset === 'threeQuarter') {
      this.camGoalTarget.set(0, targetY, 0);
      this.camGoalPos.set(baseDist * 0.54, targetY + 0.48, baseDist * 0.80);
    } else {
      this.camGoalTarget.set(0, targetY, 0);
      this.camGoalPos.set(0, targetY + 0.14, baseDist);
    }
  }

  setActor(actor: ActorId): void {
    if (!this.ready || this.state.actor === actor) return;
    this.state.actor = actor;
    this._applyActorVisibility();
    this._computeCameraGoals(this.state.cameraPreset, actor);
    this.camTransitionActive = true;
    this.renderAtFrame(this.state.frame);
    this._emitState();
  }

  setAction(action: ActionMode): void {
    if (!this.ready) return;
    this.state.action = action;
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

  setExplodedTarget(amount: number): void {
    const clamped = Math.max(0, Math.min(1, amount));
    this.state.explodedTarget = clamped;
    if (this.exportMode || !this.state.playing) {
      this.explodedCurrent = clamped;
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
    this._computeCameraGoals(preset, this.state.actor);
    if (this.exportMode) {
      this.camera.position.copy(this.camGoalPos);
      this.controls.target.copy(this.camGoalTarget);
      this.controls.update();
      this.camTransitionActive = false;
    } else {
      this.camTransitionActive = true;
    }
    if (this.ready && !this.state.playing) {
      // Snap cleanly on paused inspection so preset click responds immediately
      this.camera.position.copy(this.camGoalPos);
      this.controls.target.copy(this.camGoalTarget);
      this.controls.update();
      this.camTransitionActive = false;
      this.renderAtFrame(this.state.frame);
    }
    this._emitState();
  }

  setPlaying(playing: boolean): void {
    this.state.playing = playing;
    this.lastTickTs = performance.now();
    this._emitState();
  }

  seekFrame(frameIndex: number): void {
    const f = ((Math.round(frameIndex) % this.clock.totalFrames) + this.clock.totalFrames) % this.clock.totalFrames;
    this.state.frame = f;
    this.fracFrame = f;
    if (this.ready) this.renderAtFrame(f);
    this._emitState();
  }

  private _emitState(): void {
    this.callbacks.onStateChange?.(this.getState(), {
      dotCount: this.getActiveDotCount(),
      jumpPhaseLabel: this.lastJumpPhase,
    });
  }

  renderAtFrame(frameIndex: number): void {
    if (!this.ready) return;
    const f = Math.max(0, Math.min(this.clock.totalFrames - 1, Math.round(frameIndex)));
    this.state.frame = f;
    const t = this.clock.frameToTime(f);

    this.stage.update(t);

    const commonOpts = {
      expression: this.state.expression,
      autoBlink: this.state.autoBlink,
      lipSyncDemo: this.state.lipSyncDemo,
      explodedAmount: this.explodedCurrent,
      showMotionArcs: this.state.showMotionArcs,
    };

    let res: { jumpPhaseLabel: string | null } = { jumpPhaseLabel: null };
    if (this.state.actor === 'human') {
      res = this.humanRig.evaluateAt(t, this.state.action, this.camera, commonOpts);
    } else if (this.state.actor === 'dog') {
      res = this.dogRig.evaluateAt(t, this.state.action, this.camera, commonOpts);
    } else if (this.state.actor === 'cobra') {
      res = this.cobraRig.evaluateAt(t, this.state.action, this.camera, commonOpts);
    } else if (this.state.actor === 'bird') {
      res = this.birdRig.evaluateAt(t, this.state.action, this.camera, commonOpts);
    } else if (this.state.actor === 'tortoise') {
      res = this.tortoiseRig.evaluateAt(t, this.state.action, this.camera, commonOpts);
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

    // Frame-rate independent smooth damping on exploded Z-layers and camera presets
    if (Math.abs(this.explodedCurrent - this.state.explodedTarget) > 0.002) {
      this.explodedCurrent = THREE.MathUtils.damp(this.explodedCurrent, this.state.explodedTarget, 8.5, dt);
    } else {
      this.explodedCurrent = this.state.explodedTarget;
    }

    if (this.camTransitionActive) {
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
      this.fracFrame = (this.fracFrame + elapsed * 24.0) % this.clock.totalFrames;
      const nextFrame = Math.floor(this.fracFrame);
      if (nextFrame !== this.state.frame || this.camTransitionActive || Math.abs(this.explodedCurrent - this.state.explodedTarget) > 0.002) {
        this.renderAtFrame(nextFrame);
        this._emitState();
      }
    } else if (this.camTransitionActive || Math.abs(this.explodedCurrent - this.state.explodedTarget) > 0.002) {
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
    this.envRT?.dispose();
    this.renderer.dispose();
  }
}
