import * as THREE from 'three';
import { computeRingZOffset, PAPER_COLORS } from './paperKinematics';
import { RainbowPaperDotMat } from './RainbowPaperDotMat';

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
 * Generates and caches tactile beveled cardstock disc/ring geometries and stacks
 * backed by `RainbowPaperDotMat`. Every ring has real physical Z-thickness (0.04-0.055u)
 * and crisp inter-ring ambient occlusion drop shadows calibrated to the top-left 45° key light.
 */
export class CardstockFactory {
  readonly dotMat: RainbowPaperDotMat;
  private readonly geoCache = new Map<string, THREE.BufferGeometry>();
  private readonly layerDropShadowGeo: THREE.PlaneGeometry;
  private readonly _rimTint = new THREE.Color();

  constructor(maxAnisotropy = 4) {
    this.dotMat = new RainbowPaperDotMat(maxAnisotropy);
    this.layerDropShadowGeo = new THREE.PlaneGeometry(2.38, 2.38);
  }

  getContactShadowTexture(): THREE.CanvasTexture {
    return this.dotMat.contactShadowTex;
  }

  createContactShadowMesh(radius = 0.25, opacity = 0.56): THREE.Mesh {
    const mat = new THREE.MeshBasicMaterial({
      map: this.dotMat.contactShadowTex,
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

    const bevel = Math.min(0.007, thickness * 0.16);
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: thickness,
      bevelEnabled: true,
      bevelThickness: bevel,
      bevelSize: bevel * 0.72,
      bevelSegments: 2,
      curveSegments: 32,
    });
    geo.translate(0, 0, -thickness * 0.5);
    geo.computeVertexNormals();
    this.geoCache.set(key, geo);
    return geo;
  }

  createPaperMaterial(colorHex: string, roughness = 0.88): THREE.MeshStandardMaterial {
    return this.dotMat.createCardstockMaterial(colorHex, roughness);
  }

  /**
   * Builds a crisp layered folded-paper triangular beak for the Bird rig.
   */
  buildFoldedBeak(size = 0.14): THREE.Group {
    const beakGroup = new THREE.Group();

    const makeTri = (len: number, halfH: number, depth: number, colorHex: string, zPos: number) => {
      const s = new THREE.Shape();
      s.moveTo(0, halfH);
      s.lineTo(len, 0);
      s.lineTo(0, -halfH);
      s.closePath();
      const geo = new THREE.ExtrudeGeometry(s, {
        depth,
        bevelEnabled: true,
        bevelThickness: 0.005,
        bevelSize: 0.004,
        bevelSegments: 1,
      });
      geo.translate(0, 0, -depth * 0.5);
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, this.createPaperMaterial(colorHex, 0.88));
      mesh.position.z = zPos;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      return mesh;
    };

    // Lower coral fold (slightly wider, cast shadow behind upper gold fold)
    const lower = makeTri(size * 1.12, size * 0.56, 0.036, PAPER_COLORS.coral, -0.022);
    // Upper golden folded cardstock ridge
    const upper = makeTri(size * 1.24, size * 0.44, 0.034, PAPER_COLORS.gold, 0.018);
    // Crisp top cream fold accent
    const ridge = makeTri(size * 0.82, size * 0.20, 0.022, PAPER_COLORS.cream, 0.044);
    ridge.position.y = size * 0.06;

