import * as THREE from 'three';
import type { Confidence } from '../data/schemas.ts';
import { getConfidenceMeta } from '../data/schemas.ts';
import { createSeededRandom } from './coordinates.ts';
import { GLSL_SEEDED_TWO_SCALE_NOISE } from './seededNoise.ts';

export interface ProceduralTextureParams {
  patternScale: number;
  variation: number;
  seed: number;
}

export const DEFAULT_TEXTURE_PARAMS: ProceduralTextureParams = {
  patternScale: 1.0,
  variation: 1.0,
  seed: 1500,
};

export function getBakedTextureCacheKey(params: ProceduralTextureParams = DEFAULT_TEXTURE_PARAMS): string {
  return `${Math.round(params.seed)}|${params.patternScale.toFixed(2)}|${params.variation.toFixed(2)}`;
}

const staticBakeCache = new Map<string, unknown>();
let bakedTextureRebuildCount = 0;

/**
 * Caches baked static procedural outputs keyed by (seed, patternScale, variation)
 * so unchanged parameters never regenerate results per frame.
 */
export function getOrBakeStaticProceduralSet<T>(
  namespace: string,
  params: ProceduralTextureParams,
  factory: (p: ProceduralTextureParams) => T
): T {
  const key = `${namespace}:${getBakedTextureCacheKey(params)}`;
  if (staticBakeCache.has(key)) {
    return staticBakeCache.get(key) as T;
  }
  bakedTextureRebuildCount += 1;
  const result = factory(params);
  staticBakeCache.set(key, result);
  return result;
}

export function getBakedTextureRebuildCount(): number {
  return bakedTextureRebuildCount;
}

/**
 * Architectural PBR Material Library v4:
 *   - Sharp 1024×1024 procedural albedo, roughness & Sobel-baked normal maps (#6, #7, #8)
 *   - Crisp world-space normal-map sampling via explicit dominant-axis TBN (zero 2×2 dFdx blocks!)
 *   - Unified single-hook shader enhancer combining world-box UVs, #9 triplanar rock,
 *     #12 subsurface scattering (SSS), #15 grazing Fresnel rim, and #19 subtle ground-bounce GI
 *   - Smart #11 Glass: fast Fresnel clearcoat (Low/Balanced, 0 extra passes) + true transmission (High)
 *   - #13 Alpha-masked Roman bronze diamond-lattice grilles & Mediterranean grass/olive tufts
 */

export interface MaterialKit {
  limestoneWall: THREE.MeshStandardMaterial;
  limestoneDark: THREE.MeshStandardMaterial;
  limestoneTrim: THREE.MeshStandardMaterial;
  dressedPaleStone: THREE.MeshStandardMaterial;
  agoraMarblePaving: THREE.MeshStandardMaterial;
  agoraMarbleColumn: THREE.MeshStandardMaterial;
  agoraMarbleShaftGray: THREE.MeshStandardMaterial;
  columnMarbleTrim: THREE.MeshStandardMaterial;
  opusSectileVestibule: THREE.MeshStandardMaterial;
  polychromeAccentMarble: THREE.MeshStandardMaterial;
  plasterWarm: THREE.MeshStandardMaterial;
  plasterOchre: THREE.MeshStandardMaterial;
  domesticFacadeWarm: THREE.MeshStandardMaterial;
  domesticFacadeOchre: THREE.MeshStandardMaterial;
  terracottaRoof: THREE.MeshStandardMaterial;
  timberDark: THREE.MeshStandardMaterial;
  timberCeiling: THREE.MeshStandardMaterial;
  darkRecess: THREE.MeshStandardMaterial;
  bronzeHardware: THREE.MeshStandardMaterial;
  linenCanopy: THREE.MeshPhysicalMaterial;
  stoneRoad: THREE.MeshStandardMaterial;
  interpretivePath: THREE.MeshStandardMaterial;
  mosaicFloor: THREE.MeshStandardMaterial;
  theatreStone: THREE.MeshStandardMaterial;
  quayStone: THREE.MeshStandardMaterial;
  foliageCanopy: THREE.MeshStandardMaterial;
  foliageOliveSprite: THREE.MeshStandardMaterial;
  foliageCypress: THREE.MeshStandardMaterial;
  foliageScrub: THREE.MeshStandardMaterial;
  foliageTrunk: THREE.MeshStandardMaterial;
  grassTuft: THREE.MeshStandardMaterial;
  boulderRock: THREE.MeshStandardMaterial;
  /** Vertex-coloured materials for the procedural house / wall / rock generators (per-block tone lives in geometry). */
  masonryLimestone: THREE.MeshStandardMaterial;
  housePlaster: THREE.MeshStandardMaterial;
  houseTimber: THREE.MeshStandardMaterial;
  houseRoof: THREE.MeshStandardMaterial;
  fracturedRock: THREE.MeshStandardMaterial;
  romanGlass: THREE.MeshPhysicalMaterial;
  romanGlassTransmissive: THREE.MeshPhysicalMaterial;
  bronzeGrille: THREE.MeshStandardMaterial;
  brazierEmber: THREE.MeshStandardMaterial;
  oliveDepthMat: THREE.MeshDepthMaterial;
  cypressDepthMat: THREE.MeshDepthMaterial;
  scrubDepthMat: THREE.MeshDepthMaterial;
  grassDepthMat: THREE.MeshDepthMaterial;
  bronzeGrilleDepthMat: THREE.MeshDepthMaterial;
  contactAo: THREE.MeshBasicMaterial;
  evidenceWire: THREE.MeshBasicMaterial;
  confidenceMaterials: Record<'A' | 'B' | 'C' | 'D' | 'null', THREE.MeshStandardMaterial>;
  dispose: () => void;
}

function makeCanvas(size = 512): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function hash2(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function tileNoise(x: number, y: number, per: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const x0 = ((ix % per) + per) % per;
  const x1 = (x0 + 1) % per;
  const y0 = ((iy % per) + per) % per;
  const y1 = (y0 + 1) % per;
  const a = hash2(x0, y0, seed);
  const b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed);
  const d = hash2(x1, y1, seed);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

function fbmTile(u: number, v: number, baseFreq: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = baseFreq;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += tileNoise(u * freq, v * freq, freq, seed + i * 31) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  repeatX = 1,
  repeatY = 1,
  anisotropy = 8
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Loads a CC0 ambientCG 1K PBR set (color, OpenGL normal, roughness) from public/textures.
 * Textures stream in asynchronously; three.js renders them as soon as they arrive.
 */
function loadPbr(
  name: string,
  repeatX: number,
  repeatY: number,
  track: <T extends THREE.Texture>(t: T) => T,
  anisotropy = 8
) {
  const loader = new THREE.TextureLoader();
  const base = `${import.meta.env.BASE_URL}textures/${name}`;
  const prep = (tex: THREE.Texture, isColor: boolean) => {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = anisotropy;
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    return track(tex);
  };
  return {
    map: prep(loader.load(`${base}_color.jpg`), true),
    normalMap: prep(loader.load(`${base}_normal.jpg`), false),
    roughnessMap: prep(loader.load(`${base}_rough.jpg`), false),
  };
}

function heightToNormalCanvas(heightCanvas: HTMLCanvasElement, strength = 2.4): HTMLCanvasElement {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const src = heightCanvas.getContext('2d')!.getImageData(0, 0, w, h).data;
  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const oCtx = outCanvas.getContext('2d')!;
  const dst = oCtx.createImageData(w, h);

  const sample = (x: number, y: number) =>
    src[((((y % h) + h) % h) * w + (((x % w) + w) % w)) * 4] / 255;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);
      const dx = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dy = (bl + 2 * b + br) - (tl + 2 * t + tr);
      const dz = 1.0 / strength;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz);
      const idx = (y * w + x) * 4;
      dst.data[idx] = Math.round(((-dx * invLen) * 0.5 + 0.5) * 255);
      dst.data[idx + 1] = Math.round(((dy * invLen) * 0.5 + 0.5) * 255);
      dst.data[idx + 2] = Math.round(((dz * invLen) * 0.5 + 0.5) * 255);
      dst.data[idx + 3] = 255;
    }
  }
  oCtx.putImageData(dst, 0, 0);
  return outCanvas;
}

export type MaterialQuality = 'low' | 'balanced' | 'high';

interface ArchitecturalEnhanceOpts {
  key: string;
  worldBox?: {
    tileMeters: number;
    normalMap?: THREE.Texture;
    normalStrength?: number;
    patinaStrength?: number;
    minRoughness?: number;
    normalFadeRange?: [number, number];
  };
  triplanarRock?: boolean;
  columnDrums?: boolean;
  waterlineWetness?: { seaY: number; splashHeight: number };
  basalDamp?: { strength: number };
  woodAniso?: boolean;
  patinaMetal?: boolean;
  sss?: { color: [number, number, number]; strength: number };
  fresnelRim?: { color: [number, number, number]; strength: number; power?: number };
  bakedGI?: { bounceColor: [number, number, number]; strength: number };
}

/**
 * Unified single-hook shader enhancer for Three.js 0.187 MeshStandardMaterial.
 * Uses crisp baked world-space normal maps transformed by explicit dominant-axis TBN
 * (razor-sharp stone joints, zero 2×2 dFdx pixel blocks!), plus #9 triplanar rock,
 * #12 subsurface scattering, #15 grazing Fresnel rim, and #19 subtle ground-bounce GI.
 */
/** Shared sun direction and procedural pattern controls updated without rebuilding shaders. */
export const enhSunDir = { value: new THREE.Vector3(-190, 62, 120).normalize() };
export const enhPatternScale = { value: DEFAULT_TEXTURE_PARAMS.patternScale };
export const enhPatternVariation = { value: DEFAULT_TEXTURE_PARAMS.variation };
export const enhNoiseSeed = { value: DEFAULT_TEXTURE_PARAMS.seed };

