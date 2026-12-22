import * as THREE from 'three';
import { type MaterialPresetId } from './schema';

export interface MaterialPresetMeta {
  id: MaterialPresetId;
  label: string;
  roughness: number;
  metalness: number;
  envMapIntensity: number;
  transparent: boolean;
  opacity: number;
  emissiveIntensity: number;
  depthWrite: boolean;
  sortBackToFront: boolean;
}

export const MATERIAL_PRESET_META: Record<MaterialPresetId, MaterialPresetMeta> = {
  matte_cardstock: {
    id: 'matte_cardstock',
    label: 'Matte Cardstock',
    roughness: 0.89,
    metalness: 0.0,
    envMapIntensity: 0.09,
    transparent: false,
    opacity: 1.0,
    emissiveIntensity: 0.0,
    depthWrite: true,
    sortBackToFront: false,
  },
  translucent_vellum: {
    id: 'translucent_vellum',
    label: 'Translucent Vellum',
    roughness: 0.56,
    metalness: 0.0,
    envMapIntensity: 0.22,
    transparent: true,
    opacity: 0.78,
    emissiveIntensity: 0.14,
    depthWrite: false,
    sortBackToFront: true,
  },
  metallic_foil: {
    id: 'metallic_foil',
    label: 'Metallic Foil',
    roughness: 0.30,
    metalness: 0.78,
    envMapIntensity: 0.72,
    transparent: false,
    opacity: 1.0,
    emissiveIntensity: 0.04,
    depthWrite: true,
    sortBackToFront: false,
  },
  ink_wash_paper: {
    id: 'ink_wash_paper',
    label: 'Ink Wash Paper',
    roughness: 0.96,
    metalness: 0.0,
    envMapIntensity: 0.04,
    transparent: false,
    opacity: 1.0,
    emissiveIntensity: 0.0,
    depthWrite: true,
    sortBackToFront: false,
  },
  emissive_prism: {
    id: 'emissive_prism',
    label: 'Emissive Prism',
    roughness: 0.34,
    metalness: 0.10,
    envMapIntensity: 0.28,
    transparent: false,
    opacity: 1.0,
    emissiveIntensity: 0.52,
    depthWrite: true,
    sortBackToFront: false,
  },
};

/**
 * v3.1 MaterialStackLibrary:
 * Ratio-scaled procedural fibrous paper albedo/normal/roughness/wash textures and
 * all 5 swappable physical presets calibrated for ACES Filmic tone mapping.
 */
export class MaterialStackLibrary {
  readonly paperAlbedoTex: THREE.CanvasTexture;
  readonly paperNormalTex: THREE.CanvasTexture;
  readonly paperRoughnessTex: THREE.CanvasTexture;
  readonly inkWashTex: THREE.CanvasTexture;
  readonly contactShadowTex: THREE.CanvasTexture;
  readonly interRingAoTex: THREE.CanvasTexture;

  private readonly maxAnisotropy: number;
  private readonly instancedMatCache = new Map<MaterialPresetId, THREE.MeshStandardMaterial>();

  constructor(maxAnisotropy = 4) {
    this.maxAnisotropy = Math.max(1, maxAnisotropy);
    const maps = this._generateFiberMaps();
    this.paperAlbedoTex = maps.albedo;
    this.paperNormalTex = maps.normal;
    this.paperRoughnessTex = maps.roughness;
    this.inkWashTex = this._generateInkWashMap();
    this.contactShadowTex = this._createRadialShadowTex(0.84, 0.44);
    this.interRingAoTex = this._createRadialShadowTex(0.90, 0.54);
  }

