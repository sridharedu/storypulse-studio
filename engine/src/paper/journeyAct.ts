/**
 * Pure deterministic 50-second multi-actor storyboard ("A Walk Through the Rainbow Clearing", v2.0).
 * 1,200 frames at native 24fps — zero Three.js or DOM imports so unit tests verify every single frame.
 *
 * Spatial Staging & Anti-Collision Guarantees:
 * - Every visible ground actor passes through `enforceGroundSeparation(..., 2.2)` (>= 2.2u horizontal gap).
 * - Bird ALWAYS flies in the dedicated upper sky lane (`y = 2.6..3.8`) via `clampToSkyLane` — zero totem-pole collisions.
 * - Human Beat 4 leap executes the full 5-phase ballistic arc (`+1.62u` apex) with Dog safely spaced far-left.
 */
import {
  type ActionMode,
  type ExpressionId,
  HUMAN_STANDING_HIP_Y,
  type JourneyMoodSample,
  clampNum,
  evaluateFivePhaseJump,
  evaluateLandingRecoil,
  lerpNum,
  sampleJourneyMood,
  smoothstepNum,
} from './paperKinematics';
import { STAGE_LANES, clampToSkyLane, enforceGroundSeparation } from './StageChoreographer';

export const JOURNEY_FPS = 24;
export const JOURNEY_DURATION_SEC = 50.0;
export const JOURNEY_TOTAL_FRAMES = 1200;

export interface JourneyActorState {
  visible: boolean;
  x: number;
  yOffset: number;
  z: number;
  action: ActionMode;
  expression: ExpressionId;
  lipSync: boolean;
  scale: number;
  facingDir: -1 | 1;
  lookTarget: { x: number; y: number } | null;
}

export interface JourneyParticleCue {
  kind: 'dust' | 'sparkle' | 'petal';
  x: number;
  y: number;
  z: number;
  intensity: number;
}

export interface JourneyFrameState {
  t: number;
  beatIndex: 1 | 2 | 3 | 4 | 5;
  beatTitle: string;
  scrollX: number;
  scrollSpeed: number;
  explodePulse: number;
  fadeOut: number; // 0 = clear, 1 = soft twilight slate fade
  cameraPos: { x: number; y: number; z: number };
  cameraTarget: { x: number; y: number; z: number };
  cameraFov: number;
  cameraRoll: number;
  mood: JourneyMoodSample;
  particleCues: JourneyParticleCue[];
  human: JourneyActorState;
  humanJumpU: number | null;
  bird: JourneyActorState;
  dog: JourneyActorState;
  cobra: JourneyActorState;
  tortoise: JourneyActorState;
}

function integrateScroll(t: number): { scrollX: number; scrollSpeed: number } {
  const speedAt = (u: number): number => {
    if (u < 7.0) return 0.14;
    if (u < 19.0) return lerpNum(0.14, 1.15, smoothstepNum(7.0, 9.5, u));
    if (u < 24.5) return lerpNum(1.15, 2.05, smoothstepNum(19.0, 21.0, u));
    if (u < 30.0) return lerpNum(2.05, 0.55, smoothstepNum(24.5, 28.0, u));
    if (u < 33.4) return lerpNum(0.55, 0.18, smoothstepNum(30.0, 32.0, u));
    if (u < 36.2) {
      const ju = (u - 33.4) / 2.8;
      const hang = 1.0 - 0.35 * Math.sin(clampNum((ju - 0.25) / 0.5, 0, 1) * Math.PI);
      return 1.12 * hang;
    }
    if (u < 42.5) return lerpNum(1.12, 0.42, smoothstepNum(36.2, 40.0, u));
    return lerpNum(0.42, 0.06, smoothstepNum(42.5, 49.0, u));
  };

  const dt = 0.1;
  const clamped = clampNum(t, 0, JOURNEY_DURATION_SEC);
  let x = 0;
  let u = 0;
  while (u + dt < clamped) {
    x += speedAt(u + dt * 0.5) * dt;
    u += dt;
  }
  const rem = clamped - u;
  if (rem > 0) x += speedAt(u + rem * 0.5) * rem;
  return { scrollX: x, scrollSpeed: speedAt(clamped) };
}