function enhanceArchitecturalMaterial<T extends THREE.MeshStandardMaterial>(
  mat: T,
  opts: ArchitecturalEnhanceOpts
): T {
  const tileM = opts.worldBox?.tileMeters ?? 3.2;
  const patinaS = opts.worldBox?.patinaStrength ?? 0.22;
  const minR = opts.worldBox?.minRoughness ?? 0.78;
  const normalMap = opts.worldBox?.normalMap ?? null;
  const normalStrength = opts.worldBox?.normalStrength ?? 1.1;
  const [nFadeStart, nFadeEnd] = opts.worldBox?.normalFadeRange ?? [45, 165];
  const useWBox = Boolean(opts.worldBox);
  const useTri = Boolean(opts.triplanarRock);
  const useColDrums = Boolean(opts.columnDrums);
  const wet = opts.waterlineWetness;
  const damp = opts.basalDamp;
  const useWoodAniso = Boolean(opts.woodAniso);
  const usePatinaMetal = Boolean(opts.patinaMetal);
  const sss = opts.sss;
  const rim = opts.fresnelRim;
  const gi = opts.bakedGI;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uEnhSunDir = enhSunDir;
    shader.uniforms.uPatternScale = enhPatternScale;
    shader.uniforms.uPatternVariation = enhPatternVariation;
    shader.uniforms.uNoiseSeed = enhNoiseSeed;
    if (normalMap) {
      shader.uniforms.uWorldNormalMap = { value: normalMap };
      shader.uniforms.uWorldNormalStrength = { value: normalStrength };
    }

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vBoxWPos;
         varying vec3 vBoxWNorm;
         ${useColDrums ? 'varying float vColSeed;\nvarying float vColLocalV;' : ''}`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vec4 boxWp = vec4( transformed, 1.0 );
         #ifdef USE_INSTANCING
           boxWp = instanceMatrix * boxWp;
         #endif
         boxWp = modelMatrix * boxWp;
         vBoxWPos = boxWp.xyz;
         vec3 boxN = objectNormal;
         #ifdef USE_INSTANCING
           boxN = mat3( instanceMatrix ) * boxN;
         #endif
         vBoxWNorm = normalize( mat3( modelMatrix ) * boxN );
         ${useColDrums ? `
         vec4 colOrig = vec4( 0.0, 0.0, 0.0, 1.0 );
         #ifdef USE_INSTANCING
           colOrig = instanceMatrix * colOrig;
         #endif
         colOrig = modelMatrix * colOrig;
         vColSeed = fract( sin( dot( floor( colOrig.xz * 2.0 + 0.5 ), vec2( 127.1, 311.7 ) ) ) * 43758.5453 );
         #ifdef USE_UV
           vColLocalV = uv.y;
         #else
           vColLocalV = 0.0;
         #endif` : ''}`
      );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
       varying vec3 vBoxWPos;
       varying vec3 vBoxWNorm;
       ${useColDrums ? 'varying float vColSeed;\nvarying float vColLocalV;' : ''}
       uniform vec3 uEnhSunDir;
       uniform float uPatternScale;
       uniform float uPatternVariation;
       uniform float uNoiseSeed;
       ${normalMap ? 'uniform sampler2D uWorldNormalMap;\nuniform float uWorldNormalStrength;' : ''}
       ${GLSL_SEEDED_TWO_SCALE_NOISE}

       float wbHash(vec2 p) {
         return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
       }
       float wbNoise(vec2 p) {
         vec2 i = floor(p);
         vec2 f = fract(p);
         vec2 u = f * f * (3.0 - 2.0 * f);
         return mix(
           mix(wbHash(i + vec2(0.0, 0.0)), wbHash(i + vec2(1.0, 0.0)), u.x),
           mix(wbHash(i + vec2(0.0, 1.0)), wbHash(i + vec2(1.0, 1.0)), u.x),
           u.y
         );
       }
       float wbFbm(vec2 p) {
         float v = 0.0;
         float a = 0.5;
         for (int i = 0; i < 3; i++) {
           v += a * wbNoise(p);
           p *= 2.06;
           a *= 0.5;
         }
         return v;
       }
       vec2 wbCalcUv(vec3 wp, vec3 wn) {
         vec3 an = abs(wn);
         vec2 uv = (an.y > 0.65) ? wp.xz : ((an.x > an.z) ? wp.zy : wp.xy);
         return (uv / ${tileM.toFixed(2)}) * max(0.35, uPatternScale);
       }`
    );

    if (useWBox) {
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `#ifdef USE_MAP
             vec2 wbUv = wbCalcUv(vBoxWPos, normalize(vBoxWNorm));
             vec4 sampledDiffuseColor = texture2D(map, wbUv);
             vec2 wbNCoord = vBoxWPos.xz + vec2(vBoxWPos.y * 0.45, -vBoxWPos.y * 0.35);
             float wbPatina = snTwoScale(wbNCoord, uNoiseSeed, 0.055 * uPatternScale, 0.32 * uPatternScale, 0.36);
             float wbAmp = ${patinaS.toFixed(3)} * uPatternVariation;
             float wbMul = 1.0 + (wbPatina - 0.5) * wbAmp;
             diffuseColor.rgb *= sampledDiffuseColor.rgb * wbMul;
             diffuseColor.a *= sampledDiffuseColor.a;
           #endif`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `float roughnessFactor = roughness;
           #ifdef USE_ROUGHNESSMAP
             vec2 wbRuv = wbCalcUv(vBoxWPos, normalize(vBoxWNorm));
             vec4 texelRoughness = texture2D(roughnessMap, wbRuv);
             roughnessFactor *= mix(${minR.toFixed(3)}, 1.0, texelRoughness.g);
           #endif
           {
             vec2 wbRNCoord = vBoxWPos.xz + vec2(vBoxWPos.y * 0.45, -vBoxWPos.y * 0.35);
             float wbRNoise = snTwoScale(wbRNCoord, uNoiseSeed + 59.0, 0.06 * uPatternScale, 0.36 * uPatternScale, 0.40);
             roughnessFactor = clamp(roughnessFactor + (wbRNoise - 0.5) * 0.08 * uPatternVariation, ${minR.toFixed(3)}, 1.0);
           }`
        );

      if (normalMap) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
           {
             vec3 wn = normalize(vBoxWNorm);
             vec3 an = abs(wn);
             vec2 wbNuv = wbCalcUv(vBoxWPos, wn);
             vec3 tN = texture2D(uWorldNormalMap, wbNuv).xyz * 2.0 - 1.0;
             tN.xy *= uWorldNormalStrength;
             tN = normalize(tN);
             // Tangent axes follow the box-projected UV directions exactly (u,v = x,z | z,y | x,y)
             vec3 wT;
             vec3 wB;
             if (an.y > 0.65) {
               wT = vec3(1.0, 0.0, 0.0);
               wB = vec3(0.0, 0.0, 1.0);
             } else if (an.x > an.z) {
               wT = vec3(0.0, 0.0, 1.0);
               wB = vec3(0.0, 1.0, 0.0);
             } else {
               wT = vec3(1.0, 0.0, 0.0);
               wB = vec3(0.0, 1.0, 0.0);
             }
             vec3 wPerturbed = normalize(wT * tN.x + wB * tN.y + wn * tN.z);
             float wbFade = 1.0 - smoothstep(${nFadeStart.toFixed(1)}, ${nFadeEnd.toFixed(1)}, length(cameraPosition - vBoxWPos));
             vec3 vPerturbed = normalize(mat3(viewMatrix) * wPerturbed);
             normal = normalize(mix(normal, vPerturbed, wbFade));
           }`
        );
      }
    }

    if (wet) {
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
           {
             float _wNoise = snTwoScale(vBoxWPos.xz, uNoiseSeed + 211.0, 0.22 * uPatternScale, 0.85 * uPatternScale, 0.45);
             float _wTop = ${(wet.seaY + wet.splashHeight).toFixed(3)} + (_wNoise - 0.5) * 0.28;
             float _wMask = 1.0 - smoothstep(${(wet.seaY - 0.15).toFixed(3)}, _wTop, vBoxWPos.y);
             float _tideBand = (1.0 - smoothstep(${(wet.seaY + 0.02).toFixed(3)}, ${(wet.seaY + 0.44).toFixed(3)} + (_wNoise - 0.5) * 0.16, vBoxWPos.y)) * smoothstep(${(wet.seaY - 0.25).toFixed(3)}, ${(wet.seaY + 0.02).toFixed(3)}, vBoxWPos.y);
             diffuseColor.rgb *= mix(1.0, 0.56, _wMask);
             diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.76, 0.84, 0.72), _tideBand * 0.48);
           }`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
           {
             float _wrNoise = snTwoScale(vBoxWPos.xz, uNoiseSeed + 211.0, 0.22 * uPatternScale, 0.85 * uPatternScale, 0.45);
             float _wrTop = ${(wet.seaY + wet.splashHeight).toFixed(3)} + (_wrNoise - 0.5) * 0.28;
             float _wrMask = 1.0 - smoothstep(${(wet.seaY - 0.15).toFixed(3)}, _wrTop, vBoxWPos.y);
             roughnessFactor = mix(roughnessFactor, 0.22, _wrMask);
           }`
        );
    }

    if (damp) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         {
           float _bdNoise = snTwoScale(vBoxWPos.xz + vec2(vBoxWPos.y * 0.35, -vBoxWPos.y * 0.25), uNoiseSeed + 313.0, 0.09 * uPatternScale, 0.38 * uPatternScale, 0.42);
           float _bdMask = smoothstep(0.38, 0.82, _bdNoise) * ${damp.strength.toFixed(3)};
           diffuseColor.rgb *= mix(1.0, 0.86, _bdMask);
         }`
      );
    }

    if (useWoodAniso) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         {
           vec3 _wdN = normalize(vBoxWNorm);
           float _wdTop = smoothstep(0.55, 0.92, _wdN.y);
           float _wdGr = snTwoScale(vBoxWPos.xz * vec2(1.0, 0.22), uNoiseSeed + 419.0, 0.35, 1.4, 0.45);
           // Sun-silvered weathered upper faces on exposed exterior Mediterranean timber
           vec3 _silver = vec3(0.46, 0.44, 0.39) * (0.88 + _wdGr * 0.24);
           diffuseColor.rgb = mix(diffuseColor.rgb, _silver, _wdTop * 0.34);
         }`
      );
    }

    if (usePatinaMetal) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         {
           vec3 _pmN = normalize(vBoxWNorm);
           float _pmCrev = 1.0 - smoothstep(0.05, 0.85, abs(_pmN.y));
           float _pmN2 = snTwoScale(vBoxWPos.xz + vec2(vBoxWPos.y * 1.4, -vBoxWPos.y * 1.1), uNoiseSeed + 503.0, 1.8, 5.6, 0.45);
           float _pmOx = smoothstep(0.48, 0.86, _pmN2) * (0.35 + 0.65 * _pmCrev);
           vec3 _verdigris = vec3(0.28, 0.44, 0.36);
           diffuseColor.rgb = mix(diffuseColor.rgb, _verdigris, _pmOx * 0.42);
         }`
      );
    }

    if (useColDrums) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         {
           float h1 = fract(sin(vColSeed * 127.1 + 1.3) * 43758.5453);
           float h2 = fract(sin(vColSeed * 311.7 + 5.7) * 43758.5453);
           float h3 = fract(sin(vColSeed * 74.7 + 9.1) * 43758.5453);
           float h4 = fract(sin(vColSeed * 213.3 + 3.9) * 43758.5453);
           float j1 = -1.0;
           float j2 = -1.0;
           float j3 = -1.0;
           float j4 = -1.0;
           if (vColSeed >= 0.18 && vColSeed < 0.50) {
             j1 = 0.28 + h1 * 0.14;
             j2 = 0.64 + h2 * 0.14;
           } else if (vColSeed >= 0.50 && vColSeed < 0.84) {
             j1 = 0.21 + h1 * 0.11;
             j2 = 0.46 + h2 * 0.13;
             j3 = 0.72 + h3 * 0.12;
           } else if (vColSeed >= 0.84) {
             j1 = 0.16 + h1 * 0.08;
             j2 = 0.35 + h2 * 0.10;
             j3 = 0.56 + h3 * 0.10;
             j4 = 0.76 + h4 * 0.10;
           }
           float drumIdx = 0.0;
           float minDist = 1.0;
           if (j1 > 0.0) { drumIdx += step(j1, vColLocalV); minDist = min(minDist, abs(vColLocalV - j1)); }
           if (j2 > 0.0) { drumIdx += step(j2, vColLocalV); minDist = min(minDist, abs(vColLocalV - j2)); }
           if (j3 > 0.0) { drumIdx += step(j3, vColLocalV); minDist = min(minDist, abs(vColLocalV - j3)); }
           if (j4 > 0.0) { drumIdx += step(j4, vColLocalV); minDist = min(minDist, abs(vColLocalV - j4)); }
           float drumHash = fract(sin((vColSeed * 91.7 + drumIdx * 17.3) * 12.9898) * 43758.5453);
           vec3 drumTint = mix(vec3(0.968, 0.964, 0.955), vec3(1.030, 1.022, 1.010), drumHash);
           vec2 dNCoord = vBoxWPos.xz + vec2(drumHash * 19.3, vBoxWPos.y * 0.8 + drumIdx * 7.1);
           float dPat = snTwoScale(dNCoord, uNoiseSeed + 107.0, 0.25 * uPatternScale, 1.15 * uPatternScale, 0.42);
           diffuseColor.rgb *= drumTint * (0.96 + dPat * 0.08);
           float jointMask = smoothstep(0.0, 0.0042, minDist);
           diffuseColor.rgb *= mix(0.76, 1.0, jointMask);
         }`
      );
    }

    if (useTri) {
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
           {
             vec3 trW = abs(normalize(vBoxWNorm));
             trW /= max(trW.x + trW.y + trW.z, 0.001);
             float trX = wbFbm(vBoxWPos.zy * 1.15);
             float trY = wbFbm(vBoxWPos.xz * 1.15);
             float trZ = wbFbm(vBoxWPos.xy * 1.15);
             float trVal = trX * trW.x + trY * trW.y + trZ * trW.z;
             float trStrata = sin(vBoxWPos.y * 4.5 + trVal * 3.2) * 0.5 + 0.5;
             vec3 rDark = vec3(0.40, 0.37, 0.32);
             vec3 rLight = vec3(0.71, 0.67, 0.59);
             vec3 rMoss = vec3(0.30, 0.35, 0.22);
             vec3 rCol = mix(rDark, rLight, trVal * 0.72 + trStrata * 0.28);
             float lichen = smoothstep(0.55, 0.90, vBoxWNorm.y) * smoothstep(0.50, 0.75, trY);
             diffuseColor.rgb = mix(rCol, rMoss, lichen * 0.42);
           }`
        );
    }

    if (sss || rim || gi) {
      let lightingBlock = `#include <lights_fragment_end>\n{\n  vec3 _enhSunDir = normalize(uEnhSunDir);\n  vec3 _enhViewW = normalize(cameraPosition - vBoxWPos);\n  vec3 _enhNW = normalize(vBoxWNorm);\n`;
      if (sss) {
        const [sr, sg, sb] = sss.color;
        lightingBlock += `  float _sssBack = pow(clamp(dot(_enhViewW, -_enhSunDir), 0.0, 1.0), 3.0);\n`;
        lightingBlock += `  float _sssWrap = clamp((dot(_enhNW, _enhSunDir) + 0.45) / 1.45, 0.0, 1.0) * (1.0 - max(dot(_enhNW, _enhSunDir), 0.0));\n`;
        lightingBlock += `  reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(${sr.toFixed(3)}, ${sg.toFixed(3)}, ${sb.toFixed(3)}) * (_sssBack * 0.78 + _sssWrap * 0.28) * ${sss.strength.toFixed(3)};\n`;
      }
      if (rim) {
        const [rr, rg, rb] = rim.color;
        const pw = rim.power ?? 3.6;
        lightingBlock += `  float _rimAmt = pow(1.0 - clamp(dot(normalize(normal), normalize(geometryViewDir)), 0.0, 1.0), ${pw.toFixed(2)});\n`;
        lightingBlock += `  reflectedLight.indirectSpecular += vec3(${rr.toFixed(3)}, ${rg.toFixed(3)}, ${rb.toFixed(3)}) * _rimAmt * ${rim.strength.toFixed(3)};\n`;
      }
      if (gi) {
        const [gr, gg, gb] = gi.bounceColor;
        lightingBlock += `  float _giDown = smoothstep(0.45, -0.75, _enhNW.y);\n`;
        lightingBlock += `  float _giSide = (1.0 - abs(_enhNW.y)) * 0.28;\n`;
        lightingBlock += `  reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(${gr.toFixed(3)}, ${gg.toFixed(3)}, ${gb.toFixed(3)}) * (_giDown + _giSide) * ${gi.strength.toFixed(3)};\n`;
      }
      lightingBlock += `}\n`;
      shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', lightingBlock);
    }
  };
  mat.customProgramCacheKey = () => `iasos-enh-v4-${opts.key}`;
  return mat;
}

/** 1024×1024 hand-chiseled irregular Carian ashlar limestone (varied course heights, warped joints, chipped bevels & crevice AO). */
export function createAshlarKit(seed: number, baseHex: string, jointHex: string, courses = 6, size = 1024) {
  const rand = createSeededRandom(seed);
  const [cAlb, ctxA] = makeCanvas(size);
  const [cRough, ctxR] = makeCanvas(size);
  const [cH, ctxH] = makeCanvas(size);
  const imgA = ctxA.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);
  const imgH = ctxH.createImageData(size, size);

  const baseCol = new THREE.Color(baseHex);
  const jointCol = new THREE.Color(jointHex);
  const scale = size / 512;

  // Non-uniform course heights summing to 1.0 so horizontal beds never look machine-stamped
  const rawWeights =
    courses === 4
      ? [0.28, 0.21, 0.27, 0.24]
      : [0.19, 0.13, 0.21, 0.14, 0.18, 0.15];
  const courseYBounds: number[] = [0];
  let accY = 0;
  for (let r = 0; r < courses; r++) {
    accY += rawWeights[r % rawWeights.length];
    courseYBounds.push(r === courses - 1 ? size : Math.round((accY / rawWeights.slice(0, courses).reduce((a, b) => a + b, 0)) * size));
  }

  const courseSplits: number[][] = [];
  const courseTints: number[][] = [];
  const courseHueShift: number[][] = [];
  for (let r = 0; r < courses; r++) {
    const splits: number[] = [0];
    const tints: number[] = [];
    const hueS: number[] = [];
    let x = Math.round(rand() * 44 * scale);
    if (x > 24 * scale) splits.push(x);
    tints.push((rand() - 0.5) * 0.20);
    hueS.push((rand() - 0.5) * 0.08);
    const isNarrowCourse = r % 3 === 1;
    while (x < size - 52 * scale) {
      x += (isNarrowCourse ? 68 + rand() * 76 : 96 + rand() * 116) * scale;
      if (x < size - 36 * scale) splits.push(Math.round(x));
      tints.push((rand() - 0.5) * 0.20);
      hueS.push((rand() - 0.5) * 0.08);
    }
    splits.push(size);
    courseSplits.push(splits);
    courseTints.push(tints);
    courseHueShift.push(hueS);
  }

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Domain-warp both X and Y so hand-cut joints have subtle organic chisel undulation
      const wx = ((x + (fbmTile(u, v, 8, seed + 17, 3) - 0.5) * 11.0 * scale) % size + size) % size;
      const wy = ((y + (fbmTile(u, v, 8, seed + 43, 3) - 0.5) * 8.0 * scale) % size + size) % size;

      let rIdx = 0;
      while (rIdx < courses - 1 && wy >= courseYBounds[rIdx + 1]) rIdx++;
      const by0 = courseYBounds[rIdx];
      const by1 = courseYBounds[rIdx + 1];
      const ly = Math.min(wy - by0, by1 - wy);

      const splits = courseSplits[rIdx];
      const tints = courseTints[rIdx];
      const hueS = courseHueShift[rIdx];
      let bIdx = 0;
      while (bIdx < splits.length - 2 && wx >= splits[bIdx + 1]) bIdx++;
      const lx = Math.min(wx - splits[bIdx], splits[bIdx + 1] - wx);
      const edgeDist = Math.min(lx, ly);

      const fine = fbmTile(u, v, 16, seed + 5, 4);
      const streak = fbmTile(u * 2, v * 0.5, 6, seed + 29, 3);
      const pit = tileNoise(u * 64, v * 64, 64, seed + 71);
      const jointW = (2.4 + (fine - 0.5) * 1.8) * scale;
      const isJoint = edgeDist < jointW;
      const bevel = Math.min(1, Math.max(0, (edgeDist - jointW) / (7.5 * scale)));

      const idx = (y * size + x) * 4;
      if (isJoint) {
        const m = 0.78 + fine * 0.24;
        imgA.data[idx] = Math.min(255, Math.round(jointCol.r * 255 * m));
        imgA.data[idx + 1] = Math.min(255, Math.round(jointCol.g * 255 * m));
        imgA.data[idx + 2] = Math.min(255, Math.round(jointCol.b * 255 * m));
        imgA.data[idx + 3] = 255;
        imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = 248;
        imgR.data[idx + 3] = 255;
        imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = 22;
        imgH.data[idx + 3] = 255;
      } else {
        const tint = tints[bIdx] ?? 0;
        const hs = hueS[bIdx] ?? 0;
        const rain = streak > 0.62 ? (streak - 0.62) * 0.30 : 0;
        const pitDark = pit < 0.09 ? 0.85 : 1.0;
        const ao = 0.86 + 0.14 * bevel;
        const lum = (0.91 + (fine - 0.5) * 0.22 + tint - rain) * ao * pitDark;

        imgA.data[idx] = Math.min(255, Math.max(0, Math.round(baseCol.r * 255 * lum * (1 + hs))));
        imgA.data[idx + 1] = Math.min(255, Math.max(0, Math.round(baseCol.g * 255 * lum * (1 + hs * 0.2))));
        imgA.data[idx + 2] = Math.min(255, Math.max(0, Math.round(baseCol.b * 255 * lum * (1 - hs * 0.6))));
        imgA.data[idx + 3] = 255;

        // Physically varied weathered limestone roughness (0.66–0.97)
        const rv = Math.min(248, Math.max(168, Math.round(202 + (0.5 - fine) * 48 + (1 - bevel) * 34 + (pit < 0.09 ? 18 : 0))));
        imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = rv;
        imgR.data[idx + 3] = 255;

        const hv = Math.min(255, Math.max(36, Math.round((120 + bevel * 98 + (fine - 0.5) * 38) * (pit < 0.09 ? 0.68 : 1.0))));
        imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = hv;
        imgH.data[idx + 3] = 255;
      }
    }
  }

  ctxA.putImageData(imgA, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  ctxH.putImageData(imgH, 0, 0);
  return {
    map: finalizeTexture(cAlb, true, 1, 1),
    roughnessMap: finalizeTexture(cRough, false, 1, 1),
    normalMap: finalizeTexture(heightToNormalCanvas(cH, 3.0), false, 1, 1),
  };
}

