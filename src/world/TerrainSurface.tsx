import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { GLSL_LAYERED_NOISE, GLSL_SEEDED_TWO_SCALE_NOISE } from './seededNoise.ts';
import { GLSL_MEDITERRANEAN_BUSH } from './mediterraneanBushTexture.ts';
import { createMaquisFieldBaker } from './maquisFieldBake.ts';
import { buildWallFootMaskTexture } from './terrainDistribution.ts';
import { getTerrainMaquisAtlas, getTerrainScreeAtlas } from './terrainDetailAtlas.ts';
import { GLSL_RNM_NORMAL_BLENDING } from './normalMapping.ts';
import {
  bindAtmosphereUniforms,
  buildAtmoFogFragmentChunk,
  GLSL_ATMO_UNIFORMS,
} from './atmosphericFog.ts';
import {
  enhContrast,
  enhDetailBlend,
  enhDetailScale,
  enhNoiseAmp,
  enhNoiseFreq,
  enhNoiseOctaves,
  enhNoisePersist,
  enhNoiseSeed,
  enhNoiseVar,
  enhNoiseWarp,
  enhNormalIntensity,
  enhPatternScale,
  enhPatternVariation,
  enhSunDir,
  enhSurfaceDetail,
  enhWeathering,
  giEnabled,
  giIntensity,
  giSeaBounceCol,
  giSunBounceCol,
} from './proceduralMaterials.ts';
import type { QualityPreset } from '../state/useIasosStore.ts';

/**
 * Terrain material v10 (fast zero-repetition Carian karst PBR):
 *   - Eliminates polka-dot pebble Voronoi grid & 45-tap stochastic sampler.
 *   - Uses 2-scale non-orthogonal 60° rotated anti-tiling (4.3 m + 13.7 m) with smooth
 *     domain warp (±1.3 m) blended by macro noise (~2 taps per texture).
 *   - Computes biome masks ONCE in #include <color_fragment> at main() scope and shares
 *     them directly with #include <roughnessmap_fragment> and #include <normal_fragment_maps>.
 *   - Renders angular Carian karst limestone bedrock (#ccc5b5–#e2dac9) with contour strata
 *     and sharp ridged fracture crevices, warm terra rossa gullies, olive-sage garrigue &
 *     golden summer straw, cove sand, wet coastal swash sheen, and <24 m micro-grain normals.
 */
function loadSet(name: string, anisotropy: number, includeRough = true) {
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
    roughnessMap: includeRough ? prep(loader.load(`${base}_rough.jpg`), false) : null,
  };
}

/**
 * Shared world-space Mediterranean maquis distribution & fast mipmapped atlas sampler.
 * Used identically by both near (`useTriplanarTerrainMaterial`) and distant (`useDistantTerrainMaterial`)
 * terrain shaders so the `NEAR_GRID <-> DISTANT_GRID` border (`z = -360, x = -420, x = +540`) is seamless.
 */
const GLSL_WORLD_MAQUIS_DIST = /* glsl */ `
uniform sampler2D uMaquisAlbedoCov;
uniform sampler2D uMaquisNormalRough;

float wmHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float wmNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(wmHash(i), wmHash(i + vec2(1.0, 0.0)), u.x),
    mix(wmHash(i + vec2(0.0, 1.0)), wmHash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
float wmMacroDensity(vec2 wp, float seed) {
  vec2 sOff = vec2(seed * 0.017, -seed * 0.011);
  float m0 = wmNoise(wp * 0.0085 + sOff);
  float m1 = wmNoise(wp * 0.023 + vec2(11.3, -6.7) - sOff * 0.7);
  return clamp(m0 * 0.56 + m1 * 0.44, 0.0, 1.0);
}
float wmClearingMask(vec2 wp, float elev, float slope, float seed) {
  vec2 sOff = vec2(seed * 0.013 + 4.1, seed * 0.009 - 7.3);
  float cn = wmNoise(wp * 0.0088 + sOff);
  float flatPlain = 1.0 - smoothstep(0.05, 0.14, slope);
  float coastalBand = smoothstep(1.2, 3.0, elev) * (1.0 - smoothstep(10.0, 20.0, elev));
  return smoothstep(0.56, 0.80, cn) * flatPlain * coastalBand;
}
float wmCoastalElevMask(float elev, float shoreNoise) {
  return smoothstep(0.65, 1.95, elev + (shoreNoise - 0.5) * 0.35) * (1.0 - 0.28 * smoothstep(48.0, 85.0, elev));
}
float wmSlopeMask(float slope) {
  return 1.0 - smoothstep(0.28, 0.48, slope);
}
// Zero-repetition dual coprime-scale non-orthogonal rotated + smoothly warped mipmapped sampler
// (4 hardware-mipmapped taps in uniform control flow, 0 extra sampler units, identical near & distant)
void wmSampleAtlasFast(
  vec2 wp,
  float scale,
  out vec3 outAlb,
  out float outCov,
  out vec2 outNormXY,
  out float outRough,
  out float outAO
) {
  // Low-frequency world-space domain warp (wavelength ~55–70 m, tiny derivative -> clean mipmaps)
  vec2 warpA = (vec2(wmNoise(wp * 0.018 + vec2(1.7, 9.2)), wmNoise(wp * 0.018 + vec2(8.3, 2.8))) - 0.5) * 7.5;
  vec2 warpB = (vec2(wmNoise(wp * 0.014 + vec2(-6.1, 4.4)), wmNoise(wp * 0.014 + vec2(3.9, -7.8))) - 0.5) * 9.5;

  // Layer A: 29 m primary tile + gentle warp
  vec2 uvA = ((wp + warpA) / 29.0) * scale;
  // Layer B: coprime 47 m tile rotated 57° (cos=0.5446390, sin=0.8386706) + offset + warp
  vec2 pB = wp + warpB;
  vec2 rotB = vec2(pB.x * 0.5446390 - pB.y * 0.8386706, pB.x * 0.8386706 + pB.y * 0.5446390);
  vec2 uvB = (rotB / 47.0) * scale + vec2(0.37, 0.61);

  vec4 acA = texture2D(uMaquisAlbedoCov, uvA);
  vec4 acB = texture2D(uMaquisAlbedoCov, uvB);
  vec4 nrA = texture2D(uMaquisNormalRough, uvA);
  vec4 nrB = texture2D(uMaquisNormalRough, uvB);

  // World-space macro layer selector + two-scale silhouette carving so NO two clusters repeat in shape
  float layerW = smoothstep(0.18, 0.82, wmNoise(wp * 0.021 + vec2(7.3, -5.1)));
  float clumpLo = wmNoise(wp * 0.027 + vec2(-3.7, 8.9));
  float clumpHi = wmNoise(wp * 0.068 + vec2(12.1, 2.3));
  float clumpMod = clumpLo * 0.58 + clumpHi * 0.42;

  // Dominant-layer blend prevents ghosting while mixing 29 m and 47 m natural thicket scales
  float cA = acA.a * mix(1.05, 0.25, layerW);
  float cB = acB.a * mix(0.25, 1.05, layerW);
  float pickB = smoothstep(-0.22, 0.22, cB - cA);
  float mergedCov = clamp(max(cA, cB) + min(cA, cB) * 0.22, 0.0, 1.0);

  float edgeShift = (clumpMod - 0.5) * 0.52;
  outCov = smoothstep(0.14 + edgeShift * 0.35, 0.82 + edgeShift * 0.20, mergedCov + edgeShift * 0.34);

  // Counter-rotate Layer B tangent normal by -57°
  vec2 nA = nrA.rg * 2.0 - 1.0;
  vec2 nBr = nrB.rg * 2.0 - 1.0;
  vec2 nB = vec2(nBr.x * 0.5446390 + nBr.y * 0.8386706, -nBr.x * 0.8386706 + nBr.y * 0.5446390);
  outNormXY = mix(nA, nB, pickB);

  // Organic botanical tint shift (silvery sage vs olive vs warm dry phrygana)
  vec3 tintVar = mix(vec3(0.88, 0.94, 0.88), vec3(1.12, 1.04, 0.86), wmNoise(wp * 0.041 + vec2(-9.4, 5.7)));
  outAlb = mix(acA.rgb, acB.rgb, pickB) * tintVar;
  outRough = mix(nrA.b, nrB.b, pickB);
  outAO = mix(nrA.a, nrB.a, pickB);
}
`;

