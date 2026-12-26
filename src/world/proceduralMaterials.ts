import * as THREE from 'three';
import type { Confidence } from '../data/schemas.ts';
import { getConfidenceMeta } from '../data/schemas.ts';
import { createSeededRandom } from './coordinates.ts';

/**
 * Visual Overhaul Pass 2 — Architectural PBR Material Library with World-Space
 * Box-Projected UVs, Macro Weathering Patina & Screen-Space Relief Bump.
 *
 * Eliminates stretched BoxGeometry UVs on thin doorway jambs, long walls & 30 m roads,
 * replaces heavy cartoon brick outlines with authentic pale Carian isodomic ashlar,
 * sunlit Roman limestone flagstones, honed travertine trim, and cedar ceiling coffers.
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
  boulderRock: THREE.MeshStandardMaterial;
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

function heightToNormalCanvas(heightCanvas: HTMLCanvasElement, strength = 2.0): HTMLCanvasElement {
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

/**
 * Dominant-axis world-space box-projection UVs + macro weathering patina + screen-space bump.
 * Single texture sample per fragment (fast 60 FPS), ZERO stretched UVs on thin jambs/long walls/roads,
 * and ZERO Three.js vNormalMapUv compatibility pitfalls!
 */
function applyWorldBoxPBR(
  mat: THREE.MeshStandardMaterial,
  tileMeters: number,
  bumpStrength: number,
  key: string,
  patinaStrength = 0.22
): THREE.MeshStandardMaterial {
  mat.onBeforeCompile = (shader) => {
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

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vBoxWPos;
         varying vec3 vBoxWNorm;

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
           return uv / ${tileMeters.toFixed(2)};
         }`
      )
      .replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
           vec2 wbUv = wbCalcUv(vBoxWPos, normalize(vBoxWNorm));
           vec4 sampledDiffuseColor = texture2D(map, wbUv);
           // Macro world-space stone patina breaks up tiling repetition naturally
           float wbPatina = wbFbm(vBoxWPos.xz * 0.14 + vec2(vBoxWPos.y * 0.18, -vBoxWPos.y * 0.11));
           float wbGrain = wbNoise(vBoxWPos.xz * 2.8 + vBoxWPos.y * 2.8);
           float wbMul = (1.0 - ${(patinaStrength * 0.55).toFixed(3)}) + wbPatina * ${patinaStrength.toFixed(3)} + (wbGrain - 0.5) * 0.08;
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
         #endif`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
         #ifdef USE_MAP
           {
             float wbDist = length(cameraPosition - vBoxWPos);
             float wbFade = 1.0 - smoothstep(28.0, 140.0, wbDist);
             if (wbFade > 0.01) {
               vec2 wbBuv = wbCalcUv(vBoxWPos, normalize(vBoxWNorm));
               vec3 wbC = texture2D(map, wbBuv).rgb;
               float wbH = dot(wbC, vec3(0.299, 0.587, 0.114)) + wbNoise(vBoxWPos.xz * 6.5 + vBoxWPos.y * 6.5) * 0.08;
               vec3 wbDx = dFdx(vBoxWPos);
               vec3 wbDy = dFdy(vBoxWPos);
               float dHdx = dFdx(wbH);
               float dHdy = dFdy(wbH);
               vec3 wbR1 = cross(wbDy, normal);
               vec3 wbR2 = cross(normal, wbDx);
               float wbDet = dot(wbDx, wbR1);
               if (abs(wbDet) > 1e-6) {
                 vec3 wbGrad = sign(wbDet) * (dHdx * wbR1 + dHdy * wbR2);
                 normal = normalize(abs(wbDet) * normal - (${bumpStrength.toFixed(3)} * wbFade) * wbGrad);
               }
             }
           }
         #endif`
      );
  };
  mat.customProgramCacheKey = () => `iasos-wbox-${key}`;
  return mat;
}

/**
 * Authentic sunlit Carian Greek/Roman isodomic ashlar limestone/marble.
 * Varied block widths per course (alternating stretchers & headers), thin dry-laid 1.2 px joints,
 * organic fBM mineral pitting & subtle rain-wash staining (NO cartoon thick black bricks!).
 */
