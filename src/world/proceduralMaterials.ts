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
  agoraMarblePaving: THREE.MeshStandardMaterial;
  agoraMarbleColumn: THREE.MeshStandardMaterial;
  agoraMarbleShaftGray: THREE.MeshStandardMaterial;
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
  linenCanopy: THREE.MeshStandardMaterial;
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
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 8;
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
  track: <T extends THREE.Texture>(t: T) => T
) {
  const loader = new THREE.TextureLoader();
  const base = `${import.meta.env.BASE_URL}textures/${name}`;
  const prep = (tex: THREE.Texture, isColor: boolean) => {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = 8;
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

interface ArchitecturalEnhanceOpts {
  key: string;
  worldBox?: { tileMeters: number; normalMap?: THREE.Texture; normalStrength?: number; patinaStrength?: number };
  triplanarRock?: boolean;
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

function enhanceArchitecturalMaterial(
  mat: THREE.MeshStandardMaterial,
  opts: ArchitecturalEnhanceOpts
): THREE.MeshStandardMaterial {
  const tileM = opts.worldBox?.tileMeters ?? 3.2;
  const patinaS = opts.worldBox?.patinaStrength ?? 0.22;
  const normalMap = opts.worldBox?.normalMap ?? null;
  const normalStrength = opts.worldBox?.normalStrength ?? 1.1;
  const useWBox = Boolean(opts.worldBox);
  const useTri = Boolean(opts.triplanarRock);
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
         varying vec3 vBoxWNorm;`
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
         vBoxWNorm = normalize( mat3( modelMatrix ) * boxN );`
      );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
       varying vec3 vBoxWPos;
       varying vec3 vBoxWNorm;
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
             roughnessFactor *= texelRoughness.g;
           #endif
           {
             vec2 wbRNCoord = vBoxWPos.xz + vec2(vBoxWPos.y * 0.45, -vBoxWPos.y * 0.35);
             float wbRNoise = snTwoScale(wbRNCoord, uNoiseSeed + 59.0, 0.06 * uPatternScale, 0.36 * uPatternScale, 0.40);
             roughnessFactor = clamp(roughnessFactor + (wbRNoise - 0.5) * 0.14 * uPatternVariation, 0.05, 1.0);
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
             float wbFade = 1.0 - smoothstep(45.0, 180.0, length(cameraPosition - vBoxWPos));
             vec3 vPerturbed = normalize(mat3(viewMatrix) * wPerturbed);
             normal = normalize(mix(normal, vPerturbed, wbFade));
           }`
        );
      }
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

/** 1024×1024 sunlit Carian Greek/Roman isodomic ashlar limestone with Sobel-baked normal map & crevice AO. */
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
  const rh = size / courses;
  const scale = size / 512;

  const courseSplits: number[][] = [];
  const courseTints: number[][] = [];
  for (let r = 0; r < courses; r++) {
    const splits: number[] = [0];
    const tints: number[] = [];
    let x = 0;
    const isHeaderCourse = r % 3 === 1;
    while (x < size - 48 * scale) {
      x += (isHeaderCourse ? 72 + rand() * 58 : 108 + rand() * 94) * scale;
      if (x < size - 36 * scale) splits.push(Math.round(x));
      tints.push((rand() - 0.5) * 0.14);
    }
    splits.push(size);
    tints.push((rand() - 0.5) * 0.14);
    courseSplits.push(splits);
    courseTints.push(tints);
  }

  for (let y = 0; y < size; y++) {
    const rIdx = Math.min(courses - 1, Math.floor(y / rh));
    const ly = y - rIdx * rh;
    const splits = courseSplits[rIdx];
    const tints = courseTints[rIdx];
    const v = y / size;

    for (let x = 0; x < size; x++) {
      let bIdx = 0;
      while (bIdx < splits.length - 2 && x >= splits[bIdx + 1]) bIdx++;
      const bx0 = splits[bIdx];
      const bx1 = splits[bIdx + 1];
      const lx = Math.min(x - bx0, bx1 - x);
      const vDist = Math.min(ly, rh - ly);
      const edgeDist = Math.min(lx, vDist);

      const u = x / size;
      const fine = fbmTile(u, v, 16, seed + 5, 4);
      const streak = fbmTile(u * 2, v * 0.5, 6, seed + 29, 3);
      const pit = tileNoise(u * 64, v * 64, 64, seed + 71);
      const isJoint = edgeDist < 1.8 * scale;
      const bevel = Math.min(1, Math.max(0, (edgeDist - 1.8 * scale) / (4.5 * scale)));

      const idx = (y * size + x) * 4;
      if (isJoint) {
        const m = 0.80 + fine * 0.18;
        imgA.data[idx] = Math.min(255, Math.round(jointCol.r * 255 * m));
        imgA.data[idx + 1] = Math.min(255, Math.round(jointCol.g * 255 * m));
        imgA.data[idx + 2] = Math.min(255, Math.round(jointCol.b * 255 * m));
        imgA.data[idx + 3] = 255;
        imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = 244;
        imgR.data[idx + 3] = 255;
        imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = 24;
        imgH.data[idx + 3] = 255;
      } else {
        const tint = tints[bIdx] ?? 0;
        const rain = streak > 0.64 ? (streak - 0.64) * 0.28 : 0;
        const pitDark = pit < 0.08 ? 0.86 : 1.0;
        // Baked crevice AO right along stone mortar joints
        const ao = 0.84 + 0.16 * bevel;
        const lum = (0.91 + (fine - 0.5) * 0.20 + tint - rain) * ao * pitDark;

        imgA.data[idx] = Math.min(255, Math.max(0, Math.round(baseCol.r * 255 * lum)));
        imgA.data[idx + 1] = Math.min(255, Math.max(0, Math.round(baseCol.g * 255 * lum * 0.992)));
        imgA.data[idx + 2] = Math.min(255, Math.max(0, Math.round(baseCol.b * 255 * lum * 0.975)));
        imgA.data[idx + 3] = 255;

        const rv = Math.min(246, Math.max(155, Math.round(202 + (0.5 - fine) * 48 + (1 - bevel) * 28)));
        imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = rv;
        imgR.data[idx + 3] = 255;

        const hv = Math.min(255, Math.max(40, Math.round((130 + bevel * 90 + (fine - 0.5) * 32) * (pit < 0.08 ? 0.72 : 1.0))));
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
    new THREE.Color('#ded6c7'),
    new THREE.Color('#d2c7b7'),
    new THREE.Color('#cac0b2'),
    new THREE.Color('#dac9be'),
    new THREE.Color('#cfc6b9'),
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
        imgA.data[idx] = 132; imgA.data[idx + 1] = 122; imgA.data[idx + 2] = 108; imgA.data[idx + 3] = 255;
        imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = 236; imgR.data[idx + 3] = 255;
        imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = 36; imgH.data[idx + 3] = 255;
      } else {
        const base = cellCol[r * tiles + c];
        const u = x / size;
        const v = y / size;
        const n = fbmTile(u, v, 6, seed + (r * 4 + c) * 7, 4);
        const veinWave = Math.sin((u * 8 + v * 5 + cellOff[r * tiles + c]) + n * 4.8);
        const vein = Math.pow(Math.max(0, 1 - Math.abs(veinWave) * 5.2), 2);
        const bev = Math.min(1, (edge - 2.2 * scale) / (4.5 * scale));
        const ao = 0.86 + 0.14 * bev;

        imgA.data[idx] = Math.min(255, Math.max(0, Math.round((base.r * 255 * (0.94 + n * 0.12) - vein * 34) * ao)));
        imgA.data[idx + 1] = Math.min(255, Math.max(0, Math.round((base.g * 255 * (0.94 + n * 0.12) - vein * 46) * ao)));
        imgA.data[idx + 2] = Math.min(255, Math.max(0, Math.round((base.b * 255 * (0.94 + n * 0.12) - vein * 42) * ao)));
        imgA.data[idx + 3] = 255;

        const rv = Math.round(132 + n * 58 + (1 - bev) * 38);
        imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = Math.min(225, rv);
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

function createPolychromeMarbleKit(seed: number) {
  const size = 256;
  const [cAlb, ctxA] = makeCanvas(size);
  const [cRough, ctxR] = makeCanvas(size);
  const imgA = ctxA.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const n = fbmTile(u, v, 5, seed, 4);
      const band = Math.sin((u * 6 + v * 4) * Math.PI + n * 6.5);
      const streak = Math.pow(Math.max(0, band), 4);
      const idx = (y * size + x) * 4;
      imgA.data[idx] = Math.round(172 + n * 24 + streak * 55);
      imgA.data[idx + 1] = Math.round(112 + n * 20 + streak * 95);
      imgA.data[idx + 2] = Math.round(98 + n * 18 + streak * 95);
      imgA.data[idx + 3] = 255;
      const rv = Math.round(96 + (1 - streak) * 58);
      imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = rv;
      imgR.data[idx + 3] = 255;
    }
  }
  ctxA.putImageData(imgA, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  return {
    map: finalizeTexture(cAlb, true, 2, 1),
    roughnessMap: finalizeTexture(cRough, false, 2, 1),
  };
}

function createFlutedColumnKit() {
  const size = 512;
  const [cAlb, ctxA] = makeCanvas(size);
  const [cHeight, ctxH] = makeCanvas(size);
  const imgA = ctxA.createImageData(size, size);
  const imgH = ctxH.createImageData(size, size);

  const flutes = 20;
  for (let y = 0; y < size; y++) {
    const v = y / size;
    const isDrum = y % 128 < 2;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const fPhase = (u * flutes) % 1;
      const arris = Math.abs(fPhase - 0.5) * 2;
      const fluteH = Math.pow(arris, 1.45);
      const grain = fbmTile(u, v, 8, 99, 3);
      const idx = (y * size + x) * 4;

      const shade = isDrum ? 0.72 : 0.84 + fluteH * 0.16 + (grain - 0.5) * 0.08;
      imgA.data[idx] = Math.min(255, Math.round(230 * shade));
      imgA.data[idx + 1] = Math.min(255, Math.round(222 * shade));
      imgA.data[idx + 2] = Math.min(255, Math.round(206 * shade));
      imgA.data[idx + 3] = 255;

      const hv = isDrum ? 35 : Math.round(45 + fluteH * 195);
      imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = hv;
      imgH.data[idx + 3] = 255;
    }
  }
  ctxA.putImageData(imgA, 0, 0);
  ctxH.putImageData(imgH, 0, 0);
  return {
    map: finalizeTexture(cAlb, true, 1, 1),
    normalMap: finalizeTexture(heightToNormalCanvas(cHeight, 3.4), false, 1, 1),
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

function createTimberKit(seed: number, rBase = 92, gBase = 64, bBase = 42, repeatX = 2, repeatY = 1) {
  const size = 256;
  const rand = createSeededRandom(seed);
  const [cAlb, ctxA] = makeCanvas(size);
  const [cHeight, ctxH] = makeCanvas(size);
  for (let y = 0; y < size; y += 2) {
    const v = (Math.sin(y * 0.24) + (rand() - 0.5)) * 12;
    const isPlankGap = y % 32 === 0;
    const mul = isPlankGap ? 0.62 : 1.0;
    ctxA.fillStyle = `rgb(${Math.round((rBase + v) * mul)},${Math.round((gBase + v * 0.7) * mul)},${Math.round((bBase + v * 0.5) * mul)})`;
    ctxA.fillRect(0, y, size, 2);
    const hv = isPlankGap ? 40 : Math.round(135 + v * 2.5);
    ctxH.fillStyle = `rgb(${hv},${hv},${hv})`;
    ctxH.fillRect(0, y, size, 2);
  }
  return {
    map: finalizeTexture(cAlb, true, repeatX, repeatY),
    normalMap: finalizeTexture(heightToNormalCanvas(cHeight, 1.8), false, repeatX, repeatY),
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

  const step = 8;
  ctx.strokeStyle = 'rgba(70,62,52,0.14)'; ctx.lineWidth = 1;
  ctxH.strokeStyle = '#606060'; ctxH.lineWidth = 1;
  for (let g = 0; g <= size; g += step) {
    ctx.beginPath(); ctx.moveTo(g, 0); ctx.lineTo(g, size); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, g); ctx.lineTo(size, g); ctx.stroke();
    ctxH.beginPath(); ctxH.moveTo(g, 0); ctxH.lineTo(g, size); ctxH.stroke();
    ctxH.beginPath(); ctxH.moveTo(0, g); ctxH.lineTo(size, g); ctxH.stroke();
  }
  for (let k = 0; k < 500; k++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,250,240,0.08)' : 'rgba(40,32,24,0.07)';
    ctx.fillRect(Math.floor(rand() * (size / step)) * step, Math.floor(rand() * (size / step)) * step, step, step);
  }
  return {
    map: finalizeTexture(cAlb, true, 1, 1),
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

function createOpusSectileVestibuleKit() {
  const size = 512;
  const rand = createSeededRandom(919);
  const [cAlb, ctx] = makeCanvas(size);
  ctx.fillStyle = '#e8e2d5';
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = '#313235';
  ctx.lineWidth = 18;
  ctx.strokeRect(18, 18, size - 36, size - 36);
  ctx.strokeStyle = '#9c4c40';
  ctx.lineWidth = 10;
  ctx.strokeRect(38, 38, size - 76, size - 76);

  const palette = ['#dedad0', '#8f9296', '#9b4b3e', '#323438', '#c8c0b4', '#a87d6d'];
  const grid = 8;
  const cell = (size - 104) / grid;
  for (let r = 0; r < grid; r++) {
    for (let c = 0; c < grid; c++) {
      const cx = 52 + c * cell;
      const cy = 52 + r * cell;
      const inset = 3.5;
      ctx.fillStyle = palette[Math.floor(rand() * palette.length)];
      if ((r + c) % 3 === 0) {
        ctx.beginPath();
        ctx.moveTo(cx + cell * 0.5, cy + inset);
        ctx.lineTo(cx + cell - inset, cy + cell * 0.5);
        ctx.lineTo(cx + cell * 0.5, cy + cell - inset);
        ctx.lineTo(cx + inset, cy + cell * 0.5);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillRect(cx + inset, cy + inset, cell - inset * 2, cell - inset * 2);
      }
    }
  }
  const mx = size * 0.44;
  const my = size * 0.52;
  ctx.fillStyle = '#e8e2d5';
  ctx.fillRect(mx - 62, my - 62, 124, 124);
  ctx.strokeStyle = '#323438';
  ctx.lineWidth = 8;
  ctx.strokeRect(mx - 58, my - 58, 116, 116);
  ctx.beginPath();
  ctx.moveTo(mx, my - 46);
  ctx.lineTo(mx + 46, my);
  ctx.lineTo(mx, my + 46);
  ctx.lineTo(mx - 46, my);
  ctx.closePath();
  ctx.fillStyle = '#9b4b3e';
  ctx.fill();
  ctx.strokeStyle = '#e8e2d5';
  ctx.lineWidth = 3;
  ctx.stroke();

  return { map: finalizeTexture(cAlb, true, 1, 1) };
}

export function createMaterialKit(params: ProceduralTextureParams = DEFAULT_TEXTURE_PARAMS): MaterialKit {
  const textures: THREE.Texture[] = [];
  const materials: THREE.Material[] = [];
  const track = <T extends THREE.Texture>(t: T): T => { textures.push(t); return t; };
  const trackMat = <T extends THREE.Material>(m: T): T => { materials.push(m); return m; };
  const seedOff = Math.round(params.seed) % 997;
  const pScale = Math.max(0.5, Math.min(2.0, params.patternScale));
  const pVar = Math.max(0, Math.min(1.5, params.variation));

  // Real scanned CC0 PBR sets (ambientCG) replace the hand-drawn canvas stone textures
  const limestone = loadPbr('Tiles143', 1, 1, track);
  const darkStone = loadPbr('PavingStones128', 1, 1, track);
  const travertine = loadPbr('Travertine009', 1, 1, track);
  const flagstone = loadPbr('PavingStones138', 1, 1, track);
  const marbleVein = loadPbr('Marble012', pScale, 3 * pScale, track);
  const roof = loadPbr('RoofingTiles012A', 1, 1, track);
  const plaster = loadPbr('Plaster007', 1, 1, track);

  const polyMarble = createPolychromeMarbleKit(333 + seedOff);
  const fluted = createFlutedColumnKit();
  const opusSectile = createOpusSectileVestibuleKit();
  const domWarm = createDomesticFacadeKit(611 + seedOff, '#e4d8c0');
  const domOchre = createDomesticFacadeKit(622 + seedOff, '#cfa778');
  const timber = createTimberKit(505 + seedOff, 92, 64, 42, 2 * pScale, pScale);
  const ceiling = createTimberKit(515 + seedOff, 125, 90, 60, 4 * pScale, 2 * pScale);
  const mosaic = createMosaicFloorKit();
  const oliveSprite = track(createOliveSprigTexture(params));
  const grassTex = track(createGrassTuftTexture(params));
  const bronzeGrilleTex = track(createBronzeGrilleTexture());
  const brazierCoals = createBrazierCoalsKit(params);
  const timberRoughTex = track(createWearRoughnessTexture(551 + seedOff, Math.round(165 - pVar * 15), Math.round(225 + pVar * 18)));
  const bronzeWearRoughTex = track(createWearRoughnessTexture(733 + seedOff, 62, Math.min(185, Math.round(135 + pVar * 32))));
  const aoTex = track(createContactAoTexture());

  [
    polyMarble.map, polyMarble.roughnessMap,
    fluted.map, fluted.normalMap,
    opusSectile.map,
    domWarm.map, domWarm.normalMap,
    domOchre.map, domOchre.normalMap,
    timber.map, timber.normalMap,
    ceiling.map, ceiling.normalMap,
    mosaic.map, mosaic.normalMap,
    brazierCoals.map, brazierCoals.roughnessMap, brazierCoals.emissiveMap,
  ].forEach(track);

  const confTexA = track(createConfidenceTexture('A'));
  const confTexB = track(createConfidenceTexture('B'));
  const confTexC = track(createConfidenceTexture('C'));
  const confTexD = track(createConfidenceTexture('D'));
  const confTexN = track(createConfidenceTexture('null'));

  return {
    limestoneWall: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: limestone.map, roughnessMap: limestone.roughnessMap,
      roughness: 0.88, metalness: 0.0, envMapIntensity: 0.52,
    }), {
      key: 'ashlar-wall-v5',
      worldBox: { tileMeters: 2.2, normalMap: limestone.normalMap, normalStrength: 1.0, patinaStrength: 0.14 },
      fresnelRim: { color: [0.96, 0.91, 0.80], strength: 0.06, power: 4.2 },
      bakedGI: { bounceColor: [0.94, 0.80, 0.56], strength: 0.13 },
    })),
    limestoneDark: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: darkStone.map, roughnessMap: darkStone.roughnessMap,
      roughness: 0.92, metalness: 0.0, envMapIntensity: 0.48,
    }), {
      key: 'ashlar-dark-v5',
      worldBox: { tileMeters: 2.4, normalMap: darkStone.normalMap, normalStrength: 1.1, patinaStrength: 0.14 },
      bakedGI: { bounceColor: [0.88, 0.76, 0.54], strength: 0.10 },
    })),
    limestoneTrim: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: travertine.map, roughnessMap: travertine.roughnessMap,
      roughness: 0.78, metalness: 0.0, envMapIntensity: 0.52,
    }), {
      key: 'travertine-trim-v5',
      worldBox: { tileMeters: 1.8, normalMap: travertine.normalMap, normalStrength: 0.9, patinaStrength: 0.1 },
      sss: { color: [1.0, 0.92, 0.76], strength: 0.22 },
      fresnelRim: { color: [1.0, 0.96, 0.86], strength: 0.11, power: 3.4 },
      bakedGI: { bounceColor: [0.96, 0.84, 0.62], strength: 0.12 },
    })),
    agoraMarblePaving: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: flagstone.map, color: '#e2dacb', roughnessMap: flagstone.roughnessMap,
      roughness: 0.80, metalness: 0.0, envMapIntensity: 0.50,
    }), {
      key: 'marble-paving-v6',
      worldBox: { tileMeters: 3.4, normalMap: flagstone.normalMap, normalStrength: 1.05, patinaStrength: 0.18 },
      fresnelRim: { color: [1.0, 0.96, 0.88], strength: 0.05, power: 4.2 },
    })),
    agoraMarbleColumn: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: marbleVein.map, roughnessMap: marbleVein.roughnessMap, normalMap: fluted.normalMap, normalScale: new THREE.Vector2(0.5, 0.5),
      roughness: 0.44, metalness: 0.0, envMapIntensity: 0.88,
    }), {
      key: 'marble-col-v5',
      sss: { color: [1.0, 0.91, 0.74], strength: 0.30 },
      fresnelRim: { color: [1.0, 0.96, 0.88], strength: 0.16, power: 3.1 },
      bakedGI: { bounceColor: [0.96, 0.84, 0.62], strength: 0.14 },
    })),
    agoraMarbleShaftGray: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: marbleVein.map, color: '#c9cdd2', roughnessMap: marbleVein.roughnessMap, normalMap: fluted.normalMap, normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.38, metalness: 0.0, envMapIntensity: 0.90,
    }), {
      key: 'marble-gray-v5',
      sss: { color: [0.92, 0.94, 0.96], strength: 0.20 },
      fresnelRim: { color: [0.95, 0.97, 1.0], strength: 0.18, power: 3.0 },
      bakedGI: { bounceColor: [0.94, 0.84, 0.64], strength: 0.12 },
    })),
    opusSectileVestibule: trackMat(new THREE.MeshStandardMaterial({
      map: opusSectile.map, roughness: 0.46, metalness: 0.0, envMapIntensity: 0.82,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    })),
    polychromeAccentMarble: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: polyMarble.map, roughnessMap: polyMarble.roughnessMap,
      roughness: 0.48, metalness: 0.0, envMapIntensity: 0.84,
    }), {
      key: 'poly-marble-v5',
      sss: { color: [1.0, 0.72, 0.62], strength: 0.24 },
      fresnelRim: { color: [1.0, 0.88, 0.80], strength: 0.12, power: 3.2 },
    })),
    plasterWarm: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: plaster.map, roughnessMap: plaster.roughnessMap, color: '#eadfc8', roughness: 0.94, metalness: 0.0, envMapIntensity: 0.46,
    }), {
      key: 'plaster-warm-v5',
      worldBox: { tileMeters: 2.4, normalMap: plaster.normalMap, normalStrength: 0.9, patinaStrength: 0.12 },
    })),
    plasterOchre: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: plaster.map, roughnessMap: plaster.roughnessMap, color: '#d6ac7c', roughness: 0.94, metalness: 0.0, envMapIntensity: 0.46,
    }), {
      key: 'plaster-ochre-v5',
      worldBox: { tileMeters: 2.4, normalMap: plaster.normalMap, normalStrength: 0.9, patinaStrength: 0.12 },
    })),
    domesticFacadeWarm: trackMat(new THREE.MeshStandardMaterial({
      map: domWarm.map, normalMap: domWarm.normalMap, normalScale: new THREE.Vector2(0.85, 0.85), roughness: 0.92, metalness: 0.0, envMapIntensity: 0.46,
    })),
    domesticFacadeOchre: trackMat(new THREE.MeshStandardMaterial({
      map: domOchre.map, normalMap: domOchre.normalMap, normalScale: new THREE.Vector2(0.85, 0.85), roughness: 0.92, metalness: 0.0, envMapIntensity: 0.46,
    })),
    terracottaRoof: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: roof.map, roughnessMap: roof.roughnessMap, color: '#f0dccb',
      roughness: 0.90, metalness: 0.0, envMapIntensity: 0.48,
    }), {
      key: 'terracotta-roof-v5',
      worldBox: { tileMeters: 1.5, normalMap: roof.normalMap, normalStrength: 1.2, patinaStrength: 0.1 },
    })),
    timberDark: trackMat(new THREE.MeshStandardMaterial({
      map: timber.map, normalMap: timber.normalMap, roughnessMap: timberRoughTex, normalScale: new THREE.Vector2(0.9, 0.9),
      roughness: 0.84, metalness: 0.0, envMapIntensity: 0.52,
    })),
    timberCeiling: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: ceiling.map, normalMap: ceiling.normalMap, roughnessMap: timberRoughTex, normalScale: new THREE.Vector2(0.65, 0.65),
      roughness: 0.86, metalness: 0.0, envMapIntensity: 0.50,
    }), {
      key: 'timber-ceil-v5',
      bakedGI: { bounceColor: [0.98, 0.82, 0.54], strength: 0.28 },
    })),
    darkRecess: trackMat(new THREE.MeshStandardMaterial({ color: '#1b1612', roughness: 0.98, metalness: 0.0, envMapIntensity: 0.2 })),
    bronzeHardware: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      color: '#8a6b36', roughnessMap: bronzeWearRoughTex, roughness: 0.30, metalness: 0.90, envMapIntensity: 1.35,
    }), {
      key: 'bronze-hw-v5',
      fresnelRim: { color: [1.0, 0.84, 0.52], strength: 0.24, power: 2.8 },
    })),
    linenCanopy: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      color: '#e6dcc6', roughness: 0.94, metalness: 0.0, envMapIntensity: 0.45, side: THREE.DoubleSide,
    }), {
      key: 'linen-sss-v5',
      sss: { color: [1.0, 0.92, 0.72], strength: 0.56 },
    })),
    stoneRoad: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: flagstone.map, roughnessMap: flagstone.roughnessMap,
      roughness: 0.86, metalness: 0.0, envMapIntensity: 0.54,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }), {
      key: 'roman-flagstone-v5',
      worldBox: { tileMeters: 2.4, normalMap: flagstone.normalMap, normalStrength: 1.1, patinaStrength: 0.16 },
    })),
    interpretivePath: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: flagstone.map, color: '#ddd1b8', roughness: 0.92, metalness: 0.0, envMapIntensity: 0.48,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }), {
      key: 'interp-path-v5',
      worldBox: { tileMeters: 3.0, normalMap: flagstone.normalMap, normalStrength: 0.9, patinaStrength: 0.2 },
    })),
    mosaicFloor: trackMat(new THREE.MeshStandardMaterial({
      map: mosaic.map, normalMap: mosaic.normalMap, normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.52, metalness: 0.0, envMapIntensity: 0.76,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    })),
    theatreStone: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: travertine.map, color: '#dcd4c4', roughness: 0.78, metalness: 0.0, envMapIntensity: 0.58,
    }), {
      key: 'theatre-stone-v5',
      worldBox: { tileMeters: 2.2, normalMap: travertine.normalMap, normalStrength: 0.9, patinaStrength: 0.14 },
      bakedGI: { bounceColor: [0.94, 0.84, 0.66], strength: 0.12 },
    })),
    quayStone: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: flagstone.map, color: '#c8bfb0', roughnessMap: flagstone.roughnessMap,
      roughness: 0.82, metalness: 0.0, envMapIntensity: 0.58,
    }), {
      key: 'quay-stone-v5',
      worldBox: { tileMeters: 2.4, normalMap: flagstone.normalMap, normalStrength: 1.2, patinaStrength: 0.2 },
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
    // Fast Fresnel clearcoat glass (ZERO extra full-scene render pass on Low/Balanced!)
    romanGlass: trackMat(new THREE.MeshPhysicalMaterial({
      color: '#bfe0d9',
      transparent: true,
      opacity: 0.42,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      ior: 1.52,
      roughness: 0.07,
      metalness: 0.0,
      envMapIntensity: 1.45,
      side: THREE.DoubleSide,
      depthWrite: false,
    })),
    // True refractive transmission glass (High preset only, half-res buffer)
    romanGlassTransmissive: trackMat(new THREE.MeshPhysicalMaterial({
      color: '#e0f2ee',
      transmission: 0.88,
      opacity: 1.0,
      transparent: true,
      ior: 1.52,
      thickness: 0.35,
      roughness: 0.07,
      metalness: 0.0,
      envMapIntensity: 1.35,
      attenuationColor: new THREE.Color('#8ec8bc'),
      attenuationDistance: 1.5,
      side: THREE.DoubleSide,
    })),
    bronzeGrille: trackMat(new THREE.MeshStandardMaterial({
      map: bronzeGrilleTex,
      roughnessMap: bronzeWearRoughTex,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
      metalness: 0.85,
      roughness: 0.36,
      envMapIntensity: 1.25,
    })),
    brazierEmber: trackMat(new THREE.MeshStandardMaterial({
      map: brazierCoals.map,
      roughnessMap: brazierCoals.roughnessMap,
      emissiveMap: brazierCoals.emissiveMap,
      color: '#ffffff',
      emissive: new THREE.Color('#ff8a2b'),
      emissiveIntensity: 2.6,
      roughness: 0.86,
      metalness: 0.0,
      toneMapped: false,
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
