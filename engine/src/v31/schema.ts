/**
 * Rainbow Paper Layers Ecosystem — v3.1 Declarative Schema & Runtime Validators.
 * Zero hardcoded species, props, biomes, or narrative templates.
 * All dimensions are dimensionless ratios relative to `scale_meters`.
 */

export type SchemaVersion = '3.1';

export type TopologyPrimitiveType =
  | 'AnchorNode'
  | 'SymmetryBranch'
  | 'SplineChain'
  | 'ClusterField'
  | 'LatticeArray'
  | 'ParallaxSlice';

export type MaterialPresetId =
  | 'matte_cardstock'
  | 'translucent_vellum'
  | 'metallic_foil'
  | 'ink_wash_paper'
  | 'emissive_prism';

export type SolverType =
  | 'ContactGaitSolver'
  | 'PhaseWaveSolver'
  | 'BallisticImpulseSolver'
  | 'ConstraintIKSolver'
  | 'SecondaryPhysicsSolver'
  | 'ExternalRigRetargeter'
  | 'StateMorphSolver';

export type AudioEventType =
  | 'CONTACT_IMPACT'
  | 'MOTION_WHOOSH'
  | 'AMBIENCE_BED'
  | 'SIGNAL_ENVELOPE'
  | 'SCORE_ARC';

export type CameraArchetype =
  | 'LEVEL_MED'
  | 'WIDE_ESTABLISHING'
  | 'LOW_HERO'
  | 'CLOSE_INTIMATE'
  | 'THREE_QUARTER_TRACK'
  | 'SLOW_PUSH_IN'
  | 'ORBIT_DRIFT';

export type FramingMode = 'full_16_9' | 'letterbox';

export type LodTier = 'structural' | 'decorative';

export const TOPOLOGY_PRIMITIVES: readonly TopologyPrimitiveType[] = [
  'AnchorNode',
  'SymmetryBranch',
  'SplineChain',
  'ClusterField',
  'LatticeArray',
  'ParallaxSlice',
] as const;

export const MATERIAL_PRESETS: readonly MaterialPresetId[] = [
  'matte_cardstock',
  'translucent_vellum',
  'metallic_foil',
  'ink_wash_paper',
  'emissive_prism',
] as const;

export const SOLVER_TYPES: readonly SolverType[] = [
  'ContactGaitSolver',
  'PhaseWaveSolver',
  'BallisticImpulseSolver',
  'ConstraintIKSolver',
  'SecondaryPhysicsSolver',
  'ExternalRigRetargeter',
  'StateMorphSolver',
] as const;

export const AUDIO_EVENT_TYPES: readonly AudioEventType[] = [
  'CONTACT_IMPACT',
  'MOTION_WHOOSH',
  'AMBIENCE_BED',
  'SIGNAL_ENVELOPE',
  'SCORE_ARC',
] as const;

export interface ChannelSpecFloat {
  type: 'float';
  range: [number, number];
  default: number;
}

export interface ChannelSpecVec2 {
  type: 'vec2';
  range: [number, number];
  default: [number, number];
}

export interface EntityChannelsSpec {
  open_state: ChannelSpecFloat;
  aim_vec2: ChannelSpecVec2;
  drive_rms: ChannelSpecFloat;
}

export interface EntityStyleSpec {
  entity_quantize_fps: number;
  default_material: MaterialPresetId;
  orientation_mode: 'billboard_clamped' | 'free';
  billboard_max_deg: number;
  far_side_dimming_pct: number;
  cut_edge_noise_ratio: number;
  effector_scale_mult: number;
}

export interface FaceOrnamentSpec {
  kind: 'humanoid' | 'avian' | 'canine' | 'serpent' | 'chelonian' | 'minimal' | 'cyclops' | 'mask';
  primary_ink?: string;
  accent_hex?: string;
  card_hex?: string;
  cheek_hex?: string;
  has_folded_prow?: boolean;
  prow_scale?: number;
}

