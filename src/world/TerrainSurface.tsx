import { useEffect, useMemo } from 'react';
import * as THREE from 'three';

/**
 * World-space triplanar & slope-blended PBR terrain material with:
 *   - 4-scale crisp procedural soil/rock grain (#5 Procedural Noise + #6 Procedural Textures)
 *   - Analytical screen-space micro-bump normal perturbation (#7 Normal Mapping)
 *   - Animated shallow-seabed solar water caustics projected directly onto submerged rock (#22 Water Caustics)
 *   - Triplanar stratified Carian limestone rock on steep slopes (#9 Triplanar Mapping)
 *   - Wet-shore roughness transition (#8 Roughness Mapping)
 */
export function useTriplanarTerrainMaterial(): THREE.MeshStandardMaterial {
  const material = useMemo(() => {
    const uTime = { value: 0 };
    const mat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.92,
      metalness: 0.0,
    });
    mat.userData.uTime = uTime;

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uCausticTime = uTime;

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
           uniform float uCausticTime;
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

           float nMacro = tFbm(wp.xz * 0.016);
           float nMid = tFbm(wp.xz * 0.095);
           float nDetail = tFbm(wp.xz * 0.48);
           float nMicro = tNoise(wp.xz * 2.1);

           float rockX = tFbm(vec2(wp.z * 0.08, wp.y * 0.22));
           float rockZ = tFbm(vec2(wp.x * 0.08, wp.y * 0.22));
           vec3 blendW = abs(wn);
           blendW /= max(blendW.x + blendW.y + blendW.z, 0.001);
           float rockStrata = rockX * blendW.x + nDetail * blendW.y + rockZ * blendW.z;
           vec3 rockCol = mix(vec3(0.42, 0.39, 0.34), vec3(0.68, 0.64, 0.56), rockStrata);
           rockCol *= (0.86 + 0.26 * nMicro);

           vec3 deepBed = vec3(0.06, 0.19, 0.23);
           vec3 sandWet = vec3(0.32, 0.28, 0.22);
           vec3 sandDry = vec3(0.56, 0.49, 0.36);
           vec3 terra = vec3(0.49, 0.41, 0.28);
           vec3 sageMaquis = vec3(0.32, 0.39, 0.21);
           vec3 darkMaquis = vec3(0.22, 0.30, 0.15);
           vec3 karst = vec3(0.57, 0.54, 0.47);

           vec3 flatCol = mix(terra, sageMaquis, smoothstep(0.30, 0.62, nMacro * 0.72 + nMid * 0.28));
           flatCol = mix(flatCol, darkMaquis, smoothstep(0.42, 0.72, nMid) * smoothstep(1.8, 7.5, elev));
           flatCol = mix(flatCol, karst, smoothstep(26.0, 58.0, elev) * smoothstep(0.46, 0.74, nDetail));

           vec3 bioCol = mix(deepBed, sandWet, smoothstep(-2.4, 0.05, elev));
           bioCol = mix(bioCol, sandDry, smoothstep(0.18, 1.35, elev));
           bioCol = mix(bioCol, flatCol, smoothstep(1.1, 3.6, elev));

           float rockMask = smoothstep(0.11, 0.29, slope);
           vec3 finalCol = mix(bioCol, rockCol, rockMask);
           finalCol *= (0.78 + 0.26 * nDetail + 0.18 * nMicro);

           // #22 Water Caustics projected directly onto submerged shallow seabed rock & sand
           if (elev < 0.08 && elev > -4.6) {
             float cA = tFbm(wp.xz * 0.42 + vec2(uCausticTime * 0.22, -uCausticTime * 0.16));
             float cB = tFbm(wp.xz * 0.55 - vec2(uCausticTime * 0.18, uCausticTime * 0.21));
             float caust = pow(clamp(1.0 - abs(cA - cB) * 4.0, 0.0, 1.0), 3.0);
             float cFade = smoothstep(-4.5, -0.4, elev) * (1.0 - smoothstep(-0.15, 0.08, elev));
             finalCol += vec3(0.34, 0.56, 0.52) * caust * cFade;
           }

           diffuseColor.rgb = finalCol;`
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
           {
             vec3 bWp = vTerrainWorldPos;
             vec3 bWn = normalize(vTerrainWorldNormal);
             float bSlope = 1.0 - clamp(bWn.y, 0.0, 1.0);
             float bRockMask = smoothstep(0.11, 0.29, bSlope);
             float camDist = length(cameraPosition - bWp);
             float bFade = 1.0 - smoothstep(60.0, 320.0, camDist);
             if (bFade > 0.01) {
               float bStrata = sin(bWp.y * 2.2 + tFbm(bWp.xz * 0.22) * 3.0) * 0.5 + 0.5;
               float hRelief = tFbm(bWp.xz * 0.62) * 0.6 + tNoise(bWp.xz * 2.4) * 0.4 + bStrata * bRockMask * 0.8;
               vec3 dPdx = dFdx(bWp);
               vec3 dPdy = dFdy(bWp);
               float dHdx = dFdx(hRelief);
               float dHdy = dFdy(hRelief);
               vec3 r1 = cross(dPdy, normal);
               vec3 r2 = cross(normal, dPdx);
               float det = dot(dPdx, r1);
               if (abs(det) > 1e-6) {
                 vec3 surfGrad = sign(det) * (dHdx * r1 + dHdy * r2);
                 float bStrength = mix(0.28, 0.65, bRockMask) * bFade;
                 normal = normalize(abs(det) * normal - bStrength * surfGrad);
               }
             }
           }`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
           float wetShore = 1.0 - smoothstep(0.0, 0.85, vTerrainWorldPos.y);
           roughnessFactor = mix(0.93, 0.42, wetShore);`
        );
    };

    mat.customProgramCacheKey = () => 'iasos-triplanar-terrain-v3';
    return mat;
  }, []);

  useEffect(() => () => material.dispose(), [material]);
  return material;
}