/** 1024×1024 sunlit Roman pale-grey & buff-cream limestone flagstone street paving + normal map. */
export function createRomanFlagstoneKit(seed: number, size = 1024) {
  const rand = createSeededRandom(seed);
  const [cAlb, ctxA] = makeCanvas(size);
  const [cRough, ctxR] = makeCanvas(size);
  const [cH, ctxH] = makeCanvas(size);

  const imgA = ctxA.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);
  const imgH = ctxH.createImageData(size, size);

  const rows = 5;
  const rh = size / rows;
  const scale = size / 512;
  const palette = [
    new THREE.Color('#cfc7b8'),
    new THREE.Color('#c2b7a3'),
    new THREE.Color('#d6cec0'),
    new THREE.Color('#b8ae9a'),
    new THREE.Color('#cbc2b2'),
  ];
  const seamCol = new THREE.Color('#7f7460');

  const splitsList: number[][] = [];
  const colList: THREE.Color[][] = [];
  for (let r = 0; r < rows; r++) {
    const sp: number[] = [0];
    const cl: THREE.Color[] = [];
    let x = 0;
    while (x < size - 64 * scale) {
      x += (82 + rand() * 78) * scale;
      if (x < size - 48 * scale) sp.push(Math.round(x));
      cl.push(palette[Math.floor(rand() * palette.length)]);
    }
    sp.push(size);
    cl.push(palette[Math.floor(rand() * palette.length)]);
    splitsList.push(sp);
    colList.push(cl);
  }

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const rIdx = Math.min(rows - 1, Math.floor(y / rh));
    const ly = y - rIdx * rh;
    const sp = splitsList[rIdx];
    const cl = colList[rIdx];

    for (let x = 0; x < size; x++) {
      const u = x / size;
      const warpX = (fbmTile(u, v, 8, seed + 11, 2) - 0.5) * 9.0 * scale;
      const wx = ((x + warpX) % size + size) % size;

      let bIdx = 0;
      while (bIdx < sp.length - 2 && wx >= sp[bIdx + 1]) bIdx++;
      const lx = Math.min(wx - sp[bIdx], sp[bIdx + 1] - wx);
      const vy = Math.min(ly, rh - ly);
      const edge = Math.min(lx, vy);

      const grain = fbmTile(u, v, 12, seed + 33, 4);
      const dust = fbmTile(u, v, 4, seed + 61, 3);
      const idx = (y * size + x) * 4;

      if (edge < 3.6 * scale) {
        const d = 0.80 + grain * 0.22;
        imgA.data[idx] = Math.min(255, Math.round(seamCol.r * 255 * d));
        imgA.data[idx + 1] = Math.min(255, Math.round(seamCol.g * 255 * d));
        imgA.data[idx + 2] = Math.min(255, Math.round(seamCol.b * 255 * d));
        imgA.data[idx + 3] = 255;
        imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = 248;
        imgR.data[idx + 3] = 255;
        imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = 22;
        imgH.data[idx + 3] = 255;
      } else {
        const c = cl[bIdx] ?? palette[0];
        const bevel = Math.min(1, (edge - 3.6 * scale) / (7.0 * scale));
        const lum = (0.88 + grain * 0.20 + (dust - 0.5) * 0.12) * (0.82 + 0.18 * bevel);
        imgA.data[idx] = Math.min(255, Math.max(0, Math.round(c.r * 255 * lum)));
        imgA.data[idx + 1] = Math.min(255, Math.max(0, Math.round(c.g * 255 * lum)));
        imgA.data[idx + 2] = Math.min(255, Math.max(0, Math.round(c.b * 255 * lum)));
        imgA.data[idx + 3] = 255;
        const rv = Math.round(140 + (1 - bevel) * 74 + (0.5 - grain) * 40);
        imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = Math.min(245, Math.max(105, rv));
        imgR.data[idx + 3] = 255;
        const hv = Math.min(255, Math.max(40, Math.round(115 + bevel * 105 + (grain - 0.5) * 34)));
        imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = hv;
        imgH.data[idx + 3] = 255;
      }
    }
  }

  ctxA.putImageData(imgA, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  ctxH.putImageData(imgH, 0, 0);
  return {
    map: finalizeTexture(cAlb, true, 1, 1),
    roughnessMap: finalizeTexture(cRough, false, 1, 1),
    normalMap: finalizeTexture(heightToNormalCanvas(cH, 2.8), false, 1, 1),
  };
}

/** 1024×1024 honed ivory-cream Carian travertine/marble + Sobel normal map. */
export function createHonedTravertineKit(seed: number, size = 1024) {
  const [cAlb, ctxA] = makeCanvas(size);
  const [cRough, ctxR] = makeCanvas(size);
  const [cH, ctxH] = makeCanvas(size);
  const imgA = ctxA.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);
  const imgH = ctxH.createImageData(size, size);
  const base = new THREE.Color('#e4dccb');
  const hStep = size / 4;
  const vStep = size / 2;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const isHJoint = y % hStep < 2;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const offset = Math.floor(y / hStep) % 2 === 1 ? vStep / 2 : 0;
      const isVJoint = (x + offset) % vStep < 2;
      const bed = fbmTile(u * 0.6, v * 4.0, 6, seed, 4);
      const pore = fbmTile(u * 2.0, v * 6.0, 12, seed + 19, 3);
      const fine = tileNoise(u * 32, v * 32, 32, seed + 47);

      const idx = (y * size + x) * 4;
      const poreDark = pore < 0.24 ? 0.89 : 1.0;
      const isJ = isHJoint || isVJoint;
      const jDark = isJ ? 0.80 : 1.0;
      const lum = (0.91 + (bed - 0.5) * 0.14 + (fine - 0.5) * 0.06) * poreDark * jDark;
      imgA.data[idx] = Math.min(255, Math.max(0, Math.round(base.r * 255 * lum)));
      imgA.data[idx + 1] = Math.min(255, Math.max(0, Math.round(base.g * 255 * lum)));
      imgA.data[idx + 2] = Math.min(255, Math.max(0, Math.round(base.b * 255 * lum)));
      imgA.data[idx + 3] = 255;

      const rv = Math.round(145 + (pore < 0.24 ? 64 : 0) + (0.5 - bed) * 44);
      imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = Math.min(230, Math.max(120, rv));
      imgR.data[idx + 3] = 255;

      const hv = isJ ? 50 : Math.round(190 + (bed - 0.5) * 28 - (pore < 0.24 ? 50 : 0));
      imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = Math.max(20, Math.min(255, hv));
      imgH.data[idx + 3] = 255;
    }
  }
  ctxA.putImageData(imgA, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  ctxH.putImageData(imgH, 0, 0);
  return {
    map: finalizeTexture(cAlb, true, 1, 1),
    roughnessMap: finalizeTexture(cRough, false, 1, 1),
    normalMap: finalizeTexture(heightToNormalCanvas(cH, 2.0), false, 1, 1),
  };
}

/** 1024×1024 veined marble slab paving with Sobel-baked bevel normal map. */
export function createMarblePavingKit(seed: number, size = 1024) {
  const rand = createSeededRandom(seed);
  const [cAlb, ctxA] = makeCanvas(size);
  const [cRough, ctxR] = makeCanvas(size);
  const [cH, ctxH] = makeCanvas(size);

  const imgA = ctxA.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);
  const imgH = ctxH.createImageData(size, size);

  const tiles = 4;
  const s = size / tiles;
  const scale = size / 512;
  const palette = [
    new THREE.Color('#e7e1d5'),
    new THREE.Color('#ded7c9'),
    new THREE.Color('#d6cfc1'),
    new THREE.Color('#e2dbd0'),
    new THREE.Color('#dad2c4'),
  ];
  const cellCol = Array.from({ length: tiles * tiles }, () => palette[Math.floor(rand() * palette.length)]);
  const cellOff = Array.from({ length: tiles * tiles }, () => rand() * 10);

  for (let y = 0; y < size; y++) {
    const r = Math.floor(y / s);
    const ly = y - r * s;
    for (let x = 0; x < size; x++) {
      const c = Math.floor(x / s);
      const lx = x - c * s;
      const edge = Math.min(lx, s - lx, ly, s - ly);
      const idx = (y * size + x) * 4;

      if (edge < 2.2 * scale) {
        // Softer dusty lime-mortar seam (eliminates heavy dark outline grid)
        imgA.data[idx] = 162; imgA.data[idx + 1] = 152; imgA.data[idx + 2] = 136; imgA.data[idx + 3] = 255;
        imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = 238; imgR.data[idx + 3] = 255;
        imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = 52; imgH.data[idx + 3] = 255;
      } else {
        const base = cellCol[r * tiles + c];
        const u = x / size;
        const v = y / size;
        const n = fbmTile(u, v, 6, seed + (r * 4 + c) * 7, 4);
        const veinWave = Math.sin((u * 8 + v * 5 + cellOff[r * tiles + c]) + n * 4.8);
        const vein = Math.pow(Math.max(0, 1 - Math.abs(veinWave) * 5.2), 2);
        const bev = Math.min(1, (edge - 2.2 * scale) / (4.5 * scale));
        const ao = 0.90 + 0.10 * bev;
        const centerDist = Math.hypot((lx - s * 0.5) / (s * 0.5), (ly - s * 0.5) / (s * 0.5));
        const trafficPolish = Math.max(0, 1 - centerDist * 0.9);

        imgA.data[idx] = Math.min(255, Math.max(0, Math.round((base.r * 255 * (0.94 + n * 0.12) - vein * 28) * ao)));
        imgA.data[idx + 1] = Math.min(255, Math.max(0, Math.round((base.g * 255 * (0.94 + n * 0.12) - vein * 29) * ao)));
        imgA.data[idx + 2] = Math.min(255, Math.max(0, Math.round((base.b * 255 * (0.94 + n * 0.12) - vein * 27) * ao)));
        imgA.data[idx + 3] = 255;

        // Foot-traffic satin marble polish in slab centers (0.41-0.60) vs dusty matte joints/edges (0.85-0.96)
        const rv = Math.round(112 + n * 38 - trafficPolish * 16 + (1 - bev) * 102);
        imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = Math.min(246, Math.max(100, rv));
        imgR.data[idx + 3] = 255;

        const hv = Math.round(145 + bev * 85 + (n - 0.5) * 14);
        imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = Math.min(255, hv);
        imgH.data[idx + 3] = 255;
      }
    }
  }
  ctxA.putImageData(imgA, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  ctxH.putImageData(imgH, 0, 0);
  return {
    map: finalizeTexture(cAlb, true, 1, 1),
    roughnessMap: finalizeTexture(cRough, false, 1, 1),
    normalMap: finalizeTexture(heightToNormalCanvas(cH, 2.2), false, 1, 1),
  };
}

