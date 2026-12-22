import * as THREE from 'three';
import { computeRingZOffset, PAPER_COLORS } from './paperKinematics';

export interface RingLayerSpec {
  outerRadius: number;
  innerRadius?: number; // If undefined or <= 0, builds a solid beveled disc
  thickness?: number;
  color: string;
  roughness?: number;
  isFace?: boolean;
}

export interface CardstockStack extends THREE.Group {
  userData: {
    baseScale: number;
    layers: THREE.Mesh[];
    shadows: THREE.Mesh[];
    materials: THREE.MeshStandardMaterial[];
    baseColors: THREE.Color[];
    thicknesses: number[];
    isFarSide?: boolean;
    dimFactor: number;
    dotTag?: string;
    isFootOval?: boolean;
    explodedSpread?: number;
  };
}

/**
 * Generates and caches procedural fibrous matte cardstock textures + beveled
 * extruded disc/ring geometries. Zero external texture requests.
 */
export class CardstockFactory {
  private readonly geoCache = new Map<string, THREE.BufferGeometry>();
  private readonly paperAlbedoTex: THREE.CanvasTexture;
  private readonly paperBumpTex: THREE.CanvasTexture;
  private readonly contactShadowTex: THREE.CanvasTexture;
  private readonly layerDropShadowGeo: THREE.PlaneGeometry;
  private readonly maxAnisotropy: number;

  constructor(maxAnisotropy = 4) {
    this.maxAnisotropy = Math.max(1, maxAnisotropy);
    this.paperAlbedoTex = this._createPaperGrainTexture(false);
    this.paperBumpTex = this._createPaperGrainTexture(true);
    this.contactShadowTex = this._createRadialShadowTexture();
    this.layerDropShadowGeo = new THREE.PlaneGeometry(2.38, 2.38);
  }

  private _createPaperGrainTexture(asBump: boolean): THREE.CanvasTexture {
    const size = 256;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;

    ctx.fillStyle = asBump ? '#808080' : '#f7f5f0';
    ctx.fillRect(0, 0, size, size);

    // Subtle deterministic cotton paper grain
    let seed = asBump ? 9127 : 3413;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const img = ctx.getImageData(0, 0, size, size);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const n = (rand() - 0.5) * (asBump ? 36 : 16);
      d[i] = Math.max(0, Math.min(255, d[i] + n));
      d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
      d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
    }
    ctx.putImageData(img, 0, 0);