export interface TopologyAnchorNodeSpec {
  id: string;
  primitive: 'AnchorNode';
  parent: string | null;
  local_offset_ratio: [number, number, number];
  radius_ratio: number;
  scale_xy?: [number, number];
  ring_radii: number[];
  ring_hollow: boolean[];
  thickness_ratio: number;
  z_gap_ratio: number;
  bevel_ratio: number;
  lod_tier: LodTier;
  material: MaterialPresetId;
  palette: string[];
  far_side?: boolean;
  role?: 'head' | 'body' | 'effector' | 'limb' | 'ornament' | 'spine' | 'wing' | 'shell';
  channel_bindings?: Array<'open_state' | 'aim_vec2' | 'drive_rms'>;
  face_spec?: FaceOrnamentSpec;
  roll_deg?: number;
  taper_ratio?: number;
}

export interface TopologyGroupSpec {
  id: string;
  primitive: Exclude<TopologyPrimitiveType, 'AnchorNode'>;
  parent: string;
  socket_offset_ratio: [number, number, number];
  emits_node_prefix: string;
  lod_tier: LodTier;
  material?: MaterialPresetId;
  palette?: string[];
  thickness_ratio?: number;
  z_gap_ratio?: number;
  bevel_ratio?: number;
  params: {
    // SymmetryBranch
    count?: number;
    segments?: number;
    symmetry?: 'bilateral' | 'radial' | 'vertical';
    segment_offsets_ratio?: Array<[number, number, number]>;
    segment_radii_ratio?: number[];
    segment_scale_xy?: Array<[number, number]>;
    segment_roles?: Array<TopologyAnchorNodeSpec['role']>;
    segment_ring_radii?: number[];
    segment_ring_hollow?: boolean[];
    segment_palettes?: string[][];
    far_side_branch?: boolean;
    roll_deg?: number;
    // SplineChain
    control_points_ratio?: Array<[number, number, number]>;
    radius_start_ratio?: number;
    radius_end_ratio?: number;
    // ClusterField
    seed?: number;
    spread_radius_ratio?: number;
    min_spacing_ratio?: number;
    item_radius_range?: [number, number];
    // LatticeArray
    rows?: number;
    cols?: number;
    spacing_xy_ratio?: [number, number];
    // ParallaxSlice
    layers?: number;
    z_step_ratio?: number;
    layer_radii_ratio?: number[];
  };
}

export interface SolverBindingSpec {
  id: string;
  type: SolverType;
  targets: string[];
  params: Record<string, unknown>;
}

export interface StateBindingSpec {
  active_solvers: string[];
  label?: string;
}

export interface AudioEmitterSpec {
  on_event: AudioEventType;
  source_nodes?: string[];
  surface_class?: string;
  pitch_hz?: number;
  volume?: number;
  /** Optional repeating cue schedule, in shot-local seconds. */
  period_sec?: number;
  offset_sec?: number;
}

export interface EntityBlueprint {
  schema_version: SchemaVersion;
  blueprint_id: string;
  display_name?: string;
  subtitle?: string;
  /** Optional terms and placement hints used by the offline prompt compiler. */
  prompt_tags?: string[];
  prompt_lane?: 'ground' | 'sky' | 'background';
  prompt_default?: boolean;
  rng_seed: number;
  scale_meters: number;
  dot_count_invariant: number;
  focus_y_ratio?: number;
  closeup_y_ratio?: number;
  style: EntityStyleSpec;
  channels: EntityChannelsSpec;
  topology: {
    nodes: TopologyAnchorNodeSpec[];
    groups: TopologyGroupSpec[];
  };
  solvers: SolverBindingSpec[];
  states: Record<string, StateBindingSpec>;
  audio_emitters: AudioEmitterSpec[];
  stream_id?: string;
  drives_channel?: 'open_state' | 'aim_vec2' | 'drive_rms';
  lod: {
    collapse_inner_rings_below_px: number;
    fade_decorative_clusters_below_px: number;
  };
}

export interface StageDepthPlaneSpec {
  id: string;
  z: number;
  source: 'procedural_sky' | 'procedural_hills' | 'procedural_flora' | 'procedural_cloud' | 'procedural_corner' | 'plate' | '3d';
  parallax_weight: number;
  opacity: number;
  art_blur_px: number;
  color_palette?: string[];
}

