import * as THREE from 'three';

/**
 * Tactile Matte Cardstock Material & Procedural Paper-Fiber Texture System (`v2.0`).
 * Produces calibrated, rich, un-bleached matte cardstock surfaces with:
 * - Procedural cotton-pulp fibrous albedo micro-variation
 * - Procedural tactile normal & roughness maps (roughness = 0.88, metalness = 0.0)
 * - Soft directional inter-ring ambient occlusion / drop-shadow cards calibrated
 *   to the top-left 45-degree studio key light.
 */
export class RainbowPaperDotMat {
  readonly albedoTex: THREE.CanvasTexture;
  readonly normalTex: THREE.CanvasTexture;
  readonly roughnessTex: THREE.CanvasTexture;
  readonly contactShadowTex: THREE.CanvasTexture;
  readonly interRingAoTex: THREE.CanvasTexture;
  private readonly maxAnisotropy: number;

  constructor(maxAnisotropy = 4) {
    this.maxAnisotropy = Math.max(1, maxAnisotropy);
    const maps = this._generatePaperFiberMaps();
    this.albedoTex = maps.albedoTex;
    this.normalTex = maps.normalTex;
    this.roughnessTex = maps.roughnessTex;
    this.contactShadowTex = this._createRadialShadowTexture(0.84, 0.44);
    this.interRingAoTex = this._createRadialShadowTexture(0.90, 0.56);
  }