function createAshlarKit(seed: number, baseHex: string, jointHex: string, courses = 6) {
  const size = 512;
  const rand = createSeededRandom(seed);
  const [cAlb, ctxA] = makeCanvas(size);
  const [cRough, ctxR] = makeCanvas(size);
  const imgA = ctxA.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);

  const baseCol = new THREE.Color(baseHex);
  const jointCol = new THREE.Color(jointHex);
  const rh = size / courses;

  // Build variable-width stone block splits per horizontal course
  const courseSplits: number[][] = [];
  const courseTints: number[][] = [];
  for (let r = 0; r < courses; r++) {
    const splits: number[] = [0];
    const tints: number[] = [];
    let x = 0;
    const isHeaderCourse = r % 3 === 1;
    while (x < size - 48) {
      const span = isHeaderCourse
        ? 72 + rand() * 58
        : 108 + rand() * 94;
      x += span;
      if (x < size - 36) splits.push(Math.round(x));
      tints.push((rand() - 0.5) * 0.11);
    }
    splits.push(size);
    tints.push((rand() - 0.5) * 0.11);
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
      // Find block index within course
      let bIdx = 0;
      while (bIdx < splits.length - 2 && x >= splits[bIdx + 1]) bIdx++;
      const bx0 = splits[bIdx];
      const bx1 = splits[bIdx + 1];
      const lx = Math.min(x - bx0, bx1 - x);
      const vDist = Math.min(ly, rh - ly);
      const edgeDist = Math.min(lx, vDist);

      const u = x / size;
      const fine = fbmTile(u, v, 14, seed + 5, 4);
      const streak = fbmTile(u * 2, v * 0.5, 6, seed + 29, 3);
      const pit = tileNoise(u * 48, v * 48, 48, seed + 71);
      const isJoint = edgeDist < 1.25;
      const softEdge = Math.min(1, Math.max(0, (edgeDist - 1.25) / 2.8));

      const idx = (y * size + x) * 4;
      if (isJoint) {
        const m = 0.88 + fine * 0.18;
        imgA.data[idx] = Math.min(255, Math.round(jointCol.r * 255 * m));
        imgA.data[idx + 1] = Math.min(255, Math.round(jointCol.g * 255 * m));
        imgA.data[idx + 2] = Math.min(255, Math.round(jointCol.b * 255 * m));
        imgA.data[idx + 3] = 255;
        imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = 240;
        imgR.data[idx + 3] = 255;
      } else {
        const tint = tints[bIdx] ?? 0;
        const rain = streak > 0.66 ? (streak - 0.66) * 0.22 : 0;
        const pitDark = pit < 0.08 ? 0.90 : 1.0;
        const ao = 0.94 + 0.06 * softEdge;
        const lum = (0.91 + (fine - 0.5) * 0.20 + tint - rain) * ao * pitDark;

        imgA.data[idx] = Math.min(255, Math.max(0, Math.round(baseCol.r * 255 * lum)));
        imgA.data[idx + 1] = Math.min(255, Math.max(0, Math.round(baseCol.g * 255 * lum * 0.995)));
        imgA.data[idx + 2] = Math.min(255, Math.max(0, Math.round(baseCol.b * 255 * lum * 0.985)));
        imgA.data[idx + 3] = 255;

        const rv = Math.min(246, Math.max(165, Math.round(208 + (0.5 - fine) * 44)));
        imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = rv;
        imgR.data[idx + 3] = 255;
      }
    }
  }

  ctxA.putImageData(imgA, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  return {
    map: finalizeTexture(cAlb, true, 1, 1),
    roughnessMap: finalizeTexture(cRough, false, 1, 1),
  };
}