/** 512×512 aged red-and-white Carian marble slabs (muted oxide-red, dusty cream, fine pitting & hand-cut joints). */
function createPolychromeMarbleKit(seed: number) {
  const size = 512;
  const rand = createSeededRandom(seed);
  const [cAlb, ctxA] = makeCanvas(size);
  const [cRough, ctxR] = makeCanvas(size);
  const [cH, ctxH] = makeCanvas(size);
  const imgA = ctxA.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);
  const imgH = ctxH.createImageData(size, size);

  const tiles = 4;
  const step = size / tiles;
  const cellTint = Array.from({ length: tiles * tiles }, () => 0.88 + rand() * 0.22);
  const cellOff = Array.from({ length: tiles * tiles }, () => rand() * 8);

  for (let y = 0; y < size; y++) {
    const r = Math.min(tiles - 1, Math.floor(y / step));
    const ly = y - r * step;
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const c = Math.min(tiles - 1, Math.floor(x / step));
      const lx = x - c * step;
      const u = x / size;
      const edge = Math.min(lx, step - lx, ly, step - ly);
      const cellIdx = r * tiles + c;
      const grain = fbmTile(u, v, 8, seed + cellIdx * 11, 4);
      const micro = fbmTile(u, v, 24, seed + 53, 3);
      const pit = tileNoise(u * 48, v * 48, 48, seed + 97);
      const idx = (y * size + x) * 4;

      if (edge < 2.2) {
        // Recessed dusty mortar seam
        const m = 0.78 + grain * 0.2;
        imgA.data[idx] = Math.round(112 * m);
        imgA.data[idx + 1] = Math.round(100 * m);
        imgA.data[idx + 2] = Math.round(88 * m);
        imgA.data[idx + 3] = 255;
        imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = 244;
        imgR.data[idx + 3] = 255;
        imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = 28;
        imgH.data[idx + 3] = 255;
      } else {
        const wave = Math.sin((u * 5 + v * 3.5 + cellOff[cellIdx]) * Math.PI + grain * 5.6);
        const vein = Math.pow(Math.max(0, 1 - Math.abs(wave) * 3.4), 2.1);
        const bevel = Math.min(1, (edge - 2.2) / 5.0);
        const ao = 0.86 + 0.14 * bevel;
        const pitDark = pit < 0.08 ? 0.86 : 1.0;
        const wear = (0.9 + (micro - 0.5) * 0.18) * cellTint[cellIdx] * ao * pitDark;

        // Muted weathered rose-oxide (142, 86, 76) blending into dusty cream veins (214, 204, 188)
        const baseR = 142 + (grain - 0.5) * 26;
        const baseG = 86 + (grain - 0.5) * 18;
        const baseB = 76 + (grain - 0.5) * 16;
        const rr = baseR * (1 - vein * 0.72) + 214 * (vein * 0.72);
        const gg = baseG * (1 - vein * 0.72) + 204 * (vein * 0.72);
        const bb = baseB * (1 - vein * 0.72) + 188 * (vein * 0.72);

        imgA.data[idx] = Math.min(255, Math.max(0, Math.round(rr * wear)));
        imgA.data[idx + 1] = Math.min(255, Math.max(0, Math.round(gg * wear)));
        imgA.data[idx + 2] = Math.min(255, Math.max(0, Math.round(bb * wear)));
        imgA.data[idx + 3] = 255;

        // Honed calcite veins (0.36-0.58) vs rough dusty mortar seams & pits (0.86-0.97)
        const rv = Math.round(108 + (0.5 - micro) * 38 - vein * 18 + (1 - bevel) * 96 + (pit < 0.08 ? 42 : 0));
        imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = Math.min(248, Math.max(92, rv));
        imgR.data[idx + 3] = 255;

        const hv = Math.round((130 + bevel * 88 + (micro - 0.5) * 28) * (pit < 0.08 ? 0.7 : 1.0));
        imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = Math.min(255, Math.max(32, hv));
        imgH.data[idx + 3] = 255;
      }
    }
  }
  ctxA.putImageData(imgA, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  ctxH.putImageData(imgH, 0, 0);
  return {
    map: finalizeTexture(cAlb, true, 1, 1),
    roughnessMap: finalizeTexture(cRough, false, 1, 1),
    normalMap: finalizeTexture(heightToNormalCanvas(cH, 2.4), false, 1, 1),
  };
}

function createFlutedColumnKit(size = 512, aniso = 8) {
  const [cAlb, ctxA] = makeCanvas(size);
  const [cRough, ctxR] = makeCanvas(size);
  const [cHeight, ctxH] = makeCanvas(size);
  const imgA = ctxA.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);
  const imgH = ctxH.createImageData(size, size);

  const flutes = 20;
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const fPhase = (u * flutes) % 1;
      const arris = Math.abs(fPhase - 0.5) * 2;
      const fluteH = Math.pow(arris, 1.45);
      const grain = fbmTile(u, v, 8, 99, 3);
      const idx = (y * size + x) * 4;

      // Centered around 1.0 so shaft luminance & hue match carved bases/capitals 1:1
      // (irregular drum joints are applied per-column in the shader!)
      const shade = 0.93 + fluteH * 0.12 + (grain - 0.5) * 0.05;
      imgA.data[idx] = Math.min(255, Math.round(234 * shade));
      imgA.data[idx + 1] = Math.min(255, Math.round(226 * shade));
      imgA.data[idx + 2] = Math.min(255, Math.round(210 * shade));
      imgA.data[idx + 3] = 255;

      // Concave flute channels trap dusty matte patina (0.78-0.92); convex arrises show satin polish (0.42-0.58)
      const rv = Math.min(238, Math.max(106, Math.round(212 - fluteH * 94 + (0.5 - grain) * 26)));
      imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = rv;
      imgR.data[idx + 3] = 255;

      const hv = Math.round(45 + fluteH * 195);
      imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = hv;
      imgH.data[idx + 3] = 255;
    }
  }
  ctxA.putImageData(imgA, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  ctxH.putImageData(imgH, 0, 0);
  return {
    map: finalizeTexture(cAlb, true, 1, 1, aniso),
    roughnessMap: finalizeTexture(cRough, false, 1, 1, aniso),
    normalMap: finalizeTexture(heightToNormalCanvas(cHeight, 3.4), false, 1, 1, aniso),
  };
}

/** Carved Carian ivory marble matching fluted column shafts 1:1 (bases, plinths, capitals & abaci). */
function createColumnMarbleTrimKit(seed: number, size = 512, aniso = 8) {
  const [cAlb, ctxA] = makeCanvas(size);
  const [cRough, ctxR] = makeCanvas(size);
  const [cHeight, ctxH] = makeCanvas(size);
  const imgA = ctxA.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);
  const imgH = ctxH.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const grain = fbmTile(u, v, 8, seed, 3);
      const vein = fbmTile(u * 2.0 + grain * 0.35, v * 1.5, 6, seed + 29, 3);
      const veinMask = Math.max(0, 1 - Math.abs(vein - 0.5) * 14.0);
      const shade = 0.985 + (grain - 0.5) * 0.06 - veinMask * 0.045;
      const idx = (y * size + x) * 4;
      imgA.data[idx] = Math.min(255, Math.max(0, Math.round(234 * shade)));
      imgA.data[idx + 1] = Math.min(255, Math.max(0, Math.round(226 * shade)));
      imgA.data[idx + 2] = Math.min(255, Math.max(0, Math.round(210 * shade)));
      imgA.data[idx + 3] = 255;

      // Hand-rubbed honed calcite roughness (0.44-0.68)
      const rv = Math.min(182, Math.max(108, Math.round(138 + (0.5 - grain) * 42 + veinMask * 24)));
      imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = rv;
      imgR.data[idx + 3] = 255;

      const hv = Math.min(255, Math.max(40, Math.round(165 + (grain - 0.5) * 36 - veinMask * 16)));
      imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = hv;
      imgH.data[idx + 3] = 255;
    }
  }
  ctxA.putImageData(imgA, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  ctxH.putImageData(imgH, 0, 0);
  return {
    map: finalizeTexture(cAlb, true, 1, 1, aniso),
    roughnessMap: finalizeTexture(cRough, false, 1, 1, aniso),
    normalMap: finalizeTexture(heightToNormalCanvas(cHeight, 1.4), false, 1, 1, aniso),
  };
}

/** 1024×1024 sun-baked Mediterranean imbrex & tegula terracotta roof tiles with deep overlap AO. */
export function createTerracottaKit(seed: number, repeatX = 6, repeatY = 2, size = 1024) {
  const rand = createSeededRandom(seed);
  const [cAlb, ctxA] = makeCanvas(size);
  const [cHeight, ctxH] = makeCanvas(size);
  const cols = 12;
  const rows = 8;
  const w = size / cols;
  const h = size / rows;

  for (let r = 0; r < rows; r++) {
    for (let i = 0; i < cols; i++) {
      const shade = (rand() - 0.5) * 34;
      const moss = rand() > 0.85 ? 10 : 0;
      const cr = Math.min(255, Math.max(0, 158 + shade - moss));
      const cg = Math.min(255, Math.max(0, 84 + shade * 0.56 + moss * 0.45));
      const cb = Math.min(255, Math.max(0, 54 + shade * 0.4));
      ctxA.fillStyle = `rgb(${Math.round(cr)},${Math.round(cg)},${Math.round(cb)})`;
      ctxA.fillRect(i * w, r * h, w, h);

      const hg = ctxH.createLinearGradient(i * w, 0, (i + 1) * w, 0);
      hg.addColorStop(0.0, '#282828');
      hg.addColorStop(0.28, '#f5f5f5');
      hg.addColorStop(0.56, '#282828');
      hg.addColorStop(1.0, '#969696');
      ctxH.fillStyle = hg;
      ctxH.fillRect(i * w, r * h, w, h);

      // Deep baked tile overlap shadow
      ctxA.fillStyle = 'rgba(28, 14, 10, 0.36)';
      ctxA.fillRect(i * w, r * h, w, 7);
      ctxH.fillStyle = '#181818';
      ctxH.fillRect(i * w, r * h, w, 7);

      ctxA.fillStyle = 'rgba(28, 14, 10, 0.22)';
      ctxA.fillRect(i * w, r * h, 4, h);
    }
  }
  return {
    map: finalizeTexture(cAlb, true, repeatX, repeatY),
    normalMap: finalizeTexture(heightToNormalCanvas(cHeight, 3.2), false, repeatX, repeatY),
  };
}

function createDomesticFacadeKit(seed: number, plasterHex: string) {
  const size = 512;
  const rand = createSeededRandom(seed);
  const [cAlb, ctxA] = makeCanvas(size);
  const [cH, ctxH] = makeCanvas(size);

  ctxA.fillStyle = plasterHex;
  ctxA.fillRect(0, 0, size, size);
  ctxH.fillStyle = '#bababa';
  ctxH.fillRect(0, 0, size, size);

  for (let i = 0; i < 1600; i++) {
    ctxA.fillStyle = rand() > 0.5 ? 'rgba(255,250,236,0.06)' : 'rgba(92,74,54,0.06)';
    ctxA.fillRect(rand() * size, rand() * size, 10 + rand() * 34, 8 + rand() * 24);
  }
  // Subtle plaster base plinth
  ctxA.fillStyle = '#b4a892';
  ctxA.fillRect(0, size - 72, size, 72);
  ctxA.fillStyle = '#978b76';
  ctxA.fillRect(0, size - 76, size, 6);
  ctxH.fillStyle = '#dcdcdc';
  ctxH.fillRect(0, size - 72, size, 72);

  // Subtle corner stone quoins
  for (let qy = 0; qy < size - 76; qy += 46) {
    const qLen = Math.floor(qy / 46) % 2 === 0 ? 28 : 18;
    ctxA.fillStyle = rand() > 0.5 ? '#c4b8a2' : '#bbb09a';
    ctxA.fillRect(0, qy, qLen, 42);
    ctxA.fillRect(size - qLen, qy, qLen, 42);
    ctxH.fillStyle = '#d4d4d4';
    ctxH.fillRect(0, qy, qLen, 42);
    ctxH.fillRect(size - qLen, qy, qLen, 42);
  }

  return {
    map: finalizeTexture(cAlb, true, 1, 1),
    normalMap: finalizeTexture(heightToNormalCanvas(cH, 2.0), false, 1, 1),
  };
}

function createOliveSprigTexture(params: ProceduralTextureParams = DEFAULT_TEXTURE_PARAMS): THREE.CanvasTexture {
  const size = 256;
  const rand = createSeededRandom(444 + Math.round(params.seed) % 97);
  const [canvas, ctx] = makeCanvas(size);
  ctx.clearRect(0, 0, size, size);

  const count = Math.round(185 * (0.9 + 0.15 * params.variation));
  for (let i = 0; i < count; i++) {
    const angle = rand() * Math.PI * 2;
    const rad = Math.pow(rand(), 0.65) * 108;
    const lx = 128 + Math.cos(angle) * rad;
    const ly = 128 + Math.sin(angle) * rad;
    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(rand() * Math.PI * 2);
    const tone = rand();
    ctx.fillStyle = tone < 0.35 ? '#7f8f68' : tone < 0.72 ? '#a3ad8c' : '#5d6e4b'; // silvery olive leaves
    ctx.beginPath();
    ctx.ellipse(0, 0, 15 + rand() * 8, 5.5 + rand() * 3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.mipmaps = buildAlphaPreservingMipmaps(canvas, 0.45);
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Dilates opaque RGB into transparent neighbors (eliminates dark bilinear fringes)
 * and builds coverage-preserving mip levels so thin alpha-masked foliage & grilles
 * remain visible at distance instead of eroding away.
 */
function buildAlphaPreservingMipmaps(canvas: HTMLCanvasElement, alphaTest: number): ImageData[] {
  const ctx = canvas.getContext('2d')!;
  const w0 = canvas.width;
  const h0 = canvas.height;
  const lvl0 = ctx.getImageData(0, 0, w0, h0);
  const d0 = lvl0.data;
  const thresh = Math.round(alphaTest * 255);

  // One-pass nearest-neighbor RGB bleed from opaque pixels into empty alpha pixels
  for (let pass = 0; pass < 2; pass++) {
    const copy = new Uint8ClampedArray(d0);
    for (let y = 0; y < h0; y++) {
      for (let x = 0; x < w0; x++) {
        const idx = (y * w0 + x) * 4;
        if (copy[idx + 3] > 20) continue;
        let sr = 0;
        let sg = 0;
        let sb = 0;
        let cnt = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= h0) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= w0) continue;
            const ni = (ny * w0 + nx) * 4;
            if (copy[ni + 3] > 20) {
              sr += copy[ni];
              sg += copy[ni + 1];
              sb += copy[ni + 2];
              cnt++;
            }
          }
        }
        if (cnt > 0) {
          d0[idx] = Math.round(sr / cnt);
          d0[idx + 1] = Math.round(sg / cnt);
          d0[idx + 2] = Math.round(sb / cnt);
        }
      }
    }
  }
  ctx.putImageData(lvl0, 0, 0);

  let targetPass = 0;
  for (let i = 0; i < w0 * h0; i++) {
    if (d0[i * 4 + 3] >= thresh) targetPass++;
  }
  const targetCoverage = targetPass / (w0 * h0);

  const mipmaps: ImageData[] = [lvl0];
  let prev = lvl0;
  while (prev.width > 1 || prev.height > 1) {
    const nw = Math.max(1, prev.width >> 1);
    const nh = Math.max(1, prev.height >> 1);
    const out = new ImageData(nw, nh);
    const pd = prev.data;
    const od = out.data;

    for (let y = 0; y < nh; y++) {
      for (let x = 0; x < nw; x++) {
        let sr = 0;
        let sg = 0;
        let sb = 0;
        let sa = 0;
        let wa = 0;
        for (let dy = 0; dy < 2; dy++) {
          const sy = Math.min(prev.height - 1, y * 2 + dy);
          for (let dx = 0; dx < 2; dx++) {
            const sx = Math.min(prev.width - 1, x * 2 + dx);
            const si = (sy * prev.width + sx) * 4;
            const a = pd[si + 3];
            sr += pd[si] * (a + 1);
            sg += pd[si + 1] * (a + 1);
            sb += pd[si + 2] * (a + 1);
            wa += a + 1;
            sa += a;
          }
        }
        const oi = (y * nw + x) * 4;
        od[oi] = Math.round(sr / wa);
        od[oi + 1] = Math.round(sg / wa);
        od[oi + 2] = Math.round(sb / wa);
        od[oi + 3] = Math.round(sa / 4);
      }
    }

    // Binary-search alpha scale so fraction passing alphaTest matches level-0 coverage
    if (nw >= 4 && nh >= 4 && targetCoverage > 0.01 && targetCoverage < 0.99) {
      let lo = 0.5;
      let hi = 4.0;
      const baseAlpha = new Uint8ClampedArray(nw * nh);
      for (let i = 0; i < nw * nh; i++) baseAlpha[i] = od[i * 4 + 3];
      for (let it = 0; it < 7; it++) {
        const mid = (lo + hi) * 0.5;
        let pass = 0;
        for (let i = 0; i < nw * nh; i++) {
          if (Math.min(255, baseAlpha[i] * mid) >= thresh) pass++;
        }
        if (pass / (nw * nh) < targetCoverage) lo = mid;
        else hi = mid;
      }
      const scale = (lo + hi) * 0.5;
      for (let i = 0; i < nw * nh; i++) {
        od[i * 4 + 3] = Math.min(255, Math.round(baseAlpha[i] * scale));
      }
    }

    mipmaps.push(out);
    prev = out;
  }

  return mipmaps;
}