    // Delicate paper pulp micro-fibers
    ctx.lineCap = 'round';
    for (let i = 0; i < 160; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const len = 3 + rand() * 9;
      const ang = rand() * Math.PI * 2;
      ctx.strokeStyle = asBump
        ? rand() > 0.5
          ? 'rgba(205,205,205,0.22)'
          : 'rgba(65,65,65,0.22)'
        : rand() > 0.5
        ? 'rgba(255,255,255,0.22)'
        : 'rgba(130,118,104,0.12)';
      ctx.lineWidth = 0.7 + rand() * 0.6;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
      ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1.2, 1.2);
    tex.colorSpace = asBump ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    tex.anisotropy = this.maxAnisotropy;
    return tex;
  }

  private _createRadialShadowTexture(): THREE.CanvasTexture {
    const size = 128;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2 - 2);
    g.addColorStop(0.0, 'rgba(14, 24, 32, 0.78)');
    g.addColorStop(0.45, 'rgba(14, 24, 32, 0.34)');
    g.addColorStop(0.80, 'rgba(14, 24, 32, 0.08)');
    g.addColorStop(1.0, 'rgba(14, 24, 32, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  getContactShadowTexture(): THREE.CanvasTexture {
    return this.contactShadowTex;
  }

  createContactShadowMesh(radius = 0.25, opacity = 0.42): THREE.Mesh {
    const mat = new THREE.MeshBasicMaterial({
      map: this.contactShadowTex,
      transparent: true,
      opacity,
      depthWrite: false,
    });
    const geo = new THREE.PlaneGeometry(radius * 2, radius * 2);
    geo.rotateX(-Math.PI * 0.5);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 1;
    return mesh;
  }

  private _getGeometry(outerR: number, innerR: number, thickness: number): THREE.BufferGeometry {
    const key = `${outerR.toFixed(3)}_${innerR.toFixed(3)}_${thickness.toFixed(4)}`;
    const hit = this.geoCache.get(key);
    if (hit) return hit;

    const shape = new THREE.Shape();
    shape.absarc(0, 0, outerR, 0, Math.PI * 2, false);
    if (innerR > 0.002 && innerR < outerR - 0.002) {
      const hole = new THREE.Path();
      hole.absarc(0, 0, innerR, 0, Math.PI * 2, true);
      shape.holes.push(hole);
    }

    const bevel = Math.min(0.0045, thickness * 0.22);
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: thickness,
      bevelEnabled: true,
      bevelThickness: bevel,
      bevelSize: bevel * 0.8,
      bevelSegments: 2,
      curveSegments: 32,
    });
    geo.translate(0, 0, -thickness * 0.5);
    geo.computeVertexNormals();
    this.geoCache.set(key, geo);
    return geo;
  }

  createPaperMaterial(colorHex: string, roughness = 0.90): THREE.MeshStandardMaterial {
    return new THREE.MeshStandardMaterial({
      color: new THREE.Color(colorHex),
      map: this.paperAlbedoTex,
      bumpMap: this.paperBumpTex,
      bumpScale: 0.0035,
      roughness,
      metalness: 0.0,
      envMapIntensity: 0.22,
    });
  }

  /**
   * Builds a concentric layered die-cut cardstock stack ready for Z-explosion
   * and far-side depth dimming.
   */
  buildStack(
    specs: RingLayerSpec[],
    opts?: {
      isFarSide?: boolean;
      explodedSpread?: number;
      dotTag?: string;
      isFootOval?: boolean;
      shadowOpacity?: number;
    }
  ): CardstockStack {
    const group = new THREE.Group() as CardstockStack;
    const layers: THREE.Mesh[] = [];
    const shadows: THREE.Mesh[] = [];
    const materials: THREE.MeshStandardMaterial[] = [];
    const baseColors: THREE.Color[] = [];
    const thicknesses: number[] = [];

    const shadowOpacity = opts?.shadowOpacity ?? 0.26;
    let zCursor = 0;

    specs.forEach((sp, i) => {
      const th = sp.thickness ?? 0.015;
      const innerR = sp.innerRadius ?? 0;
      const geo = this._getGeometry(sp.outerRadius, innerR, th);
      const baseColor = new THREE.Color(sp.color);
      const mat = this.createPaperMaterial(sp.color, sp.roughness ?? 0.90);

      // Soft drop shadow card slightly behind each layer for unmistakable die-cut separation
      if (i > 0) {
        const sMat = new THREE.MeshBasicMaterial({
          map: this.contactShadowTex,
          transparent: true,
          opacity: shadowOpacity,
          depthWrite: false,
        });
        const sMesh = new THREE.Mesh(this.layerDropShadowGeo, sMat);
        const sRad = sp.outerRadius * 1.04;
        sMesh.scale.set(sRad, sRad, 1);
        sMesh.position.set(0.006, -0.008, zCursor - th * 0.2);
        sMesh.renderOrder = 2 + i;
        group.add(sMesh);
        shadows.push(sMesh);
      }

      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(0, 0, zCursor);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.baseZ = zCursor;
      mesh.userData.layerIndex = i;
      group.add(mesh);

      layers.push(mesh);
      materials.push(mat);
      baseColors.push(baseColor);
      thicknesses.push(th);
      zCursor += th * 1.08;
    });

    // Back-drop contact shadow behind whole stack to float cleanly off background
    const backMat = new THREE.MeshBasicMaterial({
      map: this.contactShadowTex,
      transparent: true,
      opacity: shadowOpacity * 0.85,
      depthWrite: false,
    });
    const backShadow = new THREE.Mesh(this.layerDropShadowGeo, backMat);
    const maxR = specs.reduce((m, s) => Math.max(m, s.outerRadius), 0.1) * 1.08;
    backShadow.scale.set(maxR, maxR, 1);
    backShadow.position.set(0.012, -0.016, -0.018);
    backShadow.renderOrder = 1;
    group.add(backShadow);

    group.userData = {
      baseScale: 1.0,
      layers,
      shadows,
      materials,
      baseColors,
      thicknesses,
      isFarSide: opts?.isFarSide,
      dimFactor: 1.0,
      dotTag: opts?.dotTag,
      isFootOval: opts?.isFootOval,
      explodedSpread: opts?.explodedSpread ?? 0.125,
    };

    return group;
  }

  private _getLayerFrontZ(thickness: number): number {
    const bevel = Math.min(0.0045, thickness * 0.22);
    return thickness * 0.5 + bevel;
  }

  /**
   * Standard 2-layer joint stack (shoulders, elbows, hips, knees).
   */
  buildJointDot(outerRadius: number, outerColor: string, innerColor: string, isFarSide = false, tag = 'joint'): CardstockStack {
    return this.buildStack(
      [
        { outerRadius, color: outerColor, thickness: 0.014 },
        { outerRadius: outerRadius * 0.62, color: innerColor, thickness: 0.014 },
      ],
      { isFarSide, dotTag: tag, explodedSpread: 0.12 }
    );
  }

  /**
   * Doubled concentric target ring stack (hands & oval-pitched feet: 1.15x canon size).
   */
  buildTargetRingDot(
    outerRadius: number,
    c1: string = PAPER_COLORS.coral,
    c2: string = PAPER_COLORS.gold,
    c3: string = PAPER_COLORS.sky,
    isFarSide = false,
    isFootOval = false,
    tag = 'target'
  ): CardstockStack {
    return this.buildStack(
      [
        { outerRadius, innerRadius: outerRadius * 0.56, color: c1, thickness: 0.014 },
        { outerRadius: outerRadius * 0.80, innerRadius: outerRadius * 0.36, color: c2, thickness: 0.014 },
        { outerRadius: outerRadius * 0.46, color: PAPER_COLORS.cream, thickness: 0.014 },
        { outerRadius: outerRadius * 0.25, color: c3, thickness: 0.013 },
      ],
      { isFarSide, isFootOval, dotTag: tag, explodedSpread: 0.135 }
    );
  }

  /**
   * Oversized 4-ring rainbow head stack + cream center face disc slot.
   */
  buildRainbowHeadStack(outerRadius: number, faceTexture: THREE.Texture, tag = 'head'): {
    stack: CardstockStack;
    faceMesh: THREE.Mesh;
  } {
    const stack = this.buildStack(
      [
        { outerRadius: outerRadius * 1.0, innerRadius: outerRadius * 0.84, color: PAPER_COLORS.coral, thickness: 0.018 },
        { outerRadius: outerRadius * 0.88, innerRadius: outerRadius * 0.72, color: PAPER_COLORS.gold, thickness: 0.018 },
        { outerRadius: outerRadius * 0.76, innerRadius: outerRadius * 0.60, color: PAPER_COLORS.green, thickness: 0.018 },
        { outerRadius: outerRadius * 0.64, innerRadius: outerRadius * 0.48, color: PAPER_COLORS.sky, thickness: 0.018 },
        { outerRadius: outerRadius * 0.57, color: PAPER_COLORS.cream, thickness: 0.016, isFace: true },
      ],
      { dotTag: tag, explodedSpread: 0.165, shadowOpacity: 0.24 }
    );

    const faceGeo = new THREE.CircleGeometry(outerRadius * 0.555, 48);
    const faceMat = new THREE.MeshStandardMaterial({
      map: faceTexture,
      roughness: 0.94,
      metalness: 0.0,
      envMapIntensity: 0.14,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const faceMesh = new THREE.Mesh(faceGeo, faceMat);
    const topIdx = stack.userData.layers.length - 1;
    const topLayer = stack.userData.layers[topIdx];
    const topThickness = stack.userData.thicknesses[topIdx] ?? 0.016;
    faceMesh.position.set(0, 0, topLayer.position.z + this._getLayerFrontZ(topThickness) + 0.003);
    stack.add(faceMesh);

    return { stack, faceMesh };
  }

  /**
   * Applies smooth Z-axis explosion separation to any CardstockStack.
   */
  applyExplosion(stack: CardstockStack, explodedAmount: number, faceMesh?: THREE.Mesh): void {
    const { layers, shadows, thicknesses, explodedSpread } = stack.userData;
    const spread = explodedSpread ?? 0.125;
    let lastZ = 0;
    let lastThickness = 0.016;

    for (let i = 0; i < layers.length; i++) {
      const baseTh = thicknesses[i] ?? 0.015;
      const z = computeRingZOffset(i, baseTh * 1.08, explodedAmount, spread);
      layers[i].position.z = z;
      if (i > 0 && shadows[i - 1]) {
        shadows[i - 1].position.z = z - baseTh * 0.45 - explodedAmount * 0.018;
        (shadows[i - 1].material as THREE.MeshBasicMaterial).opacity = 0.24 * (1 - explodedAmount * 0.55);
      }
      lastZ = z;
      lastThickness = baseTh;
    }

    if (faceMesh) {
      faceMesh.position.z = lastZ + this._getLayerFrontZ(lastThickness) + 0.003;
    }
  }

  /**
   * Updates far-side luminance dimming (zero allocations per frame).
   */
  applyDimming(stack: CardstockStack, dimFactor: number): void {
    if (Math.abs(stack.userData.dimFactor - dimFactor) < 0.002) return;
    stack.userData.dimFactor = dimFactor;
    const { materials, baseColors } = stack.userData;
    for (let i = 0; i < materials.length; i++) {
      materials[i].color.copy(baseColors[i]).multiplyScalar(dimFactor);
    }
  }

  /**
   * Applies a whisper-subtle warm sunlit rim glow to cardstock rings on emotional peaks
   * (laughing, jump apex, Cobra hiss) without washing out matte paper texture.
   */
  applyRimSheen(stack: CardstockStack, intensity: number, tintHex = '#FFE3A8'): void {
    const clamped = Math.max(0, Math.min(0.28, intensity));
    const { materials } = stack.userData;
    const tint = new THREE.Color(tintHex);
    for (let i = 0; i < materials.length; i++) {
      if (clamped < 0.002) {
        materials[i].emissive.setHex(0x000000);
        materials[i].emissiveIntensity = 0;
      } else {
        materials[i].emissive.copy(tint);
        materials[i].emissiveIntensity = clamped;
      }
    }
  }

  dispose(): void {
    this.geoCache.forEach((g) => g.dispose());
    this.geoCache.clear();
    this.paperAlbedoTex.dispose();
    this.paperBumpTex.dispose();
    this.contactShadowTex.dispose();
    this.layerDropShadowGeo.dispose();
  }
}
