import * as THREE from 'three';
import type { JourneyParticleCue } from '../paper/journeyAct';
import { type JourneyMoodSample, PARALLAX_SPEEDS } from '../paper/paperKinematics';

interface ParallaxPlane {
  mesh: THREE.Mesh;
  tex: THREE.CanvasTexture;
  speed: number;
  worldUnitsPerTile: number;
  baseY: number;
  swayAmp?: number;
  swayFreq?: number;
}

/**
 * Tactile 5-Layer (L0–L4) Matte Cardstock Diorama World (`v2.0`).
 * - L0 Sky (z = -26, 0.03x): Rich twilight slate-blue cardstock (#1e3447 -> #2c4c63) + subtle warm horizon glow.
 * - L1 Distant Hills (z = -17, 0.16x): Muted indigo, slate-teal & dusky plum cut-paper hills with bevel highlights & shadows.
 * - L2 Midground Flora (z = -10, 0.38x): Modular Rainbow Paper Disc trees (stacked terracotta trunk discs + concentric foliage discs) — ZERO stick trees.
 * - L3 Ground Stage (y = 0, 1.00x): Grounded warm slate-charcoal / deep sage-slate cardstock trail (#263844 / #334856) with fibrous paper noise.
 * - L4 Foreground Corners (z = +2.8, 1.42x): Strictly bottom-left & bottom-right 8% corner cut-paper dark fern silhouettes — ZERO horizontal ground bars or sheared ovals.
 */