export function sampleJourneyAct(tRaw: number): JourneyFrameState {
  const t = clampNum(tRaw, 0, JOURNEY_DURATION_SEC);
  const { scrollX, scrollSpeed } = integrateScroll(t);
  const mood = sampleJourneyMood(t);

  let beatIndex: 1 | 2 | 3 | 4 | 5 = 1;
  let beatTitle = '1 · Awakening';
  if (t >= 40) {
    beatIndex = 5;
    beatTitle = '5 · Tortoise Finale';
  } else if (t >= 30) {
    beatIndex = 4;
    beatTitle = '4 · Cobra & Leap';
  } else if (t >= 19) {
    beatIndex = 3;
    beatTitle = '3 · Friendly Dog';
  } else if (t >= 9) {
    beatIndex = 2;
    beatTitle = '2 · The Bird';
  }

  const jumpPeakHeight = HUMAN_STANDING_HIP_Y * 1.8; // +1.62u ballistic peak!

  // ─── Human Choreography (center staging lane) ───
  let hAction: ActionMode = 'idle';
  let hExpr: ExpressionId = 'neutral';
  let hLip = false;
  let rawHumanX = 0;
  let hJumpU: number | null = null;
  let hJumpSample: ReturnType<typeof evaluateFivePhaseJump> | null = null;

  if (t < 8.5) {
    hAction = 'idle';
    hExpr = t < 3.0 ? 'neutral' : t < 6.2 ? 'curious' : 'laugh';
    rawHumanX = 0.0;
  } else if (t < 19.0) {
    hAction = 'walk';
    hExpr = t > 13.5 && t < 17.5 ? 'laugh' : 'curious';
    rawHumanX = lerpNum(0.0, -0.55, smoothstepNum(9.0, 12.2, t));
  } else if (t < 24.5) {
    hAction = 'run';
    hExpr = 'sprint';
    rawHumanX = lerpNum(-0.55, 0.78, smoothstepNum(19.0, 22.8, t));
  } else if (t < 30.0) {
    hAction = 'walk';
    hExpr = t > 25.5 && t < 28.5 ? 'viseme_ah' : 'laugh';
    hLip = t > 25.0 && t < 29.2;
    rawHumanX = lerpNum(0.78, 0.35, smoothstepNum(24.5, 29.5, t));
  } else if (t < 33.4) {
    hAction = 'idle';
    hExpr = t < 31.8 ? 'curious' : 'shout';
    rawHumanX = lerpNum(0.35, -0.35, smoothstepNum(30.0, 32.2, t));
  } else if (t < 36.2) {
    hAction = 'jump';
    const rawU = clampNum((t - 33.4) / 2.8, 0, 0.999);
    const hangWarped = rawU + Math.sin(rawU * Math.PI * 2) * -0.04;
    hJumpU = clampNum(hangWarped, 0, 0.999);
    hJumpSample = evaluateFivePhaseJump(hJumpU, jumpPeakHeight);
    hExpr = hJumpSample.autoExpression;
    rawHumanX = lerpNum(-0.35, -0.05, smoothstepNum(33.4, 36.2, t));
  } else if (t < 42.5) {
    hAction = 'walk';
    hExpr = 'laugh';
    rawHumanX = lerpNum(-0.05, -0.45, smoothstepNum(36.2, 41.0, t));
  } else {
    hAction = 'idle';
    hExpr = t > 44.5 ? 'laugh' : 'neutral';
    rawHumanX = -0.45;
  }

  // ─── Bird Choreography (DEDICATED UPPER SKY LANE: y = 2.6..3.8 — zero totem-pole collisions!) ───
  const bEnter = smoothstepNum(9.0, 12.2, t);
  const bExit = smoothstepNum(18.5, 21.6, t);
  const bReturn = smoothstepNum(41.2, 44.8, t);
  const birdVis = t >= 8.8 && (t <= 21.8 || t >= 41.0);
  let birdX = 5.4;
  let birdY: number = STAGE_LANES.SKY_MIN_Y + 0.35;
  let birdAction: ActionMode = 'run';
  let birdExpr: ExpressionId = 'neutral';
  let birdFacing: -1 | 1 = -1;

  if (t < 22.0) {
    const enterX = lerpNum(5.4, 1.35, bEnter);
    birdX = enterX + bExit * 4.4;
    const cruiseY = lerpNum(3.38, 2.76, bEnter) + Math.sin(t * 1.4) * 0.14 + bExit * 0.55;
    birdY = clampToSkyLane(cruiseY);
    birdAction = t > 12.5 && t < 18.2 ? 'walk' : 'run';
    birdExpr = t > 13.0 && t < 17.5 ? 'laugh' : 'curious';
    birdFacing = t > 18.4 ? 1 : -1;
  } else {
    birdX = lerpNum(5.2, 0.72, bReturn);
    birdY = clampToSkyLane(lerpNum(3.45, 2.88, bReturn) + Math.sin(t * 1.1) * 0.12);
    birdAction = t < 44.8 ? 'walk' : 'idle';
    birdExpr = 'laugh';
    birdFacing = -1;
  }

  // ─── Dog Choreography (Left ground lane, >= 2.2u clear of Human!) ───
  const dEnter = smoothstepNum(18.8, 22.4, t);
  const dMakeRoomForLeap = smoothstepNum(29.8, 32.8, t);
  const dogVis = t >= 18.6;
  const rawDogX = lerpNum(-5.4, -1.95, dEnter) + lerpNum(0, -1.15, dMakeRoomForLeap);
  const dogAction: ActionMode =
    t < 22.5 ? 'run' : t < 29.8 ? 'walk' : t > 33.4 && t < 35.8 ? 'jump' : t > 42.0 ? 'idle' : 'walk';
  const dogExpr: ExpressionId = t > 24.5 && t < 29.2 ? 'laugh' : t > 31.2 && t < 33.5 ? 'shout' : 'neutral';

  // ─── Cobra Choreography (Right ground lane, exits cleanly before Tortoise settles) ───
  const cEnter = smoothstepNum(29.8, 32.6, t);
  const cExit = smoothstepNum(39.0, 41.6, t);
  const cobraVis = t >= 29.5 && t <= 41.7;
  const rawCobraX = lerpNum(5.8, 2.45, cEnter) + cExit * 4.2;
  const cobraAction: ActionMode =
    t < 32.4 ? 'walk' : t < 35.8 ? 'run' : t < 39.0 ? 'walk' : 'idle';
  const cobraExpr: ExpressionId = t < 35.5 ? 'shout' : 'curious';

  // ─── Tortoise Finale (Right ground lane, wise head extending LEFT toward Human) ───
  const tEnter = smoothstepNum(41.4, 45.6, t);
  const tortoiseVis = t >= 41.2;
  const rawTortoiseX = lerpNum(5.5, 2.10, tEnter);
  const tortoiseAction: ActionMode = t < 45.8 ? 'walk' : 'idle';

  // ─── STRICT ANTI-COLLISION GROUND CHOREOGRAPHER (>= 2.2 world units!) ───
  const resolved = enforceGroundSeparation(
    [
      { id: 'dog', visible: dogVis, x: rawDogX },
      { id: 'human', visible: true, x: rawHumanX, pinned: true },
      { id: 'cobra', visible: cobraVis, x: rawCobraX },
      { id: 'tortoise', visible: tortoiseVis, x: rawTortoiseX },
    ],
    STAGE_LANES.MIN_GROUND_SEPARATION_X
  );

  const hX = resolved.human;
  const dogX = resolved.dog;
  const cobraX = resolved.cobra;
  const tortoiseX = resolved.tortoise;

  // Mutual eye-line targets so actors genuinely look at each other during encounters
  const humanHeadY = hJumpSample ? 1.56 + hJumpSample.yOffset : 1.56;
  const humanEyePos = { x: hX, y: humanHeadY };
  const birdEyePos = { x: birdX, y: birdY + 0.24 };
  const dogEyePos = { x: dogX + 0.42, y: 1.05 };
  const cobraEyePos = { x: cobraX - 0.15, y: 1.30 };
  const tortoiseEyePos = { x: tortoiseX - 0.55, y: 0.42 };

  let humanLook: { x: number; y: number } | null = null;
  if (beatIndex === 2 && birdVis) {
    humanLook = birdEyePos;
  } else if (beatIndex === 3 && dogVis) {
    humanLook = dogEyePos;
  } else if (beatIndex === 4 && cobraVis) {
    humanLook = cobraEyePos;
  } else if (beatIndex === 5 && tortoiseVis) {
    humanLook = t > 46.8 ? { x: 0, y: 1.55 } : tortoiseEyePos;
  }

  // Creative Z-breathing focus curve synchronized to story beats & 5-phase jump bloom
  let explodePulse = 0.34 + 0.04 * Math.sin(t * 1.9);
  if (beatIndex === 2) {
    explodePulse = 0.37 + 0.06 * Math.sin(t * 3.0);
  } else if (beatIndex === 3) {
    explodePulse = 0.38 + 0.06 * Math.sin(t * 4.0);
  } else if (beatIndex === 4) {
    explodePulse = hJumpSample
      ? clampNum(hJumpSample.jumpExplode, 0.05, 0.46)
      : 0.36 + 0.04 * Math.sin(t * 4.4);
  } else if (beatIndex === 5) {
    explodePulse = 0.33 + 0.03 * Math.sin(t * 1.6);
  }
  if (!hJumpSample) {
    explodePulse = clampNum(explodePulse, 0.30, 0.50);
  }

  // Cinematic camera choreography framing Ground + High Jump Apex + Bird Sky Lane cleanly
  const breatheX = Math.sin(t * 0.62) * 0.10;
  const breatheY = Math.sin(t * 0.85) * 0.04;
  const walkBob =
    hAction === 'run'
      ? Math.abs(Math.sin(t * 7.8)) * 0.036
      : hAction === 'walk'
      ? Math.abs(Math.sin(t * 5.2)) * 0.018
      : 0;
  const landingRecoil = evaluateLandingRecoil(hJumpU);

  let camZ = 9.4;
  let camY = 1.22;
  let camX = 0.0;
  let tgtY = 1.02;
  let tgtX = 0.0;
  let fov = 26.5;
  let roll = 0.0;

  if (t < 9.0) {
    // Beat 1: Gentle crane-down establishing reveal onto balanced standing Human
    const k = smoothstepNum(0.0, 9.0, t);
    camZ = lerpNum(10.2, 8.6, k);
    camY = lerpNum(1.75, 1.14, smoothstepNum(0.0, 6.2, t));
    camX = lerpNum(-0.35, 0.15, k);
    tgtY = lerpNum(1.16, 0.96, smoothstepNum(0.0, 6.2, t));
    fov = lerpNum(28.0, 26.0, k);
  } else if (t < 19.0) {
    // Beat 2: Wide upward-angled two-shot framing Ground Human + Sky-Lane Bird (y = 2.7..3.3)
    const k = smoothstepNum(9.0, 13.5, t);
    camZ = lerpNum(8.6, 11.8, k);
    camX = lerpNum(0.15, 0.45, k);
    tgtX = lerpNum(0.0, 0.35, k);
    camY = lerpNum(1.14, 1.72, k);
    tgtY = lerpNum(0.96, 1.52, k);
    fov = lerpNum(26.0, 27.5, k);
  } else if (t < 30.0) {
    // Beat 3: Wide playful two-shot framing Dog (left) and Human (right) with >= 2.2u spacing
    const k = smoothstepNum(19.0, 23.5, t);
    camZ = lerpNum(11.8, 11.0, k);
    camX = lerpNum(0.45, -0.45, k);
    tgtX = lerpNum(0.35, -0.45, k);
    camY = lerpNum(1.72, 1.18, k);
    tgtY = lerpNum(1.52, 0.96, k);
    fov = 27.2;
    roll = Math.sin(t * 1.1) * 0.006;
  } else if (t < 40.0) {
    // Beat 4: Wide dramatic staging for Dog (far-left), Human (center ballistic jump +1.62u), Cobra (right)
    const k = smoothstepNum(30.0, 33.0, t);
    const jumpArc = hJumpSample ? clampNum(hJumpSample.yOffset / jumpPeakHeight, 0, 1) : 0;
    const tension = smoothstepNum(30.2, 32.8, t) * (1.0 - smoothstepNum(33.4, 34.6, t));
    camZ = lerpNum(11.0, 13.2, k) + jumpArc * 0.55;
    camX = lerpNum(-0.45, 0.15, k);
    tgtX = lerpNum(-0.45, 0.10, k);
    camY = lerpNum(1.18, 1.32, k) + jumpArc * 0.72;
    tgtY = lerpNum(0.96, 1.10, k) + jumpArc * 0.65;
    fov = 28.0 + jumpArc * 2.2 - tension * 0.9;
    roll = tension * -0.028 + jumpArc * 0.015;
  } else {
    // Beat 5: Serene wide twilight ensemble framing Dog (-3.1), Human (-0.45), Tortoise (+2.1) & Bird (sky y=2.9)
    const k = smoothstepNum(40.0, 46.5, t);
    camZ = lerpNum(13.2, 14.2, k);
    camX = lerpNum(0.15, -0.20, k);
    tgtX = lerpNum(0.10, -0.20, k);
    camY = lerpNum(1.32, 1.66, k);
    tgtY = lerpNum(1.10, 1.42, k);
    fov = 28.5;
  }

  // Deterministic particle cues
  const particleCues: JourneyParticleCue[] = [];
  if (hAction === 'walk' || hAction === 'run') {
    particleCues.push({ kind: 'dust', x: hX - 0.14, y: 0.08, z: 0.14, intensity: hAction === 'run' ? 0.9 : 0.45 });
  }
  if (hJumpU !== null && (hJumpU < 0.24 || hJumpU > 0.80)) {
    particleCues.push({ kind: 'dust', x: hX, y: 0.08, z: 0.16, intensity: 1.0 });
  }
  if (hExpr === 'laugh' || (hJumpU !== null && hJumpU > 0.35 && hJumpU < 0.65)) {
    particleCues.push({ kind: 'petal', x: hX, y: humanHeadY + 0.16, z: 0.18, intensity: 0.85 });
  }
  if (birdVis) {
    particleCues.push({ kind: 'sparkle', x: birdX, y: birdY, z: -0.22, intensity: 0.75 });
  }
  if (dogVis && dogAction === 'run') {
    particleCues.push({ kind: 'dust', x: dogX - 0.25, y: 0.08, z: -0.14, intensity: 0.55 });
  }

  const fadeOut = smoothstepNum(48.0, 50.0, t);

  return {
    t,
    beatIndex,
    beatTitle,
    scrollX,
    scrollSpeed,
    explodePulse,
    fadeOut,
    cameraPos: { x: camX + breatheX, y: camY + breatheY + walkBob + landingRecoil, z: camZ },
    cameraTarget: { x: tgtX, y: tgtY + landingRecoil * 0.6, z: 0 },
    cameraFov: fov,
    cameraRoll: roll,
    mood,
    particleCues,
    human: {
      visible: true,
      x: hX,
      yOffset: 0,
      z: 0.14,
      action: hAction,
      expression: hExpr,
      lipSync: hLip,
      scale: 1.0,
      facingDir: 1,
      lookTarget: humanLook,
    },
    humanJumpU: hJumpU,
    bird: {
      visible: birdVis,
      x: birdX,
      yOffset: birdY,
      z: -0.35,
      action: birdAction,
      expression: birdExpr,
      lipSync: false,
      scale: 0.88,
      facingDir: birdFacing,
      lookTarget: humanEyePos,
    },
    dog: {
      visible: dogVis,
      x: dogX,
      yOffset: 0,
      z: -0.16,
      action: dogAction,
      expression: dogExpr,
      lipSync: false,
      scale: 0.96,
      facingDir: 1,
      lookTarget: cobraVis && t > 30.8 && t < 35.5 ? cobraEyePos : humanEyePos,
    },
    cobra: {
      visible: cobraVis,
      x: cobraX,
      yOffset: 0,
      z: -0.06,
      action: cobraAction,
      expression: cobraExpr,
      lipSync: false,
      scale: 0.96,
      facingDir: -1,
      lookTarget: humanEyePos,
    },
    tortoise: {
      visible: tortoiseVis,
      x: tortoiseX,
      yOffset: 0,
      z: 0.24,
      action: tortoiseAction,
      expression: 'neutral',
      lipSync: false,
      scale: 0.94,
      facingDir: -1,
      lookTarget: humanEyePos,
    },
  };
}
