import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

const LimboPostShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tGrain: { value: null as THREE.Texture | null },
    uVignette: { value: 0.35 },
    uGrainMix: { value: 0.045 },
    uFade: { value: 1.0 },
    uWhiteout: { value: 0.0 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform sampler2D tGrain;
    uniform float uVignette;
    uniform float uGrainMix;
    uniform float uFade;
    uniform float uWhiteout;
    varying vec2 vUv;
    void main() {
      vec3 col = texture2D(tDiffuse, vUv).rgb;

      // 24fps animated 35mm film grain at 4.5% overlay opacity
      float g = texture2D(tGrain, vUv * vec2(5.0, 2.8125)).r - 0.5;
      col = clamp(col + g * (uGrainMix * 2.0), 0.0, 1.0);

      // Gentle corner vignette preserving bright silver-grey central moonlight clearing
      vec2 d = (vUv - 0.5) * vec2(1.0, 0.85);
      float vig = 1.0 - smoothstep(0.42, 0.96, length(d)) * uVignette;
      col *= vig;
      col = mix(col, vec3(0.95, 0.97, 1.0), clamp(uWhiteout, 0.0, 1.0));
      col *= uFade;

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

/**
 * EffectComposer post-processing pipeline combining:
 * - RenderPass (main 3D scene)
 * - ShaderPass (35% soft radial vignette + 24fps cycling 35mm film grain grain_00..07.png at 4.5%)
 */
export class PostProcessor {
  private readonly composer: EffectComposer;
  private readonly renderPass: RenderPass;
  private readonly shaderPass: ShaderPass;
  private readonly grainTexs: THREE.Texture[];

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    width: number,
    height: number,
    grainTexs: THREE.Texture[]
  ) {
    this.grainTexs = grainTexs;
    this.composer = new EffectComposer(renderer);
    this.composer.setSize(width, height);
    this.composer.setPixelRatio(1);

    this.renderPass = new RenderPass(scene, camera);
    this.shaderPass = new ShaderPass(LimboPostShader);
    if (grainTexs.length > 0) {
      this.shaderPass.uniforms.tGrain.value = grainTexs[0];
    }

    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.shaderPass);
  }

  render(
    _renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    frameIndex: number,
    fade = 1.0,
    vignette = 0.35,
    whiteout = 0.0
  ): void {
    this.renderPass.scene = scene;
    this.renderPass.camera = camera;

    if (this.grainTexs.length > 0) {
      const idx = Math.abs(Math.floor(frameIndex)) % this.grainTexs.length;
      this.shaderPass.uniforms.tGrain.value = this.grainTexs[idx];
    }
    this.shaderPass.uniforms.uFade.value = fade;
    this.shaderPass.uniforms.uVignette.value = vignette;
    this.shaderPass.uniforms.uWhiteout.value = whiteout;
    this.composer.render();
  }

  resize(width: number, height: number): void {
    this.composer.setSize(width, height);
  }

  dispose(): void {
    this.composer.dispose();
  }
}
