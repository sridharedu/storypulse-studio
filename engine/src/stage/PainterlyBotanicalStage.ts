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
 * Colorful 5-Layer (L0–L4) Infinite-Parallax Rainbow Paper-Craft World.
 * - Fixed-horizon rainbow paper arch & sun halo (never slides off-frame!).
 * - Independent seamless drifting translucent clouds (L0b).
 * - Fibrous gouache cardstock grain, rim highlights, and inner drop shadows on all layers.
 * - Dappled sunlit trail pools, wind-swaying canopies, sweeping corner foreground ferns.
 * - Time-of-day mood grading + twilight glowing fireflies + deterministic paper-punch particles.
 */
export class PainterlyBotanicalStage {
  readonly group = new THREE.Group();
  private readonly textures: THREE.Texture[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly layers: ParallaxPlane[] = [];

  private readonly skyTintMat: THREE.MeshBasicMaterial;
  private readonly skyOverlayMat: THREE.ShaderMaterial;
  private readonly sunHaloMat: THREE.MeshBasicMaterial;
  private readonly sunHaloMesh: THREE.Mesh;
  private readonly l1Mat: THREE.MeshBasicMaterial;
  private readonly l2Mat: THREE.MeshBasicMaterial;
  private readonly l3Mat: THREE.MeshStandardMaterial;
  private readonly l4Mat: THREE.MeshBasicMaterial;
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
  private readonly dustColor = new THREE.Color('#F7E8CF');
  private readonly petalPalette = [
    new THREE.Color('#FF9E8A'),
    new THREE.Color('#FFD966'),
    new THREE.Color('#8CE0B5'),
    new THREE.Color('#8FD3FF'),
    new THREE.Color('#D1B3FF'),
  ];
  private readonly dummy = new THREE.Object3D();

  constructor(maxAnisotropy = 4) {
    const aniso = Math.max(1, maxAnisotropy);

    // ─── L0: Fixed-Horizon Luminous Sky Gradient Shader + Anchored Rainbow Paper Arch ───
    const skyGeo = new THREE.PlaneGeometry(78, 28);
    this.skyOverlayMat = new THREE.ShaderMaterial({
      depthWrite: false,
      fog: false,
      uniforms: {
        uTop: { value: new THREE.Color('#5C6EC2') },
        uMid: { value: new THREE.Color('#5CBBE2') },
        uHorizon: { value: new THREE.Color('#FFE099') },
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
        void main() {
          float y = clamp(vUv.y, 0.0, 1.0);
          vec3 col = y > 0.48
            ? mix(uMid, uTop, smoothstep(0.48, 0.96, y))
            : mix(uHorizon, uMid, smoothstep(0.08, 0.48, y));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const skyMesh = new THREE.Mesh(skyGeo, this.skyOverlayMat);
    skyMesh.position.set(0, 7.2, -26.5);
    this.group.add(skyMesh);
    this.geometries.push(skyGeo);
    this.materials.push(this.skyOverlayMat);

    // Anchored glowing golden sun halo (never wraps!)
    const sunTex = this._paintSunHaloTexture();
    const sunGeo = new THREE.PlaneGeometry(24, 16);
    this.sunHaloMat = new THREE.MeshBasicMaterial({
      map: sunTex,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      fog: false,
    });
    this.sunHaloMesh = new THREE.Mesh(sunGeo, this.sunHaloMat);
    this.sunHaloMesh.position.set(0, 6.2, -25.4);
    this.group.add(this.sunHaloMesh);
    this.geometries.push(sunGeo);
    this.materials.push(this.sunHaloMat);
    this.textures.push(sunTex);

    // Anchored pastel rainbow paper-cut arch (stays framed behind the clearing!)
    const archTex = this._paintAnchoredRainbowArch();
    const archGeo = new THREE.PlaneGeometry(34, 15.5);
    this.skyTintMat = new THREE.MeshBasicMaterial({
      map: archTex,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      fog: false,
    });
    const archMesh = new THREE.Mesh(archGeo, this.skyTintMat);
    archMesh.position.set(0, 5.2, -24.6);
    this.group.add(archMesh);
    this.geometries.push(archGeo);
    this.materials.push(this.skyTintMat);
    this.textures.push(archTex);

    // ─── L0b: Independent Drifting Paper-Cut Clouds (z = -22.2, 0.055x) ───
    const cloudTex = this._paintL0Clouds();
    cloudTex.anisotropy = aniso;
    cloudTex.wrapS = THREE.RepeatWrapping;
    cloudTex.wrapT = THREE.ClampToEdgeWrapping;
    const cloudW = 68;
    const cloudTileW = 34;
    cloudTex.repeat.set(cloudW / cloudTileW, 1);
    const cloudGeo = new THREE.PlaneGeometry(cloudW, 12.0);
    const cloudMat = new THREE.MeshBasicMaterial({
      map: cloudTex,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      fog: false,
    });
    const cloudMesh = new THREE.Mesh(cloudGeo, cloudMat);
    cloudMesh.position.set(0, 8.2, -22.2);
    this.group.add(cloudMesh);
    this._track(cloudMesh, cloudGeo, cloudMat, cloudTex, 0.055, cloudTileW, 8.2);

    // ─── L1: Far Painted Rainbow Hills & Distant Dot Trees (z = -16, 0.16x) ───
    const l1Tex = this._paintL1FarHills();
    l1Tex.anisotropy = aniso;
    l1Tex.wrapS = THREE.RepeatWrapping;
    l1Tex.wrapT = THREE.ClampToEdgeWrapping;
    const l1W = 54;
    const l1TileW = 18;
    l1Tex.repeat.set(l1W / l1TileW, 1);
    const l1Geo = new THREE.PlaneGeometry(l1W, 10.6);
    this.l1Mat = new THREE.MeshBasicMaterial({
      map: l1Tex,
      color: new THREE.Color('#FFFFFF'),
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    const l1Mesh = new THREE.Mesh(l1Geo, this.l1Mat);
    l1Mesh.position.set(0, 4.9, -16);
    this.group.add(l1Mesh);
    this._track(l1Mesh, l1Geo, this.l1Mat, l1Tex, PARALLAX_SPEEDS.L1, l1TileW, 4.9);

    // ─── L2: Mid Colorful Botanical Forest & Blossoms (z = -9.2, 0.38x) ───
    const l2Tex = this._paintL2MidForest();
    l2Tex.anisotropy = aniso;
    l2Tex.wrapS = THREE.RepeatWrapping;
    l2Tex.wrapT = THREE.ClampToEdgeWrapping;
    const l2W = 42;
    const l2TileW = 14;
    l2Tex.repeat.set(l2W / l2TileW, 1);
    const l2Geo = new THREE.PlaneGeometry(l2W, 9.2);
    this.l2Mat = new THREE.MeshBasicMaterial({
      map: l2Tex,
      color: new THREE.Color('#FFFFFF'),
      transparent: true,
      depthWrite: false,
      fog: true,
    });
    const l2Mesh = new THREE.Mesh(l2Geo, this.l2Mat);
    l2Mesh.position.set(0, 4.55, -9.2);
    this.group.add(l2Mesh);
    this._track(l2Mesh, l2Geo, this.l2Mat, l2Tex, PARALLAX_SPEEDS.L2, l2TileW, 4.55, 0.018, 0.72);

    // ─── L3: Tactile Rainbow Meadow Ground Path + Dappled Sunbeam Pools (y = 0, 1.00x) ───
    const l3Tex = this._paintL3GroundPath();
    l3Tex.anisotropy = aniso;
    l3Tex.wrapS = THREE.RepeatWrapping;
    l3Tex.wrapT = THREE.ClampToEdgeWrapping;
    const l3W = 64;
    const l3TileW = 8.0;
    l3Tex.repeat.set(l3W / l3TileW, 1);
    const l3Geo = new THREE.PlaneGeometry(l3W, 42);
    l3Geo.rotateX(-Math.PI * 0.5);
    this.l3Mat = new THREE.MeshStandardMaterial({
      map: l3Tex,
      color: new THREE.Color('#FFFFFF'),
      roughness: 0.94,
      metalness: 0.0,
      envMapIntensity: 0.14,
    });
    const l3Mesh = new THREE.Mesh(l3Geo, this.l3Mat);
    l3Mesh.position.set(0, 0, -1.0);
    l3Mesh.receiveShadow = true;
    this.group.add(l3Mesh);
    this._track(l3Mesh, l3Geo, this.l3Mat, l3Tex, PARALLAX_SPEEDS.L3, l3TileW, 0);

    // ─── L4: Rooted Foreground Colorful Botanical Framing (z = +5.0, 1.42x) ───
    const l4Tex = this._paintL4Foreground();
    l4Tex.anisotropy = aniso;
    l4Tex.wrapS = THREE.RepeatWrapping;
    l4Tex.wrapT = THREE.ClampToEdgeWrapping;
    const l4W = 36;
    const l4TileW = 12.0;
    l4Tex.repeat.set(l4W / l4TileW, 1);
    const l4Geo = new THREE.PlaneGeometry(l4W, 1.05);
    this.l4Mat = new THREE.MeshBasicMaterial({
      map: l4Tex,
      color: new THREE.Color('#FFFFFF'),
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    const l4Mesh = new THREE.Mesh(l4Geo, this.l4Mat);
    l4Mesh.position.set(0, 0.49, 5.0);
    l4Mesh.renderOrder = 30;
    this.group.add(l4Mesh);
    this._track(l4Mesh, l4Geo, this.l4Mat, l4Tex, PARALLAX_SPEEDS.L4, l4TileW, 0.49, 0.025, 1.05);

    // Outer-corner framing botanical silhouettes subtly swaying at screen edges
    const cornerTex = this._paintCornerBranchSilhouette();
    const cornerGeo = new THREE.PlaneGeometry(2.8, 3.2);
    const cornerMat = new THREE.MeshBasicMaterial({
      map: cornerTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      fog: false,
    });
    this.cornerLeft = new THREE.Mesh(cornerGeo, cornerMat);
    this.cornerLeft.position.set(-4.35, 1.35, 4.9);
    this.cornerLeft.renderOrder = 31;
    this.cornerRight = new THREE.Mesh(cornerGeo, cornerMat);
    this.cornerRight.scale.x = -1;
    this.cornerRight.position.set(4.35, 1.35, 4.9);
    this.cornerRight.renderOrder = 31;
    this.group.add(this.cornerLeft, this.cornerRight);
    this.geometries.push(cornerGeo);
    this.materials.push(cornerMat);
    this.textures.push(cornerTex);

    // ─── Colorful Soft Bokeh / Paper Pollen Motes ───
    const moteGeo = new THREE.CircleGeometry(0.034, 12);
    this.moteMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const moteColors = [
      new THREE.Color('#FFF2B2'),
      new THREE.Color('#FFB299'),
      new THREE.Color('#A8E6CF'),
      new THREE.Color('#9ED8FF'),
      new THREE.Color('#DFBEFF'),
    ];
    const moteCount = 48;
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
        y: 0.28 + rand() * 3.8,
        z: -6.5 + rand() * 7.8,
        speed: 0.14 + rand() * 0.22,
        phase: rand() * Math.PI * 2,
        scale: 0.55 + rand() * 1.15,
      });
      this.floatingMotes.setColorAt(i, moteColors[i % moteColors.length]);
    }
    if (this.floatingMotes.instanceColor) {
      this.floatingMotes.instanceColor.needsUpdate = true;
    }
    this.group.add(this.floatingMotes);
    this.geometries.push(moteGeo);
    this.materials.push(this.moteMat);

    // ─── Warm Glowing Twilight Fireflies (emerge softly in Beats 4–5) ───
    const ffGeo = new THREE.CircleGeometry(0.052, 12);
    this.fireflyMat = new THREE.MeshBasicMaterial({
      color: 0xfff3a8,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const ffCount = 28;
    this.fireflies = new THREE.InstancedMesh(ffGeo, this.fireflyMat, ffCount);
    this.fireflies.frustumCulled = false;
    for (let i = 0; i < ffCount; i++) {
      this.fireflyData.push({
        x: (rand() - 0.5) * 13.0,
        y: 0.35 + rand() * 2.8,
        z: -4.2 + rand() * 5.2,
        speed: 0.45 + rand() * 0.65,
        phase: rand() * Math.PI * 2,
        scale: 0.6 + rand() * 1.1,
      });
    }
    this.group.add(this.fireflies);
    this.geometries.push(ffGeo);
    this.materials.push(this.fireflyMat);

    // ─── Deterministic Paper-Punch Particles (footfall dust, laugh petals, bird sparkles) ───
    const pGeo = new THREE.CircleGeometry(0.048, 12);
    const pMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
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

  /** Subtle tactile fibrous cardstock grain stamp overlaid on painted canvas textures. */
  private _applyPaperGrain(ctx: CanvasRenderingContext2D, w: number, h: number, seedBase: number, strength = 0.045): void {
    let seed = seedBase;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    ctx.save();
    for (let i = 0; i < Math.min(2400, Math.floor((w * h) / 280)); i++) {
      const x = rand() * w;
      const y = rand() * h;
      const light = rand() > 0.48;
      ctx.fillStyle = light ? `rgba(255,250,238,${strength})` : `rgba(42,32,54,${strength * 0.85})`;
      ctx.fillRect(x, y, 2, 2);
    }
    ctx.restore();
  }

  private _paintSunHaloTexture(): THREE.CanvasTexture {
    const w = 512;
    const h = 384;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(w * 0.5, h * 0.58, 12, w * 0.5, h * 0.58, w * 0.46);
    g.addColorStop(0.0, 'rgba(255, 251, 224, 0.92)');
    g.addColorStop(0.22, 'rgba(255, 232, 162, 0.55)');
    g.addColorStop(0.55, 'rgba(255, 200, 148, 0.16)');
    g.addColorStop(1.0, 'rgba(255, 200, 148, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private _paintAnchoredRainbowArch(): THREE.CanvasTexture {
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
      { r: 515, col: 'rgba(238, 114, 112, 0.34)', rim: 'rgba(255, 225, 205, 0.25)' },
      { r: 481, col: 'rgba(248, 198, 92, 0.36)', rim: 'rgba(255, 245, 200, 0.25)' },
      { r: 447, col: 'rgba(116, 208, 142, 0.34)', rim: 'rgba(225, 255, 228, 0.22)' },
      { r: 413, col: 'rgba(92, 188, 238, 0.34)', rim: 'rgba(220, 244, 255, 0.22)' },
      { r: 379, col: 'rgba(164, 122, 218, 0.30)', rim: 'rgba(238, 224, 255, 0.20)' },
    ];
    for (const b of bands) {
      ctx.beginPath();
      ctx.arc(cx, cy, b.r, Math.PI, Math.PI * 2);
      ctx.strokeStyle = b.col;
      ctx.lineWidth = 34;
      ctx.stroke();

      // Subtle paper-cut top edge rim highlight
      ctx.beginPath();
      ctx.arc(cx, cy, b.r + 16, Math.PI, Math.PI * 2);
      ctx.strokeStyle = b.rim;
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private _paintL0Clouds(): THREE.CanvasTexture {
    const w = 1280;
    const h = 360;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, w, h);

    const clouds = [
      { x: 165, y: 175, s: 1.12 },
      { x: 495, y: 120, s: 0.92 },
      { x: 845, y: 190, s: 1.18 },
      { x: 1110, y: 135, s: 0.82 },
    ];
    for (const cl of clouds) {
      this._drawWrapped(w, (ox) => {
        ctx.save();
        ctx.translate(cl.x + ox, cl.y);
        ctx.scale(cl.s, cl.s);
        // Subtle soft underside shadow
        ctx.fillStyle = 'rgba(222, 198, 226, 0.38)';
        ctx.beginPath();
        ctx.arc(0, 9, 40, 0, Math.PI * 2);
        ctx.arc(40, -5, 46, 0, Math.PI * 2);
        ctx.arc(84, 5, 36, 0, Math.PI * 2);
        ctx.arc(-36, 15, 29, 0, Math.PI * 2);
        ctx.fill();
        // Bright sunlit paper cloud face
        ctx.fillStyle = 'rgba(255, 250, 238, 0.82)';
        ctx.beginPath();
        ctx.arc(0, 0, 38, 0, Math.PI * 2);
        ctx.arc(38, -14, 44, 0, Math.PI * 2);
        ctx.arc(82, -4, 34, 0, Math.PI * 2);
        ctx.arc(-36, 8, 28, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private _paintL1FarHills(): THREE.CanvasTexture {
    const w = 1536;
    const h = 560;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, w, h);

    const drawHillWave = (
      baseY: number,
      amp1: number,
      amp2: number,
      phase: number,
      color: string,
      rimColor: string
    ) => {
      // Soft top rim highlight mimicking cut cardstock bevel
      ctx.beginPath();
      for (let x = 0; x <= w; x += 12) {
        const a = (x / w) * Math.PI * 2;
        const y = baseY + Math.sin(a * 2 + phase) * amp1 + Math.cos(a * 3 - phase * 0.7) * amp2;
        if (x === 0) ctx.moveTo(x, y - 3);
        else ctx.lineTo(x, y - 3);
      }
      ctx.strokeStyle = rimColor;
      ctx.lineWidth = 4;
      ctx.stroke();

      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w; x += 12) {
        const a = (x / w) * Math.PI * 2;
        const y = baseY + Math.sin(a * 2 + phase) * amp1 + Math.cos(a * 3 - phase * 0.7) * amp2;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();
    };

    drawHillWave(h * 0.56, 48, 22, 0.2, 'rgba(148, 108, 198, 0.84)', 'rgba(235, 212, 255, 0.35)');
    drawHillWave(h * 0.67, 40, 18, 1.9, 'rgba(72, 152, 182, 0.88)', 'rgba(195, 238, 250, 0.35)');
    drawHillWave(h * 0.77, 30, 15, 3.6, 'rgba(82, 184, 146, 0.94)', 'rgba(210, 250, 226, 0.35)');

    // Tactile pastel lollipop paper-dot trees scattered along crests
    const farDots = [
      { x: 110, y: 315, r: 24, col: '#F28B82' },
      { x: 260, y: 295, r: 28, col: '#F7C85B' },
      { x: 485, y: 355, r: 22, col: '#B388EB' },
      { x: 690, y: 332, r: 30, col: '#69C6B8' },
      { x: 920, y: 302, r: 26, col: '#F59F76' },
      { x: 1140, y: 342, r: 25, col: '#95D66D' },
      { x: 1355, y: 312, r: 29, col: '#84B6F4' },
    ];
    for (const d of farDots) {
      this._drawWrapped(w, (ox) => {
        ctx.fillStyle = 'rgba(76, 68, 108, 0.45)';
        ctx.fillRect(d.x + ox - 3, d.y, 6, 65);
        // Subtle drop shadow under paper circle
        ctx.fillStyle = 'rgba(34, 24, 52, 0.16)';
        ctx.beginPath();
        ctx.arc(d.x + ox + 3, d.y + 4, d.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = d.col;
        ctx.globalAlpha = 0.82;
        ctx.beginPath();
        ctx.arc(d.x + ox, d.y, d.r, 0, Math.PI * 2);
        ctx.fill();
        // Tiny warm highlight crescent
        ctx.fillStyle = 'rgba(255, 250, 232, 0.35)';
        ctx.beginPath();
        ctx.arc(d.x + ox - d.r * 0.25, d.y - d.r * 0.25, d.r * 0.45, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1.0;
      });
    }

    this._applyPaperGrain(ctx, w, h, 7711, 0.03);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private _paintL2MidForest(): THREE.CanvasTexture {
    const w = 1536;
    const h = 640;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, w, h);

    const groves = [
      { x: 145, y: 240, r: 105, cols: ['#3BA673', '#61C27A', '#F2C14E'], tw: 20 },
      { x: 385, y: 295, r: 88, cols: ['#EE7762', '#F7B05B', '#FFD166'], tw: 16 },
      { x: 640, y: 255, r: 98, cols: ['#38A3A5', '#57CC99', '#80ED99'], tw: 18 },
      { x: 925, y: 278, r: 92, cols: ['#9B6CC7', '#C084E8', '#F29BB2'], tw: 17 },
      { x: 1175, y: 235, r: 108, cols: ['#42B370', '#8BD159', '#F5C445'], tw: 21 },
      { x: 1405, y: 295, r: 82, cols: ['#4EA8DE', '#56CFE1', '#80FFDB'], tw: 15 },
    ];

    let seed = 4423;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (const g of groves) {
      this._drawWrapped(w, (ox) => {
        const tx = g.x + ox;
        // Gently tapering warm plum-bark trunk
        ctx.fillStyle = '#5B435D';
        ctx.beginPath();
        ctx.moveTo(tx - g.tw * 0.42, g.y + 35);
        ctx.lineTo(tx + g.tw * 0.42, g.y + 35);
        ctx.lineTo(tx + g.tw * 0.78, h);
        ctx.lineTo(tx - g.tw * 0.78, h);
        ctx.closePath();
        ctx.fill();

        // Hanging blossom vine garland beneath canopy
        ctx.strokeStyle = 'rgba(72, 132, 98, 0.55)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(tx - g.r * 0.42, g.y + 22);
        ctx.lineTo(tx - g.r * 0.42, g.y + g.r * 0.92);
        ctx.moveTo(tx + g.r * 0.40, g.y + 18);
        ctx.lineTo(tx + g.r * 0.40, g.y + g.r * 0.85);
        ctx.stroke();

        // Layered matte paper-dot foliage clusters with painted inner drop shadows & top rim highlights
        const count = 9;
        for (let i = 0; i < count; i++) {
          const ang = (i / count) * Math.PI * 2;
          const dist = g.r * (0.28 + 0.34 * ((i % 3) / 2));
          const lx = tx + Math.cos(ang) * dist;
          const ly = g.y + Math.sin(ang) * dist * 0.78;
          const lr = g.r * (0.36 + 0.14 * ((i + 1) % 2));

          ctx.fillStyle = 'rgba(28, 22, 42, 0.16)';
          ctx.beginPath();
          ctx.arc(lx + 4, ly + 6, lr, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = g.cols[i % g.cols.length];
          ctx.globalAlpha = 0.92;
          ctx.beginPath();
          ctx.arc(lx, ly, lr, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = 'rgba(255, 250, 232, 0.30)';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(lx, ly, lr - 1.5, Math.PI * 1.05, Math.PI * 1.85);
          ctx.stroke();
          ctx.globalAlpha = 1.0;
        }

        // Tactile blossom accent dots tucked in canopy
        for (let b = 0; b < 5; b++) {
          const bx = tx + (b - 2) * g.r * 0.32;
          const by = g.y + Math.sin(b * 2.1) * g.r * 0.36;
          ctx.fillStyle = '#FFF4D8';
          ctx.globalAlpha = 0.85;
          ctx.beginPath();
          ctx.arc(bx, by, 7 + (b % 3) * 2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1.0;
      });
    }

    // Dense rolling rainbow meadow bushes covering every trunk base
    const bushCols = ['#3DA875', '#5FC279', '#8FD16A', '#F4C14F', '#EE7B66', '#4CA9D4', '#A278D2'];
    for (let bx = 24; bx < w; bx += 68) {
      const col = bushCols[Math.floor(rand() * bushCols.length)];
      const br = 48 + rand() * 34;
      this._drawWrapped(w, (ox) => {
        ctx.fillStyle = 'rgba(24, 34, 42, 0.14)';
        ctx.beginPath();
        ctx.arc(bx + ox + 4, h + 1, br, Math.PI, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = col;
        ctx.globalAlpha = 0.96;
        ctx.beginPath();
        ctx.arc(bx + ox, h - 2, br, Math.PI, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1.0;
      });
    }

    const rimG = ctx.createLinearGradient(0, h - 56, 0, h);
    rimG.addColorStop(0.0, 'rgba(72, 178, 128, 0.0)');
    rimG.addColorStop(0.55, 'rgba(66, 170, 126, 0.90)');
    rimG.addColorStop(1.0, 'rgba(58, 158, 124, 1.0)');
    ctx.fillStyle = rimG;
    ctx.fillRect(0, h - 56, w, 56);

    // Zero-seam bottom fade to alpha 0
    ctx.save();
    ctx.globalCompositeOperation = 'destination-in';
    const bFade = ctx.createLinearGradient(0, h * 0.90, 0, h);
    bFade.addColorStop(0.0, 'rgba(0,0,0,1)');
    bFade.addColorStop(1.0, 'rgba(0,0,0,0)');
    ctx.fillStyle = bFade;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private _paintL3GroundPath(): THREE.CanvasTexture {
    const w = 1024;
    const h = 2048;
    const tileWWorld = 8.0;
    const tileZWorld = 42.0;
    // World-space Z-to-X stretch factor per texel so circles stay perfectly round on the ground plane
    const zScale = (tileZWorld / h) / (tileWWorld / w);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;

    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0.0, '#36947A');
    g.addColorStop(0.28, '#46AA7E');
    g.addColorStop(0.45, '#68C284');
    g.addColorStop(0.50, '#F3CA8B');
    g.addColorStop(0.60, '#EAB87D');
    g.addColorStop(0.66, '#6AC182');
    g.addColorStop(0.84, '#43A37C');
    g.addColorStop(1.0, '#2E7D6A');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Tactile matte cardstock grain speckles
    let seed = 4123;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 4200; i++) {
      const x = rand() * w;
      const y = rand() * h;
      const a = 0.035 + rand() * 0.055;
      ctx.fillStyle = rand() > 0.5 ? `rgba(255,248,225,${a})` : `rgba(34,58,52,${a})`;
      ctx.fillRect(x, y, 2, 1.5);
    }

    // Dappled warm sunlight pools drifting along the path for effortless speed readability
    for (let px = 80; px < w; px += 256) {
      const py = h * (0.54 + Math.sin(px * 0.02) * 0.02);
      const rx = 118;
      const ry = (rx * 0.62) / zScale;
      this._drawWrapped(w, (ox) => {
        ctx.save();
        ctx.translate(px + ox, py);
        ctx.scale(1, ry / rx);
        const sg = ctx.createRadialGradient(0, 0, 8, 0, 0, rx);
        sg.addColorStop(0, 'rgba(255, 248, 210, 0.28)');
        sg.addColorStop(1, 'rgba(255, 248, 210, 0.0)');
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.arc(0, 0, rx, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });
    }

    // Colorful periodic wildflower dots flanking both sides of the sand trail (aspect-compensated circles)
    const flowerCols = ['#E8624B', '#F2B938', '#45A7D5', '#8D6CC1', '#FFF3D4'];
    for (let i = 0; i < 64; i++) {
      const fx = rand() * w;
      const band = i % 2 === 0 ? 0.36 + rand() * 0.11 : 0.62 + rand() * 0.08;
      const fy = h * band;
      const rx = 7.5 + rand() * 6.5;
      const ry = rx / zScale;
      const col = flowerCols[i % flowerCols.length];
      this._drawWrapped(w, (ox) => {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.ellipse(fx + ox, fy, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFF7DE';
        ctx.beginPath();
        ctx.ellipse(fx + ox, fy, rx * 0.38, ry * 0.38, 0, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    // Warm beveled stepping stones down center trail (natural flat river-stone proportions)
    for (let sx = 64; sx < w; sx += 128) {
      const sy = h * (0.55 + (rand() - 0.5) * 0.025);
      const sw = 30 + rand() * 18;
      const sh = (sw * 0.54) / zScale;
      this._drawWrapped(w, (ox) => {
        ctx.fillStyle = 'rgba(130, 88, 52, 0.18)';
        ctx.beginPath();
        ctx.ellipse(sx + ox + 2, sy + 1.5, sw, sh, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255, 240, 208, 0.64)';
        ctx.beginPath();
        ctx.ellipse(sx + ox, sy, sw, sh, 0, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private _paintL4Foreground(): THREE.CanvasTexture {
    const w = 1536;
    const h = 340;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, w, h);

    const drawFern = (x0: number, len: number, lean: number, color: string) => {
      this._drawWrapped(w, (ox) => {
        const bx = x0 + ox;
        const by = h - 4;
        const tipX = bx + Math.sin(lean) * len;
        const tipY = by - Math.cos(lean) * len;
        const ctrlX = bx + Math.sin(lean * 0.45) * len * 0.55;
        const ctrlY = by - len * 0.58;

        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = 7;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(bx, by + 6);
        ctx.quadraticCurveTo(ctrlX, ctrlY, tipX, tipY);
        ctx.stroke();

        ctx.fillStyle = color;
        ctx.globalAlpha = 0.94;
        const steps = 8;
        for (let i = 1; i <= steps; i++) {
          const u = i / (steps + 0.5);
          const inv = 1 - u;
          const px = inv * inv * bx + 2 * inv * u * ctrlX + u * u * tipX;
          const py = inv * inv * by + 2 * inv * u * ctrlY + u * u * tipY;
          const rw = (1 - u * 0.46) * 28;
          const rh = rw * 0.36;
          for (const s of [-1, 1]) {
            ctx.save();
            ctx.translate(px, py);
            ctx.rotate(lean * 0.8 + s * 0.92);
            ctx.beginPath();
            ctx.ellipse(s * rw * 0.56, 0, rw * 0.66, rh, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        }
        ctx.restore();
      });
    };

    const drawGrassTuft = (x0: number, radius: number, col: string) => {
      this._drawWrapped(w, (ox) => {
        ctx.fillStyle = col;
        ctx.globalAlpha = 0.92;
        ctx.beginPath();
        ctx.arc(x0 + ox, h + 6, radius, Math.PI, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1.0;
      });
    };

    const drawBlossomDot = (x0: number, stemH: number, col: string) => {
      this._drawWrapped(w, (ox) => {
        const bx = x0 + ox;
        ctx.strokeStyle = '#2C6C60';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(bx, h + 2);
        ctx.lineTo(bx + 4, h - stemH);
        ctx.stroke();
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(bx + 4, h - stemH, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFF4D8';
        ctx.beginPath();
        ctx.arc(bx + 4, h - stemH, 4, 0, Math.PI * 2);
        ctx.fill();
      });
    };

    drawFern(135, 235, 0.44, '#2E7668');
    drawFern(215, 185, -0.38, '#62407B');
    drawFern(745, 210, 0.50, '#2E7668');
    drawFern(1245, 230, -0.44, '#82416E');
    drawFern(1340, 190, 0.38, '#2E6E6C');

    drawGrassTuft(75, 58, '#368770');
    drawGrassTuft(190, 50, '#583F74');
    drawGrassTuft(420, 44, '#3A8B70');
    drawGrassTuft(705, 54, '#34836E');
    drawGrassTuft(965, 48, '#7D4264');
    drawGrassTuft(1290, 58, '#368570');
    drawGrassTuft(1465, 50, '#543E74');

    drawBlossomDot(112, 92, '#F2B938');
    drawBlossomDot(436, 78, '#E8624B');
    drawBlossomDot(768, 86, '#45A7D5');
    drawBlossomDot(1266, 96, '#F2B938');

    ctx.save();
    ctx.globalCompositeOperation = 'destination-in';
    const footFade = ctx.createLinearGradient(0, h - 22, 0, h);
    footFade.addColorStop(0.0, 'rgba(0,0,0,1)');
    footFade.addColorStop(1.0, 'rgba(0,0,0,0)');
    ctx.fillStyle = footFade;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private _paintCornerBranchSilhouette(): THREE.CanvasTexture {
    const w = 512;
    const h = 512;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, w, h);

    // Sweeping layered botanical fern branch peeking in from outer bottom-left corner
    const branch = (x0: number, y0: number, x1: number, y1: number, color: string, leaves: number) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      const cx = (x0 + x1) * 0.5 + 32;
      const cy = (y0 + y1) * 0.5 - 45;
      ctx.quadraticCurveTo(cx, cy, x1, y1);
      ctx.stroke();

      ctx.fillStyle = color;
      for (let i = 1; i <= leaves; i++) {
        const u = i / (leaves + 0.6);
        const inv = 1 - u;
        const px = inv * inv * x0 + 2 * inv * u * cx + u * u * x1;
        const py = inv * inv * y0 + 2 * inv * u * cy + u * u * y1;
        const rw = (1 - u * 0.4) * 52;
        const rh = rw * 0.34;
        for (const s of [-1, 1]) {
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(s * 0.72 - 0.55);
          ctx.beginPath();
          ctx.ellipse(s * rw * 0.52, 0, rw * 0.62, rh, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
    };

    branch(-12, 505, 295, 195, '#2A6360', 7);
    branch(-18, 495, 200, 125, '#593B6E', 6);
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
    this.fireflyMat.opacity = mood.fireflyGlow * 0.88;
    this.moteMat.opacity = 0.42 * (1 - mood.duskFactor * 0.45);
  }

  /**
   * Advances infinite parallax scroll, wind sway, motes, twilight fireflies,
   * and deterministic paper-punch particles (dust puffs, laugh petals, sparkles).
   */
  update(t: number, scrollX = 0, particleCues: JourneyParticleCue[] = []): void {
    for (const l of this.layers) {
      l.tex.offset.x = (scrollX * l.speed) / l.worldUnitsPerTile;
      if (l.swayAmp && l.swayFreq) {
        l.mesh.position.y = l.baseY + Math.sin(t * l.swayFreq) * l.swayAmp;
      }
    }

    // Gentle breeze sway on outer corner framing branches
    this.cornerLeft.rotation.z = Math.sin(t * 0.95) * 0.032;
    this.cornerRight.rotation.z = -Math.sin(t * 0.95 + 0.7) * 0.032;

    // Subtle sky-arch parallax breathing (always stays framed!)
    this.sunHaloMesh.position.y = 6.2 + Math.sin(t * 0.35) * 0.12;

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

    // Update glowing twilight fireflies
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

    // Deterministic paper-punch particle pool derived purely from (t, cues)
    let pIdx = 0;
    for (const cue of particleCues) {
      const count = cue.kind === 'dust' ? 8 : 6;
      for (let k = 0; k < count && pIdx < this.particleCount; k++) {
        const life = ((t * (cue.kind === 'dust' ? 1.85 : 1.35) + k * (1 / count)) % 1.0);
        const angle = (k / count) * Math.PI * 2 + cue.x * 1.7;
        const fade = Math.sin(life * Math.PI) * cue.intensity;
        let px = cue.x;
        let py = cue.y;
        let scale = fade * 0.85;
        if (cue.kind === 'dust') {
          px += Math.cos(angle) * (0.10 + life * 0.42) - life * 0.18;
          py += Math.abs(Math.sin(angle)) * (0.04 + life * 0.22);
          scale = fade * (0.55 + life * 0.95);
          this.particles.setColorAt(pIdx, this.dustColor);
        } else if (cue.kind === 'petal') {
          px += Math.cos(angle + t * 0.8) * (0.18 + life * 0.62);
          py += life * 0.58 + Math.sin(life * Math.PI * 2) * 0.08;
          scale = fade * 0.68;
          this.particles.setColorAt(pIdx, this.petalPalette[k % this.petalPalette.length]);
        } else {
          px += Math.cos(angle) * (0.28 + life * 0.55);
          py += Math.sin(angle) * (0.22 + life * 0.35);
          scale = fade * 0.52;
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
