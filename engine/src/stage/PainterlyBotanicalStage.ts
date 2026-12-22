import * as THREE from 'three';
import { PARALLAX_SPEEDS } from '../paper/paperKinematics';

interface ParallaxPlane {
  mesh: THREE.Mesh;
  tex: THREE.CanvasTexture;
  speed: number;
  worldUnitsPerTile: number;
}

/**
 * Colorful 5-Layer (L0–L4) Infinite-Parallax Rainbow Paper-Craft World.
 * Every texture is drawn with exact periodic horizontal wrap-around so
 * walking, running, and the 50s Journey Act scroll endlessly with zero seams.
 */
export class PainterlyBotanicalStage {
  readonly group = new THREE.Group();
  private readonly textures: THREE.Texture[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly layers: ParallaxPlane[] = [];
  private readonly floatingMotes: THREE.InstancedMesh;
  private readonly moteData: Array<{
    x: number;
    y: number;
    z: number;
    speed: number;
    phase: number;
    scale: number;
  }> = [];
  private readonly dummy = new THREE.Object3D();

  constructor(maxAnisotropy = 4) {
    const aniso = Math.max(1, maxAnisotropy);

    // ─── L0: Luminous Rainbow Sky & Horizon (z = -24, 0.03x) ───
    const l0Tex = this._paintL0RainbowSky();
    l0Tex.anisotropy = aniso;
    l0Tex.wrapS = THREE.RepeatWrapping;
    l0Tex.wrapT = THREE.ClampToEdgeWrapping;
    const l0W = 68;
    const l0TileW = 34;
    l0Tex.repeat.set(l0W / l0TileW, 1);
    const l0Geo = new THREE.PlaneGeometry(l0W, 24);
    const l0Mat = new THREE.MeshBasicMaterial({ map: l0Tex, fog: false });
    const l0Mesh = new THREE.Mesh(l0Geo, l0Mat);
    l0Mesh.position.set(0, 6.2, -24);
    this.group.add(l0Mesh);
    this._track(l0Mesh, l0Geo, l0Mat, l0Tex, PARALLAX_SPEEDS.L0, l0TileW);

    // ─── L1: Far Painted Rainbow Hills & Distant Trees (z = -16, 0.16x) ───
    const l1Tex = this._paintL1FarHills();
    l1Tex.anisotropy = aniso;
    l1Tex.wrapS = THREE.RepeatWrapping;
    l1Tex.wrapT = THREE.ClampToEdgeWrapping;
    const l1W = 54;
    const l1TileW = 18;
    l1Tex.repeat.set(l1W / l1TileW, 1);
    const l1Geo = new THREE.PlaneGeometry(l1W, 10.6);
    const l1Mat = new THREE.MeshBasicMaterial({
      map: l1Tex,
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    const l1Mesh = new THREE.Mesh(l1Geo, l1Mat);
    l1Mesh.position.set(0, 4.9, -16);
    this.group.add(l1Mesh);
    this._track(l1Mesh, l1Geo, l1Mat, l1Tex, PARALLAX_SPEEDS.L1, l1TileW);

    // ─── L2: Mid Colorful Botanical Forest & Blossoms (z = -9.2, 0.38x) ───
    const l2Tex = this._paintL2MidForest();
    l2Tex.anisotropy = aniso;
    l2Tex.wrapS = THREE.RepeatWrapping;
    l2Tex.wrapT = THREE.ClampToEdgeWrapping;
    const l2W = 42;
    const l2TileW = 14;
    l2Tex.repeat.set(l2W / l2TileW, 1);
    const l2Geo = new THREE.PlaneGeometry(l2W, 9.2);
    const l2Mat = new THREE.MeshBasicMaterial({
      map: l2Tex,
      transparent: true,
      depthWrite: false,
      fog: true,
    });
    const l2Mesh = new THREE.Mesh(l2Geo, l2Mat);
    l2Mesh.position.set(0, 4.55, -9.2);
    this.group.add(l2Mesh);
    this._track(l2Mesh, l2Geo, l2Mat, l2Tex, PARALLAX_SPEEDS.L2, l2TileW);

    // ─── L3: Tactile Rainbow Meadow Ground Path (y = 0, 1.00x) ───
    const l3Tex = this._paintL3GroundPath();
    l3Tex.anisotropy = aniso;
    l3Tex.wrapS = THREE.RepeatWrapping;
    l3Tex.wrapT = THREE.ClampToEdgeWrapping;
    const l3W = 64;
    const l3TileW = 8.0;
    l3Tex.repeat.set(l3W / l3TileW, 1);
    const l3Geo = new THREE.PlaneGeometry(l3W, 42);
    l3Geo.rotateX(-Math.PI * 0.5);
    const l3Mat = new THREE.MeshStandardMaterial({
      map: l3Tex,
      roughness: 0.95,
      metalness: 0.0,
      envMapIntensity: 0.14,
    });
    const l3Mesh = new THREE.Mesh(l3Geo, l3Mat);
    l3Mesh.position.set(0, 0, -1.0); // spans z = -22 to +20 so Beat 5 pull-back never shows edge
    l3Mesh.receiveShadow = true;
    this.group.add(l3Mesh);
    this._track(l3Mesh, l3Geo, l3Mat, l3Tex, PARALLAX_SPEEDS.L3, l3TileW);

    // ─── L4: Rooted Foreground Colorful Botanical Framing (z = +5.0, 1.42x) ───
    const l4Tex = this._paintL4Foreground();
    l4Tex.anisotropy = aniso;
    l4Tex.wrapS = THREE.RepeatWrapping;
    l4Tex.wrapT = THREE.ClampToEdgeWrapping;
    const l4W = 36;
    const l4TileW = 12.0;
    l4Tex.repeat.set(l4W / l4TileW, 1);
    const l4Geo = new THREE.PlaneGeometry(l4W, 0.96);
    const l4Mat = new THREE.MeshBasicMaterial({
      map: l4Tex,
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    const l4Mesh = new THREE.Mesh(l4Geo, l4Mat);
    l4Mesh.position.set(0, 0.46, 5.0); // grows straight out of foreground emerald grass
    l4Mesh.renderOrder = 30;
    this.group.add(l4Mesh);
    this._track(l4Mesh, l4Geo, l4Mat, l4Tex, PARALLAX_SPEEDS.L4, l4TileW);

    // ─── Colorful Soft Bokeh / Paper Pollen Motes ───
    const moteGeo = new THREE.CircleGeometry(0.032, 12);
    const moteMat = new THREE.MeshBasicMaterial({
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
    const count = 48;
    this.floatingMotes = new THREE.InstancedMesh(moteGeo, moteMat, count);
    this.floatingMotes.frustumCulled = false;

    let seed = 8821;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < count; i++) {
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
    this.materials.push(moteMat);
    this.update(0, 0);
  }

  private _track(
    mesh: THREE.Mesh,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    tex: THREE.CanvasTexture,
    speed: number,
    worldUnitsPerTile: number
  ): void {
    this.geometries.push(geo);
    this.materials.push(mat);
    this.textures.push(tex);
    this.layers.push({ mesh, tex, speed, worldUnitsPerTile });
  }

  /** Helper: executes a drawing callback 3× at x-w, x, x+w for guaranteed zero-seam wrapping. */
  private _drawWrapped(w: number, drawFn: (offsetX: number) => void): void {
    drawFn(-w);
    drawFn(0);
    drawFn(w);
  }

  private _paintL0RainbowSky(): THREE.CanvasTexture {
    const w = 1280;
    const h = 640;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;

    // Radiant rainbow storybook sky gradient (lavender -> sky -> aqua -> butter gold -> coral peach)
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0.0, '#6B59A8');
    grad.addColorStop(0.24, '#56A9D9');
    grad.addColorStop(0.50, '#8AD8CB');
    grad.addColorStop(0.74, '#FBE08C');
    grad.addColorStop(0.92, '#F7A489');
    grad.addColorStop(1.0, '#E98CA6');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle pastel rainbow paper arc sweeping gently behind the horizon
    const cx = w * 0.5;
    const cy = h * 0.96;
    const bands = [
      { r: 470, col: 'rgba(244, 128, 128, 0.22)' },
      { r: 444, col: 'rgba(250, 204, 108, 0.24)' },
      { r: 418, col: 'rgba(130, 214, 152, 0.22)' },
      { r: 392, col: 'rgba(108, 198, 240, 0.22)' },
      { r: 366, col: 'rgba(174, 134, 224, 0.20)' },
    ];
    for (const b of bands) {
      ctx.beginPath();
      ctx.arc(cx, cy, b.r, Math.PI, Math.PI * 2);
      ctx.strokeStyle = b.col;
      ctx.lineWidth = 24;
      ctx.stroke();
    }

    // Soft glowing golden sun halo
    const sunG = ctx.createRadialGradient(w * 0.5, h * 0.64, 22, w * 0.5, h * 0.64, 260);
    sunG.addColorStop(0, 'rgba(255, 250, 218, 0.72)');
    sunG.addColorStop(0.35, 'rgba(255, 232, 168, 0.32)');
    sunG.addColorStop(1, 'rgba(255, 232, 168, 0.0)');
    ctx.fillStyle = sunG;
    ctx.fillRect(0, 0, w, h);

    // Wrapping puffy gouache clouds in cream & soft rose tint
    const clouds = [
      { x: 180, y: 170, s: 1.05 },
      { x: 520, y: 125, s: 0.88 },
      { x: 880, y: 195, s: 1.15 },
      { x: 1120, y: 140, s: 0.78 },
    ];
    for (const cl of clouds) {
      this._drawWrapped(w, (ox) => {
        ctx.save();
        ctx.translate(cl.x + ox, cl.y);
        ctx.scale(cl.s, cl.s);
        ctx.fillStyle = 'rgba(255, 249, 236, 0.68)';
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

    const drawHillWave = (baseY: number, amp1: number, amp2: number, phase: number, color: string) => {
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

    // Three layered colorful rainbow hill bands (violet -> cerulean teal -> emerald mint)
    drawHillWave(h * 0.56, 48, 22, 0.2, 'rgba(148, 108, 198, 0.78)');
    drawHillWave(h * 0.67, 40, 18, 1.9, 'rgba(72, 152, 182, 0.84)');
    drawHillWave(h * 0.77, 30, 15, 3.6, 'rgba(82, 184, 146, 0.90)');

    // Cute distant pastel paper-dot trees scattered along crests (periodic wrap)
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
        ctx.fillStyle = d.col;
        ctx.globalAlpha = 0.72;
        ctx.beginPath();
        ctx.arc(d.x + ox, d.y, d.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1.0;
      });
    }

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

    // Rich storybook rainbow tree palette (emerald, gold, coral, turquoise, violet)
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
        ctx.fillStyle = '#5D465E';
        ctx.beginPath();
        ctx.moveTo(tx - g.tw * 0.42, g.y + 35);
        ctx.lineTo(tx + g.tw * 0.42, g.y + 35);
        ctx.lineTo(tx + g.tw * 0.78, h);
        ctx.lineTo(tx - g.tw * 0.78, h);
        ctx.closePath();
        ctx.fill();

        // Layered matte paper-dot foliage clusters (echoing Rainbow Paper Ecosystem!)
        const count = 9;
        for (let i = 0; i < count; i++) {
          const ang = (i / count) * Math.PI * 2;
          const dist = g.r * (0.28 + 0.34 * ((i % 3) / 2));
          const lx = tx + Math.cos(ang) * dist;
          const ly = g.y + Math.sin(ang) * dist * 0.78;
          const lr = g.r * (0.36 + 0.14 * ((i + 1) % 2));
          ctx.fillStyle = g.cols[i % g.cols.length];
          ctx.globalAlpha = 0.88;
          ctx.beginPath();
          ctx.arc(lx, ly, lr, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1.0;

        // Subtle blossom accent dots tucked in canopy
        for (let b = 0; b < 5; b++) {
          const bx = tx + (b - 2) * g.r * 0.32;
          const by = g.y + Math.sin(b * 2.1) * g.r * 0.36;
          ctx.fillStyle = '#FFF4D8';
          ctx.globalAlpha = 0.78;
          ctx.beginPath();
          ctx.arc(bx, by, 7 + (b % 3) * 2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1.0;
      });
    }

    // Dense rolling rainbow meadow bushes completely covering every trunk base
    const bushCols = ['#3DA875', '#5FC279', '#8FD16A', '#F4C14F', '#EE7B66', '#4CA9D4', '#A278D2'];
    for (let bx = 24; bx < w; bx += 68) {
      const col = bushCols[Math.floor(rand() * bushCols.length)];
      const br = 48 + rand() * 34;
      this._drawWrapped(w, (ox) => {
        ctx.fillStyle = col;
        ctx.globalAlpha = 0.96;
        ctx.beginPath();
        ctx.arc(bx + ox, h - 2, br, Math.PI, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1.0;
      });
    }
    // Lower solid emerald meadow ribbon tucking all bush bases seamlessly into the horizon
    const rimG = ctx.createLinearGradient(0, h - 56, 0, h);
    rimG.addColorStop(0.0, 'rgba(72, 178, 128, 0.0)');
    rimG.addColorStop(0.55, 'rgba(66, 170, 126, 0.90)');
    rimG.addColorStop(1.0, 'rgba(58, 158, 124, 1.0)');
    ctx.fillStyle = rimG;
    ctx.fillRect(0, h - 56, w, 56);

    // Smooth zero-seam bottom fade all the way to alpha 0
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
    const h = 512;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;

    // Lush meadow grass base fading smoothly between deep forest emerald & warm sunlit cream-sand trail
    // Ground plane spans z = -22 (v=0) to z = +20 (v=1); actors stand near z = 0 (v ≈ 0.524)
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0.0, '#36947A');
    g.addColorStop(0.28, '#46AA7E');
    g.addColorStop(0.45, '#68C284');
    g.addColorStop(0.50, '#F3CA8B'); // Warm sunlit cream-sand storybook path
    g.addColorStop(0.60, '#EAB87D');
    g.addColorStop(0.66, '#6AC182');
    g.addColorStop(0.84, '#43A37C');
    g.addColorStop(1.0, '#2E7D6A');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Subtle matte cardstock grain speckles
    let seed = 4123;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < 2200; i++) {
      const x = rand() * w;
      const y = rand() * h;
      const a = 0.04 + rand() * 0.06;
      ctx.fillStyle = rand() > 0.5 ? `rgba(255,248,225,${a})` : `rgba(34,58,52,${a})`;
      ctx.fillRect(x, y, 2, 2);
    }

    // Colorful periodic wildflower dots flanking both sides of the sand trail
    const flowerCols = ['#E8624B', '#F2B938', '#45A7D5', '#8D6CC1', '#FFF3D4'];
    for (let i = 0; i < 52; i++) {
      const fx = rand() * w;
      const band = i % 2 === 0 ? 0.36 + rand() * 0.11 : 0.62 + rand() * 0.08;
      const fy = h * band;
      const fr = 3.5 + rand() * 3.8;
      const col = flowerCols[i % flowerCols.length];
      this._drawWrapped(w, (ox) => {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(fx + ox, fy, fr, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFF7DE';
        ctx.beginPath();
        ctx.arc(fx + ox, fy, fr * 0.36, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    // Soft warm stepping stones down center trail for unmistakable scroll readability
    for (let sx = 64; sx < w; sx += 128) {
      const sy = h * (0.55 + (rand() - 0.5) * 0.025);
      const sw = 28 + rand() * 18;
      const sh = 7 + rand() * 3;
      this._drawWrapped(w, (ox) => {
        ctx.fillStyle = 'rgba(255, 240, 208, 0.55)';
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
    const h = 320;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, w, h);

    // Connected, rooted botanical fern fronds & rainbow-silhouette tufts resting flush on y = 0
    const drawFern = (x0: number, len: number, lean: number, color: string) => {
      this._drawWrapped(w, (ox) => {
        const bx = x0 + ox;
        const by = h - 4;
        const tipX = bx + Math.sin(lean) * len;
        const tipY = by - Math.cos(lean) * len;
        const ctrlX = bx + Math.sin(lean * 0.45) * len * 0.55;
        const ctrlY = by - len * 0.58;

        ctx.save();
        // Continuous tapering stem so no leaf ever looks detached
        ctx.strokeStyle = color;
        ctx.lineWidth = 7;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(bx, by + 6);
        ctx.quadraticCurveTo(ctrlX, ctrlY, tipX, tipY);
        ctx.stroke();

        ctx.fillStyle = color;
        ctx.globalAlpha = 0.94;
        const steps = 7;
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

    drawFern(135, 225, 0.44, '#2E7668');
    drawFern(215, 175, -0.38, '#62407B');
    drawFern(745, 200, 0.50, '#2E7668');
    drawFern(1245, 220, -0.44, '#82416E');
    drawFern(1340, 180, 0.38, '#2E6E6C');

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

    // Smooth bottom feather fade so grass tufts melt invisibly into the emerald meadow
    ctx.save();
    ctx.globalCompositeOperation = 'destination-in';
    const footFade = ctx.createLinearGradient(0, h - 22, 0, h);
    footFade.addColorStop(0.0, 'rgba(0,0,0,1)');
    footFade.addColorStop(1.0, 'rgba(0,0,0,0)');
    ctx.fillStyle = footFade;
    ctx.fillRect(0, h - 22, w, 22);
    ctx.restore();

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  /**
   * Advances infinite parallax scroll positions and gently floats colorful bokeh motes.
   */
  update(t: number, scrollX = 0): void {
    for (const l of this.layers) {
      l.tex.offset.x = (scrollX * l.speed) / l.worldUnitsPerTile;
    }

    for (let i = 0; i < this.moteData.length; i++) {
      const m = this.moteData[i];
      const depthSpeed = 0.25 + (m.z + 6.5) * 0.08;
      // Seamless wrap X inside [-8, +8]
      let mx = m.x - scrollX * depthSpeed + Math.cos(t * m.speed * 2.0 + m.phase) * 0.22;
      mx = ((((mx + 8) % 16) + 16) % 16) - 8;
      const my = m.y + Math.sin(t * m.speed * 3.0 + m.phase) * 0.24;
      this.dummy.position.set(mx, my, m.z);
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