export class PainterlyBotanicalStage {
  readonly group = new THREE.Group();
  private readonly textures: THREE.Texture[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly layers: ParallaxPlane[] = [];

  private readonly skyArchMat: THREE.MeshBasicMaterial;
  private readonly skyOverlayMat: THREE.ShaderMaterial;
  private readonly sunHaloMat: THREE.MeshBasicMaterial;
  private readonly sunHaloMesh: THREE.Mesh;
  private readonly l1Mat: THREE.MeshBasicMaterial;
  private readonly l2Mat: THREE.MeshBasicMaterial;
  private readonly l3Mat: THREE.MeshStandardMaterial;
  private readonly cornerLeft: THREE.Mesh;
  private readonly cornerRight: THREE.Mesh;

  private readonly floatingMotes: THREE.InstancedMesh;
  private readonly moteMat: THREE.MeshBasicMaterial;
  private readonly moteData: Array<{
    x: number;
    y: number;
    z: number;
    speed: number;
    phase: number;
    scale: number;
  }> = [];

  private readonly fireflies: THREE.InstancedMesh;
  private readonly fireflyMat: THREE.MeshBasicMaterial;
  private readonly fireflyData: Array<{
    x: number;
    y: number;
    z: number;
    speed: number;
    phase: number;
    scale: number;
  }> = [];

  private readonly particles: THREE.InstancedMesh;
  private readonly particleCount = 42;
  private readonly dustColor = new THREE.Color('#B8C4CC');
  private readonly petalPalette = [
    new THREE.Color('#E85D4A'),
    new THREE.Color('#F0B63A'),
    new THREE.Color('#4FB065'),
    new THREE.Color('#3DA2D4'),
    new THREE.Color('#8B66C4'),
  ];
  private readonly dummy = new THREE.Object3D();

  constructor(maxAnisotropy = 4) {
    const aniso = Math.max(1, maxAnisotropy);

    // ─── L0: Deep Twilight Slate-Blue Matte Cardstock Sky (z = -26, 0.03x) ───
    const skyGeo = new THREE.PlaneGeometry(84, 34);
    this.skyOverlayMat = new THREE.ShaderMaterial({
      depthWrite: false,
      fog: false,
      uniforms: {
        uTop: { value: new THREE.Color('#1E3447') },
        uMid: { value: new THREE.Color('#2C4C63') },
        uHorizon: { value: new THREE.Color('#4E6272') },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uTop;
        uniform vec3 uMid;
        uniform vec3 uHorizon;
        varying vec2 vUv;
        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        void main() {
          float y = clamp(vUv.y, 0.0, 1.0);
          vec3 col = y > 0.45
            ? mix(uMid, uTop, smoothstep(0.45, 0.94, y))
            : mix(uHorizon, uMid, smoothstep(0.06, 0.45, y));
          // Subtle matte paper fiber tooth on sky sheet
          float tooth = (hash(floor(vUv * vec2(720.0, 360.0))) - 0.5) * 0.028;
          col += vec3(tooth);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const skyMesh = new THREE.Mesh(skyGeo, this.skyOverlayMat);
    skyMesh.position.set(0, 7.6, -26.0);
    this.group.add(skyMesh);
    this.geometries.push(skyGeo);
    this.materials.push(this.skyOverlayMat);

    // Subtle warm horizon glow (soft, never blinding)
    const sunTex = this._paintSubtleHorizonGlow();
    const sunGeo = new THREE.PlaneGeometry(24, 14);
    this.sunHaloMat = new THREE.MeshBasicMaterial({
      map: sunTex,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      fog: false,
    });
    this.sunHaloMesh = new THREE.Mesh(sunGeo, this.sunHaloMat);
    this.sunHaloMesh.position.set(0, 5.2, -25.2);
    this.group.add(this.sunHaloMesh);
    this.geometries.push(sunGeo);
    this.materials.push(this.sunHaloMat);
    this.textures.push(sunTex);

    // Subtle die-cut muted matte rainbow paper arch framing the twilight sky
    const archTex = this._paintMutedRainbowArch();
    const archGeo = new THREE.PlaneGeometry(34, 15.5);
    this.skyArchMat = new THREE.MeshBasicMaterial({
      map: archTex,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
      fog: false,
    });
    const archMesh = new THREE.Mesh(archGeo, this.skyArchMat);
    archMesh.position.set(0, 5.1, -24.5);
    this.group.add(archMesh);
    this.geometries.push(archGeo);
    this.materials.push(this.skyArchMat);
    this.textures.push(archTex);

    // L0b: Soft twilight cut-paper clouds drifting slowly (0.03x)
    const cloudTex = this._paintTwilightCutoutClouds();
    cloudTex.anisotropy = aniso;
    cloudTex.wrapS = THREE.RepeatWrapping;
    cloudTex.wrapT = THREE.ClampToEdgeWrapping;
    const cloudW = 72;
    const cloudTileW = 36;
    cloudTex.repeat.set(cloudW / cloudTileW, 1);
    const cloudGeo = new THREE.PlaneGeometry(cloudW, 11.5);
    const cloudMat = new THREE.MeshBasicMaterial({
      map: cloudTex,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      fog: false,
    });
    const cloudMesh = new THREE.Mesh(cloudGeo, cloudMat);
    cloudMesh.position.set(0, 8.6, -22.5);
    this.group.add(cloudMesh);
    this._track(cloudMesh, cloudGeo, cloudMat, cloudTex, PARALLAX_SPEEDS.L0, cloudTileW, 8.6);

    // ─── L1: Muted Deep Indigo, Slate-Teal & Dusky Plum Cut-Paper Hills (z = -17, 0.16x) ───
    const l1Tex = this._paintL1CutoutHills();
    l1Tex.anisotropy = aniso;
    l1Tex.wrapS = THREE.RepeatWrapping;
    l1Tex.wrapT = THREE.ClampToEdgeWrapping;
    const l1W = 58;
    const l1TileW = 19.33;
    l1Tex.repeat.set(l1W / l1TileW, 1);
    const l1Geo = new THREE.PlaneGeometry(l1W, 11.2);
    this.l1Mat = new THREE.MeshBasicMaterial({
      map: l1Tex,
      color: new THREE.Color('#DFEAEE'),
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    const l1Mesh = new THREE.Mesh(l1Geo, this.l1Mat);
    l1Mesh.position.set(0, 5.1, -17.0);
    this.group.add(l1Mesh);
    this._track(l1Mesh, l1Geo, this.l1Mat, l1Tex, PARALLAX_SPEEDS.L1, l1TileW, 5.1);

    // ─── L2: Modular Rainbow Paper Disc Trees & Cardstock Bushes (z = -10, 0.38x) ───
    // Canvas is 1536x640 (exact 2.4:1 aspect); match tile 22.8 x 9.5 = 2.4:1 so every disc is a 100% crisp circle!
    const l2Tex = this._paintL2ModularDiscForest();
    l2Tex.anisotropy = aniso;
    l2Tex.wrapS = THREE.RepeatWrapping;
    l2Tex.wrapT = THREE.ClampToEdgeWrapping;
    const l2TileW = 22.8;
    const l2W = l2TileW * 3;
    l2Tex.repeat.set(3, 1);
    const l2Geo = new THREE.PlaneGeometry(l2W, 9.5);
    this.l2Mat = new THREE.MeshBasicMaterial({
      map: l2Tex,
      color: new THREE.Color('#ECECE6'),
      transparent: true,
      depthWrite: false,
      fog: true,
    });
    const l2Mesh = new THREE.Mesh(l2Geo, this.l2Mat);
    l2Mesh.position.set(0, 4.6, -10.0);
    this.group.add(l2Mesh);
    this._track(l2Mesh, l2Geo, this.l2Mat, l2Tex, PARALLAX_SPEEDS.L2, l2TileW, 4.6, 0.014, 0.72);

    // ─── L3: Grounded Warm Slate-Charcoal / Deep Sage-Slate Cardstock Trail (y = 0, 1.00x) ───
    const l3Tex = this._paintL3SlateCardstockTrail();
    l3Tex.anisotropy = aniso;
    l3Tex.wrapS = THREE.RepeatWrapping;
    l3Tex.wrapT = THREE.ClampToEdgeWrapping;
    const l3W = 68;
    const l3TileW = 8.5;
    l3Tex.repeat.set(l3W / l3TileW, 1);
    const l3Geo = new THREE.PlaneGeometry(l3W, 42);
    l3Geo.rotateX(-Math.PI * 0.5);
    this.l3Mat = new THREE.MeshStandardMaterial({
      map: l3Tex,
      color: new THREE.Color('#E2E9EC'),
      roughness: 0.92,
      metalness: 0.0,
      envMapIntensity: 0.06,
    });
    const l3Mesh = new THREE.Mesh(l3Geo, this.l3Mat);
    l3Mesh.position.set(0, 0, -1.0);
    l3Mesh.receiveShadow = true;
    this.group.add(l3Mesh);
    this._track(l3Mesh, l3Geo, this.l3Mat, l3Tex, PARALLAX_SPEEDS.L3, l3TileW, 0);

    // ─── L4: Strictly Bottom-Left & Bottom-Right 8% Corner Cut-Paper Ferns (z = +2.8, 1.42x) ───
    // Anchored via camera frustum projection strictly to bottom-left/right viewport corners!
    const cornerTex = this._paintCornerCutPaperFern();
    cornerTex.anisotropy = aniso;
    const cornerGeo = new THREE.PlaneGeometry(1.0, 1.0);
    const cornerMat = new THREE.MeshBasicMaterial({
      map: cornerTex,
      transparent: true,
      opacity: 0.92,
      depthTest: false,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
    });
    this.cornerLeft = new THREE.Mesh(cornerGeo, cornerMat);
    this.cornerLeft.position.set(-4.0, -0.5, 2.8);
    this.cornerLeft.renderOrder = 32;
    this.cornerRight = new THREE.Mesh(cornerGeo, cornerMat);
    this.cornerRight.position.set(4.0, -0.5, 2.8);
    this.cornerRight.renderOrder = 32;
    this.group.add(this.cornerLeft, this.cornerRight);
    this.geometries.push(cornerGeo);
    this.materials.push(cornerMat);
    this.textures.push(cornerTex);

    // ─── Subtle Floating Paper Dust Motes ───
    const moteGeo = new THREE.CircleGeometry(0.026, 10);
    this.moteMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    const moteColors = [
      new THREE.Color('#F4E8C9'),
      new THREE.Color('#E88F78'),
      new THREE.Color('#7EC6A6'),
      new THREE.Color('#7EBCE0'),
      new THREE.Color('#B99CE0'),
    ];
    const moteCount = 36;
    this.floatingMotes = new THREE.InstancedMesh(moteGeo, this.moteMat, moteCount);
    this.floatingMotes.frustumCulled = false;

    let seed = 8821;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < moteCount; i++) {
      this.moteData.push({
        x: (rand() - 0.5) * 16.0,
        y: 0.35 + rand() * 3.8,
        z: -6.5 + rand() * 6.5,
        speed: 0.14 + rand() * 0.22,
        phase: rand() * Math.PI * 2,
        scale: 0.55 + rand() * 0.95,
      });
      this.floatingMotes.setColorAt(i, moteColors[i % moteColors.length]);
    }
    if (this.floatingMotes.instanceColor) {
      this.floatingMotes.instanceColor.needsUpdate = true;
    }
    this.group.add(this.floatingMotes);
    this.geometries.push(moteGeo);
    this.materials.push(this.moteMat);

    // ─── Warm Twilight Fireflies ───
    const ffGeo = new THREE.CircleGeometry(0.044, 12);
    this.fireflyMat = new THREE.MeshBasicMaterial({
      color: 0xffeba0,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const ffCount = 26;
    this.fireflies = new THREE.InstancedMesh(ffGeo, this.fireflyMat, ffCount);
    this.fireflies.frustumCulled = false;
    for (let i = 0; i < ffCount; i++) {
      this.fireflyData.push({
        x: (rand() - 0.5) * 13.0,
        y: 0.45 + rand() * 2.9,
        z: -4.2 + rand() * 4.5,
        speed: 0.45 + rand() * 0.65,
        phase: rand() * Math.PI * 2,
        scale: 0.55 + rand() * 0.95,
      });
    }
    this.group.add(this.fireflies);
    this.geometries.push(ffGeo);
    this.materials.push(this.fireflyMat);

    // ─── Deterministic Paper-Punch Particles (dust puffs, laugh petals, sparkles) ───
    const pGeo = new THREE.CircleGeometry(0.044, 12);
    const pMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    this.particles = new THREE.InstancedMesh(pGeo, pMat, this.particleCount);
    this.particles.frustumCulled = false;
    this.particles.renderOrder = 22;
    for (let i = 0; i < this.particleCount; i++) {
      this.dummy.scale.setScalar(0);
      this.dummy.updateMatrix();
      this.particles.setMatrixAt(i, this.dummy.matrix);
      this.particles.setColorAt(i, this.dustColor);
    }
    this.particles.instanceMatrix.needsUpdate = true;
    if (this.particles.instanceColor) this.particles.instanceColor.needsUpdate = true;
    this.group.add(this.particles);
    this.geometries.push(pGeo);
    this.materials.push(pMat);

    this.update(0, 0);
  }

  private _track(
    mesh: THREE.Mesh,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    tex: THREE.CanvasTexture,
    speed: number,
    worldUnitsPerTile: number,
    baseY: number,
    swayAmp = 0,
    swayFreq = 0
  ): void {
    this.geometries.push(geo);
    this.materials.push(mat);
    this.textures.push(tex);
    this.layers.push({ mesh, tex, speed, worldUnitsPerTile, baseY, swayAmp, swayFreq });
  }

  private _drawWrapped(w: number, drawFn: (offsetX: number) => void): void {
    drawFn(-w);
    drawFn(0);
    drawFn(w);
  }

  private _applyPaperGrain(ctx: CanvasRenderingContext2D, w: number, h: number, seedBase: number, strength = 0.055): void {
    let seed = seedBase;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    ctx.save();
    for (let i = 0; i < Math.min(3400, Math.floor((w * h) / 220)); i++) {
      const x = rand() * w;
      const y = rand() * h;
      const light = rand() > 0.5;
      ctx.fillStyle = light ? `rgba(244,234,210,${strength})` : `rgba(8,14,22,${strength * 1.15})`;
      ctx.fillRect(x, y, 2, 2);
    }
    ctx.restore();
  }

  private _drawCardstockDisc(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    r: number,
    outerCol: string,
    innerCol?: string,
    coreCol?: string
  ): void {
    // Crisp top-left-lit die-cut drop shadow (offset down-right)
    ctx.fillStyle = 'rgba(8, 15, 22, 0.38)';
    ctx.beginPath();
    ctx.arc(x + r * 0.10, y + r * 0.13, r * 1.02, 0, Math.PI * 2);
    ctx.fill();

    // Outer cardstock disc
    ctx.fillStyle = outerCol;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    // Crisp top-left cut-paper bevel highlight
    ctx.strokeStyle = 'rgba(255, 246, 224, 0.26)';
    ctx.lineWidth = Math.max(1.5, r * 0.055);
    ctx.beginPath();
    ctx.arc(x, y, r - ctx.lineWidth * 0.5, Math.PI * 0.95, Math.PI * 1.65);
    ctx.stroke();

    if (innerCol) {
      const r2 = r * 0.64;
      ctx.fillStyle = 'rgba(8, 15, 22, 0.28)';
      ctx.beginPath();
      ctx.arc(x + r * 0.05, y + r * 0.07, r2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = innerCol;
      ctx.beginPath();
      ctx.arc(x, y, r2, 0, Math.PI * 2);
      ctx.fill();
    }

    if (coreCol) {
      const r3 = r * 0.32;
      ctx.fillStyle = 'rgba(8, 15, 22, 0.24)';
      ctx.beginPath();
      ctx.arc(x + r * 0.03, y + r * 0.04, r3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = coreCol;
      ctx.beginPath();
      ctx.arc(x, y, r3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private _paintSubtleHorizonGlow(): THREE.CanvasTexture {
    const w = 512;
    const h = 320;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(w * 0.5, h * 0.72, 10, w * 0.5, h * 0.72, w * 0.46);
    g.addColorStop(0.0, 'rgba(242, 198, 138, 0.42)');
    g.addColorStop(0.32, 'rgba(218, 152, 114, 0.20)');
    g.addColorStop(0.70, 'rgba(92, 114, 146, 0.06)');
    g.addColorStop(1.0, 'rgba(30, 52, 71, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private _paintMutedRainbowArch(): THREE.CanvasTexture {
    const w = 1280;
    const h = 640;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, w, h);

    const cx = w * 0.5;
    const cy = h * 0.98;
    const bands = [
      { r: 515, col: 'rgba(182, 86, 78, 0.24)', rim: 'rgba(244, 212, 192, 0.14)' },
      { r: 482, col: 'rgba(196, 152, 68, 0.24)', rim: 'rgba(250, 232, 186, 0.14)' },
      { r: 449, col: 'rgba(66, 136, 98, 0.24)', rim: 'rgba(188, 234, 206, 0.12)' },
      { r: 416, col: 'rgba(62, 126, 166, 0.24)', rim: 'rgba(184, 224, 244, 0.12)' },
      { r: 383, col: 'rgba(108, 86, 152, 0.22)', rim: 'rgba(206, 192, 234, 0.12)' },
    ];
    for (const b of bands) {
      ctx.beginPath();
      ctx.arc(cx, cy, b.r, Math.PI, Math.PI * 2);
      ctx.strokeStyle = b.col;
      ctx.lineWidth = 32;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, b.r + 15, Math.PI, Math.PI * 2);
      ctx.strokeStyle = b.rim;
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private _paintTwilightCutoutClouds(): THREE.CanvasTexture {
    const w = 1280;
    const h = 360;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, w, h);

    const clouds = [
      { x: 185, y: 175, s: 1.08 },
      { x: 525, y: 120, s: 0.88 },
      { x: 870, y: 185, s: 1.12 },
      { x: 1135, y: 135, s: 0.78 },
    ];
    for (const cl of clouds) {
      this._drawWrapped(w, (ox) => {
        ctx.save();
        ctx.translate(cl.x + ox, cl.y);
        ctx.scale(cl.s, cl.s);
        // Die-cut underside drop shadow
        ctx.fillStyle = 'rgba(12, 22, 34, 0.34)';
        ctx.beginPath();
        ctx.arc(6, 10, 38, 0, Math.PI * 2);
        ctx.arc(44, -4, 44, 0, Math.PI * 2);
        ctx.arc(88, 6, 34, 0, Math.PI * 2);
        ctx.arc(-32, 16, 28, 0, Math.PI * 2);
        ctx.fill();
        // Muted slate-cream cut-paper cloud body
        ctx.fillStyle = 'rgba(98, 128, 152, 0.56)';
        ctx.beginPath();
        ctx.arc(0, 0, 36, 0, Math.PI * 2);
        ctx.arc(38, -14, 42, 0, Math.PI * 2);
        ctx.arc(82, -4, 32, 0, Math.PI * 2);
        ctx.arc(-34, 8, 26, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  /**
   * L1 Distant Cut-Paper Hills: muted deep indigo, slate-teal, and dusky plum
   * cardstock silhouettes with crisp top-edge bevel highlights and inter-layer drop shadows.
   * ZERO stick/lollipop trees.
   */
  private _paintL1CutoutHills(): THREE.CanvasTexture {
    const w = 1536;
    const h = 560;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, w, h);

    const drawCutoutHill = (
      baseY: number,
      amp1: number,
      amp2: number,
      phase: number,
      fillHex: string,
      rimHex: string,
      shadowAlpha: number
    ) => {
      // Soft drop shadow cast upward/behind the hill edge onto the sky/hill behind
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w; x += 12) {
        const a = (x / w) * Math.PI * 2;
        const y = baseY + Math.sin(a * 2 + phase) * amp1 + Math.cos(a * 3 - phase * 0.7) * amp2;
        ctx.lineTo(x, y - 6);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fillStyle = `rgba(9, 15, 24, ${shadowAlpha})`;
      ctx.fill();

      // Solid matte cardstock hill layer
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w; x += 12) {
        const a = (x / w) * Math.PI * 2;
        const y = baseY + Math.sin(a * 2 + phase) * amp1 + Math.cos(a * 3 - phase * 0.7) * amp2;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fillStyle = fillHex;
      ctx.fill();

      // Crisp die-cut paper top-edge bevel highlight
      ctx.beginPath();
      for (let x = 0; x <= w; x += 12) {
        const a = (x / w) * Math.PI * 2;
        const y = baseY + Math.sin(a * 2 + phase) * amp1 + Math.cos(a * 3 - phase * 0.7) * amp2;
        if (x === 0) ctx.moveTo(x, y + 1.5);
        else ctx.lineTo(x, y + 1.5);
      }
      ctx.strokeStyle = rimHex;
      ctx.lineWidth = 3.2;
      ctx.stroke();
      ctx.restore();
    };

    // Far dusky plum ridge
    drawCutoutHill(h * 0.50, 44, 22, 0.3, '#332C4A', 'rgba(176, 158, 206, 0.32)', 0.24);
    // Mid deep indigo ridge
    drawCutoutHill(h * 0.62, 38, 18, 2.0, '#22334C', 'rgba(148, 182, 214, 0.30)', 0.30);
    // Near muted slate-teal ridge
    drawCutoutHill(h * 0.74, 30, 14, 3.7, '#204252', 'rgba(138, 204, 206, 0.30)', 0.34);

    // Distant miniature layered paper-disc hilltop tufts (NO sticks!)
    const crestTufts = [
      { x: 160, y: 392, r: 22, c1: '#284C5B', c2: '#3B6A74' },
      { x: 470, y: 376, r: 26, c1: '#3C3254', c2: '#554572' },
      { x: 820, y: 400, r: 24, c1: '#254F56', c2: '#3C7672' },
      { x: 1185, y: 382, r: 25, c1: '#2B3E5A', c2: '#425E80' },
    ];
    for (const tf of crestTufts) {
      this._drawWrapped(w, (ox) => {
        this._drawCardstockDisc(ctx, tf.x + ox, tf.y, tf.r, tf.c1, tf.c2);
        this._drawCardstockDisc(ctx, tf.x + ox - tf.r * 0.85, tf.y + 8, tf.r * 0.72, tf.c1, tf.c2);
        this._drawCardstockDisc(ctx, tf.x + ox + tf.r * 0.85, tf.y + 10, tf.r * 0.68, tf.c1, tf.c2);
      });
    }

    this._applyPaperGrain(ctx, w, h, 7711, 0.045);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  /**
   * L2 Midground Flora (`z = -10`, `0.38x`):
   * 100% Modular Rainbow Paper Disc Grammar!
   * Every tree is built from stacked floating terracotta/warm-brown trunk discs topped
   * with overlapping concentric matte-cardstock foliage discs (deep emerald, teal, muted gold,
   * dusty coral) with crisp inter-disc drop shadows and bevel rims. ZERO stick-lollipop trees!
   */
  private _paintL2ModularDiscForest(): THREE.CanvasTexture {
    const w = 1536;
    const h = 640;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, w, h);

    const trees = [
      {
        x: 155,
        canopyY: 248,
        trunkDiscs: 5,
        trunkR: 22,
        palettes: [
          ['#225E4A', '#318064', '#B88A34'],
          ['#1E5462', '#2E7886', '#D69E42'],
          ['#266852', '#449472', '#C96854'],
        ],
        scale: 1.06,
      },
      {
        x: 425,
        canopyY: 298,
        trunkDiscs: 4,
        trunkR: 19,
        palettes: [
          ['#8E473D', '#B66352', '#D4A146'],
          ['#205860', '#337C82', '#C88E3C'],
          ['#2A6852', '#428D6D', '#B55B4D'],
        ],
        scale: 0.90,
      },
      {
        x: 710,
        canopyY: 256,
        trunkDiscs: 5,
        trunkR: 21,
        palettes: [
          ['#1F5666', '#317C8E', '#B88C3A'],
          ['#256650', '#3D8C6C', '#46969C'],
          ['#463864', '#66528C', '#C47A5C'],
        ],
        scale: 1.02,
      },
      {
        x: 1015,
        canopyY: 284,
        trunkDiscs: 4,
        trunkR: 20,
        palettes: [
          ['#276952', '#3F8E6E', '#C9963A'],
          ['#965244', '#BE725A', '#DFB054'],
          ['#1F5464', '#347A8A', '#4B9678'],
        ],
        scale: 0.95,
      },
      {
        x: 1315,
        canopyY: 242,
        trunkDiscs: 5,
        trunkR: 22,
        palettes: [
          ['#1E5664', '#317E8E', '#C4943A'],
          ['#246650', '#3A8B6B', '#B0584B'],
          ['#2E6B5A', '#4B947C', '#D4A44A'],
        ],
        scale: 1.05,
      },
    ];

    for (const tr of trees) {
      this._drawWrapped(w, (ox) => {
        const tx = tr.x + ox;
        const baseGroundY = h - 42;
        const spanY = baseGroundY - (tr.canopyY + 72);

        // 1. Cohesive stacked terracotta / warm-brown modular trunk discs (NO skinny stick!)
        const trunkCount = tr.trunkDiscs + 4;
        for (let d = 0; d < trunkCount; d++) {
          const u = d / Math.max(1, trunkCount - 1);
          const dy = baseGroundY - u * spanY;
          const dx = tx + Math.sin(d * 0.95 + tr.x * 0.01) * 4.5;
          const r = tr.trunkR * (1.22 - u * 0.30);
          this._drawCardstockDisc(ctx, dx, dy, r, '#6C3D2F', '#925640', '#B67654');
        }

        // 2. Overlapping concentric matte-cardstock foliage discs (deep emerald, teal, muted gold, dusty coral)
        const canopyOffsets = [
          { dx: -76, dy: 28, r: 54, p: 0 },
          { dx: 74, dy: 26, r: 52, p: 1 },
          { dx: -44, dy: -36, r: 58, p: 2 },
          { dx: 48, dy: -32, r: 56, p: 0 },
          { dx: 0, dy: -66, r: 52, p: 1 },
          { dx: 0, dy: 8, r: 66, p: 2 },
        ];
        for (const f of canopyOffsets) {
          const pal = tr.palettes[f.p % tr.palettes.length];
          this._drawCardstockDisc(
            ctx,
            tx + f.dx * tr.scale,
            tr.canopyY + f.dy * tr.scale,
            f.r * tr.scale,
            pal[0],
            pal[1],
            pal[2]
          );
        }
      });
    }

    // 3. Modular concentric matte-cardstock hedgerow bushes along the lower edge
    const bushSpecs = [
      { x: 75, r: 54, cols: ['#1F4A48', '#2E6C64', '#A67E36'] },
      { x: 245, r: 46, cols: ['#244656', '#35667A', '#9A5446'] },
      { x: 385, r: 52, cols: ['#205248', '#337664', '#B2883A'] },
      { x: 565, r: 58, cols: ['#322D4C', '#4B4470', '#A45A4E'] },
      { x: 755, r: 50, cols: ['#1E4E5A', '#2F7280', '#B68C3C'] },
      { x: 920, r: 54, cols: ['#21544A', '#347864', '#9E5648'] },
      { x: 1110, r: 48, cols: ['#25485A', '#386A80', '#B88E3E'] },
      { x: 1265, r: 56, cols: ['#1F4D4A', '#307066', '#A85C4E'] },
      { x: 1455, r: 50, cols: ['#2E3250', '#454C74', '#B2863C'] },
    ];
    for (const b of bushSpecs) {
      this._drawWrapped(w, (ox) => {
        this._drawCardstockDisc(ctx, b.x + ox, h - 18, b.r, b.cols[0], b.cols[1], b.cols[2]);
      });
    }

    this._applyPaperGrain(ctx, w, h, 4423, 0.05);

    // Zero-seam bottom fade to alpha 0 so L2 merges smoothly behind L3 ground
    ctx.save();
    ctx.globalCompositeOperation = 'destination-in';
    const bFade = ctx.createLinearGradient(0, h * 0.89, 0, h);
    bFade.addColorStop(0.0, 'rgba(0,0,0,1)');
    bFade.addColorStop(1.0, 'rgba(0,0,0,0)');
    ctx.fillStyle = bFade;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  /**
   * L3 Ground Stage (`y = 0`, `1.00x`):
   * Rich, grounded warm slate-charcoal / deep sage-slate cardstock trail (#263844 / #334856)
   * with tactile matte paper-grain noise and subtle matte beveled slate stepping discs.
   * ZERO blinding cream floor, ZERO smeared rainbow ovals!
   */
  private _paintL3SlateCardstockTrail(): THREE.CanvasTexture {
    const w = 1024;
    const h = 2048;
    const tileWWorld = 8.5;
    const tileZWorld = 42.0;
    const zScale = (tileZWorld / h) / (tileWWorld / w);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;

    // Rich dark matte sage-slate & charcoal-slate cardstock bands
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0.00, '#1B2A34');
    g.addColorStop(0.28, '#21333E');
    g.addColorStop(0.45, '#263844');
    g.addColorStop(0.50, '#334856'); // Grounded central slate trail
    g.addColorStop(0.58, '#2F4350');
    g.addColorStop(0.65, '#263844');
    g.addColorStop(0.84, '#1F303B');
    g.addColorStop(1.00, '#17242D');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Subtle cut-paper edge borders along the slate trail
    ctx.fillStyle = 'rgba(136, 168, 184, 0.14)';
    ctx.fillRect(0, h * 0.495, w, 4);
    ctx.fillRect(0, h * 0.618, w, 4);
    ctx.fillStyle = 'rgba(10, 16, 22, 0.24)';
    ctx.fillRect(0, h * 0.499, w, 5);
    ctx.fillRect(0, h * 0.622, w, 6);

    // Rich fibrous matte paper-grain tooth across the ground plane
    let seed = 4123;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 6500; i++) {
      const x = rand() * w;
      const y = rand() * h;
      const a = 0.04 + rand() * 0.06;
      ctx.fillStyle = rand() > 0.5 ? `rgba(218, 228, 232, ${a})` : `rgba(8, 14, 20, ${a * 1.25})`;
      ctx.fillRect(x, y, 2, 1.5);
    }

    // Subtle matte slate-stone stepping discs along center trail (aspect-compensated, low contrast)
    for (let sx = 72; sx < w; sx += 146) {
      const sy = h * (0.556 + (rand() - 0.5) * 0.018);
      const sw = 28 + rand() * 14;
      const sh = (sw * 0.65) / zScale;
      this._drawWrapped(w, (ox) => {
        ctx.fillStyle = 'rgba(10, 17, 24, 0.36)';
        ctx.beginPath();
        ctx.ellipse(sx + ox + 3, sy + 1.5, sw, sh, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(68, 92, 108, 0.58)';
        ctx.beginPath();
        ctx.ellipse(sx + ox, sy, sw, sh, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(92, 118, 134, 0.35)';
        ctx.beginPath();
        ctx.ellipse(sx + ox, sy, sw * 0.56, sh * 0.56, 0, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    // Subtle deep sage-slate pebble accents strictly in far verge (never near bottom camera edge)
    for (let i = 0; i < 28; i++) {
      const fx = rand() * w;
      const fy = h * (0.37 + rand() * 0.10);
      const rx = 6 + rand() * 5;
      const ry = rx / zScale;
      this._drawWrapped(w, (ox) => {
        ctx.fillStyle = 'rgba(42, 74, 82, 0.55)';
        ctx.beginPath();
        ctx.ellipse(fx + ox, fy, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  /**
   * L4 Foreground Framing (`z = +2.8`): cleanly masked, dark-silhouette cut-paper fern
   * cluster tucked strictly into the extreme bottom-left / bottom-right 8% corners.
   */
  private _paintCornerCutPaperFern(): THREE.CanvasTexture {
    const w = 512;
    const h = 512;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, w, h);

    const drawSilhouetteFrond = (
      x0: number,
      y0: number,
      x1: number,
      y1: number,
      fillCol: string,
      rimCol: string,
      leaves: number
    ) => {
      const cx = (x0 + x1) * 0.5 + 18;
      const cy = (y0 + y1) * 0.5 - 32;

      ctx.strokeStyle = fillCol;
      ctx.lineWidth = 9;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(cx, cy, x1, y1);
      ctx.stroke();

      for (let i = 1; i <= leaves; i++) {
        const u = i / (leaves + 0.5);
        const inv = 1 - u;
        const px = inv * inv * x0 + 2 * inv * u * cx + u * u * x1;
        const py = inv * inv * y0 + 2 * inv * u * cy + u * u * y1;
        const rw = (1 - u * 0.42) * 44;
        const rh = rw * 0.34;
        for (const s of [-1, 1]) {
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(s * 0.72 - 0.55);
          ctx.fillStyle = fillCol;
          ctx.beginPath();
          ctx.ellipse(s * rw * 0.52, 0, rw * 0.62, rh, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = rimCol;
          ctx.lineWidth = 1.6;
          ctx.stroke();
          ctx.restore();
        }
      }
    };

    // Tucked strictly in extreme bottom-left corner of the tile
    drawSilhouetteFrond(8, 504, 245, 295, '#13202B', 'rgba(84, 126, 146, 0.24)', 7);
    drawSilhouetteFrond(0, 496, 175, 220, '#192A38', 'rgba(98, 144, 162, 0.22)', 6);
    // Small layered cut-paper corner base disc
    this._drawCardstockDisc(ctx, 38, 488, 62, '#101C26', '#1A2D3B');

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  applyMood(mood: JourneyMoodSample): void {
    this.skyOverlayMat.uniforms.uTop.value.set(mood.skyTopHex);
    this.skyOverlayMat.uniforms.uMid.value.set(mood.skyMidHex);
    this.skyOverlayMat.uniforms.uHorizon.value.set(mood.skyHorizonHex);
    this.sunHaloMat.opacity = mood.sunHaloOpacity;
    this.l1Mat.color.set(mood.l1TintHex);
    this.l2Mat.color.set(mood.l2TintHex);
    this.l3Mat.color.set(mood.l3TintHex);
    this.fireflyMat.opacity = mood.fireflyGlow * 0.85;
    this.moteMat.opacity = 0.28 * (1 - mood.duskFactor * 0.4);
  }

  update(t: number, scrollX = 0, particleCues: JourneyParticleCue[] = [], camera?: THREE.PerspectiveCamera): void {
    for (const l of this.layers) {
      l.tex.offset.x = (scrollX * l.speed) / l.worldUnitsPerTile;
      if (l.swayAmp && l.swayFreq) {
        l.mesh.position.y = l.baseY + Math.sin(t * l.swayFreq) * l.swayAmp;
      }
    }

    // Keep L4 corner ferns strictly anchored in extreme bottom-left/right 8% viewport corners!
    if (camera && camera.position.z > 4.2) {
      const planeZ = 2.8;
      const dz = Math.max(2.0, camera.position.z - planeZ);
      const halfH = dz * Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
      const halfW = halfH * camera.aspect;
      // Size each corner accent so leaves hug strictly the extreme bottom-left & bottom-right 8% viewport corners
      const size = halfH * 0.56;
      const swayX = Math.sin(scrollX * PARALLAX_SPEEDS.L4 * 0.35) * (size * 0.04);
      const lookDir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
      const centerAtZ = camera.position.clone().addScaledVector(lookDir, dz / Math.max(0.25, -lookDir.z));

      this.cornerLeft.visible = true;
      this.cornerRight.visible = true;
      this.cornerLeft.scale.set(size, size, 1);
      this.cornerRight.scale.set(-size, size, 1);
      this.cornerLeft.position.set(centerAtZ.x - halfW + size * 0.46 - swayX, centerAtZ.y - halfH + size * 0.48, planeZ);
      this.cornerRight.position.set(centerAtZ.x + halfW - size * 0.46 - swayX, centerAtZ.y - halfH + size * 0.48, planeZ);
      this.cornerLeft.rotation.z = Math.sin(t * 0.92) * 0.025;
      this.cornerRight.rotation.z = -Math.sin(t * 0.92 + 0.7) * 0.025;
    } else {
      this.cornerLeft.visible = false;
      this.cornerRight.visible = false;
    }

    this.sunHaloMesh.position.y = 5.2 + Math.sin(t * 0.35) * 0.10;

    for (let i = 0; i < this.moteData.length; i++) {
      const m = this.moteData[i];
      const depthSpeed = 0.25 + (m.z + 6.5) * 0.08;
      let mx = m.x - scrollX * depthSpeed + Math.cos(t * m.speed * 2.0 + m.phase) * 0.22;
      mx = ((((mx + 8) % 16) + 16) % 16) - 8;
      const my = m.y + Math.sin(t * m.speed * 3.0 + m.phase) * 0.24;
      this.dummy.position.set(mx, my, m.z);
      this.dummy.scale.setScalar(m.scale);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.updateMatrix();
      this.floatingMotes.setMatrixAt(i, this.dummy.matrix);
    }
    this.floatingMotes.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < this.fireflyData.length; i++) {
      const f = this.fireflyData[i];
      const twinkle = 0.5 + 0.5 * Math.sin(t * 3.8 + f.phase);
      const fx = f.x + Math.sin(t * f.speed + f.phase) * 0.45;
      const fy = f.y + Math.cos(t * f.speed * 1.3 + f.phase) * 0.28;
      this.dummy.position.set(fx, fy, f.z);
      this.dummy.scale.setScalar(f.scale * (0.45 + twinkle * 0.95));
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.updateMatrix();
      this.fireflies.setMatrixAt(i, this.dummy.matrix);
    }
    this.fireflies.instanceMatrix.needsUpdate = true;

    let pIdx = 0;
    for (const cue of particleCues) {
      const count = cue.kind === 'dust' ? 8 : 6;
      for (let k = 0; k < count && pIdx < this.particleCount; k++) {
        const life = (t * (cue.kind === 'dust' ? 1.85 : 1.35) + k * (1 / count)) % 1.0;
        const angle = (k / count) * Math.PI * 2 + cue.x * 1.7;
        const fade = Math.sin(life * Math.PI) * cue.intensity;
        let px = cue.x;
        let py = cue.y;
        let scale = fade * 0.85;
        if (cue.kind === 'dust') {
          px += Math.cos(angle) * (0.10 + life * 0.42) - life * 0.18;
          py += Math.abs(Math.sin(angle)) * (0.04 + life * 0.22);
          scale = fade * (0.55 + life * 0.90);
          this.particles.setColorAt(pIdx, this.dustColor);
        } else if (cue.kind === 'petal') {
          px += Math.cos(angle + t * 0.8) * (0.18 + life * 0.62);
          py += life * 0.58 + Math.sin(life * Math.PI * 2) * 0.08;
          scale = fade * 0.65;
          this.particles.setColorAt(pIdx, this.petalPalette[k % this.petalPalette.length]);
        } else {
          px += Math.cos(angle) * (0.28 + life * 0.55);
          py += Math.sin(angle) * (0.22 + life * 0.35);
          scale = fade * 0.50;
          this.particles.setColorAt(pIdx, this.petalPalette[(k + 1) % this.petalPalette.length]);
        }
        this.dummy.position.set(px, py, cue.z);
        this.dummy.scale.setScalar(Math.max(0.001, scale));
        this.dummy.rotation.set(0, 0, t * 2.0 + k);
        this.dummy.updateMatrix();
        this.particles.setMatrixAt(pIdx, this.dummy.matrix);
        pIdx++;
      }
    }
    for (let i = pIdx; i < this.particleCount; i++) {
      this.dummy.scale.setScalar(0);
      this.dummy.updateMatrix();
      this.particles.setMatrixAt(i, this.dummy.matrix);
    }
    this.particles.instanceMatrix.needsUpdate = true;
    if (this.particles.instanceColor) this.particles.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    this.textures.forEach((t) => t.dispose());
    this.geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
  }
}
