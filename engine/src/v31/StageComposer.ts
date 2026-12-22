import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { type FramingMode, type SceneCameraSpec } from './schema';
import { type StageMoodPreset } from './ShadowboxStage';

function easeValue(uRaw: number, ease: SceneCameraSpec['ease']): number {
  const u = Math.max(0, Math.min(1, uRaw));
  if (ease === 'cubic_in') return u * u * u;
  if (ease === 'cubic_out') return 1 - Math.pow(1 - u, 3);
  if (ease === 'cubic_in_out') return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
  if (ease === 'hermite_slow') return u * u * (3 - 2 * u);
  return u;
}

/**
 * Pass 1: CameraController
 * Maps real photographic focal length (mm) to vertical FOV, interpolates slow-cinema
 * cubic/Hermite moves cleanly at 24fps, and adds gentle seeded handheld breath drift.
 */
export class V31CameraController {
  readonly camera: THREE.PerspectiveCamera;
  private focusDistance = 6.0;
  private fStop = 2.8;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(34, aspect, 0.1, 140);
    this.camera.position.set(0, 1.45, 7.6);
    this.camera.lookAt(0, 0.96, 0);
  }

  getFocusDistance(): number {
    return this.focusDistance;
  }

  getFStop(): number {
    return this.fStop;
  }

  applyLensMm(lensMm: number): void {
    // Full-frame 36x20.25mm (16:9) sensor vertical FOV mapping
    const clampedMm = Math.max(18, Math.min(135, lensMm));
    const fovRad = 2 * Math.atan(20.25 / (2 * clampedMm));
    const deg = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(fovRad), 16, 62);
    if (Math.abs(this.camera.fov - deg) > 0.05) {
      this.camera.fov = deg;
      this.camera.updateProjectionMatrix();
    }
  }

  evaluateShotCamera(
    spec: SceneCameraSpec,
    localT: number,
    durationSec: number,
    recoilY = 0
  ): void {
    this.applyLensMm(spec.lens_mm);
    this.focusDistance = spec.focus_distance_m;
    this.fStop = spec.f_stop;

    const u = easeValue(localT / Math.max(0.01, durationSec), spec.ease);
    const fx = spec.from_pos[0] + (spec.to_pos[0] - spec.from_pos[0]) * u;
    const fy = spec.from_pos[1] + (spec.to_pos[1] - spec.from_pos[1]) * u;
    const fz = spec.from_pos[2] + (spec.to_pos[2] - spec.from_pos[2]) * u;

    // Gentle seeded handheld breathing drift (always continuous at 24fps!)
    const seed = spec.handheld_seed || 7;
    const hAmp = spec.handheld_amp ?? 0.022;
    const driftX = Math.sin(localT * 0.62 + seed * 1.7) * hAmp + Math.sin(localT * 1.38 + seed * 0.9) * (hAmp * 0.35);
    const driftY = Math.cos(localT * 0.51 + seed * 2.3) * (hAmp * 0.68);

    this.camera.position.set(fx + driftX, fy + driftY + recoilY, fz);

    const fl = spec.from_look ?? [spec.from_pos[0] * 0.4, 0.96, 0];
    const tl = spec.to_look ?? [spec.to_pos[0] * 0.4, 0.96, 0];
    const lx = fl[0] + (tl[0] - fl[0]) * u;
    const ly = fl[1] + (tl[1] - fl[1]) * u;
    const lz = fl[2] + (tl[2] - fl[2]) * u;
    this.camera.lookAt(lx, ly + recoilY * 0.4, lz);
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }
}

/**
 * Pass 2: LightingRig
 * Calibrated for ACES Filmic tone mapping so rich matte cardstock retains jewel-toned
 * saturation, crisp cast shadows, and subtle studio rim separation.
 */
export class V31LightingRig {
  readonly group = new THREE.Group();
  readonly keyLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  readonly rimLight: THREE.DirectionalLight;
  private readonly fog: THREE.FogExp2;