export interface ScoreEnergyPoint {
  0: number;
  1: number;
}

export interface SceneCameraSpec {
  archetype: CameraArchetype;
  lens_mm: number;
  f_stop: number;
  focus_distance_m: number;
  from_pos: [number, number, number];
  to_pos: [number, number, number];
  from_look?: [number, number, number];
  to_look?: [number, number, number];
  ease: 'linear' | 'cubic_in' | 'cubic_out' | 'cubic_in_out' | 'hermite_slow';
  target_ref?: string | null;
  handheld_seed: number;
  handheld_amp?: number;
  quantize_fps: number;
}

export interface SceneEntityInstanceSpec {
  id: string;
  blueprint_ref: string;
  spawn_t: number;
  despawn_t: number | null;
  init_pos: [number, number, number];
  to_pos?: [number, number, number];
  move_ease?: 'linear' | 'cubic_in_out' | 'hermite_slow';
  init_rot_deg: [number, number, number];
  init_scale: number;
  facing_dir: -1 | 1;
  solver_state: string;
  state_keys?: Array<{ t: number; state: string; look_target_ref?: string | null }>;
  material_override?: MaterialPresetId;
  lane?: 'ground' | 'sky' | 'background';
}

export interface SceneShotSpec {
  id: string;
  title?: string;
  engine: 'threejs' | 'blender_conform' | 'omni_conform';
  duration_sec: number;
  beat_energy: number;
  editorial_flags: {
    allow_long_take: boolean;
  };
  setup_intent: string;
  transition_in: {
    type: 'hard_cut' | 'cross_dissolve' | 'fade_from_black';
    visual_frames: number;
    audio_j_cut_frames: number;
  };
  transition_out: {
    type: 'hard_cut' | 'cross_dissolve' | 'fade_to_black';
    visual_frames: number;
    audio_l_cut_frames: number;
  };
  camera: SceneCameraSpec;
  lighting_mood: 'dawn_slate' | 'twilight_studio' | 'cobra_dusk' | 'deep_twilight' | 'amber_lantern';
  lut: string;
  entities: SceneEntityInstanceSpec[];
  fallback_policy: {
    on_invariance_fail: 'procedural_retry_or_abort' | 'fallback_threejs' | 'abort';
  };
}

export interface SceneIR {
  schema_version: SchemaVersion;
  project_id: string;
  title?: string;
  rng_seed: number;
  fps: number;
  container_resolution: [number, number];
  aspect: '2.39:1' | '16:9';
  framing_mode: FramingMode;
  active_rect: [number, number, number, number];
  color_space: 'linear_srgb_to_aces_filmic' | 'linear_srgb';
  output: {
    codec: 'h264' | 'prores';
    bit_depth: 8 | 10;
    draft_pipe: 'jpeg_0.94';
    master_pipe: 'png_lossless';
  };
  end_behavior: {
    type: 'fade_to_black' | 'hold' | 'loop';
    tail_hold_sec: number;
  };
  stage: {
    up_axis: 'Y' | 'Z';
    scale_origin_meters: number;
    depth_planes: StageDepthPlaneSpec[];
    ground_field: 'flat_slate' | 'gentle_undulation' | 'valley_bowl';
    planar_reflector_mask: 'puddle_strip' | 'mirror_pool' | null;
    atmosphere: {
      medium_density: number;
      wind_vec: [number, number, number];
    };
  };
  audio_master: {
    sample_rate_hz: number;
    loudness_profile: 'web_stereo_-14lufs' | 'cinema_-16lufs';
    two_pass_loudnorm: boolean;
    ambience_tags: string[];
    score_energy_curve: {
      axis: 'normalized_0_1';
      interp: 'linear' | 'smooth';
      points: Array<[number, number]>;
    };
    streams: Array<{ id: string; tag: string; peak_rms: number }>;
  };
  shots: SceneShotSpec[];
}

export interface ValidationIssue {
  severity: 'error' | 'warning';
  code: string;
  path: string;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  issues: ValidationIssue[];
}

const HEX_RE = /^#[0-9A-Fa-f]{6}$/;

