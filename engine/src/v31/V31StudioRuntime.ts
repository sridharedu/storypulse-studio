/// <reference types="vite/client" />
import * as THREE from 'three';
import flagshipSceneJson from './scenes/rainbow_clearing_slow_cinema.json';
import { type DotNodeGraphResult, expandDotNodeGraph } from './DotNodeGraph';
import { EntityNodeActor, type EvaluatedEntityPose } from './EntityNodeActor';
import { MaterialStackLibrary } from './MaterialStackLibrary';
import { compilePromptToSceneIR } from './PromptCompiler';
import {
  type EntityBlueprint,
  type FramingMode,
  type MaterialPresetId,
  type SceneIR,
  type SceneShotSpec,
  type ValidationIssue,
  validateEntityBlueprint,
  validateSceneIR,
} from './schema';
import { ShadowboxStage, STAGE_MOOD_PRESETS } from './ShadowboxStage';
import { SolverPipeline } from './SolverPipeline';
import { StageComposer } from './StageComposer';

export type StudioMode = 'scene' | 'solo';

export interface StudioState {
  mode: StudioMode;
  activeBlueprintId: string;
  activeStateName: string;
  playing: boolean;
  frame: number;
  totalFrames: number;
  framingMode: FramingMode;
  materialOverride: MaterialPresetId | null;
  explodedTarget: number;
  pulseZEnabled: boolean;
  dofStrength: number; // 0..1
  grainMix: number; // 0..0.08
  bloomStrength: number; // 0..0.35
  openOverride: number | null; // null = auto blink
  aimXOverride: number | null; // null = auto gaze lead
  lipSyncEnabled: boolean;
  moodOverride: 'neutral' | 'curious' | 'joy' | 'focus' | 'alert';
  cameraView: 'auto' | 'front' | 'threeQuarter' | 'closeup';
  lastCompiledSummary: string;
  lastIssues: ValidationIssue[];
}

export interface StudioFrameMeta {
  title: string;
  dotCount: number;
  shotTitle: string;
  shotIndex: number;
  shotCount: number;
  lensMm: number;
  fStop: number;
  focusM: number;
  phaseLabel: string | null;
  effectiveExplode: number;
  isLongTake: boolean;
  isSoftwareGl: boolean;
}

export interface SceneAudioEnvelope {
  project_id: string;
  fps: number;
  rms_24fps: number[];
}

interface ActorBundle {
  blueprint: EntityBlueprint;
  graph: DotNodeGraphResult;
  pipeline: SolverPipeline;
  actor: EntityNodeActor;
}

function easeMove(uRaw: number, ease?: 'linear' | 'cubic_in_out' | 'hermite_slow'): number {
  const u = Math.max(0, Math.min(1, uRaw));
  if (ease === 'cubic_in_out') return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
  if (ease === 'hermite_slow') return u * u * (3 - 2 * u);
  return u;
}

function detectSoftwareGl(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) {
      const ren = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
      if (/swiftshader|llvmpipe|software|mesa/i.test(ren)) return true;
    }
    const baseRen = String(gl.getParameter(gl.RENDERER) || '');
    return /swiftshader|llvmpipe|software/i.test(baseRen);
  } catch {
    return false;
  }
}

export class V31StudioRuntime {
  private readonly canvas: HTMLCanvasElement;
  private readonly onStateChange: (st: StudioState, meta: StudioFrameMeta) => void;
  private readonly onContextLost: (lost: boolean) => void;
  private readonly exportMode: boolean;

  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private lib!: MaterialStackLibrary;
  private stage!: ShadowboxStage;
  private composer!: StageComposer;
  private isSoftwareGl = false;

  private blueprints: Record<string, EntityBlueprint> = {};
  private defaultBlueprintId: string;
  private actorBundles = new Map<string, ActorBundle>(); // keyed by instanceKey (bpId or shotEntityId)
  private activeScene: SceneIR;
  private audioEnvelopes = new Map<string, number[]>();

  private state: StudioState;
  private rafId = 0;
  private lastClockMs = 0;
  private accSec = 0;
  private lastMeta: StudioFrameMeta = {
    title: 'Rainbow Clearing',
    dotCount: 0,
    shotTitle: '',
    shotIndex: 0,
    shotCount: 0,
    lensMm: 35,
    fStop: 4.0,
    focusM: 7.6,
    phaseLabel: null,
    effectiveExplode: 0.34,
    isLongTake: true,
    isSoftwareGl: false,
  };
  private disposed = false;

