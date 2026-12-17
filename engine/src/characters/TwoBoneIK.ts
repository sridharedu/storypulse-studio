import * as THREE from 'three';

const _shoulderW = new THREE.Vector3();
const _elbowW = new THREE.Vector3();
const _handW = new THREE.Vector3();
const _dirToTarget = new THREE.Vector3();
const _bendAxis = new THREE.Vector3();
const _planeUp = new THREE.Vector3();
const _elbowDesiredW = new THREE.Vector3();
const _handDesiredW = new THREE.Vector3();
const _boneCurDirW = new THREE.Vector3();
const _boneGoalDirW = new THREE.Vector3();
const _parentQuatW = new THREE.Quaternion();
const _deltaQuatW = new THREE.Quaternion();
const _goalQuatW = new THREE.Quaternion();
const _goalQuatL = new THREE.Quaternion();

/**
 * Analytic 2-bone limb IK solver for (RightArm, RightForeArm, RightHand) with a
 * consistent elbow pole vector so aiming a flashlight never flips across joints.
 */
export class TwoBoneIK {
  /**
   * Solves upper-arm and fore-arm world orientations so `handBone` aims toward `targetWorld`.
   * Mutates `upperArm.quaternion` and `foreArm.quaternion` idempotently from current rest/animated pose.
   */
  static solveArmIK(
    upperArm: THREE.Object3D | undefined,
    foreArm: THREE.Object3D | undefined,
    handBone: THREE.Object3D | undefined,
    targetWorld: THREE.Vector3,
    blendWeight = 1.0,
    poleOffset: THREE.Vector3 = new THREE.Vector3(-0.35, -0.85, -0.35)
  ): void {
    if (!upperArm || !foreArm || !handBone || blendWeight <= 0.01) return;

    upperArm.updateWorldMatrix(true, true);
    upperArm.getWorldPosition(_shoulderW);
    foreArm.getWorldPosition(_elbowW);
    handBone.getWorldPosition(_handW);

    const len1 = Math.max(0.05, _shoulderW.distanceTo(_elbowW));
    const len2 = Math.max(0.05, _elbowW.distanceTo(_handW));

    _dirToTarget.copy(targetWorld).sub(_shoulderW);
    const rawDist = _dirToTarget.length();
    if (rawDist < 1e-4) return;
    _dirToTarget.divideScalar(rawDist);

    // Clamp target reach cleanly within [|len1 - len2| + eps, len1 + len2 - eps] to prevent NaN/flip
    const minReach = Math.abs(len1 - len2) + 0.025;
    const maxReach = len1 + len2 - 0.015;
    const d = Math.max(minReach, Math.min(maxReach, rawDist));

    // Law of cosines for interior shoulder angle
    const cosAlpha = Math.max(-1, Math.min(1, (len1 * len1 + d * d - len2 * len2) / (2 * len1 * d)));
    const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha));

    // Consistent elbow pole axis (cross forward direction with downward-back pole)
    _bendAxis.crossVectors(_dirToTarget, poleOffset);
    if (_bendAxis.lengthSq() < 1e-6) {
      _bendAxis.set(0, 0, 1);
    } else {
      _bendAxis.normalize();
    }
    _planeUp.crossVectors(_bendAxis, _dirToTarget).normalize();
    if (_planeUp.dot(poleOffset) < 0) {
      _planeUp.negate();
    }

    // Target elbow and hand positions in world space
    _elbowDesiredW
      .copy(_shoulderW)
      .addScaledVector(_dirToTarget, len1 * cosAlpha)
      .addScaledVector(_planeUp, len1 * sinAlpha);
    _handDesiredW.copy(_shoulderW).addScaledVector(_dirToTarget, d);

    const w = Math.max(0, Math.min(1, blendWeight));

    // 1. Align UpperArm toward _elbowDesiredW
    upperArm.getWorldPosition(_shoulderW);
    foreArm.getWorldPosition(_elbowW);
    _boneCurDirW.copy(_elbowW).sub(_shoulderW).normalize();
    _boneGoalDirW.copy(_elbowDesiredW).sub(_shoulderW).normalize();
    if (_boneCurDirW.lengthSq() > 0.5 && _boneGoalDirW.lengthSq() > 0.5) {
      _deltaQuatW.setFromUnitVectors(_boneCurDirW, _boneGoalDirW);
      upperArm.getWorldQuaternion(_goalQuatW);
      _goalQuatW.premultiply(_deltaQuatW);
      if (upperArm.parent) {
        upperArm.parent.getWorldQuaternion(_parentQuatW);
        _goalQuatL.copy(_parentQuatW).invert().multiply(_goalQuatW);
      } else {
        _goalQuatL.copy(_goalQuatW);
      }
      upperArm.quaternion.slerp(_goalQuatL, w);
      upperArm.updateWorldMatrix(true, true);
    }

    // 2. Align ForeArm toward _handDesiredW
    foreArm.getWorldPosition(_elbowW);
    handBone.getWorldPosition(_handW);
    _boneCurDirW.copy(_handW).sub(_elbowW).normalize();
    _boneGoalDirW.copy(_handDesiredW).sub(_elbowW).normalize();
    if (_boneCurDirW.lengthSq() > 0.5 && _boneGoalDirW.lengthSq() > 0.5) {
      _deltaQuatW.setFromUnitVectors(_boneCurDirW, _boneGoalDirW);
      foreArm.getWorldQuaternion(_goalQuatW);
      _goalQuatW.premultiply(_deltaQuatW);
      if (foreArm.parent) {
        foreArm.parent.getWorldQuaternion(_parentQuatW);
        _goalQuatL.copy(_parentQuatW).invert().multiply(_goalQuatW);
      } else {
        _goalQuatL.copy(_goalQuatW);
      }
      foreArm.quaternion.slerp(_goalQuatL, w);
    }
  }

  /**
   * Lightweight fallback pitch offset preserved for simple single-bone aim callers.
   */
  static aimShoulderPitch(
    bone: THREE.Object3D | undefined,
    fromWorld: THREE.Vector3,
    targetWorld: THREE.Vector3,
    blendWeight: number
  ): void {
    if (!bone || blendWeight <= 0.01) return;
    const dy = targetWorld.y - fromWorld.y;
    const dx = Math.max(0.25, Math.abs(targetWorld.x - fromWorld.x));
    const desiredPitch = Math.max(-0.55, Math.min(0.65, Math.atan2(dy, dx)));
    bone.rotation.x += desiredPitch * 0.45 * blendWeight;
  }
}
