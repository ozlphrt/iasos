import { useEffect, useMemo } from 'react';
import * as THREE from 'three';

/**
 * World-space triplanar & slope-blended PBR terrain material (Triplanar mapping + Procedural noise).
 * Uses MeshStandardMaterial.onBeforeCompile so it preserves full Three.js shadows,
 * IBL environment lighting, ACES tone mapping, and horizon fog!
 */
export function useTriplanarTerrainMaterial(): THREE.MeshStandardMaterial {
  const material = useMemo(() => {
    const mat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.92,
      metalness: 0.0,
    });

    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec3 vTerrainWorldPos;
           varying vec3 vTerrainWorldNormal;`
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
           vec4 tWp = modelMatrix * vec4(transformed, 1.0);
           vTerrainWorldPos = tWp.xyz;
           vTerrainWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec3 vTerrainWorldPos;
           varying vec3 vTerrainWorldNormal;

           float tHash(vec2 p) {
             return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
           }
           float tNoise(vec2 p) {
             vec2 i = floor(p);
             vec2 f = fract(p);
             vec2 u = f * f * (3.0 - 2.0 * f);
             return mix(
               mix(tHash(i + vec2(0.0, 0.0)), tHash(i + vec2(1.0, 0.0)), u.x),
               mix(tHash(i + vec2(0.0, 1.0)), tHash(i + vec2(1.0, 1.0)), u.x),
               u.y
             );
           }
           float tFbm(vec2 p) {
             float v = 0.0;
             float a = 0.5;
             for (int i = 0; i < 4; i++) {
               v += a * tNoise(p);
               p *= 2.04;
               a *= 0.5;
             }
             return v;
           }`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           vec3 wp = vTerrainWorldPos;
           vec3 wn = normalize(vTerrainWorldNormal);
           float elev = wp.y;
           float slope = 1.0 - clamp(wn.y, 0.0, 1.0);

           // Two-scale world-space procedural noise
           float nBroad = tFbm(wp.xz * 0.018);
           float nMid = tFbm(wp.xz * 0.085);
           float nFine = tNoise(wp.xz * 0.42);

           // Triplanar stratified Carian limestone rock on steep slopes
           float rockX = tFbm(vec2(wp.z * 0.06, wp.y * 0.14));
           float rockZ = tFbm(vec2(wp.x * 0.06, wp.y * 0.14));
           vec3 blendW = abs(wn);
           blendW /= max(blendW.x + blendW.y + blendW.z, 0.001);
           float rockStrata = rockX * blendW.x + nMid * blendW.y + rockZ * blendW.z;
           vec3 rockCol = mix(vec3(0.36, 0.33, 0.28), vec3(0.64, 0.59, 0.50), rockStrata);

           // Mediterranean biome elevation zones
           vec3 deepBed = vec3(0.08, 0.20, 0.22);
           vec3 sandWet = vec3(0.42, 0.36, 0.26);
           vec3 sandDry = vec3(0.62, 0.55, 0.40);
           vec3 terra = vec3(0.50, 0.41, 0.27);
           vec3 dryGrass = vec3(0.54, 0.49, 0.31);
           vec3 maquis = vec3(0.24, 0.31, 0.17);
           vec3 karst = vec3(0.56, 0.53, 0.46);

           vec3 flatCol = mix(terra, dryGrass, smoothstep(0.35, 0.68, nBroad));
           flatCol = mix(flatCol, maquis, smoothstep(0.48, 0.78, nMid) * smoothstep(2.8, 12.0, elev));
           flatCol = mix(flatCol, karst, smoothstep(32.0, 68.0, elev) * (0.45 + 0.55 * nBroad));

           vec3 bioCol = mix(deepBed, sandWet, smoothstep(-2.4, 0.1, elev));
           bioCol = mix(bioCol, sandDry, smoothstep(0.15, 1.35, elev));
           bioCol = mix(bioCol, flatCol, smoothstep(1.3, 4.2, elev));

           // Blend triplanar cliff rock cleanly by slope angle
           float rockMask = smoothstep(0.14, 0.34, slope);
           vec3 finalCol = mix(bioCol, rockCol, rockMask);
           finalCol *= (0.86 + 0.24 * nFine);
           diffuseColor.rgb = finalCol;`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
           float wetShore = 1.0 - smoothstep(0.0, 0.85, vTerrainWorldPos.y);
           roughnessFactor = mix(0.92, 0.38, wetShore);`
        );
    };

    mat.customProgramCacheKey = () => 'iasos-triplanar-terrain-v1';
    return mat;
  }, []);

  useEffect(() => () => material.dispose(), [material]);
  return material;
}
