import * as THREE from 'three';

export interface BiomePlaneSpec {
  id: string;
  path: string;
  z: number;
  tint: string;
  transparent: boolean;
}

export interface BiomeManifest {
  id: string;
  aspect: number;
  plateResolution: [number, number];
  cameraDefaults: {
    fovDeg: number;
    cameraZ: number;
    centerY: number;
    visibleHeightAtZ0: number;
    visibleWidthAtZ0: number;
  };
  planes: BiomePlaneSpec[];
  puddleMask: string;
  groundY: number;
  groundProfile: Array<{ nx: number; ny: number }>;
}

/**
 * Mounts 5 painted 3840x1440 transparent PNG biome layers into Z-space
 * aligned cleanly to the narrow-FOV PerspectiveCamera(20, 16/9) frustum.
 */
export class BiomeLoader {
  readonly group = new THREE.Group();
  manifest: BiomeManifest | null = null;
  puddleMaskTexture: THREE.Texture | null = null;
  readonly planeMeshes = new Map<string, THREE.Mesh>();

  async load(biomeRoot = '/assets/biomes/limbo_forest'): Promise<BiomeManifest> {
    const res = await fetch(`${biomeRoot}/biome.json`);
    if (!res.ok) throw new Error(`Failed to load biome.json (${res.status})`);
    const manifest = (await res.json()) as BiomeManifest;
    this.manifest = manifest;

    const loader = new THREE.TextureLoader();
    const fovRad = THREE.MathUtils.degToRad(manifest.cameraDefaults.fovDeg);
    const camZ = manifest.cameraDefaults.cameraZ;
    const centerY = manifest.cameraDefaults.centerY;
    const plateAspect = manifest.plateResolution[0] / manifest.plateResolution[1];

    const loadTex = (url: string, isSRGB: boolean) =>
      new Promise<THREE.Texture>((resolve, reject) => {
        loader.load(
          url,
          (tex) => {
            tex.colorSpace = isSRGB ? THREE.SRGBColorSpace : THREE.NoColorSpace;
            tex.minFilter = THREE.LinearFilter;
            tex.magFilter = THREE.LinearFilter;
            resolve(tex);
          },
          undefined,
          reject
        );
      });

    const [puddleMask, ...planeTexs] = await Promise.all([
      loadTex(`${biomeRoot}/${manifest.puddleMask}`, false),
      ...manifest.planes.map((p) => loadTex(`${biomeRoot}/${p.path}`, true)),
    ]);
    this.puddleMaskTexture = puddleMask;

    manifest.planes.forEach((p, idx) => {
      const dist = Math.max(1.0, camZ - p.z);
      const visH = 2.0 * dist * Math.tan(fovRad * 0.5);
      // Generous 1.04x overscan on vertical + 2.6667:1 horizontal width prevents pan/shake edge gaps
      const planeH = visH * 1.04;
      const planeW = planeH * plateAspect;

      const geo = new THREE.PlaneGeometry(planeW, planeH);
      const mat = new THREE.MeshBasicMaterial({
        map: planeTexs[idx],
        color: new THREE.Color(p.tint || '#ffffff'),
        transparent: p.transparent,
        alphaTest: p.transparent ? 0.02 : 0.0,
        depthWrite: !p.transparent,
      });

      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(0, centerY, p.z);
      mesh.name = p.id;
      this.planeMeshes.set(p.id, mesh);
      this.group.add(mesh);
    });

    return manifest;
  }

  /**
   * Computes exact world ground Y for any world X coordinate at Z = 0,
   * using the topmost ground contour extracted from L3_ground.png.
   */
  getGroundY(x: number): number {
    if (!this.manifest || !this.manifest.groundProfile.length) return -1.55;
    const { cameraDefaults, plateResolution, groundProfile } = this.manifest;
    const visH = cameraDefaults.visibleHeightAtZ0 * 1.04;
    const plateW = visH * (plateResolution[0] / plateResolution[1]);
    const nx = Math.max(0, Math.min(1, x / plateW + 0.5));
    const idxF = nx * (groundProfile.length - 1);
    const i0 = Math.floor(idxF);
    const i1 = Math.min(groundProfile.length - 1, i0 + 1);
    const frac = idxF - i0;
    const ny = groundProfile[i0].ny * (1 - frac) + groundProfile[i1].ny * frac;
    return cameraDefaults.centerY + (0.5 - ny) * visH;
  }
}
