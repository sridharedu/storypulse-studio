import * as THREE from 'three';

export interface LimboMaterialUniforms {
  uLightDir: { value: THREE.Vector3 };
  uRimColor: { value: THREE.Color };
  uRimStrength: { value: number };
  uFogColor: { value: THREE.Color };
  uFogDensity: { value: number };
  uTorchOrigin: { value: THREE.Vector3 };
  uTorchDir: { value: THREE.Vector3 };
  uTorchPower: { value: number };
  uLightning: { value: number };
}

export interface LimboUniformOverrides {
  lightDir?: THREE.Vector3;
  rimColor?: string | number | THREE.Color;
  rimStrength?: number;
  fogColor?: string | number | THREE.Color;
  fogDensity?: number;
}

/**
 * Pure Playdead LIMBO silhouette material:
 * - Pitch-black unlit obsidian core (#050507) with ZERO diffuse/specular/interior shading.
 * - Razor-thin Fresnel rim pow(1.0 - max(dot(N, V), 0.0), 6.5) strictly on the outer
 *   silhouette edge facing the light, defaulting to uRimStrength = 0.20 (flaring only on lightning).
 */
export function createLimboSilhouetteMaterial(overrides?: LimboUniformOverrides): {
  material: THREE.MeshBasicMaterial;
  uniforms: LimboMaterialUniforms;
} {
  const uniforms: LimboMaterialUniforms = {
    uLightDir: { value: (overrides?.lightDir ?? new THREE.Vector3(0.25, 0.92, 0.25)).clone().normalize() },
    uRimColor: { value: new THREE.Color(overrides?.rimColor ?? '#cfd8e3') },
    uRimStrength: { value: overrides?.rimStrength ?? 0.20 },
    uFogColor: { value: new THREE.Color(overrides?.fogColor ?? '#6c737a') },
    uFogDensity: { value: overrides?.fogDensity ?? 0.004 },
    uTorchOrigin: { value: new THREE.Vector3(0, 1.2, 0.2) },
    uTorchDir: { value: new THREE.Vector3(1, -0.1, 0).normalize() },
    uTorchPower: { value: 0.0 },
    uLightning: { value: 0.0 },
  };

  const material = new THREE.MeshBasicMaterial({
    color: 0x040406,
  });

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uLightDir = uniforms.uLightDir;
    shader.uniforms.uRimColor = uniforms.uRimColor;
    shader.uniforms.uRimStrength = uniforms.uRimStrength;
    shader.uniforms.uFogColor = uniforms.uFogColor;
    shader.uniforms.uFogDensity = uniforms.uFogDensity;
    shader.uniforms.uTorchOrigin = uniforms.uTorchOrigin;
    shader.uniforms.uTorchDir = uniforms.uTorchDir;
    shader.uniforms.uTorchPower = uniforms.uTorchPower;
    shader.uniforms.uLightning = uniforms.uLightning;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vLimboWorldNormal;
         varying vec3 vLimboViewDir;
         varying vec3 vLimboWorldPos;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vec3 limboObjNormal = vec3(normal);
         #ifdef USE_SKINNING
           mat4 limboSkinMat = mat4(0.0);
           limboSkinMat += skinWeight.x * boneMatX;
           limboSkinMat += skinWeight.y * boneMatY;
           limboSkinMat += skinWeight.z * boneMatZ;
           limboSkinMat += skinWeight.w * boneMatW;
           limboObjNormal = (limboSkinMat * vec4(limboObjNormal, 0.0)).xyz;
         #endif
         vLimboWorldNormal = normalize((modelMatrix * vec4(limboObjNormal, 0.0)).xyz);
         vec4 limboWp = modelMatrix * vec4(transformed, 1.0);
         vLimboWorldPos = limboWp.xyz;
         vLimboViewDir = normalize(cameraPosition - limboWp.xyz);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform vec3 uLightDir;
         uniform vec3 uRimColor;
         uniform float uRimStrength;
         uniform vec3 uFogColor;
         uniform float uFogDensity;
         uniform vec3 uTorchOrigin;
         uniform vec3 uTorchDir;
         uniform float uTorchPower;
         uniform float uLightning;
         varying vec3 vLimboWorldNormal;
         varying vec3 vLimboViewDir;
         varying vec3 vLimboWorldPos;`
      )
      .replace(
        '#include <dithering_fragment>',
        `vec3 N = normalize(vLimboWorldNormal);
         vec3 V = normalize(vLimboViewDir);
         vec3 L = normalize(uLightDir);

         // Razor-thin Fresnel outer silhouette contour ONLY (pow 5.0, <=0.12 normal, spikes to 1.4 on lightning)
         float ndv = max(dot(N, V), 0.0);
         float fresnel = pow(1.0 - ndv, 5.0);
         float lightMask = smoothstep(0.42, 0.92, dot(N, L));
         float effectiveStrength = clamp(uRimStrength + uLightning * 1.10, 0.0, 1.45);
         float rim = fresnel * lightMask * effectiveStrength;

         // 100% solid pitch-black obsidian (#040406) with zero diffuse/specular/joint wash
         vec3 baseCol = vec3(0.0157, 0.0157, 0.0235);
         vec3 litCol = baseCol + uRimColor * clamp(rim, 0.0, 0.55);

         // Keep close cast ink-black; apply faint depth blend only far in distance
         float viewDist = length(cameraPosition - vLimboWorldPos);
         float fogFactor = 1.0 - exp(-uFogDensity * max(0.0, viewDist - 42.0) * 0.2);
         gl_FragColor.rgb = mix(litCol, uFogColor, clamp(fogFactor, 0.0, 0.12));
         #include <dithering_fragment>`
      );
  };

  return { material, uniforms };
}
