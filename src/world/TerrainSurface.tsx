import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { GLSL_SEEDED_TWO_SCALE_NOISE } from './seededNoise.ts';
import { enhNoiseSeed, enhPatternScale, enhPatternVariation } from './proceduralMaterials.ts';

/**
 * Terrain material v5: real scanned CC0 PBR ground sets (ambientCG: Ground037 grass/dirt,
 * Ground109 dry soil, Ground080 sand, Rock051 limestone strata) sampled with hardware mipmaps,
 * dual-scale rotated domain-warped UVs (no visible tiling), triplanar cliff rock (#9),
 * normal mapping from real normal maps (#7), wet-shore roughness (#8) and animated
 * seabed caustics (#22). Zero high-frequency shader noise, zero dFdx/dFdy bump.
 */
function loadSet(name: string, withNormal: boolean) {
  const loader = new THREE.TextureLoader();
  const base = `${import.meta.env.BASE_URL}textures/${name}`;
  const prep = (tex: THREE.Texture, isColor: boolean) => {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = 8;
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    return tex;
  };
  return {
    map: prep(loader.load(`${base}_color.jpg`), true),
    normalMap: withNormal ? prep(loader.load(`${base}_normal.jpg`), false) : null,
  };
}

export function useTriplanarTerrainMaterial(): THREE.MeshStandardMaterial {
  const { material, textures } = useMemo(() => {
    const grass = loadSet('Ground037', true);
    const soil = loadSet('Ground109', false);
    const sand = loadSet('Ground080', false);
    const rock = loadSet('Rock051', true);
    const uTime = { value: 0 };

    const mat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.93,
      metalness: 0.0,
    });
    mat.userData.uTime = uTime;

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uCausticTime = uTime;
      shader.uniforms.uPatternScale = enhPatternScale;
      shader.uniforms.uPatternVariation = enhPatternVariation;
      shader.uniforms.uNoiseSeed = enhNoiseSeed;
      shader.uniforms.uGrassMap = { value: grass.map };
      shader.uniforms.uGrassNormal = { value: grass.normalMap };
      shader.uniforms.uSoilMap = { value: soil.map };
      shader.uniforms.uSandMap = { value: sand.map };
      shader.uniforms.uRockMap = { value: rock.map };
      shader.uniforms.uRockNormal = { value: rock.normalMap };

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
           uniform float uPatternScale;
           uniform float uPatternVariation;
           uniform float uNoiseSeed;
           uniform sampler2D uGrassMap;
           uniform sampler2D uGrassNormal;
           uniform sampler2D uSoilMap;
           uniform sampler2D uSandMap;
           uniform sampler2D uRockMap;
           uniform sampler2D uRockNormal;
           varying vec3 vTerrainWorldPos;
           varying vec3 vTerrainWorldNormal;
           ${GLSL_SEEDED_TWO_SCALE_NOISE}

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
           float tFbmLow(vec2 p) {
             return tNoise(p) * 0.62 + tNoise(p * 2.05 + vec2(3.7, 1.9)) * 0.38;
           }
           vec2 rot2(vec2 p) {
             return vec2(0.80 * p.x - 0.60 * p.y, 0.60 * p.x + 0.80 * p.y);
           }`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           vec3 wp = vTerrainWorldPos;
           vec3 wn = normalize(vTerrainWorldNormal);
           float elev = wp.y;
           float slope = 1.0 - clamp(wn.y, 0.0, 1.0);

           // Seeded two-scale world-space noise breaks up repetition stably as camera moves
           float tScale = max(0.35, uPatternScale);
           float nTwo = snTwoScale(wp.xz, uNoiseSeed, 0.011 * tScale, 0.048 * tScale, 0.36);
           float nMacro = mix(0.5, nTwo, clamp(uPatternVariation, 0.0, 1.5));
           float nMid = tFbmLow(wp.xz * 0.028 * tScale + vec2(11.3, 4.7));

           // Dual-scale rotated, domain-warped mipmapped sampling hides tiling
           vec2 warp = vec2(tFbmLow(wp.xz * 0.017) - 0.5, tFbmLow(wp.xz * 0.017 + vec2(7.1, 3.3)) - 0.5) * 0.35 * clamp(uPatternVariation, 0.0, 1.5);
           float gBlend = smoothstep(0.28, 0.72, nMacro);
           vec2 uvA = (wp.xz / 4.5) * tScale + warp;
           vec2 uvB = (rot2(wp.xz) / 11.0) * tScale - warp;
           vec3 gGrass = mix(texture2D(uGrassMap, uvA).rgb, texture2D(uGrassMap, uvB).rgb, gBlend);
           vec3 gSoil = mix(texture2D(uSoilMap, uvA).rgb, texture2D(uSoilMap, uvB).rgb, gBlend);
           vec3 gSand = mix(texture2D(uSandMap, uvA * 0.8).rgb, texture2D(uSandMap, uvB * 0.8).rgb, gBlend);

           // Mediterranean summer: sun-baked dry straw grass & warm buff Carian limestone soil
           float grassMask = smoothstep(0.46, 0.78, nMacro * 0.64 + nMid * 0.36) * smoothstep(1.2, 4.5, elev) * 0.68;
           vec3 dryGrass = gGrass * vec3(1.24, 1.16, 0.84);
           vec3 lowland = mix(gSoil * vec3(1.24, 1.18, 1.06), dryGrass, grassMask);

           // Organic noise-broken rocky shoreline: pebble-sand ONLY in sheltered cove pockets
           float shoreNoise = snTwoScale(wp.xz, uNoiseSeed + 19.0, 0.022 * tScale, 0.09 * tScale, 0.42);
           float coveSand = (1.0 - smoothstep(0.15, 1.35 + (shoreNoise - 0.5) * 1.1, elev)) * smoothstep(0.46, 0.72, shoreNoise);
           lowland = mix(lowland, gSand * vec3(1.10, 1.07, 0.99), coveSand * 0.88);
           // Sun-baked Carian upland lift
           lowland *= mix(vec3(1.0), vec3(1.14, 1.11, 1.04), smoothstep(1.5, 6.0, elev));
           // Underwater seabed tint
           lowland = mix(vec3(0.07, 0.20, 0.24) * (0.6 + gSand * 0.9), lowland, smoothstep(-2.4, 0.05, elev));
           // Gentle macro tint (olive maquis upland, pale karst summit)
           vec3 tint = mix(vec3(1.0), vec3(0.95, 1.02, 0.85), smoothstep(0.5, 0.8, nMid) * smoothstep(2.0, 9.0, elev));
           tint = mix(tint, vec3(1.18, 1.14, 1.06), smoothstep(24.0, 52.0, elev));
           lowland *= tint;

           // Triplanar mipmapped pale Carian karst limestone strata on slopes, outcrops & rocky headlands
           vec3 blendW = abs(wn);
           blendW /= max(blendW.x + blendW.y + blendW.z, 0.001);
           vec3 rTex =
             texture2D(uRockMap, wp.zy / 6.0 + warp).rgb * blendW.x +
             texture2D(uRockMap, wp.xz / 6.0 + warp).rgb * blendW.y +
             texture2D(uRockMap, wp.xy / 6.0 + warp).rgb * blendW.z;
           rTex *= vec3(1.30, 1.24, 1.10);

           float rockMask = smoothstep(0.06, 0.20, slope);
           // Moderate slope limestone scree lift so hillsides read cohesively sun-lit
           float screeMask = smoothstep(0.03, 0.14, slope) * smoothstep(2.0, 10.0, elev) * 0.22;
           // Pale karst rock ledges running right down to the waterline across rocky headlands
           float coastalRock = (1.0 - smoothstep(0.4, 3.8 + (shoreNoise - 0.5) * 2.2, elev)) * smoothstep(-0.35, 0.15, elev) * (1.0 - coveSand * 0.85);
           // Rocky karst terrain: exposed pale limestone outcrops across hillside slopes
           float outcrop = smoothstep(0.48, 0.72, tFbmLow(wp.xz * 0.045 + vec2(21.0, 5.0))) * smoothstep(2.2, 8.0, elev);
           rockMask = max(max(rockMask, max(outcrop * 0.82, coastalRock * 0.88)), screeMask);
           vec3 finalCol = mix(lowland, rTex, rockMask);

           // Wet-rock waterline darkening (organic noise-modulated)
           float wetBand = smoothstep(-0.08, 0.48 + (shoreNoise - 0.5) * 0.25, elev);
           finalCol *= mix(0.74, 1.0, wetBand);

           // #22 Animated seabed caustics
           if (elev < 0.08 && elev > -4.6) {
             float cA = tFbmLow(wp.xz * 0.32 + vec2(uCausticTime * 0.22, -uCausticTime * 0.16));
             float cB = tFbmLow(wp.xz * 0.42 - vec2(uCausticTime * 0.18, uCausticTime * 0.21));
             float caust = pow(clamp(1.0 - abs(cA - cB) * 3.8, 0.0, 1.0), 3.0);
             float cFade = smoothstep(-4.5, -0.4, elev) * (1.0 - smoothstep(-0.15, 0.08, elev));
             finalCol += vec3(0.32, 0.54, 0.50) * caust * cFade;
           }

           diffuseColor.rgb = finalCol;`
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
           {
             float camDist = length(cameraPosition - vTerrainWorldPos);
             float nFade = 1.0 - smoothstep(60.0, 220.0, camDist);
             if (nFade > 0.01) {
               vec3 wn2 = normalize(vTerrainWorldNormal);
               float nSlope = 1.0 - clamp(wn2.y, 0.0, 1.0);
               float nRockMask = smoothstep(0.08, 0.24, nSlope);
               vec2 nWarp = vec2(tFbmLow(vTerrainWorldPos.xz * 0.017) - 0.5, tFbmLow(vTerrainWorldPos.xz * 0.017 + vec2(7.1, 3.3)) - 0.5) * 0.35;
               float nBlend = smoothstep(0.28, 0.72, tFbmLow(vTerrainWorldPos.xz * 0.011));
               vec3 gn = mix(
                 texture2D(uGrassNormal, vTerrainWorldPos.xz / 4.5 + nWarp).xyz,
                 texture2D(uGrassNormal, rot2(vTerrainWorldPos.xz) / 11.0 - nWarp).xyz,
                 nBlend
               ) * 2.0 - 1.0;
               vec3 rn = texture2D(uRockNormal, vTerrainWorldPos.xz / 6.0 + nWarp).xyz * 2.0 - 1.0;
               vec3 tn = mix(gn, rn, nRockMask);
               tn.xy *= mix(0.85, 1.0, nRockMask);
               vec3 wUp = vec3(1.0, 0.0, 0.0);
               vec3 wT = normalize(wUp - wn2 * dot(wUp, wn2));
               vec3 wB = normalize(cross(wn2, wT));
               vec3 wPert = normalize(wT * tn.x + wB * tn.y + wn2 * tn.z);
               vec3 vPert = normalize(mat3(viewMatrix) * wPert);
               normal = normalize(mix(normal, vPert, nFade));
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

    mat.customProgramCacheKey = () => 'iasos-terrain-v6-scans';
    const all: THREE.Texture[] = [
      grass.map,
      grass.normalMap!,
      soil.map,
      sand.map,
      rock.map,
      rock.normalMap!,
    ];
    return { material: mat, textures: all };
  }, []);

  useEffect(
    () => () => {
      textures.forEach((t) => t.dispose());
      material.dispose();
    },
    [material, textures]
  );

  return material;
}
