import * as THREE from 'three';
import { type SceneIR, type StageDepthPlaneSpec } from './schema';

export interface StageMoodPreset {
  id: string;
  skyTop: string;
  skyMid: string;
  skyHorizon: string;
  fogHex: string;
  fogDensity: number;
  keyHex: string;
  keyIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  rimHex: string;
  rimIntensity: number;
  l1Tint: string;
  l2Tint: string;
  l3Tint: string;
  sunOpacity: number;
  fireflyGlow: number;
  lutWarmth: number;
  lutContrast: number;
}

export const STAGE_MOOD_PRESETS: Record<string, StageMoodPreset> = {
  dawn_slate: {
    id: 'dawn_slate',
    skyTop: '#1A2D40',
    skyMid: '#28455C',
    skyHorizon: '#565A6D',
    fogHex: '#22384B',
    fogDensity: 0.016,
    keyHex: '#FFF0D6',
    keyIntensity: 1.55,
    hemiSky: '#82A4C0',
    hemiGround: '#1A2834',
    hemiIntensity: 0.42,
    rimHex: '#92BDD8',
    rimIntensity: 0.58,
    l1Tint: '#D8DFE8',
    l2Tint: '#E6E4DE',
    l3Tint: '#D8E0E4',
    sunOpacity: 0.40,
    fireflyGlow: 0.24,
    lutWarmth: 0.04,
    lutContrast: 1.05,
  },
  twilight_studio: {
    id: 'twilight_studio',
    skyTop: '#1D3346',
    skyMid: '#2B4A61',
    skyHorizon: '#4D6172',
    fogHex: '#243C4F',
    fogDensity: 0.014,
    keyHex: '#FFF2DC',
    keyIntensity: 1.62,
    hemiSky: '#8AB0CC',
    hemiGround: '#1F303C',
    hemiIntensity: 0.44,
    rimHex: '#84C2DA',
    rimIntensity: 0.62,
    l1Tint: '#DDE8EC',
    l2Tint: '#EAEAE4',
    l3Tint: '#DCE4E8',
    sunOpacity: 0.46,
    fireflyGlow: 0.28,
    lutWarmth: 0.02,
    lutContrast: 1.04,
  },
  cobra_dusk: {
    id: 'cobra_dusk',
    skyTop: '#1B233C',
    skyMid: '#313456',
    skyHorizon: '#634C5E',
    fogHex: '#282E48',
    fogDensity: 0.018,
    keyHex: '#FFE0B6',
    keyIntensity: 1.50,
    hemiSky: '#8E8BB8',
    hemiGround: '#1C2632',
    hemiIntensity: 0.40,
    rimHex: '#D89690',
    rimIntensity: 0.68,
    l1Tint: '#D2CDE0',
    l2Tint: '#E2D8DC',
    l3Tint: '#D0D2DA',
    sunOpacity: 0.50,
    fireflyGlow: 0.72,
    lutWarmth: 0.08,
    lutContrast: 1.07,
  },
  deep_twilight: {
    id: 'deep_twilight',
    skyTop: '#142032',
    skyMid: '#22354E',
    skyHorizon: '#444A68',
    fogHex: '#1C2D42',
    fogDensity: 0.020,
    keyHex: '#FFE8C8',
    keyIntensity: 1.46,
    hemiSky: '#7890BA',
    hemiGround: '#162430',
    hemiIntensity: 0.38,
    rimHex: '#7CC0D8',
    rimIntensity: 0.65,
    l1Tint: '#C2CBE0',
    l2Tint: '#D0D4E0',
    l3Tint: '#C8D2DA',
    sunOpacity: 0.36,
    fireflyGlow: 1.0,
    lutWarmth: 0.0,
    lutContrast: 1.08,
  },
  amber_lantern: {
    id: 'amber_lantern',
    skyTop: '#242234',
    skyMid: '#3E364D',
    skyHorizon: '#7A5854',
    fogHex: '#332C40',
    fogDensity: 0.016,
    keyHex: '#FFD59A',
    keyIntensity: 1.66,
    hemiSky: '#B292A2',
    hemiGround: '#24202B',
    hemiIntensity: 0.42,
    rimHex: '#F0AE68',
    rimIntensity: 0.72,
    l1Tint: '#E0D4DC',
    l2Tint: '#EDE2DC',
    l3Tint: '#DCD4D6',
    sunOpacity: 0.56,
    fireflyGlow: 0.92,
    lutWarmth: 0.14,
    lutContrast: 1.06,
  },
};

