import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTOR_BLUEPRINTS,
  HUMAN_CANON_DOT_COUNT,
  DOG_CANON_DOT_COUNT,
  BIRD_CANON_DOT_COUNT,
  PARALLAX_SPEEDS,
  TORTOISE_CANON_DOT_COUNT,
  computeDepthAttenuation,
  computeEyeLineGaze,
  computeOutwardArmOffset,
  computeRingZOffset,
  constrainArmArc,
  evaluateBreathExpansion,
  evaluateCascadedExplodePulse,
  evaluateDeterministicBlink,
  evaluateExplodePulse,
  evaluateFivePhaseJump,
  evaluateHeadLagTime,
  evaluateLandingRecoil,
  evaluateLipSyncViseme,
  evaluateStackFanYaw,
  sampleJourneyMood,
  sampleSyntheticSpeechRms,
} from './paperKinematics';
import { JOURNEY_DURATION_SEC, JOURNEY_TOTAL_FRAMES, sampleJourneyAct } from './journeyAct';

test('canon dot counts match Rainbow Paper Layers reference bible', () => {
  assert.equal(ACTOR_BLUEPRINTS.human.dotCount, HUMAN_CANON_DOT_COUNT);
  assert.equal(HUMAN_CANON_DOT_COUNT, 13);
  assert.equal(BIRD_CANON_DOT_COUNT, 12);
  assert.equal(DOG_CANON_DOT_COUNT, 16);
  assert.equal(TORTOISE_CANON_DOT_COUNT, 13);
});

test('5-phase jump executes anticipation crouch, apex shrink, and landing compression', () => {
  const crouch = evaluateFivePhaseJump(0.12, 1.0);
  const launch = evaluateFivePhaseJump(0.28, 1.0);
  const apex = evaluateFivePhaseJump(0.50, 1.0);
  const descent = evaluateFivePhaseJump(0.75, 1.0);
  const land = evaluateFivePhaseJump(0.88, 1.0);

  assert.equal(crouch.phase, 1);
  assert.ok(crouch.yOffset < 0, 'anticipation should crouch below ground');
  assert.ok(crouch.shadowScale > 1.0, 'crouch shadow should widen');

  assert.equal(launch.phase, 2);
  assert.ok(launch.verticalStretch > 1.0, 'launch should stretch vertically');

  assert.equal(apex.phase, 3);
  assert.ok(Math.abs(apex.yOffset - 1.0) < 0.02, 'apex height should match peak');
  assert.ok(Math.abs(apex.shadowScale - 0.35) < 0.02, 'apex shadow should shrink to 35%');
  assert.equal(apex.autoExpression, 'laugh');

  assert.equal(descent.phase, 4);
  assert.ok(descent.gazeY < 0, 'descent gaze should track downward');

  assert.equal(land.phase, 5);
  assert.ok(land.verticalStretch < 1.0, 'landing should compress vertically');
  assert.equal(land.autoExpression, 'blink');
});

test('far-side depth attenuation stays within 12-18% darkening band', () => {
  const near = computeDepthAttenuation(0.2, 0.35, 0.16);
  const far = computeDepthAttenuation(-0.5, 0.35, 0.16);
  assert.equal(near, 1.0);
  assert.ok(far >= 0.82 && far <= 0.88, `expected far dimming in [0.82, 0.88], got ${far}`);
});