/** Alpha-masked Mediterranean dry grass & phrygana herb tuft texture. */
function createGrassTuftTexture(params: ProceduralTextureParams = DEFAULT_TEXTURE_PARAMS): THREE.CanvasTexture {
  const size = 256;
  const rand = createSeededRandom(828 + Math.round(params.seed) % 97);
  const [canvas, ctx] = makeCanvas(size);
  ctx.clearRect(0, 0, size, size);

  const blades = Math.round(34 * (0.9 + 0.15 * params.variation));
  for (let i = 0; i < blades; i++) {
    const bx = 56 + rand() * 144;
    const lean = (rand() - 0.5) * 74;
    const h = 110 + rand() * 125;
    const col = rand();
    ctx.strokeStyle =
      col < 0.38 ? '#6d7844' : col < 0.72 ? '#8f8852' : '#4e5d34';
    ctx.lineWidth = 4.5 + rand() * 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bx, size - 4);
    ctx.quadraticCurveTo(bx + lean * 0.45, size - h * 0.55, bx + lean, size - h);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.mipmaps = buildAlphaPreservingMipmaps(canvas, 0.42);
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function createBronzeGrilleTexture(): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size);
  ctx.clearRect(0, 0, size, size);

  ctx.strokeStyle = '#735a34';
  ctx.lineWidth = 22;
  ctx.strokeRect(11, 11, size - 22, size - 22);

  ctx.strokeStyle = '#8b6d3f';
  ctx.lineWidth = 12;
  const step = 64;
  for (let o = -size; o <= size * 2; o += step) {
    ctx.beginPath(); ctx.moveTo(o, 0); ctx.lineTo(o + size, size); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(o, size); ctx.lineTo(o + size, 0); ctx.stroke();
  }
  ctx.fillStyle = '#a8874f';
  for (let y = 0; y <= size; y += step) {
    for (let x = 0; x <= size; x += step) {
      ctx.beginPath();
      ctx.arc(x, y, 7, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.mipmaps = buildAlphaPreservingMipmaps(canvas, 0.45);
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Baked charred charcoal chunks + molten amber ember-fissure maps so braziers keep legible detail in darkness. */
function createBrazierCoalsKit(params: ProceduralTextureParams = DEFAULT_TEXTURE_PARAMS) {
  const size = 256;
  const seed = Math.round(params.seed) + 911;
  const freq = Math.max(4, Math.round(8 * params.patternScale));
  const [cAlb, ctxA] = makeCanvas(size);
  const [cRough, ctxR] = makeCanvas(size);
  const [cEmis, ctxE] = makeCanvas(size);
  const imgA = ctxA.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);
  const imgE = ctxE.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const chunk = fbmTile(u, v, freq, seed, 3);
      const crack = fbmTile(u, v, freq * 2, seed + 41, 3);
      const fissure = Math.max(0, 1 - Math.abs(chunk - 0.5) * 7.2) * (0.6 + crack * 0.4);
      const heat = Math.min(1, fissure * (0.75 + params.variation * 0.55));
      const idx = (y * size + x) * 4;

      // Dark charcoal chunks with grey-ash highlights (readable even if emissive is dim)
      const ash = 0.72 + chunk * 0.65;
      imgA.data[idx] = Math.min(255, Math.round(44 * ash + heat * 90));
      imgA.data[idx + 1] = Math.min(255, Math.round(33 * ash + heat * 36));
      imgA.data[idx + 2] = Math.min(255, Math.round(28 * ash));
      imgA.data[idx + 3] = 255;

      // Matte charcoal (~0.92) vs slightly smoother molten fissures (~0.45)
      const rv = Math.round(234 - heat * 118);
      imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = rv;
      imgR.data[idx + 3] = 255;

      // Hot glowing orange-amber cracks fading cleanly to black on solid coal tops
      const glow = Math.pow(heat, 1.35);
      imgE.data[idx] = Math.min(255, Math.round(glow * 255));
      imgE.data[idx + 1] = Math.min(255, Math.round(Math.pow(glow, 1.55) * 205));
      imgE.data[idx + 2] = Math.min(255, Math.round(Math.pow(glow, 2.8) * 95));
      imgE.data[idx + 3] = 255;
    }
  }
  ctxA.putImageData(imgA, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  ctxE.putImageData(imgE, 0, 0);
  return {
    map: finalizeTexture(cAlb, true, 1, 1),
    roughnessMap: finalizeTexture(cRough, false, 1, 1),
    emissiveMap: finalizeTexture(cEmis, true, 1, 1),
  };
}

function createWearRoughnessTexture(seed: number, minV = 155, maxV = 242): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = makeCanvas(size);
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = fbmTile(x / size, y / size, 8, seed, 4);
      const rv = Math.round(minV + n * (maxV - minV));
      const idx = (y * size + x) * 4;
      img.data[idx] = img.data[idx + 1] = img.data[idx + 2] = rv;
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return finalizeTexture(c, false, 2, 2);
}

/** 1024×1024 natural weathered ancient Anatolian cedar ceiling planks (14 irregular widths, straight subtle grain, muted dusty seams). */
function createTimberPlankKit(seed: number, rBase = 118, gBase = 98, bBase = 78, size = 1024) {
  const rand = createSeededRandom(seed);
  const [cAlb, ctxA] = makeCanvas(size);
  const [cH, ctxH] = makeCanvas(size);
  const [cR, ctxR] = makeCanvas(size);
  const imgA = ctxA.createImageData(size, size);
  const imgH = ctxH.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);

  const planks = 14;
  const rawWeights = Array.from({ length: planks }, () => 0.68 + rand() * 0.64);
  const weightSum = rawWeights.reduce((a, b) => a + b, 0);
  const bounds: number[] = [0];
  let acc = 0;
  for (let p = 0; p < planks; p++) {
    acc += rawWeights[p];
    bounds.push(p === planks - 1 ? size : Math.round((acc / weightSum) * size));
  }

  const hasButt = Array.from({ length: planks }, () => rand() > 0.48);
  const buttX = Array.from({ length: planks }, () => Math.round((0.18 + rand() * 0.64) * size));
  const toneA = Array.from({ length: planks }, () => 0.90 + rand() * 0.20);
  const toneB = Array.from({ length: planks }, () => 0.90 + rand() * 0.20);
  const seedOff = Array.from({ length: planks }, (_, p) => seed + p * 23);
  const scale = size / 512;

  for (let y = 0; y < size; y++) {
    let pIdx = 0;
    while (pIdx < planks - 1 && y >= bounds[pIdx + 1]) pIdx++;
    const y0 = bounds[pIdx];
    const y1 = bounds[pIdx + 1];
    const seamY = Math.min(y - y0, y1 - y);
    const v = y / size;
    const pSeed = seedOff[pIdx];

    for (let x = 0; x < size; x++) {
      const u = x / size;
      const bx = buttX[pIdx];
      const useButt = hasButt[pIdx];
      const seamX = useButt ? Math.min(Math.abs(x - bx), size - Math.abs(x - bx)) : size;
      const tone = useButt && x >= bx ? toneB[pIdx] : toneA[pIdx];

      const isPlankSeam = seamY < 1.8 * scale * 0.5 + 0.9;
      const isButtSeam = useButt && seamX < 1.5;
      const edgeFade = Math.min(1, Math.min(seamY, seamX) / (5.5 * scale));

      // Straight subtle anisotropic cedar fiber grain (ZERO wavy cartoon zebra stripes!)
      const fiberCoarse = fbmTile(u * 1.5, v * 16.0, 8, pSeed, 3);
      const fiberFine = fbmTile(u * 2.0, v * 32.0, 12, pSeed + 41, 3);
      const agePatch = fbmTile(u, v, 4, seed + 131, 3);
      const grain = (fiberCoarse - 0.5) * 0.14 + (fiberFine - 0.5) * 0.08 + (agePatch - 0.5) * 0.10;

      const idx = (y * size + x) * 4;
      if (isPlankSeam || isButtSeam) {
        const seamShade = isPlankSeam ? 0.68 : 0.74;
        const n = 0.92 + fiberFine * 0.14;
        imgA.data[idx] = Math.min(255, Math.max(0, Math.round(rBase * seamShade * n)));
        imgA.data[idx + 1] = Math.min(255, Math.max(0, Math.round(gBase * seamShade * n)));
        imgA.data[idx + 2] = Math.min(255, Math.max(0, Math.round(bBase * seamShade * n)));
        imgA.data[idx + 3] = 255;
        imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = isPlankSeam ? 76 : 94;
        imgH.data[idx + 3] = 255;
        imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = 248;
        imgR.data[idx + 3] = 255;
      } else {
        const dustBevel = 0.93 + 0.07 * edgeFade;
        const lum = tone * (1.0 + grain) * dustBevel;
        imgA.data[idx] = Math.min(255, Math.max(0, Math.round(rBase * lum)));
        imgA.data[idx + 1] = Math.min(255, Math.max(0, Math.round(gBase * lum)));
        imgA.data[idx + 2] = Math.min(255, Math.max(0, Math.round(bBase * lum)));
        imgA.data[idx + 3] = 255;

        const hv = Math.min(255, Math.max(82, Math.round(132 + edgeFade * 54 + grain * 60)));
        imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = hv;
        imgH.data[idx + 3] = 255;

        // Seasoned cedar grain roughness (0.58-0.93): smoother resinous streaks vs matte dusty seams
        const rv = Math.min(242, Math.max(146, Math.round(188 + (0.5 - fiberCoarse) * 58 + (1 - edgeFade) * 36)));
        imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = rv;
        imgR.data[idx + 3] = 255;
      }
    }
  }
  ctxA.putImageData(imgA, 0, 0);
  ctxH.putImageData(imgH, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  return {
    map: finalizeTexture(cAlb, true, 1, 1),
    normalMap: finalizeTexture(heightToNormalCanvas(cH, 1.9), false, 1, 1),
    roughnessMap: finalizeTexture(cR, false, 1, 1),
  };
}

/** 1024×1024 solid adze-hewn cedar beam timber with continuous longitudinal grain (ZERO plank seams or butt-joint grids). */
function createHewnBeamKit(seed: number, rBase = 92, gBase = 74, bBase = 56, size = 1024) {
  const rand = createSeededRandom(seed);
  const [cAlb, ctxA] = makeCanvas(size);
  const [cH, ctxH] = makeCanvas(size);
  const [cR, ctxR] = makeCanvas(size);
  const imgA = ctxA.createImageData(size, size);
  const imgH = ctxH.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);

  const knots = Array.from({ length: 4 }, () => ({
    x: rand() * size,
    y: rand() * size,
    rx: (28 + rand() * 30) * (size / 512),
    ry: (10 + rand() * 11) * (size / 512),
  }));

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const fiberA = fbmTile(u * 1.25, v * 14.0, 8, seed, 4);
      const fiberB = fbmTile(u * 2.5, v * 28.0, 12, seed + 37, 3);
      const adze = fbmTile(u * 8.0, v * 2.0, 6, seed + 79, 2);
      const weather = fbmTile(u, v, 4, seed + 149, 3);

      let knotDark = 1.0;
      let knotDrop = 0;
      for (let k = 0; k < knots.length; k++) {
        const kn = knots[k];
        const dx = Math.min(Math.abs(x - kn.x), size - Math.abs(x - kn.x)) / kn.rx;
        const dy = Math.min(Math.abs(y - kn.y), size - Math.abs(y - kn.y)) / kn.ry;
        const d = Math.hypot(dx, dy);
        if (d < 1.0) {
          knotDark = Math.min(knotDark, 0.72 + d * 0.28);
          knotDrop = Math.max(knotDrop, (1.0 - d) * 34);
        }
      }

      const lum = (0.94 + (fiberA - 0.5) * 0.16 + (fiberB - 0.5) * 0.09 + (adze - 0.5) * 0.07 + (weather - 0.5) * 0.12) * knotDark;
      const idx = (y * size + x) * 4;
      imgA.data[idx] = Math.min(255, Math.max(0, Math.round(rBase * lum)));
      imgA.data[idx + 1] = Math.min(255, Math.max(0, Math.round(gBase * lum)));
      imgA.data[idx + 2] = Math.min(255, Math.max(0, Math.round(bBase * lum)));
      imgA.data[idx + 3] = 255;

      const hv = Math.min(255, Math.max(54, Math.round(168 + (fiberA - 0.5) * 42 + (adze - 0.5) * 28 - knotDrop)));
      imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = hv;
      imgH.data[idx + 3] = 255;

      // Seasoned cedar grain roughness (0.53-0.91): resinous summerwood bands vs rough adze-split knots/pores
      const rv = Math.min(234, Math.max(136, Math.round(176 + (0.5 - fiberA) * 52 + (0.5 - fiberB) * 24 + (knotDrop > 0 ? 36 : 0))));
      imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = rv;
      imgR.data[idx + 3] = 255;
    }
  }
  ctxA.putImageData(imgA, 0, 0);
  ctxH.putImageData(imgH, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  return {
    map: finalizeTexture(cAlb, true, 1, 1),
    normalMap: finalizeTexture(heightToNormalCanvas(cH, 2.0), false, 1, 1),
    roughnessMap: finalizeTexture(cR, false, 1, 1),
  };
}