  constructor(
    canvas: HTMLCanvasElement,
    cbs: {
      exportMode?: boolean;
      onStateChange: (st: StudioState, meta: StudioFrameMeta) => void;
      onContextLost: (lost: boolean) => void;
    }
  ) {
    this.canvas = canvas;
    this.onStateChange = cbs.onStateChange;
    this.onContextLost = cbs.onContextLost;
    this.exportMode = cbs.exportMode ?? false;

    // Blueprint files are discovered at build time and can be added without engine edits.
    const rawBps = Object.values(import.meta.glob<EntityBlueprint>('./blueprints/*.json', {
      eager: true, import: 'default',
    }));
    if (!rawBps.length) throw new Error('At least one entity blueprint is required.');
    for (const bp of rawBps) {
      const check = validateEntityBlueprint(bp);
      if (!check.valid) {
        console.warn(`Blueprint ${bp.blueprint_id} validation issues:`, check.issues);
      }
      this.blueprints[bp.blueprint_id] = bp;
    }
    this.defaultBlueprintId = rawBps.find((bp) => bp.prompt_default)?.blueprint_id ?? rawBps[0].blueprint_id;

    this.activeScene = flagshipSceneJson as unknown as SceneIR;
    const scIssues = validateSceneIR(this.activeScene, this.blueprints).issues;
    const totalFrames = Math.round(
      this.activeScene.shots.reduce((sum, s) => sum + s.duration_sec, 0) * this.activeScene.fps
    );

    this.state = {
      mode: 'scene',
      activeBlueprintId: this.defaultBlueprintId,
      activeStateName: 'idle',
      playing: !this.exportMode,
      frame: 0,
      totalFrames,
      framingMode: 'full_16_9',
      materialOverride: null,
      explodedTarget: 0,
      pulseZEnabled: true,
      dofStrength: 0.28,
      grainMix: 0.042,
      bloomStrength: 0.14,
      openOverride: null,
      aimXOverride: null,
      lipSyncEnabled: false,
      moodOverride: 'neutral',
      cameraView: 'auto',
      lastCompiledSummary: 'Flagship slow-cinema SceneIR · 4 shots · 42s',
      lastIssues: scIssues,
    };
  }

