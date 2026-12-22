import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTOR_BLUEPRINTS,
  HUMAN_CANON_DOT_COUNT,
  DOG_CANON_DOT_COUNT,
  BIRD_CANON_DOT_COUNT,
  TORTOISE_CANON_DOT_COUNT,
  computeDepthAttenuation,
  computeRingZOffset,
  evaluateBreathExpansion,
  evaluateDeterministicBlink,
  evaluateFivePhaseJump,
  evaluateHeadLagTime,
  evaluateLipSyncViseme,
  sampleSyntheticSpeechRms,
} from './paperKinematics';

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
