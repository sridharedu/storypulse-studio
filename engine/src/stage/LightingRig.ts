import * as THREE from 'three';
import type { LimboMaterialUniforms } from '../characters/LimboSilhouetteMat';

/**
 * Monochrome LIMBO lighting rig:
 * - Pale silver directional moonlight (#cfd8e3) + lightning flash multiplier
 * - Distant procedural forked lightning bolts behind L1/L2 (z = -28)
 * - Soft radial/axial volumetric flashlight cone with drifting dust motes
 * - Dynamically updates character `uLightDir` and `uRimStrength` uniforms.
 */
export class LightingRig {
  readonly group = new THREE.Group();
  readonly moonLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  readonly flashLight: THREE.DirectionalLight;
  private readonly coneMesh: THREE.Mesh;
  private readonly coneMat: THREE.ShaderMaterial;
  private readonly boltGroup = new THREE.Group();
  private readonly boltMats: THREE.LineBasicMaterial[] = [];

  constructor() {
    this.hemiLight = new THREE.HemisphereLight('#84909c', '#040406', 0.45);
    this.moonLight = new THREE.DirectionalLight('#cfd8e3', 1.15);
    this.moonLight.position.set(4, 12, 6);

    this.flashLight = new THREE.DirectionalLight('#eef5ff', 0.0);
    this.flashLight.position.set(-2, 14, 10);

    this.group.add(this.hemiLight, this.moonLight, this.flashLight);

    // Build distant jagged forked lightning bolts behind L1/L2 (z = -28)
    this._buildForkedBolts();
    this.boltGroup.visible = false;
    this.group.add(this.boltGroup);

    // Volumetric flashlight cone with soft radial falloff & drifting dust motes
    const coneGeo = new THREE.PlaneGeometry(1, 1);
    coneGeo.translate(0.5, 0, 0);

    this.coneMat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color('#dbe4ee') },
        uPower: { value: 0.85 },
        uTime: { value: 0.0 },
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
        uniform float uTime;
        varying vec2 vUv;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float dustLayer(vec2 uv, float scale, float speed) {
          vec2 gv = fract(uv * scale + vec2(-uTime * speed, sin(uTime * 0.6 + uv.x * 5.0) * 0.12)) - 0.5;
          vec2 id = floor(uv * scale + vec2(-uTime * speed, 0.0));
          float h = hash21(id);
          float d = length(gv - (vec2(h, fract(h * 17.3)) - 0.5) * 0.55);
          float mote = smoothstep(0.16, 0.02, d) * step(0.72, h);
          return mote;
        }

        void main() {
          // Soft widening funnel along beam axis vUv.x [0..1]
          float halfWidth = mix(0.032, 0.48, pow(vUv.x, 0.85));
          float distY = abs(vUv.y - 0.5) / max(0.001, halfWidth);
          float radial = pow(smoothstep(1.0, 0.04, distY), 1.35);
          float axial = smoothstep(0.0, 0.05, vUv.x) * pow(1.0 - vUv.x, 1.55);

          // Subtle floating dust motes strictly inside the illuminated beam
          float motes = dustLayer(vUv, 14.0, 0.16) * 0.35 + dustLayer(vUv * 1.7 + 0.3, 24.0, 0.11) * 0.25;
          float core = radial * axial * uPower * (0.28 + motes * 0.55);
          gl_FragColor = vec4(uColor, clamp(core, 0.0, 0.48));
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

  private _buildForkedBolts(): void {
    const branches: Array<[number, number][][]> = [
      [
        [[0.0, 7.6], [-0.45, 6.2], [0.25, 5.1], [-0.55, 3.6], [0.15, 2.3], [-0.30, 0.8]],
        [[-0.45, 6.2], [-1.35, 5.2], [-1.65, 4.1]],
        [[0.25, 5.1], [1.15, 4.1], [1.45, 2.9]],
        [[-0.55, 3.6], [-1.45, 2.5], [-1.90, 1.6]],
      ],
      [
        [[0.0, 7.6], [0.50, 6.0], [-0.20, 4.8], [0.45, 3.4], [-0.15, 2.0], [0.35, 0.6]],
        [[0.50, 6.0], [1.45, 4.9], [1.80, 3.7]],
        [[-0.20, 4.8], [-1.15, 3.6], [-1.55, 2.6]],
      ],
    ];

    branches.forEach((variant) => {
      const vg = new THREE.Group();
      variant.forEach((pts, idx) => {
        const vecs = pts.map(([x, y]) => new THREE.Vector3(x, y, -28.0));
        const geom = new THREE.BufferGeometry().setFromPoints(vecs);
        const mat = new THREE.LineBasicMaterial({
          color: new THREE.Color('#eef5ff'),
          transparent: true,
          opacity: idx === 0 ? 0.95 : 0.68,
          depthWrite: false,
        });
        this.boltMats.push(mat);
        const line = new THREE.Line(geom, mat);
        vg.add(line);
      });
      this.boltGroup.add(vg);
    });
  }

  evaluateAt(
    origin: THREE.Vector3 | null,
    target: THREE.Vector3 | null,
    torchPower: number,
    lightningAmt: number,
    t = 0.0,
    boltCenterX = 0.0
  ): void {
    this.flashLight.intensity = lightningAmt * 2.4;
    this.moonLight.intensity = 1.15 + lightningAmt * 1.4;
    this.coneMat.uniforms.uTime.value = t;

    // Brief forked lightning bolt behind L1/L2 synced strictly to lightning flashes
    const showBolt = lightningAmt > 0.25;
    this.boltGroup.visible = showBolt;
    if (showBolt) {
      const variantIdx = Math.floor(t * 24) % this.boltGroup.children.length;
      this.boltGroup.children.forEach((c, idx) => {
        c.visible = idx === variantIdx;
      });
      this.boltGroup.position.x = boltCenterX;
      for (const m of this.boltMats) {
        m.opacity = Math.min(1.0, lightningAmt * 0.72);
      }
    }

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
    this.coneMesh.scale.set(len, len * 0.44, 1.0);
    this.coneMat.uniforms.uPower.value = torchPower;
  }

  updateSilhouetteUniforms(
    targets: LimboMaterialUniforms[],
    torchOrigin: THREE.Vector3 | null,
    torchTarget: THREE.Vector3 | null,
    torchPower: number,
    lightningAmt: number,
    baseRim = 0.12
  ): void {
    const clampedBase = Math.min(0.15, Math.max(0.05, baseRim));
    const effectiveRim = Math.min(1.6, clampedBase + (lightningAmt > 0.15 ? lightningAmt * 0.92 : 0.0));
    for (const u of targets) {
      u.uRimStrength.value = effectiveRim;
      u.uLightning.value = lightningAmt;
      if (torchOrigin && torchTarget) {
        const dir = torchTarget.clone().sub(torchOrigin).normalize();
        u.uTorchOrigin.value.copy(torchOrigin);
        u.uTorchDir.value.copy(dir);
        u.uTorchPower.value = torchPower;
        u.uLightDir.value.set(0.28 + dir.x * 0.20, 0.88, 0.36).normalize();
      }
    }
  }
}
