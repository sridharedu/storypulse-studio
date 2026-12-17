import * as THREE from 'three';
import { clamp, smoothstep } from '../core/SeededRandom';

export interface PropTimelineConfig {
  spiderX?: number;
  spiderTopY?: number;
  spiderBottomY?: number;
  spiderLowerEndT?: number;
  spiderZipStartT?: number;
  birdStartT?: number;
  birdDur?: number;
  birdStartX?: number;
  birdEndX?: number;
  birdStartY?: number;
  birdEndY?: number;
}

/**
 * Deterministic prop animator for the two custom 2D silhouette props in Shot 1 & Shot 4:
 * - Spider (assets/props/spider_silhouette.png) at z = -8.5 on a 1px silver silk THREE.Line
 * - Night Bird (assets/props/bird_flap_strip.png) 4-frame wing-flap strip at z = -7.0
 */
export class PropAnimator {
  readonly group = new THREE.Group();
  private spiderMesh: THREE.Mesh | null = null;
  private silkLine: THREE.Line | null = null;
  private silkGeom: THREE.BufferGeometry | null = null;

  private birdMesh: THREE.Mesh | null = null;
  private birdTex: THREE.Texture | null = null;

  private cfg: Required<PropTimelineConfig> = {
    spiderX: -7.8,
    spiderTopY: 3.2,
    spiderBottomY: 1.8,
    spiderLowerEndT: 8.0,
    spiderZipStartT: 25.2,
    birdStartT: 25.2,
    birdDur: 2.2,
    birdStartX: -3.2,
    birdEndX: 5.8,
    birdStartY: 2.0,
    birdEndY: 4.9,
  };

  async load(propsRoot = '/assets/props'): Promise<void> {
    const loader = new THREE.TextureLoader();
    const loadTex = (url: string) =>
      new Promise<THREE.Texture>((resolve, reject) => {
        loader.load(
          url,
          (tex) => {
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.minFilter = THREE.LinearFilter;
            tex.magFilter = THREE.LinearFilter;
            resolve(tex);
          },
          undefined,
          reject
        );
      });

    const [spiderTex, birdTex] = await Promise.all([
      loadTex(`${propsRoot}/spider_silhouette.png`),
      loadTex(`${propsRoot}/bird_flap_strip.png`),
    ]);

    // 1. Spider + 1px backlit silver silk thread at z = -8.5
    const spiderMat = new THREE.MeshBasicMaterial({
      map: spiderTex,
      transparent: true,
      depthWrite: false,
    });
    this.spiderMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 0.92), spiderMat);
    this.spiderMesh.position.set(this.cfg.spiderX, this.cfg.spiderTopY, -3.5);
    this.spiderMesh.renderOrder = 3;

    const anchorY = 6.6;
    const positions = new Float32Array([
      this.cfg.spiderX, anchorY, -3.52,
      this.cfg.spiderX, this.cfg.spiderTopY + 0.14, -3.52,
    ]);
    this.silkGeom = new THREE.BufferGeometry();
    this.silkGeom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const silkMat = new THREE.LineBasicMaterial({
      color: new THREE.Color('#cfd8e3'),
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    this.silkLine = new THREE.Line(this.silkGeom, silkMat);
    this.silkLine.renderOrder = 2;

    // 2. Night Bird 4-frame sprite strip in L2 canopy at z = -7.0
    birdTex.repeat.set(0.25, 1.0);
    birdTex.wrapS = THREE.ClampToEdgeWrapping;
    birdTex.wrapT = THREE.ClampToEdgeWrapping;
    this.birdTex = birdTex;

    const birdMat = new THREE.MeshBasicMaterial({
      map: birdTex,
      transparent: true,
      depthWrite: false,
    });
    this.birdMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.55, 1.55), birdMat);
    this.birdMesh.position.set(this.cfg.birdStartX, this.cfg.birdStartY, -2.5);
    this.birdMesh.visible = false;
    this.birdMesh.renderOrder = 4;

    this.group.add(this.silkLine, this.spiderMesh, this.birdMesh);
  }

  setConfig(config?: PropTimelineConfig): void {
    if (!config) return;
    this.cfg = { ...this.cfg, ...config };
  }

  evaluateAt(t: number, lightningAmt = 0): void {
    // --- Spider deterministic silk descent & panic zip-up ---
    if (this.spiderMesh && this.silkLine && this.silkGeom) {
      const zipEnd = this.cfg.spiderZipStartT + 0.55;
      let spiderY = this.cfg.spiderTopY;
      let visible = true;

      if (t <= this.cfg.spiderLowerEndT) {
        const u = smoothstep(0.0, this.cfg.spiderLowerEndT, t);
        spiderY = this.cfg.spiderTopY + (this.cfg.spiderBottomY - this.cfg.spiderTopY) * u;
      } else if (t < this.cfg.spiderZipStartT) {
        const sway = t < 24.5 ? Math.sin(t * 1.5) * 0.045 : 0;
        spiderY = this.cfg.spiderBottomY + sway;
      } else if (t <= zipEnd) {
        const u = smoothstep(this.cfg.spiderZipStartT, zipEnd, t);
        spiderY = this.cfg.spiderBottomY + (6.6 - this.cfg.spiderBottomY) * u;
      } else {
        visible = false;
      }

      this.spiderMesh.visible = visible;
      this.silkLine.visible = visible;
      if (visible) {
        const swayX = t < 24.5 ? Math.sin(t * 1.1) * 0.03 : 0;
        const sx = this.cfg.spiderX + swayX;
        this.spiderMesh.position.set(sx, spiderY, -3.5);
        this.spiderMesh.rotation.z = Math.sin(t * 1.7) * 0.05;

        const attr = this.silkGeom.getAttribute('position') as THREE.BufferAttribute;
        attr.setXYZ(0, this.cfg.spiderX, 6.6, -3.52);
        attr.setXYZ(1, sx, spiderY + 0.14, -3.52);
        attr.needsUpdate = true;

        (this.silkLine.material as THREE.LineBasicMaterial).opacity = Math.min(0.9, 0.44 + lightningAmt * 0.35);
      }
    }

    // --- Night Bird wing-flap burst in Shot 4 ---
    if (this.birdMesh && this.birdTex) {
      const tEnd = this.cfg.birdStartT + this.cfg.birdDur;
      if (t >= this.cfg.birdStartT && t <= tEnd) {
        const elapsed = t - this.cfg.birdStartT;
        const u = clamp(elapsed / this.cfg.birdDur, 0, 1);
        const frameIdx = Math.floor(elapsed * 16.0) % 4;
        this.birdTex.offset.set(frameIdx * 0.25, 0);

        const bx = this.cfg.birdStartX + (this.cfg.birdEndX - this.cfg.birdStartX) * u;
        const arcY = Math.sin(u * Math.PI) * 0.38;
        const by = this.cfg.birdStartY + (this.cfg.birdEndY - this.cfg.birdStartY) * u + arcY;

        this.birdMesh.visible = true;
        this.birdMesh.position.set(bx, by, -2.5);
        this.birdMesh.rotation.z = 0.18 + Math.sin(elapsed * 18.0) * 0.08;
      } else {
        this.birdMesh.visible = false;
      }
    }
  }
}