/**
 * Right-handed Blender (Z-up) -> Three.js (Y-up) coordinate handoff helper.
 */
export function blenderToThreePos(bx: number, by: number, bz: number): [number, number, number] {
  return [bx, bz, -by];
}

/**
 * Parametric ground heightfield y(x, z) matching SceneIR `ground_field`.
 */
export function sampleGroundHeightfield(
  field: SceneIR['stage']['ground_field'],
  x: number,
  z: number
): number {
  if (field === 'gentle_undulation') {
    return Math.sin(x * 0.28) * 0.05 + Math.cos(z * 0.35) * 0.04;
  }
  if (field === 'valley_bowl') {
    const r = Math.hypot(x * 0.12, z * 0.15);
    return Math.min(0.65, r * r * 0.28);
  }
  return 0;
}

interface TrackedPlane {
  mesh: THREE.Mesh;
  tex: THREE.CanvasTexture;
  parallaxWeight: number;
  worldUnitsPerTile: number;
  baseY: number;
  swayAmp: number;
  swayFreq: number;
}

/**
 * Universal v3.1 `ShadowboxStage`:
 * Builds M configurable parallax Z-planes, parametric ground surface, tactile matte-cardstock
 * twilight sky + modular paper-disc flora (ZERO stick/lollipop trees), and viewport-anchored
 * foreground corner silhouettes (`depthTest: false`).
 */
