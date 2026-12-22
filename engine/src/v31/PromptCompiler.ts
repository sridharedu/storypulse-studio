/**
 * Deterministic Offline Prompt-to-Film Intent Decomposer (v3.1).
 * Compiles natural-language prompts purely offline into validated `EntityBlueprint`
 * + `SceneIR` JSON using the 6 topology primitives, 7 solvers, and 5 material presets.
 * ZERO external network / LLM API calls.
 */

import {
  type EntityBlueprint,
  type MaterialPresetId,
  type SceneEntityInstanceSpec,
  type SceneIR,
  type ValidationIssue,
  validateEntityBlueprint,
  validateSceneIR,
} from './schema';

export interface CompiledFilmPackage {
  prompt: string;
  scene: SceneIR;
  customBlueprints: Record<string, EntityBlueprint>;
  issues: ValidationIssue[];
  summary: string;
}

function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32) || 'custom_film';
}

function hashSeed(s: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h % 9973) + 17;
}

function detectMaterial(prompt: string): MaterialPresetId {
  const p = prompt.toLowerCase();
  if (p.includes('vellum') || p.includes('translucent') || p.includes('ghost') || p.includes('glowing paper')) {
    return 'translucent_vellum';
  }
  if (p.includes('foil') || p.includes('metal') || p.includes('gold') || p.includes('chrome') || p.includes('brass')) {
    return 'metallic_foil';
  }
  if (p.includes('ink') || p.includes('wash') || p.includes('watercolor') || p.includes('sumi')) {
    return 'ink_wash_paper';
  }
  if (p.includes('prism') || p.includes('emissive') || p.includes('neon') || p.includes('lantern') || p.includes('star')) {
    return 'emissive_prism';
  }
  return 'matte_cardstock';
}

function detectMood(prompt: string): SceneIR['shots'][0]['lighting_mood'] {
  const p = prompt.toLowerCase();
  if (p.includes('lantern') || p.includes('amber') || p.includes('warm') || p.includes('sunset')) return 'amber_lantern';
  if (p.includes('dusk') || p.includes('coral') || p.includes('rose')) return 'cobra_dusk';
  if (p.includes('dawn') || p.includes('morning')) return 'dawn_slate';
  if (p.includes('night') || p.includes('deep') || p.includes('quiet') || p.includes('moon')) return 'deep_twilight';
  return 'twilight_studio';
}

function pickPalette(prompt: string): string[] {
  const p = prompt.toLowerCase();
  if (p.includes('ocean') || p.includes('sea') || p.includes('ice')) {
    return ['#3DA2D4', '#72C4D8', '#8B66C4', '#F4E8C9', '#2E728A'];
  }
  if (p.includes('amber') || p.includes('gold') || p.includes('autumn') || p.includes('lantern')) {
    return ['#F0B63A', '#E85D4A', '#D6894A', '#F4E8C9', '#8B66C4'];
  }
  if (p.includes('forest') || p.includes('moss') || p.includes('jade')) {
    return ['#4FB065', '#2F8A68', '#F0B63A', '#F4E8C9', '#3DA2D4'];
  }
  return ['#E85D4A', '#F0B63A', '#4FB065', '#3DA2D4', '#8B66C4'];
}

/**
 * Compiles an arbitrary prompt into a complete validated v3.1 SceneIR + optional
 * procedural custom blueprint using ClusterField/LatticeArray/ParallaxSlice primitives.
 */