/** Sunlit Roman pale-grey & buff-cream limestone flagstone street paving (NO dark planks!). */
function createRomanFlagstoneKit(seed: number) {
  const size = 512;
  const rand = createSeededRandom(seed);
  const [cAlb, ctxA] = makeCanvas(size);
  const [cRough, ctxR] = makeCanvas(size);

  const imgA = ctxA.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);

  const rows = 5;
  const rh = size / rows;
  const palette = [
    new THREE.Color('#cfc7b8'),
    new THREE.Color('#c4baa8'),
    new THREE.Color('#d6cec0'),
    new THREE.Color('#bab09e'),
    new THREE.Color('#cbc2b2'),
  ];
  const seamCol = new THREE.Color('#8f8470');

  const splitsList: number[][] = [];
  const colList: THREE.Color[][] = [];
  for (let r = 0; r < rows; r++) {
    const sp: number[] = [0];
    const cl: THREE.Color[] = [];
    let x = 0;
    while (x < size - 64) {
      x += 82 + rand() * 78;
      if (x < size - 48) sp.push(Math.round(x));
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
      // Subtle organic warp on stone edges so flagstones feel hand-cut, not grid squares
      const warpX = (fbmTile(u, v, 8, seed + 11, 2) - 0.5) * 9.0;
      const wx = ((x + warpX) % size + size) % size;

      let bIdx = 0;
      while (bIdx < sp.length - 2 && wx >= sp[bIdx + 1]) bIdx++;
      const lx = Math.min(wx - sp[bIdx], sp[bIdx + 1] - wx);
      const vy = Math.min(ly, rh - ly);
      const edge = Math.min(lx, vy);

      const grain = fbmTile(u, v, 10, seed + 33, 4);
      const dust = fbmTile(u, v, 4, seed + 61, 3);
      const idx = (y * size + x) * 4;

      if (edge < 3.6) {
        const d = 0.88 + grain * 0.24;
        imgA.data[idx] = Math.min(255, Math.round(seamCol.r * 255 * d));
        imgA.data[idx + 1] = Math.min(255, Math.round(seamCol.g * 255 * d));
        imgA.data[idx + 2] = Math.min(255, Math.round(seamCol.b * 255 * d));
        imgA.data[idx + 3] = 255;
        imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = 248;
        imgR.data[idx + 3] = 255;
      } else {
        const c = cl[bIdx] ?? palette[0];
        const bevel = Math.min(1, (edge - 3.6) / 6.0);
        const lum = (0.88 + grain * 0.20 + (dust - 0.5) * 0.12) * (0.9 + 0.1 * bevel);
        imgA.data[idx] = Math.min(255, Math.max(0, Math.round(c.r * 255 * lum)));
        imgA.data[idx + 1] = Math.min(255, Math.max(0, Math.round(c.g * 255 * lum)));
        imgA.data[idx + 2] = Math.min(255, Math.max(0, Math.round(c.b * 255 * lum)));
        imgA.data[idx + 3] = 255;
        // Worn smooth centers, rougher dusty stone edges
        const rv = Math.round(145 + (1 - bevel) * 68 + (0.5 - grain) * 38);
        imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = Math.min(245, Math.max(110, rv));
        imgR.data[idx + 3] = 255;
      }
    }
  }

  ctxA.putImageData(imgA, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  return {
    map: finalizeTexture(cAlb, true, 1, 1),
    roughnessMap: finalizeTexture(cRough, false, 1, 1),
  };
}

/** Honed ivory-cream Carian travertine/marble with delicate pores & fine joints (NO flat white plastic!). */
function createHonedTravertineKit(seed: number) {
  const size = 512;
  const [cAlb, ctxA] = makeCanvas(size);
  const [cRough, ctxR] = makeCanvas(size);
  const imgA = ctxA.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);
  const base = new THREE.Color('#e4dccb');

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const isHJoint = y % 128 === 0 || y % 128 === 1;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const offset = Math.floor(y / 128) % 2 === 1 ? 128 : 0;
      const isVJoint = (x + offset) % 256 === 0;
      const bed = fbmTile(u * 0.6, v * 4.0, 6, seed, 4);
      const pore = fbmTile(u * 2.0, v * 6.0, 12, seed + 19, 3);
      const fine = tileNoise(u * 32, v * 32, 32, seed + 47);

      const idx = (y * size + x) * 4;
      const poreDark = pore < 0.24 ? 0.91 : 1.0;
      const jDark = isHJoint || isVJoint ? 0.87 : 1.0;
      const lum = (0.91 + (bed - 0.5) * 0.14 + (fine - 0.5) * 0.06) * poreDark * jDark;
      imgA.data[idx] = Math.min(255, Math.max(0, Math.round(base.r * 255 * lum)));
      imgA.data[idx + 1] = Math.min(255, Math.max(0, Math.round(base.g * 255 * lum)));
      imgA.data[idx + 2] = Math.min(255, Math.max(0, Math.round(base.b * 255 * lum)));
      imgA.data[idx + 3] = 255;

      const rv = Math.round(148 + (pore < 0.24 ? 62 : 0) + (0.5 - bed) * 42);
      imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = Math.min(230, Math.max(125, rv));
      imgR.data[idx + 3] = 255;
    }
  }
  ctxA.putImageData(imgA, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  return {
    map: finalizeTexture(cAlb, true, 1, 1),
    roughnessMap: finalizeTexture(cRough, false, 1, 1),
  };
}

