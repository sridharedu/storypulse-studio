import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTOR_BLUEPRINTS,
  HUMAN_CANON_DOT_COUNT,
  DOG_CANON_DOT_COUNT,
  BIRD_CANON_DOT_COUNT,
  COBRA_CANON_DOT_COUNT,
  TORTOISE_CANON_DOT_COUNT,
  HUMAN_STANDING_HIP_Y,
  PARALLAX_SPEEDS,
  computeDepthAttenuation,
  computeEyeLineGaze,
  computeOutwardArmOffset,
  computeRingZOffset,
  constrainArmArc,
  evaluateBreathExpansion,
  evaluateCascadedExplodePulse,
  evaluateDeterministicBlink,
  evaluateExplodePulse,
  evaluateFigure8FootArc,
  evaluateFivePhaseJump,
  evaluateHeadLagTime,
  evaluateLandingRecoil,
  evaluateLipSyncViseme,
  evaluateStackFanYaw,
  sampleJourneyMood,
  sampleSyntheticSpeechRms,
} from './paperKinematics';
import {
  STAGE_LANES,
  clampToSkyLane,
  enforceGroundSeparation,
  measureMinGroundGap,
} from './StageChoreographer';
import { JOURNEY_DURATION_SEC, JOURNEY_TOTAL_FRAMES, sampleJourneyAct } from './journeyAct';

test('canon dot counts match Tactile Rainbow Paper Layers v2.0 bible', () => {
  assert.equal(ACTOR_BLUEPRINTS.human.dotCount, HUMAN_CANON_DOT_COUNT);
  assert.equal(HUMAN_CANON_DOT_COUNT, 13);
  assert.equal(BIRD_CANON_DOT_COUNT, 12);
  assert.equal(DOG_CANON_DOT_COUNT, 16);
  assert.equal(COBRA_CANON_DOT_COUNT, 15);
  assert.equal(TORTOISE_CANON_DOT_COUNT, 13);
});

test('5-phase ballistic jump executes -35% crouch, +1.8x apex bloom, descent tighten, and 20% landing squash', () => {
  const peak = HUMAN_STANDING_HIP_Y * 1.8; // +1.62u
  const crouch = evaluateFivePhaseJump(0.20, peak);
  const launch = evaluateFivePhaseJump(0.28, peak);
  const apex = evaluateFivePhaseJump(0.50, peak);
  const descent = evaluateFivePhaseJump(0.81, peak);
  const land = evaluateFivePhaseJump(0.88, peak);

  assert.equal(crouch.phase, 1);
  assert.equal(crouch.yOffset, 0, 'feet stay planted on ground during anticipation crouch');
  assert.ok(crouch.verticalStretch <= 0.68, `anticipation should compress ~35% (verticalStretch ~0.65), got ${crouch.verticalStretch}`);
  assert.ok(crouch.headScaleX > 1.04 && crouch.headScaleY < 0.94, 'crouch should squash head');
  assert.ok(crouch.shadowScale > 1.08, 'crouch shadow should widen');

  assert.equal(launch.phase, 2);
  assert.ok(launch.verticalStretch > 1.05, 'launch should stretch vertically');
  assert.ok(launch.headScaleY > 1.04, 'launch should stretch head vertically');

  assert.equal(apex.phase, 3);
  assert.ok(Math.abs(apex.yOffset - peak) < 0.05, `apex height should reach +1.8x hip (${peak}), got ${apex.yOffset}`);
  assert.ok(apex.kneeTuck > 0.85, 'apex should tuck knees high');
  assert.ok(apex.jumpExplode >= 0.35 && apex.jumpExplode <= 0.46, `apex Z-bloom should be 35-45%, got ${apex.jumpExplode}`);
  assert.ok(Math.abs(apex.shadowScale - 0.35) < 0.03, 'apex shadow should shrink to 35%');
  assert.equal(apex.autoExpression, 'laugh');

  assert.equal(descent.phase, 4);
  assert.ok(descent.gazeY < -0.5, 'descent gaze should track downward');
  assert.ok(descent.jumpExplode <= 0.08, `descent should tighten Z-rings toward 5%, got ${descent.jumpExplode}`);

  assert.equal(land.phase, 5);
  assert.ok(land.verticalStretch < 0.92, 'landing should compress vertically');
  assert.equal(land.autoExpression, 'blink');
});

test('figure-8 foot gait lifts cleanly on swing and clamps pitch within ±18°', () => {
  const stance = evaluateFigure8FootArc(Math.PI * 0.5, 0.42, 0.22);
  const swing = evaluateFigure8FootArc(Math.PI * 1.5, 0.42, 0.22);
  assert.ok(stance.y <= 0.02, 'stance foot should stay grounded');
  assert.ok(swing.y > 0.16, 'swing foot should lift along figure-8 arc');
  assert.ok(Math.abs(stance.pitch) <= 0.32 && Math.abs(swing.pitch) <= 0.32, 'foot pitch must stay <= ±18 deg');
});

