/**
 * Pure deterministic 50-second multi-actor storyboard ("A Walk Through the Rainbow Clearing").
 * 1,200 frames at native 24fps — zero Three.js or DOM imports so unit tests verify every beat.
 */
import {
  type ActionMode,
  type ExpressionId,
  clampNum,
  evaluateFivePhaseJump,
  lerpNum,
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
    if (u < 36.2) return 1.12; // joyful forward leap across clearing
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

  // Human choreography (strictly crisp open A-stance at rest, lively walk/run/jump across story)
  let hAction: ActionMode = 'idle';
  let hExpr: ExpressionId = 'neutral';
  let hLip = false;
  let hX = 0;
  let hJumpU: number | null = null;
  let hYOff = 0;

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
    hX = lerpNum(-0.1, -0.45, smoothstepNum(30.0, 32.0, t));
  } else if (t < 36.2) {
    hAction = 'jump';
    hJumpU = clampNum((t - 33.4) / 2.8, 0, 0.999);
    const j = evaluateFivePhaseJump(hJumpU, 0.68);
    hExpr = j.autoExpression;
    hX = lerpNum(-0.45, 0.05, smoothstepNum(33.4, 36.2, t));
    hYOff = 0; // Handled directly by PaperHumanRig 5-phase jump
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
  let birdVis = t >= 8.8 && (t <= 22.0 || t >= 41.2);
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

  // Creative 30%-50% Exploded Z breathing focus curve synchronized to story beats
  let explodePulse = 0.36 + 0.05 * Math.sin(t * 1.9);
  if (beatIndex === 2) {
    explodePulse = 0.40 + 0.08 * Math.sin(t * 3.1);
  } else if (beatIndex === 3) {
    explodePulse = 0.41 + 0.085 * Math.sin(t * 4.2);
  } else if (beatIndex === 4) {
    const leapBoost = hJumpU !== null ? Math.sin(hJumpU * Math.PI) * 0.09 : 0;
    explodePulse = 0.40 + leapBoost + 0.03 * Math.sin(t * 4.8);
  } else if (beatIndex === 5) {
    explodePulse = 0.34 + 0.04 * Math.sin(t * 1.6);
  }
  explodePulse = clampNum(explodePulse, 0.30, 0.50);

  // Cinematic gentle camera work across the 50-second journey
  const breatheX = Math.sin(t * 0.62) * 0.16;
  const breatheY = Math.sin(t * 0.85) * 0.07;
  let camZ = 9.0;
  let camY = 1.10;
  let camX = 0.0;
  let tgtY = 0.90;
  let tgtX = 0.0;
  let fov = 26.0;

  if (t < 9.0) {
    const k = smoothstepNum(0.0, 9.0, t);
    camZ = lerpNum(9.4, 8.2, k);
    camY = lerpNum(1.22, 1.05, k);
    camX = lerpNum(-0.35, 0.25, k);
    tgtY = lerpNum(0.98, 0.90, k);
  } else if (t < 19.0) {
    const k = smoothstepNum(9.0, 14.0, t);
    camZ = lerpNum(8.2, 9.4, k);
    camX = lerpNum(0.25, 0.85, k);
    tgtX = lerpNum(0.0, 0.48, k);
    camY = 1.12;
  } else if (t < 30.0) {
    const k = smoothstepNum(19.0, 24.0, t);
    camZ = lerpNum(9.4, 10.6, k);
    camX = lerpNum(0.85, -0.55, k);
    tgtX = lerpNum(0.48, -0.52, k);
    camY = 1.08;
    fov = lerpNum(26.0, 27.5, smoothstepNum(19.0, 22.0, t));
  } else if (t < 40.0) {
    const k = smoothstepNum(30.0, 33.4, t);
    const jumpArc = hJumpU !== null ? Math.sin(hJumpU * Math.PI) : 0;
    camZ = lerpNum(10.6, 11.4, k) - jumpArc * 0.4;
    camX = lerpNum(-0.55, 0.45, k);
    tgtX = lerpNum(-0.52, 0.42, k);
    camY = 1.10 + jumpArc * 0.36;
    tgtY = 0.88 + jumpArc * 0.28;
    fov = 27.5 + jumpArc * 2.2;
  } else {
    const k = smoothstepNum(40.0, 48.0, t);
    camZ = lerpNum(11.4, 12.6, k);
    camX = lerpNum(0.45, 0.0, k);
    tgtX = lerpNum(0.42, 0.0, k);
    camY = lerpNum(1.12, 1.32, k);
    tgtY = lerpNum(0.88, 0.82, k);
    fov = lerpNum(27.5, 28.0, k);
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
    cameraPos: { x: camX + breatheX, y: camY + breatheY, z: camZ },
    cameraTarget: { x: tgtX, y: tgtY, z: 0 },
    cameraFov: fov,
    human: {
      visible: true,
      x: hX,
      yOffset: hYOff,
      z: 0.12,
      action: hAction,
      expression: hExpr,
      lipSync: hLip,
      scale: 1.0,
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
    },
  };
}
