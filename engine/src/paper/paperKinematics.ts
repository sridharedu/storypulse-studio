/**
 * Pure deterministic kinematics, canon constants, 5-phase ballistic jump physics,
 * facial viseme timing, figure-8 gait helpers, and dark-cardstock mood grading
 * for Rainbow Paper Layers Studio v2.0.
 * Zero Three.js or DOM dependencies so every formula is directly unit-testable.
 */

export const PAPER_COLORS = {
  coral: '#E85D4A',
  gold: '#F0B63A',
  green: '#4FB065',
  sky: '#3DA2D4',
  violet: '#8B66C4',
  cream: '#F4E8C9',
  ink: '#1D242B',
  blush: '#EB8B7A',
  terracotta: '#9B5B44',
  slateDark: '#1E3447',
  slateMid: '#2C4C63',
  slateTrail: '#263844',
  slateTrailLight: '#334856',
  deepIndigo: '#202E44',
  deepTeal: '#1F3F4F',
  duskyPlum: '#322B47',
  warmLight: '#F7E7C8',
} as const;

export const HUMAN_CANON_DOT_COUNT = 13;
export const BIRD_CANON_DOT_COUNT = 12;
export const DOG_CANON_DOT_COUNT = 16;
export const COBRA_CANON_DOT_COUNT = 15;
export const TORTOISE_CANON_DOT_COUNT = 13;

export const HUMAN_STANDING_HIP_Y = 0.90;

export type ActorId = 'human' | 'bird' | 'dog' | 'cobra' | 'tortoise';
export type ActionMode = 'idle' | 'walk' | 'run' | 'jump';
export type CameraPreset = 'front' | 'threeQuarter' | 'closeup';
export type ExpressionId =
  | 'neutral'
  | 'blink'
  | 'curious'
  | 'laugh'
  | 'sprint'
  | 'viseme_o'
  | 'viseme_ah'
  | 'shout';
export type MouthViseme = 'closed' | 'o' | 'e' | 'ah' | 'shout';

export interface ActorBlueprintMeta {
  id: ActorId;
  label: string;
  dotCount: number;
  subtitle: string;
  focusY: number;
  closeupY: number;
  defaultScale: number;
  actionLabels: Record<ActionMode, string>;
}

export const ACTOR_BLUEPRINTS: Record<ActorId, ActorBlueprintMeta> = {
  human: {
    id: 'human',
    label: 'Human',
    dotCount: HUMAN_CANON_DOT_COUNT,
    subtitle: '13-dot canon rig',
    focusY: 0.96,
    closeupY: 1.68,
    defaultScale: 1.0,
    actionLabels: { idle: 'Idle', walk: 'Walk', run: 'Run', jump: 'Jump' },
  },
  bird: {
    id: 'bird',
    label: 'Bird',
    dotCount: BIRD_CANON_DOT_COUNT,
    subtitle: '12-dot avian rig',
    focusY: 1.12,
    closeupY: 1.38,
    defaultScale: 1.0,
    actionLabels: { idle: 'Hover', walk: 'Glide', run: 'Flap', jump: 'Soar' },
  },
  dog: {
    id: 'dog',
    label: 'Dog',
    dotCount: DOG_CANON_DOT_COUNT,
    subtitle: '16-dot quadruped rig',
    focusY: 0.68,
    closeupY: 1.08,
    defaultScale: 1.0,
    actionLabels: { idle: 'Alert', walk: 'Trot', run: 'Bound', jump: 'Pounce' },
  },
  cobra: {
    id: 'cobra',
    label: 'Cobra',
    dotCount: COBRA_CANON_DOT_COUNT,
    subtitle: '15-dot serpent rig',
    focusY: 0.78,
    closeupY: 1.32,
    defaultScale: 1.0,
    actionLabels: { idle: 'Coil', walk: 'Slither', run: 'Flare', jump: 'Strike' },
  },
  tortoise: {
    id: 'tortoise',
    label: 'Tortoise',
    dotCount: TORTOISE_CANON_DOT_COUNT,
    subtitle: '13-dot shell rig',
    focusY: 0.48,
    closeupY: 0.44,
    defaultScale: 1.0,
    actionLabels: { idle: 'Peek', walk: 'Stroll', run: 'Trot', jump: 'Hop' },
  },
};

