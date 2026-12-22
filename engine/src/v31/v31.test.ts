import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  type EntityBlueprint,
  type SceneIR,
  isValidHex6,
  validateEntityBlueprint,
  validateSceneIR,
} from './schema';
import { expandDotNodeGraph } from './DotNodeGraph';
import {
  SolverPipeline,
  bakeSecondarySpringBuffer,
  evalBallistic5Phase,
  evalDeterministicBlinkOpen,
  evalSlowCinemaGaze,
  hashEvaluatedPose,
  retargetExternalTrackDelta,
  solveTwoSegment2D,
} from './SolverPipeline';
import { compilePromptToSceneIR } from './PromptCompiler';
import { compileAudioTimeline } from './AudioTimeline';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function loadJson<T>(relPath: string): T {
  const full = path.join(__dirname, relPath);
  return JSON.parse(fs.readFileSync(full, 'utf8')) as T;
}

const CAST_IDS = ['human', 'bird', 'dog', 'cobra', 'tortoise'] as const;
const EXPECTED_DOTS: Record<(typeof CAST_IDS)[number], number> = {
  human: 13,
  bird: 12,
  dog: 16,
  cobra: 15,
  tortoise: 13,
};

const blueprints: Record<string, EntityBlueprint> = {};
for (const id of CAST_IDS) {
  blueprints[id] = loadJson<EntityBlueprint>(`./blueprints/${id}.json`);
}
const flagshipScene = loadJson<SceneIR>('./scenes/rainbow_clearing_slow_cinema.json');

test('isValidHex6 validates strictly 6-digit hex colors', () => {
  assert.equal(isValidHex6('#E85D4A'), true);
  assert.equal(isValidHex6('#00ff99'), true);
  assert.equal(isValidHex6('#fff'), false);
  assert.equal(isValidHex6('#E85D4AFF'), false);
  assert.equal(isValidHex6('rgb(0,0,0)'), false);
  assert.equal(isValidHex6(123456), false);
});

test('All 5 cast JSON blueprints pass validateEntityBlueprint & dot_count_invariant', () => {
  for (const id of CAST_IDS) {
    const bp = blueprints[id];
    const res = validateEntityBlueprint(bp);
    assert.equal(
      res.valid,
      true,
      `${id} failed validation: ${JSON.stringify(res.issues)}`
    );
    assert.equal(res.issues.filter((i) => i.severity === 'error').length, 0);

    const graph = expandDotNodeGraph(bp);
    assert.equal(
      graph.nodes.length,
      EXPECTED_DOTS[id],
      `${id} expanded node count ${graph.nodes.length} != ${EXPECTED_DOTS[id]}`
    );
    assert.equal(graph.invariantMatches, true, `${id} dot_count_invariant mismatch`);
    assert.equal(bp.dot_count_invariant, EXPECTED_DOTS[id]);
  }
});

test('validateEntityBlueprint rejects wrong schema_version and invalid hex', () => {
  const badVersion = { ...blueprints.human, schema_version: '2.0' };
  const r1 = validateEntityBlueprint(badVersion);
  assert.equal(r1.valid, false);
  assert.ok(r1.issues.some((i) => i.code === 'SCHEMA_VERSION'));

  const badHex: EntityBlueprint = structuredClone(blueprints.human);
  badHex.topology.nodes[0].palette[0] = '#ABC';
  const r2 = validateEntityBlueprint(badHex);
  assert.equal(r2.valid, false);
  assert.ok(r2.issues.some((i) => i.code === 'HEX_FORMAT'));
});

test('Flagship SceneIR passes validateSceneIR with 0 errors and 0 warnings', () => {
  const res = validateSceneIR(flagshipScene, blueprints);
  assert.equal(
    res.valid,
    true,
    `SceneIR errors: ${JSON.stringify(res.issues)}`
  );
  assert.equal(
    res.issues.length,
    0,
    `Expected 0 warnings/errors, got: ${JSON.stringify(res.issues)}`
  );
});