  constructor(scene: THREE.Scene) {
    this.fog = new THREE.FogExp2('#243C4F', 0.014);
    scene.fog = this.fog;

    this.hemiLight = new THREE.HemisphereLight('#8AB0CC', '#1F303C', 0.44);
    this.group.add(this.hemiLight);

    // Top-left 45-degree studio key light casting grounded shadows onto slate trail
    this.keyLight = new THREE.DirectionalLight('#FFF2DC', 1.62);
    this.keyLight.position.set(-5.8, 7.6, 6.4);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.camera.near = 1.0;
    this.keyLight.shadow.camera.far = 28;
    const d = 9.0;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.bias = -0.0006;
    this.keyLight.shadow.normalBias = 0.025;
    this.group.add(this.keyLight);

    // Subtle cool separation rim behind stage
    this.rimLight = new THREE.DirectionalLight('#84C2DA', 0.62);
    this.rimLight.position.set(4.5, 4.2, -5.0);
    this.group.add(this.rimLight);
  }

  applyMood(mood: StageMoodPreset): void {
    this.keyLight.color.set(mood.keyHex);
    this.keyLight.intensity = mood.keyIntensity;
    this.hemiLight.color.set(mood.hemiSky);
    this.hemiLight.groundColor.set(mood.hemiGround);
    this.hemiLight.intensity = mood.hemiIntensity;
    this.rimLight.color.set(mood.rimHex);
    this.rimLight.intensity = mood.rimIntensity;
    this.fog.color.set(mood.fogHex);
    this.fog.density = mood.fogDensity;
  }

  update(t: number): void {
    // Subtle living key-light angle breathing during contemplative slow holds
    this.keyLight.position.x = -5.8 + Math.sin(t * 0.22) * 0.45;
    this.keyLight.position.y = 7.6 + Math.cos(t * 0.17) * 0.22;
  }
}

/**
 * Pass 3: AtmospherePass
 * Continuous drifting paper motes & warm twilight fireflies reacting to `medium_density`
 * and `wind_vec` so held slow-cinema frames breathe naturally.
 */
export class V31AtmospherePass {
  readonly group = new THREE.Group();
  private readonly motes: THREE.InstancedMesh;
  private readonly moteMat: THREE.MeshBasicMaterial;
  private readonly moteData: Array<{ x: number; y: number; z: number; sp: number; ph: number; sc: number }> = [];

  private readonly fireflies: THREE.InstancedMesh;
  private readonly ffMat: THREE.MeshBasicMaterial;
  private readonly ffData: Array<{ x: number; y: number; z: number; sp: number; ph: number; sc: number }> = [];

  private readonly dummy = new THREE.Object3D();
  private readonly glowTex: THREE.CanvasTexture;
  private readonly moteTex: THREE.CanvasTexture;

