import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { GLSL_SEEDED_TWO_SCALE_NOISE } from './seededNoise.ts';
import {
  enhContrast,
  enhNoiseSeed,
  enhPatternScale,
  enhPatternVariation,
  enhSurfaceDetail,
  enhWeathering,
} from './proceduralMaterials.ts';
import type { QualityPreset } from '../state/useIasosStore.ts';

/**
 * Terrain material v7: full coordinated scanned CC0 PBR ground sets (ambientCG: Ground037 grass/dirt,
 * Ground109 dry soil, Ground080 sand, Rock051 limestone strata) with color, normal AND roughness maps,
 * dual-scale rotated domain-warped UVs, triplanar cliff rock (#9), wet-shore darkened albedo + low
 * specular roughness (#8) and animated seabed caustics (#22). Quality-adaptive anisotropy & normal fade.
 */
function loadSet(name: string, anisotropy: number) {
  const loader = new THREE.TextureLoader();
  const base = `${import.meta.env.BASE_URL}textures/${name}`;
  const prep = (tex: THREE.Texture, isColor: boolean) => {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = anisotropy;
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    return tex;
  };
  return {
    map: prep(loader.load(`${base}_color.jpg`), true),
    normalMap: prep(loader.load(`${base}_normal.jpg`), false),
    roughnessMap: prep(loader.load(`${base}_rough.jpg`), false),
  };
}