export function isValidHex6(v: unknown): v is string {
  return typeof v === 'string' && HEX_RE.test(v);
}

/**
 * Pure runtime validator for v3.1 `EntityBlueprint`.
 */
export function validateEntityBlueprint(raw: unknown): ValidationResult {
  const issues: ValidationIssue[] = [];
  const err = (code: string, path: string, message: string) =>
    issues.push({ severity: 'error', code, path, message });

  if (!raw || typeof raw !== 'object') {
    err('SCHEMA_TYPE', '$', 'EntityBlueprint must be an object.');
    return { valid: false, issues };
  }
  const bp = raw as Partial<EntityBlueprint>;

  if (bp.schema_version !== '3.1') {
    err('SCHEMA_VERSION', '$.schema_version', `Expected "3.1", got ${String(bp.schema_version)}.`);
  }
  if (!bp.blueprint_id || typeof bp.blueprint_id !== 'string') {
    err('REQUIRED', '$.blueprint_id', 'blueprint_id must be a non-empty string.');
  }
  if (typeof bp.rng_seed !== 'number' || !Number.isFinite(bp.rng_seed)) {
    err('REQUIRED', '$.rng_seed', 'rng_seed must be a finite number.');
  }
  if (typeof bp.scale_meters !== 'number' || bp.scale_meters <= 0 || bp.scale_meters > 1e6) {
    err('RANGE', '$.scale_meters', 'scale_meters must be > 0 and <= 1e6.');
  }
  if (
    typeof bp.dot_count_invariant !== 'number' ||
    !Number.isInteger(bp.dot_count_invariant) ||
    bp.dot_count_invariant < 1
  ) {
    err('RANGE', '$.dot_count_invariant', 'dot_count_invariant must be a positive integer.');
  }

  // Style bounds
  if (!bp.style || typeof bp.style !== 'object') {
    err('REQUIRED', '$.style', 'style object is required.');
  } else {
    if (!MATERIAL_PRESETS.includes(bp.style.default_material)) {
      err('ENUM', '$.style.default_material', `Unknown material preset: ${String(bp.style.default_material)}.`);
    }
    if (bp.style.far_side_dimming_pct < 0 || bp.style.far_side_dimming_pct > 45) {
      err('RANGE', '$.style.far_side_dimming_pct', 'far_side_dimming_pct must be between 0 and 45.');
    }
    if (bp.style.billboard_max_deg < 0 || bp.style.billboard_max_deg > 90) {
      err('RANGE', '$.style.billboard_max_deg', 'billboard_max_deg must be between 0 and 90.');
    }
    if (bp.style.cut_edge_noise_ratio < 0 || bp.style.cut_edge_noise_ratio > 0.15) {
      err('RANGE', '$.style.cut_edge_noise_ratio', 'cut_edge_noise_ratio must be in [0, 0.15].');
    }
  }

  // Neutral channels
  if (!bp.channels || typeof bp.channels !== 'object') {
    err('REQUIRED', '$.channels', 'channels object is required.');
  } else {
    for (const ch of ['open_state', 'aim_vec2', 'drive_rms'] as const) {
      if (!bp.channels[ch]) {
        err('REQUIRED', `$.channels.${ch}`, `Missing neutral channel ${ch}.`);
      }
    }
  }

  // Topology nodes
  const nodeIds = new Set<string>();
  if (!bp.topology || !Array.isArray(bp.topology.nodes) || !Array.isArray(bp.topology.groups)) {
    err('REQUIRED', '$.topology', 'topology.nodes and topology.groups arrays are required.');
  } else {
    bp.topology.nodes.forEach((n, idx) => {
      const p = `$.topology.nodes[${idx}]`;
      if (!n.id || nodeIds.has(n.id)) {
        err('ID_DUP', `${p}.id`, `Node id missing or duplicated: ${String(n.id)}.`);
      } else {
        nodeIds.add(n.id);
      }
      if (n.primitive !== 'AnchorNode') {
        err('ENUM', `${p}.primitive`, 'Direct topology.nodes entries must be AnchorNode.');
      }
      if (!MATERIAL_PRESETS.includes(n.material)) {
        err('ENUM', `${p}.material`, `Unknown material preset: ${String(n.material)}.`);
      }
      if (!Array.isArray(n.palette) || n.palette.length === 0) {
        err('REQUIRED', `${p}.palette`, 'palette must contain at least one 6-digit hex color.');
      } else {
        n.palette.forEach((hex, hi) => {
          if (!isValidHex6(hex)) {
            err('HEX_FORMAT', `${p}.palette[${hi}]`, `Invalid 6-digit hex color: ${String(hex)}.`);
          }
        });
      }
      if (n.radius_ratio <= 0 || n.thickness_ratio <= 0) {
        err('RATIO_BOUND', p, 'radius_ratio and thickness_ratio must be > 0.');
      }
      if (n.ring_radii.length !== n.ring_hollow.length || n.ring_radii.length === 0) {
        err('RING_MISMATCH', p, 'ring_radii and ring_hollow must have matching non-zero length.');
      }
    });

    bp.topology.groups.forEach((g, idx) => {
      const p = `$.topology.groups[${idx}]`;
      const gPrim = g.primitive as TopologyPrimitiveType;
      if (!TOPOLOGY_PRIMITIVES.includes(gPrim) || gPrim === 'AnchorNode') {
        err('ENUM', `${p}.primitive`, `Invalid group primitive: ${String(g.primitive)}.`);
      }
      if (!nodeIds.has(g.parent)) {
        err('REF_MISSING', `${p}.parent`, `Group parent node "${g.parent}" does not exist.`);
      }
      if (g.palette) {
        g.palette.forEach((hex, hi) => {
          if (!isValidHex6(hex)) {
            err('HEX_FORMAT', `${p}.palette[${hi}]`, `Invalid 6-digit hex color: ${String(hex)}.`);
          }
        });
      }
      if (g.material && !MATERIAL_PRESETS.includes(g.material)) {
        err('ENUM', `${p}.material`, `Unknown material preset: ${String(g.material)}.`);
      }
    });
  }

  // Solvers & States
  const solverIds = new Set<string>();
  if (Array.isArray(bp.solvers)) {
    bp.solvers.forEach((s, idx) => {
      const p = `$.solvers[${idx}]`;
      if (!s.id || solverIds.has(s.id)) {
        err('ID_DUP', `${p}.id`, `Solver id missing or duplicated: ${String(s.id)}.`);
      } else {
        solverIds.add(s.id);
      }
      if (!SOLVER_TYPES.includes(s.type)) {
        err('ENUM', `${p}.type`, `Unknown solver type: ${String(s.type)}.`);
      }
    });
  }
  if (bp.states && typeof bp.states === 'object') {
    for (const [stName, st] of Object.entries(bp.states)) {
      for (const sid of st.active_solvers || []) {
        if (!solverIds.has(sid)) {
          err('REF_MISSING', `$.states.${stName}`, `State references unknown solver "${sid}".`);
        }
      }
    }
  }

  if (Array.isArray(bp.audio_emitters)) {
    bp.audio_emitters.forEach((em, idx) => {
      if (!AUDIO_EVENT_TYPES.includes(em.on_event)) {
        err('ENUM', `$.audio_emitters[${idx}].on_event`, `Unknown audio event type: ${String(em.on_event)}.`);
      }
    });
  }

  return {
    valid: issues.every((i) => i.severity !== 'error'),
    issues,
  };
}

