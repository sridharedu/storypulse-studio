import * as THREE from 'three';

/**
 * Vertically mirrored half-resolution WebGLRenderTarget puddle reflector:
 * - Strictly isolates mirrorCam to Layer 0 (3D world only; NEVER HTML/HUD/title cards!).
 * - Projects puddle reflection via screen-space coordinates relative to `reflectionY` so
 *   reflections lock accurately underneath characters at EVERY zoom & camera pan.
 */
export class PuddleReflector {
  readonly mesh: THREE.Mesh;
  private readonly rt: THREE.WebGLRenderTarget;
  private readonly mirrorCam: THREE.PerspectiveCamera;
  private readonly mat: THREE.ShaderMaterial;
  private readonly reflectionY: number;

  constructor(
    plateW: number,
    plateH: number,
    centerY: number,
    reflectionY: number,
    puddleMask: THREE.Texture,
    widthPx = 1280,
    heightPx = 720
  ) {
    this.reflectionY = reflectionY;
    this.rt = new THREE.WebGLRenderTarget(widthPx, heightPx, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
    });
    this.mirrorCam = new THREE.PerspectiveCamera(20, 16 / 9, 0.1, 200);
    // Strict Layer 0 isolation: never capture Layer 1 (title cards, outro UI, HUD, or puddle mesh itself)
    this.mirrorCam.layers.set(0);

    const geo = new THREE.PlaneGeometry(plateW, plateH);
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        tMirror: { value: this.rt.texture },
        tMask: { value: puddleMask },
        uTime: { value: 0.0 },
        uRain: { value: 0.2 },
        uReflScreenY: { value: 0.22 },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec4 vClipPos;
        void main() {
          vUv = uv;
          vClipPos = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_Position = vClipPos;
        }
      `,
      fragmentShader: `
        uniform sampler2D tMirror;
        uniform sampler2D tMask;
        uniform float uTime;
        uniform float uRain;
        uniform float uReflScreenY;
        varying vec2 vUv;
        varying vec4 vClipPos;
        void main() {
          float mask = texture2D(tMask, vUv).r;
          if (mask < 0.03) discard;

          vec2 screenUv = (vClipPos.xy / vClipPos.w) * 0.5 + 0.5;
          float wave = sin(screenUv.x * 110.0 + uTime * 4.5) * 0.0024 * (0.35 + uRain * 0.85);
          float waveY = cos(screenUv.y * 70.0 - uTime * 3.8) * 0.0028 * (0.35 + uRain * 0.85);

          float mirrorY = 2.0 * uReflScreenY - screenUv.y + waveY;
          vec2 sampleUv = clamp(vec2(screenUv.x + wave, mirrorY), 0.01, 0.99);
          vec3 refl = texture2D(tMirror, sampleUv).rgb;

          // Subtle wet obsidian water tint + rippled silver reflection
          vec3 puddleCol = mix(refl, vec3(0.03, 0.035, 0.045), 0.42);
          gl_FragColor = vec4(puddleCol, mask * 0.68);
        }
      `,
      transparent: true,
      depthWrite: false,
    });

    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.position.set(0, centerY, 0.04);
    this.mesh.layers.set(1); // Excluded from mirrorCam (Layer 0)
  }

  renderReflection(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    mainCam: THREE.PerspectiveCamera,
    t: number,
    rainIntensity: number
  ): void {
    this.mat.uniforms.uTime.value = t;
    this.mat.uniforms.uRain.value = rainIntensity;

    // Match mainCam exactly on Layer 0 so screen-space mirrorY reflects true world silhouettes cleanly
    this.mirrorCam.fov = mainCam.fov;
    this.mirrorCam.aspect = mainCam.aspect;
    this.mirrorCam.near = mainCam.near;
    this.mirrorCam.far = mainCam.far;
    this.mirrorCam.position.copy(mainCam.position);
    this.mirrorCam.quaternion.copy(mainCam.quaternion);
    this.mirrorCam.updateProjectionMatrix();
    this.mirrorCam.updateMatrixWorld();

    const waterPt = new THREE.Vector3(mainCam.position.x, this.reflectionY, 0).project(this.mirrorCam);
    this.mat.uniforms.uReflScreenY.value = waterPt.y * 0.5 + 0.5;

    const prevTarget = renderer.getRenderTarget();
    renderer.setRenderTarget(this.rt);
    renderer.clear();
    renderer.render(scene, this.mirrorCam);
    renderer.setRenderTarget(prevTarget);
  }

  dispose(): void {
    this.rt.dispose();
  }
}
