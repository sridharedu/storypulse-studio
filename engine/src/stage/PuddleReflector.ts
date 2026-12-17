import * as THREE from 'three';

/**
 * True vertically mirrored half-resolution WebGLRenderTarget puddle reflector
 * clipped directly to L3_puddle_mask.png with subtle animated sine ripple distortion.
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

    const geo = new THREE.PlaneGeometry(plateW, plateH);
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        tMirror: { value: this.rt.texture },
        tMask: { value: puddleMask },
        uTime: { value: 0.0 },
        uRain: { value: 0.2 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D tMirror;
        uniform sampler2D tMask;
        uniform float uTime;
        uniform float uRain;
        varying vec2 vUv;
        void main() {
          float mask = texture2D(tMask, vUv).r;
          if (mask < 0.02) discard;

          float wave = sin(vUv.x * 160.0 + uTime * 4.5) * 0.0022 * (0.4 + uRain * 0.8);
          float waveY = cos(vUv.y * 90.0 - uTime * 3.8) * 0.0030 * (0.4 + uRain * 0.8);
          vec2 sampleUv = clamp(vec2(vUv.x + wave, 1.0 - vUv.y + waveY), 0.01, 0.99);
          vec3 refl = texture2D(tMirror, sampleUv).rgb;

          // 35% dark tint + crisp horizontal sine ripple reflection
          vec3 puddleCol = mix(refl, vec3(0.035, 0.04, 0.05), 0.35);
          gl_FragColor = vec4(puddleCol, mask * 0.72);
        }
      `,
      transparent: true,
      depthWrite: false,
    });

    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.position.set(0, centerY, 0.04);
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

    // Mirror camera vertically across reflectionY plane
    this.mirrorCam.fov = mainCam.fov;
    this.mirrorCam.aspect = mainCam.aspect;
    this.mirrorCam.near = mainCam.near;
    this.mirrorCam.far = mainCam.far;
    this.mirrorCam.updateProjectionMatrix();

    this.mirrorCam.position.set(
      mainCam.position.x,
      2.0 * this.reflectionY - mainCam.position.y,
      mainCam.position.z
    );
    this.mirrorCam.lookAt(mainCam.position.x, this.reflectionY + (this.reflectionY - mainCam.position.y) * 0.12, 0);

    const prevVis = this.mesh.visible;
    this.mesh.visible = false;
    const prevTarget = renderer.getRenderTarget();
    renderer.setRenderTarget(this.rt);
    renderer.clear();
    renderer.render(scene, this.mirrorCam);
    renderer.setRenderTarget(prevTarget);
    this.mesh.visible = prevVis;
  }

  dispose(): void {
    this.rt.dispose();
  }
}
