import * as THREE from 'three';
import { SeededRandom, clamp } from '../core/SeededRandom';

interface RainParticle {
  x0: number;
  y0: number;
  z: number;
  speed: number;
  len: number;
  thickness: number;
  phase: number;
}

interface SplashParticle {
  x: number;
  y: number;
  z: number;
  period: number;
  phase: number;
  maxScale: number;
}

/**
 * Deterministic 2.5D atmosphere system:
 * - 3 scrolling `fog_perlin_seamless.png` planes (z = -14, -3, +1.8) with UV offset `u = t * speed`.
 * - 450 instanced angled rain streaks across 3 Z-depths (z = -12, 0, +3) using SeededRandom
 *   and stateless `y = mod(seedY - t * speed, height)`.
 * - Ground puddle splash rings reacting deterministically to rainIntensity.
 */
export class AtmosphereSystem {
  readonly group = new THREE.Group();
  private readonly mistLayers: Array<{ mesh: THREE.Mesh; tex: THREE.Texture; speedX: number }> = [];
  private readonly rainMesh: THREE.InstancedMesh;
  private readonly rainMat: THREE.MeshBasicMaterial;
  private readonly drops: RainParticle[] = [];
  private readonly splashMesh: THREE.InstancedMesh;
  private readonly splashMat: THREE.MeshBasicMaterial;
  private readonly splashes: SplashParticle[] = [];
  private readonly dummy = new THREE.Object3D();

  constructor(fogTexture: THREE.Texture, dropCount = 450) {
    fogTexture.wrapS = THREE.RepeatWrapping;
    fogTexture.wrapT = THREE.RepeatWrapping;

    // 3 luminous LIMBO silver-grey mist banks (oversized height + vertical edge fade -> ZERO horizontal seams!)
    const mistConfigs = [
      { z: -14.0, w: 54, h: 24.0, y: 0.8, opacity: 0.40, speedX: 0.014, repX: 2.2, col: '#9aa5b0' },
      { z: -3.0,  w: 44, h: 20.0, y: 0.2, opacity: 0.26, speedX: -0.022, repX: 2.6, col: '#848f9b' },
      { z: 1.8,   w: 36, h: 6.5,  y: -1.9, opacity: 0.16, speedX: 0.032, repX: 3.0, col: '#9aa5b0' },
    ];

    // Smooth vertical gradient alphaMap eliminating any top/bottom rectangular edge on mist planes
    const alphaCanvas = document.createElement('canvas');
    alphaCanvas.width = 16;
    alphaCanvas.height = 128;
    const actx = alphaCanvas.getContext('2d')!;
    const agrad = actx.createLinearGradient(0, 0, 0, 128);
    agrad.addColorStop(0.0, 'rgba(0,0,0,0)');
    agrad.addColorStop(0.22, 'rgba(255,255,255,1)');
    agrad.addColorStop(0.78, 'rgba(255,255,255,1)');
    agrad.addColorStop(1.0, 'rgba(0,0,0,0)');
    actx.fillStyle = agrad;
    actx.fillRect(0, 0, 16, 128);
    const softAlphaMap = new THREE.CanvasTexture(alphaCanvas);

    for (const mc of mistConfigs) {
      const tex = fogTexture.clone();
      tex.needsUpdate = true;
      tex.repeat.set(mc.repX, 1.0);
      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        alphaMap: softAlphaMap,
        color: new THREE.Color(mc.col),
        transparent: true,
        opacity: mc.opacity,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(mc.w, mc.h), mat);
      mesh.position.set(0, mc.y, mc.z);
      this.group.add(mesh);
      this.mistLayers.push({ mesh, tex, speedX: mc.speedX });
    }

    // 450 instanced angled rain streaks across 3 Z-depths (-12, 0, +3)
    const rng = new SeededRandom(44091);
    const depths = [-12.0, 0.0, 3.0];
    for (let i = 0; i < dropCount; i++) {
      const d = depths[i % depths.length];
      this.drops.push({
        x0: rng.range(-15.5, 15.5),
        y0: rng.range(0.0, 15.0),
        z: d,
        speed: rng.range(11.0, 16.5) * (d > 0 ? 1.2 : 0.9),
        len: rng.range(0.36, 0.72),
        thickness: d > 0 ? 0.018 : 0.013,
        phase: rng.range(0, 20),
      });
    }

    const streakGeo = new THREE.PlaneGeometry(1, 1);
    this.rainMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#cfd8e3'),
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.rainMesh = new THREE.InstancedMesh(streakGeo, this.rainMat, dropCount);
    this.rainMesh.frustumCulled = false;
    this.group.add(this.rainMesh);

    // 32 subtle, small ground puddle splash rings localized to the wet path floor
    const splashCount = 24;
    for (let i = 0; i < splashCount; i++) {
      this.splashes.push({
        x: rng.range(-7.5, 7.5),
        y: rng.range(-2.12, -1.96),
        z: rng.range(-0.15, 0.25),
        period: rng.range(0.45, 0.95),
        phase: rng.range(0, 5.0),
        maxScale: rng.range(0.025, 0.045),
      });
    }
    const ringGeo = new THREE.RingGeometry(0.84, 1.0, 16);
    ringGeo.rotateX(-Math.PI * 0.47);
    this.splashMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#cfd8e3'),
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.splashMesh = new THREE.InstancedMesh(ringGeo, this.splashMat, splashCount);
    this.splashMesh.frustumCulled = false;
    this.group.add(this.splashMesh);
  }

  evaluateAt(t: number, rainIntensity: number, lightningAmt: number): void {
    const baseOpacities = [0.42, 0.28, 0.20];
    this.mistLayers.forEach((ml, idx) => {
      ml.tex.offset.x = (t * ml.speedX) % 1.0;
      const mat = ml.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = clamp((baseOpacities[idx] ?? 0.25) + lightningAmt * 0.30, 0.16, 0.72);
    });

    const activeRain = clamp(rainIntensity, 0, 1);
    const vis = activeRain > 0.02;
    this.rainMesh.visible = vis;
    this.splashMesh.visible = false; // keep ground puddles clean and artifact-free
    if (!vis) return;

    this.rainMat.opacity = activeRain * (0.34 + lightningAmt * 0.28);

    const spanY = 15.0;
    const minY = -4.2;
    const slantAngle = 0.21;

    for (let i = 0; i < this.drops.length; i++) {
      const p = this.drops[i];
      const raw = (p.y0 - t * p.speed + p.phase) % spanY;
      const wrapped = raw < 0 ? raw + spanY : raw;
      const y = minY + wrapped;
      const x = p.x0 + wrapped * 0.18;

      this.dummy.position.set(x, y, p.z);
      this.dummy.rotation.set(0, 0, slantAngle);
      this.dummy.scale.set(p.thickness, p.len, 1);
      this.dummy.updateMatrix();
      this.rainMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.rainMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < this.splashes.length; i++) {
      const s = this.splashes[i];
      const u = ((t + s.phase) % s.period) / s.period;
      const sc = s.maxScale * (0.2 + 0.8 * u);
      this.dummy.position.set(s.x, s.y, s.z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(sc, sc * 0.35, 1);
      this.dummy.updateMatrix();
      this.splashMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.splashMesh.instanceMatrix.needsUpdate = true;
  }
}