  private _generateFiberMaps(): {
    albedo: THREE.CanvasTexture;
    normal: THREE.CanvasTexture;
    roughness: THREE.CanvasTexture;
  } {
    const size = 256;
    const hField = new Float32Array(size * size);
    let seed = 7391;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const fine = (rand() - 0.5) * 0.56;
        const wave =
          Math.sin((x / size) * Math.PI * 12) * Math.cos((y / size) * Math.PI * 10) * 0.12 +
          Math.sin(((x + y) / size) * Math.PI * 18) * 0.08;
        hField[y * size + x] = 0.5 + fine * 0.42 + wave;
      }
    }

    // Embedded cellulose pulp fibers
    for (let f = 0; f < 480; f++) {
      const x0 = rand() * size;
      const y0 = rand() * size;
      const len = 4 + rand() * 11;
      const ang = rand() * Math.PI * 2;
      const delta = rand() > 0.45 ? 0.16 : -0.14;
      const steps = Math.ceil(len * 1.5);
      for (let s = 0; s <= steps; s++) {
        const u = s / steps;
        const px = Math.floor((x0 + Math.cos(ang) * len * u + size * 2) % size);
        const py = Math.floor((y0 + Math.sin(ang) * len * u + size * 2) % size);
        const idx = py * size + px;
        hField[idx] = Math.max(0, Math.min(1, hField[idx] + delta));
      }
    }

    const sampleH = (x: number, y: number) => hField[((y + size) % size) * size + ((x + size) % size)];
    const mkCanvas = () => {
      const c = document.createElement('canvas');
      c.width = size;
      c.height = size;
      return c;
    };

    const aC = mkCanvas();
    const nC = mkCanvas();
    const rC = mkCanvas();
    const aCtx = aC.getContext('2d')!;
    const nCtx = nC.getContext('2d')!;
    const rCtx = rC.getContext('2d')!;
    const aImg = aCtx.createImageData(size, size);
    const nImg = nCtx.createImageData(size, size);
    const rImg = rCtx.createImageData(size, size);

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const idx = (y * size + x) * 4;
        const h = sampleH(x, y);
        const lum = Math.max(210, Math.min(255, Math.round(232 + (h - 0.5) * 44)));
        aImg.data[idx] = lum;
        aImg.data[idx + 1] = Math.max(206, lum - 2);
        aImg.data[idx + 2] = Math.max(200, lum - 5);
        aImg.data[idx + 3] = 255;

        const dx = (sampleH(x + 1, y) - sampleH(x - 1, y)) * 2.5;
        const dy = (sampleH(x, y + 1) - sampleH(x, y - 1)) * 2.5;
        const inv = 1 / Math.hypot(-dx, -dy, 1);
        nImg.data[idx] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
        nImg.data[idx + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
        nImg.data[idx + 2] = Math.round((inv * 0.5 + 0.5) * 255);
        nImg.data[idx + 3] = 255;

        const rVal = Math.max(204, Math.min(248, Math.round(226 + (0.5 - h) * 36)));
        rImg.data[idx] = rVal;
        rImg.data[idx + 1] = rVal;
        rImg.data[idx + 2] = rVal;
        rImg.data[idx + 3] = 255;
      }
    }
    aCtx.putImageData(aImg, 0, 0);
    nCtx.putImageData(nImg, 0, 0);
    rCtx.putImageData(rImg, 0, 0);

    const wrap = (c: HTMLCanvasElement, srgb: boolean) => {
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(1.5, 1.5);
      tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.anisotropy = this.maxAnisotropy;
      return tex;
    };

    return { albedo: wrap(aC, true), normal: wrap(nC, false), roughness: wrap(rC, false) };
  }

  private _generateInkWashMap(): THREE.CanvasTexture {
    const size = 256;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#EFE8D8';
    ctx.fillRect(0, 0, size, size);

    let seed = 9187;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    // Subtle watercolor bloom mottling
    for (let i = 0; i < 42; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 18 + rand() * 52;
      const g = ctx.createRadialGradient(x, y, 2, x, y, r);
      const dark = rand() > 0.45;
      g.addColorStop(0, dark ? 'rgba(65, 58, 52, 0.16)' : 'rgba(255, 250, 238, 0.18)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, size, size);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.maxAnisotropy;
    return tex;
  }

  private _createRadialShadowTex(centerAlpha: number, midAlpha: number): THREE.CanvasTexture {
    const size = 128;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2 - 2);
    g.addColorStop(0.0, `rgba(7, 12, 18, ${centerAlpha})`);
    g.addColorStop(0.52, `rgba(9, 15, 22, ${midAlpha})`);
    g.addColorStop(0.84, 'rgba(10, 17, 24, 0.12)');
    g.addColorStop(1.0, 'rgba(10, 17, 24, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  /**
   * Returns a cached MeshStandardMaterial configured for `InstancedMesh` color batching.
   * Per-instance tinting, far-side dimming (12–30%), and cut-edge variation come from `instanceColor`.
   */
  getInstancedMaterial(preset: MaterialPresetId): THREE.MeshStandardMaterial {
    const cached = this.instancedMatCache.get(preset);
    if (cached) return cached;

    const meta = MATERIAL_PRESET_META[preset];
    const map = preset === 'ink_wash_paper' ? this.inkWashTex : this.paperAlbedoTex;
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#FFFFFF'),
      map,
      normalMap: this.paperNormalTex,
      normalScale: new THREE.Vector2(
        preset === 'metallic_foil' ? 0.24 : preset === 'ink_wash_paper' ? 0.56 : 0.44,
        preset === 'metallic_foil' ? 0.24 : preset === 'ink_wash_paper' ? 0.56 : 0.44
      ),
      roughnessMap: this.paperRoughnessTex,
      roughness: meta.roughness,
      metalness: meta.metalness,
      envMapIntensity: meta.envMapIntensity,
      transparent: meta.transparent,
      opacity: meta.opacity,
      depthWrite: meta.depthWrite,
      side: preset === 'translucent_vellum' ? THREE.DoubleSide : THREE.FrontSide,
    });

    if (preset === 'emissive_prism') {
      mat.emissive = new THREE.Color('#4B4358');
      mat.emissiveIntensity = meta.emissiveIntensity;
    } else if (preset === 'translucent_vellum') {
      mat.emissive = new THREE.Color('#2B3544');
      mat.emissiveIntensity = meta.emissiveIntensity;
    } else if (preset === 'metallic_foil') {
      mat.emissive = new THREE.Color('#221E18');
      mat.emissiveIntensity = meta.emissiveIntensity;
    }

    // Subtle cut-edge micro-highlight / crisp paper rim glow via vertex/fragment tweak?
    // Keep shader clean and WebGL-software-safe without fragile GLSL injections.
    this.instancedMatCache.set(preset, mat);
    return mat;
  }

  /**
   * Calibrated matte face-disc material bound to a `FaceOrnamentCanvas` texture.
   */
  createFaceMaterial(faceTexture: THREE.Texture, preset: MaterialPresetId = 'matte_cardstock'): THREE.MeshStandardMaterial {
    const meta = MATERIAL_PRESET_META[preset];
    return new THREE.MeshStandardMaterial({
      color: new THREE.Color('#FFFFFF'),
      map: faceTexture,
      normalMap: this.paperNormalTex,
      normalScale: new THREE.Vector2(0.18, 0.18),
      roughness: Math.max(0.72, meta.roughness),
      metalness: preset === 'metallic_foil' ? 0.15 : 0.0,
      envMapIntensity: 0.06,
      transparent: preset === 'translucent_vellum',
      opacity: preset === 'translucent_vellum' ? 0.90 : 1.0,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
  }

  createContactShadowMesh(radius = 0.25, opacity = 0.56): THREE.Mesh {
    const mat = new THREE.MeshBasicMaterial({
      map: this.contactShadowTex,
      transparent: true,
      opacity,
      depthWrite: false,
    });
    const geo = new THREE.PlaneGeometry(radius * 2, radius * 2);
    geo.rotateX(-Math.PI * 0.5);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 2;
    return mesh;
  }

  createPaperMeshMaterial(colorHex: string, preset: MaterialPresetId = 'matte_cardstock'): THREE.MeshStandardMaterial {
    const meta = MATERIAL_PRESET_META[preset];
    return new THREE.MeshStandardMaterial({
      color: new THREE.Color(colorHex),
      map: preset === 'ink_wash_paper' ? this.inkWashTex : this.paperAlbedoTex,
      normalMap: this.paperNormalTex,
      normalScale: new THREE.Vector2(0.4, 0.4),
      roughness: meta.roughness,
      metalness: meta.metalness,
      envMapIntensity: meta.envMapIntensity,
      transparent: meta.transparent,
      opacity: meta.opacity,
    });
  }

  dispose(): void {
    this.paperAlbedoTex.dispose();
    this.paperNormalTex.dispose();
    this.paperRoughnessTex.dispose();
    this.inkWashTex.dispose();
    this.contactShadowTex.dispose();
    this.interRingAoTex.dispose();
    this.instancedMatCache.forEach((m) => m.dispose());
    this.instancedMatCache.clear();
  }
}
