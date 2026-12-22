/**
 * Pure deterministic 50-second multi-actor storyboard ("A Walk Through the Rainbow Clearing").
 * 1,200 frames at native 24fps — zero Three.js or DOM imports so unit tests verify every beat.
 */
import {
  type ActionMode,
  type ExpressionId,
  type JourneyMoodSample,
  clampNum,
  evaluateFivePhaseJump,
  evaluateLandingRecoil,
  lerpNum,
  sampleJourneyMood,
  smoothstepNum,
} from './paperKinematics';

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
  fadeOut: number; // 0 = clear, 1 = soft twilight fade
  cameraPos: { x: number; y: number; z: number };
  cameraTarget: { x: number; y: number; z: number };
  cameraFov: number;
  cameraRoll: number; // radians — gentle Dutch tilt on Cobra tension & leap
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
  // Piecewise smooth velocity profile across the 50s act
  const speedAt = (u: number): number => {
    if (u < 7.0) return 0.14;
    if (u < 19.0) return lerpNum(0.14, 1.15, smoothstepNum(7.0, 9.5, u));
    if (u < 24.5) return lerpNum(1.15, 2.05, smoothstepNum(19.0, 21.0, u));
    if (u < 30.0) return lerpNum(2.05, 0.55, smoothstepNum(24.5, 28.0, u));
    if (u < 33.4) return lerpNum(0.55, 0.18, smoothstepNum(30.0, 32.0, u));
    if (u < 36.2) {
      // Subtle slow-motion hang feel near leap apex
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

  // Beat title & index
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

  // Human choreography (open airy contrapposto A-stance at rest, lively walk/run/jump across story)
  let hAction: ActionMode = 'idle';
  let hExpr: ExpressionId = 'neutral';
  let hLip = false;
  let hX = 0;
  let hJumpU: number | null = null;
  const hYOff = 0;

  if (t < 8.5) {
    hAction = 'idle';
    hExpr = t < 3.0 ? 'neutral' : t < 6.2 ? 'curious' : 'laugh';
  } else if (t < 19.0) {
    hAction = 'walk';
    hExpr = t > 13.5 && t < 17.5 ? 'laugh' : 'curious';
    hX = lerpNum(0, -0.35, smoothstepNum(9.0, 12.0, t));
  } else if (t < 24.5) {
    hAction = 'run';
    hExpr = 'sprint';
    hX = lerpNum(-0.35, 0.15, smoothstepNum(19.0, 23.0, t));
  } else if (t < 30.0) {
    hAction = 'walk';
    hExpr = t > 25.5 && t < 28.5 ? 'viseme_ah' : 'laugh';
    hLip = t > 25.0 && t < 29.2;
    hX = lerpNum(0.15, -0.1, smoothstepNum(24.5, 29.0, t));
  } else if (t < 33.4) {
    hAction = 'idle';
    hExpr = t < 31.8 ? 'curious' : 'shout';
    hX = lerpNum(-0.1, -0.48, smoothstepNum(30.0, 32.0, t));
  } else if (t < 36.2) {
    hAction = 'jump';
    // Gentle dreamy hang curve stretching time softly near apex
    const rawU = clampNum((t - 33.4) / 2.8, 0, 0.999);
    const hangWarped = rawU + Math.sin(rawU * Math.PI * 2) * -0.045;
    hJumpU = clampNum(hangWarped, 0, 0.999);
    const j = evaluateFivePhaseJump(hJumpU, 0.68);
    hExpr = j.autoExpression;
    hX = lerpNum(-0.48, 0.05, smoothstepNum(33.4, 36.2, t));
  } else if (t < 42.5) {
    hAction = 'walk';
    hExpr = 'laugh';
    hX = lerpNum(0.05, -0.25, smoothstepNum(36.2, 41.0, t));
  } else {
    hAction = 'idle';
    hExpr = t > 44.5 ? 'laugh' : 'neutral';
    hX = -0.25;
  }

  // Bird encounter (Beat 2 -> returns high-right in Beat 5)
  const bEnter = smoothstepNum(9.0, 12.2, t);
  const bExit = smoothstepNum(18.5, 21.8, t);
  const bReturn = smoothstepNum(41.5, 44.8, t);
  const birdVis = t >= 8.8 && (t <= 22.0 || t >= 41.2);
  let birdX = 4.6;
  let birdY = 0.0;
  let birdAction: ActionMode = 'run';
  let birdExpr: ExpressionId = 'neutral';
  if (t < 22.0) {
    birdX = lerpNum(4.6, 1.55, bEnter) + bExit * 3.8;
    birdY = lerpNum(1.25, 0.12, bEnter) + bExit * 1.4;
    birdAction = t > 12.5 && t < 18.2 ? 'walk' : 'run';
    birdExpr = t > 13.0 && t < 17.5 ? 'laugh' : 'curious';
  } else {
    birdX = lerpNum(4.2, 1.75, bReturn);
    birdY = lerpNum(1.4, 0.85, bReturn);
    birdAction = 'idle';
    birdExpr = 'laugh';
  }

  // Dog encounter (Beat 3 -> stays fondly left in Beats 4 & 5)
  const dEnter = smoothstepNum(18.8, 22.4, t);
  const dSettle = smoothstepNum(40.0, 44.0, t);
  const dogVis = t >= 18.6;
  const dogX = lerpNum(-4.8, -1.78, dEnter) + lerpNum(0, -0.35, dSettle);
  const dogAction: ActionMode =
    t < 22.5 ? 'run' : t < 29.8 ? 'walk' : t > 33.4 && t < 35.8 ? 'jump' : t > 42.0 ? 'idle' : 'walk';
  const dogExpr: ExpressionId = t > 24.5 && t < 29.2 ? 'laugh' : t > 31.2 && t < 33.5 ? 'shout' : 'neutral';

  // Cobra encounter (Beat 4 -> eases off in Beat 5)
  const cEnter = smoothstepNum(29.8, 32.8, t);
  const cExit = smoothstepNum(39.4, 43.2, t);
  const cobraVis = t >= 29.5 && t <= 43.5;
  const cobraX = lerpNum(4.9, 1.85, cEnter) + cExit * 3.6;
  const cobraAction: ActionMode =
    t < 32.4 ? 'walk' : t < 35.8 ? 'run' : t < 39.2 ? 'walk' : 'idle';
  const cobraExpr: ExpressionId = t < 35.5 ? 'shout' : 'curious';

  // Tortoise finale (Beat 5)
  const tEnter = smoothstepNum(40.2, 45.4, t);
  const tortoiseVis = t >= 40.0;
  const tortoiseX = lerpNum(4.4, 1.55, tEnter);
  const tortoiseAction: ActionMode = t < 45.8 ? 'walk' : 'idle';

  // Mutual eye-line targets so actors genuinely look at each other during encounters
  const humanHeadY = hJumpU !== null ? 1.56 + evaluateFivePhaseJump(hJumpU, 0.68).yOffset : 1.56;
  const humanEyePos = { x: hX, y: humanHeadY };
  const birdEyePos = { x: birdX, y: birdY + 1.02 };
  const dogEyePos = { x: dogX, y: 0.72 };
  const cobraEyePos = { x: cobraX, y: 1.05 };
  const tortoiseEyePos = { x: tortoiseX + 0.45, y: 0.36 };

  let humanLook: { x: number; y: number } | null = null;
  if (beatIndex === 2 && birdVis) {
    humanLook = birdEyePos;
  } else if (beatIndex === 3 && dogVis) {
    humanLook = dogEyePos;
  } else if (beatIndex === 4 && cobraVis) {
    humanLook = cobraEyePos;
  } else if (beatIndex === 5 && tortoiseVis) {
    humanLook = t > 46.5 ? { x: 0, y: 1.55 } : tortoiseEyePos;
  }

  // Creative 30%-50% Exploded Z breathing focus curve synchronized to story beats
  let explodePulse = 0.355 + 0.045 * Math.sin(t * 1.9);
  if (beatIndex === 2) {
    explodePulse = 0.395 + 0.075 * Math.sin(t * 3.1);
  } else if (beatIndex === 3) {
    explodePulse = 0.41 + 0.08 * Math.sin(t * 4.2);
  } else if (beatIndex === 4) {
    const leapBoost = hJumpU !== null ? Math.sin(hJumpU * Math.PI) * 0.09 : 0;
    explodePulse = 0.395 + leapBoost + 0.03 * Math.sin(t * 4.8);
  } else if (beatIndex === 5) {
    explodePulse = 0.34 + 0.04 * Math.sin(t * 1.6);
  }
  explodePulse = clampNum(explodePulse, 0.30, 0.50);

  // Cinematic camera choreography with shot language, Dutch roll, and damped landing recoil
  const breatheX = Math.sin(t * 0.62) * 0.14;
  const breatheY = Math.sin(t * 0.85) * 0.06;
  const walkBob =
    hAction === 'run'
      ? Math.abs(Math.sin(t * 7.8)) * 0.042
      : hAction === 'walk'
      ? Math.abs(Math.sin(t * 5.2)) * 0.022
      : 0;
  const landingRecoil = evaluateLandingRecoil(hJumpU);

  let camZ = 9.0;
  let camY = 1.10;
  let camX = 0.0;
  let tgtY = 0.90;
  let tgtX = 0.0;
  let fov = 26.0;
  let roll = 0.0;

  if (t < 9.0) {
    // Beat 1: Gentle crane-down establishing reveal onto open standing Human
    const k = smoothstepNum(0.0, 9.0, t);
    camZ = lerpNum(10.0, 8.2, k);
    camY = lerpNum(1.72, 1.04, smoothstepNum(0.0, 6.2, t));
    camX = lerpNum(-0.45, 0.22, k);
    tgtY = lerpNum(1.12, 0.92, smoothstepNum(0.0, 6.2, t));
    fov = lerpNum(28.0, 25.5, k);
  } else if (t < 19.0) {
    // Beat 2: Smooth dolly two-shot framing Human + Bird
    const k = smoothstepNum(9.0, 14.0, t);
    camZ = lerpNum(8.2, 9.5, k);
    camX = lerpNum(0.22, 0.78, k);
    tgtX = lerpNum(0.0, 0.45, k);
    camY = 1.14;
    fov = 26.0;
  } else if (t < 30.0) {
    // Beat 3: Playful low-to-mid tracking dolly two-shot with Dog
    const k = smoothstepNum(19.0, 24.0, t);
    camZ = lerpNum(9.5, 10.6, k);
    camX = lerpNum(0.78, -0.58, k);
    tgtX = lerpNum(0.45, -0.50, k);
    camY = 1.04;
    fov = lerpNum(26.0, 27.6, smoothstepNum(19.0, 22.0, t));
    roll = Math.sin(t * 1.1) * 0.008;
  } else if (t < 40.0) {
    // Beat 4: Anticipatory pull-back + subtle Dutch tilt for Cobra, then soaring leap tracking!
    const k = smoothstepNum(30.0, 33.4, t);
    const jumpArc = hJumpU !== null ? Math.sin(hJumpU * Math.PI) : 0;
    const tension = smoothstepNum(30.2, 32.8, t) * (1.0 - smoothstepNum(33.4, 34.8, t));
    camZ = lerpNum(10.6, 11.4, k) - jumpArc * 0.55 + tension * 0.45;
    camX = lerpNum(-0.58, 0.44, k);
    tgtX = lerpNum(-0.50, 0.38, k);
    camY = 1.10 + jumpArc * 0.38;
    tgtY = 0.88 + jumpArc * 0.30;
    fov = 27.5 + jumpArc * 2.8 - tension * 1.2;
    roll = tension * -0.032 + jumpArc * 0.018; // ~-1.8 deg Dutch tilt on Cobra stare-down
  } else {
    // Beat 5: Serene ensemble wide pullback under twilight sky
    const k = smoothstepNum(40.0, 48.0, t);
    camZ = lerpNum(11.4, 12.8, k);
    camX = lerpNum(0.44, 0.0, k);
    tgtX = lerpNum(0.38, 0.0, k);
    camY = lerpNum(1.12, 1.38, k);
    tgtY = lerpNum(0.88, 0.84, k);
    fov = lerpNum(27.5, 28.5, k);
  }

  // Deterministic particle cues (soft dust puffs, laugh petals, bird sparkles)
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
    particleCues.push({ kind: 'sparkle', x: birdX, y: birdY + 0.72, z: -0.22, intensity: 0.75 });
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
      yOffset: hYOff,
      z: 0.12,
      action: hAction,
      expression: hExpr,
      lipSync: hLip,
      scale: 1.0,
      lookTarget: humanLook,
    },
    humanJumpU: hJumpU,
    bird: {
      visible: birdVis,
      x: birdX,
      yOffset: birdY,
      z: -0.25,
      action: birdAction,
      expression: birdExpr,
      lipSync: false,
      scale: 0.84,
      lookTarget: humanEyePos,
    },
    dog: {
      visible: dogVis,
      x: dogX,
      yOffset: 0,
      z: -0.15,
      action: dogAction,
      expression: dogExpr,
      lipSync: false,
      scale: 0.96,
      lookTarget: cobraVis && t > 30.8 && t < 35.5 ? cobraEyePos : humanEyePos,
    },
    cobra: {
      visible: cobraVis,
      x: cobraX,
      yOffset: 0,
      z: -0.08,
      action: cobraAction,
      expression: cobraExpr,
      lipSync: false,
      scale: 0.94,
      lookTarget: humanEyePos,
    },
    tortoise: {
      visible: tortoiseVis,
      x: tortoiseX,
      yOffset: 0,
      z: 0.28,
      action: tortoiseAction,
      expression: 'neutral',
      lipSync: false,
      scale: 0.90,
      lookTarget: humanEyePos,
    },
  };
}