test('expandDotNodeGraph supports all 6 topology primitives deterministically', () => {
  const syntheticBp: EntityBlueprint = {
    schema_version: '3.1',
    blueprint_id: 'synthetic_all_6',
    rng_seed: 99,
    scale_meters: 1.0,
    dot_count_invariant: 1,
    style: {
      entity_quantize_fps: 24,
      default_material: 'matte_cardstock',
      orientation_mode: 'billboard_clamped',
      billboard_max_deg: 15,
      far_side_dimming_pct: 15,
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
          id: 'root',
          primitive: 'AnchorNode',
          parent: null,
          local_offset_ratio: [0, 1, 0],
          radius_ratio: 0.2,
          ring_radii: [1.0, 0.5],
          ring_hollow: [false, false],
          thickness_ratio: 0.04,
          z_gap_ratio: 0.01,
          bevel_ratio: 0.005,
          lod_tier: 'structural',
          material: 'matte_cardstock',
          palette: ['#E85D4A', '#F0B63A'],
        },
      ],
      groups: [
        {
          id: 'g_sym',
          primitive: 'SymmetryBranch',
          parent: 'root',
          socket_offset_ratio: [0, 0, 0],
          emits_node_prefix: 'sym',
          lod_tier: 'structural',
          params: { count: 2, segments: 2, symmetry: 'bilateral' },
        },
        {
          id: 'g_spline',
          primitive: 'SplineChain',
          parent: 'root',
          socket_offset_ratio: [0, -0.1, 0],
          emits_node_prefix: 'sp',
          lod_tier: 'structural',
          params: {
            count: 4,
            control_points_ratio: [
              [0, 0, 0],
              [0.3, -0.2, 0],
              [-0.2, -0.5, 0],
            ],
          },
        },
        {
          id: 'g_cluster',
          primitive: 'ClusterField',
          parent: 'root',
          socket_offset_ratio: [0, 0.2, 0],
          emits_node_prefix: 'cl',
          lod_tier: 'decorative',
          params: { count: 5, seed: 42, spread_radius_ratio: 0.5, min_spacing_ratio: 0.15 },
        },
        {
          id: 'g_lattice',
          primitive: 'LatticeArray',
          parent: 'root',
          socket_offset_ratio: [0, -0.3, 0],
          emits_node_prefix: 'lat',
          lod_tier: 'decorative',
          params: { rows: 2, cols: 3, spacing_xy_ratio: [0.2, 0.2] },
        },
        {
          id: 'g_parallax',
          primitive: 'ParallaxSlice',
          parent: 'root',
          socket_offset_ratio: [0, 0, -0.1],
          emits_node_prefix: 'px',
          lod_tier: 'structural',
          params: { layers: 3, z_step_ratio: 0.12, layer_radii_ratio: [0.3, 0.2, 0.1] },
        },
      ],
    },
    solvers: [],
    states: { idle: { active_solvers: [] } },
    audio_emitters: [],
    lod: { collapse_inner_rings_below_px: 36, fade_decorative_clusters_below_px: 20 },
  };

  assert.equal(validateEntityBlueprint(syntheticBp).valid, true);
  const g1 = expandDotNodeGraph(syntheticBp);
  const g2 = expandDotNodeGraph(syntheticBp);

  // 1 Anchor + 4 Sym + 4 Spline + 5 Cluster + 6 Lattice + 3 Parallax = 23
  assert.equal(g1.nodes.length, 23);
  assert.equal(g1.structuralCount, 12); // 1 + 4 + 4 + 3
  assert.equal(g1.decorativeCount, 11); // 5 + 6
  assert.deepEqual(
    g1.nodes.map((n) => ({ id: n.id, localOffset: n.localOffset, radius: n.radius })),
    g2.nodes.map((n) => ({ id: n.id, localOffset: n.localOffset, radius: n.radius }))
  );
});