export function compilePromptToSceneIR(
  promptRaw: string,
  installedBlueprints: Record<string, EntityBlueprint>
): CompiledFilmPackage {
  const prompt = promptRaw.trim() || 'Quiet lantern wanderers cross a misty twilight clearing';
  const p = prompt.toLowerCase();
  const seed = hashSeed(prompt);
  const material = detectMaterial(prompt);
  const mood = detectMood(prompt);
  const palette = pickPalette(prompt);
  const slowCinema = !p.includes('fast') && !p.includes('chase') && !p.includes('action');
  const isWide = p.includes('2.39') || p.includes('cinema') || p.includes('wide') || p.includes('anamorphic');
  const isJump = p.includes('jump') || p.includes('leap') || p.includes('dance') || p.includes('hop');

  const customBlueprints: Record<string, EntityBlueprint> = {};

  // Build an on-demand procedural sprite/cluster blueprint whenever abstract words appear
  const wantsAbstract =
    p.includes('moth') ||
    p.includes('spirit') ||
    p.includes('lantern') ||
    p.includes('orb') ||
    p.includes('cluster') ||
    p.includes('lattice') ||
    p.includes('abstract') ||
    p.includes('flower');

  if (wantsAbstract) {
    const cid = 'compiled_spirit';
    customBlueprints[cid] = {
      schema_version: '3.1',
      blueprint_id: cid,
      display_name: 'Lumin',
      subtitle: '10-dot procedural cluster',
      rng_seed: seed,
      scale_meters: 1.0,
      dot_count_invariant: 10,
      focus_y_ratio: 1.35,
      closeup_y_ratio: 1.55,
      style: {
        entity_quantize_fps: 24,
        default_material: material,
        orientation_mode: 'billboard_clamped',
        billboard_max_deg: 22,
        far_side_dimming_pct: 16,
        cut_edge_noise_ratio: 0.015,
        effector_scale_mult: 1.0,
      },
      channels: {
        open_state: { type: 'float', range: [0, 1], default: 1 },
        aim_vec2: { type: 'vec2', range: [-1, 1], default: [0, 0] },
        drive_rms: { type: 'float', range: [0, 1], default: 0 },
      },
      topology: {
        nodes: [
          {
            id: 'head',
            primitive: 'AnchorNode',
            parent: null,
            local_offset_ratio: [0, 1.45, 0.08],
            radius_ratio: 0.24,
            ring_radii: [1.0, 0.80, 0.60],
            ring_hollow: [true, true, false],
            thickness_ratio: 0.044,
            z_gap_ratio: 0.014,
            bevel_ratio: 0.008,
            lod_tier: 'structural',
            material,
            palette: [palette[0], palette[1], '#F4E8C9'],
            role: 'head',
            channel_bindings: ['open_state', 'aim_vec2', 'drive_rms'],
            face_spec: { kind: 'minimal', primary_ink: '#1D242B', card_hex: '#F4E8C9', accent_hex: palette[1] },
          },
        ],
        groups: [
          {
            id: 'halo_cluster',
            primitive: 'ClusterField',
            parent: 'head',
            socket_offset_ratio: [0, 0, -0.06],
            emits_node_prefix: 'petal',
            lod_tier: 'decorative',
            material,
            palette,
            thickness_ratio: 0.032,
            z_gap_ratio: 0.012,
            bevel_ratio: 0.006,
            params: {
              count: 6,
              seed: seed + 17,
              spread_radius_ratio: 0.56,
              min_spacing_ratio: 0.22,
              item_radius_range: [0.065, 0.11],
              segment_ring_radii: [1.0, 0.56],
              segment_ring_hollow: [false, false],
            },
          },
          {
            id: 'echo_slices',
            primitive: 'ParallaxSlice',
            parent: 'head',
            socket_offset_ratio: [0, -0.45, -0.10],
            emits_node_prefix: 'slice',
            lod_tier: 'structural',
            material,
            palette: [palette[2], palette[3], palette[4]],
            thickness_ratio: 0.036,
            z_gap_ratio: 0.012,
            bevel_ratio: 0.006,
            params: { layers: 3, z_step_ratio: 0.14, layer_radii_ratio: [0.16, 0.12, 0.08] },
          },
        ],
      },
      solvers: [
        { id: 's_sec', type: 'SecondaryPhysicsSolver', targets: ['head'], params: { stiffness: 12, damping: 0.82, prebake_hz: 48, amp: 0.04 } },
        { id: 's_morph', type: 'StateMorphSolver', targets: ['head'], params: { breath_period_sec: 3.4, breath_amp: 0.038 } },
        { id: 's_ik', type: 'ConstraintIKSolver', targets: ['head'], params: { gaze_lead_frames: 3 } },
      ],
      states: {
        idle: { label: 'Drift', active_solvers: ['s_sec', 's_morph', 's_ik'] },
        walk: { label: 'Float', active_solvers: ['s_sec', 's_morph', 's_ik'] },
        run: { label: 'Orbit', active_solvers: ['s_sec', 's_morph', 's_ik'] },
        jump: { label: 'Pulse', active_solvers: ['s_sec', 's_morph', 's_ik'] },
      },
      audio_emitters: [{ on_event: 'AMBIENCE_BED', surface_class: 'glass_chime', pitch_hz: 660, volume: 0.35 }],
      lod: { collapse_inner_rings_below_px: 36, fade_decorative_clusters_below_px: 20 },
    };
  }

  // Pick grounded & aerial cast cleanly spaced >= 2.6u apart
  const groundPool: string[] = [];
  if (p.includes('human') || p.includes('wanderer') || p.includes('child') || p.includes('friend')) groundPool.push('human');
  if (p.includes('dog') || p.includes('hound') || p.includes('wolf')) groundPool.push('dog');
  if (p.includes('cobra') || p.includes('snake') || p.includes('serpent')) groundPool.push('cobra');
  if (p.includes('tortoise') || p.includes('turtle') || p.includes('shell')) groundPool.push('tortoise');
  if (groundPool.length === 0) {
    groundPool.push('human');
    if (!wantsAbstract) groundPool.push('dog');
  }

  const allBps: Record<string, EntityBlueprint> = { ...installedBlueprints, ...customBlueprints };
  const shotEntities: SceneEntityInstanceSpec[] = [];
  const lanePositions = groundPool.length === 1 ? [-0.2] : groundPool.length === 2 ? [-2.0, 1.9] : [-2.75, 0.0, 2.7];

  groundPool.slice(0, 3).forEach((bpRef, idx) => {
    const x = lanePositions[idx] ?? 0;
    shotEntities.push({
      id: `${bpRef}_${idx}`,
      blueprint_ref: bpRef,
      spawn_t: 0,
      despawn_t: null,
      init_pos: [x, 0, 0.14],
      to_pos: slowCinema ? [x * 0.85, 0, 0.14] : [x * 0.65, 0, 0.14],
      move_ease: 'hermite_slow',
      init_rot_deg: [0, 0, 0],
      init_scale: 1.0,
      facing_dir: x <= 0 ? 1 : -1,
      solver_state: isJump && idx === 0 ? 'jump' : slowCinema ? 'idle' : 'walk',
      material_override: material,
      lane: 'ground',
    });
  });

  if (wantsAbstract) {
    shotEntities.push({
      id: 'spirit_0',
      blueprint_ref: 'compiled_spirit',
      spawn_t: 0,
      despawn_t: null,
      init_pos: [1.65, 0.55, -0.2],
      to_pos: [0.4, 0.85, -0.2],
      move_ease: 'hermite_slow',
      init_rot_deg: [0, 0, 0],
      init_scale: 1.0,
      facing_dir: -1,
      solver_state: 'idle',
      material_override: material,
      lane: 'sky',
    });
  } else if (p.includes('bird') || p.includes('sky') || p.includes('fly') || p.includes('wing')) {
    shotEntities.push({
      id: 'bird_0',
      blueprint_ref: 'bird',
      spawn_t: 0,
      despawn_t: null,
      init_pos: [-2.6, 2.95, -0.45],
      to_pos: [2.6, 3.05, -0.45],
      move_ease: 'linear',
      init_rot_deg: [0, 0, 0],
      init_scale: 0.9,
      facing_dir: 1,
      solver_state: 'walk',
      material_override: material,
      lane: 'sky',
    });
  }

  const dur = slowCinema ? 12.0 : 8.0;
  const scene: SceneIR = {
    schema_version: '3.1',
    project_id: slugify(prompt),
    title: prompt.slice(0, 40),
    rng_seed: seed,
    fps: 24,
    container_resolution: [2560, 1440],
    aspect: isWide ? '2.39:1' : '16:9',
    framing_mode: isWide ? 'letterbox' : 'full_16_9',
    active_rect: isWide ? [0, 184, 2560, 1072] : [0, 0, 2560, 1440],
    color_space: 'linear_srgb_to_aces_filmic',
    output: { codec: 'h264', bit_depth: 8, draft_pipe: 'jpeg_0.94', master_pipe: 'png_lossless' },
    end_behavior: { type: 'loop', tail_hold_sec: 0.5 },
    stage: {
      up_axis: 'Y',
      scale_origin_meters: 1.0,
      depth_planes: [
        { id: 'p_sky', z: -26.0, source: 'procedural_sky', parallax_weight: 0.03, opacity: 1.0, art_blur_px: 0 },
        { id: 'p_clouds', z: -22.5, source: 'procedural_cloud', parallax_weight: 0.05, opacity: 0.85, art_blur_px: 0 },
        { id: 'p_hills', z: -17.0, source: 'procedural_hills', parallax_weight: 0.16, opacity: 1.0, art_blur_px: 0 },
        { id: 'p_flora', z: -10.0, source: 'procedural_flora', parallax_weight: 0.38, opacity: 1.0, art_blur_px: 0 },
        { id: 'p_corner', z: 2.8, source: 'procedural_corner', parallax_weight: 1.42, opacity: 0.92, art_blur_px: 0 },
      ],
      ground_field: 'flat_slate',
      planar_reflector_mask: p.includes('water') || p.includes('rain') || p.includes('mist') ? 'mirror_pool' : 'puddle_strip',
      atmosphere: {
        medium_density: p.includes('mist') || p.includes('fog') ? 0.68 : 0.38,
        wind_vec: [slowCinema ? 0.22 : 0.55, 0, 0],
      },
    },
    audio_master: {
      sample_rate_hz: 48000,
      loudness_profile: 'web_stereo_-14lufs',
      two_pass_loudnorm: true,
      ambience_tags: ['twilight_air'],
      score_energy_curve: { axis: 'normalized_0_1', interp: 'smooth', points: [[0, 0.28], [0.5, 0.55], [1, 0.24]] },
      streams: [],
    },
    shots: [
      {
        id: 'compiled_shot_01',
        title: slowCinema ? 'Compiled Long Take' : 'Compiled Beat',
        engine: 'threejs',
        duration_sec: dur,
        beat_energy: isJump ? 0.78 : slowCinema ? 0.28 : 0.56,
        editorial_flags: { allow_long_take: slowCinema },
        setup_intent: slowCinema ? 'long_take_establishing' : 'ensemble_beat',
        transition_in: { type: 'fade_from_black', visual_frames: 18, audio_j_cut_frames: 12 },
        transition_out: { type: 'cross_dissolve', visual_frames: 12, audio_l_cut_frames: 12 },
        camera: {
          archetype: slowCinema ? 'SLOW_PUSH_IN' : 'LEVEL_MED',
          lens_mm: isWide ? 35 : 50,
          f_stop: slowCinema ? 2.4 : 4.0,
          focus_distance_m: 7.4,
          from_pos: [0.0, 1.50, 8.2],
          to_pos: [0.0, 1.44, 6.8],
          from_look: [0.0, 1.0, 0.0],
          to_look: [0.0, 1.0, 0.0],
          ease: 'hermite_slow',
          target_ref: shotEntities[0]?.id ?? null,
          handheld_seed: seed,
          handheld_amp: slowCinema ? 0.016 : 0.024,
          quantize_fps: 24,
        },
        lighting_mood: mood,
        lut: `${mood}_v1`,
        entities: shotEntities,
        fallback_policy: { on_invariance_fail: 'procedural_retry_or_abort' },
      },
    ],
  };

  const issues: ValidationIssue[] = [];
  for (const bp of Object.values(customBlueprints)) {
    issues.push(...validateEntityBlueprint(bp).issues);
  }
  issues.push(...validateSceneIR(scene, allBps).issues);

  const summary = `${shotEntities.length} actors · ${material.replace(/_/g, ' ')} · ${mood.replace(/_/g, ' ')} · ${dur.toFixed(0)}s ${slowCinema ? 'long take' : 'beat'}`;
  return { prompt, scene, customBlueprints, issues, summary };
}