export interface JumpPhaseSample {
  phase: 1 | 2 | 3 | 4 | 5;
  phaseLabel: string;
  yOffset: number;
  verticalStretch: number;
  headScaleX: number;
  headScaleY: number;
  shadowScale: number;
  shadowOpacity: number;
  armLift: number;
  kneeTuck: number;
  kneeSpread: number;
  footPitch: number;
  jumpExplode: number; // Z-ring bloom: 0.35..0.45 at apex, 0.05 on descent
  gazeY: number;
  autoExpression: ExpressionId;
}

export function clampNum(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstepNum(edge0: number, edge1: number, x: number): number {
  const denom = edge1 - edge0;
  if (Math.abs(denom) < 1e-6) return x < edge0 ? 0 : 1;
  const u = clampNum((x - edge0) / denom, 0, 1);
  return u * u * (3 - 2 * u);
}

/**
 * 5-Phase Ballistic Jump (28-frame cadence: 6 / 4 / 8 / 5 / 5):
 *  1. Anticipation Crouch (0.000 - 0.214, 6f): 35% downward compression, wide knees, head (1.08, 0.90), determined brows.
 *  2. Launch Stretch      (0.214 - 0.357, 4f): explosive upward arc, head (0.92, 1.10), hands high above shoulders, feet pointed down.
 *  3. Airborne Apex       (0.357 - 0.643, 8f): high parabolic peak (+1.8x standing hip height = +1.62u), tucked knees, laugh, 35-45% Z-bloom, shadow 0.35.
 *  4. Descent Reach       (0.643 - 0.821, 5f): feet extend down, gaze downward, Z-rings tighten back to 5% (0.05).
 *  5. Cushioned Landing   (0.821 - 1.000, 5f): 20% crouch absorb + subtle 1-frame settle bounce + expanding floor shadow.
 */
export function evaluateFivePhaseJump(
  uRaw: number,
  peakHeight = HUMAN_STANDING_HIP_Y * 1.8
): JumpPhaseSample {
  const u = clampNum(uRaw, 0, 1);
  const p1End = 6 / 28; // ~0.2143
  const p2End = 10 / 28; // ~0.3571
  const p3End = 18 / 28; // ~0.6429
  const p4End = 23 / 28; // ~0.8214

  if (u < p1End) {
    // Phase 1: Anticipation Crouch (6 frames)
    const k = smoothstepNum(0, 1, u / p1End);
    return {
      phase: 1,
      phaseLabel: 'Anticipation',
      yOffset: 0,
      verticalStretch: lerpNum(1.0, 0.65, k), // 35% compression toward floor
      headScaleX: lerpNum(1.0, 1.08, k),
      headScaleY: lerpNum(1.0, 0.90, k),
      shadowScale: lerpNum(1.0, 1.24, k),
      shadowOpacity: lerpNum(0.54, 0.68, k),
      armLift: lerpNum(0.0, -0.45, k),
      kneeTuck: 0.0,
      kneeSpread: lerpNum(0.0, 1.0, k),
      footPitch: 0.0,
      jumpExplode: lerpNum(0.10, 0.06, k),
      gazeY: -0.25 * k,
      autoExpression: 'sprint',
    };
  }

  if (u < p4End) {
    // Airborne parabolic ballistic arc across Phases 2, 3, and 4
    const airU = (u - p1End) / (p4End - p1End);
    const yOffset = 4.0 * peakHeight * airU * (1.0 - airU);
    const heightRatio = clampNum(yOffset / Math.max(0.01, peakHeight), 0, 1);
    const shadowScale = lerpNum(1.0, 0.35, heightRatio);
    const shadowOpacity = lerpNum(0.54, 0.16, heightRatio);

    if (u < p2End) {
      // Phase 2: Launch Stretch (4 frames)
      const k = smoothstepNum(0, 1, (u - p1End) / (p2End - p1End));
      return {
        phase: 2,
        phaseLabel: 'Launch',
        yOffset,
        verticalStretch: lerpNum(1.12, 1.08, k),
        headScaleX: lerpNum(0.92, 0.94, k),
        headScaleY: lerpNum(1.10, 1.07, k),
        shadowScale,
        shadowOpacity,
        armLift: lerpNum(0.35, 1.0, k),
        kneeTuck: lerpNum(0.0, 0.25, k),
        kneeSpread: lerpNum(0.35, 0.0, k),
        footPitch: lerpNum(-0.26, -0.30, k), // Oval feet pointed downward
        jumpExplode: lerpNum(0.14, 0.35, k),
        gazeY: 0.52 * (1 - 0.3 * k),
        autoExpression: 'viseme_o',
      };
    }

    if (u < p3End) {
      // Phase 3: Airborne Apex (8 frames)
      const k = smoothstepNum(0, 1, (u - p2End) / (p3End - p2End));
      const apexBell = Math.sin(k * Math.PI);
      return {
        phase: 3,
        phaseLabel: 'Apex',
        yOffset,
        verticalStretch: 1.0,
        headScaleX: 1.0 + apexBell * 0.02,
        headScaleY: 1.0 - apexBell * 0.02,
        shadowScale,
        shadowOpacity,
        armLift: lerpNum(1.0, 0.85, k),
        kneeTuck: 0.55 + 0.45 * apexBell, // Knees tuck cleanly upward
        kneeSpread: 0.25 * apexBell,
        footPitch: lerpNum(-0.20, 0.12, k),
        jumpExplode: 0.35 + 0.10 * apexBell, // 35%-45% Z-ring bloom accent!
        gazeY: lerpNum(0.20, -0.15, k),
        autoExpression: 'laugh',
      };
    }

    // Phase 4: Descent Reach (5 frames)
    const k = smoothstepNum(0, 1, (u - p3End) / (p4End - p3End));
    return {
      phase: 4,
      phaseLabel: 'Descent',
      yOffset,
      verticalStretch: lerpNum(1.0, 1.08, k),
      headScaleX: lerpNum(0.98, 0.94, k),
      headScaleY: lerpNum(1.02, 1.07, k),
      shadowScale,
      shadowOpacity,
      armLift: lerpNum(0.75, 0.20, k),
      kneeTuck: lerpNum(0.45, 0.0, k),
      kneeSpread: 0.0,
      footPitch: lerpNum(0.08, -0.22, k), // Feet reach downward toward landing point
      jumpExplode: lerpNum(0.32, 0.05, k), // Z-rings tighten back to 5%
      gazeY: lerpNum(-0.25, -0.80, k),
      autoExpression: 'curious',
    };
  }

  // Phase 5: Cushioned Landing (5 frames: 20% crouch absorb + subtle 1-frame settle bounce)
  const landU = (u - p4End) / (1.0 - p4End);
  const compress = Math.sin(clampNum(landU / 0.68, 0, 1) * Math.PI);
  const settle = landU > 0.68 ? Math.sin(((landU - 0.68) / 0.32) * Math.PI) * 0.045 : 0;
  return {
    phase: 5,
    phaseLabel: 'Landing',
    yOffset: settle,
    verticalStretch: 1.0 - 0.20 * compress + settle,
    headScaleX: 1.0 + 0.07 * compress - settle * 0.5,
    headScaleY: 1.0 - 0.08 * compress + settle * 0.5,
    shadowScale: 1.0 + 0.20 * compress,
    shadowOpacity: 0.54 + 0.14 * compress,
    armLift: lerpNum(0.18, 0.0, landU),
    kneeTuck: 0.0,
    kneeSpread: 0.55 * compress,
    footPitch: 0.0,
    jumpExplode: lerpNum(0.05, 0.10, landU),
    gazeY: lerpNum(-0.45, 0.0, landU),
    autoExpression: landU < 0.65 ? 'blink' : 'neutral',
  };
}

/**
 * True biological figure-8 foot lift arc with heel-strike tilt and toe-off push.
 * `phase` in [0, 2*PI): [0..PI) is stance push-back, [PI..2*PI) is swing lift-forward.
 */
export function evaluateFigure8FootArc(
  phase: number,
  strideHalfX: number,
  liftHeight: number
): { x: number; y: number; pitch: number } {
  const p = ((phase % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  // Horizontal sweep: stance moves backward smoothly, swing accelerates forward
  const x = -Math.cos(p) * strideHalfX;
  // Vertical lift only during swing half (p in [PI, 2*PI)) + subtle figure-8 inflection
  const isSwing = p >= Math.PI;
  const swingU = isSwing ? (p - Math.PI) / Math.PI : 0;
  const y = isSwing ? Math.sin(swingU * Math.PI) * liftHeight : 0;
  // Heel-strike pitch (+0.26 rad) at end of swing, toe-off (-0.28 rad) leaving stance (clamped within ±18° = 0.31 rad)
  const rawPitch = isSwing
    ? lerpNum(-0.28, 0.26, smoothstepNum(0.08, 0.92, swingU))
    : lerpNum(0.20, -0.26, smoothstepNum(0.0, 1.0, p / Math.PI));
  const pitch = clampNum(rawPitch, -0.31, 0.31);
  return { x, y, pitch };
}

/**
 * Depth-based shade attenuation: up to 18% darker on far-side limbs so overlapping
 * disconnected dots stay unmistakably legible in side / 3/4 views.
 */
export function computeDepthAttenuation(
  relativeDepthZ: number,
  depthRange = 0.35,
  maxDim = 0.18
): number {
  const clampedMax = clampNum(maxDim, 0.12, 0.20);
  const normalized = clampNum(-relativeDepthZ / Math.max(0.05, depthRange), 0, 1);
  return 1.0 - normalized * clampedMax;
}

/**
 * Deterministic natural 3-frame squash-close blink cycle spaced every 2.8s - 4.5s.
 * Returns eyelid closure in [0, 1].
 */
export function evaluateDeterministicBlink(t: number, seed = 17): number {
  const safeT = Math.max(0, t);
  const basePeriod = 2.8 + ((Math.abs(Math.sin(seed * 12.9898)) * 43758.5453) % 1) * 1.7;
  const cycleIndex = Math.floor(safeT / basePeriod);
  const jitter = ((Math.abs(Math.sin((cycleIndex + seed) * 78.233)) * 19234.17) % 1) * 0.45;
  const localT = (safeT % basePeriod) - jitter;
  const blinkDur = 3 / 24; // Crisp 3-frame squash blink at 24fps
  if (localT >= 0 && localT <= blinkDur) {
    return Math.sin((localT / blinkDur) * Math.PI);
  }
  return 0;
}

/**
 * Subtle deterministic saccadic eye look-at offsets in [-1, 1].
 */
export function evaluateSaccadicGaze(t: number, seed = 31): { x: number; y: number } {
  const step = Math.floor(Math.max(0, t) / 1.9);
  const hx = Math.sin((step + seed) * 12.9898) * 43758.5453;
  const hy = Math.sin((step + seed + 7) * 78.233) * 28461.91;
  const rx = ((hx - Math.floor(hx)) * 2 - 1) * 0.55;
  const ry = ((hy - Math.floor(hy)) * 2 - 1) * 0.30;
  const local = Math.max(0, t) % 1.9;
  const k = smoothstepNum(0, 0.14, local);
  const prevStep = Math.max(0, step - 1);
  const pxh = Math.sin((prevStep + seed) * 12.9898) * 43758.5453;
  const pyh = Math.sin((prevStep + seed + 7) * 78.233) * 28461.91;
  const prx = ((pxh - Math.floor(pxh)) * 2 - 1) * 0.55;
  const pry = ((pyh - Math.floor(pyh)) * 2 - 1) * 0.30;
  return {
    x: lerpNum(prx, rx, k),
    y: lerpNum(pry, ry, k),
  };
}

/**
 * 3-second sinusoidal breathing cycle expanding shoulder discs by 2-3%.
 */
export function evaluateBreathExpansion(t: number): number {
  const wave = 0.5 + 0.5 * Math.sin((t * Math.PI * 2) / 3.0);
  return 0.025 * wave;
}

/**
 * Head follow-through lag of exactly 2 frames at 24fps.
 */
export function evaluateHeadLagTime(t: number, fps = 24): number {
  return Math.max(0, t - 2.0 / Math.max(1, fps));
}

/**
 * Maps normalized 24fps audio RMS loudness [0..1] to the 4 crisp mouth viseme states:
 * `closed`, `o`, `e`, `ah` (with high shout peaks mapped into expressive `ah`).
 */
export function evaluateLipSyncViseme(rms: number): MouthViseme {
  const v = clampNum(rms, 0, 1);
  if (v < 0.12) return 'closed';
  if (v < 0.36) return 'o';
  if (v < 0.64) return 'e';
  return 'ah';
}

/**
 * Deterministic multi-syllable synthetic speech RMS curve for live lip-sync testing.
 */
export function sampleSyntheticSpeechRms(t: number): number {
  const cyc = ((t % 3.6) + 3.6) % 3.6;
  if (cyc > 2.9) return 0.04;
  const syll = Math.abs(Math.sin(cyc * 7.8)) * 0.65 + Math.abs(Math.sin(cyc * 3.1 + 0.7)) * 0.35;
  const gate = smoothstepNum(0.0, 0.15, cyc) * (1 - smoothstepNum(2.65, 2.9, cyc));
  return clampNum(syll * gate, 0, 1);
}

/**
 * Computes exact Z-axis spacing for concentric cardstock layers, preserving physical
 * thickness (0.04–0.06 units) and smoothly expanding into exploded stack inspection.
 */
export function computeRingZOffset(
  layerIndex: number,
  baseThickness: number,
  explodedAmount: number,
  explodedSpread = 0.125
): number {
  const exp = clampNum(explodedAmount, 0, 1);
  return layerIndex * (baseThickness + exp * explodedSpread);
}

/**
 * 5-Layer infinite parallax scroll speed ratios (L0 sky -> L4 foreground corners).
 */
export const PARALLAX_SPEEDS = {
  L0: 0.03,
  L1: 0.16,
  L2: 0.38,
  L3: 1.00,
  L4: 1.42,
} as const;

export function computeSandboxScrollSpeed(action: ActionMode): number {
  switch (action) {
    case 'run':
      return 2.45;
    case 'walk':
      return 1.18;
    case 'jump':
      return 1.35;
    default:
      return 0.06;
  }
}

export function computeOutwardArmOffset(
  limbX: number,
  torsoCenterX: number,
  minClearance: number,
  extraPush = 0
): number {
  const delta = limbX - torsoCenterX;
  const sign = delta >= 0 ? 1 : -1;
  const absDelta = Math.abs(delta);
  const targetAbs = Math.max(absDelta + extraPush, minClearance);
  return torsoCenterX + sign * targetAbs;
}

/**
 * Creative Exploded Z breathing focus pulse oscillating inside [0.30, 0.50]
 * whenever active actions or expressive states play (or tightened to 0.05..0.45 during jump).
 */
export function evaluateExplodePulse(
  t: number,
  action: ActionMode,
  expression: ExpressionId,
  enabled: boolean,
  manualOverride: number | null = null
): number {
  if (manualOverride !== null && manualOverride > 0.001) {
    return clampNum(manualOverride, 0, 1);
  }
  if (!enabled) return 0;

  const isExpressive =
    expression === 'laugh' ||
    expression === 'shout' ||
    expression === 'viseme_o' ||
    expression === 'viseme_ah' ||
    expression === 'curious' ||
    expression === 'sprint';

  let base = 0.34;
  let amp = 0.04;
  let freq = 1.65;

  if (action === 'walk') {
    base = 0.365;
    amp = 0.055;
    freq = 3.0;
  } else if (action === 'run') {
    base = 0.405;
    amp = 0.075;
    freq = 5.0;
  } else if (action === 'jump') {
    base = 0.40;
    amp = 0.08;
    freq = 3.6;
  }

  if (isExpressive) {
    base = Math.min(0.42, base + 0.025);
    amp = Math.min(0.085, amp + 0.015);
    freq += 0.5;
  }

  const wave = Math.sin(t * freq) * 0.68 + Math.sin(t * (freq * 0.47) + 1.1) * 0.32;
  return clampNum(base + wave * amp, 0.30, 0.50);
}

/**
 * Maps effective explodedAmount [0..1] to stack Y-axis oblique fan angle (radians).
 */
export function evaluateStackFanYaw(explodedAmount: number): number {
  const e = clampNum(explodedAmount, 0, 1);
  if (e <= 0.005) return 0;
  if (e <= 0.52) {
    return lerpNum(0.0, 0.22, e / 0.52);
  }
  const k = smoothstepNum(0.52, 1.0, e);
  return lerpNum(0.22, 0.68, k);
}

export function constrainArmArc(
  shoulderX: number,
  shoulderY: number,
  targetX: number,
  targetY: number,
  minRadius: number,
  maxRadius: number,
  torsoCenterX: number,
  minClearanceX: number,
  sideSign?: -1 | 1
): { x: number; y: number } {
  const dx0 = targetX - shoulderX;
  const dy0 = targetY - shoulderY;
  const dist = Math.hypot(dx0, dy0);
  let x = targetX;
  let y = targetY;

  if (dist > 1e-4) {
    const clampedDist = clampNum(dist, minRadius, maxRadius);
    const scale = clampedDist / dist;
    x = shoulderX + dx0 * scale;
    y = shoulderY + dy0 * scale;
  } else {
    const fallbackSign = sideSign ?? (shoulderX >= torsoCenterX ? 1 : -1);
    x = shoulderX + fallbackSign * minRadius * 0.7;
    y = shoulderY - minRadius * 0.7;
  }

  const sign = sideSign ?? (x >= torsoCenterX ? 1 : -1);
  const minX = torsoCenterX + sign * minClearanceX;
  if ((sign > 0 && x < minX) || (sign < 0 && x > minX)) {
    const dx = minX - shoulderX;
    const targetR = Math.max(maxRadius, Math.abs(dx) + 0.001);
    const dySign = y <= shoulderY ? -1 : 1;
    const dyAbs = Math.sqrt(Math.max(0, targetR * targetR - dx * dx));
    x = minX;
    y = shoulderY + dySign * Math.min(Math.abs(y - shoulderY), dyAbs > 0.01 ? dyAbs : Math.abs(y - shoulderY));
  }

  return { x, y };
}

export function evaluateCascadedExplodePulse(
  basePulse: number,
  t: number,
  dotOrder: number,
  totalDots: number,
  enabled: boolean,
  manualOverride: number | null = null
): number {
  if (manualOverride !== null && manualOverride > 0.001) {
    return clampNum(manualOverride, 0, 1);
  }
  if (!enabled) return 0;
  // Allow explicit jump tighten/bloom overrides below 0.30 (e.g., 0.05 on descent)
  if (basePulse < 0.28) {
    return clampNum(basePulse, 0.04, 0.50);
  }
  const normIdx = totalDots > 1 ? clampNum(dotOrder / (totalDots - 1), 0, 1) : 0;
  const wave = Math.sin(t * 2.85 - normIdx * Math.PI * 1.45) * 0.045;
  return clampNum(basePulse + wave, 0.30, 0.50);
}

export function computeEyeLineGaze(
  fromX: number,
  fromY: number,
  targetX: number,
  targetY: number,
  strength = 1.0
): { x: number; y: number } {
  const dx = targetX - fromX;
  const dy = targetY - fromY;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-4) return { x: 0, y: 0 };
  const s = clampNum(strength, 0, 1);
  return {
    x: clampNum((dx / Math.max(0.65, dist)) * 0.82 * s, -0.85, 0.85),
    y: clampNum((dy / Math.max(0.65, dist)) * 0.65 * s, -0.75, 0.75),
  };
}

export function evaluateLandingRecoil(jumpU: number | null): number {
  if (jumpU === null || jumpU < 0.82 || jumpU > 0.99) return 0;
  const u = (jumpU - 0.82) / 0.17;
  return -0.095 * Math.sin(u * Math.PI * 2.0) * Math.exp(-u * 3.8);
}

export interface JourneyMoodSample {
  skyTopHex: string;
  skyMidHex: string;
  skyHorizonHex: string;
  fogHex: string;
  keyLightHex: string;
  keyIntensity: number;
  hemiSkyHex: string;
  hemiGroundHex: string;
  rimHex: string;
  l1TintHex: string;
  l2TintHex: string;
  l3TintHex: string;
  sunHaloOpacity: number;
  fireflyGlow: number;
  duskFactor: number;
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  const toH = (v: number) => Math.round(clampNum(v, 0, 255)).toString(16).padStart(2, '0');
  return `#${toH(r)}${toH(g)}${toH(b)}`;
}

export function lerpHexColor(a: string, b: string, t: number): string {
  const u = clampNum(t, 0, 1);
  const [ar, ag, ab] = parseHexRgb(a);
  const [br, bg, bb] = parseHexRgb(b);
  return rgbToHex(lerpNum(ar, br, u), lerpNum(ag, bg, u), lerpNum(ab, bb, u));
}

/**
 * Calibrated rich dark-cardstock studio moods (NEVER blinding white or washed-out cream!).
 * Deep twilight slate-blue backdrop (#1e3447 -> #2c4c63) with subtle warm horizon glow
 * so vibrant rainbow paper-dot characters pop at 100% figure-ground clarity.
 */
const MOOD_DAWN_SLATE: JourneyMoodSample = {
  skyTopHex: '#1B2D40',
  skyMidHex: '#274359',
  skyHorizonHex: '#565A6C',
  fogHex: '#243A4D',
  keyLightHex: '#FFF0D6',
  keyIntensity: 1.08,
  hemiSkyHex: '#7A9CB8',
  hemiGroundHex: '#1E2D38',
  rimHex: '#8FB7D4',
  l1TintHex: '#D8DEE8',
  l2TintHex: '#E6E4DE',
  l3TintHex: '#DCE3E6',
  sunHaloOpacity: 0.42,
  fireflyGlow: 0.14,
  duskFactor: 0.25,
};

const MOOD_TWILIGHT_STUDIO: JourneyMoodSample = {
  skyTopHex: '#1E3447',
  skyMidHex: '#2C4C63',
  skyHorizonHex: '#4E6272',
  fogHex: '#263E51',
  keyLightHex: '#FFF3DC',
  keyIntensity: 1.14,
  hemiSkyHex: '#86ACC8',
  hemiGroundHex: '#21323E',
  rimHex: '#84C2DA',
  l1TintHex: '#DFEAEE',
  l2TintHex: '#ECECE6',
  l3TintHex: '#E2E9EC',
  sunHaloOpacity: 0.48,
  fireflyGlow: 0.12,
  duskFactor: 0.18,
};

const MOOD_COBRA_DUSK: JourneyMoodSample = {
  skyTopHex: '#1D253E',
  skyMidHex: '#333658',
  skyHorizonHex: '#634E60',
  fogHex: '#2A304A',
  keyLightHex: '#FFE2BA',
  keyIntensity: 1.06,
  hemiSkyHex: '#8F8CB8',
  hemiGroundHex: '#1D2834',
  rimHex: '#D49A96',
  l1TintHex: '#D4CFE2',
  l2TintHex: '#E2D8DC',
  l3TintHex: '#D4D6DC',
  sunHaloOpacity: 0.52,
  fireflyGlow: 0.58,
  duskFactor: 0.55,
};

const MOOD_DEEP_TWILIGHT: JourneyMoodSample = {
  skyTopHex: '#162235',
  skyMidHex: '#243752',
  skyHorizonHex: '#464C6B',
  fogHex: '#1E2F44',
  keyLightHex: '#FFE8C8',
  keyIntensity: 1.02,
  hemiSkyHex: '#7A90BA',
  hemiGroundHex: '#182632',
  rimHex: '#7CC0D8',
  l1TintHex: '#C2CBE0',
  l2TintHex: '#D2D6E2',
  l3TintHex: '#CBD4DC',
  sunHaloOpacity: 0.36,
  fireflyGlow: 1.0,
  duskFactor: 0.88,
};

function blendMoods(a: JourneyMoodSample, b: JourneyMoodSample, u: number): JourneyMoodSample {
  return {
    skyTopHex: lerpHexColor(a.skyTopHex, b.skyTopHex, u),
    skyMidHex: lerpHexColor(a.skyMidHex, b.skyMidHex, u),
    skyHorizonHex: lerpHexColor(a.skyHorizonHex, b.skyHorizonHex, u),
    fogHex: lerpHexColor(a.fogHex, b.fogHex, u),
    keyLightHex: lerpHexColor(a.keyLightHex, b.keyLightHex, u),
    keyIntensity: lerpNum(a.keyIntensity, b.keyIntensity, u),
    hemiSkyHex: lerpHexColor(a.hemiSkyHex, b.hemiSkyHex, u),
    hemiGroundHex: lerpHexColor(a.hemiGroundHex, b.hemiGroundHex, u),
    rimHex: lerpHexColor(a.rimHex, b.rimHex, u),
    l1TintHex: lerpHexColor(a.l1TintHex, b.l1TintHex, u),
    l2TintHex: lerpHexColor(a.l2TintHex, b.l2TintHex, u),
    l3TintHex: lerpHexColor(a.l3TintHex, b.l3TintHex, u),
    sunHaloOpacity: lerpNum(a.sunHaloOpacity, b.sunHaloOpacity, u),
    fireflyGlow: lerpNum(a.fireflyGlow, b.fireflyGlow, u),
    duskFactor: lerpNum(a.duskFactor, b.duskFactor, u),
  };
}

/**
 * Smoothly evolves dark matte-cardstock lighting across the 50-second Journey Act:
 * Dawn Slate (0-11s) -> Twilight Studio (11-27.5s) -> Cobra Dusk (27.5-36.5s) -> Deep Twilight Finale (36.5-50s).
 */
export function sampleJourneyMood(tRaw: number): JourneyMoodSample {
  const t = clampNum(tRaw, 0, 50);
  if (t < 11.0) {
    return blendMoods(MOOD_DAWN_SLATE, MOOD_TWILIGHT_STUDIO, smoothstepNum(3.5, 11.0, t));
  }
  if (t < 27.5) {
    return MOOD_TWILIGHT_STUDIO;
  }
  if (t < 36.5) {
    return blendMoods(MOOD_TWILIGHT_STUDIO, MOOD_COBRA_DUSK, smoothstepNum(27.5, 32.8, t));
  }
  return blendMoods(MOOD_COBRA_DUSK, MOOD_DEEP_TWILIGHT, smoothstepNum(36.5, 45.5, t));
}