test('deterministic blink is stateless and repeatable for identical time t', () => {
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

test('breathing expands shoulders 0%..2.5% and viseme mapping covers 4 states', () => {
  assert.ok(evaluateBreathExpansion(0) >= 0 && evaluateBreathExpansion(0) <= 0.03);
  assert.ok(Math.abs(evaluateBreathExpansion(0.75) - 0.025) < 0.001);
  assert.equal(evaluateLipSyncViseme(0.05), 'closed');
  assert.equal(evaluateLipSyncViseme(0.25), 'o');
  assert.equal(evaluateLipSyncViseme(0.55), 'ah');
  assert.equal(evaluateLipSyncViseme(0.92), 'shout');
  assert.ok(sampleSyntheticSpeechRms(0.5) > 0.12);
});

test('ring Z-offset smoothly expands when explodedAmount increases', () => {
  const closed = computeRingZOffset(3, 0.012, 0);
  const exploded = computeRingZOffset(3, 0.012, 1);
  assert.ok(exploded > closed * 8, 'exploded stack should clearly separate layers along Z');
});

test('outward arm clearance and arc constraint keep limbs clear of torso', () => {
  const leftWorldPos = computeOutwardArmOffset(0.18, 0.0, 0.44, 0.05);
  const rightWorldPos = computeOutwardArmOffset(-0.18, 0.0, 0.44, 0.05);
  assert.ok(leftWorldPos >= 0.44, `expected >= 0.44, got ${leftWorldPos}`);
  assert.ok(rightWorldPos <= -0.44, `expected <= -0.44, got ${rightWorldPos}`);

  const arcL = constrainArmArc(0.295, 1.44, 0.12, 1.15, 0.24, 0.34, 0.0, 0.36, 1);
  const arcR = constrainArmArc(-0.295, 1.44, -0.12, 1.15, 0.24, 0.34, 0.0, 0.36, -1);
  assert.ok(arcL.x >= 0.36, `left arc must clear torso: ${arcL.x}`);
  assert.ok(arcR.x <= -0.36, `right arc must clear torso: ${arcR.x}`);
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

test('mood curve evolves smoothly from sunrise to twilight fireflies', () => {
  const sunrise = sampleJourneyMood(1.0);
  const meadow = sampleJourneyMood(18.0);
  const dusk = sampleJourneyMood(33.5);
  const twilight = sampleJourneyMood(48.0);
  assert.ok(sunrise.fireflyGlow < 0.2);
  assert.ok(meadow.keyIntensity >= sunrise.keyIntensity);
  assert.ok(dusk.fireflyGlow > meadow.fireflyGlow);
  assert.ok(twilight.fireflyGlow > 0.9);
});

test('5-layer parallax speeds ascend monotonically from L0 to L4', () => {
  assert.ok(PARALLAX_SPEEDS.L0 < PARALLAX_SPEEDS.L1);
  assert.ok(PARALLAX_SPEEDS.L1 < PARALLAX_SPEEDS.L2);
  assert.ok(PARALLAX_SPEEDS.L2 < PARALLAX_SPEEDS.L3);
  assert.ok(PARALLAX_SPEEDS.L3 < PARALLAX_SPEEDS.L4);
});

test('50s Journey Act samples all 5 beats with eye-lines, Dutch roll, and particles', () => {
  assert.equal(JOURNEY_TOTAL_FRAMES, 1200);
  assert.equal(JOURNEY_DURATION_SEC, 50.0);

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
  assert.ok(b2.human.lookTarget !== null, 'human should look at Bird in Beat 2');
  assert.equal(b3.beatIndex, 3);
  assert.equal(b3.dog.visible, true);
  assert.ok(b3.human.lookTarget !== null, 'human should look at Dog in Beat 3');
  assert.ok(cobraStare.cameraRoll < -0.01, 'cobra stare-down uses subtle Dutch tilt');
  assert.equal(b4.beatIndex, 4);
  assert.equal(b4.cobra.visible, true);
  assert.equal(b4.human.action, 'jump');
  assert.ok(b4.particleCues.length > 0, 'leap emits particle cues');
  assert.equal(b5.beatIndex, 5);
  assert.equal(b5.tortoise.visible, true);
  assert.ok(b5.mood.fireflyGlow > 0.85, 'finale awakens glowing fireflies');
  assert.ok(end.scrollX > b1.scrollX, 'world must scroll forward across 50s act');
  assert.ok(end.fadeOut > 0.95, 'ending fades smoothly');
  assert.ok(b4.explodePulse >= 0.30 && b4.explodePulse <= 0.50);
});