  async init(): Promise<void> {
    const w = window.innerWidth || 1280;
    const h = window.innerHeight || 720;

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    this.renderer.setSize(w, h, false);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.isSoftwareGl = detectSoftwareGl(this.renderer.getContext());

    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.onContextLost(true);
    });
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.onContextLost(false);
    });

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#1D3346');

    const maxAniso = Math.min(4, this.renderer.capabilities.getMaxAnisotropy() || 1);
    this.lib = new MaterialStackLibrary(maxAniso);
    this.stage = new ShadowboxStage(this.activeScene.stage, maxAniso);
    this.scene.add(this.stage.group);

    // Load 24fps 35mm film grain pack (grain_00..07.png)
    const grainTexs = await this._loadGrainPack();
    this.composer = new StageComposer(this.renderer, this.scene, w, h, grainTexs, this.isSoftwareGl);

    // Resolve the optional envelope before declaring the export renderer ready.
    try {
      const response = await fetch('/generated/v31_audio_envelope.json');
      const data = response.ok ? await response.json() : null;
      if (data?.project_id === this.activeScene.project_id && Array.isArray(data.rms_24fps)) {
        this.audioEnvelopes.set(data.project_id, data.rms_24fps);
      }
    } catch {
      // The scene can still be inspected without a compiled audio envelope.
    }

    window.addEventListener('resize', this._handleResize);

    // Apply initial frame immediately so first paint is complete
    this.renderAtFrame(0);

    // Export callers own the clock through renderAtFrame; no animation loop runs.
    if (this.exportMode) return;

    this.lastClockMs = performance.now();
    const tick = (now: number) => {
      if (this.disposed) return;
      this.rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.1, (now - this.lastClockMs) / 1000);
      this.lastClockMs = now;
      if (this.state.playing) {
        this.accSec += dt;
        const step = 1 / 24;
        if (this.accSec >= step) {
          const advance = Math.floor(this.accSec / step);
          this.accSec -= advance * step;
          this.state.frame = (this.state.frame + advance) % Math.max(1, this.state.totalFrames);
          this.renderAtFrame(this.state.frame);
        }
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private async _loadGrainPack(): Promise<THREE.Texture[]> {
    const loader = new THREE.TextureLoader();
    const texs: THREE.Texture[] = [];
    const loads = Array.from({ length: 8 }, (_, i) =>
      loader
        .loadAsync(`/assets/textures/film_grain_pack/grain_0${i}.png`)
        .then((t) => {
          t.wrapS = THREE.RepeatWrapping;
          t.wrapT = THREE.RepeatWrapping;
          return t;
        })
        .catch(() => null)
    );
    const res = await Promise.all(loads);
    for (const t of res) if (t) texs.push(t);
    return texs;
  }

  private _ensureBundle(key: string, bpId: string): ActorBundle {
    const existing = this.actorBundles.get(key);
    if (existing && existing.blueprint.blueprint_id === bpId) {
      return existing;
    }
    if (existing) {
      this.scene.remove(existing.actor.root);
      existing.actor.dispose();
    }
    const bp = this.blueprints[bpId] ?? this.blueprints[this.defaultBlueprintId];
    const graph = expandDotNodeGraph(bp);
    const pipeline = new SolverPipeline(bp, graph);
    const actor = new EntityNodeActor(bp, graph, this.lib, 4);
    this.scene.add(actor.root);
    const bundle: ActorBundle = { blueprint: bp, graph, pipeline, actor };
    this.actorBundles.set(key, bundle);
    return bundle;
  }

  private _replaceScene(scene: SceneIR): void {
    for (const bundle of this.actorBundles.values()) {
      this.scene.remove(bundle.actor.root);
      bundle.actor.dispose();
    }
    this.actorBundles.clear();
    this.scene.remove(this.stage.group);
    this.stage.dispose();
    const maxAniso = Math.min(4, this.renderer.capabilities.getMaxAnisotropy() || 1);
    this.stage = new ShadowboxStage(scene.stage, maxAniso);
    this.scene.add(this.stage.group);
    this.activeScene = scene;
  }

  private _getShotAtFrame(frameIndex: number): { shot: SceneShotSpec; shotIndex: number; localT: number; globalT: number } {
    const fps = this.activeScene.fps || 24;
    const totalFrames = Math.max(1, this.state.totalFrames);
    const clampedF = ((Math.floor(frameIndex) % totalFrames) + totalFrames) % totalFrames;
    const globalT = clampedF / fps;
    let cursor = 0;
    for (let i = 0; i < this.activeScene.shots.length; i++) {
      const sh = this.activeScene.shots[i];
      if (globalT < cursor + sh.duration_sec || i === this.activeScene.shots.length - 1) {
        return { shot: sh, shotIndex: i, localT: Math.max(0, globalT - cursor), globalT };
      }
      cursor += sh.duration_sec;
    }
    const first = this.activeScene.shots[0];
    return { shot: first, shotIndex: 0, localT: 0, globalT: 0 };
  }

  getShotStartFrames(): Array<{ id: string; title: string; startFrame: number }> {
    const out: Array<{ id: string; title: string; startFrame: number }> = [];
    let f = 0;
    for (const sh of this.activeScene.shots) {
      out.push({ id: sh.id, title: sh.title ?? sh.id, startFrame: f });
      f += Math.round(sh.duration_sec * (this.activeScene.fps || 24));
    }
    return out;
  }

  getInstalledBlueprints(): EntityBlueprint[] {
    return Object.values(this.blueprints);
  }

  getState(): StudioState {
    return { ...this.state };
  }

  getMeta(): StudioFrameMeta {
    return { ...this.lastMeta };
  }

  private _handleResize = (): void => {
    const w = window.innerWidth || 1280;
    const h = window.innerHeight || 720;
    this.renderer.setSize(w, h, false);
    this.composer.resize(w, h);
    this.renderAtFrame(this.state.frame);
  };

  /**
   * Stateless, deterministic 24fps frame renderer (bit-exact backward seeking!).
   */
  renderAtFrame(frameIndex: number): void {
    const safeF = Number.isFinite(frameIndex) ? Math.max(0, Math.floor(frameIndex)) : 0;
    this.state.frame = safeF % Math.max(1, this.state.totalFrames);

    // Hide all bundles first before activating current frame's set
    this.actorBundles.forEach((b) => {
      b.actor.root.visible = false;
    });

    const rmsFromAudio = this.state.lipSyncEnabled
      ? this.audioEnvelopes.get(this.activeScene.project_id)?.[this.state.frame] ?? 0 : 0;

    let fade = 1.0;
    let shotTitle = 'Solo Inspection';
    let shotIndex = 0;
    let lensMm = 50;
    let fStop = 2.8;
    let focusM = 6.2;
    let phaseLabel: string | null = null;
    let effectiveExplode = this.state.explodedTarget > 0.001 ? this.state.explodedTarget : 0.34;
    let isLongTake = false;
    let visibleDots = 0;
    let activeMood = STAGE_MOOD_PRESETS.twilight_studio;
    let scrollX = 0;
    let globalT = this.state.frame / 24;

    if (this.state.mode === 'scene') {
      const { shot, shotIndex: si, localT, globalT: gt } = this._getShotAtFrame(this.state.frame);
      globalT = gt;
      shotTitle = shot.title ?? shot.id;
      shotIndex = si;
      lensMm = shot.camera.lens_mm;
      fStop = shot.camera.f_stop;
      focusM = shot.camera.focus_distance_m;
      isLongTake = Boolean(shot.editorial_flags?.allow_long_take);
      activeMood = STAGE_MOOD_PRESETS[shot.lighting_mood] ?? STAGE_MOOD_PRESETS.twilight_studio;
      scrollX = gt * 0.14;

      // Soft cinematic fade-in / fade-out transitions
      const inFrames = shot.transition_in.visual_frames || 0;
      const outFrames = shot.transition_out.visual_frames || 0;
      if (shot.transition_in.type === 'fade_from_black' && inFrames > 0) {
        fade = Math.min(fade, Math.min(1, (localT * 24) / inFrames));
      }
      if (shot.transition_out.type === 'fade_to_black' && outFrames > 0) {
        const rem = (shot.duration_sec - localT) * 24;
        fade = Math.min(fade, Math.max(0, Math.min(1, rem / outFrames)));
      }

      // Compute camera
      if (this.state.cameraView === 'auto') {
        this.composer.cameraCtrl.evaluateShotCamera(shot.camera, localT, shot.duration_sec, 0);
      } else {
        this._applyManualCamera(this.state.cameraView, 0.96, 1.56);
      }

      // Compute world positions for all active entities first (for eye-line look targets!)
      const worldCoords = new Map<string, { x: number; y: number; z: number }>();
      for (const ent of shot.entities) {
        const despawn = ent.despawn_t ?? shot.duration_sec;
        if (localT < ent.spawn_t || localT > despawn) continue;
        const u = easeMove((localT - ent.spawn_t) / Math.max(0.01, despawn - ent.spawn_t), ent.move_ease);
        const to = ent.to_pos ?? ent.init_pos;
        const ex = ent.init_pos[0] + (to[0] - ent.init_pos[0]) * u;
        const ez = ent.init_pos[2] + (to[2] - ent.init_pos[2]) * u;
        const groundY = ent.lane === 'sky' ? 0 : this.stage.getGroundY(ex, ez);
        const ey = ent.init_pos[1] + (to[1] - ent.init_pos[1]) * u + groundY;
        worldCoords.set(ent.id, { x: ex, y: ey, z: ez });
      }

      // Evaluate & draw each active entity bundle
      for (const ent of shot.entities) {
        const wc = worldCoords.get(ent.id);
        if (!wc) continue;
        const bundle = this._ensureBundle(`scene_${ent.id}`, ent.blueprint_ref);
        bundle.actor.root.visible = true;
        bundle.actor.root.position.set(wc.x, wc.y, wc.z);
        bundle.actor.root.scale.setScalar(ent.init_scale);
        bundle.actor.setMaterialPresetOverride(this.state.materialOverride ?? ent.material_override ?? null);

        // Determine active solver state & look target from state_keys
        let stName = ent.solver_state;
        let lookRef: string | null = null;
        if (ent.state_keys) {
          for (const sk of ent.state_keys) {
            if (localT >= sk.t) {
              stName = sk.state;
              lookRef = sk.look_target_ref ?? null;
            }
          }
        }
        const lookWc = lookRef ? worldCoords.get(lookRef) : undefined;
        const lookTarget = lookWc ? { x: lookWc.x, y: lookWc.y + 1.05 } : null;

        const pose: EvaluatedEntityPose = bundle.pipeline.evaluate(localT, stName, {
          open_state: this.state.openOverride,
          aim_vec2: this.state.aimXOverride !== null ? [this.state.aimXOverride, 0] : null,
          drive_rms: bundle.blueprint.drives_channel === 'drive_rms' ? rmsFromAudio : 0,
          mood: this.state.moodOverride === 'neutral' ? undefined : this.state.moodOverride,
          manualExplode: this.state.explodedTarget > 0.001 ? this.state.explodedTarget : null,
          pulseZEnabled: this.state.pulseZEnabled,
          lookTarget,
          entityWorldX: wc.x,
          entityWorldY: wc.y,
          facingDir: ent.facing_dir,
        });

        bundle.actor.applyPose(pose, this.composer.cameraCtrl.camera, ent.facing_dir);
        visibleDots += bundle.actor.getDotCount();
        if (pose.phaseLabel) phaseLabel = pose.phaseLabel;
        if (pose.nodes.length > 0) effectiveExplode = pose.nodes[0].explodeAmount;
      }
    } else {
      // Solo Blueprint Inspection Mode
      const bp = this.blueprints[this.state.activeBlueprintId] ?? this.blueprints[this.defaultBlueprintId];
      const bundle = this._ensureBundle('solo_actor', bp.blueprint_id);
      bundle.actor.root.visible = true;
      bundle.actor.root.position.set(0, 0, 0);
      bundle.actor.root.scale.setScalar(1.0);
      bundle.actor.setMaterialPresetOverride(this.state.materialOverride);

      const camView = this.state.cameraView === 'auto' ? 'front' : this.state.cameraView;
      const focusY = bp.focus_y_ratio ?? 0.96;
      const closeupY = bp.closeup_y_ratio ?? 1.48;
      this._applyManualCamera(camView, focusY, closeupY);
      lensMm = camView === 'closeup' ? 85 : 50;
      fStop = camView === 'closeup' ? 2.0 : 4.0;
      focusM = camView === 'closeup' ? 2.9 : 5.8;

      const t = this.state.frame / 24;
      scrollX = this.state.activeStateName === 'walk' ? t * 1.1 : this.state.activeStateName === 'run' ? t * 2.2 : t * 0.06;

      const pose = bundle.pipeline.evaluate(t, this.state.activeStateName, {
        open_state: this.state.openOverride,
        aim_vec2: this.state.aimXOverride !== null ? [this.state.aimXOverride, 0] : null,
        drive_rms: this.state.lipSyncEnabled ? rmsFromAudio : 0,
        mood: this.state.moodOverride === 'neutral' ? undefined : this.state.moodOverride,
        manualExplode: this.state.explodedTarget > 0.001 ? this.state.explodedTarget : null,
        pulseZEnabled: this.state.pulseZEnabled,
        facingDir: 1,
      });

      bundle.actor.applyPose(pose, this.composer.cameraCtrl.camera, 1);
      visibleDots = bundle.actor.getDotCount();
      phaseLabel = pose.phaseLabel;
      shotTitle = bp.display_name ?? bp.blueprint_id;
      if (pose.nodes.length > 0) effectiveExplode = pose.nodes[0].explodeAmount;
    }

    // Apply stage mood, lighting breathing, participating atmosphere, puddle ripple, and post pass
    this.stage.applyMood(activeMood);
    this.stage.update(globalT, scrollX, this.composer.cameraCtrl.camera);
    this.composer.lighting.applyMood(activeMood);
    this.composer.lighting.update(globalT);
    this.composer.atmosphere.update(
      globalT,
      this.activeScene.stage.atmosphere.medium_density,
      this.activeScene.stage.atmosphere.wind_vec,
      activeMood.fireflyGlow
    );
    this.composer.reflector.update(
      globalT,
      this.activeScene.stage.planar_reflector_mask !== null,
      activeMood.skyHorizon
    );

    const dofNorm = Math.max(0, Math.min(1, this.state.dofStrength * (2.8 / Math.max(1.4, fStop))));
    this.composer.post.render(this.scene, this.composer.cameraCtrl.camera, this.state.frame, {
      fade,
      grainMix: this.state.grainMix,
      bloomStrength: this.state.bloomStrength,
      dofSoftness: dofNorm,
      warmth: activeMood.lutWarmth,
      contrast: activeMood.lutContrast,
      framingMode: this.state.framingMode,
    });

    this.lastMeta = {
      title: this.state.mode === 'scene' ? (this.activeScene.title ?? this.activeScene.project_id) : (this.blueprints[this.state.activeBlueprintId]?.display_name ?? this.state.activeBlueprintId),
      dotCount: visibleDots,
      shotTitle,
      shotIndex,
      shotCount: this.activeScene.shots.length,
      lensMm,
      fStop,
      focusM,
      phaseLabel,
      effectiveExplode,
      isLongTake,
      isSoftwareGl: this.isSoftwareGl,
    };

    this.onStateChange(this.getState(), this.getMeta());
  }

  private _applyManualCamera(view: 'front' | 'threeQuarter' | 'closeup', focusY: number, closeupY: number): void {
    const cam = this.composer.cameraCtrl.camera;
    if (view === 'closeup') {
      this.composer.cameraCtrl.applyLensMm(85);
      cam.position.set(0.0, closeupY + 0.04, 3.0);
      cam.lookAt(0.0, closeupY, 0.04);
    } else if (view === 'threeQuarter') {
      this.composer.cameraCtrl.applyLensMm(50);
      cam.position.set(3.2, focusY + 0.65, 5.1);
      cam.lookAt(0.0, focusY, 0.0);
    } else {
      this.composer.cameraCtrl.applyLensMm(50);
      cam.position.set(0.0, focusY + 0.42, 6.2);
      cam.lookAt(0.0, focusY, 0.0);
    }
  }

  // ─── Control Mutations (zero canvas teardown!) ───
  setMode(mode: StudioMode, bpId?: string): void {
    this.state.mode = mode;
    if (bpId && this.blueprints[bpId]) {
      this.state.activeBlueprintId = bpId;
    }
    this.state.totalFrames =
      mode === 'scene'
        ? Math.round(this.activeScene.shots.reduce((s, x) => s + x.duration_sec, 0) * (this.activeScene.fps || 24))
        : 240;
    this.state.frame = 0;
    this.renderAtFrame(0);
  }

  setStateName(name: string): void {
    this.state.mode = 'solo';
    this.state.activeStateName = name;
    this.state.totalFrames = 240;
    this.renderAtFrame(this.state.frame);
  }

  setPlaying(playing: boolean): void {
    this.state.playing = playing;
    this.onStateChange(this.getState(), this.getMeta());
  }

  seekFrame(frame: number): void {
    this.renderAtFrame(frame);
  }

  setFramingMode(mode: FramingMode): void {
    this.state.framingMode = mode;
    this.renderAtFrame(this.state.frame);
  }

  setMaterialOverride(preset: MaterialPresetId | null): void {
    this.state.materialOverride = preset;
    this.renderAtFrame(this.state.frame);
  }

  setExplodedTarget(v: number): void {
    this.state.explodedTarget = Math.max(0, Math.min(1, v));
    this.renderAtFrame(this.state.frame);
  }

  setPulseZEnabled(enabled: boolean): void {
    this.state.pulseZEnabled = enabled;
    this.renderAtFrame(this.state.frame);
  }

  setDofStrength(v: number): void {
    this.state.dofStrength = Math.max(0, Math.min(1, v));
    this.renderAtFrame(this.state.frame);
  }

  setGrainMix(v: number): void {
    this.state.grainMix = Math.max(0, Math.min(0.08, v));
    this.renderAtFrame(this.state.frame);
  }

  setBloomStrength(v: number): void {
    this.state.bloomStrength = Math.max(0, Math.min(0.35, v));
    this.renderAtFrame(this.state.frame);
  }

  setOpenOverride(v: number | null): void {
    this.state.openOverride = v;
    this.renderAtFrame(this.state.frame);
  }

  setAimXOverride(v: number | null): void {
    this.state.aimXOverride = v;
    this.renderAtFrame(this.state.frame);
  }

  setLipSyncEnabled(enabled: boolean): void {
    this.state.lipSyncEnabled = enabled;
    this.renderAtFrame(this.state.frame);
  }

  setMoodOverride(mood: StudioState['moodOverride']): void {
    this.state.moodOverride = mood;
    this.renderAtFrame(this.state.frame);
  }

  setCameraView(view: StudioState['cameraView']): void {
    this.state.cameraView = view;
    this.renderAtFrame(this.state.frame);
  }

  compileAndLoadPrompt(prompt: string): void {
    const pkg = compilePromptToSceneIR(prompt, this.blueprints);
    if (pkg.issues.some((issue) => issue.severity === 'error')) {
      this.state.lastIssues = pkg.issues;
      this.onStateChange(this.getState(), this.getMeta());
      return;
    }
    for (const [id, bp] of Object.entries(pkg.customBlueprints)) {
      this.blueprints[id] = bp;
    }
    this._replaceScene(pkg.scene);
    this.state.mode = 'scene';
    this.state.framingMode = pkg.scene.framing_mode;
    this.state.materialOverride = null;
    this.state.cameraView = 'auto';
    this.state.lipSyncEnabled = false;
    this.state.totalFrames = Math.round(
      pkg.scene.shots.reduce((s, x) => s + x.duration_sec, 0) * pkg.scene.fps
    );
    this.state.frame = 0;
    this.state.playing = !this.exportMode;
    this.state.lastCompiledSummary = pkg.summary;
    this.state.lastIssues = pkg.issues;
    this.renderAtFrame(0);
  }

  /** Load a validated SceneIR for an external frame renderer. */
  loadScene(scene: SceneIR, envelope?: SceneAudioEnvelope): void {
    if (scene.fps !== 24) throw new Error('The v3.1 renderer requires 24 fps.');
    const result = validateSceneIR(scene, this.blueprints);
    if (!result.valid) {
      throw new Error(`Invalid SceneIR: ${result.issues.filter((i) => i.severity === 'error')
        .map((i) => `${i.path}: ${i.message}`).join('; ')}`);
    }
    const frameCounts = scene.shots.map((shot) => shot.duration_sec * scene.fps);
    if (frameCounts.some((n) => !Number.isFinite(n) || Math.abs(n - Math.round(n)) > 1e-6)) {
      throw new Error('Shot durations must align to whole frames.');
    }
    const totalFrames = frameCounts.reduce((sum, n) => sum + Math.round(n), 0);
    if (envelope && (envelope.project_id !== scene.project_id || envelope.fps !== scene.fps ||
      !Array.isArray(envelope.rms_24fps) || envelope.rms_24fps.length < totalFrames ||
      envelope.rms_24fps.some((v) => !Number.isFinite(v) || v < 0 || v > 1))) {
      throw new Error('Audio envelope must match the scene and contain valid 24fps RMS values.');
    }
    if (envelope) this.audioEnvelopes.set(scene.project_id, envelope.rms_24fps);
    this._replaceScene(scene);
    this.state.mode = 'scene';
    this.state.playing = false;
    this.state.framingMode = scene.framing_mode;
    this.state.cameraView = 'auto';
    this.state.materialOverride = null;
    this.state.totalFrames = totalFrames;
    this.state.lipSyncEnabled = Boolean(envelope);
    this.state.lastIssues = result.issues;
    this.state.lastCompiledSummary = scene.title ?? scene.project_id;
    this.renderAtFrame(0);
  }

  resetToFlagshipFilm(): void {
    this._replaceScene(flagshipSceneJson as unknown as SceneIR);
    this.state.mode = 'scene';
    this.state.cameraView = 'auto';
    this.state.materialOverride = null;
    this.state.lipSyncEnabled = false;
    this.state.totalFrames = Math.round(
      this.activeScene.shots.reduce((s, x) => s + x.duration_sec, 0) * this.activeScene.fps
    );
    this.state.frame = 0;
    this.state.playing = !this.exportMode;
    this.state.lastCompiledSummary = 'Flagship slow-cinema SceneIR · 4 shots · 42s';
    this.state.lastIssues = validateSceneIR(this.activeScene, this.blueprints).issues;
    this.renderAtFrame(0);
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this._handleResize);
    this.actorBundles.forEach((b) => b.actor.dispose());
    this.stage.dispose();
    this.lib.dispose();
    this.composer.dispose();
    this.renderer.dispose();
  }
}