function createMosaicFloorKit() {
  const size = 512;
  const rand = createSeededRandom(808);
  const [cAlb, ctx] = makeCanvas(size);
  const [cH, ctxH] = makeCanvas(size);
  ctx.fillStyle = '#ddd4c1';
  ctx.fillRect(0, 0, size, size);
  ctxH.fillStyle = '#c8c8c8';
  ctxH.fillRect(0, 0, size, size);

  ctx.strokeStyle = '#33302c'; ctx.lineWidth = 22; ctx.strokeRect(24, 24, size - 48, size - 48);
  ctx.strokeStyle = '#a85d3d'; ctx.lineWidth = 10; ctx.strokeRect(48, 48, size - 96, size - 96);
  ctx.strokeStyle = '#c89b54'; ctx.lineWidth = 6; ctx.strokeRect(64, 64, size - 128, size - 128);

  const mid = size / 2;
  ctx.beginPath(); ctx.arc(mid, mid, 128, 0, Math.PI * 2); ctx.strokeStyle = '#33302c'; ctx.lineWidth = 12; ctx.stroke();
  ctx.beginPath(); ctx.arc(mid, mid, 108, 0, Math.PI * 2); ctx.strokeStyle = '#a85d3d'; ctx.lineWidth = 8; ctx.stroke();
  for (let p = 0; p < 12; p++) {
    ctx.save(); ctx.translate(mid, mid); ctx.rotate((p / 12) * Math.PI * 2);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(22, -46); ctx.lineTo(0, -96); ctx.lineTo(-22, -46); ctx.closePath();
    ctx.fillStyle = p % 3 === 0 ? '#33302c' : p % 3 === 1 ? '#a85d3d' : '#c89b54';
    ctx.fill(); ctx.restore();
  }
  ctx.beginPath(); ctx.arc(mid, mid, 24, 0, Math.PI * 2); ctx.fillStyle = '#ddd4c1'; ctx.fill(); ctx.strokeStyle = '#33302c'; ctx.lineWidth = 5; ctx.stroke();

  const [cR, ctxR] = makeCanvas(size);
  ctxR.fillStyle = 'rgb(112,112,112)';
  ctxR.fillRect(0, 0, size, size);
  const step = 8;
  ctx.strokeStyle = 'rgba(70,62,52,0.14)'; ctx.lineWidth = 1;
  ctxH.strokeStyle = '#606060'; ctxH.lineWidth = 1;
  ctxR.strokeStyle = 'rgb(232,232,232)'; ctxR.lineWidth = 1.5;
  for (let g = 0; g <= size; g += step) {
    ctx.beginPath(); ctx.moveTo(g, 0); ctx.lineTo(g, size); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, g); ctx.lineTo(size, g); ctx.stroke();
    ctxH.beginPath(); ctxH.moveTo(g, 0); ctxH.lineTo(g, size); ctxH.stroke();
    ctxH.beginPath(); ctxH.moveTo(0, g); ctxH.lineTo(size, g); ctxH.stroke();
    ctxR.beginPath(); ctxR.moveTo(g, 0); ctxR.lineTo(g, size); ctxR.stroke();
    ctxR.beginPath(); ctxR.moveTo(0, g); ctxR.lineTo(size, g); ctxR.stroke();
  }
  for (let k = 0; k < 500; k++) {
    const gx = Math.floor(rand() * (size / step)) * step;
    const gy = Math.floor(rand() * (size / step)) * step;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,250,240,0.08)' : 'rgba(40,32,24,0.07)';
    ctx.fillRect(gx, gy, step, step);
    const rv = Math.round(92 + rand() * 44);
    ctxR.fillStyle = `rgb(${rv},${rv},${rv})`;
    ctxR.fillRect(gx, gy, step, step);
  }
  return {
    map: finalizeTexture(cAlb, true, 1, 1),
    roughnessMap: finalizeTexture(cR, false, 1, 1),
    normalMap: finalizeTexture(heightToNormalCanvas(cH, 1.8), false, 1, 1),
  };
}

function createContactAoTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128);
  const g = ctx.createRadialGradient(64, 64, 12, 64, 64, 62);
  g.addColorStop(0.0, 'rgba(18, 15, 10, 0.48)');
  g.addColorStop(0.55, 'rgba(18, 15, 10, 0.18)');
  g.addColorStop(1.0, 'rgba(18, 15, 10, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createConfidenceTexture(code: 'A' | 'B' | 'C' | 'D' | 'null'): THREE.CanvasTexture {
  const meta = getConfidenceMeta(code === 'null' ? null : code);
  const [canvas, ctx] = makeCanvas(128);
  ctx.fillStyle = meta.color;
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 6;
  if (meta.pattern === 'stripe-light') {
    for (let x = -128; x < 256; x += 32) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + 128, 128); ctx.stroke(); }
  } else if (meta.pattern === 'stripe-diagonal') {
    for (let x = -128; x < 256; x += 20) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + 128, 128); ctx.stroke(); }
  } else if (meta.pattern === 'crosshatch') {
    for (let x = -128; x < 256; x += 24) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + 128, 128); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + 128, 0); ctx.lineTo(x, 128); ctx.stroke();
    }
  } else if (meta.pattern === 'dotted') {
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    for (let y = 16; y < 128; y += 32) for (let x = 16; x < 128; x += 32) { ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.fill(); }
  }
  return finalizeTexture(canvas, true, 3, 3);
}

export function createGrayVeinedShaftKit(seed: number) {
  const size = 256;
  const [cAlb, ctxA] = makeCanvas(size);
  const imgA = ctxA.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const n = fbmTile(u, v, 5, seed, 4);
      const wave = Math.sin((u * 4 + v * 7) * Math.PI + n * 5.2);
      const vein = Math.pow(Math.max(0, 1 - Math.abs(wave) * 3.8), 2);
      const idx = (y * size + x) * 4;
      const lum = 198 + n * 24 - vein * 42;
      imgA.data[idx] = Math.round(lum * 0.96);
      imgA.data[idx + 1] = Math.round(lum * 0.98);
      imgA.data[idx + 2] = Math.round(Math.min(255, lum * 1.02));
      imgA.data[idx + 3] = 255;
    }
  }
  ctxA.putImageData(imgA, 0, 0);
  return { map: finalizeTexture(cAlb, true, 1, 1) };
}

function createOpusSectileVestibuleKit(size = 512, aniso = 8) {
  const rand = createSeededRandom(919);
  const [cAlb, ctx] = makeCanvas(size);
  const [cH, ctxH] = makeCanvas(size);
  const [cR, ctxR] = makeCanvas(size);
  const s = size / 512;
  ctx.fillStyle = '#e8e2d5'; ctx.fillRect(0, 0, size, size);
  ctxH.fillStyle = '#585858'; ctxH.fillRect(0, 0, size, size);
  ctxR.fillStyle = 'rgb(232,232,232)'; ctxR.fillRect(0, 0, size, size);

  ctx.strokeStyle = '#313235'; ctx.lineWidth = 18 * s; ctx.strokeRect(18 * s, 18 * s, size - 36 * s, size - 36 * s);
  ctxH.strokeStyle = '#d4d4d4'; ctxH.lineWidth = 18 * s; ctxH.strokeRect(18 * s, 18 * s, size - 36 * s, size - 36 * s);
  ctxR.strokeStyle = 'rgb(104,104,104)'; ctxR.lineWidth = 18 * s; ctxR.strokeRect(18 * s, 18 * s, size - 36 * s, size - 36 * s);

  ctx.strokeStyle = '#9c4c40'; ctx.lineWidth = 10 * s; ctx.strokeRect(38 * s, 38 * s, size - 76 * s, size - 76 * s);
  ctxH.strokeStyle = '#cccccc'; ctxH.lineWidth = 10 * s; ctxH.strokeRect(38 * s, 38 * s, size - 76 * s, size - 76 * s);
  ctxR.strokeStyle = 'rgb(112,112,112)'; ctxR.lineWidth = 10 * s; ctxR.strokeRect(38 * s, 38 * s, size - 76 * s, size - 76 * s);

  const palette = ['#dedad0', '#8f9296', '#9b4b3e', '#323438', '#c8c0b4', '#a87d6d'];
  const grid = 8;
  const cell = (size - 104 * s) / grid;
  for (let r = 0; r < grid; r++) {
    for (let c = 0; c < grid; c++) {
      const cx = 52 * s + c * cell;
      const cy = 52 * s + r * cell;
      const inset = 3.5 * s;
      ctx.fillStyle = palette[Math.floor(rand() * palette.length)];
      const rv = Math.round(88 + rand() * 44);
      ctxH.fillStyle = '#d8d8d8';
      ctxR.fillStyle = `rgb(${rv},${rv},${rv})`;
      if ((r + c) % 3 === 0) {
        [ctx, ctxH, ctxR].forEach((k) => {
          k.beginPath();
          k.moveTo(cx + cell * 0.5, cy + inset);
          k.lineTo(cx + cell - inset, cy + cell * 0.5);
          k.lineTo(cx + cell * 0.5, cy + cell - inset);
          k.lineTo(cx + inset, cy + cell * 0.5);
          k.closePath();
          k.fill();
        });
      } else {
        ctx.fillRect(cx + inset, cy + inset, cell - inset * 2, cell - inset * 2);
        ctxH.fillRect(cx + inset, cy + inset, cell - inset * 2, cell - inset * 2);
        ctxR.fillRect(cx + inset, cy + inset, cell - inset * 2, cell - inset * 2);
      }
    }
  }
  const mx = size * 0.44;
  const my = size * 0.52;
  ctx.fillStyle = '#e8e2d5'; ctx.fillRect(mx - 62 * s, my - 62 * s, 124 * s, 124 * s);
  ctxH.fillStyle = '#dcdcdc'; ctxH.fillRect(mx - 62 * s, my - 62 * s, 124 * s, 124 * s);
  ctxR.fillStyle = 'rgb(102,102,102)'; ctxR.fillRect(mx - 62 * s, my - 62 * s, 124 * s, 124 * s);
  ctx.strokeStyle = '#323438'; ctx.lineWidth = 8 * s; ctx.strokeRect(mx - 58 * s, my - 58 * s, 116 * s, 116 * s);
  [ctx, ctxH, ctxR].forEach((k) => {
    k.beginPath();
    k.moveTo(mx, my - 46 * s);
    k.lineTo(mx + 46 * s, my);
    k.lineTo(mx, my + 46 * s);
    k.lineTo(mx - 46 * s, my);
    k.closePath();
    if (k === ctx) k.fillStyle = '#9b4b3e';
    else if (k === ctxH) k.fillStyle = '#e4e4e4';
    else k.fillStyle = 'rgb(94,94,94)';
    k.fill();
  });
  ctx.strokeStyle = '#e8e2d5'; ctx.lineWidth = 3 * s; ctx.stroke();

  return {
    map: finalizeTexture(cAlb, true, 1, 1, aniso),
    roughnessMap: finalizeTexture(cR, false, 1, 1, aniso),
    normalMap: finalizeTexture(heightToNormalCanvas(cH, 2.0), false, 1, 1, aniso),
  };
}

/** Coordinated oxidized antique bronze PBR set (burnished bare metal vs matte dielectric verdigris patina). */
function createBronzePatinaKit(seed: number, size = 512, aniso = 8) {
  const [cAlb, ctxA] = makeCanvas(size);
  const [cMet, ctxM] = makeCanvas(size);
  const [cRgh, ctxR] = makeCanvas(size);
  const [cH, ctxH] = makeCanvas(size);
  const imgA = ctxA.createImageData(size, size);
  const imgM = ctxM.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);
  const imgH = ctxH.createImageData(size, size);

  const bare = new THREE.Color('#c29456');
  const cuprite = new THREE.Color('#4c3824');
  const verdigris = new THREE.Color('#4c6b5c');

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const macro = fbmTile(u, v, 6, seed, 4);
      const pit = fbmTile(u, v, 18, seed + 37, 3);
      const hammered = fbmTile(u, v, 12, seed + 71, 2);
      const ox = Math.min(1, Math.max(0, (macro - 0.36) * 2.1 + (0.45 - pit) * 0.55));
      const verd = Math.min(1, Math.max(0, (ox - 0.56) * 2.4));

      const r = bare.r * (1 - ox) + cuprite.r * ox * (1 - verd) + verdigris.r * verd;
      const g = bare.g * (1 - ox) + cuprite.g * ox * (1 - verd) + verdigris.g * verd;
      const b = bare.b * (1 - ox) + cuprite.b * ox * (1 - verd) + verdigris.b * verd;
      const idx = (y * size + x) * 4;
      imgA.data[idx] = Math.min(255, Math.max(0, Math.round(r * 255 * (0.9 + hammered * 0.2))));
      imgA.data[idx + 1] = Math.min(255, Math.max(0, Math.round(g * 255 * (0.9 + hammered * 0.2))));
      imgA.data[idx + 2] = Math.min(255, Math.max(0, Math.round(b * 255 * (0.9 + hammered * 0.2))));
      imgA.data[idx + 3] = 255;

      // Conductive metal (0.95) on rubbed bronze -> dielectric (0.11) in oxidized patina
      const mv = Math.round(242 * (1 - ox * 0.72) * (1 - verd * 0.6) + 28 * verd);
      imgM.data[idx] = imgM.data[idx + 1] = imgM.data[idx + 2] = Math.min(248, Math.max(24, mv));
      imgM.data[idx + 3] = 255;

      // Roughness: burnished bronze (0.23-0.35) -> chalky verdigris (0.82-0.95)
      const rv = Math.round(62 + hammered * 26 + ox * 108 + verd * 62);
      imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = Math.min(242, Math.max(58, rv));
      imgR.data[idx + 3] = 255;

      const hv = Math.round(148 + (hammered - 0.5) * 48 - (pit < 0.3 ? 44 : 0) + verd * 20);
      imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = Math.min(255, Math.max(28, hv));
      imgH.data[idx + 3] = 255;
    }
  }
  ctxA.putImageData(imgA, 0, 0);
  ctxM.putImageData(imgM, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  ctxH.putImageData(imgH, 0, 0);
  return {
    map: finalizeTexture(cAlb, true, 2, 2, aniso),
    metalnessMap: finalizeTexture(cMet, false, 2, 2, aniso),
    roughnessMap: finalizeTexture(cRgh, false, 2, 2, aniso),
    normalMap: finalizeTexture(heightToNormalCanvas(cH, 2.2), false, 2, 2, aniso),
  };
}

/** Coordinated unbleached Mediterranean woven flax linen kit (canopies & ship sails). */
function createWovenLinenKit(seed: number, size = 512, aniso = 8) {
  const [cAlb, ctxA] = makeCanvas(size);
  const [cRgh, ctxR] = makeCanvas(size);
  const [cH, ctxH] = makeCanvas(size);
  const imgA = ctxA.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);
  const imgH = ctxH.createImageData(size, size);
  const warpFreq = size / 4;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const wA = Math.sin(u * Math.PI * 2 * warpFreq);
      const wB = Math.sin(v * Math.PI * 2 * warpFreq);
      const checker = (Math.floor(u * warpFreq) + Math.floor(v * warpFreq)) % 2;
      const yarn = checker === 0 ? wA * 0.65 - wB * 0.25 : wB * 0.65 - wA * 0.25;
      const slub = fbmTile(u, v, 8, seed, 3);
      const sunBleach = 1.0 - 0.14 * Math.hypot(u - 0.5, v - 0.5);
      const seam = Math.abs((u * 4) % 1 - 0.5) < 0.008 ? 0.84 : 1.0;
      const shade = (0.94 + yarn * 0.07 + (slub - 0.5) * 0.09) * sunBleach * seam;

      const idx = (y * size + x) * 4;
      imgA.data[idx] = Math.min(255, Math.max(0, Math.round(233 * shade)));
      imgA.data[idx + 1] = Math.min(255, Math.max(0, Math.round(223 * shade)));
      imgA.data[idx + 2] = Math.min(255, Math.max(0, Math.round(199 * shade)));
      imgA.data[idx + 3] = 255;

      // Matte textile fiber roughness (0.85-0.98)
      const rv = Math.round(226 + (0.5 - yarn) * 18 + (1 - seam) * 18);
      imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = Math.min(250, Math.max(216, rv));
      imgR.data[idx + 3] = 255;

      const hv = Math.round(132 + yarn * 56 + (slub - 0.5) * 28 - (1 - seam) * 42);
      imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = Math.min(255, Math.max(36, hv));
      imgH.data[idx + 3] = 255;
    }
  }
  ctxA.putImageData(imgA, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  ctxH.putImageData(imgH, 0, 0);
  return {
    map: finalizeTexture(cAlb, true, 2, 2, aniso),
    roughnessMap: finalizeTexture(cRgh, false, 2, 2, aniso),
    normalMap: finalizeTexture(heightToNormalCanvas(cH, 2.0), false, 2, 2, aniso),
  };
}