  private static _makeRadialTex(stops: Array<[number, string]>): THREE.CanvasTexture {
    const size = 64;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    for (const [pos, col] of stops) g.addColorStop(pos, col);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  constructor(seedBase = 8821) {
    let seed = seedBase;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    this.moteTex = V31AtmospherePass._makeRadialTex([
      [0.0, 'rgba(255, 250, 236, 0.90)'],
      [0.35, 'rgba(244, 232, 200, 0.35)'],
      [1.0, 'rgba(244, 232, 200, 0.0)'],
    ]);
    this.glowTex = V31AtmospherePass._makeRadialTex([
      [0.0, 'rgba(255, 248, 210, 1.0)'],
      [0.24, 'rgba(255, 224, 138, 0.62)'],
      [0.60, 'rgba(232, 178, 86, 0.16)'],
      [1.0, 'rgba(232, 178, 86, 0.0)'],
    ]);

    const mGeo = new THREE.PlaneGeometry(0.068, 0.068);
    this.moteMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      map: this.moteTex,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    const mColors = ['#F4E8C9', '#E88F78', '#7EC6A6', '#7EBCE0', '#B99CE0'].map((h) => new THREE.Color(h));
    this.motes = new THREE.InstancedMesh(mGeo, this.moteMat, 42);
    this.motes.frustumCulled = false;
    for (let i = 0; i < 42; i++) {
      this.moteData.push({
        x: (rand() - 0.5) * 18,
        y: 0.32 + rand() * 4.0,
        z: -6.5 + rand() * 6.8,
        sp: 0.14 + rand() * 0.24,
        ph: rand() * Math.PI * 2,
        sc: 0.48 + rand() * 0.90,
      });
      this.motes.setColorAt(i, mColors[i % mColors.length]);
    }
    if (this.motes.instanceColor) this.motes.instanceColor.needsUpdate = true;
    this.group.add(this.motes);

    const fGeo = new THREE.PlaneGeometry(0.18, 0.18);
    this.ffMat = new THREE.MeshBasicMaterial({
      color: 0xffeba0,
      map: this.glowTex,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.fireflies = new THREE.InstancedMesh(fGeo, this.ffMat, 28);
    this.fireflies.frustumCulled = false;
    for (let i = 0; i < 28; i++) {
      this.ffData.push({
        x: (rand() - 0.5) * 14,
        y: 0.42 + rand() * 3.1,
        z: -4.4 + rand() * 4.4,
        sp: 0.38 + rand() * 0.62,
        ph: rand() * Math.PI * 2,
        sc: 0.52 + rand() * 0.88,
      });
    }
    this.group.add(this.fireflies);
  }

  update(
    t: number,
    mediumDensity: number,
    windVec: [number, number, number],
    fireflyGlow: number
  ): void {
    const density = Math.max(0, Math.min(1, mediumDensity));
    this.moteMat.opacity = 0.14 + density * 0.36;
    this.ffMat.opacity = Math.max(0.12, Math.min(0.88, fireflyGlow * 0.78));

    for (let i = 0; i < this.moteData.length; i++) {
      const m = this.moteData[i];
      let mx = m.x + t * windVec[0] * 0.45 + Math.cos(t * m.sp * 2 + m.ph) * 0.22;
      mx = ((((mx + 9) % 18) + 18) % 18) - 9;
      const my = m.y + Math.sin(t * m.sp * 3 + m.ph) * 0.24;
      this.dummy.position.set(mx, my, m.z);
      this.dummy.scale.setScalar(m.sc);
      this.dummy.updateMatrix();
      this.motes.setMatrixAt(i, this.dummy.matrix);
    }
    this.motes.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < this.ffData.length; i++) {
      const f = this.ffData[i];
      const twinkle = 0.45 + 0.55 * Math.sin(t * 3.6 + f.ph);
      this.dummy.position.set(
        f.x + Math.sin(t * f.sp + f.ph) * 0.48,
        f.y + Math.cos(t * f.sp * 1.25 + f.ph) * 0.28,
        f.z
      );
      this.dummy.scale.setScalar(f.sc * (0.48 + twinkle * 0.88));
      this.dummy.updateMatrix();
      this.fireflies.setMatrixAt(i, this.dummy.matrix);
    }
    this.fireflies.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.motes.geometry.dispose();
    this.moteMat.dispose();
    this.moteTex.dispose();
    this.fireflies.geometry.dispose();
    this.ffMat.dispose();
    this.glowTex.dispose();
  }
}

/**
 * Pass 4: PlanarReflector
 * Lightweight subtle masked puddle shimmer resting smoothly on the slate trail when enabled.
 */
export class V31PlanarReflector {
  readonly mesh: THREE.Mesh;
  private readonly mat: THREE.ShaderMaterial;

  constructor(visible = true) {
    const geo = new THREE.PlaneGeometry(6.8, 1.35);
    geo.rotateX(-Math.PI * 0.5);
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uTint: { value: new THREE.Color('#4B7088') },
        uAlpha: { value: visible ? 0.24 : 0.0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uTint;
        uniform float uAlpha;
        varying vec2 vUv;
        void main() {
          vec2 p = (vUv - 0.5) * vec2(2.0, 2.0);
          float d = length(p * vec2(0.86, 1.05));
          float mask = smoothstep(0.95, 0.35, d);
          float ripple = sin(d * 22.0 - uTime * 2.2) * 0.5 + 0.5;
          float sheen = sin(vUv.x * 16.0 + uTime * 0.9) * 0.12 + 0.88;
          vec3 col = mix(uTint * 0.72, uTint * 1.48, ripple * 0.45) * sheen;
          gl_FragColor = vec4(col, mask * uAlpha * (0.72 + ripple * 0.28));
        }
      `,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.position.set(0.3, 0.008, 0.55);
    this.mesh.visible = visible;
    this.mesh.renderOrder = 1;
  }

  update(t: number, enabled: boolean, tintHex = '#4B7088'): void {
    this.mesh.visible = enabled;
    if (!enabled) return;
    this.mat.uniforms.uTime.value = t;
    this.mat.uniforms.uTint.value.set(tintHex);
    this.mat.uniforms.uAlpha.value = 0.22;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}

const CinemaPostShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tGrain: { value: null as THREE.Texture | null },
    uGrainMix: { value: 0.042 },
    uVignette: { value: 0.30 },
    uFade: { value: 1.0 },
    uWarmth: { value: 0.03 },
    uContrast: { value: 1.04 },
    uDofSoftness: { value: 0.0 },
    uLetterbox: { value: 0.0 }, // 0 = 16:9 full, 1 = 2.39:1 active_rect [0,184,2560,1072]
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D tGrain;
    uniform float uGrainMix;
    uniform float uVignette;
    uniform float uFade;
    uniform float uWarmth;
    uniform float uContrast;
    uniform float uDofSoftness;
    uniform float uLetterbox;
    varying vec2 vUv;

    void main() {
      // Exact 2.39:1 cinema letterbox mask matching active_rect [0, 184, 2560, 1072]
      float barH = (184.0 / 1440.0) * uLetterbox;
      if (vUv.y < barH || vUv.y > 1.0 - barH) {
        gl_FragColor = vec4(0.012, 0.016, 0.022, 1.0);
        return;
      }

      vec3 col = texture2D(tDiffuse, vUv).rgb;

      // Subtle optical DoF edge blur proportional to f-stop aperture
      if (uDofSoftness > 0.001) {
        float edge = smoothstep(0.28, 0.62, abs(vUv.y - 0.52) + abs(vUv.x - 0.5) * 0.45);
        float off = uDofSoftness * edge * 0.0045;
        vec3 b = (
          texture2D(tDiffuse, vUv + vec2(off, 0.0)).rgb +
          texture2D(tDiffuse, vUv - vec2(off, 0.0)).rgb +
          texture2D(tDiffuse, vUv + vec2(0.0, off)).rgb +
          texture2D(tDiffuse, vUv - vec2(0.0, off)).rgb
        ) * 0.25;
        col = mix(col, b, edge * 0.65);
      }

      // Subtle LUT color grading (warmth split + restrained contrast curve)
      col = (col - 0.5) * uContrast + 0.5;
      col.r += uWarmth * 0.14;
      col.b -= uWarmth * 0.10;
      col = clamp(col, 0.0, 1.0);

      // Real 24fps cycling 35mm film grain (grain_00..07.png)
      if (uGrainMix > 0.001) {
        float g = texture2D(tGrain, vUv * vec2(5.0, 2.8125)).r - 0.5;
        col = clamp(col + g * (uGrainMix * 2.0), 0.0, 1.0);
      }

      // Soft corner vignette
      vec2 d = (vUv - 0.5) * vec2(1.0, 0.85);
      float vig = 1.0 - smoothstep(0.42, 0.96, length(d)) * uVignette;
      col *= vig * uFade;

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

/**
 * Pass 5: PostProcessor
 * EffectComposer with UnrealBloomPass (subtle HDR bloom) + CinemaPostShader
 * (LUT grade, optical DoF, 24fps grain_00..07.png, 2.39:1 active_rect letterbox).
 * On software WebGL, skips only UnrealBloomPass while preserving identical framing,
 * LUT balance, lighting ratios, and letterbox geometry.
 */
export class V31PostProcessor {
  private readonly composer: EffectComposer;
  private readonly renderPass: RenderPass;
  private readonly bloomPass: UnrealBloomPass | null;
  private readonly cinemaPass: ShaderPass;
  private readonly grainTexs: THREE.Texture[];

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    width: number,
    height: number,
    grainTexs: THREE.Texture[],
    isSoftwareGl: boolean
  ) {
    this.grainTexs = grainTexs;
    this.composer = new EffectComposer(renderer);
    this.composer.setSize(width, height);
    this.composer.setPixelRatio(1);

    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);

    if (!isSoftwareGl) {
      this.bloomPass = new UnrealBloomPass(new THREE.Vector2(width, height), 0.14, 0.42, 0.86);
      this.composer.addPass(this.bloomPass);
    } else {
      this.bloomPass = null;
    }

    // Apply renderer ACESFilmicToneMapping + linear->sRGB before display-space LUT/grain/letterbox
    this.composer.addPass(new OutputPass());

    this.cinemaPass = new ShaderPass(CinemaPostShader);
    if (grainTexs.length > 0) {
      this.cinemaPass.uniforms.tGrain.value = grainTexs[0];
    }
    this.composer.addPass(this.cinemaPass);
  }

  render(
    scene: THREE.Scene,
    camera: THREE.Camera,
    frameIndex: number,
    opts: {
      fade: number;
      grainMix: number;
      bloomStrength: number;
      dofSoftness: number;
      warmth: number;
      contrast: number;
      framingMode: FramingMode;
    }
  ): void {
    this.renderPass.scene = scene;
    this.renderPass.camera = camera;
    if (this.bloomPass) {
      this.bloomPass.strength = Math.max(0, Math.min(0.45, opts.bloomStrength));
    }
    if (this.grainTexs.length > 0) {
      const idx = Math.abs(Math.floor(frameIndex)) % this.grainTexs.length;
      this.cinemaPass.uniforms.tGrain.value = this.grainTexs[idx];
    }
    this.cinemaPass.uniforms.uFade.value = opts.fade;
    this.cinemaPass.uniforms.uGrainMix.value = opts.grainMix;
    this.cinemaPass.uniforms.uDofSoftness.value = opts.dofSoftness;
    this.cinemaPass.uniforms.uWarmth.value = opts.warmth;
    this.cinemaPass.uniforms.uContrast.value = opts.contrast;
    this.cinemaPass.uniforms.uLetterbox.value = opts.framingMode === 'letterbox' ? 1.0 : 0.0;
    this.composer.render();
  }

  resize(width: number, height: number): void {
    this.composer.setSize(width, height);
    if (this.bloomPass) {
      this.bloomPass.setSize(width, height);
    }
  }

  dispose(): void {
    this.composer.dispose();
  }
}

/**
 * Coordinates all 5 decoupled rendering passes with ACES Filmic tone mapping.
 */
export class StageComposer {
  readonly cameraCtrl: V31CameraController;
  readonly lighting: V31LightingRig;
  readonly atmosphere: V31AtmospherePass;
  readonly reflector: V31PlanarReflector;
  readonly post: V31PostProcessor;
  readonly isSoftwareGl: boolean;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    width: number,
    height: number,
    grainTexs: THREE.Texture[],
    isSoftwareGl: boolean
  ) {
    this.isSoftwareGl = isSoftwareGl;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.cameraCtrl = new V31CameraController(width / Math.max(1, height));
    this.lighting = new V31LightingRig(scene);
    this.atmosphere = new V31AtmospherePass();
    this.reflector = new V31PlanarReflector(true);
    this.post = new V31PostProcessor(
      renderer,
      scene,
      this.cameraCtrl.camera,
      width,
      height,
      grainTexs,
      isSoftwareGl
    );

    scene.add(this.lighting.group);
    scene.add(this.atmosphere.group);
    scene.add(this.reflector.mesh);
  }

  resize(width: number, height: number): void {
    this.cameraCtrl.resize(width / Math.max(1, height));
    this.post.resize(width, height);
  }

  dispose(): void {
    this.atmosphere.dispose();
    this.reflector.dispose();
    this.post.dispose();
  }
}