/** Multi-octave turbulent marble slab paving with warm ivory, grey & rose Iassense veining. */
function createMarblePavingKit(seed: number) {
  const size = 512;
  const rand = createSeededRandom(seed);
  const [cAlb, ctxA] = makeCanvas(size);
  const [cRough, ctxR] = makeCanvas(size);

  const imgA = ctxA.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);

  const tiles = 4;
  const s = size / tiles;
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

      if (edge < 1.8) {
        imgA.data[idx] = 148; imgA.data[idx + 1] = 138; imgA.data[idx + 2] = 122; imgA.data[idx + 3] = 255;
        imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = 230; imgR.data[idx + 3] = 255;
      } else {
        const base = cellCol[r * tiles + c];
        const u = x / size;
        const v = y / size;
        const n = fbmTile(u, v, 6, seed + (r * 4 + c) * 7, 4);
        const veinWave = Math.sin((u * 8 + v * 5 + cellOff[r * tiles + c]) + n * 4.8);
        const vein = Math.pow(Math.max(0, 1 - Math.abs(veinWave) * 5.2), 2);
        const bev = Math.min(1, (edge - 1.8) / 3.5);
        const ao = 0.92 + 0.08 * bev;

        const rCh = (base.r * 255 * (0.94 + n * 0.12) - vein * 34) * ao;
        const gCh = (base.g * 255 * (0.94 + n * 0.12) - vein * 46) * ao;
        const bCh = (base.b * 255 * (0.94 + n * 0.12) - vein * 42) * ao;
        imgA.data[idx] = Math.min(255, Math.max(0, Math.round(rCh)));
        imgA.data[idx + 1] = Math.min(255, Math.max(0, Math.round(gCh)));
        imgA.data[idx + 2] = Math.min(255, Math.max(0, Math.round(bCh)));
        imgA.data[idx + 3] = 255;

        const rv = Math.round(138 + n * 58 + (1 - bev) * 32);
        imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = Math.min(225, rv);
        imgR.data[idx + 3] = 255;
      }
    }
  }
  ctxA.putImageData(imgA, 0, 0);
  ctxR.putImageData(imgR, 0, 0);

  return {
    map: finalizeTexture(cAlb, true, 1, 1),
    roughnessMap: finalizeTexture(cRough, false, 1, 1),
  };
}

/** Multi-octave veined rose-red accent marble (marmor Iassense artistic interpretation, C). */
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

/** 20-flute vertical marble column shaft normal & drum joints. */
function createFlutedColumnKit() {
  const size = 256;
  const [cAlb, ctxA] = makeCanvas(size);
  const [cHeight, ctxH] = makeCanvas(size);
  const imgA = ctxA.createImageData(size, size);
  const imgH = ctxH.createImageData(size, size);

  const flutes = 20;
  for (let y = 0; y < size; y++) {
    const v = y / size;
    const isDrum = y === 64 || y === 128 || y === 192;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const fPhase = (u * flutes) % 1;
      const arris = Math.abs(fPhase - 0.5) * 2;
      const fluteH = Math.pow(arris, 1.45);
      const grain = fbmTile(u, v, 8, 99, 3);
      const idx = (y * size + x) * 4;

      const shade = isDrum ? 0.78 : 0.87 + fluteH * 0.13 + (grain - 0.5) * 0.08;
      imgA.data[idx] = Math.min(255, Math.round(230 * shade));
      imgA.data[idx + 1] = Math.min(255, Math.round(222 * shade));
      imgA.data[idx + 2] = Math.min(255, Math.round(206 * shade));
      imgA.data[idx + 3] = 255;

      const hv = isDrum ? 45 : Math.round(45 + fluteH * 190);
      imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = hv;
      imgH.data[idx + 3] = 255;
    }
  }
  ctxA.putImageData(imgA, 0, 0);
  ctxH.putImageData(imgH, 0, 0);
  return {
    map: finalizeTexture(cAlb, true, 1, 1),
    normalMap: finalizeTexture(heightToNormalCanvas(cHeight, 3.0), false, 1, 1),
  };
}

