import * as THREE from 'three';
import type { LimboMaterialUniforms } from '../characters/LimboSilhouetteMat';

/**
 * Monochrome LIMBO/INSIDE lighting rig:
 * - Pale silver directional moonlight (#cfd8e3) + lightning flash multiplier
 * - Soft volumetric Raju flashlight beam cone synced in XY to FlashlightTip -> torchTarget
 * - Dynamically updates character `uLightDir` and `uRimStrength` uniforms.
 */
export class LightingRig {
  readonly group = new THREE.Group();
  readonly moonLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  readonly flashLight: THREE.DirectionalLight;
  private readonly coneMesh: THREE.Mesh;
  private readonly coneMat: THREE.ShaderMaterial;

  constructor() {
    this.hemiLight = new THREE.HemisphereLight('#6c737a', '#050507', 0.35);
    this.moonLight = new THREE.DirectionalLight('#cfd8e3', 1.15);
    this.moonLight.position.set(4, 12, 6);

    this.flashLight = new THREE.DirectionalLight('#eef5ff', 0.0);
    this.flashLight.position.set(-2, 14, 10);

    this.group.add(this.hemiLight, this.moonLight, this.flashLight);

    // Volumetric flashlight cone (plane aligned in Z=0.25 just in front of L3 characters)
    const coneGeo = new THREE.PlaneGeometry(1, 1);
    coneGeo.translate(0.5, 0, 0); // origin at x=0, extends to x=1

    this.coneMat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color('#cfd8e3') },
        uPower: { value: 0.85 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uPower;
        varying vec2 vUv;
        void main() {
          // Funnel widens along vUv.x from 0 -> 1; vUv.y in [0, 1] center=0.5
          float halfWidth = mix(0.035, 0.50, vUv.x);
          float distY = abs(vUv.y - 0.5) / max(0.001, halfWidth);
          float radial = smoothstep(1.0, 0.12, distY);
          float axial = smoothstep(0.0, 0.06, vUv.x) * pow(1.0 - vUv.x, 1.45);
          float alpha = radial * axial * uPower * 0.36;
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.coneMesh = new THREE.Mesh(coneGeo, this.coneMat);
    this.coneMesh.position.z = 0.25;
    this.group.add(this.coneMesh);
  }

  evaluateAt(
    origin: THREE.Vector3 | null,
    target: THREE.Vector3 | null,
    torchPower: number,
    lightningAmt: number
  ): void {
    this.flashLight.intensity = lightningAmt * 2.4;
    this.moonLight.intensity = 1.15 + lightningAmt * 1.4;

    if (!origin || !target || torchPower <= 0.02) {
      this.coneMesh.visible = false;
      return;
    }

    const dx = target.x - origin.x;
    const dy = target.y - origin.y;
    const len = Math.max(0.8, Math.hypot(dx, dy));
    const ang = Math.atan2(dy, dx);

    this.coneMesh.visible = true;
    this.coneMesh.position.set(origin.x, origin.y, 0.22);
    this.coneMesh.rotation.set(0, 0, ang);
    this.coneMesh.scale.set(len, len * 0.42, 1.0);
    this.coneMat.uniforms.uPower.value = torchPower;
  }

  updateSilhouetteUniforms(
    targets: LimboMaterialUniforms[],
    torchOrigin: THREE.Vector3 | null,
    torchTarget: THREE.Vector3 | null,
    torchPower: number,
    lightningAmt: number,
    baseRim = 0.04
  ): void {
    const effectiveRim = Math.max(0.02, Math.min(2.0, baseRim + lightningAmt * 1.45));
    for (const u of targets) {
      u.uRimStrength.value = effectiveRim;
      u.uLightning.value = lightningAmt;
      if (torchOrigin && torchTarget) {
        const dir = torchTarget.clone().sub(torchOrigin).normalize();
        u.uTorchOrigin.value.copy(torchOrigin);
        u.uTorchDir.value.copy(dir);
        u.uTorchPower.value = torchPower;
        u.uLightDir.value.set(0.32 + dir.x * 0.25, 0.85, 0.42).normalize();
      }
    }
  }
}
