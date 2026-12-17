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
  private readonly boltMats: THREE.MeshBasicMaterial[] = [];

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
    // 2D glowing tapered quad-strip bolt segments behind L1/L2 (z = -28) across the misty clearing
    const branches: Array<Array<{ pts: [number, number][]; width: number; op: number }>> = [
      [
        { pts: [[0.8, 3.6], [0.35, 2.5], [0.95, 1.6], [0.25, 0.5], [0.75, -0.5], [0.30, -1.4]], width: 0.055, op: 0.95 },
        { pts: [[0.35, 2.5], [-0.45, 1.8], [-0.75, 1.0]], width: 0.032, op: 0.72 },
        { pts: [[0.95, 1.6], [1.65, 0.9], [1.95, 0.1]], width: 0.032, op: 0.72 },
        { pts: [[0.25, 0.5], [-0.45, -0.2], [-0.85, -0.9]], width: 0.028, op: 0.65 },
      ],
      [
        { pts: [[-0.4, 3.6], [0.15, 2.4], [-0.35, 1.4], [0.30, 0.4], [-0.20, -0.6], [0.25, -1.4]], width: 0.055, op: 0.95 },
        { pts: [[0.15, 2.4], [0.95, 1.7], [1.30, 0.9]], width: 0.032, op: 0.72 },
        { pts: [[-0.35, 1.4], [-1.05, 0.7], [-1.40, -0.1]], width: 0.032, op: 0.72 },
      ],
    ];

    branches.forEach((variant) => {
      const vg = new THREE.Group();
      variant.forEach((seg) => {
        const mat = new THREE.MeshBasicMaterial({
          color: new THREE.Color('#eef5ff'),
          transparent: true,
          opacity: seg.op,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        this.boltMats.push(mat);
        for (let i = 0; i < seg.pts.length - 1; i++) {
          const [x0, y0] = seg.pts[i];
          const [x1, y1] = seg.pts[i + 1];
          const len = Math.hypot(x1 - x0, y1 - y0);
          const ang = Math.atan2(y1 - y0, x1 - x0);
          const m = new THREE.Mesh(new THREE.PlaneGeometry(len, seg.width), mat);
          m.position.set((x0 + x1) * 0.5, (y0 + y1) * 0.5, -26.0);
          m.rotation.z = ang;
          vg.add(m);
        }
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
      // Aim bolt inside open clearing center (~ +0.6) so L2 canopy doesn't occlude it
      this.boltGroup.position.x = Math.max(-1.6, Math.min(2.4, boltCenterX + 1.2));
      for (const m of this.boltMats) {
        m.opacity = Math.min(1.0, lightningAmt * 0.85);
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