export function useTriplanarTerrainMaterial(
  qualityPreset: QualityPreset = 'balanced'
): THREE.MeshStandardMaterial {
  const { material, textures } = useMemo(() => {
    const aniso = qualityPreset === 'low' ? 2 : qualityPreset === 'high' ? 16 : 8;
    const [fadeStart, fadeEnd] =
      qualityPreset === 'low' ? [35, 115] : qualityPreset === 'high' ? [80, 245] : [60, 195];
    const grass = loadSet('Ground037', aniso);
    const soil = loadSet('Ground109', aniso);
    const sand = loadSet('Ground080', aniso);
    const rock = loadSet('Rock051', aniso);
    const uTime = { value: 0 };

    const mat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 1.0,
      metalness: 0.0,
      envMapIntensity: 0.68,
    });
    mat.userData.uTime = uTime;

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uCausticTime = uTime;
      shader.uniforms.uPatternScale = enhPatternScale;
      shader.uniforms.uPatternVariation = enhPatternVariation;
      shader.uniforms.uNoiseSeed = enhNoiseSeed;
      shader.uniforms.uContrast = enhContrast;
      shader.uniforms.uSurfaceDetail = enhSurfaceDetail;
      shader.uniforms.uWeathering = enhWeathering;
      shader.uniforms.uGrassMap = { value: grass.map };
      shader.uniforms.uGrassNormal = { value: grass.normalMap };
      shader.uniforms.uGrassRough = { value: grass.roughnessMap };
      shader.uniforms.uSoilMap = { value: soil.map };
      shader.uniforms.uSoilNormal = { value: soil.normalMap };
      shader.uniforms.uSoilRough = { value: soil.roughnessMap };
      shader.uniforms.uSandMap = { value: sand.map };
      shader.uniforms.uSandRough = { value: sand.roughnessMap };
      shader.uniforms.uRockMap = { value: rock.map };
      shader.uniforms.uRockNormal = { value: rock.normalMap };
      shader.uniforms.uRockRough = { value: rock.roughnessMap };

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
           uniform float uContrast;
           uniform float uSurfaceDetail;
           uniform float uWeathering;
           uniform sampler2D uGrassMap;
           uniform sampler2D uGrassNormal;
           uniform sampler2D uGrassRough;
           uniform sampler2D uSoilMap;
           uniform sampler2D uSoilNormal;
           uniform sampler2D uSoilRough;
           uniform sampler2D uSandMap;
           uniform sampler2D uSandRough;
           uniform sampler2D uRockMap;
           uniform sampler2D uRockNormal;
           uniform sampler2D uRockRough;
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
           }
           float tRidged2(vec2 p) {
             float r0 = 1.0 - abs(tNoise(p) * 2.0 - 1.0);
             float r1 = 1.0 - abs(tNoise(p * 2.13 + vec2(5.2, 1.7)) * 2.0 - 1.0);
             return r0 * r0 * 0.65 + r1 * r1 * 0.35;
           }
           float tFbm3(vec2 p) {
             float v = tNoise(p) * 0.54;
             v += tNoise(p * 2.07 + vec2(3.7, 1.9)) * 0.30;
             v += tNoise(p * 4.19 - vec2(6.1, 2.3)) * 0.16;
             return v;
           }
           // Fast 2D hash returning vec2 for stochastic cell offsets & rotations
           vec2 tHash2(vec2 p) {
             p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
             return fract(sin(p) * 43758.5453123);
           }
           // 3-tap triangle-grid stochastic texture sampler (ZERO visible tiling across 300 m!)
           vec4 texStochastic(sampler2D tex, vec2 uv) {
             const float sK = 3.464101615; // 2 * sqrt(3)
             vec2 skewUV = mat2(1.0, 0.0, -0.57735027, 1.15470054) * (uv * sK);
             vec2 vxID = floor(skewUV);
             vec2 frac = fract(skewUV);
             vec3 bar;
             if (frac.x > frac.y) {
               bar = vec3(1.0 - frac.x, frac.x - frac.y, frac.y);
             } else {
               bar = vec3(1.0 - frac.y, frac.y - frac.x, frac.x);
             }
             vec2 v0 = vxID;
             vec2 v1 = vxID + (frac.x > frac.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0));
             vec2 v2 = vxID + vec2(1.0, 1.0);
             vec2 o0 = tHash2(v0);
             vec2 o1 = tHash2(v1);
             vec2 o2 = tHash2(v2);
             vec2 dx = dFdx(uv);
             vec2 dy = dFdy(uv);
             vec4 c0 = textureGrad(tex, uv + o0, dx, dy);
             vec4 c1 = textureGrad(tex, uv + o1, dx, dy);
             vec4 c2 = textureGrad(tex, uv + o2, dx, dy);
             vec3 w = bar * bar * bar;
             w /= max(w.x + w.y + w.z, 1e-4);
             return c0 * w.x + c1 * w.y + c2 * w.z;
           }
           // Cellular limestone scree pebble field returning (pebbleMask, pebbleHeight, pebbleTone)
           vec3 tPebbleField(vec2 p, float scale) {
             vec2 q = p * scale;
             vec2 i = floor(q);
             vec2 f = fract(q);
             float minD = 10.0;
             float id = 0.0;
             for (int oy = -1; oy <= 1; oy++) {
               for (int ox = -1; ox <= 1; ox++) {
                 vec2 nb = vec2(float(ox), float(oy));
                 vec2 rnd = tHash2(i + nb);
                 vec2 diff = nb + rnd * 0.72 + 0.14 - f;
                 float d = dot(diff, diff);
                 if (d < minD) {
                   minD = d;
                   id = rnd.x;
                 }
               }
             }
             float dist = sqrt(minD);
             float rad = 0.18 + id * 0.20;
             float mask = 1.0 - smoothstep(rad * 0.55, rad, dist);
             float h = mask * sqrt(max(0.0, 1.0 - (dist / max(rad, 0.05)) * (dist / max(rad, 0.05))));
             return vec3(mask * step(0.36, id), h, id);
           }`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           vec3 wp = vTerrainWorldPos;
           vec3 wn = normalize(vTerrainWorldNormal);
           float elev = wp.y;
           float slope = 1.0 - clamp(wn.y, 0.0, 1.0);

           float tScale = max(0.35, uPatternScale);
           float vAmt = clamp(uPatternVariation, 0.0, 1.5);
           float wAmt = clamp(uWeathering, 0.0, 1.6);
           float cAmt = clamp(uContrast, 0.5, 1.6);
           float dAmt = clamp(uSurfaceDetail, 0.3, 1.8);

           // Macro geological fields (25–90 m): zero repeating grid across entire peninsula
           float nTwo = snTwoScale(wp.xz, uNoiseSeed, 0.011 * tScale, 0.044 * tScale, 0.38);
           float nMacro = mix(0.5, nTwo, vAmt);
           float nMid = tFbm3(wp.xz * 0.026 * tScale + vec2(11.3, 4.7));
           float nRidge = tRidged2(wp.xz * 0.032 * tScale + vec2(nMacro * 1.4, -nMid * 1.1));
           vec2 warp = (vec2(tFbmLow(wp.xz * 0.022 * tScale), tFbmLow(wp.xz * 0.022 * tScale + vec2(7.1, 3.3))) - 0.5) * 0.65 * vAmt;

           // Stochastic anti-tiling scanned textures (ZERO visible repeat tiles!)
           vec2 uvSoil = (wp.xz / 4.2) * tScale + warp;
           vec2 uvGrass = (rot2(wp.xz) / 5.4) * tScale - warp * 0.7;
           vec2 uvSand = (wp.xz / 3.8) * tScale + warp * 0.5;
           vec3 gGrass = texStochastic(uGrassMap, uvGrass).rgb;
           vec3 gSoil = texStochastic(uSoilMap, uvSoil).rgb;
           vec3 gSand = texStochastic(uSandMap, uvSand).rgb;

           // Triplanar stochastic pale Carian karst limestone bedrock
           vec3 blendW = abs(wn);
           blendW /= max(blendW.x + blendW.y + blendW.z, 0.001);
           vec3 rTex =
             texStochastic(uRockMap, wp.zy / 5.2 * tScale + warp * 0.4).rgb * blendW.x +
             texStochastic(uRockMap, wp.xz / 5.2 * tScale + warp * 0.4).rgb * blendW.y +
             texStochastic(uRockMap, wp.xy / 5.2 * tScale + warp * 0.4).rgb * blendW.z;
           float rockStrata = sin(elev * 0.55 + nMacro * 3.6 + nRidge * 2.8) * 0.5 + 0.5;
           float rockCrack = pow(clamp(tRidged2(wp.xz * 0.14 * tScale + warp) - 0.62, 0.0, 1.0) * 2.6, 1.8);
           vec3 karstCool = vec3(0.79, 0.77, 0.71);
           vec3 karstWarm = vec3(0.86, 0.81, 0.71);
           vec3 karstCol = mix(rTex * karstCool, rTex * karstWarm, rockStrata) * 1.18;
           karstCol *= mix(0.86, 1.08, rockStrata * 0.6 + nRidge * 0.4);
           karstCol *= (1.0 - rockCrack * 0.28 * cAmt);

           // Biome 1: Mediterranean Terra Rossa / dry ochre-red earth in eroded channels & mid-slopes
           float channelMask = smoothstep(0.42, 0.76, tRidged2(wp.xz * 0.019 * tScale + vec2(3.1, 8.4)));
           vec3 terraRossa = gSoil * vec3(1.16, 0.90, 0.70);
           vec3 buffEarth = gSoil * vec3(1.24, 1.16, 1.00);
           vec3 earthCol = mix(buffEarth, terraRossa, channelMask * 0.72 * vAmt);

           // Biome 2: Olive-sage garrigue & sun-bleached golden summer grass on gentler / cooler slopes
           float northFace = smoothstep(-0.25, 0.60, -wn.z) * smoothstep(0.02, 0.20, slope);
           float grassPocket = smoothstep(0.38, 0.72, nMacro * 0.58 + nMid * 0.42 + northFace * 0.18) * smoothstep(1.2, 4.0, elev);
           float garrigueMask = smoothstep(0.56, 0.84, nMid * 0.65 + (1.0 - nRidge) * 0.35 + northFace * 0.20) * smoothstep(2.0, 7.5, elev) * (1.0 - smoothstep(0.14, 0.30, slope));
           vec3 dryStraw = gGrass * vec3(1.36, 1.24, 0.84);
           vec3 oliveSage = gGrass * vec3(0.84, 0.94, 0.66);
           vec3 lowland = mix(earthCol, dryStraw, grassPocket * 0.78);
           lowland = mix(lowland, oliveSage, garrigueMask * 0.58);

           // Biome 3: Pale Carian Karst outcrops, contour ribs & coastal rocky headlands
           float shoreNoise = snTwoScale(wp.xz, uNoiseSeed + 19.0, 0.022 * tScale, 0.09 * tScale, 0.42);
           float coveSand = (1.0 - smoothstep(0.15, 1.35 + (shoreNoise - 0.5) * 1.1, elev)) * smoothstep(0.46, 0.72, shoreNoise);
           float slopeRock = smoothstep(0.065, 0.19, slope);
           float outcropNoise = tFbm3(wp.xz * 0.036 * tScale + vec2(21.0, 5.0));
           float strataRib = smoothstep(0.68, 0.90, rockStrata) * smoothstep(0.035, 0.13, slope) * smoothstep(2.5, 9.0, elev);
           float outcrop = smoothstep(0.52, 0.72, outcropNoise) * smoothstep(2.0, 7.5, elev);
           float summitKarst = smoothstep(22.0, 48.0, elev) * smoothstep(0.42, 0.70, nMid + 0.18);
           float coastalRock = (1.0 - smoothstep(0.4, 3.8 + (shoreNoise - 0.5) * 2.2, elev)) * smoothstep(-0.35, 0.15, elev) * (1.0 - coveSand * 0.85);
           float rockMask = clamp(max(max(slopeRock, outcrop * 0.90), max(max(strataRib * 0.78, summitKarst * 0.62), coastalRock * 0.90)), 0.0, 1.0);

           // Biome 4: Limestone scree & cobble aprons around karst outcrops and slopes
           float screeApron = clamp(smoothstep(0.08, 0.55, rockMask) * (1.0 - smoothstep(0.65, 0.95, rockMask)) + smoothstep(0.035, 0.14, slope) * 0.48, 0.0, 1.0);
           vec3 pebCoarse = tPebbleField(wp.xz, 1.45 * tScale);
           vec3 pebFine = tPebbleField(wp.xz + vec2(17.3, -9.1), 3.6 * tScale);
           float pebMask = clamp(pebCoarse.x + pebFine.x * 0.75, 0.0, 1.0) * screeApron * smoothstep(0.8, 3.0, elev);
           vec3 pebTone = mix(vec3(0.68, 0.64, 0.56), vec3(0.84, 0.80, 0.72), pebCoarse.z * 0.7 + pebFine.z * 0.3);
           lowland = mix(lowland, vec3(0.72, 0.67, 0.58) * (0.86 + gSoil.r * 0.32), screeApron * 0.42);
           lowland = mix(lowland, pebTone, pebMask * 0.78);

           // Sheltered cove pebble-sand & seabed
           lowland = mix(lowland, gSand * vec3(1.12, 1.08, 0.98), coveSand * 0.88);
           lowland = mix(vec3(0.07, 0.20, 0.24) * (0.6 + gSand * 0.9), lowland, smoothstep(-2.4, 0.05, elev));

           vec3 finalCol = mix(lowland, karstCol, rockMask);

           // North-facing moss/lichen patina & subtle macro exposure drift
           float microGritCol = tNoise(wp.xz * 2.2 + vec2(4.2, -7.1));
           float slopeExposure = mix(1.04, 0.90, northFace * 0.60 * wAmt);
           finalCol *= slopeExposure * (1.0 + (microGritCol - 0.5) * 0.07 * dAmt);
           finalCol = mix(finalCol, finalCol * vec3(0.90, 0.97, 0.84), northFace * 0.20 * wAmt);
           finalCol = mix(vec3(0.45), finalCol, mix(0.90, 1.12, clamp((cAmt - 0.5) / 1.1, 0.0, 1.0)));

           // Wet-rock waterline darkening
           float wetBand = 1.0 - smoothstep(-0.15, 0.95 + (shoreNoise - 0.5) * 0.35, elev);
           finalCol *= mix(1.0, 0.56, wetBand);

           // #22 Animated seabed caustics
           if (elev < 0.08 && elev > -4.6) {
             float cA = tFbmLow(wp.xz * 0.32 + vec2(uCausticTime * 0.22, -uCausticTime * 0.16));
             float cB = tFbmLow(wp.xz * 0.42 - vec2(uCausticTime * 0.18, uCausticTime * 0.21));
             float caust = pow(clamp(1.0 - abs(cA - cB) * 3.8, 0.0, 1.0), 3.0);
             float cFade = smoothstep(-4.5, -0.4, elev) * (1.0 - smoothstep(-0.15, 0.08, elev));
             finalCol += vec3(0.32, 0.54, 0.50) * caust * cFade;
           }

           diffuseColor.rgb = max(finalCol, vec3(0.0));`
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
           {
             float camDist = length(cameraPosition - vTerrainWorldPos);
             float nFade = 1.0 - smoothstep(${fadeStart.toFixed(1)}, ${fadeEnd.toFixed(1)}, camDist);
             if (nFade > 0.01) {
               vec3 wpN = vTerrainWorldPos;
               vec3 wn2 = normalize(vTerrainWorldNormal);
               float nScale = max(0.35, uPatternScale);
               float nSlope = 1.0 - clamp(wn2.y, 0.0, 1.0);
               float nTwo = snTwoScale(wpN.xz, uNoiseSeed, 0.011 * nScale, 0.044 * nScale, 0.38);
               float nMacro = mix(0.5, nTwo, clamp(uPatternVariation, 0.0, 1.5));
               float nMid = tFbm3(wpN.xz * 0.026 * nScale + vec2(11.3, 4.7));
               float nNorth = smoothstep(-0.25, 0.60, -wn2.z) * smoothstep(0.02, 0.20, nSlope);
               float nGrassMask = smoothstep(0.38, 0.72, nMacro * 0.58 + nMid * 0.42 + nNorth * 0.18) * smoothstep(1.2, 4.0, wpN.y);
               float nOutcrop = smoothstep(0.52, 0.72, tFbm3(wpN.xz * 0.036 * nScale + vec2(21.0, 5.0))) * smoothstep(2.0, 7.5, wpN.y);
               float nRockMask = clamp(max(smoothstep(0.065, 0.19, nSlope), nOutcrop * 0.90), 0.0, 1.0);
               vec2 nWarp = (vec2(tFbmLow(wpN.xz * 0.022 * nScale), tFbmLow(wpN.xz * 0.022 * nScale + vec2(7.1, 3.3))) - 0.5) * 0.65 * clamp(uPatternVariation, 0.0, 1.5);

               vec3 sn = texStochastic(uSoilNormal, (wpN.xz / 4.2) * nScale + nWarp).xyz * 2.0 - 1.0;
               vec3 gn = texStochastic(uGrassNormal, (rot2(wpN.xz) / 5.4) * nScale - nWarp * 0.7).xyz * 2.0 - 1.0;

               // True triplanar rock normal sampling prevents vertical slope stretching
               vec3 nBW = abs(wn2);
               nBW /= max(nBW.x + nBW.y + nBW.z, 0.001);
               vec3 rnX = texStochastic(uRockNormal, wpN.zy / 5.2 * nScale + nWarp * 0.4).xyz * 2.0 - 1.0;
               vec3 rnY = texStochastic(uRockNormal, wpN.xz / 5.2 * nScale + nWarp * 0.4).xyz * 2.0 - 1.0;
               vec3 rnZ = texStochastic(uRockNormal, wpN.xy / 5.2 * nScale + nWarp * 0.4).xyz * 2.0 - 1.0;
               vec3 rn = normalize(rnX * nBW.x + rnY * nBW.y + rnZ * nBW.z);

               vec3 tn = mix(mix(sn, gn, nGrassMask * 0.78), rn, nRockMask);

               // Procedural meso/micro derivatives: ridged cracks, scree cobbles & <32 m mineral grit
               float microFade = 1.0 - smoothstep(14.0, 34.0, camDist);
               float eps = 0.08;
               float hC = tRidged2(wpN.xz * 0.14 * nScale + nWarp) * nRockMask * 0.55;
               float hX = tRidged2((wpN.xz + vec2(eps, 0.0)) * 0.14 * nScale + nWarp) * nRockMask * 0.55;
               float hZ = tRidged2((wpN.xz + vec2(0.0, eps)) * 0.14 * nScale + nWarp) * nRockMask * 0.55;
               float pebScree = smoothstep(0.035, 0.14, nSlope) * (1.0 - nRockMask * 0.6);
               if (microFade > 0.01) {
                 float pC = tPebbleField(wpN.xz, 1.45 * nScale).y * pebScree;
                 float pX = tPebbleField(wpN.xz + vec2(0.06, 0.0), 1.45 * nScale).y * pebScree;
                 float pZ = tPebbleField(wpN.xz + vec2(0.0, 0.06), 1.45 * nScale).y * pebScree;
                 float gX = tNoise(wpN.xz * 3.8) - tNoise(wpN.xz * 3.8 + vec2(0.16, 0.0));
                 float gZ = tNoise(wpN.xz * 3.8) - tNoise(wpN.xz * 3.8 + vec2(0.0, 0.16));
                 tn.xy += vec2((pC - pX) * 1.9 + gX * 0.28, (pC - pZ) * 1.9 + gZ * 0.28) * microFade;
               }
               tn.xy += vec2(hC - hX, hC - hZ) * 2.2;
               tn.xy *= mix(0.92, 1.24, nRockMask) * max(0.25, uSurfaceDetail);

               vec3 wUp = abs(wn2.x) < 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 0.0, 1.0);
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
           {
             vec3 wpR = vTerrainWorldPos;
             vec3 wnR = normalize(vTerrainWorldNormal);
             float rScale = max(0.35, uPatternScale);
             float rSlope = 1.0 - clamp(wnR.y, 0.0, 1.0);
             float rTwo = snTwoScale(wpR.xz, uNoiseSeed, 0.011 * rScale, 0.044 * rScale, 0.38);
             float rMacro = mix(0.5, rTwo, clamp(uPatternVariation, 0.0, 1.5));
             float rMid = tFbm3(wpR.xz * 0.026 * rScale + vec2(11.3, 4.7));
             vec2 rWarp = (vec2(tFbmLow(wpR.xz * 0.022 * rScale), tFbmLow(wpR.xz * 0.022 * rScale + vec2(7.1, 3.3))) - 0.5) * 0.65 * clamp(uPatternVariation, 0.0, 1.5);
             float rGrass = texStochastic(uGrassRough, (rot2(wpR.xz) / 5.4) * rScale - rWarp * 0.7).g;
             float rSoil = texStochastic(uSoilRough, (wpR.xz / 4.2) * rScale + rWarp).g;
             float rSand = texStochastic(uSandRough, (wpR.xz / 3.8) * rScale + rWarp * 0.5).g;
             float rRock = texStochastic(uRockRough, wpR.xz / 5.2 * rScale + rWarp * 0.4).g;

             float rNorth = smoothstep(-0.25, 0.60, -wnR.z) * smoothstep(0.02, 0.20, rSlope);
             float rGrassMask = smoothstep(0.38, 0.72, rMacro * 0.58 + rMid * 0.42 + rNorth * 0.18) * smoothstep(1.2, 4.0, wpR.y);
             float rShoreNoise = snTwoScale(wpR.xz, uNoiseSeed + 19.0, 0.022 * rScale, 0.09 * rScale, 0.42);
             float rCoveSand = (1.0 - smoothstep(0.15, 1.35 + (rShoreNoise - 0.5) * 1.1, wpR.y)) * smoothstep(0.46, 0.72, rShoreNoise);
             float rOutcrop = smoothstep(0.52, 0.72, tFbm3(wpR.xz * 0.036 * rScale + vec2(21.0, 5.0))) * smoothstep(2.0, 7.5, wpR.y);
             float rCoastalRock = (1.0 - smoothstep(0.4, 3.8 + (rShoreNoise - 0.5) * 2.2, wpR.y)) * smoothstep(-0.35, 0.15, wpR.y) * (1.0 - rCoveSand * 0.85);
             float rRockMask = clamp(max(smoothstep(0.065, 0.19, rSlope), max(rOutcrop * 0.90, rCoastalRock * 0.90)), 0.0, 1.0);

             float rPeb = tPebbleField(wpR.xz, 1.45 * rScale).x * smoothstep(0.035, 0.14, rSlope);
             float rBase = mix(mix(0.88, 0.97, rSoil), mix(0.80, 0.92, rGrass), rGrassMask * 0.78);
             rBase = mix(rBase, 0.58, rPeb * 0.72);
             rBase = mix(rBase, mix(0.68, 0.88, rSand), rCoveSand * 0.88);
             float rMicro = (tNoise(wpR.xz * 2.4 + vec2(13.7, -5.3)) - 0.5) * 0.08 * clamp(uSurfaceDetail, 0.3, 1.8);
             float rFinal = clamp(mix(rBase, mix(0.54, 0.84, rRock), rRockMask) + rMicro, 0.42, 0.98);

             // Wet coastal swash & spray specular sheen (0.18-0.35 roughness)
             float wetShore = 1.0 - smoothstep(-0.15, 0.95 + (rShoreNoise - 0.5) * 0.35, wpR.y);
             roughnessFactor = mix(rFinal, mix(0.18, 0.35, rRock), wetShore);
           }`
        );
    };

    mat.customProgramCacheKey = () => `iasos-terrain-v8b-pbr-${qualityPreset}`;
    const all: THREE.Texture[] = [
      grass.map, grass.normalMap, grass.roughnessMap,
      soil.map, soil.normalMap, soil.roughnessMap,
      sand.map, sand.normalMap, sand.roughnessMap,
      rock.map, rock.normalMap, rock.roughnessMap,
    ];
    return { material: mat, textures: all };
  }, [qualityPreset]);

  useEffect(
    () => () => {
      textures.forEach((t) => t.dispose());
      material.dispose();
    },
    [material, textures]
  );

  return material;
}