test('Solver math helpers: 2-segment IK, 5-phase ballistic arc, retarget, blink & gaze', () => {
  const ik = solveTwoSegment2D(0, 1.0, 0.1, 0.25, 0.45, 0.45, 1);
  const d1 = Math.hypot(ik.mx - 0, ik.my - 1.0);
  const d2 = Math.hypot(ik.ex - ik.mx, ik.ey - ik.my);
  assert.ok(Math.abs(d1 - 0.45) < 1e-3, `seg1 length ${d1} != 0.45`);
  assert.ok(Math.abs(d2 - 0.45) < 1e-3, `seg2 length ${d2} != 0.45`);

  const labels = [0.05, 0.28, 0.5, 0.72, 0.92].map((u) => evalBallistic5Phase(u, 1.6).phaseLabel);
  assert.deepEqual(labels, [
    '1. Anticipation',
    '2. Launch',
    '3. Apex',
    '4. Descent',
    '5. Landing',
  ]);
  assert.ok(evalBallistic5Phase(0.5, 1.6).yOffset > 1.4, 'Apex height should peak near peakH');

  const ret = retargetExternalTrackDelta([1, 2, 3], 'Z', 2);
  assert.deepEqual(ret, [2, 6, -4]);

  const spring = bakeSecondarySpringBuffer(42, 12, 0.8, 0.04, 48, 10);
  assert.equal(spring.hz, 48);
  assert.ok(spring.samplesX.length >= 481);

  const openVal = evalDeterministicBlinkOpen(1.23, 7);
  assert.ok(openVal >= 0.06 && openVal <= 1.0);
  const [gx, gy] = evalSlowCinemaGaze(3.4, 19);
  assert.ok(Math.abs(gx) <= 1 && Math.abs(gy) <= 1);
});

test('Bit-exact backward-seek pose hash invariance across all 5 blueprints and solvers', () => {
  const fps = 24;
  for (const id of CAST_IDS) {
    const bp = blueprints[id];
    const graph = expandDotNodeGraph(bp);
    const pipeline = new SolverPipeline(bp, graph);

    const springSolvers = bp.solvers.filter((s) => s.type === 'SecondaryPhysicsSolver');
    for (const ss of springSolvers) {
      assert.equal(pipeline.hasPrebakedSpring(ss.id), true, `${id} missing prebaked spring ${ss.id}`);
    }

    for (const stateName of Object.keys(bp.states)) {
      const h0 = hashEvaluatedPose(pipeline.evaluate(0 / fps, stateName));
      void hashEvaluatedPose(pipeline.evaluate(450 / fps, stateName));
      const h12a = hashEvaluatedPose(pipeline.evaluate(12 / fps, stateName));
      void hashEvaluatedPose(pipeline.evaluate(900 / fps, stateName));
      const h12b = hashEvaluatedPose(pipeline.evaluate(12 / fps, stateName));
      const h0b = hashEvaluatedPose(pipeline.evaluate(0 / fps, stateName));

      assert.equal(h12a, h12b, `${id}/${stateName} backward seek mismatch at frame 12`);
      assert.equal(h0, h0b, `${id}/${stateName} backward seek mismatch at frame 0`);
    }

    // Audio event collection check
    const events = pipeline.collectAudioEvents(10.0, bp.states.walk ? 'walk' : 'idle', fps);
    assert.ok(Array.isArray(events));
  }
});

test('Ground-lane clearance stays >= 2.20u across every shot of flagship SceneIR', () => {
  for (const shot of flagshipScene.shots) {
    const groundEnts = shot.entities.filter((e) => (e.lane ?? 'ground') === 'ground');
    const steps = Math.ceil(shot.duration_sec * 10);
    for (let s = 0; s <= steps; s++) {
      const t = (s / steps) * shot.duration_sec;
      const active = groundEnts
        .filter((e) => t >= e.spawn_t && (e.despawn_t === null || t <= e.despawn_t))
        .map((e) => {
          const to = e.to_pos ?? e.init_pos;
          const span = Math.max(0.01, (e.despawn_t ?? shot.duration_sec) - e.spawn_t);
          const u = Math.max(0, Math.min(1, (t - e.spawn_t) / span));
          const x = e.init_pos[0] + (to[0] - e.init_pos[0]) * u;
          const z = e.init_pos[2] + (to[2] - e.init_pos[2]) * u;
          return { id: e.id, x, z };
        });

      for (let i = 0; i < active.length; i++) {
        for (let j = i + 1; j < active.length; j++) {
          const dx = active[i].x - active[j].x;
          const dz = active[i].z - active[j].z;
          const dist = Math.hypot(dx, dz);
          assert.ok(
            dist >= 2.2,
            `Shot ${shot.id} t=${t.toFixed(2)}s: ${active[i].id} & ${active[j].id} too close (${dist.toFixed(2)}u < 2.20u)`
          );
        }
      }
    }
  }
});