/** Subtle hand-blown Roman glass ripple normal + salt-haze roughness map. */
function createBlownGlassKit(seed: number, size = 256, aniso = 8) {
  const [cRgh, ctxR] = makeCanvas(size);
  const [cH, ctxH] = makeCanvas(size);
  const imgR = ctxR.createImageData(size, size);
  const imgH = ctxH.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const ripple = fbmTile(u, v * 2.0, 5, seed, 3);
      const haze = fbmTile(u, v, 8, seed + 41, 3);
      const idx = (y * size + x) * 4;
      const rv = Math.round(14 + haze * 38);
      imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = Math.min(52, Math.max(14, rv));
      imgR.data[idx + 3] = 255;
      const hv = Math.round(128 + (ripple - 0.5) * 64);
      imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = Math.min(255, Math.max(0, hv));
      imgH.data[idx + 3] = 255;
    }
  }
  ctxR.putImageData(imgR, 0, 0);
  ctxH.putImageData(imgH, 0, 0);
  return {
    roughnessMap: finalizeTexture(cRgh, false, 1, 1, aniso),
    normalMap: finalizeTexture(heightToNormalCanvas(cH, 1.4), false, 1, 1, aniso),
  };
}

/** Dedicated kiln-fired porous clay bisque PBR set for procedural tegula/imbrex roof tiles (never Plaster007!). */
function createFiredTerracottaClayKit(seed: number, size = 512, aniso = 8) {
  const [cAlb, ctxA] = makeCanvas(size);
  const [cRgh, ctxR] = makeCanvas(size);
  const [cH, ctxH] = makeCanvas(size);
  const imgA = ctxA.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);
  const imgH = ctxH.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const clay = fbmTile(u, v, 8, seed, 4);
      const stria = fbmTile(u * 4.0, v * 0.6, 6, seed + 19, 3);
      const grog = tileNoise(u * 64, v * 64, 64, seed + 61);
      const efflor = Math.max(0, (fbmTile(u, v, 5, seed + 97, 3) - 0.68) * 1.6);
      const lum = 0.88 + (clay - 0.5) * 0.24 + (stria - 0.5) * 0.1 - (grog < 0.08 ? 0.16 : 0);

      const idx = (y * size + x) * 4;
      const rr = (194 * lum) * (1 - efflor * 0.35) + 216 * (efflor * 0.35);
      const gg = (118 * lum) * (1 - efflor * 0.35) + 206 * (efflor * 0.35);
      const bb = (84 * lum) * (1 - efflor * 0.35) + 188 * (efflor * 0.35);
      imgA.data[idx] = Math.min(255, Math.max(0, Math.round(rr)));
      imgA.data[idx + 1] = Math.min(255, Math.max(0, Math.round(gg)));
      imgA.data[idx + 2] = Math.min(255, Math.max(0, Math.round(bb)));
      imgA.data[idx + 3] = 255;

      // Semi-vitrified kiln sheen (0.66) vs chalky porous clay & efflorescence (0.92)
      const rv = Math.round(172 + (0.5 - clay) * 40 + efflor * 48 + (grog < 0.08 ? 30 : 0));
      imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = Math.min(236, Math.max(168, rv));
      imgR.data[idx + 3] = 255;

      const hv = Math.round(142 + (stria - 0.5) * 48 + (clay - 0.5) * 32 - (grog < 0.08 ? 52 : 0));
      imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = Math.min(255, Math.max(24, hv));
      imgH.data[idx + 3] = 255;
    }
  }
  ctxA.putImageData(imgA, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  ctxH.putImageData(imgH, 0, 0);
  return {
    map: finalizeTexture(cAlb, true, 1, 1, aniso),
    roughnessMap: finalizeTexture(cRgh, false, 1, 1, aniso),
    normalMap: finalizeTexture(heightToNormalCanvas(cH, 2.4), false, 1, 1, aniso),
  };
}