    beakGroup.add(lower, upper, ridge);
    return beakGroup;
  }

  /**
   * Builds a concentric layered die-cut cardstock stack with real physical Z-thickness
   * (0.04–0.055u) and crisp inter-ring AO drop shadows matching the top-left 45° key light.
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

    const shadowOpacity = opts?.shadowOpacity ?? 0.44;
    let zCursor = 0;

    specs.forEach((sp, i) => {
      const th = sp.thickness ?? 0.042;
      const innerR = sp.innerRadius ?? 0;
      const geo = this._getGeometry(sp.outerRadius, innerR, th);
      const baseColor = new THREE.Color(sp.color);
      const mat = this.createPaperMaterial(sp.color, sp.roughness ?? 0.88);

      // Inter-ring ambient occlusion & directional drop shadow offset down-right from top-left 45° key
      if (i > 0) {
        const sMat = new THREE.MeshBasicMaterial({
          map: this.dotMat.interRingAoTex,
          transparent: true,
          opacity: shadowOpacity,
          depthWrite: false,
        });
        const sMesh = new THREE.Mesh(this.layerDropShadowGeo, sMat);
        const sRad = sp.outerRadius * 1.07;
        sMesh.scale.set(sRad, sRad, 1);
        sMesh.position.set(0.014, -0.018, zCursor - th * 0.34);
        sMesh.renderOrder = 3 + i;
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
      zCursor += th * 1.02;
    });

    // Crisp drop shadow behind the whole cardstock dot so every dot pops off the stage
    const backMat = new THREE.MeshBasicMaterial({
      map: this.dotMat.interRingAoTex,
      transparent: true,
      opacity: shadowOpacity * 0.92,
      depthWrite: false,
    });
    const backShadow = new THREE.Mesh(this.layerDropShadowGeo, backMat);
    const maxR = specs.reduce((m, s) => Math.max(m, s.outerRadius), 0.1) * 1.12;
    backShadow.scale.set(maxR, maxR, 1);
    backShadow.position.set(0.022, -0.028, -0.032);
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
      explodedSpread: opts?.explodedSpread ?? 0.12,
    };

    return group;
  }

  private _getLayerFrontZ(thickness: number): number {
    const bevel = Math.min(0.007, thickness * 0.16);
    return thickness * 0.5 + bevel;
  }

  /**
   * Standard 2-layer joint stack (shoulders, elbows, hips, knees) with 0.042u paper thickness.
   */
  buildJointDot(
    outerRadius: number,
    outerColor: string,
    innerColor: string,
    isFarSide = false,
    tag = 'joint'
  ): CardstockStack {
    return this.buildStack(
      [
        { outerRadius, color: outerColor, thickness: 0.042 },
        { outerRadius: outerRadius * 0.62, color: innerColor, thickness: 0.040 },
      ],
      { isFarSide, dotTag: tag, explodedSpread: 0.11 }
    );
  }

  /**
   * Doubled concentric target ring stack (hands, feet, paws, mandala shell center).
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
        { outerRadius, innerRadius: outerRadius * 0.56, color: c1, thickness: 0.044 },
        { outerRadius: outerRadius * 0.80, innerRadius: outerRadius * 0.36, color: c2, thickness: 0.042 },
        { outerRadius: outerRadius * 0.48, color: PAPER_COLORS.cream, thickness: 0.040 },
        { outerRadius: outerRadius * 0.25, color: c3, thickness: 0.036 },
      ],
      { isFarSide, isFootOval, dotTag: tag, explodedSpread: 0.12 }
    );
  }

  /**
   * Oversized 4-ring rainbow head stack + cream center face disc slot.
   */
  buildRainbowHeadStack(
    outerRadius: number,
    faceTexture: THREE.Texture,
    tag = 'head'
  ): {
    stack: CardstockStack;
    faceMesh: THREE.Mesh;
  } {
    const stack = this.buildStack(
      [
        { outerRadius: outerRadius * 1.00, innerRadius: outerRadius * 0.82, color: PAPER_COLORS.coral, thickness: 0.048 },
        { outerRadius: outerRadius * 0.88, innerRadius: outerRadius * 0.70, color: PAPER_COLORS.gold, thickness: 0.046 },
        { outerRadius: outerRadius * 0.76, innerRadius: outerRadius * 0.58, color: PAPER_COLORS.green, thickness: 0.044 },
        { outerRadius: outerRadius * 0.65, innerRadius: outerRadius * 0.48, color: PAPER_COLORS.sky, thickness: 0.042 },
        { outerRadius: outerRadius * 0.58, color: PAPER_COLORS.cream, thickness: 0.040, isFace: true },
      ],
      { dotTag: tag, explodedSpread: 0.145, shadowOpacity: 0.42 }
    );

    const faceGeo = new THREE.CircleGeometry(outerRadius * 0.568, 48);
    const faceMat = this.dotMat.createFaceMaterial(faceTexture);
    const faceMesh = new THREE.Mesh(faceGeo, faceMat);
    const topIdx = stack.userData.layers.length - 1;
    const topLayer = stack.userData.layers[topIdx];
    const topThickness = stack.userData.thicknesses[topIdx] ?? 0.040;
    faceMesh.position.set(0, 0, topLayer.position.z + this._getLayerFrontZ(topThickness) + 0.004);
    stack.add(faceMesh);

    return { stack, faceMesh };
  }

  /**
   * Applies smooth Z-axis explosion separation to any CardstockStack.
   */
  applyExplosion(stack: CardstockStack, explodedAmount: number, faceMesh?: THREE.Mesh): void {
    const { layers, shadows, thicknesses, explodedSpread } = stack.userData;
    const spread = explodedSpread ?? 0.12;
    let lastZ = 0;
    let lastThickness = 0.040;

    for (let i = 0; i < layers.length; i++) {
      const baseTh = thicknesses[i] ?? 0.042;
      const z = computeRingZOffset(i, baseTh * 1.02, explodedAmount, spread);
      layers[i].position.z = z;
      if (i > 0 && shadows[i - 1]) {
        shadows[i - 1].position.z = z - baseTh * 0.36 - explodedAmount * 0.022;
        (shadows[i - 1].material as THREE.MeshBasicMaterial).opacity = 0.44 * (1 - explodedAmount * 0.45);
      }
      lastZ = z;
      lastThickness = baseTh;
    }

    if (faceMesh) {
      faceMesh.position.z = lastZ + this._getLayerFrontZ(lastThickness) + 0.004;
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
   * Subtle warm studio rim sheen on emotional peaks (zero allocations per frame).
   */
  applyRimSheen(stack: CardstockStack, intensity: number, tintHex = '#FFE0A6'): void {
    const clamped = Math.max(0, Math.min(0.18, intensity));
    const { materials } = stack.userData;
    this._rimTint.set(tintHex);
    for (let i = 0; i < materials.length; i++) {
      if (clamped < 0.002) {
        materials[i].emissive.setHex(0x000000);
        materials[i].emissiveIntensity = 0;
      } else {
        materials[i].emissive.copy(this._rimTint);
        materials[i].emissiveIntensity = clamped;
      }
    }
  }

  dispose(): void {
    this.geoCache.forEach((g) => g.dispose());
    this.geoCache.clear();
    this.dotMat.dispose();
    this.layerDropShadowGeo.dispose();
  }
}