/** Sun-baked Mediterranean imbrex & tegula terracotta roof tiles (muted authentic clay palette). */
function createTerracottaKit(seed: number, repeatX = 6, repeatY = 2) {
  const size = 512;
  const rand = createSeededRandom(seed);
  const [cAlb, ctxA] = makeCanvas(size);
  const [cHeight, ctxH] = makeCanvas(size);
  const cols = 10;
  const rows = 6;
  const w = size / cols;
  const h = size / rows;

  for (let r = 0; r < rows; r++) {
    for (let i = 0; i < cols; i++) {
      const shade = (rand() - 0.5) * 28;
      const moss = rand() > 0.86 ? 8 : 0;
      const cr = Math.min(255, Math.max(0, 162 + shade - moss));
      const cg = Math.min(255, Math.max(0, 88 + shade * 0.58 + moss * 0.4));
      const cb = Math.min(255, Math.max(0, 58 + shade * 0.4));
      ctxA.fillStyle = `rgb(${Math.round(cr)},${Math.round(cg)},${Math.round(cb)})`;
      ctxA.fillRect(i * w, r * h, w, h);

      const hg = ctxH.createLinearGradient(i * w, 0, (i + 1) * w, 0);
      hg.addColorStop(0.0, '#303030');
      hg.addColorStop(0.28, '#efefef');
      hg.addColorStop(0.56, '#303030');
      hg.addColorStop(1.0, '#888888');
      ctxH.fillStyle = hg;
      ctxH.fillRect(i * w, r * h, w, h);

      ctxA.fillStyle = 'rgba(34, 18, 12, 0.28)';
      ctxA.fillRect(i * w, r * h, w, 4);
      ctxH.fillStyle = '#1f1f1f';
      ctxH.fillRect(i * w, r * h, w, 4);

      ctxA.fillStyle = 'rgba(34, 18, 12, 0.16)';
      ctxA.fillRect(i * w, r * h, 2, h);
    }
  }
  return {
    map: finalizeTexture(cAlb, true, repeatX, repeatY),
    normalMap: finalizeTexture(heightToNormalCanvas(cHeight, 3.0), false, repeatX, repeatY),
  };
}

/**
 * 512×512 Mediterranean domestic plaster facade with weathered corner quoins,
 * subtle terracotta stringcourse, realistic small timber-shuttered windows & framed door.
 */
function createDomesticFacadeKit(seed: number, plasterHex: string) {
  const size = 512;
  const rand = createSeededRandom(seed);
  const [cAlb, ctxA] = makeCanvas(size);
  const [cH, ctxH] = makeCanvas(size);

  ctxA.fillStyle = plasterHex;
  ctxA.fillRect(0, 0, size, size);
  ctxH.fillStyle = '#bababa';
  ctxH.fillRect(0, 0, size, size);

  // Troweled lime plaster mottling & soft sun-wash variation
  for (let i = 0; i < 1400; i++) {
    ctxA.fillStyle = rand() > 0.5 ? 'rgba(255,250,236,0.06)' : 'rgba(92,74,54,0.055)';
    ctxA.fillRect(rand() * size, rand() * size, 10 + rand() * 34, 8 + rand() * 24);
  }

  // Dressed limestone base plinth / dado band
  ctxA.fillStyle = '#b4a892';
  ctxA.fillRect(0, size - 78, size, 78);
  ctxA.fillStyle = '#978b76';
  ctxA.fillRect(0, size - 82, size, 6);
  ctxH.fillStyle = '#dcdcdc';
  ctxH.fillRect(0, size - 78, size, 78);

  // Weathered stone corner quoins on left & right edges
  for (let qy = 0; qy < size - 82; qy += 46) {
    const qLen = (Math.floor(qy / 46) % 2 === 0) ? 28 : 18;
    ctxA.fillStyle = rand() > 0.5 ? '#c4b8a2' : '#bbb09a';
    ctxA.fillRect(0, qy, qLen, 42);
    ctxA.fillRect(size - qLen, qy, qLen, 42);
    ctxH.fillStyle = '#d4d4d4';
    ctxH.fillRect(0, qy, qLen, 42);
    ctxH.fillRect(size - qLen, qy, qLen, 42);
  }

  // Subtle horizontal stringcourse ledge between floors
  ctxA.fillStyle = '#c8baa0';
  ctxA.fillRect(0, 242, size, 12);
  ctxA.fillStyle = 'rgba(55,44,32,0.18)';
  ctxA.fillRect(0, 254, size, 5);

  // Realistic smaller upper shuttered windows (no huge black squares!)
  for (const wx of [126, 336]) {
    ctxA.fillStyle = '#332820';
    ctxA.fillRect(wx, 114, 52, 74);
    ctxH.fillStyle = '#2a2a2a';
    ctxH.fillRect(wx, 114, 52, 74);
    // Mullion crossbars
    ctxA.fillStyle = '#5c4632';
    ctxA.fillRect(wx + 24, 114, 4, 74);
    ctxA.fillRect(wx, 148, 52, 4);
    // Stone lintel & sill
    ctxA.fillStyle = '#d8ceba';
    ctxA.fillRect(wx - 8, 102, 68, 12);
    ctxA.fillRect(wx - 6, 188, 64, 9);
    // Louvered cedar shutters
    ctxA.fillStyle = '#715338';
    ctxA.fillRect(wx - 16, 114, 14, 74);
    ctxA.fillRect(wx + 54, 114, 14, 74);
    ctxA.fillStyle = 'rgba(30,18,10,0.28)';
    for (let sy = 122; sy < 184; sy += 9) {
      ctxA.fillRect(wx - 14, sy, 10, 2);
      ctxA.fillRect(wx + 56, sy, 10, 2);
    }
  }

  // Timber-framed recessed entrance doorway at ground level
  ctxA.fillStyle = '#4a3524';
  ctxA.fillRect(222, size - 134, 68, 134);
  ctxA.fillStyle = '#332418';
  ctxA.fillRect(228, size - 128, 56, 128);
  ctxA.fillStyle = '#d7ccb8';
  ctxA.fillRect(212, size - 146, 88, 14);
  ctxA.fillRect(214, size - 134, 10, 134);
  ctxA.fillRect(288, size - 134, 10, 134);
  ctxH.fillStyle = '#202020';
  ctxH.fillRect(228, size - 128, 56, 128);

  return {
    map: finalizeTexture(cAlb, true, 1, 1),
    normalMap: finalizeTexture(heightToNormalCanvas(cH, 2.0), false, 1, 1),
  };
}