test('compilePromptToSceneIR compiles standard and abstract prompts with 0 errors', () => {
  const pkg1 = compilePromptToSceneIR('human and dog jump in twilight clearing 2.39:1', blueprints);
  assert.equal(
    pkg1.issues.filter((i) => i.severity === 'error').length,
    0,
    `Standard prompt errors: ${JSON.stringify(pkg1.issues)}`
  );
  assert.equal(pkg1.scene.aspect, '2.39:1');
  assert.equal(pkg1.scene.framing_mode, 'letterbox');

  const pkg2 = compilePromptToSceneIR('glowing vellum spirit in misty amber clearing', blueprints);
  assert.equal(
    pkg2.issues.filter((i) => i.severity === 'error').length,
    0,
    `Abstract prompt errors: ${JSON.stringify(pkg2.issues)}`
  );
  assert.ok(pkg2.customBlueprints.compiled_spirit, 'Expected compiled_spirit custom blueprint');
  const g = expandDotNodeGraph(pkg2.customBlueprints.compiled_spirit);
  assert.equal(g.invariantMatches, true);
  assert.equal(g.nodes.length, 10);
});

test('Prompt compilation discovers blueprint tags and lanes without engine changes', () => {
  const custom = structuredClone(blueprints.human);
  custom.blueprint_id = 'custom_actor';
  custom.prompt_tags = ['silver traveler'];
  custom.prompt_default = false;
  const result = compilePromptToSceneIR(
    'Silver traveler, dog, cobra, tortoise and bird in a clearing',
    { ...blueprints, custom_actor: custom }
  );
  assert.equal(result.issues.filter((i) => i.severity === 'error').length, 0);
  const entities = result.scene.shots[0].entities;
  assert.deepEqual(new Set(entities.map((e) => e.blueprint_ref)),
    new Set(['custom_actor', 'dog', 'cobra', 'tortoise', 'bird']));
  assert.equal(entities.find((e) => e.blueprint_ref === 'bird')?.lane, 'sky');
  const ground = entities.filter((e) => e.lane === 'ground');
  for (let i = 1; i < ground.length; i++) {
    assert.ok(Math.abs(ground[i].init_pos[0] - ground[i - 1].init_pos[0]) >= 2.2);
  }
  const substring = compilePromptToSceneIR('A quiet landscape', blueprints);
  assert.deepEqual(substring.scene.shots[0].entities.map((e) => e.blueprint_ref), ['human']);
});

test('Audio timeline follows entity lifecycles and state changes', () => {
  const scene = structuredClone(flagshipScene);
  scene.shots = [scene.shots[0]];
  scene.shots[0].duration_sec = 4;
  const entity = scene.shots[0].entities[0];
  entity.spawn_t = 0;
  entity.despawn_t = null;
  entity.solver_state = 'walk';
  entity.state_keys = [{ t: 1, state: 'idle' }];
  scene.shots[0].entities = [entity];
  const timeline = compileAudioTimeline(scene, blueprints);
  assert.ok(timeline.events.some((e) => e.type === 'CONTACT_IMPACT' && e.t < 1));
  assert.ok(!timeline.events.some((e) => e.type === 'CONTACT_IMPACT' && e.t >= 1));
  assert.ok(timeline.events.every((e) => e.t >= 0 && e.t < 4));
});
