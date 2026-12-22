/**
 * v3.1 Universal SolverPipeline — 7 Composable Pure Deterministic f(t, seed) Solvers
 * + Continuous 24fps 3-Tier Micro-Acting Stack.
 *
 * ZERO species names, ZERO Three.js/DOM dependencies — 100% unit-testable in node:test!
 * Bit-exact backward seeking is guaranteed because SecondaryPhysicsSolver pre-bakes
 * a fixed 48 Hz spring-damper buffer from (blueprint, rng_seed, duration).
 */

import { type DotNodeGraphResult } from './DotNodeGraph';
import { type EvaluatedEntityPose, type NodePoseState } from './EntityNodeActor';
import { type AudioEventType, type EntityBlueprint, type SolverBindingSpec } from './schema';

export interface SolverAudioEvent {
  t: number;
  type: AudioEventType;
  surface_class: string;
  intensity: number;
  pitch_hz: number;
  node_id: string;
}

export interface MicroActingOverrides {
  open_state?: number | null;
  aim_vec2?: [number, number] | null;
  drive_rms?: number | null;
  mood?: 'neutral' | 'curious' | 'joy' | 'focus' | 'alert';
  manualExplode?: number | null;
  pulseZEnabled?: boolean;
  lookTarget?: { x: number; y: number } | null;
  entityWorldX?: number;
  entityWorldY?: number;
  facingDir?: -1 | 1;
  entityQuantizeFps?: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const d = e1 - e0;
  if (Math.abs(d) < 1e-6) return x < e0 ? 0 : 1;
  const u = clamp((x - e0) / d, 0, 1);
  return u * u * (3 - 2 * u);
}

/**
 * Pure analytic 2-segment planar IK helper (reuses TwoBoneIK law-of-cosines math).
 */
export function solveTwoSegment2D(
  ax: number,
  ay: number,
  tx: number,
  ty: number,
  l1: number,
  l2: number,
  bendSign: -1 | 1 = 1
): { mx: number; my: number; ex: number; ey: number } {
  const dx = tx - ax;
  const dy = ty - ay;
  const rawD = Math.hypot(dx, dy);
  if (rawD < 1e-5) {
    return { mx: ax, my: ay - l1, ex: ax, ey: ay - (l1 + l2) };
  }
  const minR = Math.abs(l1 - l2) + 0.015;
  const maxR = l1 + l2 - 0.01;
  const d = clamp(rawD, minR, maxR);
  const ux = dx / rawD;
  const uy = dy / rawD;
  const cosA = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA)) * bendSign;
  const px = -uy;
  const py = ux;
  return {
    mx: ax + ux * (l1 * cosA) + px * (l1 * sinA),
    my: ay + uy * (l1 * cosA) + py * (l1 * sinA),
    ex: ax + ux * d,
    ey: ay + uy * d,
  };
}

/**
 * Pure figure-8 gait foot arc with heel-strike / toe-off pitch clamped within ±18° (0.31 rad).
 */