export class ShadowboxStage {
  readonly group = new THREE.Group();
  private readonly textures: THREE.Texture[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly planes: TrackedPlane[] = [];

  private readonly skyMat: THREE.ShaderMaterial;
  private readonly sunMat: THREE.MeshBasicMaterial;
  private readonly sunMesh: THREE.Mesh;
  private readonly archMat: THREE.MeshBasicMaterial;
  private readonly l1Mat: THREE.MeshBasicMaterial;
  private readonly l2Mat: THREE.MeshBasicMaterial;
  private readonly l3Mat: THREE.MeshStandardMaterial;
  private readonly cornerLeft: THREE.Mesh;
  private readonly cornerRight: THREE.Mesh;
  private readonly groundField: SceneIR['stage']['ground_field'];

  private readonly _lookDir = new THREE.Vector3();
  private readonly _centerAtZ = new THREE.Vector3();

  constructor(stageSpec: SceneIR['stage'], maxAnisotropy = 4) {
    this.groundField = stageSpec.ground_field;
    const aniso = Math.max(1, maxAnisotropy);
    const findPlane = (src: StageDepthPlaneSpec['source'], fallbackZ: number, fallbackPw: number) =>
      stageSpec.depth_planes.find((p) => p.source === src) ?? {
        id: src,
        z: fallbackZ,
        source: src,
        parallax_weight: fallbackPw,
        opacity: 1.0,
        art_blur_px: 0,
      };

    const skySpec = findPlane('procedural_sky', -26.0, 0.03);
    const cloudSpec = findPlane('procedural_cloud', -22.5, 0.05);
    const hillSpec = findPlane('procedural_hills', -17.0, 0.16);
    const floraSpec = findPlane('procedural_flora', -10.0, 0.38);
    const cornerSpec = findPlane('procedural_corner', 2.8, 1.42);

    // L0: Twilight Matte Cardstock Sky
    const skyGeo = new THREE.PlaneGeometry(92, 38);
    this.skyMat = new THREE.ShaderMaterial({
      depthWrite: false,
      fog: false,
      uniforms: {
        uTop: { value: new THREE.Color('#1D3346') },
        uMid: { value: new THREE.Color('#2B4A61') },
        uHorizon: { value: new THREE.Color('#4D6172') },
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
          float tooth = (hash(floor(vUv * vec2(720.0, 360.0))) - 0.5) * 0.024;
          col += vec3(tooth);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const skyMesh = new THREE.Mesh(skyGeo, this.skyMat);
    skyMesh.position.set(0, 7.6, skySpec.z);
    this.group.add(skyMesh);
    this.geometries.push(skyGeo);
    this.materials.push(this.skyMat);

    // Subtle warm horizon halo
    const sunTex = this._paintHorizonGlow();
    const sunGeo = new THREE.PlaneGeometry(26, 15);
    this.sunMat = new THREE.MeshBasicMaterial({
      map: sunTex,
      transparent: true,
      opacity: 0.46,
      depthWrite: false,
      fog: false,
    });
    this.sunMesh = new THREE.Mesh(sunGeo, this.sunMat);
    this.sunMesh.position.set(0, 5.2, skySpec.z + 0.8);
    this.group.add(this.sunMesh);
    this.geometries.push(sunGeo);
    this.materials.push(this.sunMat);
    this.textures.push(sunTex);

    // Subtle die-cut muted rainbow paper arch framing the clearing
    const archTex = this._paintMutedRainbowArch();
    const archGeo = new THREE.PlaneGeometry(36, 16);
    this.archMat = new THREE.MeshBasicMaterial({
      map: archTex,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      fog: false,
    });
    const archMesh = new THREE.Mesh(archGeo, this.archMat);
    archMesh.position.set(0, 5.0, skySpec.z + 1.5);
    this.group.add(archMesh);
    this.geometries.push(archGeo);
    this.materials.push(this.archMat);
    this.textures.push(archTex);

    // L0b: Drifting twilight cutout clouds
    const cloudTex = this._paintCutoutClouds();
    cloudTex.anisotropy = aniso;
    cloudTex.wrapS = THREE.RepeatWrapping;
    cloudTex.repeat.set(2, 1);
    const cloudGeo = new THREE.PlaneGeometry(72, 11.5);
    const cloudMat = new THREE.MeshBasicMaterial({
      map: cloudTex,
      transparent: true,
      opacity: 0.72 * cloudSpec.opacity,
      depthWrite: false,
      fog: false,
    });
    const cloudMesh = new THREE.Mesh(cloudGeo, cloudMat);
    cloudMesh.position.set(0, 8.6, cloudSpec.z);
    this.group.add(cloudMesh);
    this._track(cloudMesh, cloudGeo, cloudMat, cloudTex, cloudSpec.parallax_weight, 36, 8.6, 0, 0);

    // L1: Distant deep indigo/teal/plum cut-paper hills
    const l1Tex = this._paintL1CutoutHills();
    l1Tex.anisotropy = aniso;
    l1Tex.wrapS = THREE.RepeatWrapping;
    const l1TileW = 19.33;
    l1Tex.repeat.set(3, 1);
    const l1Geo = new THREE.PlaneGeometry(l1TileW * 3, 11.2);
    this.l1Mat = new THREE.MeshBasicMaterial({
      map: l1Tex,
      color: new THREE.Color('#DDE8EC'),
      transparent: true,
      opacity: hillSpec.opacity,
      depthWrite: false,
      fog: false,
    });
    const l1Mesh = new THREE.Mesh(l1Geo, this.l1Mat);
    l1Mesh.position.set(0, 5.1, hillSpec.z);
    this.group.add(l1Mesh);
    this._track(l1Mesh, l1Geo, this.l1Mat, l1Tex, hillSpec.parallax_weight, l1TileW, 5.1, 0, 0);

    // L2: Modular Rainbow Paper-Disc Flora (exact 2.4:1 aspect ratio -> crisp circular discs!)
    const l2Tex = this._paintL2DiscFlora();
    l2Tex.anisotropy = aniso;
    l2Tex.wrapS = THREE.RepeatWrapping;
    const l2TileW = 22.8;
    l2Tex.repeat.set(3, 1);
    const l2Geo = new THREE.PlaneGeometry(l2TileW * 3, 9.5);
    this.l2Mat = new THREE.MeshBasicMaterial({
      map: l2Tex,
      color: new THREE.Color('#EAEAE4'),
      transparent: true,
      opacity: floraSpec.opacity,
      depthWrite: false,
      fog: true,
    });
    const l2Mesh = new THREE.Mesh(l2Geo, this.l2Mat);
    l2Mesh.position.set(0, 4.18, floraSpec.z);
    this.group.add(l2Mesh);
    this._track(l2Mesh, l2Geo, this.l2Mat, l2Tex, floraSpec.parallax_weight, l2TileW, 4.18, 0.016, 0.65);

    // Subtle twilight mist band softening the ground-to-hills horizon seam
    const mistCanvas = document.createElement('canvas');
    mistCanvas.width = 16;
    mistCanvas.height = 128;
    const mCtx = mistCanvas.getContext('2d')!;
    const mg = mCtx.createLinearGradient(0, 0, 0, 128);
    mg.addColorStop(0.0, 'rgba(36, 62, 82, 0.0)');
    mg.addColorStop(0.55, 'rgba(42, 72, 92, 0.42)');
    mg.addColorStop(0.85, 'rgba(32, 54, 70, 0.68)');
    mg.addColorStop(1.0, 'rgba(26, 42, 54, 0.0)');
    mCtx.fillStyle = mg;
    mCtx.fillRect(0, 0, 16, 128);
    const mistTex = new THREE.CanvasTexture(mistCanvas);
    mistTex.colorSpace = THREE.SRGBColorSpace;
    const mistGeo = new THREE.PlaneGeometry(76, 3.2);
    const mistMat = new THREE.MeshBasicMaterial({
      map: mistTex,
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    const mistMesh = new THREE.Mesh(mistGeo, mistMat);
    mistMesh.position.set(0, 0.9, floraSpec.z + 1.4);
    this.group.add(mistMesh);
    this.geometries.push(mistGeo);
    this.materials.push(mistMat);
    this.textures.push(mistTex);

    // L3: Parametric matte slate-charcoal cardstock ground trail
    const l3Tex = this._paintL3SlateGround();
    l3Tex.anisotropy = aniso;
    l3Tex.wrapS = THREE.RepeatWrapping;
    const l3W = 72;
    const l3TileW = 8.5;
    l3Tex.repeat.set(l3W / l3TileW, 1);
    const l3Geo = new THREE.PlaneGeometry(l3W, 44, 48, 24);
    l3Geo.rotateX(-Math.PI * 0.5);
    if (stageSpec.ground_field !== 'flat_slate') {
      const pos = l3Geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        pos.setY(i, sampleGroundHeightfield(stageSpec.ground_field, pos.getX(i), pos.getZ(i)));
      }
      pos.needsUpdate = true;
      l3Geo.computeVertexNormals();
    }
    this.l3Mat = new THREE.MeshStandardMaterial({
      map: l3Tex,
      color: new THREE.Color('#DCE4E8'),
      roughness: 0.93,
      metalness: 0.0,
      envMapIntensity: 0.05,
    });
    const l3Mesh = new THREE.Mesh(l3Geo, this.l3Mat);
    l3Mesh.position.set(0, 0, -1.0);
    l3Mesh.receiveShadow = true;
    this.group.add(l3Mesh);
    this._track(l3Mesh, l3Geo, this.l3Mat, l3Tex, 1.0, l3TileW, 0, 0, 0);

    // L4: Foreground extreme-corner dark cut-paper ferns (depthTest: false so never clipped!)
    const cornerTex = this._paintCornerFern();
    cornerTex.anisotropy = aniso;
    const cornerGeo = new THREE.PlaneGeometry(1, 1);
    const cornerMat = new THREE.MeshBasicMaterial({
      map: cornerTex,
      transparent: true,
      opacity: 0.92 * cornerSpec.opacity,
      depthTest: false,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
    });
    this.cornerLeft = new THREE.Mesh(cornerGeo, cornerMat);
    this.cornerRight = new THREE.Mesh(cornerGeo, cornerMat);
    this.cornerLeft.renderOrder = 32;
    this.cornerRight.renderOrder = 32;
    this.group.add(this.cornerLeft, this.cornerRight);
    this.geometries.push(cornerGeo);
    this.materials.push(cornerMat);
    this.textures.push(cornerTex);
  }

  getGroundY(x: number, z: number): number {
    return sampleGroundHeightfield(this.groundField, x, z);
  }

  private _track(
    mesh: THREE.Mesh,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    tex: THREE.CanvasTexture,
    parallaxWeight: number,
    worldUnitsPerTile: number,
    baseY: number,
    swayAmp: number,
    swayFreq: number
  ): void {
    this.geometries.push(geo);
    this.materials.push(mat);
    this.textures.push(tex);
    this.planes.push({ mesh, tex, parallaxWeight, worldUnitsPerTile, baseY, swayAmp, swayFreq });
  }

  applyMood(mood: StageMoodPreset): void {
    this.skyMat.uniforms.uTop.value.set(mood.skyTop);
    this.skyMat.uniforms.uMid.value.set(mood.skyMid);
    this.skyMat.uniforms.uHorizon.value.set(mood.skyHorizon);
    this.sunMat.opacity = mood.sunOpacity;
    this.l1Mat.color.set(mood.l1Tint);
    this.l2Mat.color.set(mood.l2Tint);
    this.l3Mat.color.set(mood.l3Tint);
  }

  update(t: number, scrollX: number, camera: THREE.PerspectiveCamera): void {
    for (const p of this.planes) {
      p.tex.offset.x = (scrollX * p.parallaxWeight) / p.worldUnitsPerTile;
      if (p.swayAmp > 0) {
        p.mesh.position.y = p.baseY + Math.sin(t * p.swayFreq) * p.swayAmp;
      }
    }
    this.sunMesh.position.y = 5.2 + Math.sin(t * 0.34) * 0.12;

    // Anchor L4 ferns strictly into extreme bottom-left/right 8% viewport corners
    if (camera.position.z > 4.2) {
      const planeZ = 2.8;
      const dz = Math.max(2.0, camera.position.z - planeZ);
      const halfH = dz * Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
      const halfW = halfH * camera.aspect;
      const size = halfH * 0.56;
      const swayX = Math.sin(scrollX * 0.35 + t * 0.42) * (size * 0.03);
      this._lookDir.set(0, 0, -1).applyQuaternion(camera.quaternion);
      this._centerAtZ.copy(camera.position).addScaledVector(this._lookDir, dz / Math.max(0.25, -this._lookDir.z));

      this.cornerLeft.visible = true;
      this.cornerRight.visible = true;
      this.cornerLeft.scale.set(size, size, 1);
      this.cornerRight.scale.set(-size, size, 1);
      this.cornerLeft.position.set(this._centerAtZ.x - halfW + size * 0.46 - swayX, this._centerAtZ.y - halfH + size * 0.48, planeZ);
      this.cornerRight.position.set(this._centerAtZ.x + halfW - size * 0.46 + swayX, this._centerAtZ.y - halfH + size * 0.48, planeZ);
      this.cornerLeft.rotation.z = Math.sin(t * 0.86) * 0.024;
      this.cornerRight.rotation.z = -Math.sin(t * 0.86 + 0.7) * 0.024;
    } else {
      this.cornerLeft.visible = false;
      this.cornerRight.visible = false;
    }
  }

  private _drawWrapped(w: number, fn: (ox: number) => void): void {
    fn(-w);
    fn(0);
    fn(w);
  }

  private _drawDisc(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, c1: string, c2?: string, c3?: string): void {
    ctx.fillStyle = 'rgba(8, 15, 22, 0.38)';
    ctx.beginPath();
    ctx.arc(x + r * 0.1, y + r * 0.13, r * 1.02, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = c1;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 246, 224, 0.25)';
    ctx.lineWidth = Math.max(1.5, r * 0.055);
    ctx.beginPath();
    ctx.arc(x, y, r - ctx.lineWidth * 0.5, Math.PI * 0.95, Math.PI * 1.65);
    ctx.stroke();
    if (c2) {
      const r2 = r * 0.64;
      ctx.fillStyle = 'rgba(8, 15, 22, 0.26)';
      ctx.beginPath();
      ctx.arc(x + r * 0.05, y + r * 0.07, r2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = c2;
      ctx.beginPath();
      ctx.arc(x, y, r2, 0, Math.PI * 2);
      ctx.fill();
    }
    if (c3) {
      const r3 = r * 0.32;
      ctx.fillStyle = c3;
      ctx.beginPath();
      ctx.arc(x, y, r3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private _grain(ctx: CanvasRenderingContext2D, w: number, h: number, seedBase: number, strength = 0.048): void {
    let seed = seedBase;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < Math.min(3000, Math.floor((w * h) / 260)); i++) {
      ctx.fillStyle = rand() > 0.5 ? `rgba(244,234,210,${strength})` : `rgba(8,14,22,${strength * 1.15})`;
      ctx.fillRect(rand() * w, rand() * h, 2, 2);
    }
  }

  private _paintHorizonGlow(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 320;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(256, 230, 12, 256, 230, 235);
    g.addColorStop(0.0, 'rgba(242, 198, 138, 0.42)');
    g.addColorStop(0.35, 'rgba(214, 152, 114, 0.19)');
    g.addColorStop(0.75, 'rgba(88, 114, 146, 0.06)');
    g.addColorStop(1.0, 'rgba(30, 52, 71, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 320);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  private _paintMutedRainbowArch(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 1280;
    c.height = 640;
    const ctx = c.getContext('2d')!;
    const bands = [
      { r: 515, col: 'rgba(182, 86, 78, 0.22)' },
      { r: 482, col: 'rgba(196, 152, 68, 0.22)' },
      { r: 449, col: 'rgba(66, 136, 98, 0.22)' },
      { r: 416, col: 'rgba(62, 126, 166, 0.22)' },
      { r: 383, col: 'rgba(108, 86, 152, 0.20)' },
    ];
    for (const b of bands) {
      ctx.beginPath();
      ctx.arc(640, 628, b.r, Math.PI, Math.PI * 2);
      ctx.strokeStyle = b.col;
      ctx.lineWidth = 32;
      ctx.stroke();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  private _paintCutoutClouds(): THREE.CanvasTexture {
    const w = 1280;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = 360;
    const ctx = c.getContext('2d')!;
    for (const cl of [
      { x: 185, y: 175, s: 1.08 },
      { x: 525, y: 120, s: 0.88 },
      { x: 870, y: 185, s: 1.12 },
      { x: 1135, y: 135, s: 0.78 },
    ]) {
      this._drawWrapped(w, (ox) => {
        ctx.save();
        ctx.translate(cl.x + ox, cl.y);
        ctx.scale(cl.s, cl.s);
        ctx.fillStyle = 'rgba(12, 22, 34, 0.34)';
        ctx.beginPath();
        ctx.arc(6, 10, 38, 0, Math.PI * 2);
        ctx.arc(44, -4, 44, 0, Math.PI * 2);
        ctx.arc(88, 6, 34, 0, Math.PI * 2);
        ctx.arc(-32, 16, 28, 0, Math.PI * 2);
        ctx.fill();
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
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  private _paintL1CutoutHills(): THREE.CanvasTexture {
    const w = 1536;
    const h = 560;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    const drawHill = (baseY: number, a1: number, a2: number, ph: number, fill: string, rim: string) => {
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w; x += 12) {
        const a = (x / w) * Math.PI * 2;
        ctx.lineTo(x, baseY + Math.sin(a * 2 + ph) * a1 + Math.cos(a * 3 - ph * 0.7) * a2 - 6);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fillStyle = 'rgba(9, 15, 24, 0.28)';
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w; x += 12) {
        const a = (x / w) * Math.PI * 2;
        ctx.lineTo(x, baseY + Math.sin(a * 2 + ph) * a1 + Math.cos(a * 3 - ph * 0.7) * a2);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();

      ctx.beginPath();
      for (let x = 0; x <= w; x += 12) {
        const a = (x / w) * Math.PI * 2;
        const y = baseY + Math.sin(a * 2 + ph) * a1 + Math.cos(a * 3 - ph * 0.7) * a2 + 1.5;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = rim;
      ctx.lineWidth = 3;
      ctx.stroke();
    };
    drawHill(h * 0.50, 44, 22, 0.3, '#332C4A', 'rgba(176, 158, 206, 0.32)');
    drawHill(h * 0.62, 38, 18, 2.0, '#22334C', 'rgba(148, 182, 214, 0.30)');
    drawHill(h * 0.74, 30, 14, 3.7, '#204252', 'rgba(138, 204, 206, 0.30)');
    this._grain(ctx, w, h, 7711, 0.044);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  private _paintL2DiscFlora(): THREE.CanvasTexture {
    const w = 1536;
    const h = 640;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    const trees = [
      { x: 155, cy: 248, td: 5, tr: 22, sc: 1.06, p: [['#225E4A', '#318064', '#B88A34'], ['#1E5462', '#2E7886', '#D69E42'], ['#266852', '#449472', '#C96854']] },
      { x: 425, cy: 298, td: 4, tr: 19, sc: 0.90, p: [['#8E473D', '#B66352', '#D4A146'], ['#205860', '#337C82', '#C88E3C'], ['#2A6852', '#428D6D', '#B55B4D']] },
      { x: 710, cy: 256, td: 5, tr: 21, sc: 1.02, p: [['#1F5666', '#317C8E', '#B88C3A'], ['#256650', '#3D8C6C', '#46969C'], ['#463864', '#66528C', '#C47A5C']] },
      { x: 1015, cy: 284, td: 4, tr: 20, sc: 0.95, p: [['#276952', '#3F8E6E', '#C9963A'], ['#965244', '#BE725A', '#DFB054'], ['#1F5464', '#347A8A', '#4B9678']] },
      { x: 1315, cy: 242, td: 5, tr: 22, sc: 1.05, p: [['#1E5664', '#317E8E', '#C4943A'], ['#246650', '#3A8B6B', '#B0584B'], ['#2E6B5A', '#4B947C', '#D4A44A']] },
    ];
    for (const tr of trees) {
      this._drawWrapped(w, (ox) => {
        const tx = tr.x + ox;
        const baseY = h - 42;
        const span = baseY - (tr.cy + 72);
        const count = tr.td + 4;
        for (let d = 0; d < count; d++) {
          const u = d / Math.max(1, count - 1);
          this._drawDisc(ctx, tx + Math.sin(d * 0.95 + tr.x * 0.01) * 4.5, baseY - u * span, tr.tr * (1.22 - u * 0.3), '#6C3D2F', '#925640', '#B67654');
        }
        const canopy = [
          [-76, 28, 54, 0],
          [74, 26, 52, 1],
          [-44, -36, 58, 2],
          [48, -32, 56, 0],
          [0, -66, 52, 1],
          [0, 8, 66, 2],
        ];
        for (const [dx, dy, r, pi] of canopy) {
          const pal = tr.p[pi % tr.p.length];
          this._drawDisc(ctx, tx + dx * tr.sc, tr.cy + dy * tr.sc, r * tr.sc, pal[0], pal[1], pal[2]);
        }
      });
    }
    this._grain(ctx, w, h, 4423, 0.048);
    ctx.save();
    ctx.globalCompositeOperation = 'destination-in';
    const bFade = ctx.createLinearGradient(0, h * 0.89, 0, h);
    bFade.addColorStop(0.0, 'rgba(0,0,0,1)');
    bFade.addColorStop(1.0, 'rgba(0,0,0,0)');
    ctx.fillStyle = bFade;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  private _paintL3SlateGround(): THREE.CanvasTexture {
    const w = 1024;
    const h = 2048;
    const zScale = (44 / h) / (8.5 / w);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0.0, '#192832');
    g.addColorStop(0.28, '#20313C');
    g.addColorStop(0.45, '#253743');
    g.addColorStop(0.50, '#314654');
    g.addColorStop(0.58, '#2C404D');
    g.addColorStop(0.65, '#253743');
    g.addColorStop(0.84, '#1E2F3A');
    g.addColorStop(1.0, '#16232C');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = 'rgba(136, 168, 184, 0.14)';
    ctx.fillRect(0, h * 0.495, w, 4);
    ctx.fillRect(0, h * 0.618, w, 4);

    let seed = 4123;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 6500; i++) {
      const a = 0.04 + rand() * 0.06;
      ctx.fillStyle = rand() > 0.5 ? `rgba(218, 228, 232, ${a})` : `rgba(8, 14, 20, ${a * 1.25})`;
      ctx.fillRect(rand() * w, rand() * h, 2, 1.5);
    }
    for (let sx = 72; sx < w; sx += 146) {
      const sy = h * (0.556 + (rand() - 0.5) * 0.018);
      const sw = 28 + rand() * 14;
      const sh = (sw * 0.65) / zScale;
      this._drawWrapped(w, (ox) => {
        ctx.fillStyle = 'rgba(10, 17, 24, 0.36)';
        ctx.beginPath();
        ctx.ellipse(sx + ox + 3, sy + 1.5, sw, sh, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(68, 92, 108, 0.54)';
        ctx.beginPath();
        ctx.ellipse(sx + ox, sy, sw, sh, 0, 0, Math.PI * 2);
        ctx.fill();
      });
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  private _paintCornerFern(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d')!;
    const drawFrond = (x0: number, y0: number, x1: number, y1: number, fill: string, rim: string, leaves: number) => {
      const cx = (x0 + x1) * 0.5 + 18;
      const cy = (y0 + y1) * 0.5 - 32;
      ctx.strokeStyle = fill;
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
          ctx.fillStyle = fill;
          ctx.beginPath();
          ctx.ellipse(s * rw * 0.52, 0, rw * 0.62, rh, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = rim;
          ctx.lineWidth = 1.6;
          ctx.stroke();
          ctx.restore();
        }
      }
    };
    drawFrond(8, 504, 245, 295, '#13202B', 'rgba(84, 126, 146, 0.24)', 7);
    drawFrond(0, 496, 175, 220, '#192A38', 'rgba(98, 144, 162, 0.22)', 6);
    this._drawDisc(ctx, 38, 488, 62, '#101C26', '#1A2D3B');
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  dispose(): void {
    this.textures.forEach((t) => t.dispose());
    this.geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
  }
}
