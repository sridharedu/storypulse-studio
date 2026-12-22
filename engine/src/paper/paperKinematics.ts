/**
 * Pure deterministic kinematics, canon constants, jump physics, facial timing,
 * and depth attenuation helpers for the Rainbow Paper Layers Ecosystem.
 * Zero Three.js or DOM dependencies so every formula is directly unit-testable.
 */

export const PAPER_COLORS = {
  coral: '#E8624B',
  gold: '#F2B938',
  green: '#66B463',
  sky: '#45A7D5',
  violet: '#8D6CC1',
  cream: '#F5ECD7',
  ink: '#2B2523',
  blush: '#EA907D',
  slateDark: '#263C4C',
  slateMid: '#375366',
  slateLight: '#4C6C7D',
  mist: '#D5DDD7',
  sageDark: '#36504D',
  sageMid: '#4C6E66',
  sageLight: '#6F9082',
  warmLight: '#FFF2DC',
} as const;

export const HUMAN_CANON_DOT_COUNT = 13;
export const BIRD_CANON_DOT_COUNT = 12;
export const DOG_CANON_DOT_COUNT = 16;
export const COBRA_CANON_DOT_COUNT = 14;
export const TORTOISE_CANON_DOT_COUNT = 13;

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
export type MouthViseme = 'closed' | 'o' | 'ah' | 'shout';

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
    closeupY: 1.54,
    defaultScale: 1.0,
    actionLabels: { idle: 'Idle', walk: 'Walk', run: 'Run', jump: 'Jump' },
  },
  bird: {
    id: 'bird',
    label: 'Bird',
    dotCount: BIRD_CANON_DOT_COUNT,
    subtitle: '12-dot avian rig',
    focusY: 0.92,
    closeupY: 1.18,
    defaultScale: 1.0,
    actionLabels: { idle: 'Perch', walk: 'Hop', run: 'Flutter', jump: 'Soar' },
  },
  dog: {
    id: 'dog',
    label: 'Dog',
    dotCount: DOG_CANON_DOT_COUNT,
    subtitle: '16-dot quadruped rig',
    focusY: 0.56,
    closeupY: 0.80,
    defaultScale: 1.0,
    actionLabels: { idle: 'Alert', walk: 'Prowl', run: 'Sprint', jump: 'Pounce' },
  },
  cobra: {
    id: 'cobra',
    label: 'Cobra',
    dotCount: COBRA_CANON_DOT_COUNT,
    subtitle: '14-dot serpent rig',
    focusY: 0.72,
    closeupY: 1.15,
    defaultScale: 1.0,
    actionLabels: { idle: 'Coil', walk: 'Slither', run: 'Flare', jump: 'Strike' },
  },
  tortoise: {
    id: 'tortoise',
    label: 'Tortoise',
    dotCount: TORTOISE_CANON_DOT_COUNT,
    subtitle: '13-dot shell rig',
    focusY: 0.44,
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
 * Deterministic 5-Phase Ballistic Jump specification:
 *  Phase 1 (0.00 - 0.18): Anticipation crouch, coiled compression, widening shadow
 *  Phase 2 (0.18 - 0.36): Explosive vertical launch stretch, arms thrown up
 *  Phase 3 (0.36 - 0.64): Airborne apex hang, joyful expression, shadow shrinks to 35%
 *  Phase 4 (0.64 - 0.82): Downward descent prep, gaze downward
 *  Phase 5 (0.82 - 1.00): Cushioned landing compression (3 frames) + 2-frame settle + blink
 */
export function evaluateFivePhaseJump(uRaw: number, peakHeight = 0.92): JumpPhaseSample {
  const u = clampNum(uRaw, 0, 1);

  if (u < 0.18) {
    const k = smoothstepNum(0, 1, u / 0.18);
    return {
      phase: 1,
      phaseLabel: 'Anticipation',
      yOffset: -0.14 * Math.sin(k * Math.PI * 0.5),
      verticalStretch: lerpNum(1.0, 0.86, k),
      headScaleX: lerpNum(1.0, 1.07, k),
      headScaleY: lerpNum(1.0, 0.93, k),
      shadowScale: lerpNum(1.0, 1.18, k),
      shadowOpacity: lerpNum(0.45, 0.56, k),
      armLift: lerpNum(0.0, -0.35, k),
      kneeTuck: lerpNum(0.0, 0.4, k),
      gazeY: -0.25 * k,
      autoExpression: 'sprint',
    };
  }

  if (u < 0.82) {
    const airU = (u - 0.18) / 0.64;
    const yOffset = 4.0 * peakHeight * airU * (1.0 - airU);
    const heightRatio = clampNum(yOffset / Math.max(0.01, peakHeight), 0, 1);
    const shadowScale = lerpNum(1.0, 0.35, heightRatio);
    const shadowOpacity = lerpNum(0.45, 0.18, heightRatio);

    if (u < 0.36) {
      const k = smoothstepNum(0, 1, (u - 0.18) / 0.18);
      return {
        phase: 2,
        phaseLabel: 'Launch',
        yOffset,
        verticalStretch: lerpNum(1.12, 1.06, k),
        headScaleX: lerpNum(0.94, 0.97, k),
        headScaleY: lerpNum(1.07, 1.04, k),
        shadowScale,
        shadowOpacity,
        armLift: lerpNum(0.15, 1.0, k),
        kneeTuck: lerpNum(0.0, 0.25, k),
        gazeY: 0.55 * (1 - 0.35 * k),
        autoExpression: 'viseme_o',
      };
    }

    if (u < 0.64) {
      const k = smoothstepNum(0, 1, (u - 0.36) / 0.28);
      return {
        phase: 3,
        phaseLabel: 'Apex',
        yOffset,
        verticalStretch: 1.0,
        headScaleX: 1.0,
        headScaleY: 1.0,
        shadowScale,
        shadowOpacity,
        armLift: 1.0 - 0.18 * Math.sin(k * Math.PI),
        kneeTuck: 0.55 * Math.sin(k * Math.PI * 0.5 + 0.3),
        gazeY: lerpNum(0.25, -0.1, k),
        autoExpression: 'laugh',
      };
    }

    const k = smoothstepNum(0, 1, (u - 0.64) / 0.18);
    return {
      phase: 4,
      phaseLabel: 'Descent',
      yOffset,
      verticalStretch: lerpNum(1.0, 1.08, k),
      headScaleX: lerpNum(1.0, 0.96, k),
      headScaleY: lerpNum(1.0, 1.04, k),
      shadowScale,
      shadowOpacity,
      armLift: lerpNum(0.75, 0.18, k),
      kneeTuck: lerpNum(0.35, 0.0, k),
      gazeY: lerpNum(-0.2, -0.75, k),
      autoExpression: 'curious',
    };
  }

  // Phase 5: Cushioned landing compression + quick settle bounce + happy blink
  const landU = (u - 0.82) / 0.18;
  const compress = Math.sin(clampNum(landU / 0.62, 0, 1) * Math.PI);
  const settle = landU > 0.62 ? Math.sin(((landU - 0.62) / 0.38) * Math.PI) * 0.03 : 0;
  return {
    phase: 5,
    phaseLabel: 'Landing',
    yOffset: -0.12 * compress + settle,
    verticalStretch: 1.0 - 0.14 * compress + settle,
    headScaleX: 1.0 + 0.08 * compress,
    headScaleY: 1.0 - 0.07 * compress,
    shadowScale: 1.0 + 0.16 * compress,
    shadowOpacity: 0.45 + 0.12 * compress,
    armLift: lerpNum(0.15, 0.0, landU),
    kneeTuck: 0.35 * compress,
    gazeY: lerpNum(-0.4, 0.0, landU),
    autoExpression: landU < 0.68 ? 'blink' : 'neutral',
  };
}

/**
 * Depth-based shade attenuation: 12-18% darker on far-side limbs so overlapping
 * disconnected dots stay unmistakably legible in side / 3/4 views.
 */
export function computeDepthAttenuation(
  relativeDepthZ: number,
  depthRange = 0.35,
  maxDim = 0.16
): number {
  const clampedMax = clampNum(maxDim, 0.12, 0.18);
  const normalized = clampNum(-relativeDepthZ / Math.max(0.05, depthRange), 0, 1);
  return 1.0 - normalized * clampedMax;
}

/**
 * Deterministic natural blink cycle spaced every 2.8s - 4.5s.
 * Returns eyelid closure in [0, 1].
 */
export function evaluateDeterministicBlink(t: number, seed = 17): number {
  const safeT = Math.max(0, t);
  const basePeriod = 2.8 + ((Math.abs(Math.sin(seed * 12.9898)) * 43758.5453) % 1) * 1.7;
  const cycleIndex = Math.floor(safeT / basePeriod);
  const jitter = ((Math.abs(Math.sin((cycleIndex + seed) * 78.233)) * 19234.17) % 1) * 0.45;
  const localT = (safeT % basePeriod) - jitter;
  const blinkDur = 0.16;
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
  // Blend softly across first 0.12s of each saccade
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
 * Maps normalized 24fps audio RMS loudness [0..1] to the 4 mouth viseme states.
 */
export function evaluateLipSyncViseme(rms: number): MouthViseme {
  const v = clampNum(rms, 0, 1);
  if (v < 0.12) return 'closed';
  if (v < 0.38) return 'o';
  if (v < 0.72) return 'ah';
  return 'shout';
}

/**
 * Deterministic multi-syllable synthetic speech RMS curve for live lip-sync testing
 * without requiring microphone permissions.
 */
export function sampleSyntheticSpeechRms(t: number): number {
  const cyc = ((t % 3.6) + 3.6) % 3.6;
  // Brief natural pause between spoken phrases
  if (cyc > 2.9) return 0.04;
  const syll = Math.abs(Math.sin(cyc * 7.8)) * 0.65 + Math.abs(Math.sin(cyc * 3.1 + 0.7)) * 0.35;
  const gate = smoothstepNum(0.0, 0.15, cyc) * (1 - smoothstepNum(2.65, 2.9, cyc));
  return clampNum(syll * gate, 0, 1);
}

/**
 * Computes exact Z-axis spacing for concentric cardstock layers, smoothly expanding
 * from physical thickness (0.5mm-1.5mm scaled to studio units) to exploded stack view.
 */
export function computeRingZOffset(
  layerIndex: number,
  baseThickness: number,
  explodedAmount: number,
  explodedSpread = 0.095
): number {
  const exp = clampNum(explodedAmount, 0, 1);
  return layerIndex * (baseThickness + exp * explodedSpread);
}

/**
 * 5-Layer infinite parallax scroll speed ratios (L0 sky -> L4 foreground silhouettes).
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
      return 1.42;
    default:
      return 0.08;
  }
}

/**
 * Enforces outward horizontal clearance away from torso center X regardless of
 * Mixamo facing yaw so left/right hands and elbows can never collapse into the body.
 */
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
 * whenever active actions or expressive states play.
 * Manual slider override (> 0) takes priority for CAD-style 0-100% ring inspection.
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

  let base = 0.345;
  let amp = 0.045;
  let freq = 1.65;

  if (action === 'walk') {
    base = 0.375;
    amp = 0.065;
    freq = 3.2;
  } else if (action === 'run') {
    base = 0.415;
    amp = 0.085;
    freq = 5.4;
  } else if (action === 'jump') {
    base = 0.41;
    amp = 0.09;
    freq = 3.8;
  }

  if (isExpressive) {
    base = Math.min(0.43, base + 0.03);
    amp = Math.min(0.095, amp + 0.02);
    freq += 0.6;
  }

  const wave = Math.sin(t * freq) * 0.68 + Math.sin(t * (freq * 0.47) + 1.1) * 0.32;
  return clampNum(base + wave * amp, 0.30, 0.50);
}

/**
 * Maps effective explodedAmount [0..1] to stack Y-axis oblique fan angle (radians).
 * The 0.30-0.50 creative pulse range adds a delicate lively shimmer keeping faces
 * front-readable; above 0.52 smoothly opens into full 3D side-fanned inspection.
 */
export function evaluateStackFanYaw(explodedAmount: number): number {
  const e = clampNum(explodedAmount, 0, 1);
  if (e <= 0.005) return 0;
  if (e <= 0.52) {
    return lerpNum(0.0, 0.27, e / 0.52);
  }
  const k = smoothstepNum(0.52, 1.0, e);
  return lerpNum(0.27, 0.72, k);
}