export function createMaterialKit(
  params: ProceduralTextureParams = DEFAULT_TEXTURE_PARAMS,
  qualityPreset: MaterialQuality = 'balanced'
): MaterialKit {
  const textures: THREE.Texture[] = [];
  const materials: THREE.Material[] = [];
  const track = <T extends THREE.Texture>(t: T): T => { textures.push(t); return t; };
  const trackMat = <T extends THREE.Material>(m: T): T => { materials.push(m); return m; };
  const seedOff = Math.round(params.seed) % 997;
  const pVar = Math.max(0, Math.min(1.5, params.variation));
  const heroSize = qualityPreset === 'low' ? 512 : 1024;
  const midSize = qualityPreset === 'low' ? 256 : 512;
  const aniso = qualityPreset === 'low' ? 2 : qualityPreset === 'high' ? 16 : 8;
  const normalFadeRange: [number, number] =
    qualityPreset === 'low' ? [28, 95] : qualityPreset === 'high' ? [65, 220] : [45, 165];

  // Real scanned CC0 PBR sets (ambientCG) + weathered irregular Carian ashlar masonry
  const travertine = loadPbr('Travertine009', 1, 1, track, aniso);
  const flagstone = loadPbr('PavingStones138', 1, 1, track, aniso);
  const roof = loadPbr('RoofingTiles012A', 1, 1, track, aniso);
  const plaster = loadPbr('Plaster007', 1, 1, track, aniso);
  const rock = loadPbr('Rock051', 1, 1, track, aniso);

  const ashlarWall = createAshlarKit(101 + seedOff, '#c9bda7', '#8a7e6b', 6, heroSize);
  const ashlarPale = createAshlarKit(209 + seedOff, '#dfd8c8', '#a49b8a', 4, heroSize);
  const marblePaving = createMarblePavingKit(404 + seedOff, heroSize);
  const polyMarble = createPolychromeMarbleKit(333 + seedOff);
  const fluted = createFlutedColumnKit(midSize, aniso);
  const colTrim = createColumnMarbleTrimKit(99 + seedOff, midSize, aniso);
  const opusSectile = createOpusSectileVestibuleKit(midSize, aniso);
  const domWarm = createDomesticFacadeKit(611 + seedOff, '#e4d8c0');
  const domOchre = createDomesticFacadeKit(622 + seedOff, '#cfa778');
  const timber = createHewnBeamKit(505 + seedOff, 92, 74, 56, heroSize);
  const ceiling = createTimberPlankKit(515 + seedOff, 118, 98, 78, heroSize);
  const mosaic = createMosaicFloorKit();
  const bronzePatina = createBronzePatinaKit(701 + seedOff, midSize, aniso);
  const wovenLinen = createWovenLinenKit(801 + seedOff, midSize, aniso);
  const blownGlass = createBlownGlassKit(851 + seedOff, qualityPreset === 'low' ? 128 : 256, aniso);
  const firedClay = createFiredTerracottaClayKit(901 + seedOff, midSize, aniso);
  const oliveSprite = track(createOliveSprigTexture(params));
  const grassTex = track(createGrassTuftTexture(params));
  const bronzeGrilleTex = track(createBronzeGrilleTexture());
  const brazierCoals = createBrazierCoalsKit(params);
  const bronzeWearRoughTex = track(createWearRoughnessTexture(733 + seedOff, 128, Math.min(220, Math.round(175 + pVar * 26))));
  const aoTex = track(createContactAoTexture());

  [
    ashlarWall.map, ashlarWall.roughnessMap, ashlarWall.normalMap,
    ashlarPale.map, ashlarPale.roughnessMap, ashlarPale.normalMap,
    marblePaving.map, marblePaving.roughnessMap, marblePaving.normalMap,
    polyMarble.map, polyMarble.roughnessMap, polyMarble.normalMap,
    fluted.map, fluted.roughnessMap, fluted.normalMap,
    colTrim.map, colTrim.roughnessMap, colTrim.normalMap,
    opusSectile.map, opusSectile.roughnessMap, opusSectile.normalMap,
    domWarm.map, domWarm.normalMap,
    domOchre.map, domOchre.normalMap,
    timber.map, timber.normalMap, timber.roughnessMap,
    ceiling.map, ceiling.normalMap, ceiling.roughnessMap,
    mosaic.map, mosaic.roughnessMap, mosaic.normalMap,
    bronzePatina.map, bronzePatina.metalnessMap, bronzePatina.roughnessMap, bronzePatina.normalMap,
    wovenLinen.map, wovenLinen.roughnessMap, wovenLinen.normalMap,
    blownGlass.roughnessMap, blownGlass.normalMap,
    firedClay.map, firedClay.roughnessMap, firedClay.normalMap,
    brazierCoals.map, brazierCoals.roughnessMap, brazierCoals.emissiveMap,
  ].forEach(track);

  const confTexA = track(createConfidenceTexture('A'));
  const confTexB = track(createConfidenceTexture('B'));
  const confTexC = track(createConfidenceTexture('C'));
  const confTexD = track(createConfidenceTexture('D'));
  const confTexN = track(createConfidenceTexture('null'));

  return {
    limestoneWall: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: ashlarWall.map, roughnessMap: ashlarWall.roughnessMap,
      roughness: 0.96, metalness: 0.0, envMapIntensity: 0.58,
    }), {
      key: 'ashlar-wall-v8',
      worldBox: { tileMeters: 3.6, normalMap: ashlarWall.normalMap, normalStrength: 1.15, patinaStrength: 0.20, minRoughness: 0.64, normalFadeRange },
      basalDamp: { strength: 0.14 },
      fresnelRim: { color: [0.96, 0.91, 0.80], strength: 0.04, power: 4.4 },
      bakedGI: { bounceColor: [0.94, 0.80, 0.56], strength: 0.13 },
    })),
    limestoneDark: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: flagstone.map, color: '#9d9485', roughnessMap: flagstone.roughnessMap,
      roughness: 0.96, metalness: 0.0, envMapIntensity: 0.52,
    }), {
      key: 'ashlar-dark-v8',
      worldBox: { tileMeters: 2.5, normalMap: flagstone.normalMap, normalStrength: 1.25, patinaStrength: 0.20, minRoughness: 0.68, normalFadeRange },
      basalDamp: { strength: 0.16 },
      bakedGI: { bounceColor: [0.88, 0.76, 0.54], strength: 0.10 },
    })),
    limestoneTrim: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: travertine.map, color: '#ebe4d6', roughnessMap: travertine.roughnessMap,
      roughness: 0.94, metalness: 0.0, envMapIntensity: 0.56,
    }), {
      key: 'travertine-trim-v8',
      worldBox: { tileMeters: 1.8, normalMap: travertine.normalMap, normalStrength: 0.95, patinaStrength: 0.1, minRoughness: 0.62, normalFadeRange },
      sss: { color: [1.0, 0.92, 0.76], strength: 0.14 },
      fresnelRim: { color: [1.0, 0.96, 0.86], strength: 0.05, power: 4.0 },
      bakedGI: { bounceColor: [0.96, 0.84, 0.62], strength: 0.12 },
    })),
    dressedPaleStone: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: ashlarPale.map, roughnessMap: ashlarPale.roughnessMap,
      roughness: 0.94, metalness: 0.0, envMapIntensity: 0.58,
    }), {
      key: 'dressed-pale-stone-v4',
      worldBox: { tileMeters: 2.4, normalMap: ashlarPale.normalMap, normalStrength: 0.95, patinaStrength: 0.14, minRoughness: 0.64, normalFadeRange },
      bakedGI: { bounceColor: [0.94, 0.82, 0.60], strength: 0.11 },
    })),
    agoraMarblePaving: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: marblePaving.map, color: '#f2ece0', roughnessMap: marblePaving.roughnessMap,
      roughness: 0.96, metalness: 0.0, envMapIntensity: 0.78,
    }), {
      key: 'marble-paving-v9',
      worldBox: { tileMeters: 3.6, normalMap: marblePaving.normalMap, normalStrength: 0.85, patinaStrength: 0.14, minRoughness: 0.38, normalFadeRange },
    })),
    agoraMarbleColumn: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: fluted.map, color: '#ede7da', roughnessMap: fluted.roughnessMap,
      normalMap: fluted.normalMap, normalScale: new THREE.Vector2(0.76, 0.76),
      roughness: 1.0, metalness: 0.0, envMapIntensity: 0.72,
    }), {
      key: 'marble-col-v9',
      columnDrums: true,
      sss: { color: [1.0, 0.92, 0.76], strength: 0.14 },
      fresnelRim: { color: [1.0, 0.96, 0.88], strength: 0.06, power: 4.0 },
      bakedGI: { bounceColor: [0.96, 0.84, 0.62], strength: 0.14 },
    })),
    agoraMarbleShaftGray: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: fluted.map, color: '#e8e2d6', roughnessMap: fluted.roughnessMap,
      normalMap: fluted.normalMap, normalScale: new THREE.Vector2(0.76, 0.76),
      roughness: 1.0, metalness: 0.0, envMapIntensity: 0.72,
    }), {
      key: 'marble-gray-v9',
      columnDrums: true,
      sss: { color: [0.98, 0.94, 0.84], strength: 0.12 },
      fresnelRim: { color: [0.98, 0.96, 0.90], strength: 0.06, power: 4.0 },
      bakedGI: { bounceColor: [0.94, 0.84, 0.64], strength: 0.12 },
    })),
    columnMarbleTrim: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: colTrim.map, color: '#ede7da', roughnessMap: colTrim.roughnessMap,
      normalMap: colTrim.normalMap, normalScale: new THREE.Vector2(0.48, 0.48),
      roughness: 1.0, metalness: 0.0, envMapIntensity: 0.72,
    }), {
      key: 'col-marble-trim-v2',
      sss: { color: [1.0, 0.92, 0.76], strength: 0.14 },
      fresnelRim: { color: [1.0, 0.96, 0.88], strength: 0.06, power: 4.0 },
      bakedGI: { bounceColor: [0.96, 0.84, 0.62], strength: 0.14 },
    })),
    opusSectileVestibule: trackMat(new THREE.MeshStandardMaterial({
      map: opusSectile.map, roughnessMap: opusSectile.roughnessMap,
      normalMap: opusSectile.normalMap, normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 1.0, metalness: 0.0, envMapIntensity: 0.82,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    })),
    polychromeAccentMarble: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: polyMarble.map, roughnessMap: polyMarble.roughnessMap,
      roughness: 0.96, metalness: 0.0, envMapIntensity: 0.82,
    }), {
      key: 'poly-marble-v8',
      worldBox: { tileMeters: 3.2, normalMap: polyMarble.normalMap, normalStrength: 1.0, patinaStrength: 0.16, minRoughness: 0.36, normalFadeRange },
      sss: { color: [0.95, 0.74, 0.64], strength: 0.04 },
    })),
    plasterWarm: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: plaster.map, roughnessMap: plaster.roughnessMap, color: '#eadfc8', roughness: 0.98, metalness: 0.0, envMapIntensity: 0.46,
    }), {
      key: 'plaster-warm-v6',
      worldBox: { tileMeters: 2.4, normalMap: plaster.normalMap, normalStrength: 0.9, patinaStrength: 0.12, minRoughness: 0.86, normalFadeRange },
      basalDamp: { strength: 0.12 },
    })),
    plasterOchre: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: plaster.map, roughnessMap: plaster.roughnessMap, color: '#d6ac7c', roughness: 0.98, metalness: 0.0, envMapIntensity: 0.46,
    }), {
      key: 'plaster-ochre-v6',
      worldBox: { tileMeters: 2.4, normalMap: plaster.normalMap, normalStrength: 0.9, patinaStrength: 0.12, minRoughness: 0.86, normalFadeRange },
      basalDamp: { strength: 0.12 },
    })),
    domesticFacadeWarm: trackMat(new THREE.MeshStandardMaterial({
      map: domWarm.map, normalMap: domWarm.normalMap, normalScale: new THREE.Vector2(0.85, 0.85), roughness: 0.92, metalness: 0.0, envMapIntensity: 0.46,
    })),
    domesticFacadeOchre: trackMat(new THREE.MeshStandardMaterial({
      map: domOchre.map, normalMap: domOchre.normalMap, normalScale: new THREE.Vector2(0.85, 0.85), roughness: 0.92, metalness: 0.0, envMapIntensity: 0.46,
    })),
    terracottaRoof: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: roof.map, roughnessMap: roof.roughnessMap, color: '#f0dccb',
      roughness: 0.94, metalness: 0.0, envMapIntensity: 0.58,
    }), {
      key: 'terracotta-roof-v6',
      worldBox: { tileMeters: 1.5, normalMap: roof.normalMap, normalStrength: 1.2, patinaStrength: 0.12, minRoughness: 0.66, normalFadeRange },
    })),
    timberDark: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: timber.map, roughnessMap: timber.roughnessMap,
      roughness: 0.94, metalness: 0.0, envMapIntensity: 0.62,
    }), {
      key: 'timber-dark-v9',
      worldBox: { tileMeters: 4.2, normalMap: timber.normalMap, normalStrength: 0.85, patinaStrength: 0.20, minRoughness: 0.52, normalFadeRange },
      woodAniso: true,
      bakedGI: { bounceColor: [0.95, 0.80, 0.56], strength: 0.20 },
      fresnelRim: { color: [0.96, 0.82, 0.60], strength: 0.12, power: 3.4 },
    })),
    timberCeiling: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: ceiling.map, roughnessMap: ceiling.roughnessMap,
      roughness: 0.95, metalness: 0.0, envMapIntensity: 0.45,
    }), {
      key: 'timber-ceil-v8',
      worldBox: { tileMeters: 6.4, normalMap: ceiling.normalMap, normalStrength: 0.78, patinaStrength: 0.24, minRoughness: 0.72, normalFadeRange },
      bakedGI: { bounceColor: [0.96, 0.82, 0.56], strength: 0.24 },
    })),
    darkRecess: trackMat(new THREE.MeshStandardMaterial({ color: '#1b1612', roughness: 0.98, metalness: 0.0, envMapIntensity: 0.2 })),
    bronzeHardware: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: bronzePatina.map,
      metalnessMap: bronzePatina.metalnessMap,
      roughnessMap: bronzePatina.roughnessMap,
      normalMap: bronzePatina.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      color: '#ffffff',
      roughness: 1.0,
      metalness: 1.0,
      envMapIntensity: 1.15,
    }), {
      key: 'bronze-hw-v7',
      patinaMetal: true,
      fresnelRim: { color: [0.98, 0.84, 0.58], strength: 0.10, power: 3.2 },
    })),
    linenCanopy: trackMat(enhanceArchitecturalMaterial(new THREE.MeshPhysicalMaterial({
      map: wovenLinen.map,
      roughnessMap: wovenLinen.roughnessMap,
      normalMap: wovenLinen.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      color: '#f4ede0',
      roughness: 1.0,
      metalness: 0.0,
      sheen: 0.48,
      sheenRoughness: 0.84,
      sheenColor: new THREE.Color('#f7eedb'),
      envMapIntensity: 0.55,
      side: THREE.DoubleSide,
    }), {
      key: 'linen-woven-v6',
      sss: { color: [1.0, 0.92, 0.72], strength: 0.56 },
    })),
    stoneRoad: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: flagstone.map, roughnessMap: flagstone.roughnessMap,
      roughness: 0.95, metalness: 0.0, envMapIntensity: 0.46,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }), {
      key: 'roman-flagstone-v8',
      worldBox: { tileMeters: 2.4, normalMap: flagstone.normalMap, normalStrength: 1.0, patinaStrength: 0.16, minRoughness: 0.68, normalFadeRange },
    })),
    interpretivePath: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: flagstone.map, color: '#ddd1b8', roughnessMap: flagstone.roughnessMap, roughness: 0.95, metalness: 0.0, envMapIntensity: 0.42,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }), {
      key: 'interp-path-v8',
      worldBox: { tileMeters: 3.0, normalMap: flagstone.normalMap, normalStrength: 0.9, patinaStrength: 0.2, minRoughness: 0.74, normalFadeRange },
    })),
    mosaicFloor: trackMat(new THREE.MeshStandardMaterial({
      map: mosaic.map, roughnessMap: mosaic.roughnessMap,
      normalMap: mosaic.normalMap, normalScale: new THREE.Vector2(0.62, 0.62),
      roughness: 1.0, metalness: 0.0, envMapIntensity: 0.82,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    })),
    theatreStone: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: travertine.map, roughnessMap: travertine.roughnessMap, color: '#dcd4c4', roughness: 0.92, metalness: 0.0, envMapIntensity: 0.64,
    }), {
      key: 'theatre-stone-v6',
      worldBox: { tileMeters: 2.2, normalMap: travertine.normalMap, normalStrength: 0.9, patinaStrength: 0.14, minRoughness: 0.56, normalFadeRange },
      bakedGI: { bounceColor: [0.94, 0.84, 0.66], strength: 0.12 },
    })),
    quayStone: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: flagstone.map, color: '#c8bfb0', roughnessMap: flagstone.roughnessMap,
      roughness: 0.95, metalness: 0.0, envMapIntensity: 0.70,
    }), {
      key: 'quay-stone-v8',
      worldBox: { tileMeters: 2.4, normalMap: flagstone.normalMap, normalStrength: 1.1, patinaStrength: 0.2, minRoughness: 0.56, normalFadeRange },
      waterlineWetness: { seaY: 0.0, splashHeight: 0.95 },
    })),
    foliageCanopy: trackMat(new THREE.MeshStandardMaterial({ color: '#536841', roughness: 0.9, metalness: 0.0, envMapIntensity: 0.45 })),
    foliageOliveSprite: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: oliveSprite, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.82, metalness: 0.0, envMapIntensity: 0.48,
    }), {
      key: 'olive-sss-v5',
      sss: { color: [0.76, 0.88, 0.42], strength: 0.52 },
    })),
    foliageCypress: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: oliveSprite, color: '#4d6b40', alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.88, metalness: 0.0, envMapIntensity: 0.44,
    }), {
      key: 'cypress-sss-v5',
      sss: { color: [0.46, 0.65, 0.28], strength: 0.24 },
    })),
    foliageScrub: trackMat(new THREE.MeshStandardMaterial({
      map: oliveSprite, color: '#9aa27c', alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.92, metalness: 0.0, envMapIntensity: 0.42,
    })),
    foliageTrunk: trackMat(new THREE.MeshStandardMaterial({
      map: timber.map, color: '#7a634d', roughness: 0.95, metalness: 0.0, envMapIntensity: 0.42,
    })),
    grassTuft: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: grassTex, color: '#e4d6a2', alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.88, metalness: 0.0, envMapIntensity: 0.44,
    }), {
      key: 'grass-sss-v5',
      sss: { color: [0.85, 0.84, 0.42], strength: 0.45 },
    })),
    boulderRock: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      color: '#ffffff', roughness: 0.90, metalness: 0.0, envMapIntensity: 0.46,
    }), {
      key: 'boulder-triplanar-v5',
      triplanarRock: true,
    })),
    masonryLimestone: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: travertine.map, roughnessMap: travertine.roughnessMap, color: '#e2dac7', vertexColors: true,
      roughness: 0.96, metalness: 0.0, envMapIntensity: 0.56,
    }), {
      key: 'masonry-limestone-vc-v2',
      worldBox: { tileMeters: 2.0, normalMap: travertine.normalMap, normalStrength: 0.95, patinaStrength: 0.16, minRoughness: 0.66, normalFadeRange },
      basalDamp: { strength: 0.14 },
      bakedGI: { bounceColor: [0.94, 0.80, 0.56], strength: 0.12 },
    })),
    housePlaster: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: plaster.map, roughnessMap: plaster.roughnessMap, color: '#eadfc8', vertexColors: true,
      roughness: 0.98, metalness: 0.0, envMapIntensity: 0.46,
    }), {
      key: 'house-plaster-vc-v2',
      worldBox: { tileMeters: 2.4, normalMap: plaster.normalMap, normalStrength: 0.9, patinaStrength: 0.14, minRoughness: 0.86, normalFadeRange },
      basalDamp: { strength: 0.12 },
    })),
    houseTimber: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: timber.map, roughnessMap: timber.roughnessMap, color: '#ffffff', vertexColors: true,
      roughness: 0.94, metalness: 0.0, envMapIntensity: 0.58,
    }), {
      key: 'house-timber-vc-v2',
      worldBox: { tileMeters: 2.6, normalMap: timber.normalMap, normalStrength: 0.85, patinaStrength: 0.2, minRoughness: 0.54, normalFadeRange },
      woodAniso: true,
    })),
    houseRoof: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: firedClay.map, roughnessMap: firedClay.roughnessMap, color: '#d9b8a2', vertexColors: true,
      roughness: 0.94, metalness: 0.0, envMapIntensity: 0.58,
    }), {
      key: 'house-roof-vc-v2',
      worldBox: { tileMeters: 1.2, normalMap: firedClay.normalMap, normalStrength: 0.95, patinaStrength: 0.14, minRoughness: 0.66, normalFadeRange },
    })),
    fracturedRock: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: rock.map, roughnessMap: rock.roughnessMap, color: '#dad2c2', vertexColors: true,
      roughness: 0.96, metalness: 0.0, envMapIntensity: 0.64,
    }), {
      key: 'fractured-rock-vc-v2',
      worldBox: { tileMeters: 2.4, normalMap: rock.normalMap, normalStrength: 1.15, patinaStrength: 0.20, minRoughness: 0.60, normalFadeRange },
    })),
    // Fast Fresnel clearcoat glass (ZERO extra full-scene render pass on Low/Balanced!)
    romanGlass: trackMat(new THREE.MeshPhysicalMaterial({
      color: '#bfe0d9',
      roughnessMap: blownGlass.roughnessMap,
      normalMap: blownGlass.normalMap,
      normalScale: new THREE.Vector2(0.16, 0.16),
      transparent: true,
      opacity: 0.44,
      clearcoat: 0.85,
      clearcoatRoughness: 0.08,
      ior: 1.52,
      roughness: 1.0,
      metalness: 0.0,
      envMapIntensity: 1.35,
      side: THREE.DoubleSide,
      depthWrite: false,
    })),
    // True refractive transmission glass (High preset only, half-res buffer)
    romanGlassTransmissive: trackMat(new THREE.MeshPhysicalMaterial({
      color: '#e0f2ee',
      roughnessMap: blownGlass.roughnessMap,
      normalMap: blownGlass.normalMap,
      normalScale: new THREE.Vector2(0.18, 0.18),
      transmission: 0.88,
      opacity: 1.0,
      transparent: true,
      ior: 1.52,
      thickness: 0.35,
      roughness: 1.0,
      metalness: 0.0,
      envMapIntensity: 1.35,
      attenuationColor: new THREE.Color('#8ec8bc'),
      attenuationDistance: 1.5,
      side: THREE.DoubleSide,
    })),
    bronzeGrille: trackMat(new THREE.MeshStandardMaterial({
      map: bronzeGrilleTex,
      metalnessMap: bronzePatina.metalnessMap,
      roughnessMap: bronzeWearRoughTex,
      normalMap: bronzePatina.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      alphaTest: 0.45,
      side: THREE.DoubleSide,
      metalness: 0.95,
      roughness: 0.9,
      envMapIntensity: 1.1,
    })),
    brazierEmber: trackMat(new THREE.MeshStandardMaterial({
      map: brazierCoals.map,
      roughnessMap: brazierCoals.roughnessMap,
      emissiveMap: brazierCoals.emissiveMap,
      color: '#ffffff',
      emissive: new THREE.Color('#ff5e18'),
      emissiveIntensity: 1.55,
      roughness: 0.94,
      metalness: 0.0,
      toneMapped: true,
    })),
    oliveDepthMat: trackMat(new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: oliveSprite,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
    })),
    cypressDepthMat: trackMat(new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: oliveSprite,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
    })),
    scrubDepthMat: trackMat(new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: oliveSprite,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
    })),
    grassDepthMat: trackMat(new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: grassTex,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
    })),
    bronzeGrilleDepthMat: trackMat(new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: bronzeGrilleTex,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
    })),
    contactAo: trackMat(new THREE.MeshBasicMaterial({
      map: aoTex, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    })),
    evidenceWire: trackMat(new THREE.MeshBasicMaterial({ color: '#f59e0b', wireframe: true, transparent: true, opacity: 0.78 })),
    confidenceMaterials: {
      A: trackMat(new THREE.MeshStandardMaterial({ map: confTexA, roughness: 0.72, metalness: 0.0 })),
      B: trackMat(new THREE.MeshStandardMaterial({ map: confTexB, roughness: 0.72, metalness: 0.0 })),
      C: trackMat(new THREE.MeshStandardMaterial({ map: confTexC, roughness: 0.72, metalness: 0.0 })),
      D: trackMat(new THREE.MeshStandardMaterial({ map: confTexD, roughness: 0.72, metalness: 0.0 })),
      null: trackMat(new THREE.MeshStandardMaterial({ map: confTexN, roughness: 0.72, metalness: 0.0 })),
    },
    dispose: () => {
      textures.forEach((t) => t.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}

export function pickConfidenceMaterial(kit: MaterialKit, c: Confidence): THREE.MeshStandardMaterial {
  return kit.confidenceMaterials[c ?? 'null'];
}