export function useTriplanarTerrainMaterial(
  qualityPreset: QualityPreset = 'balanced',
  showVegetation = true
): THREE.MeshStandardMaterial {
  const gl = useThree((s) => s.gl);
  const isHigh = qualityPreset === 'high';
  const { material, textures, baker } = useMemo(() => {
    const aniso = qualityPreset === 'low' ? 2 : qualityPreset === 'high' ? 8 : 4;
    const [fadeStart, fadeEnd] =
      qualityPreset === 'low' ? [22, 68] : qualityPreset === 'high' ? [75, 235] : [24, 68];
    const [photoStart, photoEnd] =
      qualityPreset === 'low' ? [20, 62] : qualityPreset === 'high' ? [42, 135] : [24, 68];
    const grass = loadSet('Ground037', aniso, false);
    const soil = loadSet('Ground109', aniso, false);
    const rock = loadSet('Rock051', aniso, false);
    const screeAtlas = getTerrainScreeAtlas(enhNoiseSeed.value, aniso);
    const maquisAtlas = getTerrainMaquisAtlas(enhNoiseSeed.value, aniso);
    const uTime = { value: 0 };
    const protoOnlyVal =
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('terrainProto') === '1'
        ? 1.0
        : 0.0;

    // One-time GPU bake of all 4 terrain distribution channels (R=scrub, G=scree, B=gravelEarth, A=siteClear)
    const bakeSize = qualityPreset === 'low' ? 512 : qualityPreset === 'high' ? 2048 : 1024;
    const baker = createMaquisFieldBaker(gl, bakeSize);
    baker.bake(enhNoiseSeed.value);
    const wallFootTex = buildWallFootMaskTexture(1024);
    const mbFieldU = { value: baker.texture };
    const mbRectU = { value: baker.rect };
    const mbOnU = { value: showVegetation ? 1 : 0 };
    const protoOnlyU = { value: protoOnlyVal };

    const mat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 1.0,
      metalness: 0.0,
      envMapIntensity: 0.56,
    });
    mat.userData.uTime = uTime;
    mat.userData.uMbOn = mbOnU;

    mat.onBeforeCompile = (shader) => {
      bindAtmosphereUniforms(shader);
      shader.uniforms.uCausticTime = uTime;
      shader.uniforms.uEnhSunDir = enhSunDir;
      shader.uniforms.uPatternScale = enhPatternScale;
      shader.uniforms.uPatternVariation = enhPatternVariation;
      shader.uniforms.uNoiseSeed = enhNoiseSeed;
      shader.uniforms.uNoiseFreq = enhNoiseFreq;
      shader.uniforms.uNoiseAmp = enhNoiseAmp;
      shader.uniforms.uNoiseOctaves = enhNoiseOctaves;
      shader.uniforms.uNoisePersist = enhNoisePersist;
      shader.uniforms.uNoiseWarp = enhNoiseWarp;
      shader.uniforms.uNoiseVar = enhNoiseVar;
      shader.uniforms.uContrast = enhContrast;
      shader.uniforms.uSurfaceDetail = enhSurfaceDetail;
      shader.uniforms.uWeathering = enhWeathering;
      shader.uniforms.uNormalIntensity = enhNormalIntensity;
      shader.uniforms.uDetailScale = enhDetailScale;
      shader.uniforms.uDetailBlend = enhDetailBlend;
      shader.uniforms.uGiEnabled = giEnabled;
      shader.uniforms.uGiIntensity = giIntensity;
      shader.uniforms.uGiSunBounceCol = giSunBounceCol;
      shader.uniforms.uGiSeaBounceCol = giSeaBounceCol;
      shader.uniforms.uGrassMap = { value: grass.map };
      shader.uniforms.uGrassNormal = { value: grass.normalMap };
      shader.uniforms.uSoilMap = { value: soil.map };
      shader.uniforms.uSoilNormal = { value: soil.normalMap };
      shader.uniforms.uRockMap = { value: rock.map };
      shader.uniforms.uRockNormal = { value: rock.normalMap };
      shader.uniforms.uScreeAlbedoAO = { value: screeAtlas.albedoAO };
      shader.uniforms.uScreeNormalRough = { value: screeAtlas.normalRough };
      shader.uniforms.uMaquisAlbedoCov = { value: maquisAtlas.albedoCov };
      shader.uniforms.uMaquisNormalRough = { value: maquisAtlas.normalRough };
      shader.uniforms.uProtoOnly = protoOnlyU;
      shader.uniforms.uMbField = mbFieldU;
      shader.uniforms.uWallFootTex = { value: wallFootTex };
      shader.uniforms.uMbRect = mbRectU;
      shader.uniforms.uMbOn = mbOnU;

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
           uniform vec3 uEnhSunDir;
           uniform sampler2D uMbField;
           uniform sampler2D uWallFootTex;
           uniform vec4 uMbRect;
           uniform float uMbOn;
           uniform float uPatternScale;
           uniform float uPatternVariation;
           uniform float uNoiseSeed;
           uniform float uContrast;
           uniform float uSurfaceDetail;
           uniform float uWeathering;
           uniform float uNormalIntensity;
           uniform float uDetailScale;
           uniform float uDetailBlend;
           uniform float uGiEnabled;
           uniform float uGiIntensity;
           uniform vec3 uGiSunBounceCol;
           uniform vec3 uGiSeaBounceCol;
           ${GLSL_ATMO_UNIFORMS}
           uniform sampler2D uGrassMap;
           uniform sampler2D uGrassNormal;
           uniform sampler2D uSoilMap;
           uniform sampler2D uSoilNormal;
           uniform sampler2D uRockMap;
           uniform sampler2D uRockNormal;
           uniform sampler2D uScreeAlbedoAO;
           uniform sampler2D uScreeNormalRough;
           uniform float uProtoOnly;
           varying vec3 vTerrainWorldPos;
           varying vec3 vTerrainWorldNormal;
           ${GLSL_SEEDED_TWO_SCALE_NOISE}
           ${GLSL_LAYERED_NOISE}
           ${GLSL_MEDITERRANEAN_BUSH}
           ${GLSL_WORLD_MAQUIS_DIST}
           ${GLSL_RNM_NORMAL_BLENDING}

           float tHash(vec2 p) {
             vec3 p3 = fract(vec3(p.xyx) * 0.1031);
             p3 += dot(p3, p3.yzx + 33.33);
             return fract((p3.x + p3.y) * p3.z);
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
           // Non-orthogonal 60° rotation between texture scales breaks repetition with just 2 taps
           vec2 tRot60(vec2 p) {
             return vec2(0.5 * p.x - 0.8660254 * p.y, 0.8660254 * p.x + 0.5 * p.y);
           }
           vec4 texAntiTile(sampler2D tex, vec2 uvA, vec2 uvB, float blend) {
             return mix(texture2D(tex, uvA), texture2D(tex, uvB), blend);
           }
           // Blend three overlapping rotated patches. Adjacent triangles share offsets
           // and angles on their common edge; textureGrad excludes random UV jumps.
           struct GroundPatch {
             vec2 a; vec2 b; vec2 c;
             vec3 angles;
             vec2 dx; vec2 dy;
             vec3 weights;
           };
           mat2 gpRot(float ang) {
             float c = cos(ang);
             float s = sin(ang);
             return mat2(c, s, -s, c);
           }
           vec2 groundOffset(vec2 id) {
             return vec2(tHash(id), tHash(id+vec2(17.3,61.7)));
           }
           float groundAngle(vec2 id) {
             return tHash(id+vec2(41.1,93.7)) * 6.2831853;
           }
           GroundPatch groundPatch(vec2 uv) {
             vec2 p = vec2(uv.x-0.57735027*uv.y, 1.15470054*uv.y)*0.62;
             vec2 id = floor(p);
             vec2 f = fract(p);
             bool upper = f.x+f.y > 1.0;
             vec2 idA = id+(upper ? 1.0 : 0.0);
             vec2 idB = id+vec2(1,0);
             vec2 idC = id+vec2(0,1);
             vec2 b = upper ? 1.0-f.yx : f;
             vec3 w = vec3(max(0.0,1.0-b.x-b.y), b);
             w = w * w * w;
             return GroundPatch(
               groundOffset(idA), groundOffset(idB), groundOffset(idC),
               vec3(groundAngle(idA), groundAngle(idB), groundAngle(idC)),
               dFdx(uv), dFdy(uv), w/(w.x+w.y+w.z));
           }
           vec4 groundSample(sampler2D tex, vec2 uv, GroundPatch g) {
             vec4 sum = vec4(0.0);
             float wSum = 0.0;
             if (g.weights.x > 0.02) {
               mat2 rA = gpRot(g.angles.x);
               sum += textureGrad(tex, rA*uv+g.a, rA*g.dx, rA*g.dy)*g.weights.x;
               wSum += g.weights.x;
             }
             if (g.weights.y > 0.02) {
               mat2 rB = gpRot(g.angles.y);
               sum += textureGrad(tex, rB*uv+g.b, rB*g.dx, rB*g.dy)*g.weights.y;
               wSum += g.weights.y;
             }
             if (g.weights.z > 0.02) {
               mat2 rC = gpRot(g.angles.z);
               sum += textureGrad(tex, rC*uv+g.c, rC*g.dx, rC*g.dy)*g.weights.z;
               wSum += g.weights.z;
             }
             return wSum > 0.0 ? sum / wSum : vec4(0.5);
           }
           vec3 groundSampleNormal(sampler2D tex, vec2 uv, GroundPatch g) {
             vec3 sum = vec3(0.0);
             if (g.weights.x > 0.02) {
               mat2 rA = gpRot(g.angles.x);
               vec3 nA = textureGrad(tex, rA*uv+g.a, rA*g.dx, rA*g.dy).xyz * 2.0 - 1.0;
               nA.xy = gpRot(-g.angles.x) * nA.xy;
               sum += nA * g.weights.x;
             }
             if (g.weights.y > 0.02) {
               mat2 rB = gpRot(g.angles.y);
               vec3 nB = textureGrad(tex, rB*uv+g.b, rB*g.dx, rB*g.dy).xyz * 2.0 - 1.0;
               nB.xy = gpRot(-g.angles.y) * nB.xy;
               sum += nB * g.weights.y;
             }
             if (g.weights.z > 0.02) {
               mat2 rC = gpRot(g.angles.z);
               vec3 nC = textureGrad(tex, rC*uv+g.c, rC*g.dx, rC*g.dy).xyz * 2.0 - 1.0;
               nC.xy = gpRot(-g.angles.z) * nC.xy;
               sum += nC * g.weights.z;
             }
             return dot(sum, sum) > 1e-6 ? normalize(sum) : vec3(0.0, 0.0, 1.0);
           }`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           // Shared biome masks & UVs declared at main() scope for reuse in roughness & normal stages
           vec3 _tWp = vTerrainWorldPos;
           vec3 _tWn = normalize(vTerrainWorldNormal);
           vec3 _tStoneWorldN = _tWn;
           float _tElev = _tWp.y;
           float _tSlope = 1.0 - clamp(_tWn.y, 0.0, 1.0);

           float _tScale = max(0.35, uPatternScale);
           float _tVar = clamp(uPatternVariation, 0.0, 4.5);
           float _tWeather = clamp(uWeathering, 0.0, 4.8);
           float _tContrast = clamp(uContrast, 0.5, 4.8);
           float _tDetail = clamp(uSurfaceDetail, 0.3, 5.4);
           float _tNFreq = max(0.4, uNoiseFreq);
           float _tNAmp = clamp(uNoiseAmp, 0.0, 5.4);
           float _tWeff = 1.0 - exp(-_tWeather * 0.62);
           float _tCeff = mix(0.72, 1.35, 1.0 - exp(-max(0.0, _tContrast - 0.35) * 0.62));
           float _tAmpEff = mix(0.25, 1.35, 1.0 - exp(-_tNAmp * 0.55));
           float _tDetEff = mix(0.45, 1.45, 1.0 - exp(-_tDetail * 0.52));
           float _tNPers = clamp(uNoisePersist, 0.25, 0.95);
           float _tNWarp = clamp(uNoiseWarp, 0.0, 6.0);
           float _tNVar = clamp(uNoiseVar, 0.0, 4.8);
           float _tCamDist = length(cameraPosition - _tWp);
           // Distance-aware octave LOD eliminates distant aliasing & keeps FPS high
           int _tLodOct = ${isHigh
             ? '_tCamDist > 140.0 ? min(2, int(uNoiseOctaves + 0.5)) : (_tCamDist > 55.0 ? min(3, int(uNoiseOctaves + 0.5)) : int(uNoiseOctaves + 0.5))'
             : '_tCamDist > 90.0 ? 1 : (_tCamDist > 30.0 ? min(2, int(uNoiseOctaves + 0.5)) : min(3, int(uNoiseOctaves + 0.5)))'};

           // Macro (30–140 m): geological biome zones & moisture drainage basins
           ${isHigh ? `
           vec2 _tMacroCoord = lnDomainWarp(_tWp.xz * 0.011 * _tScale * _tNFreq, uNoiseSeed, 0.72 * _tNWarp);
           float _tTwo = lnFbm(_tMacroCoord, uNoiseSeed, _tLodOct, _tNPers);
           float _tMacro = mix(0.5, _tTwo, clamp(_tVar * _tNVar, 0.0, 1.5));
           float _tMoisture = smoothstep(0.34, 0.78, lnFbm(_tWp.xz * 0.014 * _tNFreq + vec2(-17.4, 9.2), uNoiseSeed + 57.0, min(2, _tLodOct), _tNPers));
           float _tMid = lnFbm(_tWp.xz * 0.028 * _tScale * _tNFreq + vec2(11.3, 4.7), uNoiseSeed + 23.0, _tLodOct, _tNPers);
           float _tRidge = lnRidged(_tWp.xz * 0.032 * _tScale * _tNFreq + vec2(_tMacro * 1.4, -_tMid * 1.1), uNoiseSeed + 41.0, min(3, _tLodOct), _tNPers);
           vec2 _tWarp = (vec2(
             tFbmLow(_tWp.xz * 0.024 * _tScale * _tNFreq + vec2(2.3, -4.1)),
             tFbmLow(_tWp.xz * 0.024 * _tScale * _tNFreq + vec2(8.7, 3.3))
           ) - 0.5) * 2.6 * _tVar * _tNWarp;
           ` : `
           float _tMacroRaw = tFbmLow(_tWp.xz * 0.011 * _tScale * _tNFreq + vec2(uNoiseSeed * 0.013, -uNoiseSeed * 0.009));
           float _tMacro = mix(0.5, _tMacroRaw, clamp(_tVar * _tNVar, 0.0, 1.5));
           float _tMid = tFbmLow(_tWp.xz * 0.028 * _tScale * _tNFreq + vec2(11.3, 4.7));
           float _tMoisture = smoothstep(0.34, 0.78, _tMacroRaw * 0.65 + (1.0 - _tMid) * 0.35);
           float _tRidge = mix(_tMid, 1.0 - abs(_tMid * 2.0 - 1.0), 0.28);
           vec2 _tWarp = (vec2(_tMid, _tMacroRaw) - 0.5) * 2.2 * _tVar * min(_tNWarp, 1.5);
           `}
           vec2 _tP = _tWp.xz + _tWarp;
           float _tBlend = smoothstep(0.28, 0.72, _tMid);
           // Close-range cellular Voronoi limestone slab fracture mask
           float _tVoroCrack = 0.0;
           if (_tCamDist < ${isHigh ? '85.0' : '35.0'} && _tSlope > 0.06) {
             vec2 _tv = lnVoronoi(_tP * 0.24 * _tScale * _tNFreq, uNoiseSeed + 193.0);
             _tVoroCrack = (1.0 - smoothstep(0.02, 0.14, _tv.x)) * (1.0 - smoothstep(${isHigh ? '48.0, 85.0' : '18.0, 35.0'}, _tCamDist));
           }

           // Photo detail smoothly fades to non-periodic procedural biomes at mid/far distances
           float _tPhotoFade = 1.0 - smoothstep(${photoStart.toFixed(1)}, ${photoEnd.toFixed(1)}, _tCamDist);

           // Fast 2-scale non-orthogonal 60° rotated anti-tiling UVs (4.3 m primary, 13.7 m secondary)
           vec2 _tUvA = (_tP / 4.3) * _tScale;
           vec2 _tUvB = (tRot60(_tP) / 13.7) * _tScale + vec2(0.37, 0.61);

           vec2 _tGroundWarp = ${isHigh
             ? '0.18 * (vec2(tFbmLow(_tP * 0.11), tFbmLow(_tP * 0.11 + vec2(8.3, -4.1))) - 0.5)'
             : '0.14 * (vec2(_tMid, _tMacroRaw) - 0.5)'};
           vec2 soilUV = (_tP / 6.2) * _tScale + _tGroundWarp;
           vec2 grassUV = tRot60(_tP / 7.9) * _tScale + vec2(0.19, 0.43) + _tGroundWarp * 0.85;
           vec2 rockUV = tRot60(_tP / 7.1) * _tScale + vec2(0.51, 0.17) + _tGroundWarp * 0.7;
           ${isHigh ? `
           GroundPatch soilPatch = groundPatch(soilUV);
           GroundPatch grassPatch = groundPatch(grassUV);
           GroundPatch rockPatch = groundPatch(rockUV);
           ` : ''}
           vec3 _tSoilTex = vec3(0.5);
           vec3 _tGrassTex = vec3(0.5);
           vec3 _tRockTex = vec3(0.5);
           if (_tPhotoFade > 0.01) {
             ${isHigh ? `
             _tSoilTex = mix(vec3(0.5), groundSample(uSoilMap, soilUV, soilPatch).rgb, _tPhotoFade);
             _tGrassTex = mix(vec3(0.5), groundSample(uGrassMap, grassUV, grassPatch).rgb, _tPhotoFade);
             _tRockTex = mix(vec3(0.5), groundSample(uRockMap, rockUV, rockPatch).rgb, _tPhotoFade);
             ` : `
             _tSoilTex = mix(vec3(0.5), texture2D(uSoilMap, soilUV).rgb, _tPhotoFade);
             if (_tElev > 1.0 && _tSlope < 0.48) {
               _tGrassTex = mix(vec3(0.5), texture2D(uGrassMap, grassUV).rgb, _tPhotoFade);
             }
             if (_tSlope > 0.04 || _tElev > 20.0 || _tElev < 2.5) {
               _tRockTex = mix(vec3(0.5), texture2D(uRockMap, rockUV).rgb, _tPhotoFade);
             }
             `}
             if (_tSlope > 0.24) {
               vec2 _tSideUv = (abs(_tWn.x) > abs(_tWn.z) ? _tWp.zy : _tWp.xy) / 5.4 * _tScale + _tWarp * 0.12;
               vec3 _tSideRock = texture2D(uRockMap, _tSideUv).rgb;
               _tRockTex = mix(_tRockTex, mix(vec3(0.5), _tSideRock, _tPhotoFade), smoothstep(0.24, 0.50, _tSlope));
             }
           }
           vec3 _tSandTex = _tSoilTex;
           float _tStrata = sin(_tElev * 0.62 + _tMacro * 3.8 + _tRidge * 2.4) * 0.5 + 0.5;
           float _tCrack = ${isHigh
             ? 'clamp(pow(clamp(tRidged2(_tP * 0.17 * _tScale * _tNFreq) - 0.60, 0.0, 1.0) * 2.5, 1.9) * _tAmpEff + _tVoroCrack * 0.45 * _tAmpEff, 0.0, 1.0)'
             : 'clamp((_tCamDist < 65.0 ? pow(clamp(tRidged2(_tP * 0.17 * _tScale * _tNFreq) - 0.60, 0.0, 1.0) * 2.5, 1.9) * _tAmpEff : 0.0) + _tVoroCrack * 0.45 * _tAmpEff, 0.0, 1.0)'};
           // Physically calibrated LINEAR weathered silver-grey Carian limestone (matched to Iasos photo)
           vec3 _tKarstCool = vec3(0.32, 0.32, 0.30);
           vec3 _tKarstWarm = vec3(0.44, 0.43, 0.40);
           vec3 _tRockMod = mix(vec3(0.82), vec3(1.16), _tRockTex);
           vec3 _tKarstCol = mix(_tKarstCool, _tKarstWarm, _tStrata * 0.65 + _tRidge * 0.35) * _tRockMod;
           _tKarstCol *= mix(0.88, 1.06, _tStrata * 0.55 + _tRidge * 0.45);
           _tKarstCol *= max(0.54, 1.0 - _tCrack * 0.36 * _tCeff);

           // Biome 1: Pale dusty Carian calcareous earth
           float _tChannel = ${isHigh
             ? 'smoothstep(0.32, 0.82, lnRidged(_tWp.xz * 0.020 * _tScale * _tNFreq + vec2(3.1, 8.4), uNoiseSeed + 83.0, min(3, _tLodOct), _tNPers))'
             : 'smoothstep(0.26, 0.84, _tRidge)'};
           vec3 _tSoilTexMod = mix(vec3(0.84), vec3(1.18), _tSoilTex);
           vec3 _tBuffEarth = vec3(0.42, 0.38, 0.32) * _tSoilTexMod;
           vec3 _tTerraRossa = vec3(0.33, 0.29, 0.24) * _tSoilTexMod;
           vec3 _tEarthCol = mix(_tBuffEarth, _tTerraRossa, _tChannel * 0.50 * _tVar) * mix(1.03, 0.90, _tMoisture * 0.42 * _tNVar);

           // Biome 2: Muted natural Mediterranean silver-olive & dry hill grass (matched to Iasos photo)
           float _tNorthFace = smoothstep(-0.25, 0.60, -_tWn.z) * smoothstep(0.02, 0.20, _tSlope);
           float _tWindDrift = ${isHigh
             ? 'lnDirectional(_tWp.xz * 0.020 * _tNFreq + vec2(_tMacro * 1.6, -_tMid * 1.4), uNoiseSeed + 127.0, vec2(0.86, 0.50), 1.35)'
             : 'mix(_tMacro, _tMid, 0.5)'};
           float _tGrassMask = smoothstep(0.26, 0.64, _tMacro * 0.48 + _tMid * 0.34 + _tMoisture * 0.22 + _tNorthFace * 0.18) * smoothstep(0.70, 2.1, _tElev) * (1.0 - smoothstep(0.28, 0.46, _tSlope));
           float _tGarrigueMask = smoothstep(0.30, 0.68, _tMid * 0.46 + (1.0 - _tRidge) * 0.28 + _tWindDrift * 0.26 + _tNorthFace * 0.22)
             * smoothstep(0.85, 2.4, _tElev) * (1.0 - smoothstep(0.32, 0.48, _tSlope));
           float _tMeadowTone = mix(0.84, 1.18, _tMid * 0.55 + _tMacro * 0.45);
           vec3 _tDryStraw = mix(vec3(0.175, 0.195, 0.125), _tGrassTex * vec3(0.84, 0.92, 0.64), 0.48) * _tMeadowTone;
           vec3 _tOliveSage = mix(vec3(0.130, 0.158, 0.105), _tGrassTex * vec3(0.68, 0.80, 0.56), 0.48) * _tMeadowTone;
           vec3 _tLowland = mix(_tEarthCol, _tDryStraw, _tGrassMask * 0.58);
           _tLowland = mix(_tLowland, _tOliveSage, _tGarrigueMask * 0.48);

           // Biome 3: Karst limestone outcrops, contour ribs & rocky coastal headlands
           float _tShoreNoise = snTwoScale(_tWp.xz, uNoiseSeed + 19.0, 0.022 * _tScale, 0.09 * _tScale, 0.42);
           float _tCoveSand = (1.0 - smoothstep(0.15, 1.35 + (_tShoreNoise - 0.5) * 1.1, _tElev)) * smoothstep(0.46, 0.72, _tShoreNoise);
           // Broken weathered limestone exposures on steep flanks, with soil pockets between beds.
           float _tExposure = _tMid * 0.48 + _tRidge * 0.32 + _tStrata * 0.20;
           float _tSlopeRock = smoothstep(0.045, 0.20, _tSlope + (_tExposure - 0.5) * 0.16)
                             * smoothstep(1.8, 6.0, _tElev);
           float _tOutcrop = ${isHigh
             ? 'smoothstep(0.58, 0.88, tFbm3(_tWp.xz * 0.032 * _tScale + vec2(21.0, 5.0)) * 0.65 + _tRidge * 0.35) * smoothstep(2.5, 9.0, _tElev)'
             : 'smoothstep(0.58, 0.88, _tMid * 0.65 + _tRidge * 0.35) * smoothstep(2.5, 9.0, _tElev)'};
           float _tStrataRib = smoothstep(0.68, 0.92, _tStrata) * smoothstep(0.06, 0.18, _tSlope) * smoothstep(3.0, 10.0, _tElev);
           float _tSummitKarst = smoothstep(26.0, 52.0, _tElev) * smoothstep(0.45, 0.78, _tMid + 0.12);
           float _tCoastalRock = (1.0 - smoothstep(0.3, 2.2 + (_tShoreNoise - 0.5) * 1.2, _tElev)) * smoothstep(-0.35, 0.15, _tElev) * (1.0 - _tCoveSand * 0.85);
           float _tRockMask = clamp(max(max(_tSlopeRock * 0.96, _tOutcrop * 0.54), max(max(_tStrataRib * 0.44, _tSummitKarst * 0.44), _tCoastalRock * 0.55)), 0.0, 1.0);

           // Wet-rock waterline darkening (shared with bush mask)
           float _tWetBand = 1.0 - smoothstep(-0.15, 0.95 + (_tShoreNoise - 0.5) * 0.35, _tElev);

           // Single world-space tap delivers ALL 4 baked deterministic distribution channels:
           // R=scrubBase, G=screeMask, B=gravelEarth, A=siteClear (0=streets/plazas/buildings, 1=open hills)
           vec2 _mbUv = (_tP - uMbRect.xy) * uMbRect.zw;
           float _mbInRect = smoothstep(0.0, 0.04, min(min(_mbUv.x, 1.0 - _mbUv.x), min(_mbUv.y, 1.0 - _mbUv.y)));
           float _mbEdge = uMbOn > 0.5 ? _mbInRect : 0.0;
           // Taps live at main() scope (uniform control flow) so mip derivatives stay valid
           vec4 _tDistTap = texture2D(uMbField, clamp(_mbUv, 0.004, 0.996));
           float _dScrub = _tDistTap.r;
           float _dScree = mix(0.25, _tDistTap.g, _mbInRect);
           float _dGravel = mix(0.45, _tDistTap.b, _mbInRect);
           float _dClear = mix(1.0, _tDistTap.a, _mbInRect);

           // Seamless world-space maquis atlas (shared identically with useDistantTerrainMaterial!)
           // Reuse near-terrain noise inside interior; blend to exact wmMacroDensity at border seam
           float _wmMacro = _mbInRect > 0.96
             ? clamp(_tMacro * 0.56 + _tMid * 0.44, 0.0, 1.0)
             : wmMacroDensity(_tWp.xz, uNoiseSeed);
           float _wmClear = _mbInRect > 0.96
             ? smoothstep(0.56, 0.80, _tMacro) * (1.0 - smoothstep(0.05, 0.14, _tSlope)) * smoothstep(1.2, 3.0, _tElev) * (1.0 - smoothstep(10.0, 20.0, _tElev))
             : wmClearingMask(_tWp.xz, _tElev, _tSlope, uNoiseSeed);
           float _wmElevOk = wmCoastalElevMask(_tElev, _tShoreNoise);
           float _wmSlopeOk = wmSlopeMask(_tSlope);
           vec3 _wmAlb;
           float _wmRawCov;
           vec2 _wmNormXY;
           float _wmRough;
           float _wmAO;
           wmSampleAtlasFast(_tWp.xz, 1.0, _wmAlb, _wmRawCov, _wmNormXY, _wmRough, _wmAO);
           // Continuous world-space macro density matching uMbField right across the border
           float _wmBase = clamp(0.36 + _wmMacro * 0.44 - _wmClear * 0.28, 0.0, 1.0);
           float _wmZone = smoothstep(0.20, 0.70, mix(_wmBase, _dScrub, _mbInRect));
           float _wmCov = clamp(smoothstep(0.04, 0.90, _wmRawCov) * (0.48 + 0.64 * _wmZone) * (1.0 - _wmClear * 0.65), 0.0, 1.0)
             * _wmElevOk * _wmSlopeOk * _dClear * (1.0 - _tCoveSand * 0.92) * (1.0 - _tWetBand) * (1.0 - _tRockMask * 0.82);
           float _protoMask = uProtoOnly > 0.5
             ? (smoothstep(100.0, 120.0, _tWp.x) * (1.0 - smoothstep(320.0, 340.0, _tWp.x))
              * smoothstep(130.0, 150.0, _tWp.z) * (1.0 - smoothstep(330.0, 350.0, _tWp.z)))
             : 1.0;

           // Fast zero-repetition hardware texture2D dual-scale coprime-ratio rotated sampling (4 taps total, NO warp smear or textureGrad stall!)
           // Primary 9.2 m tile (0.72–1.30 m slabs) + rotated 37° secondary 15.7 m tile for multi-scale zero-repeat variation
           vec2 _scUvA = (_tWp.xz / 9.2) * _tScale;
           vec2 _scP37 = vec2(_tWp.x * 0.7986355 - _tWp.z * 0.6018150, _tWp.x * 0.6018150 + _tWp.z * 0.7986355);
           vec2 _scUvB = (_scP37 / 15.7) * _tScale + vec2(0.37, 0.61);
           float _scMix = smoothstep(0.24, 0.76, _tMid * 0.65 + _tMacro * 0.35);

           float _scFade1 = 1.0 - smoothstep(42.0, 105.0, _tCamDist);
           float _scFade2 = 1.0 - smoothstep(85.0, 220.0, _tCamDist);
           vec4 _scAlb = mix(
             texture2D(uScreeAlbedoAO, _scUvA),
             texture2D(uScreeAlbedoAO, _scUvB),
             _scMix
           );
           vec4 _scNRA = texture2D(uScreeNormalRough, _scUvA);
           vec4 _scNRB = texture2D(uScreeNormalRough, _scUvB);
           vec2 _scNXYA = _scNRA.rg * 2.0 - 1.0;
           vec2 _scNRBr = _scNRB.rg * 2.0 - 1.0;
           // Counter-rotate secondary normal by -37°
           vec2 _scNXYB = vec2(_scNRBr.x * 0.7986355 + _scNRBr.y * 0.6018150, -_scNRBr.x * 0.6018150 + _scNRBr.y * 0.7986355);
           vec2 _scNormXY = mix(_scNXYA, _scNXYB, _scMix);
           float _scRough = mix(_scNRA.b, _scNRB.b, _scMix);
           float _scHeight = mix(_scNRA.a, _scNRB.a, _scMix);
           float _scAO = _scAlb.a;

           // Fine grit & height-based emergence of angular limestone rocks broken up by macro earth/straw patches
           float _tScreeBand = smoothstep(0.10, 0.48, _tRockMask) * (1.0 - smoothstep(0.68, 0.96, _tRockMask));
           float _scPatch = smoothstep(0.22, 0.78, _dScree * 0.65 + _tMid * 0.35);
           float _scSlopeBias = smoothstep(0.025, 0.18, _tSlope) * 0.68 + 0.08;
           float _scCov = clamp(max(_scPatch * 1.15, _scSlopeBias * (0.45 + 0.55 * _tMid)), 0.0, 1.0)
             * smoothstep(0.02, 0.22, _dClear) * (1.0 - _tCoveSand) * (1.0 - _tWetBand) * smoothstep(1.2, 3.0, _tElev);
           float _scEmerg = smoothstep(0.42 - _scCov * 0.34, 0.58 - _scCov * 0.20, _scHeight) * clamp(_scCov * 1.15, 0.0, 1.0) * (1.0 - smoothstep(0.30, 0.56, _tSlope)) * _protoMask;
           // Restrained compacted limestone gravel on unpaved elevated hillside trails (elev > 8 m);
           // civic plazas & paved lower roads (< 8 m) remain strictly cleared by _dClear
           float _hillTrailGravel = smoothstep(8.0, 14.0, _tElev) * 0.56;
           float _gravelClear = max(smoothstep(0.02, 0.22, _dClear), _hillTrailGravel);
           float _scGritBed = clamp(smoothstep(0.16, 0.72, _dGravel) * 0.80 + _scCov * 0.50 + _hillTrailGravel * 0.32, 0.0, 1.0)
             * (1.0 - _wmCov * 0.72 * (uMbOn > 0.5 ? 1.0 : 0.0))
             * _gravelClear * (1.0 - _tCoveSand) * (1.0 - _tWetBand) * _protoMask;

           // Legacy fallback grit for non-prototype regions when terrainProto=1
           float _tGrit = ${isHigh ? 'tFbmLow(_tP * 1.65 * _tScale)' : 'tNoise(_tP * 1.65 * _tScale)'};
           _tLowland = mix(_tLowland, mix(vec3(0.21, 0.18, 0.14), vec3(0.30, 0.26, 0.21), _tGrit), _tScreeBand * 0.36 * (1.0 - _protoMask));

           // Blend natural gritty calcareous soil + angular cleaved limestone rocks with strong crevice AO
           vec3 _scStoneCol = _scAlb.rgb * mix(0.38, 1.14, _scAO);
           vec3 _scDustCol = mix(_tLowland, _scStoneCol * vec3(0.86, 0.82, 0.74), 0.62 * _scGritBed * _scFade2);
           _tLowland = mix(_tLowland, _scDustCol, _scGritBed * 0.68 * _scFade2);
           // Exposed dry hillside earth & scree stay free of bright uniform bands
           float _mbPath = smoothstep(0.32, 0.78, _tMacro * 0.58 + _tMid * 0.42);
           _tLowland = mix(_tLowland, _tLowland * 1.05 + vec3(0.010, 0.008, 0.006), _mbPath * 0.20 * (1.0 - _tRockMask * 0.75) * (1.0 - _protoMask * 0.55));
           _tLowland = mix(_tLowland, _scStoneCol, clamp(_scEmerg * (0.78 + 0.22 * _scFade2), 0.0, 0.96));

           // Procedural 3-scale organic fractal Mediterranean maquis / phrygana scrub field (shared with roughness & normal stages)
           float _mbInterior = 0.0;
           float _mbMacroDens = clamp(_tMacro * 0.48 + _tMoisture * 0.24 + _tNorthFace * 0.24 + (_dScrub - 0.5) * 0.28 - _mbPath * 0.32, 0.0, 1.0);
           vec2 _mbSd = uEnhSunDir.xz;
           float _mbSl = length(_mbSd);
           vec2 _mbShUv = _mbUv + (_mbSl > 1e-4 ? (_mbSd / _mbSl) * 1.15 * uMbRect.zw : vec2(0.0));
           float _mbBk1 = texture2D(uMbField, clamp(_mbShUv, 0.004, 0.996)).r;
           float _mbBase0 = ${isHigh
             ? '_mbEdge >= 0.99 ? _dScrub : (_mbEdge <= 0.01 ? _wmBase : mix(_wmBase, _dScrub, _mbEdge))'
             : '_mbEdge >= 0.5 ? _dScrub : mix(_wmBase, _dScrub, _mbEdge * 2.0)'};
           float _mbBase1 = ${isHigh
             ? '_mbEdge >= 0.99 ? _mbBk1 : (_mbEdge <= 0.01 ? _wmBase : mix(_wmBase, _mbBk1, _mbEdge))'
             : '_mbEdge >= 0.5 ? _mbBk1 : mix(_wmBase, _mbBk1, _mbEdge * 2.0)'};
           vec2 _leafGrad = vec2(0.0);
           float _mbMask = 0.0;
           float _mbCanopyH = 0.0;
           float _mbShadow = 1.0;
           float _wmAtlasW = 0.0;
           if (uMbOn > 0.5) {
             // Smooth close-to-mid crossfade into mipmapped maquis atlas (eliminates flat tint cutoff!)
             float _wmCloseW = smoothstep(${isHigh ? '140.0, 260.0' : '38.0, 72.0'}, _tCamDist);
             float _wmSubtleBase = 0.32;
             _wmAtlasW = clamp(mix(_wmSubtleBase, 1.0, _wmCloseW), 0.0, 1.0) * (1.0 - _scEmerg * 0.55);
             float _wmGroundAO = mix(1.0, _wmAO, _wmAtlasW * _wmZone * (1.0 - _wmClear * 0.65) * _wmElevOk * _wmSlopeOk * _dClear * (1.0 - _tCoveSand) * (1.0 - _tWetBand) * (1.0 - _tRockMask * 0.72));
             _tLowland *= _wmGroundAO;
             vec3 _wmTint = mix(_wmAlb, _wmAlb * vec3(1.12, 1.04, 0.84), smoothstep(0.45, 0.88, _dGravel) * 0.28);
             _tLowland = mix(_tLowland, _wmTint, _wmCov * _wmAtlasW * 0.90);
             _mbMask = _wmCov * _wmAtlasW * 0.82;
             _mbCanopyH = _wmCov * 0.55;
           }
           if (uMbOn > 0.5 && _tCamDist < ${isHigh ? '450.0' : '72.0'} && _tRockMask < 0.92 && _tCoveSand < 0.92 && _tWetBand < 0.92 && _dClear > 0.04) {
             float _mbNearFade = 1.0 - smoothstep(${isHigh ? '260.0, 450.0' : '38.0, 72.0'}, _tCamDist);
             vec4 _mbRes = mbEvaluateField(_tP, _tElev, _tSlope, _tCamDist, _mbMacroDens, uNoiseSeed, _mbInterior, _leafGrad, _mbBase0, _mbBase1);
             float _scSuppress = 1.0 - _scEmerg * 0.72;
             float _mbNearMask = _mbRes.x * _mbNearFade * _dClear * _scSuppress * (1.0 - _tRockMask * 0.85) * (1.0 - _tCoveSand) * (1.0 - _tWetBand);
             _mbCanopyH = mix(_mbCanopyH, _mbRes.y, _mbNearFade);
             _mbShadow = mix(1.0, _mbRes.w, _mbNearFade * _dClear * (1.0 - _tRockMask * 0.65) * (1.0 - _tCoveSand));
             // Cast one-sided live sun-direction contact shadow onto scree/earth beside thickets, then blend foliage
             _tLowland *= _mbShadow;
             vec3 _dryScrubTone = mbFolCol(_mbCanopyH, _mbInterior, _mbRes.z);
             // Subtle dry Mediterranean thyme/phrygana variation on drier rocky exposures
             _dryScrubTone = mix(_dryScrubTone, _dryScrubTone * vec3(1.16, 1.06, 0.84), smoothstep(0.45, 0.85, _dGravel) * 0.35 * _protoMask);
             _tLowland = mix(_tLowland, _dryScrubTone, _mbNearMask);
             _mbMask = max(_mbMask, _mbNearMask);
           }

           // Sheltered cove sand & seabed (reuses uSoilMap tinted warm Aegean cove sand, saving 3 samplers)
           _tLowland = mix(_tLowland, _tSandTex * vec3(0.78, 0.72, 0.60), _tCoveSand * 0.80);
           _tLowland = mix(vec3(0.07, 0.20, 0.24) * (0.6 + _tSandTex * 0.9), _tLowland, smoothstep(-2.4, 0.05, _tElev));

           // Blend baked cobbles & fine gravel visibly across karst bedrock slopes too (outcrop -> scree -> earth!)
           vec3 _tKarstBlended = mix(_tKarstCol, _scStoneCol * mix(0.86, 1.08, _tStrata), clamp(_scEmerg * 0.82 + _scGritBed * 0.24, 0.0, 0.92) * _scFade2);
           vec3 _tFinalCol = mix(_tLowland, _tKarstBlended, _tRockMask);
           // Re-apply subtle baked shrub contact shading over scree-laden slopes so bushes sit naturally inside rocky ground
           _tFinalCol = mix(_tFinalCol, mix(_tFinalCol * vec3(0.95, 0.98, 0.90), vec3(0.145, 0.168, 0.108), _mbMask * 0.42), _tRockMask * _mbMask * 0.55);

           // Exposure drift, subtle lichen patina & micro mineral grit
           float _tMicroCol = ${isHigh
             ? '0.5 + mbFolds(soilUV * 9.3, uNoiseSeed+341.0).x * (1.0-smoothstep(0.06,0.26,length(fwidth(_tP))))'
             : '(_tCamDist < 38.0 ? (0.5 + mbFolds(soilUV * 9.3, uNoiseSeed+341.0).x * (1.0 - smoothstep(14.0, 38.0, _tCamDist))) : 0.5)'};
           _tFinalCol *= mix(1.03, 0.91, clamp(_tNorthFace * 0.68 * _tWeff, 0.0, 0.68)) * (1.0 + (_tMicroCol - 0.5) * 0.06 * _tDetEff);
           _tFinalCol = mix(_tFinalCol, _tFinalCol * vec3(0.91, 0.95, 0.85), clamp(_tNorthFace * 0.22 * _tWeff, 0.0, 0.22));
           _tFinalCol = mix(vec3(0.20), _tFinalCol, mix(0.90, 1.12, clamp((_tCeff - 0.72) / 0.63, 0.0, 1.0)));

           // Apply waterline darkening
           _tFinalCol *= mix(1.0, 0.56, _tWetBand);

           // R11: Multi-scale noise-warped wall-foot verge (gravel grit, soil accumulation, contact darkening & G-weighted sheltered moss)
           vec2 _wfWarp = (vec2(tNoise(_tP * 0.58 + vec2(1.7, -3.3)), tNoise(_tP * 0.58 + vec2(-4.2, 2.9))) - 0.5) * 0.0045;
           vec2 _wfSample = texture2D(uWallFootTex, clamp(_mbUv + _wfWarp, 0.004, 0.996)).rg;
           float _wfRaw = _wfSample.r * _mbInRect;
           float _wfMossBias = _wfSample.g * _mbInRect;
           float _wfElevOk = smoothstep(0.55, 1.15, _tElev) * (1.0 - _tWetBand);
           float _wfClump = smoothstep(0.14, 0.84, tNoise(_tP * 0.44 + vec2(2.3, -4.1)) * 0.55 + tNoise(_tP * 1.25 + vec2(4.7, -3.1)) * 0.45);
           float _wfGrit = tNoise(_tP * 3.8 + vec2(7.1, -5.3));
           float _wfAmt = clamp(_wfRaw * (0.48 + 0.72 * _wfClump), 0.0, 1.0) * _wfElevOk * (uMbOn > 0.5 ? 1.0 : 0.35);
           if (_wfRaw > 0.005) {
             vec3 _wfSoilCol = mix(vec3(0.24, 0.21, 0.17), vec3(0.32, 0.29, 0.24), _wfGrit);
             vec3 _wfGrassCol = mix(vec3(0.095, 0.155, 0.068), vec3(0.155, 0.195, 0.090), _wfClump);
             float _wfMossMask = clamp((_wfMossBias * 0.78 + _wfClump * 0.42) * _wfElevOk, 0.0, 0.92);
             // Contact AO darkening right at wall-to-ground seam
             _tFinalCol *= mix(1.0, 0.58, _wfRaw * _wfRaw * 0.86 * _wfElevOk);
             // Accumulate fine limestone gravel/soil skirt before blending sheltered moss & grass
             _tFinalCol = mix(_tFinalCol, _wfSoilCol, _wfRaw * (0.28 + 0.22 * _wfGrit) * _wfElevOk);
             _tFinalCol = mix(_tFinalCol, _wfGrassCol, _wfAmt * (0.48 + 0.38 * _wfMossMask));
           }

           // Animated seabed caustics
           if (_tElev < 0.08 && _tElev > -4.6) {
             float _tCA = tFbmLow(_tWp.xz * 0.32 + vec2(uCausticTime * 0.22, -uCausticTime * 0.16));
             float _tCB = tFbmLow(_tWp.xz * 0.42 - vec2(uCausticTime * 0.18, uCausticTime * 0.21));
             float _tCaust = pow(clamp(1.0 - abs(_tCA - _tCB) * 3.8, 0.0, 1.0), 3.0);
             float _tCFade = smoothstep(-4.5, -0.4, _tElev) * (1.0 - smoothstep(-0.15, 0.08, _tElev));
             _tFinalCol += vec3(0.32, 0.54, 0.50) * _tCaust * _tCFade;
           }

           diffuseColor.rgb = max(_tFinalCol, vec3(0.0));`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
           {
             // Derive dry terrain roughness variation directly from sampled albedo luminance
             // (saves 3 sampler2D slots to stay comfortably under WebGL2 16-unit hardware limit!)
             float _rSoil = 1.0 - clamp(dot(_tSoilTex, vec3(0.30, 0.59, 0.11)), 0.0, 1.0) * 0.42;
             float _rGrass = 1.0 - clamp(dot(_tGrassTex, vec3(0.30, 0.59, 0.11)), 0.0, 1.0) * 0.36;
             float _rRock = 0.85 - clamp(dot(_tRockTex, vec3(0.30, 0.59, 0.11)) - 0.35, -0.25, 0.35) * 0.45;
             float _rSand = _rSoil;
             float _rBase = mix(mix(0.90, 0.97, _rSoil), mix(0.84, 0.94, _rGrass), _tGrassMask * 0.52);
             _rBase = mix(_rBase, mix(0.92, 0.97, _scRough), _scGritBed * 0.45 * _scFade2);
             _rBase = mix(_rBase, clamp(_scRough, 0.84, 0.96), clamp(_scEmerg * 0.90, 0.0, 1.0));
             _rBase = mix(_rBase, mix(0.95, 0.80, smoothstep(0.15, 0.85, _mbCanopyH)), _mbMask);
             _rBase = mix(_rBase, _wmRough, _wmCov * _wmAtlasW * 0.75);
             _rBase = mix(_rBase, mix(0.76, 0.92, _rSand), _tCoveSand * 0.88);
             float _rMicro = (tNoise(_tP * 2.4 + vec2(13.7, -5.3)) - 0.5) * 0.045 * _tDetail * (1.0 - _scEmerg * 0.5);
             // Matte Carian limestone & dry hillside soil (kills wet-plastic crest sheen!)
             float _rRockVal = mix(0.84, 0.96, _rRock) + _tCrack * 0.05;
             float _rDry = clamp(mix(_rBase, _rRockVal, _tRockMask) + _rMicro, 0.84, 0.98);
             float _rDistMatte = smoothstep(45.0, 140.0, _tCamDist);
             float _rFinal = mix(_rDry, max(_rDry, 0.95), _rDistMatte * 0.85);
             roughnessFactor = mix(_rFinal, mix(0.18, 0.35, _tRockMask), _tWetBand);
           }`
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
           {
             float _nCamDist = length(cameraPosition - _tWp);
             float _nFade = (1.0 - smoothstep(${fadeStart.toFixed(1)}, ${fadeEnd.toFixed(1)}, _nCamDist)) * _tPhotoFade;
             if (_nFade > 0.01) {
               ${isHigh ? `
               vec3 _sn = groundSampleNormal(uSoilNormal, soilUV, soilPatch);
               vec3 _gn = _tGrassMask > 0.02 ? groundSampleNormal(uGrassNormal, grassUV, grassPatch) : vec3(0.0, 0.0, 1.0);
               vec3 _sdn = _sn;
               vec3 _rn = _tRockMask > 0.02 ? groundSampleNormal(uRockNormal, rockUV, rockPatch) : vec3(0.0, 0.0, 1.0);
               ` : `
               vec3 _sn = texture2D(uSoilNormal, soilUV).xyz * 2.0 - 1.0;
               vec3 _gn = _tGrassMask > 0.04 ? (texture2D(uGrassNormal, grassUV).xyz * 2.0 - 1.0) : vec3(0.0, 0.0, 1.0);
               vec3 _sdn = _sn;
               vec3 _rn = _tRockMask > 0.04 ? (texture2D(uRockNormal, rockUV).xyz * 2.0 - 1.0) : vec3(0.0, 0.0, 1.0);
               `}
               if (_tSlope > 0.24 && _tRockMask > 0.02) {
                 vec2 _sUv = (abs(_tWn.x) > abs(_tWn.z) ? _tWp.zy : _tWp.xy) / 5.4 * _tScale + _tWarp * 0.12;
                 vec3 _rnS = texture2D(uRockNormal, _sUv).xyz * 2.0 - 1.0;
                 _rn = normalize(mix(_rn, _rnS, smoothstep(0.24, 0.50, _tSlope)));
               }
               vec3 _tn = mix(mix(_sn, _gn, _tGrassMask * 0.76), _sdn, _tCoveSand * 0.80);
               _tn = normalize(mix(_tn, _rn, _tRockMask));
               float _nSatInt = 1.65 * (1.0 - exp(-max(0.0, uNormalIntensity) * 0.68));
               float _nSatBlend = 1.35 * (1.0 - exp(-max(0.0, uDetailBlend) * 0.62));
               float _nInt = _nSatInt * _tDetEff;
               float _distNormAtten = mix(1.0, 0.26, smoothstep(12.0, 68.0, _nCamDist));
               _tn.xy *= mix(0.70, 1.02, _tRockMask) * _nInt * _distNormAtten;
               _tn = normalize(_tn);

               // Baked angular limestone rock relief normal (zero extra noise loop, counter-rotated per hex patch!)
               float _scNormWt = max(_scEmerg * 1.0, _scGritBed * 0.52) * _scFade1 * _distNormAtten;
               if (_scNormWt > 0.02) {
                 vec3 _scN = normalize(vec3(_scNormXY * _scNormWt * 1.85 * _nSatInt, sqrt(max(0.04, 1.0 - min(0.95, dot(_scNormXY, _scNormXY))))));
                 _tn = rnmBlend(_tn, _scN);
               }

               // Gentle natural terrain micro-bumps (scaled safely so mbFolds 42× gradient NEVER flips normals black!)
               vec3 _dN = vec3(0.0, 0.0, 1.0);
               float _bumpFade = (1.0 - smoothstep(16.0, 52.0, _nCamDist)) * (1.0 - _tCoveSand) * (1.0 - _tWetBand) * smoothstep(0.02, 0.22, _dClear);
               if (_bumpFade > 0.01) {
                 vec3 _hBig = mbFolds(_tP * 0.145 + vec2(_tMid * 1.8, -_tMacro * 1.6), uNoiseSeed + 356.0);
                 vec3 _hMed = _nCamDist < 28.0
                   ? mbFolds(tRot60(_tP) * 0.36, uNoiseSeed + 192.0) * (1.0 - smoothstep(12.0, 28.0, _nCamDist))
                   : vec3(0.0);
                 _dN.xy -= (_hBig.yz * 0.022 + _hMed.yz * 0.015) * _bumpFade * _nInt;
               }
               ${isHigh ? `
               float _dScl = mix(0.65, 2.40, 1.0 - exp(-max(0.0, uDetailScale) * 0.45));
               float _dFade = nmDetailDistanceFade(_nCamDist) * _nSatBlend;
               if (_tRockMask > 0.08 && _nCamDist < 90.0) {
                 float _rEps = 0.09;
                 float _rf = 0.17 * _tScale * _dScl;
                 float _hC = tRidged2(_tP * _rf) * _tRockMask * 0.55;
                 float _hX = tRidged2((_tP + vec2(_rEps, 0.0)) * _rf) * _tRockMask * 0.55;
                 float _hZ = tRidged2((_tP + vec2(0.0, _rEps)) * _rf) * _tRockMask * 0.55;
                 _dN.xy += vec2(_hC - _hX, _hC - _hZ) * 1.85 * _nSatBlend * _nSatInt;
               }
               if (_dFade > 0.01) {
                 float gritScale = 15.2 * _dScl;
                 float pixelSize = gritScale * max(length(soilPatch.dx),length(soilPatch.dy));
                 vec2 grit = mbFolds(soilUV * gritScale, uNoiseSeed+487.0).yz;
                 _dN.xy -= grit * 0.019 * _dFade * (1.0-smoothstep(0.12,0.42,pixelSize));
               }` : ''}
               _tn = rnmBlend(_tn, normalize(_dN));

               if (_mbMask > 0.02 && _nCamDist < 155.0) {
                 _leafGrad *= 1.0 - smoothstep(40.0, 155.0, _nCamDist);
                 vec3 _mbN = normalize(vec3(_leafGrad * _mbMask * (0.35 + 0.65 * _mbInterior) * _nSatInt, 1.0));
                 _tn = rnmBlend(_tn, _mbN);
               }

               vec3 _wUp = abs(_tWn.x) < 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 0.0, 1.0);
               vec3 _wT = normalize(_wUp - _tWn * dot(_wUp, _tWn));
               vec3 _wB = normalize(cross(_tWn, _wT));
               vec3 _wPert = normalize(_wT * _tn.x + _wB * _tn.y + _tWn * _tn.z);
               _tStoneWorldN = _wPert;
               normal = normalize(mix(normal, normalize(mat3(viewMatrix) * _wPert), _nFade));
             }
             // Hardware-mipmapped medium/distant maquis cluster normal relief (12..240 m, zero extra noise loop!)
             float _wmNFade = smoothstep(10.0, 28.0, _nCamDist) * (1.0 - smoothstep(130.0, 240.0, _nCamDist)) * _wmCov * (uMbOn > 0.5 ? 1.0 : 0.0);
             if (_wmNFade > 0.015) {
               vec3 _wmUp = abs(_tWn.x) < 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 0.0, 1.0);
               vec3 _wmT = normalize(_wmUp - _tWn * dot(_wmUp, _tWn));
               vec3 _wmB = normalize(cross(_tWn, _wmT));
               vec3 _wmTanN = normalize(vec3(_wmNormXY * 1.15 * _wmNFade, 1.0));
               vec3 _wmPert = normalize(_wmT * _wmTanN.x + _wmB * _wmTanN.y + _tWn * _wmTanN.z);
               normal = normalize(mix(normal, normalize(mat3(viewMatrix) * _wmPert), _wmNFade * 0.82));
             }
             // Subtle patchy micro-bump relief along wall-foot grass/earth verge so low sunlight reads irregularities
             float _wfNFade = _wfRaw * (1.0 - smoothstep(28.0, 95.0, _nCamDist)) * _wfElevOk;
             if (_wfNFade > 0.02) {
               float _wfH0 = tNoise(_tP * 0.85 + vec2(3.1, -2.7));
               float _wfDx = tNoise((_tP + vec2(0.18, 0.0)) * 0.85 + vec2(3.1, -2.7)) - _wfH0;
               float _wfDz = tNoise((_tP + vec2(0.0, 0.18)) * 0.85 + vec2(3.1, -2.7)) - _wfH0;
               vec3 _wfPert = normalize(_tWn + vec3(_wfDx, 0.0, _wfDz) * (1.65 * _wfNFade));
               normal = normalize(mix(normal, normalize(mat3(viewMatrix) * _wfPert), 0.55 * _wfNFade));
             }
           }`
        )
        .replace(
          '#include <lights_fragment_begin>',
          `{
             vec3 _tSaaDx = dFdx(normal);
             vec3 _tSaaDy = dFdy(normal);
             float _tSaaVar = clamp(max(dot(_tSaaDx, _tSaaDx), dot(_tSaaDy, _tSaaDy)), 0.0, 0.35);
             float _tSaaDist = smoothstep(18.0, 110.0, length(cameraPosition - _tWp));
             roughnessFactor = clamp(sqrt(roughnessFactor * roughnessFactor + _tSaaVar * 0.34) + _tSaaDist * 0.14 * (1.0 - _tWetBand), 0.18, 0.98);
           }
           #include <lights_fragment_begin>`
        )
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
           {
             // Strong 3D relief even inside cast shadows: baked crevice AO + sky-facet visibility + cool zenith crown bounce
             float _scShadeW = clamp(_scEmerg * 0.95 + _scGritBed * 0.32, 0.0, 1.0) * _scFade1;
             if (_scShadeW > 0.01) {
               float _skyFacet = clamp(dot(_tStoneWorldN, normalize(vec3(0.26, 0.93, -0.25))) * 0.54 + 0.56, 0.40, 1.26);
               reflectedLight.indirectDiffuse *= mix(1.0, mix(0.36, 1.14, _scAO) * _skyFacet, _scShadeW);
               reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.065, 0.080, 0.098) * smoothstep(0.42, 0.92, _scHeight) * _scShadeW * max(0.0, _tStoneWorldN.y - 0.52);
             }
             float _tSlopeShade = clamp(1.0 - max(_tWn.y, 0.0), 0.0, 1.0);
             float _tSeaMix = (1.0 - smoothstep(0.5, 11.0, _tElev)) * smoothstep(-0.4, 0.8, _tElev);
             vec3 _tBounce = uGiSunBounceCol * (_tSlopeShade * 0.14 + 0.04) + uGiSeaBounceCol * (_tSeaMix * 0.18);
             reflectedLight.indirectDiffuse += diffuseColor.rgb * _tBounce * uGiIntensity * uGiEnabled;
           }`
        )
        .replace('#include <fog_fragment>', buildAtmoFogFragmentChunk('vTerrainWorldPos'));
    };

    mat.customProgramCacheKey = () => `iasos-terrain-v34-mainland-maquis-fast-${qualityPreset}`;
    const all: THREE.Texture[] = [
      grass.map, grass.normalMap,
      soil.map, soil.normalMap,
      rock.map, rock.normalMap,
    ];
    return { material: mat, textures: all, baker };
  }, [qualityPreset, gl]);

  // Sync maquis terrain overlay toggle live without rebuilding shaders or re-baking textures
  useEffect(() => {
    if (material.userData.uMbOn) {
      material.userData.uMbOn.value = showVegetation ? 1 : 0;
    }
  }, [material, showVegetation]);

  // Re-bake the maquis density only if the user changes the procedural noise seed
  useFrame(() => {
    if (baker.seed !== enhNoiseSeed.value) baker.bake(enhNoiseSeed.value);
  });

  useEffect(
    () => () => {
      textures.forEach((t) => t.dispose());
      baker.dispose();
      material.dispose();
    },
    [material, textures, baker]
  );

  return material;
}

/**
 * Distant mainland terrain material seamlessly matching `useTriplanarTerrainMaterial`:
 * shares the exact cached `getTerrainMaquisAtlas` + `GLSL_WORLD_MAQUIS_DIST` helper,
 * coastal elevation gradient (0.65–1.95 m), organic fallow clearings, Bakdakhin Tomb
 * archaeological clearance, roughness modulation, and distance-attenuated mipmapped
 * shrub canopy normals (0 extra CPU bake, 2 hardware-mipmapped taps/px).
 */
export function useDistantTerrainMaterial(
  qualityPreset: QualityPreset = 'balanced',
  showVegetation = true
): THREE.MeshStandardMaterial {
  const mat = useMemo(() => {
    const aniso = qualityPreset === 'low' ? 2 : qualityPreset === 'high' ? 8 : 4;
    const maquisAtlas = getTerrainMaquisAtlas(enhNoiseSeed.value, aniso);
    const mbOnU = { value: showVegetation ? 1 : 0 };
    const m = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 1.0,
      metalness: 0.0,
      envMapIntensity: 0.44,
    });
    m.userData.uMbOn = mbOnU;
    m.onBeforeCompile = (shader) => {
      bindAtmosphereUniforms(shader);
      shader.uniforms.uGiEnabled = giEnabled;
      shader.uniforms.uGiIntensity = giIntensity;
      shader.uniforms.uGiSunBounceCol = giSunBounceCol;
      shader.uniforms.uGiSeaBounceCol = giSeaBounceCol;
      shader.uniforms.uNoiseSeed = enhNoiseSeed;
      shader.uniforms.uMbOn = mbOnU;
      shader.uniforms.uMaquisAlbedoCov = { value: maquisAtlas.albedoCov };
      shader.uniforms.uMaquisNormalRough = { value: maquisAtlas.normalRough };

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
           vec4 dWp = modelMatrix * vec4(transformed, 1.0);
           vTerrainWorldPos = dWp.xyz;
           vTerrainWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uGiEnabled;
           uniform float uGiIntensity;
           uniform float uNoiseSeed;
           uniform float uMbOn;
           uniform vec3 uGiSunBounceCol;
           uniform vec3 uGiSeaBounceCol;
           ${GLSL_ATMO_UNIFORMS}
           ${GLSL_WORLD_MAQUIS_DIST}
           varying vec3 vTerrainWorldPos;
           varying vec3 vTerrainWorldNormal;
           float dHash(vec2 p) {
             vec3 p3 = fract(vec3(p.xyx) * 0.1031);
             p3 += dot(p3, p3.yzx + 33.33);
             return fract((p3.x + p3.y) * p3.z);
           }
           float dNoise(vec2 p) {
             vec2 i = floor(p);
             vec2 f = fract(p);
             vec2 u = f * f * (3.0 - 2.0 * f);
             return mix(
               mix(dHash(i), dHash(i + vec2(1.0, 0.0)), u.x),
               mix(dHash(i + vec2(0.0, 1.0)), dHash(i + vec2(1.0, 1.0)), u.x),
               u.y
             );
           }`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           vec3 _dWp = vTerrainWorldPos;
           vec3 _dWn = normalize(vTerrainWorldNormal);
           float _dElev = _dWp.y;
           float _dSlope = 1.0 - clamp(_dWn.y, 0.0, 1.0);
           float _dCamDist = length(cameraPosition - _dWp);

           float _dMacro = wmMacroDensity(_dWp.xz, uNoiseSeed);
           float _dMid = dNoise(_dWp.xz * 0.028 + vec2(11.3, 4.7));
           float _dFine = dNoise(_dWp.xz * 0.085 + vec2(-6.3, 13.1));
           float _dShoreN = dNoise(_dWp.xz * 0.022 + vec2(4.7, -9.1));
           float _dStrata = sin(_dElev * 0.62 + _dMacro * 3.8 + _dMid * 2.4) * 0.5 + 0.5;
           float _dNorth = smoothstep(-0.25, 0.60, -_dWn.z) * smoothstep(0.02, 0.20, _dSlope);

           // Match near-terrain Carian earth, dry straw, olive-sage & limestone palette seamlessly
           vec3 _dEarth = mix(vec3(0.41, 0.37, 0.31), vec3(0.32, 0.28, 0.23), _dMid * 0.42 + _dMacro * 0.20 + _dFine * 0.26);
           vec3 _dDryStraw = vec3(0.185, 0.200, 0.130) * mix(0.86, 1.16, _dMid * 0.40 + _dMacro * 0.35 + _dFine * 0.25);
           vec3 _dOliveSage = vec3(0.138, 0.164, 0.110) * mix(0.86, 1.16, _dMacro * 0.45 + _dMid * 0.35 + _dFine * 0.20);
           float _dGrassM = smoothstep(0.26, 0.64, _dMacro * 0.44 + _dMid * 0.30 + _dFine * 0.20 + _dNorth * 0.18)
             * smoothstep(0.70, 2.1, _dElev) * (1.0 - smoothstep(0.28, 0.46, _dSlope));
           float _dGarM = smoothstep(0.30, 0.68, _dMid * 0.40 + _dMacro * 0.28 + _dFine * 0.20 + _dNorth * 0.22)
             * smoothstep(0.85, 2.4, _dElev) * (1.0 - smoothstep(0.32, 0.48, _dSlope));
           vec3 _dLow = mix(_dEarth, _dDryStraw, _dGrassM * 0.58);
           _dLow = mix(_dLow, _dOliveSage, _dGarM * 0.48);

           float _dCoveSand = (1.0 - smoothstep(0.15, 1.35 + (_dShoreN - 0.5) * 1.1, _dElev)) * smoothstep(0.46, 0.72, _dShoreN);
           float _dWet = 1.0 - smoothstep(-0.15, 0.95 + (_dShoreN - 0.5) * 0.35, _dElev);
           vec3 _dKarst = mix(vec3(0.32, 0.32, 0.30), vec3(0.44, 0.43, 0.40), _dStrata * 0.65 + _dMid * 0.35);
           float _dRidgeBand = smoothstep(0.68, 0.92, _dStrata) * smoothstep(0.06, 0.18, _dSlope) * smoothstep(3.0, 10.0, _dElev);
           float _dCoastalRock = (1.0 - smoothstep(0.3, 2.2 + (_dShoreN - 0.5) * 1.2, _dElev)) * smoothstep(-0.35, 0.15, _dElev) * (1.0 - _dCoveSand * 0.85);
           float _dRockM = clamp(max(max(smoothstep(0.045, 0.20, _dSlope + (_dMid - 0.5) * 0.16) * smoothstep(1.8, 6.0, _dElev), _dRidgeBand * 0.44), max(smoothstep(26.0, 52.0, _dElev) * smoothstep(0.45, 0.78, _dMid + 0.12) * 0.44, _dCoastalRock * 0.55)), 0.0, 1.0);

           // Tight archaeological clearance around Bakdakhin Tomb (307.3, -825.1) + south doorway apron
           vec2 _dBak = vec2(max(302.5 - _dWp.x, max(0.0, _dWp.x - 312.1)), max(-830.0 - _dWp.z, max(0.0, _dWp.z - (-814.0))));
           float _dBakClear = smoothstep(0.0, 4.5, length(_dBak));

           // Shared world-space maquis atlas (uniform control flow for valid hardware mipmaps!)
           vec3 _dWmAlb;
           float _dWmRawCov;
           vec2 _dWmNormXY;
           float _dWmRough;
           float _dWmAO;
           wmSampleAtlasFast(_dWp.xz, 1.0, _dWmAlb, _dWmRawCov, _dWmNormXY, _dWmRough, _dWmAO);
           float _dWmClear = wmClearingMask(_dWp.xz, _dElev, _dSlope, uNoiseSeed);
           float _dWmElevOk = wmCoastalElevMask(_dElev, _dShoreN);
           float _dWmSlopeOk = wmSlopeMask(_dSlope);
           float _dWmBase = clamp(0.36 + _dMacro * 0.44 - _dWmClear * 0.28, 0.0, 1.0);
           float _dWmZone = smoothstep(0.20, 0.70, _dWmBase);
           float _dWmCov = (uMbOn > 0.5 ? 1.0 : 0.0)
             * clamp(smoothstep(0.04, 0.90, _dWmRawCov) * (0.48 + 0.64 * _dWmZone) * (1.0 - _dWmClear * 0.65), 0.0, 1.0)
             * _dWmElevOk * _dWmSlopeOk * _dBakClear * (1.0 - _dCoveSand * 0.92) * (1.0 - _dWet) * (1.0 - _dRockM * 0.82);

           if (uMbOn > 0.5) {
             float _dAO = mix(1.0, _dWmAO, _dWmZone * (1.0 - _dWmClear * 0.65) * _dWmElevOk * _dWmSlopeOk * _dBakClear * (1.0 - _dCoveSand) * (1.0 - _dWet) * (1.0 - _dRockM * 0.72));
             _dLow *= _dAO;
             vec3 _dShrubCol = mix(_dWmAlb, _dWmAlb * vec3(1.10, 1.04, 0.86), (1.0 - _dMacro) * 0.25);
             _dLow = mix(_dLow, _dShrubCol, _dWmCov * 0.90);
           }

           // Sheltered cove sand & seabed matched to near terrain
           _dLow = mix(_dLow, vec3(0.39, 0.36, 0.30), _dCoveSand * 0.78);
           _dLow = mix(vec3(0.07, 0.20, 0.24), _dLow, smoothstep(-2.4, 0.05, _dElev));

           vec3 _dCol = mix(_dLow, _dKarst, _dRockM);
           _dCol *= mix(1.03, 0.91, _dNorth * 0.68);
           _dCol *= mix(1.0, 0.56, _dWet);
           diffuseColor.rgb = _dCol;`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
           {
             float _dDryR = mix(0.95, _dWmRough, _dWmCov * 0.80);
             float _dDistMatte = smoothstep(140.0, 420.0, _dCamDist);
             _dDryR = mix(_dDryR, max(_dDryR, 0.95), _dDistMatte * 0.85);
             roughnessFactor = mix(clamp(_dDryR, 0.82, 0.98), mix(0.20, 0.35, _dRockM), _dWet);
           }`
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
           {
             float _dNFade = (1.0 - smoothstep(180.0, 360.0, _dCamDist)) * _dWmCov;
             if (_dNFade > 0.02) {
               vec3 _dUp = abs(_dWn.x) < 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 0.0, 1.0);
               vec3 _dT = normalize(_dUp - _dWn * dot(_dUp, _dWn));
               vec3 _dB = normalize(cross(_dWn, _dT));
               vec3 _dTanN = normalize(vec3(_dWmNormXY * 1.1 * _dNFade, 1.0));
               vec3 _dPert = normalize(_dT * _dTanN.x + _dB * _dTanN.y + _dWn * _dTanN.z);
               normal = normalize(mix(normal, normalize(mat3(viewMatrix) * _dPert), _dNFade * 0.80));
             }
           }`
        )
        .replace(
          '#include <lights_fragment_begin>',
          `{
             vec3 _dSaaDx = dFdx(normal);
             vec3 _dSaaDy = dFdy(normal);
             float _dSaaVar = clamp(max(dot(_dSaaDx, _dSaaDx), dot(_dSaaDy, _dSaaDy)), 0.0, 0.35);
             roughnessFactor = clamp(sqrt(roughnessFactor * roughnessFactor + _dSaaVar * 0.32), 0.20, 0.98);
           }
           #include <lights_fragment_begin>`
        )
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
           {
             float _dSlopeS = clamp(1.0 - max(_dWn.y, 0.0), 0.0, 1.0);
             float _dSeaM = (1.0 - smoothstep(0.5, 11.0, _dElev)) * smoothstep(-0.4, 0.8, _dElev);
             vec3 _dBounce = uGiSunBounceCol * (_dSlopeS * 0.14 + 0.04) + uGiSeaBounceCol * (_dSeaM * 0.18);
             reflectedLight.indirectDiffuse += diffuseColor.rgb * _dBounce * uGiIntensity * uGiEnabled;
           }`
        )
        .replace('#include <fog_fragment>', buildAtmoFogFragmentChunk('vTerrainWorldPos'));
    };
    m.customProgramCacheKey = () => `iasos-terrain-distant-v3-maquis-${qualityPreset}`;
    return m;
  }, [qualityPreset]);

  useEffect(() => {
    if (mat.userData.uMbOn) {
      mat.userData.uMbOn.value = showVegetation ? 1 : 0;
    }
  }, [mat, showVegetation]);

  useEffect(() => () => mat.dispose(), [mat]);
  return mat;
}