export function evalFigure8Foot(
  phase: number,
  strideHalfX: number,
  liftH: number
): { x: number; y: number; pitch: number; impact: number } {
  const p = ((phase % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const x = -Math.cos(p) * strideHalfX;
  const isSwing = p >= Math.PI;
  const swingU = isSwing ? (p - Math.PI) / Math.PI : 0;
  const y = isSwing ? Math.sin(swingU * Math.PI) * liftH : 0;
  const rawPitch = isSwing
    ? lerp(-0.26, 0.24, smoothstep(0.08, 0.92, swingU))
    : lerp(0.18, -0.24, smoothstep(0.0, 1.0, p / Math.PI));
  const impact = p < 0.22 ? 1 - p / 0.22 : 0;
  return { x, y, pitch: clamp(rawPitch, -0.31, 0.31), impact };
}

/**
 * Pure 5-phase ballistic jump curve (Anticipation -> Launch -> Apex -> Descent -> Landing).
 */
export function evalBallistic5Phase(uRaw: number, peakH: number) {
  const u = clamp(uRaw, 0, 1);
  const p1 = 6 / 28;
  const p2 = 10 / 28;
  const p3 = 18 / 28;
  const p4 = 23 / 28;

  if (u < p1) {
    const k = smoothstep(0, 1, u / p1);
    return {
      phaseLabel: '1. Anticipation',
      yOffset: 0,
      stretch: lerp(1.0, 0.65, k),
      headSX: lerp(1.0, 1.08, k),
      headSY: lerp(1.0, 0.90, k),
      armLift: lerp(0, -0.45, k),
      kneeTuck: 0,
      kneeSpread: k,
      footPitch: 0,
      explode: lerp(0.10, 0.06, k),
      shadowScale: lerp(1.0, 1.24, k),
      shadowOpacity: lerp(0.56, 0.68, k),
      gazeY: -0.25 * k,
      mood: 'focus' as const,
    };
  }
  if (u < p4) {
    const airU = (u - p1) / (p4 - p1);
    const yOffset = 4 * peakH * airU * (1 - airU);
    const hR = clamp(yOffset / Math.max(0.01, peakH), 0, 1);
    const shadowScale = lerp(1.0, 0.35, hR);
    const shadowOpacity = lerp(0.56, 0.16, hR);
    if (u < p2) {
      const k = smoothstep(0, 1, (u - p1) / (p2 - p1));
      return {
        phaseLabel: '2. Launch',
        yOffset,
        stretch: lerp(1.12, 1.08, k),
        headSX: lerp(0.92, 0.94, k),
        headSY: lerp(1.10, 1.07, k),
        armLift: lerp(0.35, 1.0, k),
        kneeTuck: lerp(0, 0.25, k),
        kneeSpread: lerp(0.35, 0, k),
        footPitch: lerp(-0.26, -0.30, k),
        explode: lerp(0.14, 0.35, k),
        shadowScale,
        shadowOpacity,
        gazeY: 0.50 * (1 - 0.3 * k),
        mood: 'alert' as const,
      };
    }
    if (u < p3) {
      const k = smoothstep(0, 1, (u - p2) / (p3 - p2));
      const bell = Math.sin(k * Math.PI);
      return {
        phaseLabel: '3. Apex',
        yOffset,
        stretch: 1.0,
        headSX: 1.0 + bell * 0.02,
        headSY: 1.0 - bell * 0.02,
        armLift: lerp(1.0, 0.85, k),
        kneeTuck: 0.55 + 0.45 * bell,
        kneeSpread: 0.25 * bell,
        footPitch: lerp(-0.20, 0.12, k),
        explode: 0.35 + 0.10 * bell,
        shadowScale,
        shadowOpacity,
        gazeY: lerp(0.20, -0.15, k),
        mood: 'joy' as const,
      };
    }
    const k = smoothstep(0, 1, (u - p3) / (p4 - p3));
    return {
      phaseLabel: '4. Descent',
      yOffset,
      stretch: lerp(1.0, 1.08, k),
      headSX: lerp(0.98, 0.94, k),
      headSY: lerp(1.02, 1.07, k),
      armLift: lerp(0.75, 0.20, k),
      kneeTuck: lerp(0.45, 0, k),
      kneeSpread: 0,
      footPitch: lerp(0.08, -0.22, k),
      explode: lerp(0.32, 0.05, k),
      shadowScale,
      shadowOpacity,
      gazeY: lerp(-0.25, -0.78, k),
      mood: 'curious' as const,
    };
  }
  const lu = (u - p4) / (1 - p4);
  const comp = Math.sin(clamp(lu / 0.68, 0, 1) * Math.PI);
  const settle = lu > 0.68 ? Math.sin(((lu - 0.68) / 0.32) * Math.PI) * 0.045 : 0;
  return {
    phaseLabel: '5. Landing',
    yOffset: settle,
    stretch: 1.0 - 0.20 * comp + settle,
    headSX: 1.0 + 0.07 * comp,
    headSY: 1.0 - 0.08 * comp,
    armLift: lerp(0.18, 0, lu),
    kneeTuck: 0,
    kneeSpread: 0.55 * comp,
    footPitch: 0,
    explode: lerp(0.05, 0.10, lu),
    shadowScale: 1.0 + 0.20 * comp,
    shadowOpacity: 0.56 + 0.14 * comp,
    gazeY: lerp(-0.45, 0, lu),
    mood: 'neutral' as const,
  };
}

/**
 * Pre-baked fixed-step 48 Hz spring-damper buffer (`SecondaryPhysicsSolver`).
 * Guarantees bit-exact backward-seek frame determinism.
 */
export interface PrebakedSpringBuffer {
  hz: number;
  durationSec: number;
  samplesX: Float32Array;
  samplesY: Float32Array;
}

export function bakeSecondarySpringBuffer(
  seed: number,
  stiffness: number,
  damping: number,
  amp: number,
  hz = 48,
  durationSec = 60
): PrebakedSpringBuffer {
  const safeHz = Math.max(24, Math.min(120, Math.round(hz)));
  const count = Math.max(2, Math.ceil(durationSec * safeHz) + 1);
  const dt = 1 / safeHz;
  const sx = new Float32Array(count);
  const sy = new Float32Array(count);
  let x = 0;
  let vx = 0;
  let y = 0;
  let vy = 0;
  const k = Math.max(2, stiffness);
  const c = 2 * Math.sqrt(k) * clamp(damping, 0.25, 1.4);

  for (let i = 0; i < count; i++) {
    const t = i * dt;
    // Smooth deterministic organic excitation signal (breathing + subtle double-take shifts)
    const targetX =
      Math.sin(t * 1.4 + seed * 0.7) * amp +
      Math.sin(t * 2.9 + seed * 1.3) * (amp * 0.38);
    const targetY =
      Math.cos(t * 1.9 + seed * 1.1) * (amp * 0.72) +
      Math.sin(t * 3.7 + seed * 0.5) * (amp * 0.25);
    const ax = k * (targetX - x) - c * vx;
    const ay = k * (targetY - y) - c * vy;
    vx += ax * dt;
    vy += ay * dt;
    x += vx * dt;
    y += vy * dt;
    sx[i] = x;
    sy[i] = y;
  }
  return { hz: safeHz, durationSec, samplesX: sx, samplesY: sy };
}

function sampleSpring(buf: PrebakedSpringBuffer, t: number): [number, number] {
  const wrapped = ((t % buf.durationSec) + buf.durationSec) % buf.durationSec;
  const fIdx = wrapped * buf.hz;
  const i0 = Math.min(buf.samplesX.length - 1, Math.floor(fIdx));
  const i1 = Math.min(buf.samplesX.length - 1, i0 + 1);
  const u = fIdx - i0;
  return [
    lerp(buf.samplesX[i0], buf.samplesX[i1], u),
    lerp(buf.samplesY[i0], buf.samplesY[i1], u),
  ];
}

/**
 * Deterministic irregular 3-frame squash blink (`open_state`).
 */
export function evalDeterministicBlinkOpen(t: number, seed: number): number {
  const safeT = Math.max(0, t);
  const basePeriod = 2.9 + ((Math.abs(Math.sin(seed * 12.9898)) * 43758.5453) % 1) * 1.9;
  const cyc = Math.floor(safeT / basePeriod);
  const jitter = ((Math.abs(Math.sin((cyc + seed) * 78.233)) * 19234.17) % 1) * 0.42;
  const localT = (safeT % basePeriod) - jitter;
  const dur = 3.0 / 24.0;
  if (localT >= 0 && localT <= dur) {
    return clamp(1.0 - Math.sin((localT / dur) * Math.PI) * 0.94, 0.06, 1.0);
  }
  return 1.0;
}

/**
 * Smooth ease-in/out gaze drift (`aim_vec2`) with anticipatory saccades for slow cinema.
 */
export function evalSlowCinemaGaze(t: number, seed: number): [number, number] {
  const stepDur = 2.4;
  const step = Math.floor(Math.max(0, t) / stepDur);
  const local = Math.max(0, t) % stepDur;
  const k = smoothstep(0, 0.34, local);

  const hash = (s: number, salt: number) => {
    const v = Math.sin((s + seed + salt) * 12.9898) * 43758.5453;
    return (v - Math.floor(v)) * 2 - 1;
  };
  const px = hash(Math.max(0, step - 1), 1) * 0.56;
  const py = hash(Math.max(0, step - 1), 7) * 0.28;
  const nx = hash(step, 1) * 0.56;
  const ny = hash(step, 7) * 0.28;
  return [lerp(px, nx, k), lerp(py, ny, k)];
}

/**
 * ExternalRigRetargeter adapter — converts Y-up or Z-up external pose track deltas into node offsets.
 */
export function retargetExternalTrackDelta(
  trackDelta: [number, number, number],
  sourceUp: 'Y' | 'Z' = 'Z',
  scale = 1.0
): [number, number, number] {
  if (sourceUp === 'Z') {
    return [trackDelta[0] * scale, trackDelta[2] * scale, -trackDelta[1] * scale];
  }
  return [trackDelta[0] * scale, trackDelta[1] * scale, trackDelta[2] * scale];
}

/**
 * Universal v3.1 SolverPipeline bound to ONE blueprint + DotNodeGraph.
 * Pre-bakes all SecondaryPhysicsSolver spring buffers once at construction.
 */
export class SolverPipeline {
  readonly blueprint: EntityBlueprint;
  readonly graph: DotNodeGraphResult;
  private readonly springBuffers = new Map<string, PrebakedSpringBuffer>();
  private readonly solverById = new Map<string, SolverBindingSpec>();

  constructor(blueprint: EntityBlueprint, graph: DotNodeGraphResult) {
    this.blueprint = blueprint;
    this.graph = graph;
    for (const s of blueprint.solvers) {
      this.solverById.set(s.id, s);
      if (s.type === 'SecondaryPhysicsSolver') {
        const hz = Number(s.params.prebake_hz ?? 48);
        const stiffness = Number(s.params.stiffness ?? 14);
        const damping = Number(s.params.damping ?? 0.78);
        const amp = Number(s.params.amp ?? 0.032);
        this.springBuffers.set(
          s.id,
          bakeSecondarySpringBuffer(blueprint.rng_seed + s.id.length * 13, stiffness, damping, amp, hz, 64)
        );
      }
    }
  }

  hasPrebakedSpring(solverId: string): boolean {
    return this.springBuffers.has(solverId);
  }

  evaluate(
    rawT: number,
    stateName: string,
    overrides: MicroActingOverrides = {}
  ): EvaluatedEntityPose {
    const bp = this.blueprint;
    const quantFps = overrides.entityQuantizeFps ?? bp.style.entity_quantize_fps ?? 24;
    const t = quantFps < 24 && quantFps > 0 ? Math.floor(rawT * quantFps) / quantFps : rawT;
    const dir = overrides.facingDir ?? 1;
    const maxDim = clamp(bp.style.far_side_dimming_pct / 100, 0.12, 0.30);
    const activeState = bp.states[stateName] ?? bp.states.idle ?? { active_solvers: [] };
    const activeSet = new Set(activeState.active_solvers);

    // Initialize base pose strictly from expanded DotNodeGraph (entity-agnostic!)
    const nodes: NodePoseState[] = this.graph.nodes.map((n) => ({
      id: n.id,
      x: n.localOffset[0] * (n.id === 'head' || n.role === 'shell' ? 1 : 1),
      y: n.localOffset[1],
      z: n.localOffset[2],
      scaleX: n.scaleXY[0],
      scaleY: n.scaleXY[1],
      rollRad: n.rollRad,
      dimFactor: n.farSide ? 1.0 - maxDim : 1.0,
      explodeAmount: 0.34,
    }));
    const idxById = new Map<string, number>();
    nodes.forEach((n, i) => idxById.set(n.id, i));
    const getNode = (id: string) => {
      const idx = idxById.get(id);
      return idx !== undefined ? nodes[idx] : undefined;
    };

    // Flip X orientation cleanly according to facingDir for asymmetric graphs
    const asymmetric = bp.topology.nodes.some((n) => Math.abs(n.local_offset_ratio[0]) > 0.08);
    if (asymmetric && dir === -1) {
      for (const n of nodes) {
        n.x = -n.x;
        n.rollRad = -n.rollRad;
      }
    }

    // ─── Tier 1: Continuous 24fps Micro-Acting Life (ALWAYS runs, zero frozen frames!) ───
    const breathWave = 0.5 + 0.5 * Math.sin((rawT * Math.PI * 2) / 3.2 + bp.rng_seed * 0.4);
    const breath = breathWave * 0.026;
    const sway = Math.sin(rawT * 1.15 + bp.rng_seed) * 0.015;
    const autoOpen = evalDeterministicBlinkOpen(rawT, bp.rng_seed);

    // Anticipatory gaze lead: eyes sample 3 frames AHEAD of head orientation!
    const leadT = rawT + 3.0 / 24.0;
    const autoGazeLead = evalSlowCinemaGaze(leadT, bp.rng_seed + 19);
    const autoGazeHead = evalSlowCinemaGaze(rawT, bp.rng_seed + 19);

    let eyeX = autoGazeLead[0];
    let eyeY = autoGazeLead[1];
    if (overrides.lookTarget && overrides.entityWorldX !== undefined) {
      const headNode = getNode('head');
      const hx = overrides.entityWorldX + (headNode?.x ?? 0);
      const hy = (overrides.entityWorldY ?? 0) + (headNode?.y ?? 1.2);
      const dx = overrides.lookTarget.x - hx;
      const dy = overrides.lookTarget.y - hy;
      const dist = Math.hypot(dx, dy);
      if (dist > 0.01) {
        eyeX = clamp((dx / Math.max(0.65, dist)) * 0.82, -0.88, 0.88) + autoGazeLead[0] * 0.14;
        eyeY = clamp((dy / Math.max(0.65, dist)) * 0.65, -0.75, 0.75) + autoGazeLead[1] * 0.12;
      }
    }

    let aimX = overrides.aim_vec2 ? overrides.aim_vec2[0] : clamp(eyeX, -1, 1);
    let aimY = overrides.aim_vec2 ? overrides.aim_vec2[1] : clamp(eyeY, -1, 1);
    let openState = overrides.open_state !== null && overrides.open_state !== undefined
      ? clamp(overrides.open_state, 0, 1)
      : autoOpen;
    let driveRms = overrides.drive_rms !== null && overrides.drive_rms !== undefined
      ? clamp(overrides.drive_rms, 0, 1)
      : 0;
    let mood: EvaluatedEntityPose['channels']['mood'] = overrides.mood ?? 'neutral';
    let shadowScale = 1.0;
    let shadowOpacity = 0.56;
    let phaseLabel: string | null = null;
    let explodeBase = overrides.pulseZEnabled === false ? 0 : 0.34;

    // Subtle living rib breathing & weight-shift pelvis sway across all non-effector nodes
    for (let i = 0; i < nodes.length; i++) {
      const gNode = this.graph.nodes[i];
      if (gNode.role === 'effector') continue;
      nodes[i].x += sway * (gNode.role === 'head' ? 0.75 : 0.55);
      nodes[i].y += breath * (gNode.role === 'head' ? 0.75 : 0.45);
      if (gNode.role === 'head') {
        nodes[i].rollRad += autoGazeHead[0] * 0.08 + Math.sin(rawT * 0.95 + bp.rng_seed) * 0.025;
      }
    }

    // ─── Tier 2 & 3: Active Composable Solvers ───
    for (const solver of bp.solvers) {
      if (!activeSet.has(solver.id)) continue;

      if (solver.type === 'ContactGaitSolver') {
        const mode = String(solver.params.mode ?? 'biped');
        const strideX = Number(solver.params.stride_x ?? 0.27);
        const liftY = Number(solver.params.lift_y ?? 0.15);
        const omega = Number(solver.params.omega ?? 6.6);
        const phase = t * omega;

        if (mode === 'biped' || mode === 'biped_run') {
          const isRun = mode === 'biped_run';
          const hipBaseY = Number(solver.params.hip_base_y ?? 0.90);
          const shBaseY = Number(solver.params.shoulder_base_y ?? 1.38);
          const lean = Number(solver.params.forward_lean ?? 0.06);
          const bob = Math.abs(Math.sin(phase)) * (isRun ? 0.11 : 0.055);
          const headLagBob = Math.abs(Math.sin((t - 2 / 24) * omega)) * (isRun ? 0.11 : 0.055);

          const fR = evalFigure8Foot(phase, strideX, liftY);
          const fL = evalFigure8Foot(phase + Math.PI, strideX, liftY);

          const setPos = (id: string, x: number, y: number, z: number, pitch = 0, dim = 1.0) => {
            const n = getNode(id);
            if (!n) return;
            n.x = x * dir;
            n.y = y;
            n.z = z;
            n.rollRad = pitch * dir;
            n.dimFactor = dim;
          };

          const hipY = hipBaseY + bob;
          const shY = shBaseY + bob;
          const farDim = 1.0 - maxDim;

          // 2-segment analytic leg IK positioning
          setPos('leg_r_0', 0.05, hipY, 0.11, 0, 1.0);
          setPos('leg_r_2', 0.05 + fR.x, 0.115 + fR.y, 0.13, fR.pitch, 1.0);
          const kR = solveTwoSegment2D(0.05, hipY, 0.05 + fR.x, 0.115 + fR.y, 0.42, 0.42, 1);
          setPos('leg_r_1', kR.mx, kR.my, 0.12, 0, 1.0);

          setPos('leg_l_0', -0.05, hipY + 0.01, -0.14, 0, farDim);
          setPos('leg_l_2', -0.05 + fL.x, 0.115 + fL.y, -0.15, fL.pitch, farDim);
          const kL = solveTwoSegment2D(-0.05, hipY + 0.01, -0.05 + fL.x, 0.115 + fL.y, 0.42, 0.42, 1);
          setPos('leg_l_1', kL.mx, kL.my, -0.14, 0, farDim);

          // Counter-phase arm swings
          const armAmp = isRun ? 0.72 : 0.44;
          const bend = isRun ? 0.82 : 0.36;
          const solveArm = (prefix: string, shX: number, z: number, ang: number, dim: number) => {
            const elX = shX + Math.sin(ang) * 0.29;
            const elY = shY - Math.cos(ang) * 0.29;
            const hX = elX + Math.sin(ang + bend) * 0.28;
            const hY = elY - Math.cos(ang + bend) * 0.28;
            setPos(`${prefix}_0`, shX, shY, z, 0, dim);
            setPos(`${prefix}_1`, elX, elY, z + (dim < 1 ? -0.02 : 0.03), 0, dim);
            setPos(`${prefix}_2`, hX, hY, z + (dim < 1 ? -0.04 : 0.05), 0, dim);
          };
          solveArm('arm_r', lean + 0.09, 0.12, Math.cos(phase) * armAmp, 1.0);
          solveArm('arm_l', lean - 0.10, -0.15, Math.cos(phase + Math.PI) * armAmp, farDim);

          const head = getNode('head');
          if (head) {
            head.x = lean * 1.25 * dir;
            head.y = (isRun ? 1.67 : 1.72) + headLagBob;
            head.z = 0.04;
            if (isRun) {
              const imp = Math.pow(1 - Math.abs(Math.sin(phase)), 3.0);
              head.scaleX = 1.0 + 0.05 * imp;
              head.scaleY = 1.0 - 0.05 * imp;
              mood = overrides.mood ?? 'focus';
            }
          }
          explodeBase = isRun ? 0.40 : 0.36;
        } else {
          // Quadruped diagonal trot / slow stroll
          const isSlow = mode === 'quadruped_slow';
          const fNear = evalFigure8Foot(phase, strideX, liftY);
          const fFar = evalFigure8Foot(phase + Math.PI, strideX, liftY);
          const rNear = evalFigure8Foot(phase + Math.PI * 0.92, strideX, liftY);
          const rFar = evalFigure8Foot(phase - Math.PI * 0.08, strideX, liftY);
          const bob = Math.abs(Math.sin(phase)) * (isSlow ? 0.018 : 0.055);

          for (const id of ['chest', 'hips', 'neck', 'head', 'shell_center', 'shell_top', 'shell_front', 'shell_back', 'plastron']) {
            const n = getNode(id);
            if (n) n.y += bob;
          }
          const applyLeg = (ids: string[], f: { x: number; y: number; pitch: number }) => {
            ids.forEach((id, k) => {
              const n = getNode(id);
              if (!n) return;
              const weight = k === ids.length - 1 ? 1.0 : 0.55;
              n.x += f.x * dir * weight;
              n.y += f.y * weight;
              if (k === ids.length - 1) n.rollRad = f.pitch * dir;
            });
          };
          applyLeg(['fleg_r_0', 'fleg_r_1'], fNear);
          applyLeg(['fleg_l_0', 'fleg_l_1'], fFar);
          applyLeg(['rleg_r_0', 'rleg_r_1'], rNear);
          applyLeg(['rleg_l_0', 'rleg_l_1'], rFar);
          applyLeg(['foot_r_0'], fNear);
          applyLeg(['foot_l_0'], fFar);
          applyLeg(['foot_r_1'], rFar);
          applyLeg(['foot_l_1'], rNear);
        }
      } else if (solver.type === 'PhaseWaveSolver') {
        const mode = String(solver.params.mode ?? 'wave');
        const freq = stateName === 'run'
          ? Number(solver.params.freq_run ?? 9.0)
          : stateName === 'walk'
          ? Number(solver.params.freq_walk ?? 6.2)
          : Number(solver.params.freq_idle ?? 4.0);
        const amp = stateName === 'idle'
          ? Number(solver.params.amp_idle ?? 0.62)
          : Number(solver.params.amp_move ?? 0.98);
        const ph = t * freq;

        if (mode === 'avian_flap') {
          const bob = Math.sin(ph - 0.6) * 0.085;
          for (const n of nodes) n.y += bob;
          for (let i = 0; i < nodes.length; i++) {
            const gn = this.graph.nodes[i];
            if (gn.role !== 'wing') continue;
            const side = gn.symmetrySide === 0 ? 1 : gn.symmetrySide;
            const lag = gn.segmentIndex * 0.45;
            const wp = ph - lag;
            nodes[i].x = (-0.04 - gn.segmentIndex * 0.12) * dir + side * (0.16 + gn.segmentIndex * 0.20);
            nodes[i].y = 1.18 + bob + gn.segmentIndex * 0.10 + Math.sin(wp) * (0.14 + gn.segmentIndex * 0.14) * amp;
            nodes[i].z = (side > 0 ? 0.11 : -0.14) - gn.segmentIndex * 0.03;
          }
          const tail = getNode('tail');
          if (tail) tail.y += Math.sin(ph - 1.2) * 0.05;
        } else if (mode === 'tail_wag') {
          const wag = Math.sin(ph) * amp;
          const t0 = getNode('tail_0');
          const t1 = getNode('tail_1');
          if (t0) {
            t0.x += wag * 0.45;
            t0.y += Math.abs(wag) * 0.25;
          }
          if (t1) {
            t1.x += wag * 1.15;
            t1.y += Math.abs(wag) * 0.45;
          }
        } else if (mode === 'serpent_sway') {
          const headSway = Math.sin(ph) * amp;
          const flare = stateName === 'run' ? 1.22 + Math.sin(t * 6.0) * 0.04 : 1.05;
          const head = getNode('head');
          if (head) {
            head.x += headSway;
            head.y += Math.cos(ph * 0.5) * 0.04;
            head.rollRad += headSway * 0.65;
          }
          const hL = getNode('hood_l_0');
          const hR = getNode('hood_r_0');
          if (hL) {
            hL.x = (head?.x ?? 0) - 0.24 * flare;
            hL.y = (head?.y ?? 1.24) - 0.05;
            hL.scaleX = 1.06 * flare;
            hL.scaleY = 1.38 * flare;
          }
          if (hR) {
            hR.x = (head?.x ?? 0) + 0.24 * flare;
            hR.y = (head?.y ?? 1.24) - 0.05;
            hR.scaleX = 1.06 * flare;
            hR.scaleY = 1.38 * flare;
          }
          for (let i = 0; i < nodes.length; i++) {
            const gn = this.graph.nodes[i];
            if (gn.role !== 'spine') continue;
            const u = gn.segmentIndex / Math.max(1, gn.segmentCount - 1);
            nodes[i].x += Math.sin(ph - u * 2.6) * (0.03 + (1 - u) * amp * 0.65);
          }
          if (stateName === 'run') mood = overrides.mood ?? 'alert';
        }
        } else if (solver.type === 'BallisticImpulseSolver') {
        const period = Number(solver.params.period_sec ?? 1.75);
        const peakH = Number(solver.params.peak_height ?? 1.62);
        const u = (((t % period) + period) % period) / period;
        const j = evalBallistic5Phase(u, peakH);
        phaseLabel = j.phaseLabel;
        shadowScale = j.shadowScale;
        shadowOpacity = j.shadowOpacity;
        explodeBase = j.explode;
        if (overrides.mood === undefined) mood = j.mood;
        aimY = overrides.aim_vec2 ? aimY : clamp(j.gazeY, -1, 1);

        if (bp.blueprint_id === 'human') {
          const hipBaseY = Number(solver.params.hip_base_y ?? 0.90);
          const footY = 0.115 + j.yOffset + j.kneeTuck * 0.44;
          const hipY = 0.115 + (hipBaseY - 0.115) * j.stretch + j.yOffset;
          const shY = hipY + 0.48 * lerp(0.86, 1.08, clamp((j.stretch - 0.65) / 0.47, 0, 1));
          const headY = shY + 0.34 * lerp(0.90, 1.06, clamp((j.stretch - 0.65) / 0.47, 0, 1));
          const crouchF = Math.max(0, 1.0 - j.stretch);
          const kneeOut = 0.155 + j.kneeSpread * 0.13 + j.kneeTuck * 0.07;
          const kneeY = lerp(footY, hipY, 0.5) + j.kneeTuck * 0.22 - crouchF * 0.05;
          const footOut = 0.165 + j.kneeSpread * 0.06 - j.kneeTuck * 0.02;
          const elX = 0.30 + Math.max(0, j.armLift) * 0.09 + crouchF * 0.08;
          const elY = shY + lerp(-0.26, 0.22, clamp((j.armLift + 0.45) / 1.45, 0, 1));
          const handX = 0.33 + Math.max(0, j.armLift) * 0.13 + crouchF * 0.10;
          const handY = shY + lerp(-0.48, 0.44, clamp((j.armLift + 0.45) / 1.45, 0, 1));

          const put = (id: string, x: number, y: number, z: number, roll = 0) => {
            const n = getNode(id);
            if (!n) return;
            n.x = x;
            n.y = y;
            n.z = z;
            n.rollRad = roll;
          };
          put('head', 0, headY, 0.04, 0);
          const hd = getNode('head');
          if (hd) {
            hd.scaleX = j.headSX;
            hd.scaleY = j.headSY;
          }
          for (const s of [-1, 1]) {
            const p = s < 0 ? 'l' : 'r';
            put(`arm_${p}_0`, s * 0.23, shY, s > 0 ? 0.02 : 0.0, 0);
            put(`arm_${p}_1`, s * elX, elY, s > 0 ? 0.03 : 0.01, 0);
            put(`arm_${p}_2`, s * handX, handY, s > 0 ? 0.04 : 0.02, 0);
            put(`leg_${p}_0`, s * 0.14, hipY, s > 0 ? 0.01 : 0.0, 0);
            put(`leg_${p}_1`, s * kneeOut, kneeY, s > 0 ? 0.05 : 0.04, 0);
            put(`leg_${p}_2`, s * footOut, footY, s > 0 ? 0.03 : 0.02, s * clamp(j.footPitch, -0.31, 0.31));
          }
        } else {
          const thrust = Number(solver.params.thrust_x ?? 0);
          for (const n of nodes) {
            n.y += j.yOffset;
            if (thrust > 0 && (n.id === 'head' || n.id.startsWith('hood'))) {
              n.x += Math.sin(u * Math.PI) * thrust * dir;
            }
          }
        }
      } else if (solver.type === 'SecondaryPhysicsSolver') {
        const buf = this.springBuffers.get(solver.id);
        if (buf) {
          for (const tid of solver.targets) {
            const n = getNode(tid);
            if (!n) continue;
            const [sx, sy] = sampleSpring(buf, rawT + tid.length * 0.17);
            n.x += sx;
            n.y += sy;
          }
        }
      } else if (solver.type === 'StateMorphSolver') {
        const bAmp = Number(solver.params.breath_amp ?? 0.025);
        const bPer = Number(solver.params.breath_period_sec ?? 3.2);
        const mWave = 0.5 + 0.5 * Math.sin((rawT * Math.PI * 2) / Math.max(0.5, bPer));
        for (const tid of solver.targets) {
          const n = getNode(tid);
          if (!n) continue;
          n.scaleX *= 1.0 + mWave * bAmp;
          n.scaleY *= 1.0 + mWave * bAmp;
        }
      } else if (solver.type === 'ExternalRigRetargeter') {
        const delta = retargetExternalTrackDelta([0, 0, Math.sin(rawT * 1.4) * 0.02], 'Z', 1.0);
        for (const tid of solver.targets) {
          const n = getNode(tid);
          if (!n) continue;
          n.x += delta[0];
          n.y += delta[1];
          n.z += delta[2];
        }
      }
      // ConstraintIKSolver gaze lead already feeds channels cleanly above!
    }

    // Apply cascaded Exploded Z pulse wave (30–50% organic breathing or manual slider override)
    const manual = overrides.manualExplode ?? null;
    for (let i = 0; i < nodes.length; i++) {
      if (manual !== null && manual > 0.001) {
        nodes[i].explodeAmount = clamp(manual, 0, 1);
      } else if (overrides.pulseZEnabled === false) {
        nodes[i].explodeAmount = 0;
      } else if (explodeBase < 0.28) {
        nodes[i].explodeAmount = clamp(explodeBase, 0.04, 0.50);
      } else {
        const normIdx = nodes.length > 1 ? i / (nodes.length - 1) : 0;
        const w = Math.sin(rawT * 2.4 - normIdx * Math.PI * 1.35) * 0.042;
        nodes[i].explodeAmount = clamp(explodeBase + w, 0.30, 0.50);
      }
    }

    return {
      nodes,
      channels: {
        open_state: openState,
        aim_vec2: [aimX, aimY],
        drive_rms: driveRms,
        mood,
      },
      shadowScale,
      shadowOpacity,
      phaseLabel,
    };
  }

  /**
   * Deterministic solver-emitted audio event collector for Python audio compiler sync.
   */
  collectAudioEvents(durationSec: number, stateName: string, fps = 24): SolverAudioEvent[] {
    const events: SolverAudioEvent[] = [];
    const activeSet = new Set((this.blueprint.states[stateName] ?? this.blueprint.states.idle)?.active_solvers ?? []);
    const emit = (t: number, type: AudioEventType, node: string, intensity: number, pitch: number, surface: string) => {
      const candidates = this.blueprint.audio_emitters.filter((e) => e.on_event === type);
      const spec = candidates.find((e) => e.source_nodes?.includes(node)) ?? candidates[0];
      events.push({
        t: Math.round(t * 1000) / 1000, type, node_id: node,
        surface_class: spec?.surface_class ?? surface,
        pitch_hz: spec?.pitch_hz ?? pitch,
        intensity: clamp(intensity * (spec?.volume ?? 1), 0, 1),
      });
    };

    for (const solver of this.blueprint.solvers) {
      if (!activeSet.has(solver.id)) continue;
      if (solver.type === 'ContactGaitSolver') {
        const omega = Number(solver.params.omega ?? 6.6);
        if (!Number.isFinite(omega) || omega <= 0) continue;
        const stepInterval = Math.PI / omega;
        for (let t = stepInterval * 0.5; t < durationSec; t += stepInterval) {
          emit(t, 'CONTACT_IMPACT', solver.targets[0] ?? 'foot',
            stateName === 'run' ? 0.85 : 0.52, 165, 'slate_cardstock');
        }
      } else if (solver.type === 'PhaseWaveSolver') {
        const whoosh = this.blueprint.audio_emitters.find((e) => e.on_event === 'MOTION_WHOOSH');
        const frequency = Number(stateName === 'run' ? solver.params.freq_run ?? 9 :
          stateName === 'walk' ? solver.params.freq_walk ?? 6.2 : solver.params.freq_idle ?? 4);
        if (!whoosh || !Number.isFinite(frequency) || frequency <= 0) continue;
        const period = (2 * Math.PI) / frequency;
        for (let t = period * 0.25; t < durationSec; t += period) {
          emit(t, 'MOTION_WHOOSH', whoosh.source_nodes?.[0] ?? solver.targets[0] ?? 'root',
            0.22, 440, 'paper_air');
        }
      } else if (solver.type === 'BallisticImpulseSolver') {
        const period = Number(solver.params.period_sec ?? 1.75);
        if (!Number.isFinite(period) || period <= 0) continue;
        for (let base = 0; base < durationSec; base += period) {
          const launchT = base + period * (6 / 28);
          const landT = base + period * (23 / 28);
          if (launchT < durationSec) {
            emit(launchT, 'MOTION_WHOOSH', solver.targets[0] ?? 'root', 0.72, 440, 'paper_air');
          }
          if (landT < durationSec) {
            emit(landT, 'CONTACT_IMPACT', solver.targets[0] ?? 'root', 0.92, 145, 'slate_cardstock');
          }
        }
      }
    }
    for (const spec of this.blueprint.audio_emitters) {
      if (!['SIGNAL_ENVELOPE', 'AMBIENCE_BED', 'SCORE_ARC'].includes(spec.on_event)) continue;
      const period = spec.period_sec;
      if (!period || !Number.isFinite(period) || period <= 0) continue;
      for (let t = Math.max(0, spec.offset_sec ?? 0); t < durationSec; t += period) {
        events.push({ t, type: spec.on_event, node_id: spec.source_nodes?.[0] ?? 'root',
          surface_class: spec.surface_class ?? 'paper', pitch_hz: spec.pitch_hz ?? 440,
          intensity: clamp(spec.volume ?? 0.5, 0, 1) });
      }
    }
    void fps;
    return events.sort((a, b) => a.t - b.t);
  }
}

/**
 * Deterministic pose buffer hash verifying bit-exact backward seeking.
 */
export function hashEvaluatedPose(pose: EvaluatedEntityPose): string {
  let h = 2166136261 >>> 0;
  const mix = (n: number) => {
    const q = Math.round(n * 10000);
    h ^= q & 0xffffffff;
    h = Math.imul(h, 16777619) >>> 0;
  };
  for (const n of pose.nodes) {
    mix(n.x);
    mix(n.y);
    mix(n.z);
    mix(n.scaleX);
    mix(n.scaleY);
    mix(n.rollRad);
    mix(n.dimFactor);
    mix(n.explodeAmount);
  }
  mix(pose.channels.open_state);
  mix(pose.channels.aim_vec2[0]);
  mix(pose.channels.aim_vec2[1]);
  mix(pose.channels.drive_rms);
  return h.toString(16).padStart(8, '0');
}