test('far-side depth attenuation hits crisp 18% darkening band', () => {
  const near = computeDepthAttenuation(0.2, 0.35, 0.18);
  const far = computeDepthAttenuation(-0.5, 0.35, 0.18);
  assert.equal(near, 1.0);
  assert.ok(far >= 0.81 && far <= 0.83, `expected ~0.82 far dimming, got ${far}`);
});

test('deterministic 3-frame blink is stateless and repeatable for identical time t', () => {
  const a = evaluateDeterministicBlink(3.12, 17);
  const b = evaluateDeterministicBlink(3.12, 17);
  assert.equal(a, b);
  assert.ok(a >= 0 && a <= 1);
});

test('head follow-through lag is exactly 2 frames at 24fps', () => {
  const lagged = evaluateHeadLagTime(1.0, 24);
  assert.ok(Math.abs(lagged - (1.0 - 2 / 24)) < 1e-6);
  assert.equal(evaluateHeadLagTime(0.02, 24), 0);
});

test('breathing expands shoulders 0%..2.5% and RMS viseme mapping covers 4 crisp states (closed, o, e, ah)', () => {
  assert.ok(evaluateBreathExpansion(0) >= 0 && evaluateBreathExpansion(0) <= 0.03);
  assert.ok(Math.abs(evaluateBreathExpansion(0.75) - 0.025) < 0.001);
  assert.equal(evaluateLipSyncViseme(0.05), 'closed');
  assert.equal(evaluateLipSyncViseme(0.22), 'o');
  assert.equal(evaluateLipSyncViseme(0.42), 'e');
  assert.equal(evaluateLipSyncViseme(0.68), 'ah');
  assert.equal(evaluateLipSyncViseme(0.92), 'ah');
  assert.ok(sampleSyntheticSpeechRms(0.5) > 0.10);
});

test('ring Z-offset smoothly expands when explodedAmount increases', () => {
  const closed = computeRingZOffset(3, 0.042, 0);
  const exploded = computeRingZOffset(3, 0.042, 1);
  assert.ok(exploded > closed * 3.5, 'exploded stack should clearly separate layers along Z');
});

test('outward arm clearance and arc constraint keep limbs clear of torso', () => {
  const leftWorldPos = computeOutwardArmOffset(0.18, 0.0, 0.34, 0.05);
  const rightWorldPos = computeOutwardArmOffset(-0.18, 0.0, 0.34, 0.05);
  assert.ok(leftWorldPos >= 0.34, `expected >= 0.34, got ${leftWorldPos}`);
  assert.ok(rightWorldPos <= -0.34, `expected <= -0.34, got ${rightWorldPos}`);

  const arcL = constrainArmArc(0.24, 1.40, 0.12, 1.15, 0.24, 0.34, 0.0, 0.30, 1);
  const arcR = constrainArmArc(-0.24, 1.40, -0.12, 1.15, 0.24, 0.34, 0.0, 0.30, -1);
  assert.ok(arcL.x >= 0.30, `left arc must clear torso: ${arcL.x}`);
  assert.ok(arcR.x <= -0.30, `right arc must clear torso: ${arcR.x}`);
});

test('creative Exploded Z pulse & cascaded accordion ripple stay inside 30%-50% band', () => {
  for (const action of ['idle', 'walk', 'run', 'jump'] as const) {
    for (const expr of ['neutral', 'laugh', 'shout', 'curious'] as const) {
      for (let i = 0; i < 20; i++) {
        const p = evaluateExplodePulse(i * 0.27, action, expr, true, null);
        assert.ok(p >= 0.30 && p <= 0.50, `pulse out of [0.30,0.50]: ${p}`);
        const c = evaluateCascadedExplodePulse(p, i * 0.27, i % 13, 13, true, null);
        assert.ok(c >= 0.30 && c <= 0.50, `cascaded pulse out of [0.30,0.50]: ${c}`);
      }
    }
  }
  assert.equal(evaluateExplodePulse(1.0, 'walk', 'laugh', false, null), 0);
  assert.equal(evaluateCascadedExplodePulse(0.4, 1.0, 3, 13, true, 0.85), 0.85);
  assert.ok(evaluateStackFanYaw(0.4) < evaluateStackFanYaw(1.0));
});

test('eye-line gaze tracks target direction and landing recoil triggers softly', () => {
  const lookRight = computeEyeLineGaze(0, 1.5, 2.0, 1.5);
  const lookLeft = computeEyeLineGaze(0, 1.5, -2.0, 1.5);
  assert.ok(lookRight.x > 0.4);
  assert.ok(lookLeft.x < -0.4);
  assert.equal(evaluateLandingRecoil(0.5), 0);
  assert.ok(Math.abs(evaluateLandingRecoil(0.86)) > 0.01);
});

test('mood curve preserves calibrated dark studio contrast and twilight fireflies', () => {
  const beat1 = sampleJourneyMood(1.0);
  const beat3 = sampleJourneyMood(22.0);
  const beat4 = sampleJourneyMood(33.5);
  const finale = sampleJourneyMood(48.0);
  assert.ok(beat1.keyIntensity <= 1.25 && beat3.keyIntensity <= 1.25, 'key light must never overexpose cardstock');
  assert.ok(beat4.fireflyGlow > beat1.fireflyGlow);
  assert.ok(finale.fireflyGlow > 0.9);
});