/**
 * Pure runtime validator for v3.1 `SceneIR` including hard continuity & soft slow-cinema pacing checks.
 */
export function validateSceneIR(
  raw: unknown,
  blueprints?: Record<string, EntityBlueprint>
): ValidationResult {
  const issues: ValidationIssue[] = [];
  const err = (code: string, path: string, message: string) =>
    issues.push({ severity: 'error', code, path, message });
  const warn = (code: string, path: string, message: string) =>
    issues.push({ severity: 'warning', code, path, message });

  if (!raw || typeof raw !== 'object') {
    err('SCHEMA_TYPE', '$', 'SceneIR must be an object.');
    return { valid: false, issues };
  }
  const sc = raw as Partial<SceneIR>;
  if (sc.schema_version !== '3.1') {
    err('SCHEMA_VERSION', '$.schema_version', `Expected "3.1", got ${String(sc.schema_version)}.`);
  }
  if (!sc.project_id || typeof sc.project_id !== 'string') {
    err('REQUIRED', '$.project_id', 'project_id is required.');
  }
  if (sc.fps !== 24) {
    warn('FPS_RECOMMENDED', '$.fps', `Studio master expects 24fps, got ${String(sc.fps)}.`);
  }
  if (!Array.isArray(sc.shots) || sc.shots.length === 0) {
    err('REQUIRED', '$.shots', 'SceneIR must contain at least one shot.');
    return { valid: false, issues };
  }

  // Validate active_rect fits inside container_resolution
  if (Array.isArray(sc.container_resolution) && Array.isArray(sc.active_rect)) {
    const [cw, ch] = sc.container_resolution;
    const [ax, ay, aw, ah] = sc.active_rect;
    if (ax < 0 || ay < 0 || ax + aw > cw || ay + ah > ch || aw <= 0 || ah <= 0) {
      err('ACTIVE_RECT', '$.active_rect', 'active_rect must fit strictly inside container_resolution.');
    }
  }

  const shotIds = new Set<string>();
  let prevLens = -1;
  sc.shots.forEach((shot, si) => {
    const sp = `$.shots[${si}]`;
    if (!shot.id || shotIds.has(shot.id)) {
      err('ID_DUP', `${sp}.id`, `Shot id missing or duplicated: ${String(shot.id)}.`);
    } else {
      shotIds.add(shot.id);
    }
    if (typeof shot.duration_sec !== 'number' || shot.duration_sec <= 0) {
      err('RANGE', `${sp}.duration_sec`, 'duration_sec must be > 0.');
    }

    // Soft pacing warnings conditioned on beat_energy & editorial_flags.allow_long_take
    const allowLong = Boolean(shot.editorial_flags?.allow_long_take);
    if (!allowLong && shot.beat_energy >= 0.7 && shot.duration_sec > 6.5) {
      warn(
        'PACING_LONG_HIGH_ENERGY',
        `${sp}.duration_sec`,
        `Shot "${shot.id}" runs ${shot.duration_sec.toFixed(1)}s at high energy (${shot.beat_energy}). Set allow_long_take: true if intentional.`
      );
    }
    if (!allowLong && prevLens > 0 && Math.abs(prevLens - shot.camera.lens_mm) < 1) {
      warn(
        'LENS_REPEAT',
        `${sp}.camera.lens_mm`,
        `Consecutive ${shot.camera.lens_mm}mm lens on "${shot.id}". Vary focal length or enable allow_long_take.`
      );
    }
    prevLens = shot.camera.lens_mm;

    // Lifecycle & ID collision gate inside each shot
    const activeIntervals = new Map<string, Array<[number, number]>>();
    for (const ent of shot.entities) {
      if (!ent.id) {
        err('REQUIRED', `${sp}.entities`, 'Entity instance id is required.');
        continue;
      }
      if (blueprints && !blueprints[ent.blueprint_ref]) {
        err('REF_MISSING', `${sp}.entities.${ent.id}`, `Unknown blueprint_ref "${ent.blueprint_ref}".`);
      }
      const start = ent.spawn_t;
      const end = ent.despawn_t ?? shot.duration_sec;
      if (end <= start) {
        err('LIFECYCLE_ORDER', `${sp}.entities.${ent.id}`, `despawn_t (${end}) must exceed spawn_t (${start}).`);
      }
      const prev = activeIntervals.get(ent.id) ?? [];
      for (const [ps, pe] of prev) {
        if (Math.max(start, ps) < Math.min(end, pe)) {
          err(
            'ID_LIFECYCLE_OVERLAP',
            `${sp}.entities.${ent.id}`,
            `Overlapping lifecycle for "${ent.id}" [${start}..${end}] vs [${ps}..${pe}].`
          );
        }
      }
      prev.push([start, end]);
      activeIntervals.set(ent.id, prev);
    }
  });

  return {
    valid: issues.every((i) => i.severity !== 'error'),
    issues,
  };
}