/** Procedural alpha-masked Mediterranean olive leaf sprig cluster. */
function createOliveSprigTexture(): THREE.CanvasTexture {
  const size = 256;
  const rand = createSeededRandom(444);
  const [canvas, ctx] = makeCanvas(size);
  ctx.clearRect(0, 0, size, size);

  for (let i = 0; i < 185; i++) {
    const angle = rand() * Math.PI * 2;
    const rad = Math.pow(rand(), 0.65) * 108;
    const lx = 128 + Math.cos(angle) * rad;
    const ly = 128 + Math.sin(angle) * rad;
    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(rand() * Math.PI * 2);
    const tone = rand();
    ctx.fillStyle =
      tone < 0.35
        ? '#52683d'
        : tone < 0.72
          ? '#6a8052'
          : '#3e5230';
    ctx.beginPath();
    ctx.ellipse(0, 0, 15 + rand() * 8, 5.5 + rand() * 3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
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
  g.addColorStop(0.0, 'rgba(18, 15, 10, 0.45)');
  g.addColorStop(0.55, 'rgba(18, 15, 10, 0.16)');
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

/** Gray-veined stepped marble column shaft texture (Euromos/Ephesos-compatible, Source C Table 1). */
function createGrayVeinedShaftKit(seed: number) {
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

/**
 * Original procedural irregular polychrome marble opus sectile pattern for the
 * EAST Agora entrance vestibule ONLY (Angiolillo 2022, E26: white/gray/red/black pieces
 * separated by thin white tesserae seams, off-center geometric inlay frame).
 */
function createOpusSectileVestibuleKit() {
  const size = 512;
  const rand = createSeededRandom(919);
  const [cAlb, ctx] = makeCanvas(size);
  ctx.fillStyle = '#e8e2d5'; // thin white tesserae mortar field
  ctx.fillRect(0, 0, size, size);

  // Border frame bands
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
      // Alternating diamond / irregular polygon inlay inside white tesserae surround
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
  // Off-center framed polychrome lozenge medallion per Angiolillo 2022 Fig. 1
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

export function createMaterialKit(): MaterialKit {
  const textures: THREE.Texture[] = [];
  const materials: THREE.Material[] = [];
  const track = <T extends THREE.Texture>(t: T): T => { textures.push(t); return t; };
  const trackMat = <T extends THREE.Material>(m: T): T => { materials.push(m); return m; };

  const limestone = createAshlarKit(101, '#ddd4c2', '#b5a994', 6);
  const darkStone = createAshlarKit(202, '#b9ae9a', '#8d816d', 5);
  const travertine = createHonedTravertineKit(255);
  const flagstone = createRomanFlagstoneKit(288);
  const paving = createMarblePavingKit(303);
  const polyMarble = createPolychromeMarbleKit(333);
  const fluted = createFlutedColumnKit();
  const grayShaft = createGrayVeinedShaftKit(355);
  const opusSectile = createOpusSectileVestibuleKit();
  const roof = createTerracottaKit(404, 6, 2);
  const domWarm = createDomesticFacadeKit(611, '#e1d5be');
  const domOchre = createDomesticFacadeKit(622, '#cfa97e');
  const timber = createTimberKit(505, 92, 64, 42, 2, 1);
  const ceiling = createTimberKit(515, 125, 90, 60, 4, 2);
  const mosaic = createMosaicFloorKit();
  const oliveSprite = track(createOliveSprigTexture());
  const aoTex = track(createContactAoTexture());

  [
    limestone.map, limestone.roughnessMap,
    darkStone.map, darkStone.roughnessMap,
    travertine.map, travertine.roughnessMap,
    flagstone.map, flagstone.roughnessMap,
    paving.map, paving.roughnessMap,
    polyMarble.map, polyMarble.roughnessMap,
    fluted.map, fluted.normalMap,
    grayShaft.map, opusSectile.map,
    roof.map, roof.normalMap,
    domWarm.map, domWarm.normalMap,
    domOchre.map, domOchre.normalMap,
    timber.map, timber.normalMap,
    ceiling.map, ceiling.normalMap,
    mosaic.map, mosaic.normalMap,
  ].forEach(track);

  const confTexA = track(createConfidenceTexture('A'));
  const confTexB = track(createConfidenceTexture('B'));
  const confTexC = track(createConfidenceTexture('C'));
  const confTexD = track(createConfidenceTexture('D'));
  const confTexN = track(createConfidenceTexture('null'));

  return {
    limestoneWall: trackMat(applyWorldBoxPBR(new THREE.MeshStandardMaterial({
      map: limestone.map, roughnessMap: limestone.roughnessMap,
      roughness: 0.9, metalness: 0.0,
    }), 3.2, 0.34, 'ashlar-wall-v2')),
    limestoneDark: trackMat(applyWorldBoxPBR(new THREE.MeshStandardMaterial({
      map: darkStone.map, roughnessMap: darkStone.roughnessMap,
      roughness: 0.92, metalness: 0.0,
    }), 3.2, 0.38, 'ashlar-dark-v2')),
    limestoneTrim: trackMat(applyWorldBoxPBR(new THREE.MeshStandardMaterial({
      map: travertine.map, roughnessMap: travertine.roughnessMap,
      roughness: 0.72, metalness: 0.01,
    }), 2.6, 0.22, 'travertine-trim-v2', 0.14)),
    agoraMarblePaving: trackMat(applyWorldBoxPBR(new THREE.MeshStandardMaterial({
      map: paving.map, roughnessMap: paving.roughnessMap,
      roughness: 0.72, metalness: 0.01, envMapIntensity: 0.55,
    }), 4.2, 0.18, 'marble-paving-v2', 0.18)),
    agoraMarbleColumn: trackMat(new THREE.MeshStandardMaterial({
      map: fluted.map, normalMap: fluted.normalMap, normalScale: new THREE.Vector2(1.0, 1.0),
      roughness: 0.58, metalness: 0.02, envMapIntensity: 0.75,
    })),
    agoraMarbleShaftGray: trackMat(new THREE.MeshStandardMaterial({
      map: grayShaft.map, roughness: 0.52, metalness: 0.02, envMapIntensity: 0.72,
    })),
    opusSectileVestibule: trackMat(new THREE.MeshStandardMaterial({
      map: opusSectile.map, roughness: 0.62, metalness: 0.01, envMapIntensity: 0.62,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    })),
    polychromeAccentMarble: trackMat(new THREE.MeshStandardMaterial({
      map: polyMarble.map, roughnessMap: polyMarble.roughnessMap,
      roughness: 0.62, metalness: 0.02, envMapIntensity: 0.65,
    })),
    plasterWarm: trackMat(new THREE.MeshStandardMaterial({ color: '#e1d6c0', roughness: 0.92, metalness: 0.0 })),
    plasterOchre: trackMat(new THREE.MeshStandardMaterial({ color: '#cea97e', roughness: 0.91, metalness: 0.0 })),
    domesticFacadeWarm: trackMat(new THREE.MeshStandardMaterial({
      map: domWarm.map, normalMap: domWarm.normalMap, normalScale: new THREE.Vector2(0.85, 0.85), roughness: 0.9,
    })),
    domesticFacadeOchre: trackMat(new THREE.MeshStandardMaterial({
      map: domOchre.map, normalMap: domOchre.normalMap, normalScale: new THREE.Vector2(0.85, 0.85), roughness: 0.9,
    })),
    terracottaRoof: trackMat(new THREE.MeshStandardMaterial({
      map: roof.map, normalMap: roof.normalMap, normalScale: new THREE.Vector2(1.2, 1.2),
      roughness: 0.84, metalness: 0.0,
    })),
    timberDark: trackMat(new THREE.MeshStandardMaterial({
      map: timber.map, normalMap: timber.normalMap, normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.82, metalness: 0.0,
    })),
    timberCeiling: trackMat(new THREE.MeshStandardMaterial({
      map: ceiling.map, normalMap: ceiling.normalMap, normalScale: new THREE.Vector2(0.65, 0.65),
      roughness: 0.86, metalness: 0.0,
    })),
    darkRecess: trackMat(new THREE.MeshStandardMaterial({ color: '#1b1612', roughness: 0.98, metalness: 0.0 })),
    bronzeHardware: trackMat(new THREE.MeshStandardMaterial({ color: '#8a6b36', roughness: 0.3, metalness: 0.88 })),
    linenCanopy: trackMat(new THREE.MeshStandardMaterial({ color: '#e6dcc6', roughness: 0.95, metalness: 0.0, side: THREE.DoubleSide })),
    stoneRoad: trackMat(applyWorldBoxPBR(new THREE.MeshStandardMaterial({
      map: flagstone.map, roughnessMap: flagstone.roughnessMap,
      roughness: 0.88, metalness: 0.0,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }), 3.6, 0.36, 'roman-flagstone-v2', 0.2)),
    interpretivePath: trackMat(applyWorldBoxPBR(new THREE.MeshStandardMaterial({
      map: flagstone.map, color: '#ddd1b8', roughness: 0.95, metalness: 0.0,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }), 4.6, 0.22, 'interp-path-v2', 0.24)),
    mosaicFloor: trackMat(new THREE.MeshStandardMaterial({
      map: mosaic.map, normalMap: mosaic.normalMap, normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.58, metalness: 0.01, envMapIntensity: 0.7,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    })),
    theatreStone: trackMat(applyWorldBoxPBR(new THREE.MeshStandardMaterial({
      map: travertine.map, color: '#dcd4c4', roughness: 0.78, metalness: 0.0,
    }), 3.0, 0.22, 'theatre-stone-v2', 0.2)),
    quayStone: trackMat(applyWorldBoxPBR(new THREE.MeshStandardMaterial({
      map: flagstone.map, color: '#c8bfb0', roughnessMap: flagstone.roughnessMap,
      roughness: 0.84, metalness: 0.0,
    }), 3.6, 0.4, 'quay-stone-v2', 0.24)),
    foliageCanopy: trackMat(new THREE.MeshStandardMaterial({ color: '#536841', roughness: 0.94, metalness: 0.0 })),
    foliageOliveSprite: trackMat(new THREE.MeshStandardMaterial({
      map: oliveSprite, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.88, metalness: 0.0,
    })),
    foliageCypress: trackMat(new THREE.MeshStandardMaterial({ color: '#2e4528', roughness: 0.94, metalness: 0.0 })),
    foliageScrub: trackMat(new THREE.MeshStandardMaterial({ color: '#475933', roughness: 0.95, metalness: 0.0 })),
    foliageTrunk: trackMat(new THREE.MeshStandardMaterial({ color: '#5c4837', roughness: 0.95, metalness: 0.0 })),
    boulderRock: trackMat(new THREE.MeshStandardMaterial({ color: '#9c9382', roughness: 0.92, metalness: 0.0 })),
    contactAo: trackMat(new THREE.MeshBasicMaterial({
      map: aoTex, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    })),
    evidenceWire: trackMat(new THREE.MeshBasicMaterial({ color: '#f59e0b', wireframe: true, transparent: true, opacity: 0.78 })),
    confidenceMaterials: {
      A: trackMat(new THREE.MeshStandardMaterial({ map: confTexA, roughness: 0.7 })),
      B: trackMat(new THREE.MeshStandardMaterial({ map: confTexB, roughness: 0.7 })),
      C: trackMat(new THREE.MeshStandardMaterial({ map: confTexC, roughness: 0.7 })),
      D: trackMat(new THREE.MeshStandardMaterial({ map: confTexD, roughness: 0.7 })),
      null: trackMat(new THREE.MeshStandardMaterial({ map: confTexN, roughness: 0.7 })),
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