test('5-layer parallax speeds ascend monotonically from L0 to L4', () => {
  assert.ok(PARALLAX_SPEEDS.L0 < PARALLAX_SPEEDS.L1);
  assert.ok(PARALLAX_SPEEDS.L1 < PARALLAX_SPEEDS.L2);
  assert.ok(PARALLAX_SPEEDS.L2 < PARALLAX_SPEEDS.L3);
  assert.ok(PARALLAX_SPEEDS.L3 < PARALLAX_SPEEDS.L4);
});

test('StageChoreographer guarantees >= 2.2u ground separation and upper sky lane clamping', () => {
  const sep = enforceGroundSeparation([
    { id: 'dog', visible: true, x: -0.4 },
    { id: 'human', visible: true, x: 0.0, pinned: true },
    { id: 'cobra', visible: true, x: 0.8 },
  ]);
  const gap = measureMinGroundGap([
    { id: 'dog', visible: true, x: sep.dog },
    { id: 'human', visible: true, x: sep.human },
    { id: 'cobra', visible: true, x: sep.cobra },
  ]);
  assert.ok(gap >= STAGE_LANES.MIN_GROUND_SEPARATION_X - 1e-6, `expected >= 2.2u gap, got ${gap}`);
  assert.equal(clampToSkyLane(0.85), STAGE_LANES.SKY_MIN_Y);
  assert.equal(clampToSkyLane(5.2), STAGE_LANES.SKY_MAX_Y);
});

test('50s Journey Act enforces zero collisions across all 1,200 frames at 24fps', () => {
  assert.equal(JOURNEY_TOTAL_FRAMES, 1200);
  assert.equal(JOURNEY_DURATION_SEC, 50.0);

  let worstGroundGap = Infinity;
  let minBirdSkyY = Infinity;
  let maxBirdSkyY = -Infinity;

  for (let f = 0; f < JOURNEY_TOTAL_FRAMES; f++) {
    const t = f / 24;
    const st = sampleJourneyAct(t);

    const gap = measureMinGroundGap([
      { id: 'dog', visible: st.dog.visible, x: st.dog.x },
      { id: 'human', visible: st.human.visible, x: st.human.x },
      { id: 'cobra', visible: st.cobra.visible, x: st.cobra.x },
      { id: 'tortoise', visible: st.tortoise.visible, x: st.tortoise.x },
    ]);
    if (gap < worstGroundGap) worstGroundGap = gap;

    assert.ok(
      gap >= STAGE_LANES.MIN_GROUND_SEPARATION_X - 1e-4,
      `ground collision at frame ${f} (t=${t.toFixed(2)}s): min gap = ${gap.toFixed(3)}u`
    );

    if (st.bird.visible) {
      minBirdSkyY = Math.min(minBirdSkyY, st.bird.yOffset);
      maxBirdSkyY = Math.max(maxBirdSkyY, st.bird.yOffset);
      assert.ok(
        st.bird.yOffset >= STAGE_LANES.SKY_MIN_Y - 1e-4 && st.bird.yOffset <= STAGE_LANES.SKY_MAX_Y + 1e-4,
        `Bird dropped out of sky lane at frame ${f} (t=${t.toFixed(2)}s): y=${st.bird.yOffset}`
      );
    }
  }

  assert.ok(worstGroundGap >= 2.199, `worst ground gap ${worstGroundGap} must be >= 2.2u`);
  assert.ok(minBirdSkyY >= 2.6 && maxBirdSkyY <= 3.8, `Bird sky lane [${minBirdSkyY}, ${maxBirdSkyY}] out of bounds`);

  const b1 = sampleJourneyAct(2.0);
  const b2 = sampleJourneyAct(14.0);
  const b3 = sampleJourneyAct(25.0);
  const cobraStare = sampleJourneyAct(32.5);
  const b4 = sampleJourneyAct(34.8);
  const b5 = sampleJourneyAct(46.0);
  const end = sampleJourneyAct(50.0);

  assert.equal(b1.beatIndex, 1);
  assert.equal(b2.beatIndex, 2);
  assert.equal(b2.bird.visible, true);
  assert.ok(b2.human.lookTarget !== null);
  assert.equal(b3.beatIndex, 3);
  assert.equal(b3.dog.visible, true);
  assert.ok(b3.human.lookTarget !== null);
  assert.ok(cobraStare.cameraRoll < -0.01);
  assert.equal(b4.beatIndex, 4);
  assert.equal(b4.cobra.visible, true);
  assert.equal(b4.human.action, 'jump');
  assert.ok(b4.particleCues.length > 0);
  assert.equal(b5.beatIndex, 5);
  assert.equal(b5.tortoise.visible, true);
  assert.ok(b5.mood.fireflyGlow > 0.85);
  assert.ok(end.scrollX > b1.scrollX);
  assert.ok(end.fadeOut > 0.95);
});