  private _generatePaperFiberMaps(): {
    albedoTex: THREE.CanvasTexture;
    normalTex: THREE.CanvasTexture;
    roughnessTex: THREE.CanvasTexture;
  } {
    const size = 256;
    const heightField = new Float32Array(size * size);

    // Deterministic LCG for repeatable fibrous paper grain across runs
    let seed = 7391;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    // Base multi-scale cotton paper tooth
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const fine = (rand() - 0.5) * 0.58;
        const grainWave =
          Math.sin((x / size) * Math.PI * 12) * Math.cos((y / size) * Math.PI * 10) * 0.12 +
          Math.sin(((x + y) / size) * Math.PI * 18) * 0.08;
        heightField[y * size + x] = 0.5 + fine * 0.42 + grainWave;
      }
    }

    // Stamp tiny embedded cellulose pulp fibers into the height field
    const fiberCount = 460;
    for (let f = 0; f < fiberCount; f++) {
      const x0 = rand() * size;
      const y0 = rand() * size;
      const len = 4 + rand() * 11;
      const ang = rand() * Math.PI * 2;
      const raised = rand() > 0.45 ? 0.16 : -0.14;
      const steps = Math.ceil(len * 1.5);
      for (let s = 0; s <= steps; s++) {
        const u = s / steps;
        const px = Math.floor((x0 + Math.cos(ang) * len * u + size * 2) % size);
        const py = Math.floor((y0 + Math.sin(ang) * len * u + size * 2) % size);
        const idx = py * size + px;
        heightField[idx] = Math.max(0, Math.min(1, heightField[idx] + raised));
      }
    }

    // Build Albedo, Normal, and Roughness canvases from the shared fiber height field
    const albedoCanvas = document.createElement('canvas');
    albedoCanvas.width = size;
    albedoCanvas.height = size;
    const albedoCtx = albedoCanvas.getContext('2d')!;
    const albedoImg = albedoCtx.createImageData(size, size);

    const normalCanvas = document.createElement('canvas');
    normalCanvas.width = size;
    normalCanvas.height = size;
    const normalCtx = normalCanvas.getContext('2d')!;
    const normalImg = normalCtx.createImageData(size, size);

    const roughCanvas = document.createElement('canvas');
    roughCanvas.width = size;
    roughCanvas.height = size;
    const roughCtx = roughCanvas.getContext('2d')!;
    const roughImg = roughCtx.createImageData(size, size);

    const sampleH = (x: number, y: number): number => {
      const wx = ((x % size) + size) % size;
      const wy = ((y % size) + size) % size;
      return heightField[wy * size + wx];
    };

    const normalStrength = 2.4;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const idx = (y * size + x) * 4;
        const h = sampleH(x, y);

        // Albedo: subtle warm-neutral paper tooth modulation (centered near 246 so colors stay rich!)
        const lum = Math.max(216, Math.min(255, Math.round(234 + (h - 0.5) * 42)));
        albedoImg.data[idx] = lum;
        albedoImg.data[idx + 1] = Math.max(212, lum - 2);
        albedoImg.data[idx + 2] = Math.max(206, lum - 6);
        albedoImg.data[idx + 3] = 255;

        // Normal map from Sobel-like height gradient
        const dx = (sampleH(x + 1, y) - sampleH(x - 1, y)) * normalStrength;
        const dy = (sampleH(x, y + 1) - sampleH(x, y - 1)) * normalStrength;
        let nx = -dx;
        let ny = -dy;
        let nz = 1.0;
        const invLen = 1 / Math.hypot(nx, ny, nz);
        nx *= invLen;
        ny *= invLen;
        nz *= invLen;
        normalImg.data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
        normalImg.data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
        normalImg.data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
        normalImg.data[idx + 3] = 255;

        // Roughness map centered firmly around 0.88 (212..242 in 0..255)
        const rVal = Math.max(208, Math.min(246, Math.round(226 + (0.5 - h) * 34)));
        roughImg.data[idx] = rVal;
        roughImg.data[idx + 1] = rVal;
        roughImg.data[idx + 2] = rVal;
        roughImg.data[idx + 3] = 255;
      }
    }

    albedoCtx.putImageData(albedoImg, 0, 0);
    normalCtx.putImageData(normalImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);

    const configure = (c: HTMLCanvasElement, isColor: boolean): THREE.CanvasTexture => {
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(1.6, 1.6);
      tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.anisotropy = this.maxAnisotropy;
      return tex;
    };

    return {
      albedoTex: configure(albedoCanvas, true),
      normalTex: configure(normalCanvas, false),
      roughnessTex: configure(roughCanvas, false),
    };
  }

  private _createRadialShadowTexture(centerAlpha: number, midAlpha: number): THREE.CanvasTexture {
    const size = 128;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2 - 2);
    g.addColorStop(0.0, `rgba(9, 15, 22, ${centerAlpha})`);
    g.addColorStop(0.52, `rgba(11, 18, 26, ${midAlpha})`);
    g.addColorStop(0.82, 'rgba(12, 20, 28, 0.14)');
    g.addColorStop(1.0, 'rgba(12, 20, 28, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  /**
   * Creates a tactile matte cardstock material with fibrous paper normal/roughness maps.
   * Keeps envMapIntensity low (0.08) so rich pigment saturation is never bleached.
   */
  createCardstockMaterial(colorHex: string, roughness = 0.88): THREE.MeshStandardMaterial {
    return new THREE.MeshStandardMaterial({
      color: new THREE.Color(colorHex),
      map: this.albedoTex,
      normalMap: this.normalTex,
      normalScale: new THREE.Vector2(0.42, 0.42),
      roughnessMap: this.roughnessTex,
      roughness,
      metalness: 0.0,
      envMapIntensity: 0.08,
    });
  }

  /**
   * Creates a calibrated matte face-disc material bound to DotFaceCanvas.
   */
  createFaceMaterial(faceTexture: THREE.Texture): THREE.MeshStandardMaterial {
    return new THREE.MeshStandardMaterial({
      color: new THREE.Color('#FFFFFF'),
      map: faceTexture,
      normalMap: this.normalTex,
      normalScale: new THREE.Vector2(0.22, 0.22),
      roughness: 0.90,
      metalness: 0.0,
      envMapIntensity: 0.06,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
  }

  dispose(): void {
    this.albedoTex.dispose();
    this.normalTex.dispose();
    this.roughnessTex.dispose();
    this.contactShadowTex.dispose();
    this.interRingAoTex.dispose();
  }
}
