import * as THREE from 'three';
import { PAPER_COLORS } from '../paper/paperKinematics';

/**
 * Flexible Painterly Botanical Backdrop & Slate-Blue Studio Mat.
 * Synthesizes lush gouache/watercolor botanical depth layers entirely in code
 * so zero external image requests can fail while keeping foreground rainbow
 * cardstock dots razor-sharp with maximum figure-ground contrast.
 */
export class PainterlyBotanicalStage {
  readonly group = new THREE.Group();
  private readonly textures: THREE.Texture[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly floatingMotes: THREE.InstancedMesh;
  private readonly moteData: Array<{ x: number; y: number; z: number; speed: number; phase: number; scale: number }> = [];
  private readonly dummy = new THREE.Object3D();

  constructor(maxAnisotropy = 4) {
    // 1. Slate-blue studio paper ground mat (clean matte texture fading into horizon fog)
    const floorTex = this._paintGroundMatTexture();
    floorTex.anisotropy = Math.max(1, maxAnisotropy);
    const floorGeo = new THREE.PlaneGeometry(60, 44);
    floorGeo.rotateX(-Math.PI * 0.5);
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.14,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.position.set(0, 0, -3.5);
    floor.receiveShadow = true;
    this.group.add(floor);
    this.textures.push(floorTex);
    this.geometries.push(floorGeo);
    this.materials.push(floorMat);

    // 2. Distant painterly atmospheric sky & misty clearing backdrop (z = -18)
    const skyTex = this._paintSkyBackdrop();
    const skyGeo = new THREE.PlaneGeometry(76, 21);
    const skyMat = new THREE.MeshBasicMaterial({ map: skyTex, fog: false });
    const skyMesh = new THREE.Mesh(skyGeo, skyMat);
    skyMesh.position.set(0, 5.6, -18);
    this.group.add(skyMesh);
    this.textures.push(skyTex);
    this.geometries.push(skyGeo);
    this.materials.push(skyMat);

    // 3. Mid-far painterly misty tree silhouettes & rolling botanical hills (z = -11.5)
    const farCanopyTex = this._paintBotanicalLayer('far');
    const farGeo = new THREE.PlaneGeometry(54, 12.2);
    const farMat = new THREE.MeshBasicMaterial({
      map: farCanopyTex,
      transparent: true,
      depthWrite: false,
      fog: true,
    });
    const farMesh = new THREE.Mesh(farGeo, farMat);
    farMesh.position.set(0, 6.0, -11.5);
    this.group.add(farMesh);
    this.textures.push(farCanopyTex);
    this.geometries.push(farGeo);
    this.materials.push(farMat);

    // 4. Mid painterly botanical foliage planted cleanly at floor y = 0 (open calm center stage! z = -6.0)
    const midTex = this._paintBotanicalLayer('mid');
    const midGeo = new THREE.PlaneGeometry(36, 8.8);
    const midMat = new THREE.MeshBasicMaterial({
      map: midTex,
      transparent: true,
      depthWrite: false,
      fog: true,
    });
    const midMesh = new THREE.Mesh(midGeo, midMat);
    midMesh.position.set(0, 4.35, -6.0);
    this.group.add(midMesh);
    this.textures.push(midTex);
    this.geometries.push(midGeo);
    this.materials.push(midMat);

    // 5. Delicate soft-focus translucent floating botanical motes (subtle alive atmosphere)
    const moteGeo = new THREE.CircleGeometry(0.022, 10);
    const moteMat = new THREE.MeshBasicMaterial({
      color: 0xf4efe0,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    const count = 42;
    this.floatingMotes = new THREE.InstancedMesh(moteGeo, moteMat, count);
    this.floatingMotes.frustumCulled = false;

    let seed = 8821;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < count; i++) {
      this.moteData.push({
        x: (rand() - 0.5) * 9.5,
        y: 0.25 + rand() * 3.8,
        z: -4.8 + rand() * 6.0,
        speed: 0.10 + rand() * 0.16,
        phase: rand() * Math.PI * 2,
        scale: 0.55 + rand() * 1.15,
      });
    }
    this.group.add(this.floatingMotes);
    this.geometries.push(moteGeo);
    this.materials.push(moteMat);
    this.update(0);
  }

  private _paintGroundMatTexture(): THREE.CanvasTexture {
    const size = 512;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;

    ctx.fillStyle = PAPER_COLORS.slateDark;
    ctx.fillRect(0, 0, size, size);

    // Soft radial lighting pool under stage center
    const pool = ctx.createRadialGradient(size * 0.5, size * 0.56, 20, size * 0.5, size * 0.56, size * 0.48);
    pool.addColorStop(0.0, 'rgba(92, 126, 142, 0.55)');
    pool.addColorStop(0.55, 'rgba(62, 92, 110, 0.20)');
    pool.addColorStop(1.0, 'rgba(30, 48, 60, 0.0)');
    ctx.fillStyle = pool;
    ctx.fillRect(0, 0, size, size);

    // Tactile matte paper mat speckles
    let seed = 4123;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 1600; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const a = 0.025 + rand() * 0.04;
      ctx.fillStyle = rand() > 0.5 ? `rgba(244,239,224,${a})` : `rgba(18,28,36,${a})`;
      ctx.fillRect(x, y, 2, 2);
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private _paintSkyBackdrop(): THREE.CanvasTexture {
    const w = 1280;
    const h = 540;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;

    // Calm slate-blue to sage-mist gradient framing warm rainbow characters
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0.0, '#223644');
    grad.addColorStop(0.45, '#314D5F');
    grad.addColorStop(0.78, '#4E6F78');
    grad.addColorStop(1.0, '#2B4252');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Soft warm atmospheric glow behind center stage so rainbow rings shine
    const glow = ctx.createRadialGradient(w * 0.5, h * 0.62, 30, w * 0.5, h * 0.62, w * 0.36);
    glow.addColorStop(0.0, 'rgba(218, 224, 212, 0.36)');
    glow.addColorStop(0.50, 'rgba(130, 162, 164, 0.16)');
    glow.addColorStop(1.0, 'rgba(46, 71, 89, 0.0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    // Subtle painterly diagonal sunlit shafts
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < 4; i++) {
      const x0 = w * (0.18 + i * 0.19);
      const rg = ctx.createLinearGradient(x0, 0, x0 + 180, h);
      rg.addColorStop(0, 'rgba(255, 244, 218, 0.065)');
      rg.addColorStop(0.7, 'rgba(255, 244, 218, 0.02)');
      rg.addColorStop(1, 'rgba(255, 244, 218, 0.0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.moveTo(x0, 0);
      ctx.lineTo(x0 + 120, 0);
      ctx.lineTo(x0 + 290, h);
      ctx.lineTo(x0 + 95, h);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private _paintBotanicalLayer(depth: 'far' | 'mid'): THREE.CanvasTexture {
    const w = 1536;
    const h = 620;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, w, h);

    let seed = depth === 'far' ? 1103 : 2971;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const drawLeafCluster = (
      cx: number,
      cy: number,
      baseR: number,
      colors: string[],
      leaves: number,
      alpha: number
    ) => {
      for (let i = 0; i < leaves; i++) {
        const ang = -Math.PI * 0.88 + rand() * Math.PI * 0.76;
        const dist = rand() * baseR * 0.72;
        const lx = cx + Math.cos(ang) * dist * 1.15;
        const ly = cy + Math.sin(ang) * dist * 0.85;
        const rw = (0.38 + rand() * 0.36) * baseR;
        const rh = rw * (0.48 + rand() * 0.25);

        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(ang + (rand() - 0.5) * 0.5);
        ctx.fillStyle = colors[Math.floor(rand() * colors.length)];
        ctx.globalAlpha = alpha * (0.72 + rand() * 0.28);
        ctx.beginPath();
        ctx.ellipse(0, 0, rw, rh, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    };

    const drawFernFrond = (x0: number, y0: number, len: number, lean: number, color: string, alpha: number) => {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = 3;
      const steps = 11;
      for (let i = 1; i <= steps; i++) {
        const u = i / steps;
        const px = x0 + Math.sin(lean) * len * u + Math.sin(u * 2.2) * 14 * Math.sign(lean || 1);
        const py = y0 - Math.cos(lean) * len * u;
        const lw = (1 - u * 0.62) * 34;
        const lh = lw * 0.32;
        for (const side of [-1, 1]) {
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(lean + side * 0.92);
          ctx.beginPath();
          ctx.ellipse(side * lw * 0.45, 0, lw * 0.55, lh, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
      ctx.restore();
    };

    if (depth === 'far') {
      // Soft rolling misty hills across bottom horizon
      ctx.fillStyle = 'rgba(54, 82, 82, 0.58)';
      ctx.beginPath();
      ctx.moveTo(0, h);
      ctx.bezierCurveTo(w * 0.22, h * 0.62, w * 0.42, h * 0.72, w * 0.55, h * 0.78);
      ctx.bezierCurveTo(w * 0.72, h * 0.84, w * 0.86, h * 0.58, w, h * 0.68);
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();

      // Gentle gouache botanical tree canopies framing the clearing (calm center!)
      const farTrees = [
        { x: 460, y: 245, r: 120 },
        { x: 600, y: 315, r: 92 },
        { x: 936, y: 300, r: 96 },
        { x: 1076, y: 235, r: 126 },
      ];
      for (const t of farTrees) {
        ctx.fillStyle = 'rgba(42, 66, 66, 0.50)';
        ctx.fillRect(t.x - 10, t.y, 20, h - t.y);
        drawLeafCluster(t.x, t.y, t.r, ['#496B68', '#5E827B', '#3E5E5B'], 22, 0.52);
      }
    } else {
      // Lush side-framing painterly botanicals visible in Front thirds
      // while leaving generous open negative space behind the rainbow dot character
      const sideTrees = [
        { x: 520, y: 205, r: 128, tw: 22 },
        { x: 625, y: 330, r: 86, tw: 13 },
        { x: 912, y: 335, r: 88, tw: 13 },
        { x: 1018, y: 200, r: 134, tw: 24 },
        { x: 350, y: 255, r: 112, tw: 18 },
        { x: 1185, y: 250, r: 114, tw: 18 },
      ];
      for (const t of sideTrees) {
        ctx.fillStyle = 'rgba(38, 60, 56, 0.72)';
        ctx.beginPath();
        ctx.moveTo(t.x - t.tw * 0.45, t.y + 40);
        ctx.lineTo(t.x + t.tw * 0.45, t.y + 40);
        ctx.lineTo(t.x + t.tw * 0.7, h);
        ctx.lineTo(t.x - t.tw * 0.7, h);
        ctx.closePath();
        ctx.fill();

        drawLeafCluster(t.x, t.y, t.r, ['#3E6258', '#587E6E', '#759B82', '#9DB39B'], 26, 0.78);
      }

      // Soft botanical ferns framing the left & right foreground clearing edges
      drawFernFrond(520, h + 12, 235, 0.42, '#4A6E5F', 0.78);
      drawFernFrond(615, h + 12, 180, 0.65, '#648A75', 0.66);
      drawFernFrond(1016, h + 12, 240, -0.44, '#4A6E5F', 0.78);
      drawFernFrond(922, h + 12, 185, -0.67, '#648A75', 0.66);
    }

    // Softly fade far left/right edges AND very bottom base into ground mist so trunks look planted
    ctx.save();
    ctx.globalCompositeOperation = 'destination-in';
    const fade = ctx.createLinearGradient(0, 0, w, 0);
    fade.addColorStop(0.0, 'rgba(0,0,0,0)');
    fade.addColorStop(0.11, 'rgba(0,0,0,1)');
    fade.addColorStop(0.89, 'rgba(0,0,0,1)');
    fade.addColorStop(1.0, 'rgba(0,0,0,0)');
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, w, h);

    const bFade = ctx.createLinearGradient(0, h * 0.78, 0, h);
    bFade.addColorStop(0.0, 'rgba(0,0,0,1)');
    bFade.addColorStop(1.0, 'rgba(0,0,0,0)');
    ctx.fillStyle = bFade;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  update(t: number): void {
    for (let i = 0; i < this.moteData.length; i++) {
      const m = this.moteData[i];
      const y = m.y + Math.sin(t * m.speed * 3.0 + m.phase) * 0.22;
      const x = m.x + Math.cos(t * m.speed * 2.1 + m.phase) * 0.18;
      this.dummy.position.set(x, y, m.z);
      this.dummy.scale.setScalar(m.scale);
      this.dummy.updateMatrix();
      this.floatingMotes.setMatrixAt(i, this.dummy.matrix);
    }
    this.floatingMotes.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.textures.forEach((t) => t.dispose());
    this.geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
  }
}
