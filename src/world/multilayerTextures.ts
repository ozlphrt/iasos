import * as THREE from 'three';
import { createSeededRandom } from './coordinates.ts';
import { heightToNormalCanvasScharr } from './normalMapping.ts';

/**
 * Reference-driven, multilayer procedural PBR texture generator.
 *
 * Every generator synthesizes a coordinated set of maps
 *   - albedo (`map`, SRGBColorSpace, ZERO baked directional shadows)
 *   - roughness (`roughnessMap`, NoColorSpace)
 *   - tangent-space OpenGL normal (`normalMap`, NoColorSpace)
 *   - optional metalness (`metalnessMap`, NoColorSpace)
 * from a SINGLE underlying structural height/mask field composed at three scales:
 *   - Macro: broad tonal drift, quarry bedding, wear corridors, environmental exposure
 *   - Meso:  staggered masonry/slabs, cathedral grain & knots, tool marks, cracks, seams
 *   - Micro: crystalline pores, fine scratches, aggregate grit, fiber slub, roughness jitter
 */

export interface MultilayerBakeOpts {
  seed: number;
  size: number;
  aniso: number;
  patternDensity: number;
  contrast: number;
  colorVariation: number;
  surfaceDetail: number;
  weathering: number;
}

export interface MultilayerPbrMaps {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  metalnessMap?: THREE.CanvasTexture;
}

export interface VoronoiSample {
  d1: number;
  d2: number;
  edge: number;
  id: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function softSat(x: number, k = 0.68): number {
  return 1 - Math.exp(-Math.max(0, x) * k);
}

/** Soft-saturates high slider values so baked maps stay realistic and never clip or over-bump. */
function calibrateOpts(opts: MultilayerBakeOpts): MultilayerBakeOpts {
  return {
    ...opts,
    patternDensity: clamp(opts.patternDensity, 0.5, 2.4),
    contrast: 0.55 + 1.05 * softSat(Math.max(0, opts.contrast - 0.35), 0.62),
    colorVariation: 1.55 * softSat(opts.colorVariation, 0.60),
    surfaceDetail: 0.38 + 1.15 * softSat(Math.max(0, opts.surfaceDetail - 0.2), 0.50),
    weathering: 1.40 * softSat(opts.weathering, 0.66),
  };
}

function clampByte(v: number): number {
  const r = Math.round(v);
  return r < 0 ? 0 : r > 255 ? 255 : r;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0 || 1e-6));
  return t * t * (3 - 2 * t);
}

function applyContrast(v: number, pivot: number, contrast: number): number {
  return pivot + (v - pivot) * contrast;
}

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function hash2(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix | 0, 374761393) + Math.imul(iy | 0, 668265263) + Math.imul(seed | 0, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function fastPow2Noise(x: number, y: number, mask: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const x0 = ix & mask;
  const x1 = (x0 + 1) & mask;
  const y0 = iy & mask;
  const y1 = (y0 + 1) & mask;
  const a = hash2(x0, y0, seed);
  const b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed);
  const d = hash2(x1, y1, seed);
  const top = a + (b - a) * u;
  return top + ((c + (d - c) * u) - top) * v;
}

/** Fast 2-octave power-of-2 periodic fBM (zero loop overhead). */
function fastFbm2(u: number, v: number, f0: number, seed: number): number {
  const m0 = f0 - 1;
  const m1 = (f0 << 1) - 1;
  const n0 = fastPow2Noise(u * f0, v * f0, m0, seed);
  const n1 = fastPow2Noise(u * (f0 << 1), v * (f0 << 1), m1, seed + 31);
  return n0 * 0.6667 + n1 * 0.3333;
}

/** Fast 2-octave power-of-2 periodic ridged fBM (zero loop overhead). */
function fastRidged2(u: number, v: number, f0: number, seed: number): number {
  const f1 = f0 << 1;
  const r0 = 1 - Math.abs(fastPow2Noise(u * f0, v * f0, f0 - 1, seed) * 2 - 1);
  const r1 = 1 - Math.abs(fastPow2Noise(u * f1, v * f1, f1 - 1, seed + 47) * 2 - 1);
  return r0 * r0 * 0.6667 + r1 * r1 * 0.3333;
}

/** Toroidally wrapping Hermite value noise on [0, 1] with power-of-2 bitmask fast path. */
export function tileNoise(x: number, y: number, per: number, seed: number): number {
  const p = Math.max(1, per | 0);
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  let x0: number;
  let x1: number;
  let y0: number;
  let y1: number;
  if ((p & (p - 1)) === 0) {
    const mask = p - 1;
    x0 = ix & mask;
    x1 = (x0 + 1) & mask;
    y0 = iy & mask;
    y1 = (y0 + 1) & mask;
  } else {
    x0 = ((ix % p) + p) % p;
    x1 = x0 + 1;
    if (x1 === p) x1 = 0;
    y0 = ((iy % p) + p) % p;
    y1 = y0 + 1;
    if (y1 === p) y1 = 0;
  }
  const a = hash2(x0, y0, seed);
  const b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed);
  const d = hash2(x1, y1, seed);
  return (a + (b - a) * u) + ((c + (d - c) * u) - (a + (b - a) * u)) * v;
}

/** Toroidally wrapping multi-octave fractional Brownian motion on [0, 1]. */
export function fbmTile(u: number, v: number, baseFreq: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = Math.max(1, Math.round(baseFreq));
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += tileNoise(u * freq, v * freq, freq, seed + i * 31) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

/** Toroidally wrapping ridged fBM on [0, 1] for cracks, calcite veins, and drying checks. */
export function ridgedFbmTile(u: number, v: number, baseFreq: number, seed: number, octaves = 3): number {
  let sum = 0;
  let amp = 0.5;
  let freq = Math.max(1, Math.round(baseFreq));
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = tileNoise(u * freq, v * freq, freq, seed + i * 47);
    const r = 1 - Math.abs(n * 2 - 1);
    sum += r * r * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

/** Toroidally wrapping 2D Voronoi cellular noise (returns distances, edge gap, cell id). */
export function voronoiTile(u: number, v: number, cells: number, seed: number): VoronoiSample {
  const per = Math.max(2, Math.round(cells));
  const px = u * per;
  const py = v * per;
  const ix = Math.floor(px);
  const iy = Math.floor(py);
  let d1Sq = 1e9;
  let d2Sq = 1e9;
  let bestId = 0;

  for (let oy = -1; oy <= 1; oy++) {
    const cy = (((iy + oy) % per) + per) % per;
    const baseY = iy + oy;
    for (let ox = -1; ox <= 1; ox++) {
      const cx = (((ix + ox) % per) + per) % per;
      const baseX = ix + ox;
      const jx = hash2(cx, cy, seed) * 0.82 + 0.09;
      const jy = hash2(cx, cy, seed + 193) * 0.82 + 0.09;
      const dx = baseX + jx - px;
      const dy = baseY + jy - py;
      const dSq = dx * dx + dy * dy;
      if (dSq < d1Sq) {
        d2Sq = d1Sq;
        d1Sq = dSq;
        bestId = hash2(cx, cy, seed + 701);
      } else if (dSq < d2Sq) {
        d2Sq = dSq;
      }
    }
  }
  const d1 = Math.sqrt(d1Sq);
  const d2 = Math.sqrt(d2Sq);
  return { d1, d2, edge: d2 - d1, id: bestId };
}

/**
 * Converts a periodic height canvas (red channel 0..255) into a tangent-space OpenGL normal map.
 * Matches existing proceduralMaterials.ts Sobel axis conventions (+X right, +Y up).
 */
export function heightToNormalCanvas(heightCanvas: HTMLCanvasElement, strength = 2.4): HTMLCanvasElement {
  return heightToNormalCanvasScharr(heightCanvas, strength);
}

export function finalizeCanvasTexture(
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
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function finalizePbrSet(
  cAlb: HTMLCanvasElement,
  cRough: HTMLCanvasElement,
  cH: HTMLCanvasElement,
  normalStrength: number,
  aniso: number,
  repeatX = 1,
  repeatY = 1,
  cMetal?: HTMLCanvasElement
): MultilayerPbrMaps {
  const out: MultilayerPbrMaps = {
    map: finalizeCanvasTexture(cAlb, true, repeatX, repeatY, aniso),
    roughnessMap: finalizeCanvasTexture(cRough, false, repeatX, repeatY, aniso),
    normalMap: finalizeCanvasTexture(heightToNormalCanvas(cH, normalStrength), false, repeatX, repeatY, aniso),
  };
  if (cMetal) {
    out.metalnessMap = finalizeCanvasTexture(cMetal, false, repeatX, repeatY, aniso);
  }
  return out;
}

/**
 * 1. Staggered Roman Proconnesos marble flagstones (5+ irregular ashlar rows, replacing 4×4 square grid).
 * Macro: broad slab-bed tonal drift & diagonal geological banding + subtle pedestrian wear corridor.
 * Meso:  staggered rectangular slabs, per-slab Proconnesos strata orientation/offset, mortar joints & fine veins.
 * Micro: crystalline grain, directional pedestrian scuff scratches, satin centers vs chalky dusty joints.
 * ZERO baked dark joint outlines or directional shadows in albedo.
 */
export function bakeProconnesosMarblePaving(opts: MultilayerBakeOpts): MultilayerPbrMaps {
  const { size, seed, aniso, patternDensity, contrast, colorVariation, surfaceDetail, weathering } = calibrateOpts(opts);
  const rand = createSeededRandom(seed);
  const [cAlb, ctxA] = makeCanvas(size);
  const [cRough, ctxR] = makeCanvas(size);
  const [cH, ctxH] = makeCanvas(size);
  const imgA = ctxA.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);
  const imgH = ctxH.createImageData(size, size);

  const rows = clamp(Math.round(5 * patternDensity), 4, 7);
  const rawH = Array.from({ length: rows }, (_, r) => 0.84 + (r % 2 === 0 ? 0.14 : -0.06) + rand() * 0.22);
  const sumH = rawH.reduce((a, b) => a + b, 0);
  const rowBounds: number[] = [0];
  let accY = 0;
  for (let r = 0; r < rows; r++) {
    accY += rawH[r];
    rowBounds.push(r === rows - 1 ? size : Math.round((accY / sumH) * size));
  }

  const palette = [
    new THREE.Color('#e6dfd2'),
    new THREE.Color('#ded7ca'),
    new THREE.Color('#d6cfc1'),
    new THREE.Color('#e2dbd0'),
    new THREE.Color('#d9d1c3'),
    new THREE.Color('#ebe4d7'),
  ];

  interface SlabInfo {
    col: THREE.Color;
    offX: number;
    offY: number;
    cosA: number;
    sinA: number;
    freq: number;
    heightBias: number;
    tone: number;
    wear: number;
  }

  const rowSplits: number[][] = [];
  const rowSlabs: SlabInfo[][] = [];
  const scale = size / 512;

  for (let r = 0; r < rows; r++) {
    const cols = clamp(Math.round((2.6 + rand() * 1.4) * Math.sqrt(patternDensity)), 2, 5);
    const splits: number[] = [0];
    const slabs: SlabInfo[] = [];
    const shift = Math.round(((r * 0.37 + rand() * 0.22) % 1) * size);
    const rawW = Array.from({ length: cols }, () => 0.72 + rand() * 0.65);
    const sumW = rawW.reduce((a, b) => a + b, 0);
    let accX = 0;
    for (let c = 0; c < cols; c++) {
      if (c < cols - 1) {
        accX += rawW[c];
        splits.push(Math.round((accX / sumW) * size));
      }
      const angle = (rand() - 0.5) * 0.42 + (c % 2 === 0 ? 0.14 : -0.14);
      slabs.push({
        col: palette[Math.floor(rand() * palette.length)],
        offX: rand() * 12,
        offY: rand() * 12,
        cosA: Math.cos(angle),
        sinA: Math.sin(angle),
        freq: 4.5 + rand() * 4.5,
        heightBias: (rand() - 0.5) * 14,
        tone: (rand() - 0.5) * 0.11,
        wear: 0.7 + rand() * 0.55,
      });
    }
    splits.push(size);
    // Attach row stagger shift in a parallel array using slabs[0] offset safely via shift store
    rowSplits.push([shift, ...splits]);
    rowSlabs.push(slabs);
  }

  const aData = imgA.data;
  const rData = imgR.data;
  const hData = imgH.data;
  const invSize = 1 / size;
  const s13 = seed + 13;
  const s29 = seed + 29;
  const s47 = seed + 47;
  const s83 = seed + 83;
  const s127 = seed + 127;
  const s211 = seed + 211;
  const s401 = seed + 401;
  const s439 = seed + 439;
  const weatherEff = Math.max(0.45, weathering);

  for (let y = 0; y < size; y++) {
    const v = y * invSize;
    const rowOffPx = y * size;
    for (let x = 0; x < size; x++) {
      const u = x * invSize;
      // Subtle organic warp so mortar seams feel hand-dressed, not CAD razor lines
      const warpX = (fastPow2Noise(u * 8, v * 8, 7, s29) - 0.5) * 3.8 * scale;
      const warpY = (fastPow2Noise(u * 8, v * 8, 7, s47) - 0.5) * 2.8 * scale;
      let wy = y + warpY;
      if (wy < 0) wy += size;
      else if (wy >= size) wy -= size;

      let rIdx = 0;
      while (rIdx < rows - 1 && wy >= rowBounds[rIdx + 1]) rIdx++;
      const y0 = rowBounds[rIdx];
      const y1 = rowBounds[rIdx + 1];
      const ly = Math.min(wy - y0, y1 - wy);

      const packed = rowSplits[rIdx];
      let wx = x + packed[0] + warpX;
      while (wx >= size) wx -= size;
      while (wx < 0) wx += size;
      let cIdx = 0;
      const maxCol = packed.length - 3;
      while (cIdx < maxCol && wx >= packed[cIdx + 2]) cIdx++;
      const sx0 = packed[cIdx + 1];
      const sx1 = packed[cIdx + 2];
      const lx = Math.min(wx - sx0, sx1 - wx);
      const edge = lx < ly ? lx : ly;

      const microGrain = fastPow2Noise(u * 64, v * 64, 63, s127);
      const jointW = (1.6 + (fastPow2Noise(u * 32, v * 32, 31, s83) - 0.5) * 0.7) * scale;
      const idx = (rowOffPx + x) * 4;

      if (edge < jointW) {
        const m = 0.90 + (microGrain - 0.5) * 0.14 - weathering * 0.06;
        aData[idx] = clampByte(192 * m);
        aData[idx + 1] = clampByte(183 * m);
        aData[idx + 2] = clampByte(166 * m);
        aData[idx + 3] = 255;

        const jr = clampByte(234 + (microGrain - 0.5) * 18);
        rData[idx] = rData[idx + 1] = rData[idx + 2] = jr;
        rData[idx + 3] = 255;

        const jh = clampByte(72 + microGrain * 22);
        hData[idx] = hData[idx + 1] = hData[idx + 2] = jh;
        hData[idx + 3] = 255;
      } else {
        const slab = rowSlabs[rIdx][cIdx];
        const macroDrift = fastFbm2(u, v, 4, s13);
        const wearCorridor = smoothstep(0.15, 0.85, fastPow2Noise(u * 2 + v * 0.5, v * 2, 1, s211));
        const su = u * slab.cosA - v * slab.sinA + slab.offX;
        const sv = u * slab.sinA + v * slab.cosA + slab.offY;
        const strataField = fastFbm2(su, sv, 8, seed + (rIdx * 11 + cIdx) * 17);

        // Proconnesos parallel grey-blue bands + thin calcite cross-veins
        const bandPhase = (su * 0.65 + sv * slab.freq * 0.55) * 6.2831853 + strataField * 4.2;
        const strata = Math.sin(bandPhase) * 0.5 + 0.5;
        const veinRaw = fastRidged2(su * 1.15 + strataField * 0.28, sv * 1.15, 4, seed + 313 + rIdx * 7);
        const vt = clamp01((veinRaw - 0.68) * 3.1);
        const vein = vt * vt;

        // Fine directional pedestrian scuff scratches (micro roughness + tiny height cut)
        const scuffA = fastPow2Noise(u * 26 + v * 5, v * 12, 31, s401);
        const scuffB = fastPow2Noise(u * 14, v * 28 - u * 4, 31, s439);
        const scuff = (scuffA > 0.89 ? (scuffA - 0.89) * 5.0 : 0) + (scuffB > 0.90 ? (scuffB - 0.90) * 4.5 : 0);

        const bev = clamp01((edge - jointW) / (4.2 * scale));
        const dxC = (wx - (sx0 + sx1) * 0.5) / Math.max(1, (sx1 - sx0) * 0.5);
        const dyC = (wy - (y0 + y1) * 0.5) / Math.max(1, (y1 - y0) * 0.5);
        const slabCenterDist = Math.sqrt(dxC * dxC + dyC * dyC);
        const footPolish = clamp01(1 - slabCenterDist * 0.72) * (0.55 + wearCorridor * 0.45) * slab.wear;

        const edgeDust = clamp((1 - bev) * 0.15 * weathering, 0, 0.24);
        const strataShade = (strata - 0.5) * contrast * 0.095 * colorVariation;
        const toneMul = 1.0 + slab.tone * colorVariation + (macroDrift - 0.5) * 0.09 * colorVariation - strataShade;
        const lum = toneMul + (microGrain - 0.5) * 0.04 * surfaceDetail;

        const rBase = slab.col.r * 255 * lum + vein * 18 * contrast;
        const gBase = slab.col.g * 255 * lum + vein * 16 * contrast;
        const bBase = slab.col.b * 255 * lum + vein * 14 * contrast + (strata > 0.55 ? 2 : 0);
        const invDust = 1 - edgeDust;
        aData[idx] = clampByte(rBase * invDust + 196 * edgeDust);
        aData[idx + 1] = clampByte(gBase * invDust + 185 * edgeDust);
        aData[idx + 2] = clampByte(bBase * invDust + 165 * edgeDust);
        aData[idx + 3] = 255;

        const rv =
          132 +
          (0.5 - strataField) * 28 * contrast +
          (1 - bev) * 86 * weatherEff -
          footPolish * 24 +
          scuff * 38 * surfaceDetail;
        const rvb = clampByte(clamp(rv, 96, 246));
        rData[idx] = rData[idx + 1] = rData[idx + 2] = rvb;
        rData[idx + 3] = 255;

        const hv =
          158 +
          slab.heightBias * 0.6 +
          bev * 56 +
          (strataField - 0.5) * 14 * surfaceDetail -
          scuff * 16 * surfaceDetail -
          (vein > 0.2 ? vein * 6 : 0);
        const hvb = clampByte(clamp(hv, 56, 248));
        hData[idx] = hData[idx + 1] = hData[idx + 2] = hvb;
        hData[idx + 3] = 255;
      }
    }
  }

  ctxA.putImageData(imgA, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  ctxH.putImageData(imgH, 0, 0);
  return finalizePbrSet(cAlb, cRough, cH, 2.2 * surfaceDetail, aniso);
}

/**
 * 2. Hand-dressed Carian ashlar limestone.
 * Macro: non-uniform courses (scaled by patternDensity), quarry color drift, vertical rain wash.
 * Meso:  warped mortar joints, horizontal bedding planes, proud rustic faces, ridged hairline cracks.
 * Micro: diagonal claw-chisel mason tooling marks (varied per block) & fine oolitic porosity.
 * Zero baked directional shadows.
 */
export function bakeCarianAshlarLimestone(
  opts: MultilayerBakeOpts,
  baseHex: string,
  jointHex: string,
  baseCourses = 6
): MultilayerPbrMaps {
  const { size, seed, aniso, patternDensity, contrast, colorVariation, surfaceDetail, weathering } = calibrateOpts(opts);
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

  const courses = clamp(Math.round(baseCourses * patternDensity), 3, 9);
  const rawWeights = Array.from({ length: courses }, (_, r) =>
    r % 3 === 1 ? 0.68 + rand() * 0.18 : 0.96 + rand() * 0.34
  );
  const wSum = rawWeights.reduce((a, b) => a + b, 0);
  const courseYBounds: number[] = [0];
  let accY = 0;
  for (let r = 0; r < courses; r++) {
    accY += rawWeights[r];
    courseYBounds.push(r === courses - 1 ? size : Math.round((accY / wSum) * size));
  }

  interface BlockMeta {
    tint: number;
    warmShift: number;
    cosA: number;
    sinA: number;
    chiselFreq: number;
    crackChance: number;
    heightBias: number;
  }

  const courseSplits: number[][] = [];
  const courseMeta: BlockMeta[][] = [];
  const makeBlockMeta = (): BlockMeta => {
    const angle = 0.45 + (rand() - 0.5) * 0.55;
    return {
      tint: (rand() - 0.5) * 0.18,
      warmShift: (rand() - 0.5) * 0.08,
      cosA: Math.cos(angle),
      sinA: Math.sin(angle),
      chiselFreq: 34 + rand() * 20,
      crackChance: rand(),
      heightBias: (rand() - 0.5) * 20,
    };
  };
  for (let r = 0; r < courses; r++) {
    const splits: number[] = [0];
    const metas: BlockMeta[] = [];
    const isNarrow = r % 3 === 1;
    const minW = (isNarrow ? 64 : 88) * scale / Math.sqrt(patternDensity);
    const spanW = (isNarrow ? 68 : 104) * scale / Math.sqrt(patternDensity);
    let x = Math.round(rand() * 44 * scale);
    if (x > 26 * scale) {
      splits.push(x);
      metas.push(makeBlockMeta());
    }
    while (x < size - minW * 0.9) {
      x += minW + rand() * spanW;
      if (x < size - minW * 0.55) splits.push(Math.round(x));
      metas.push(makeBlockMeta());
    }
    splits.push(size);
    if (metas.length < splits.length - 1) {
      metas.push(makeBlockMeta());
    }
    courseSplits.push(splits);
    courseMeta.push(metas);
  }

  const aData = imgA.data;
  const rData = imgR.data;
  const hData = imgH.data;
  const invSize = 1 / size;
  const bR255 = baseCol.r * 255;
  const bG255 = baseCol.g * 255;
  const bB255 = baseCol.b * 255;
  const jR255 = jointCol.r * 255;
  const jG255 = jointCol.g * 255;
  const jB255 = jointCol.b * 255;
  const pitProb = 0.045 * Math.max(0.4, surfaceDetail);
  const weatherEff = Math.max(0.4, weathering);

  for (let y = 0; y < size; y++) {
    const v = y * invSize;
    const rowOffPx = y * size;
    for (let x = 0; x < size; x++) {
      const u = x * invSize;
      const warpX = (fastPow2Noise(u * 8, v * 8, 7, seed + 17) - 0.5) * 9.5 * scale;
      const warpY = (fastPow2Noise(u * 8, v * 8, 7, seed + 43) - 0.5) * 6.5 * scale;
      let wx = x + warpX;
      if (wx < 0) wx += size;
      else if (wx >= size) wx -= size;
      let wy = y + warpY;
      if (wy < 0) wy += size;
      else if (wy >= size) wy -= size;

      let rIdx = 0;
      while (rIdx < courses - 1 && wy >= courseYBounds[rIdx + 1]) rIdx++;
      const ly = Math.min(wy - courseYBounds[rIdx], courseYBounds[rIdx + 1] - wy);

      const splits = courseSplits[rIdx];
      let bIdx = 0;
      while (bIdx < splits.length - 2 && wx >= splits[bIdx + 1]) bIdx++;
      const lx = Math.min(wx - splits[bIdx], splits[bIdx + 1] - wx);
      const edgeDist = lx < ly ? lx : ly;

      const fine = fastPow2Noise(u * 32, v * 32, 31, seed + 89);
      const jointW = (2.1 + (fine - 0.5) * 1.4) * scale;
      const idx = (rowOffPx + x) * 4;

      if (edgeDist < jointW) {
        const m = 0.88 + fine * 0.18 - weathering * 0.05;
        aData[idx] = clampByte(jR255 * m);
        aData[idx + 1] = clampByte(jG255 * m);
        aData[idx + 2] = clampByte(jB255 * m);
        aData[idx + 3] = 255;

        const jr = clampByte(242 + (fine - 0.5) * 12);
        rData[idx] = rData[idx + 1] = rData[idx + 2] = jr;
        rData[idx + 3] = 255;

        const jh = clampByte(28 + fine * 18);
        hData[idx] = hData[idx + 1] = hData[idx + 2] = jh;
        hData[idx + 3] = 255;
      } else {
        const macro = fastFbm2(u, v, 4, seed + 9);
        const rainStreak = fastFbm2(u * 2.0, v * 0.5, 4, seed + 29);
        const bed = fastFbm2(u * 0.7, v * 5.0, 8, seed + 61);
        const poreA = hash2((u * 256) | 0, (v * 256) | 0, seed + 157);
        const poreB = fastPow2Noise(u * 64, v * 64, 63, seed + 179);

        const meta = courseMeta[rIdx][bIdx] ?? courseMeta[rIdx][0];
        const bevel = clamp01((edgeDist - jointW) / (7.5 * scale));
        const draftBand = smoothstep(5.5 * scale, 13.5 * scale, edgeDist);

        const cx = u * meta.cosA - v * meta.sinA;
        const chiselWave = Math.sin(cx * 6.2831853 * meta.chiselFreq + bed * 1.6);
        const chisel = chiselWave * (0.35 + draftBand * 0.65) * surfaceDetail;

        let crack = 0;
        if (meta.crackChance > 0.52 && weathering > 0.05) {
          const rf = fastRidged2(u * 1.2 + bIdx * 0.37, v * 1.2 + rIdx * 0.51, 4, seed + 251);
          const ct = clamp01((rf - 0.80) * 5.0);
          crack = ct * ct * clamp01(weathering);
        }

        const isPit = poreA < pitProb || poreB < 0.08;
        const rainWash = clamp(rainStreak > 0.58 ? (rainStreak - 0.58) * 0.20 * weathering : 0, 0, 0.14);
        const dustyEdge = clamp((1 - bevel) * 0.16 * weathering, 0, 0.26);
        const delta =
          (bed - 0.5) * contrast * 0.12 +
          (macro - 0.5) * 0.10 * colorVariation +
          meta.tint * colorVariation +
          (fine - 0.5) * 0.08 * surfaceDetail +
          chisel * 0.022 -
          rainWash -
          crack * 0.16;
        const lum = (0.98 + delta) * (isPit ? 0.88 : 1.0);
        const ws = meta.warmShift * colorVariation;

        const rS = bR255 * lum * (1 + ws);
        const gS = bG255 * lum * (1 + ws * 0.2);
        const bS = bB255 * lum * (1 - ws * 0.6);
        const invDust = 1 - dustyEdge;
        aData[idx] = clampByte(rS * invDust + jR255 * dustyEdge);
        aData[idx + 1] = clampByte(gS * invDust + jG255 * dustyEdge);
        aData[idx + 2] = clampByte(bS * invDust + jB255 * dustyEdge);
        aData[idx + 3] = 255;

        const rv =
          196 +
          (0.5 - bed) * 34 * contrast +
          (1 - bevel) * 32 * weatherEff +
          (isPit ? 22 : 0) +
          crack * 42 +
          Math.abs(chisel) * 8;
        const rvb = clampByte(clamp(rv, 162, 248));
        rData[idx] = rData[idx + 1] = rData[idx + 2] = rvb;
        rData[idx + 3] = 255;

        const hv =
          126 +
          meta.heightBias * 0.45 +
          bevel * 78 +
          draftBand * 12 +
          (bed - 0.5) * 26 +
          chisel * 8 -
          crack * 68 -
          (isPit ? 38 : 0);
        const hvb = clampByte(clamp(hv, 24, 250));
        hData[idx] = hData[idx + 1] = hData[idx + 2] = hvb;
        hData[idx + 3] = 255;
      }
    }
  }

  ctxA.putImageData(imgA, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  ctxH.putImageData(imgH, 0, 0);
  return finalizePbrSet(cAlb, cRough, cH, 3.0 * surfaceDetail, aniso);
}

/**
 * 3. Aged Iasos polychrome marble (cipollino rosso / red-and-white brecciated marble).
 * Macro: staggered rectangular veneer slabs & broad metamorphic fold zones.
 * Meso:  brecciated Voronoi calcite clasts + sinuous calcite veins + thin dusty mortar seams.
 * Micro: honed calcite sheen vs matte oxide matrix & fine micro-pitting.
 */
export function bakeIasosPolychromeMarble(opts: MultilayerBakeOpts): MultilayerPbrMaps {
  const { size, seed, aniso, patternDensity, contrast, colorVariation, surfaceDetail, weathering } = calibrateOpts(opts);
  const rand = createSeededRandom(seed);
  const [cAlb, ctxA] = makeCanvas(size);
  const [cRough, ctxR] = makeCanvas(size);
  const [cH, ctxH] = makeCanvas(size);
  const imgA = ctxA.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);
  const imgH = ctxH.createImageData(size, size);

  const rows = clamp(Math.round(4 * patternDensity), 3, 6);
  const stepY = size / rows;
  const scale = size / 512;
  const rowShift = Array.from({ length: rows }, (_, r) => Math.round(((r * 0.43 + rand() * 0.14) % 1) * size));
  const rowCols = Array.from({ length: rows }, () => clamp(Math.round(2.5 + rand() * 1.5), 2, 4));
  const cellTint = Array.from({ length: rows * 5 }, () => (rand() - 0.5) * 0.16);
  const cellOff = Array.from({ length: rows * 5 }, () => rand() * 10);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const r = Math.min(rows - 1, Math.floor(y / stepY));
    const ly = Math.min(y - r * stepY, (r + 1) * stepY - y);
    const cols = rowCols[r];
    const stepX = size / cols;
    const shift = rowShift[r];

    for (let x = 0; x < size; x++) {
      const u = x / size;
      const wx = ((x + shift) % size + size) % size;
      const c = Math.min(cols - 1, Math.floor(wx / stepX));
      const lx = Math.min(wx - c * stepX, (c + 1) * stepX - wx);
      const edge = Math.min(lx, ly);
      const cellIdx = r * 5 + c;

      const micro = tileNoise(u * 40, v * 40, 40, seed + 53);
      const pit = hash2(Math.floor(u * 192), Math.floor(v * 192), seed + 97);
      const idx = (y * size + x) * 4;

      if (edge < 1.9 * scale) {
        const m = 0.88 + (micro - 0.5) * 0.16;
        imgA.data[idx] = clampByte(152 * m);
        imgA.data[idx + 1] = clampByte(140 * m);
        imgA.data[idx + 2] = clampByte(126 * m);
        imgA.data[idx + 3] = 255;
        imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = 242;
        imgR.data[idx + 3] = 255;
        imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = 42;
        imgH.data[idx + 3] = 255;
      } else {
        const su = u + cellOff[cellIdx] * 0.17;
        const sv = v + cellOff[cellIdx] * 0.13;
        const fold = fbmTile(su, sv, 4, seed + cellIdx * 11, 3);
        const vor = voronoiTile(su, sv, Math.max(4, Math.round(6 * patternDensity)), seed + 131 + r * 5);
        const veinRidge = ridgedFbmTile(su * 1.1 + fold * 0.35, sv * 1.1, 4, seed + 223, 3);
        const vein = clamp01(
          Math.pow(clamp01((veinRidge - 0.62) * 2.6), 1.6) +
          (1 - smoothstep(0.0, 0.14, vor.edge)) * 0.65
        );
        const clastMask = smoothstep(0.62, 0.92, vor.id) * smoothstep(0.08, 0.22, vor.edge) * 0.55;
        const whiteMix = clamp01((vein * 0.82 + clastMask) * (0.7 + 0.3 * contrast));

        const bevel = clamp01((edge - 1.9 * scale) / (4.5 * scale));
        const dust = clamp((1 - bevel) * 0.16 * weathering, 0, 0.26);
        const tone = 1.0 + cellTint[cellIdx] * colorVariation + (micro - 0.5) * 0.08 * surfaceDetail;
        const isPit = pit < 0.05 * Math.max(0.4, surfaceDetail);

        const oxR = 144 + applyContrast(fold - 0.5, 0, contrast) * 34 * colorVariation;
        const oxG = 86 + applyContrast(fold - 0.5, 0, contrast) * 22 * colorVariation;
        const oxB = 76 + applyContrast(fold - 0.5, 0, contrast) * 18 * colorVariation;

        const rr = (oxR * (1 - whiteMix) + 216 * whiteMix) * tone * (isPit ? 0.88 : 1);
        const gg = (oxG * (1 - whiteMix) + 206 * whiteMix) * tone * (isPit ? 0.88 : 1);
        const bb = (oxB * (1 - whiteMix) + 190 * whiteMix) * tone * (isPit ? 0.88 : 1);

        imgA.data[idx] = clampByte(rr * (1 - dust) + 184 * dust);
        imgA.data[idx + 1] = clampByte(gg * (1 - dust) + 172 * dust);
        imgA.data[idx + 2] = clampByte(bb * (1 - dust) + 156 * dust);
        imgA.data[idx + 3] = 255;

        // Honed calcite veins (0.36-0.52) vs weathered oxide matrix (0.56-0.74) vs pits/edges (0.85-0.96)
        const rv =
          138 -
          whiteMix * 32 * contrast +
          (0.5 - fold) * 28 +
          (1 - bevel) * 84 * Math.max(0.4, weathering) +
          (isPit ? 54 : 0);
        imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = clampByte(clamp(rv, 92, 246));
        imgR.data[idx + 3] = 255;

        const hv = 142 + bevel * 68 + whiteMix * 16 + (micro - 0.5) * 18 - (isPit ? 46 : 0);
        imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = clampByte(clamp(hv, 36, 248));
        imgH.data[idx + 3] = 255;
      }
    }
  }

  ctxA.putImageData(imgA, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  ctxH.putImageData(imgH, 0, 0);
  return finalizePbrSet(cAlb, cRough, cH, 2.3 * surfaceDetail, aniso);
}

/**
 * 4. Aged Anatolian cedar timber (solid adze-hewn beams OR irregular ceiling planks with pegs).
 * Macro: heartwood/sapwood gradient & dust/weathering tone drift.
 * Meso:  cathedral concentric growth rings warped around knots, drying checks, adze scallops (beams),
 *        irregular plank seams + butt joints + wooden dowel pegs (planks).
 * Micro: fine anisotropic wood fibers & resinous vs dusty pore roughness contrast.
 */
export function bakeAgedCedarTimber(
  opts: MultilayerBakeOpts,
  baseRgb: [number, number, number],
  withPlanks: boolean
): MultilayerPbrMaps {
  const { size, seed, aniso, patternDensity, contrast, colorVariation, surfaceDetail, weathering } = calibrateOpts(opts);
  const rand = createSeededRandom(seed);
  const [cAlb, ctxA] = makeCanvas(size);
  const [cRough, ctxR] = makeCanvas(size);
  const [cH, ctxH] = makeCanvas(size);
  const imgA = ctxA.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);
  const imgH = ctxH.createImageData(size, size);
  const [rBase, gBase, bBase] = baseRgb;
  const scale = size / 512;

  const planks = withPlanks ? clamp(Math.round(12 * patternDensity), 6, 18) : 1;
  const rawW = Array.from({ length: planks }, () => 0.68 + rand() * 0.64);
  const sumW = rawW.reduce((a, b) => a + b, 0);
  const bounds: number[] = [0];
  let acc = 0;
  for (let p = 0; p < planks; p++) {
    acc += rawW[p];
    bounds.push(p === planks - 1 ? size : Math.round((acc / sumW) * size));
  }

  const hasButt = Array.from({ length: planks }, () => withPlanks && rand() > 0.44);
  const buttX = Array.from({ length: planks }, () => Math.round((0.18 + rand() * 0.64) * size));
  const toneA = Array.from({ length: planks }, () => (rand() - 0.5) * 0.18);
  const toneB = Array.from({ length: planks }, () => (rand() - 0.5) * 0.18);
  const ringFreq = Array.from({ length: planks }, () => 7.0 + rand() * 5.0);
  const ringOff = Array.from({ length: planks }, () => rand() * 1.4 - 0.2);

  const knotCount = withPlanks ? clamp(Math.round(6 * patternDensity), 3, 10) : 4;
  const knots = Array.from({ length: knotCount }, () => {
    const rx = (26 + rand() * 26) * scale;
    const ry = (9 + rand() * 10) * scale;
    return {
      x: rand() * size,
      y: rand() * size,
      invRx: 1 / rx,
      invRy: 1 / ry,
      maxDx: rx * 2.1,
      maxDy: ry * 2.1,
    };
  });

  for (let y = 0; y < size; y++) {
    let pIdx = 0;
    while (pIdx < planks - 1 && y >= bounds[pIdx + 1]) pIdx++;
    const y0 = bounds[pIdx];
    const y1 = bounds[pIdx + 1];
    const seamY = withPlanks ? Math.min(y - y0, y1 - y) : size;
    const pNormY = (y - y0) / Math.max(1, y1 - y0);
    const v = y / size;

    for (let x = 0; x < size; x++) {
      const u = x / size;
      const bx = buttX[pIdx];
      const useButt = hasButt[pIdx];
      const seamX = useButt ? Math.min(Math.abs(x - bx), size - Math.abs(x - bx)) : size;
      const edgeDist = Math.min(seamY, seamX);
      const isSeam = withPlanks && (seamY < 1.3 * scale + 0.6 || (useButt && seamX < 1.2 * scale + 0.5));

      const fiberWarp = fbmTile(u * 1.2, v * 5.0, 4, seed + pIdx * 23, 2);
      const fiberFine = tileNoise(u * 12, v * 64, 64, seed + 41 + pIdx * 7);
      const macroWeather = fbmTile(u, v, 4, seed + 131, 2);

      // Knot displacement with AABB fast reject bends cathedral rings naturally around knots
      let knotFactor = 0;
      let knotWarp = 0;
      for (let k = 0; k < knots.length; k++) {
        const kn = knots[k];
        let ax = Math.abs(x - kn.x);
        if (ax > size * 0.5) ax = size - ax;
        if (ax >= kn.maxDx) continue;
        let ay = Math.abs(y - kn.y);
        if (ay > size * 0.5) ay = size - ay;
        if (ay >= kn.maxDy) continue;
        const dx = ax * kn.invRx;
        const dy = ay * kn.invRy;
        const dSq = dx * dx + dy * dy;
        if (dSq < 4.41) {
          const d = Math.sqrt(dSq);
          knotWarp += Math.exp(-d * 1.35) * 1.65;
          if (d < 1.0 && 1 - d > knotFactor) knotFactor = 1 - d;
        }
      }

      const idx = (y * size + x) * 4;
      if (isSeam) {
        const sm = 0.72 + fiberFine * 0.14;
        imgA.data[idx] = clampByte(rBase * sm);
        imgA.data[idx + 1] = clampByte(gBase * sm);
        imgA.data[idx + 2] = clampByte(bBase * sm);
        imgA.data[idx + 3] = 255;
        imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = 246;
        imgR.data[idx + 3] = 255;
        imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = 68;
        imgH.data[idx + 3] = 255;
      } else {
        // Softened cathedral growth rings & stretched longitudinal cedar fiber variation
        // (avoids zebra/corrugated striping on seasoned Anatolian cedar beams)
        const pithDist = Math.abs(pNormY - (0.5 + ringOff[pIdx] * 0.35)) * 1.45 + fiberWarp * 0.95 + knotWarp * 0.45;
        const ring = Math.sin(pithDist * Math.PI * 2 * (ringFreq[pIdx] * 0.24)) * 0.5 + 0.5;
        const latewood = smoothstep(0.42, 0.92, ring);
        const longStreak = fbmTile(u * 0.45, v * 12.0, 4, seed + 173 + pIdx * 19, 2);

        // Longitudinal drying check / split via stretched 2-octave ridged fBM
        const checkRaw = ridgedFbmTile(u * 0.55, v * 9.0, 4, seed + 307 + pIdx * 13, 2);
        const dryingCheck = Math.pow(clamp01((checkRaw - 0.87) * 6.5), 2.0) * clamp01(weathering);

        // Very subtle hand-hewn adze scallops on solid beams
        const adze = withPlanks ? 0 : (tileNoise(u * 7, v * 2.5, 8, seed + 79) - 0.5) * 0.04 * surfaceDetail;

        // Recessed wooden dowel pegs flanking plank butt joints
        let pegMask = 0;
        if (useButt && seamX > 8 * scale && seamX < 20 * scale) {
          const pegOffY = Math.min(Math.abs(pNormY - 0.28), Math.abs(pNormY - 0.72)) * (y1 - y0);
          const pegDist = Math.hypot(seamX - 14 * scale, pegOffY);
          if (pegDist < 3.4 * scale) {
            pegMask = clamp01(1 - pegDist / (3.4 * scale));
          }
        }

        const heartwood = (useButt && x >= bx ? toneB[pIdx] : toneA[pIdx]) * colorVariation;
        const dustFade = withPlanks ? clamp((1 - clamp01(edgeDist / (5.0 * scale))) * 0.14 * weathering, 0, 0.24) : 0;
        const ringContrast = applyContrast(latewood - 0.5, 0, contrast) * 0.072;
        const lum =
          (1.0 + heartwood - ringContrast + (longStreak - 0.5) * 0.12 + (fiberFine - 0.5) * 0.055 * surfaceDetail + (macroWeather - 0.5) * 0.11 * weathering + adze) *
          (1 - knotFactor * 0.20) *
          (1 - dryingCheck * 0.22) *
          (1 - pegMask * 0.14);

        // Subtle warm resin tint on latewood vs cooler silvered dusty highlights
        const rC = rBase * lum * (1 + latewood * 0.015) * (1 - dustFade) + 146 * dustFade;
        const gC = gBase * lum * (1 + latewood * 0.005) * (1 - dustFade) + 136 * dustFade;
        const bC = bBase * lum * (1 - latewood * 0.010) * (1 - dustFade) + 122 * dustFade;
        imgA.data[idx] = clampByte(rC);
        imgA.data[idx + 1] = clampByte(gC);
        imgA.data[idx + 2] = clampByte(bC);
        imgA.data[idx + 3] = 255;

        // Dry matte seasoned cedar roughness (0.72-0.95)
        const rv =
          208 -
          latewood * 14 * contrast +
          (0.5 - fiberFine) * 18 * surfaceDetail +
          knotFactor * 24 +
          dryingCheck * 36 +
          (withPlanks ? (1 - clamp01(edgeDist / (5 * scale))) * 26 : 0);
        imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = clampByte(clamp(rv, 172, 248));
        imgR.data[idx + 3] = 255;

        const edgeBev = withPlanks ? clamp01(edgeDist / (4.5 * scale)) : 1.0;
        const hv =
          148 +
          edgeBev * 36 +
          latewood * 7 * surfaceDetail +
          adze * 140 +
          (fiberFine - 0.5) * 10 * surfaceDetail -
          knotFactor * 20 -
          dryingCheck * 36 -
          pegMask * 20;
        imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = clampByte(clamp(hv, 56, 240));
        imgH.data[idx + 3] = 255;
      }
    }
  }

  ctxA.putImageData(imgA, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  ctxH.putImageData(imgH, 0, 0);
  return finalizePbrSet(cAlb, cRough, cH, (withPlanks ? 1.0 : 1.15) * surfaceDetail, aniso);
}

/**
 * 5. Kiln-fired terracotta clay (either continuous clay bisque for procedural 3D roofs,
 * OR height-driven staggered imbrex/tegula tile rows with ZERO dark overlap shadows in albedo!).
 */
export function bakeFiredTerracottaClay(
  opts: MultilayerBakeOpts,
  withTileGrooves: boolean,
  repeatX = 1,
  repeatY = 1
): MultilayerPbrMaps {
  const { size, seed, aniso, patternDensity, contrast, colorVariation, surfaceDetail, weathering } = calibrateOpts(opts);
  const rand = createSeededRandom(seed);
  const [cAlb, ctxA] = makeCanvas(size);
  const [cRough, ctxR] = makeCanvas(size);
  const [cH, ctxH] = makeCanvas(size);
  const imgA = ctxA.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);
  const imgH = ctxH.createImageData(size, size);

  const cols = clamp(Math.round(10 * patternDensity), 6, 16);
  const rows = clamp(Math.round(7 * patternDensity), 4, 12);
  const tileTint = Array.from({ length: cols * rows }, () => (rand() - 0.5) * 0.24);
  const tileWarm = Array.from({ length: cols * rows }, () => (rand() - 0.5) * 0.14);
  const tileMoss = Array.from({ length: cols * rows }, () => rand());

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const fy = v * rows;
    const r = Math.min(rows - 1, Math.floor(fy));
    const ty = fy - r;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const fx = u * cols;
      const c = Math.min(cols - 1, Math.floor(fx));
      const tx = fx - c;

      const clayMacro = fbmTile(u, v, 5, seed, 3);
      const stria = fbmTile(u * 4.0, v * 0.65, 6, seed + 19, 2);
      const crazeRaw = ridgedFbmTile(u * 1.4, v * 1.4, 7, seed + 149, 2);
      const craze = clamp01(Math.pow(clamp01((crazeRaw - 0.85) * 5.2), 2.0) * weathering * 0.65);
      const efflor = Math.max(0, (fbmTile(u, v, 4, seed + 97, 3) - 0.66) * 1.35) * weathering;
      const grog = hash2(Math.floor(u * 256), Math.floor(v * 256), seed + 61);
      const isGrogPit = grog < 0.06 * Math.max(0.4, surfaceDetail);

      let tileH = 0;
      let tTone = 0;
      let tWarm = 0;
      let mossMask = 0;
      let vitrify = 0;
      if (withTileGrooves) {
        const ti = r * cols + c;
        tTone = tileTint[ti] * colorVariation;
        tWarm = tileWarm[ti] * colorVariation;
        // Imbrex arched cover cap occupies left ~42% of column; tegula flat pan occupies right ~58%
        const imbrex = tx < 0.42 ? Math.sin((tx / 0.42) * Math.PI) : 0;
        const panRim = tx >= 0.42 && (tx < 0.48 || tx > 0.94) ? 0.25 : 0;
        // Subtle lap ramp strictly in height field — NO dark horizontal stripe in albedo!
        const lapStep = smoothstep(0.0, 0.08, ty) * 0.35 + (1 - ty) * 0.65;
        tileH = (imbrex * 0.82 + panRim + lapStep * 0.32 - (ty < 0.045 ? 0.45 : 0)) * 92;
        mossMask = clamp(tileMoss[ti] > 0.74 && (tx > 0.42 && tx < 0.56 || ty < 0.16) ? 0.14 * weathering : 0, 0, 0.20);
        vitrify = smoothstep(0.35, 0.78, imbrex);
      }

      const lum =
        (0.95 + applyContrast(clayMacro - 0.5, 0, contrast) * 0.22 + (stria - 0.5) * 0.08 * surfaceDetail + tTone) *
        (isGrogPit ? 0.88 : 1.0) *
        (1 - craze * 0.14);

      const baseR = (174 + tWarm * 44) * lum;
      const baseG = (136 + tWarm * 28) * lum;
      const baseB = (116 + tWarm * 20) * lum;
      const eMix = clamp(efflor * 0.36, 0, 0.30);
      const rCol = (baseR * (1 - eMix) + 216 * eMix) * (1 - mossMask) + 142 * mossMask;
      const gCol = (baseG * (1 - eMix) + 206 * eMix) * (1 - mossMask) + 136 * mossMask;
      const bCol = (baseB * (1 - eMix) + 188 * eMix) * (1 - mossMask) + 110 * mossMask;

      const idx = (y * size + x) * 4;
      imgA.data[idx] = clampByte(rCol);
      imgA.data[idx + 1] = clampByte(gCol);
      imgA.data[idx + 2] = clampByte(bCol);
      imgA.data[idx + 3] = 255;

      // Porous matte bisque (0.76-0.94) vs semi-vitrified kiln crest (0.62-0.74)
      const rv =
        196 +
        (0.5 - clayMacro) * 34 * contrast +
        efflor * 42 +
        mossMask * 32 -
        vitrify * 28 +
        (isGrogPit ? 24 : 0) +
        craze * 32;
      imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = clampByte(clamp(rv, 160, 246));
      imgR.data[idx + 3] = 255;

      const hv = 132 + tileH + (stria - 0.5) * 28 * surfaceDetail + (clayMacro - 0.5) * 18 - (isGrogPit ? 42 : 0) - craze * 36;
      imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = clampByte(clamp(hv, 20, 250));
      imgH.data[idx + 3] = 255;
    }
  }

  ctxA.putImageData(imgA, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  ctxH.putImageData(imgH, 0, 0);
  return finalizePbrSet(cAlb, cRough, cH, (withTileGrooves ? 3.2 : 2.3) * surfaceDetail, aniso, repeatX, repeatY);
}

/**
 * 6a. Fluted Carian marble column shafts (20 subtly irregular flutes, ZERO baked flute occlusion in albedo).
 * Shading lives in normals, roughness (matte dusty troughs vs satin arrises), lighting & GTAO.
 */
export function bakeFlutedMarbleColumn(opts: MultilayerBakeOpts): MultilayerPbrMaps {
  const { size, seed, aniso, contrast, colorVariation, surfaceDetail, weathering } = calibrateOpts(opts);
  const rand = createSeededRandom(seed);
  const [cAlb, ctxA] = makeCanvas(size);
  const [cRough, ctxR] = makeCanvas(size);
  const [cH, ctxH] = makeCanvas(size);
  const imgA = ctxA.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);
  const imgH = ctxH.createImageData(size, size);

  const flutes = 20;
  const fluteDepthJitter = Array.from({ length: flutes }, () => 0.94 + rand() * 0.12);
  const fluteTint = Array.from({ length: flutes }, () => (rand() - 0.5) * 0.025);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const fIdx = Math.min(flutes - 1, Math.floor(u * flutes));
      const fPhase = (u * flutes) % 1;
      // C1-smooth cosine flute profile: zero derivative discontinuity across arrises (no 1px specular aliasing)
      const cosWave = 0.5 + 0.5 * Math.cos(fPhase * Math.PI * 2);
      const fluteH = Math.pow(cosWave, 0.72) * fluteDepthJitter[fIdx];

      const macro = fastFbm2(u, v, 4, seed + 17);
      const veinRaw = fastRidged2(u * 1.4 + macro * 0.25, v * 1.1, 4, seed + 73);
      const vein = Math.pow(clamp01((veinRaw - 0.68) * 3.0), 1.9);
      const crystal = fastPow2Noise(u * 64, v * 64, 63, seed + 193);

      // ZERO baked shadow inside concave flutes: only subtle ivory drift & delicate warm dust in troughs
      const troughDust = (1 - fluteH) * 0.045 * weathering;
      const shade =
        1.0 +
        (macro - 0.5) * 0.055 * colorVariation +
        fluteTint[fIdx] * colorVariation -
        vein * 0.045 * contrast +
        (crystal - 0.5) * 0.028 * surfaceDetail;

      const idx = (y * size + x) * 4;
      imgA.data[idx] = clampByte((234 * shade) * (1 - troughDust) + 216 * troughDust);
      imgA.data[idx + 1] = clampByte((226 * shade) * (1 - troughDust) + 206 * troughDust);
      imgA.data[idx + 2] = clampByte((210 * shade) * (1 - troughDust) + 188 * troughDust);
      imgA.data[idx + 3] = 255;

      // Weathered matte-satin marble roughness (0.66–0.96) eliminating broken glossy specular lines
      const rv =
        224 -
        fluteH * 46 * Math.min(1.6, Math.max(0.5, contrast)) +
        (0.5 - macro) * 20 +
        (1 - fluteH) * 16 * weathering;
      imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = clampByte(clamp(rv, 168, 244));
      imgR.data[idx + 3] = 255;

      const hv = 44 + fluteH * 194 + (crystal - 0.5) * 10 * surfaceDetail - vein * 4;
      imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = clampByte(clamp(hv, 24, 248));
      imgH.data[idx + 3] = 255;
    }
  }

  ctxA.putImageData(imgA, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  ctxH.putImageData(imgH, 0, 0);
  return finalizePbrSet(cAlb, cRough, cH, 2.0 * Math.min(1.5, surfaceDetail), aniso);
}

/**
 * 6b. Carved Carian ivory marble matching fluted shafts 1:1 (bases, plinths, capitals & abaci).
 */
export function bakeCarvedMarbleTrim(opts: MultilayerBakeOpts): MultilayerPbrMaps {
  const { size, seed, aniso, contrast, colorVariation, surfaceDetail, weathering } = calibrateOpts(opts);
  const [cAlb, ctxA] = makeCanvas(size);
  const [cRough, ctxR] = makeCanvas(size);
  const [cH, ctxH] = makeCanvas(size);
  const imgA = ctxA.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);
  const imgH = ctxH.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const bed = fastFbm2(u * 0.9, v * 2.0, 4, seed);
      const veinRaw = fastRidged2(u * 1.6 + bed * 0.3, v * 1.2, 4, seed + 29);
      const vein = Math.pow(clamp01((veinRaw - 0.68) * 3.1), 1.8);
      const crystal = fastPow2Noise(u * 64, v * 64, 63, seed + 137);
      const chisel = Math.sin((u * 0.7 + v * 0.3) * Math.PI * 2 * 38) * 0.015 * surfaceDetail;

      const shade =
        0.995 +
        (bed - 0.5) * 0.06 * colorVariation -
        vein * 0.045 * contrast +
        (crystal - 0.5) * 0.03 * surfaceDetail -
        weathering * 0.018;
      const idx = (y * size + x) * 4;
      imgA.data[idx] = clampByte(234 * shade);
      imgA.data[idx + 1] = clampByte(226 * shade);
      imgA.data[idx + 2] = clampByte(210 * shade);
      imgA.data[idx + 3] = 255;

      const rv = 138 + (0.5 - bed) * 36 * contrast + vein * 22 + weathering * 14;
      imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = clampByte(clamp(rv, 104, 210));
      imgR.data[idx + 3] = 255;

      const hv = 165 + (bed - 0.5) * 26 + chisel * 240 - vein * 14 + (crystal - 0.5) * 14 * surfaceDetail;
      imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = clampByte(clamp(hv, 48, 246));
      imgH.data[idx + 3] = 255;
    }
  }

  ctxA.putImageData(imgA, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  ctxH.putImageData(imgH, 0, 0);
  return finalizePbrSet(cAlb, cRough, cH, 1.55 * surfaceDetail, aniso);
}

/**
 * 7. Unbleached Mediterranean woven flax linen (canopies & ship sails).
 * Macro: sun-bleach gradient & stitched panel overlaps.
 * Meso:  slub yarn warp/weft & stitched rope-hem border.
 * Micro: fuzzy matte fiber roughness (0.85-0.98).
 */
export function bakeWovenFlaxLinen(opts: MultilayerBakeOpts): MultilayerPbrMaps {
  const { size, seed, aniso, patternDensity, contrast, colorVariation, surfaceDetail, weathering } = calibrateOpts(opts);
  const [cAlb, ctxA] = makeCanvas(size);
  const [cRough, ctxR] = makeCanvas(size);
  const [cH, ctxH] = makeCanvas(size);
  const imgA = ctxA.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);
  const imgH = ctxH.createImageData(size, size);

  const warpFreq = Math.round((size / 4) * clamp(patternDensity, 0.7, 1.4));
  const panels = clamp(Math.round(4 * patternDensity), 2, 6);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const wA = Math.sin(u * Math.PI * 2 * warpFreq);
      const wB = Math.sin(v * Math.PI * 2 * warpFreq);
      const checker = (Math.floor(u * warpFreq) + Math.floor(v * warpFreq)) % 2;
      const yarn = (checker === 0 ? wA * 0.65 - wB * 0.25 : wB * 0.65 - wA * 0.25) * surfaceDetail;
      const slub = fastFbm2(u, v, 8, seed);
      const bleach = 1.0 - 0.14 * weathering * Math.hypot(u - 0.5, v - 0.5);
      const seamPos = Math.abs((u * panels) % 1 - 0.5);
      const seam = seamPos < 0.012 ? 0.88 : 1.0;
      const hem = v < 0.035 || v > 0.965 ? 0.93 : 1.0;
      const shade =
        (0.96 + applyContrast(yarn, 0, contrast) * 0.06 + (slub - 0.5) * 0.10 * colorVariation) *
        bleach *
        seam *
        hem;

      const idx = (y * size + x) * 4;
      imgA.data[idx] = clampByte(233 * shade);
      imgA.data[idx + 1] = clampByte(223 * shade);
      imgA.data[idx + 2] = clampByte(199 * shade);
      imgA.data[idx + 3] = 255;

      const rv = 228 + (0.5 - yarn) * 14 + (1 - seam) * 16;
      imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = clampByte(clamp(rv, 214, 250));
      imgR.data[idx + 3] = 255;

      const hv = 132 + yarn * 48 + (slub - 0.5) * 26 - (1 - seam) * 34 + (1 - hem) * 24;
      imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = clampByte(clamp(hv, 38, 244));
      imgH.data[idx + 3] = 255;
    }
  }

  ctxA.putImageData(imgA, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  ctxH.putImageData(imgH, 0, 0);
  return finalizePbrSet(cAlb, cRough, cH, 2.0 * surfaceDetail, aniso, 2, 2);
}

/**
 * 8. Cast oxidized antique bronze (braziers, hardware, grilles).
 * Macro: handling-wear vs sheltered oxidation mask (rubbed bare bronze -> cuprite -> verdigris).
 * Meso:  Voronoi hammered planishing dimples + sand-cast porosity pitting.
 * Micro: burnished directional polish scratches; physical metalness 0.96 -> 0.08.
 */
export function bakeCastOxidizedBronze(opts: MultilayerBakeOpts): MultilayerPbrMaps {
  const { size, seed, aniso, patternDensity, contrast, colorVariation, surfaceDetail, weathering } = calibrateOpts(opts);
  const [cAlb, ctxA] = makeCanvas(size);
  const [cMet, ctxM] = makeCanvas(size);
  const [cRough, ctxR] = makeCanvas(size);
  const [cH, ctxH] = makeCanvas(size);
  const imgA = ctxA.createImageData(size, size);
  const imgM = ctxM.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);
  const imgH = ctxH.createImageData(size, size);

  const bare = new THREE.Color('#c69658');
  const cuprite = new THREE.Color('#4d3924');
  const verdigris = new THREE.Color('#4a6e5e');
  const dimpleCells = clamp(Math.round(9 * patternDensity), 5, 14);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const macro = fastFbm2(u, v, 4, seed);
      const dimple = voronoiTile(u, v, dimpleCells, seed + 71);
      const castPit = hash2(Math.floor(u * 192), Math.floor(v * 192), seed + 37);
      const isPit = castPit < 0.045 * Math.max(0.4, surfaceDetail);
      const scratch = tileNoise(u * 38, v * 8, 40, seed + 181);
      const isScratch = scratch > 0.87;

      const oxRaw = (macro - 0.36) * 1.9 + (isPit ? 0.25 : 0) + (dimple.d1 > 0.42 ? 0.14 : -0.06);
      const ox = clamp01(oxRaw * clamp(weathering, 0.05, 1.6));
      const verd = clamp01((ox - 0.54) * 2.25);

      const hammered = 0.90 + (1 - clamp01(dimple.d1 * 1.6)) * 0.18 * surfaceDetail;
      const tintShift = (macro - 0.5) * 0.12 * colorVariation;

      const r = bare.r * (1 - ox) + cuprite.r * ox * (1 - verd) + verdigris.r * verd;
      const g = bare.g * (1 - ox) + cuprite.g * ox * (1 - verd) + verdigris.g * verd;
      const b = bare.b * (1 - ox) + cuprite.b * ox * (1 - verd) + verdigris.b * verd;

      const idx = (y * size + x) * 4;
      imgA.data[idx] = clampByte(r * 255 * (hammered + tintShift));
      imgA.data[idx + 1] = clampByte(g * 255 * (hammered + tintShift));
      imgA.data[idx + 2] = clampByte(b * 255 * (hammered + tintShift));
      imgA.data[idx + 3] = 255;

      // Bare conductive bronze (0.96) -> oxidized dielectric verdigris (0.08)
      const mv = 245 * (1 - ox * 0.78) * (1 - verd * 0.7) + 20 * verd;
      imgM.data[idx] = imgM.data[idx + 1] = imgM.data[idx + 2] = clampByte(clamp(mv, 20, 248));
      imgM.data[idx + 3] = 255;

      // Burnished bare bronze (0.22-0.36) -> chalky verdigris (0.80-0.94)
      const rv =
        62 +
        (1 - dimple.d1) * 22 +
        ox * 114 * Math.max(0.5, contrast) +
        verd * 60 +
        (isPit ? 28 : 0) -
        (isScratch && ox < 0.45 ? 16 : 0);
      imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = clampByte(clamp(rv, 56, 242));
      imgR.data[idx + 3] = 255;

      const hv = 152 - clamp01(1 - dimple.d1 * 1.7) * 32 + verd * 16 - (isPit ? 46 : 0) - (isScratch ? 10 : 0);
      imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = clampByte(clamp(hv, 26, 248));
      imgH.data[idx + 3] = 255;
    }
  }

  ctxA.putImageData(imgA, 0, 0);
  ctxM.putImageData(imgM, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  ctxH.putImageData(imgH, 0, 0);
  return finalizePbrSet(cAlb, cRough, cH, 2.3 * surfaceDetail, aniso, 2, 2, cMet);
}

/**
 * 9. Weathered Roman domestic lime plaster facade with stone plinth & quoins.
 * Coordinated albedo + roughness + normal derived from a single trowel/masonry height field.
 */
export function bakeDomesticLimePlaster(opts: MultilayerBakeOpts, plasterHex: string): MultilayerPbrMaps {
  const { size, seed, aniso, contrast, colorVariation, surfaceDetail, weathering } = calibrateOpts(opts);
  const rand = createSeededRandom(seed);
  const [cAlb, ctxA] = makeCanvas(size);
  const [cRough, ctxR] = makeCanvas(size);
  const [cH, ctxH] = makeCanvas(size);
  const imgA = ctxA.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);
  const imgH = ctxH.createImageData(size, size);
  const baseCol = new THREE.Color(plasterHex);
  const scale = size / 512;

  const quoinCount = 9;
  const quoinStep = (size - 72 * scale) / quoinCount;
  const quoinTone = Array.from({ length: quoinCount }, () => (rand() - 0.5) * 0.14);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const isPlinth = y >= size - 72 * scale;
    const isPlinthCap = y >= size - 78 * scale && y < size - 72 * scale;
    const qRow = Math.min(quoinCount - 1, Math.floor(y / quoinStep));
    const qLen = (qRow % 2 === 0 ? 28 : 18) * scale;

    for (let x = 0; x < size; x++) {
      const u = x / size;
      const isQuoin = !isPlinth && !isPlinthCap && (x < qLen || x > size - qLen) && (y % quoinStep) > 3 * scale;
      const trowel = fbmTile(u, v, 5, seed, 3);
      const streak = fbmTile(u * 2.0, v * 0.6, 4, seed + 41, 2);
      const grit = tileNoise(u * 56, v * 56, 56, seed + 83);
      const crazeRaw = ridgedFbmTile(u * 1.4, v * 1.4, 6, seed + 137, 2);
      const craze = clamp(Math.pow(clamp01((crazeRaw - 0.85) * 6.0), 2.0) * weathering, 0, 0.80);

      // Subtle basal capillary dampness / splash band near base plinth
      const dampBand = clamp(smoothstep(0.70, 0.92, v) * (0.45 + streak * 0.55) * weathering, 0, 0.90);
      const idx = (y * size + x) * 4;

      if (isPlinth || isPlinthCap || isQuoin) {
        const sTone = isPlinthCap ? 0.88 : isPlinth ? 0.94 : 1.0 + quoinTone[qRow] * colorVariation;
        const lum = sTone * (0.94 + (trowel - 0.5) * 0.14 * contrast + (grit - 0.5) * 0.08 * surfaceDetail);
        imgA.data[idx] = clampByte(184 * lum);
        imgA.data[idx + 1] = clampByte(172 * lum);
        imgA.data[idx + 2] = clampByte(150 * lum);
        imgA.data[idx + 3] = 255;

        imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = clampByte(clamp(206 + (0.5 - trowel) * 32, 174, 244));
        imgR.data[idx + 3] = 255;

        imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = clampByte(clamp(208 + (grit - 0.5) * 26, 150, 248));
        imgH.data[idx + 3] = 255;
      } else {
        const wash =
          1.0 +
          applyContrast(trowel - 0.5, 0, contrast) * 0.14 * Math.max(0.4, colorVariation) +
          (grit - 0.5) * 0.06 * surfaceDetail -
          dampBand * 0.14 -
          craze * 0.12;
        imgA.data[idx] = clampByte(baseCol.r * 255 * wash);
        imgA.data[idx + 1] = clampByte(baseCol.g * 255 * wash);
        imgA.data[idx + 2] = clampByte(baseCol.b * 255 * wash);
        imgA.data[idx + 3] = 255;

        // Matte limewash (0.86-0.96) slightly smoother where capillary dampness sits
        const rv = 228 + (0.5 - trowel) * 22 - dampBand * 26 + craze * 24;
        imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = clampByte(clamp(rv, 186, 248));
        imgR.data[idx + 3] = 255;

        const hv = 162 + (trowel - 0.5) * 32 + (grit - 0.5) * 24 * surfaceDetail - craze * 48;
        imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = clampByte(clamp(hv, 62, 232));
        imgH.data[idx + 3] = 255;
      }
    }
  }

  ctxA.putImageData(imgA, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  ctxH.putImageData(imgH, 0, 0);
  return finalizePbrSet(cAlb, cRough, cH, 2.0 * surfaceDetail, aniso);
}

/**
 * 10. Reference-matched matte Carian theatre limestone (functioning 150 CE architecture).
 * - 'dressed': seats, radial klimax stairs, diazoma & orchestra paving (#d8d1c2, roughness 0.78–0.92).
 * - 'coursed': analemma & peribolos retaining walls / substructure (#c8c0b0, roughness 0.82–0.95).
 * Macro: gentle isotropic mineral quarry clouds (ZERO wood-like parallel bands!).
 * Meso:  subtle claw-chisel / bush-hammered dressing marks & pale calcite/grey mineral flecks.
 * Micro: fine crystalline limestone pores & matte grit driving coordinated normal + roughness maps.
 */
export function bakeCarianTheatreLimestone(
  opts: MultilayerBakeOpts,
  variant: 'dressed' | 'coursed'
): MultilayerPbrMaps {
  const { size, seed, aniso, contrast, colorVariation, surfaceDetail, weathering } = calibrateOpts(opts);
  const [cAlb, ctxA] = makeCanvas(size);
  const [cRough, ctxR] = makeCanvas(size);
  const [cH, ctxH] = makeCanvas(size);
  const imgA = ctxA.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);
  const imgH = ctxH.createImageData(size, size);

  const isDressed = variant === 'dressed';
  const baseR = isDressed ? 216 : 200; // #d8d1c2 vs #c8c0b0
  const baseG = isDressed ? 209 : 192;
  const baseB = isDressed ? 194 : 176;
  const rMin = isDressed ? 199 : 209; // 0.78 vs 0.82
  const rMax = isDressed ? 235 : 242; // 0.92 vs 0.95
  const sD = clamp(surfaceDetail, 0.3, 1.8);
  const cAmt = clamp(contrast, 0.5, 1.6);
  const vAmt = clamp(colorVariation, 0.0, 1.5);
  const wAmt = clamp(weathering, 0.0, 1.6);

  const aData = imgA.data;
  const rData = imgR.data;
  const hData = imgH.data;
  const invSize = 1 / size;

  for (let y = 0; y < size; y++) {
    const v = y * invSize;
    for (let x = 0; x < size; x++) {
      const u = x * invSize;
      // Macro: isotropic quarry mineral clouds + faint warm-cool limestone drift (no directional stripes)
      const cloud = fastFbm2(u, v, 4, seed);
      const drift = fastPow2Noise(u * 2, v * 2, 1, seed + 17);
      // Meso: subtle diagonal claw-chisel dressing texture + tiny calcite & grey inclusions
      const dU = u * 0.866 + v * 0.5;
      const dV = -u * 0.5 + v * 0.866;
      const chisel = fastPow2Noise(dU * 16, dV * 64, 63, seed + 53) - 0.5;
      const mineral = fastRidged2(u, v, 8, seed + 97);
      const fleck = fastPow2Noise(u * 32, v * 32, 31, seed + 131);
      // Micro: crystalline limestone pores & fine matte mineral grit
      const poreN = fastPow2Noise(u * 64, v * 64, 63, seed + 181);
      const grit = fastPow2Noise(u * 128, v * 128, 127, seed + 229) - 0.5;
      const poreMask = poreN < (isDressed ? 0.085 : 0.125) ? 1.0 - poreN / (isDressed ? 0.085 : 0.125) : 0.0;

      const brightCalcite = fleck > 0.90 ? 0.045 : fleck < 0.08 ? -0.055 : 0.0;
      const lum =
        1.0 +
        (cloud - 0.5) * 0.095 * cAmt * Math.max(0.35, vAmt) +
        (mineral - 0.5) * 0.032 * sD +
        chisel * (isDressed ? 0.022 : 0.036) * sD +
        grit * 0.032 * sD +
        brightCalcite -
        poreMask * (0.055 + 0.025 * wAmt);

      const warmShift = (drift - 0.5) * 7.0 * Math.max(0.3, vAmt);
      const idx = (y * size + x) * 4;
      aData[idx] = clampByte(baseR * lum + warmShift);
      aData[idx + 1] = clampByte(baseG * lum + warmShift * 0.35);
      aData[idx + 2] = clampByte(baseB * lum - warmShift * 0.65);
      aData[idx + 3] = 255;

      // Physically realistic matte stone roughness (zero glossy plastic!)
      const rT = clamp01(
        0.48 +
          (0.5 - cloud) * 0.24 +
          poreMask * 0.34 +
          (grit + 0.05) * 0.28 * sD -
          (fleck > 0.90 ? 0.08 : 0.0)
      );
      const rv = clampByte(rMin + rT * (rMax - rMin));
      rData[idx] = rv;
      rData[idx + 1] = rv;
      rData[idx + 2] = rv;
      rData[idx + 3] = 255;

      // Coordinated shallow height map (pores, chisel tooth, mineral grain — zero ruin cracks)
      const hv =
        172 +
        (cloud - 0.5) * 20 +
        chisel * (isDressed ? 22 : 34) * sD +
        grit * 24 * sD -
        poreMask * (isDressed ? 46 : 62) * Math.max(0.5, sD);
      const hb = clampByte(hv);
      hData[idx] = hb;
      hData[idx + 1] = hb;
      hData[idx + 2] = hb;
      hData[idx + 3] = 255;
    }
  }

  ctxA.putImageData(imgA, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  ctxH.putImageData(imgH, 0, 0);
  const nStrength = (isDressed ? 1.35 : 1.75) * sD;
  return finalizePbrSet(cAlb, cRough, cH, nStrength, aniso);
}

/**
 * 10. Ancient Roman Mediterranean *tegula + imbrex* terracotta roof tiles (tile = 2.4 × 2.4 m).
 *
 * Layout: 4 wide flat *tegula* pan columns (0.60 m pitch) bridged by raised semi-cylindrical
 * *imbrex* cover-tile ridges (~0.16 m wide) across 4 stepped horizontal courses (0.60 m pitch)
 * with subtle hand-molded edge irregularity and lap joints.
 *
 * Albedo carries ZERO directional lighting or baked cast shadows — only per-tile kiln-fired
 * terracotta variation across muted Aegean clay tones, calcareous dust streaks in pan valleys,
 * lime-mortar overlap traces, and fine sandy grog grain.
 */
export function bakeRomanTegulaImbrexRoof(opts: MultilayerBakeOpts): MultilayerPbrMaps {
  const { size, seed, aniso, patternDensity, contrast, colorVariation, surfaceDetail, weathering } = calibrateOpts(opts);
  const [cAlb, ctxA] = makeCanvas(size);
  const [cRough, ctxR] = makeCanvas(size);
  const [cH, ctxH] = makeCanvas(size);
  const imgA = ctxA.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);
  const imgH = ctxH.createImageData(size, size);

  const cols = clamp(Math.round(4 * patternDensity), 3, 6);
  const rows = clamp(Math.round(4 * patternDensity), 3, 6);
  const cAmt = clamp(contrast, 0.5, 1.8);
  const vAmt = clamp(colorVariation, 0.0, 2.0);
  const sD = clamp(surfaceDetail, 0.4, 1.8);
  const wAmt = clamp(weathering, 0.0, 2.0);

  // Aged, sun-bleached & kiln-varied Aegean terracotta clay palette (muted sRGB midtones + moss/soot)
  const tegulaPalette: Array<[number, number, number]> = [
    [128, 92, 74],   // kiln-scorched dark umber-clay
    [144, 134, 110], // weathered olive-moss-dusted tile
    [194, 166, 140], // sun-bleached dusty ochre
    [166, 122, 98],  // faded Aegean sienna
    [156, 118, 96],  // aged terracotta
    [178, 148, 124], // calcareous pale clay
  ];
  const imbrexPalette: Array<[number, number, number]> = [
    [136, 98, 78],
    [150, 138, 114],
    [196, 168, 144],
    [168, 126, 102],
    [176, 146, 124],
  ];

  const aData = imgA.data;
  const rData = imgR.data;
  const hData = imgH.data;
  const invSize = 1 / size;

  for (let y = 0; y < size; y++) {
    const v = y * invSize;
    for (let x = 0; x < size; x++) {
      const u = x * invSize;

      // Organic hand-molded & settled irregularity so roof courses never read CAD-sterile
      const warpU = (fastPow2Noise(u * 8, v * 8, 7, seed + 13) - 0.5) * 0.055;
      const warpV = (fastPow2Noise(u * 8, v * 8, 7, seed + 41) - 0.5) * 0.044;
      const uw = ((u + warpU) % 1 + 1) % 1;
      const vw = ((v + warpV) % 1 + 1) % 1;

      // Tegula grid coordinates with per-column & per-tile independent down-slope slip
      const gx = uw * cols;
      const col = Math.floor(gx) % cols;
      const fu = gx - Math.floor(gx); // 0..1 across one tegula column (imbrex sits centered at fu=0/1)

      const colStagger = (hash2(col, 17, seed + 67) - 0.5) * 0.14;
      const gyBase = ((vw + colStagger) % 1 + 1) % 1 * rows;
      const roughRow = Math.floor(gyBase) % rows;
      const tileSlip = (hash2(col, roughRow, seed + 83) - 0.5) * 0.11;
      const gy = ((vw + colStagger + tileSlip / rows) % 1 + 1) % 1 * rows;
      const row = Math.floor(gy) % rows;
      const fv = gy - Math.floor(gy); // 0..1 down-slope within course

      // Distance from column boundary (0..0.5) with per-imbrex lateral wobble & yaw skew
      const baseImbCol = fu < 0.5 ? col : (col + 1) % cols;
      const imbColStagger = (hash2(baseImbCol, 31, seed + 97) - 0.5) * 0.09;
      const igyBase = ((vw + imbColStagger) % 1 + 1) % 1 * rows;
      const imbRow = Math.floor(igyBase) % rows;
      const imbSlip = (hash2(baseImbCol, imbRow, seed + 127) - 0.5) * 0.12;
      const igy = ((vw + imbColStagger + imbSlip / rows) % 1 + 1) % 1 * rows;
      const ifv = igy - Math.floor(igy);

      const imbShift = (hash2(baseImbCol, imbRow, seed + 157) - 0.5) * 0.042;
      const imbSkew = (hash2(baseImbCol, imbRow, seed + 179) - 0.5) * 0.045;
      const imbLatOff = imbShift + imbSkew * (ifv - 0.5);
      const fuCenterDist = fu < 0.5 ? fu - imbLatOff : (1.0 - fu) + imbLatOff;
      const distEdge = Math.max(0.0, fuCenterDist);
      const imbrexCol = baseImbCol;

      // Varied hand-molded imbrex half-width & crown height (~0.120..0.152)
      const imbHalfW = 0.136 + (hash2(imbrexCol, imbRow, seed + 113) - 0.5) * 0.032;
      const imbHeightScale = 0.84 + hash2(imbrexCol, imbRow, seed + 193) * 0.32;
      const isImbrex = distEdge < imbHalfW;

      // Raised side flange right beside imbrex edges (ancient tegula rain lip)
      const flangeMask = !isImbrex ? smoothstep(imbHalfW + 0.055, imbHalfW, distEdge) : 0.0;

      // Horizontal course-lap bevel/step near fv = 0 (top lip) and fv = 1 (bottom drip edge)
      const tegLapT = smoothstep(0.0, 0.055, fv);
      const tegEdgeDrop = 1.0 - smoothstep(0.94, 1.0, fv);
      const imbLapT = smoothstep(0.0, 0.065, ifv);
      const imbEdgeDrop = 1.0 - smoothstep(0.93, 1.0, ifv);

      // Per-tile deterministic color selection & subtle occasional replaced/sun-bleached clay tone
      const tHash = hash2(col, row, seed + 211);
      const iHash = hash2(imbrexCol, imbRow, seed + 307);
      const palT = tegulaPalette[Math.floor(tHash * tegulaPalette.length) % tegulaPalette.length];
      const palI = imbrexPalette[Math.floor(iHash * imbrexPalette.length) % imbrexPalette.length];
      const replacedT = hash2(col, row, seed + 419) > 0.92 ? 1.08 : hash2(col, row, seed + 431) < 0.07 ? 0.91 : 1.0;
      const replacedI = hash2(imbrexCol, imbRow, seed + 457) > 0.91 ? 1.07 : hash2(imbrexCol, imbRow, seed + 467) < 0.07 ? 0.92 : 1.0;

      // Macro weathering & calcareous dust drift down the roof slope
      const macroDust = fastFbm2(u, v, 4, seed + 503);
      const rainStreak = fastPow2Noise(u * 16, v * 4, 15, seed + 613);
      const grog = fastPow2Noise(u * 64, v * 64, 63, seed + 719) - 0.5;
      const fineSand = fastPow2Noise(u * 128, v * 128, 127, seed + 829) - 0.5;
      const kilnMottle = (fastPow2Noise(u * 16, v * 16, 15, seed + 911) - 0.5) * 2.0;

      let r: number;
      let g: number;
      let b: number;
      let hVal: number;
      let roughVal: number;

      if (isImbrex) {
        const arcX = distEdge / imbHalfW; // 0 = ridge crest, 1 = edge meeting tegula
        const arch = Math.sqrt(Math.max(0.0, 1.0 - arcX * arcX)); // true semi-cylindrical profile
        const lapShade = 0.92 + 0.08 * imbLapT;
        const tileShift = (1.0 + (iHash - 0.5) * 0.14 * vAmt + kilnMottle * 0.04 * cAmt) * replacedI;
        const wash = (macroDust - 0.5) * 0.07 * wAmt + fineSand * 0.022 * sD + grog * 0.026 * sD;
        // Subtle pale lime mortar / salt trace near lower imbrex overlaps
        const limeTrace = smoothstep(0.0, 0.14, 1.0 - Math.min(ifv, 1.0 - ifv) * 6.0) * 0.07 * wAmt * Math.max(0, macroDust - 0.25);

        r = palI[0] * tileShift * lapShade + wash * 26 + limeTrace * 40;
        g = palI[1] * tileShift * lapShade + wash * 22 + limeTrace * 36;
        b = palI[2] * tileShift * lapShade + wash * 18 + limeTrace * 30;

        // Height: smooth convex imbrex arch with varied crown height & course-lap step
        hVal = 110 + arch * 116 * imbHeightScale + (ifv - 0.5) * 14 + imbLapT * 10 - (1.0 - imbEdgeDrop) * 20 + grog * 8 * sD + fineSand * 5 * sD;
        // Slightly smoother rain-washed crown (196..218), rougher edges (222..238)
        roughVal = 200 + (1.0 - arch) * 26 + (macroDust - 0.3) * 12 * wAmt + grog * 14 * sD + fineSand * 8 * sD;
      } else {
        const tileShift = (1.0 + (tHash - 0.5) * 0.15 * vAmt + kilnMottle * 0.045 * cAmt) * replacedT;
        const panCenter = 1.0 - Math.abs(fu - 0.5) * 2.0; // 1 in middle of pan, 0 at edge
        // Calcareous ochre dust & slight darkening inside the rain-channel pan margins
        const dustAccum = (0.35 + 0.65 * (1.0 - panCenter)) * Math.max(0.0, macroDust - 0.22) * wAmt;
        const rainWash = (rainStreak - 0.5) * 0.06 * wAmt;
        const lapShade = 0.90 + 0.10 * tegLapT;
        // Darkened overlap grime & sparse Mediterranean moss/lichen patches
        const seamMask = smoothstep(0.08, 0.0, Math.min(fv, 1.0 - fv)) * 0.18 * wAmt;
        const mossPatch = macroDust > 0.58 ? (macroDust - 0.58) * 1.15 * wAmt : 0;

        r = palT[0] * tileShift * lapShade + (dustAccum * 18 + rainWash * 18 + grog * 20 * sD + fineSand * 12 * sD) - seamMask * 24 - mossPatch * 32;
        g = palT[1] * tileShift * lapShade + (dustAccum * 18 + rainWash * 16 + grog * 18 * sD + fineSand * 10 * sD) - seamMask * 20 - mossPatch * 12;
        b = palT[2] * tileShift * lapShade + (dustAccum * 16 + rainWash * 14 + grog * 16 * sD + fineSand * 8 * sD) - seamMask * 18 - mossPatch * 28;

        // Height: broad flat pan (60..84) gently sloping per course with crisp overlap & flange lip
        const panDish = (1.0 - panCenter) * 10;
        hVal = 60 + panDish + flangeMask * 26 + (fv - 0.5) * 18 + tegLapT * 14 - (1.0 - tegEdgeDrop) * 26 + grog * 12 * sD + fineSand * 7 * sD;
        // Matte unglazed terracotta (212..245), dustier in valleys and laps
        roughVal = 216 + dustAccum * 24 + (1.0 - tegLapT) * 14 + grog * 18 * sD + fineSand * 10 * sD;
      }

      const idx = (y * size + x) * 4;
      aData[idx] = clampByte(r);
      aData[idx + 1] = clampByte(g);
      aData[idx + 2] = clampByte(b);
      aData[idx + 3] = 255;

      const rv = clampByte(clamp(roughVal, 194, 248));
      rData[idx] = rv;
      rData[idx + 1] = rv;
      rData[idx + 2] = rv;
      rData[idx + 3] = 255;

      const hb = clampByte(hVal);
      hData[idx] = hb;
      hData[idx + 1] = hb;
      hData[idx + 2] = hb;
      hData[idx + 3] = 255;
    }
  }

  ctxA.putImageData(imgA, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  ctxH.putImageData(imgH, 0, 0);
  return finalizePbrSet(cAlb, cRough, cH, 1.65 * sD, aniso);
}

/**
 * 11. Worked Carian Limestone (R4) — isotropic pale cream-buff dressed stone replacing woodgrain `Travertine009`.
 * ZERO horizontal bedding stripes or glossy finish: multi-directional claw-chisel & point-chisel micro-tooling,
 * fine crystalline mineral grain, delicate calcite flecks, matte limestone roughness (0.78–0.94).
 */
export function bakeWorkedCarianStone(opts: MultilayerBakeOpts): MultilayerPbrMaps {
  const { size, seed, aniso, contrast, colorVariation, surfaceDetail, weathering } = calibrateOpts(opts);
  const [cAlb, ctxA] = makeCanvas(size);
  const [cRough, ctxR] = makeCanvas(size);
  const [cH, ctxH] = makeCanvas(size);
  const imgA = ctxA.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);
  const imgH = ctxH.createImageData(size, size);

  const sD = clamp(surfaceDetail, 0.35, 1.6);
  const cAmt = clamp(contrast, 0.5, 1.5);
  const vAmt = clamp(colorVariation, 0.1, 1.4);
  const wAmt = clamp(weathering, 0.0, 1.5);
  const aData = imgA.data;
  const rData = imgR.data;
  const hData = imgH.data;
  const invSize = 1 / size;

  for (let y = 0; y < size; y++) {
    const v = y * invSize;
    for (let x = 0; x < size; x++) {
      const u = x * invSize;
      // Macro: broad isotropic quarry mineral clouds + faint warm-cool limestone drift (NO linear banding)
      const cloud = fastFbm2(u, v, 4, seed);
      const drift = fastFbm2(u, v, 8, seed + 29);
      const domainWarp = (fastPow2Noise(u * 4, v * 4, 3, seed + 47) - 0.5) * 0.06;
      const mineral = fastRidged2(u + domainWarp, v - domainWarp * 0.7, 8, seed + 83);
      // Meso: multi-directional claw-chisel & point-chisel dressing blended isotropically
      const chA = fastPow2Noise((u * 0.8 + v * 0.6) * 32, (-u * 0.6 + v * 0.8) * 16, 31, seed + 113) - 0.5;
      const chB = fastPow2Noise((u * 0.6 - v * 0.8) * 16, (u * 0.8 + v * 0.6) * 32, 31, seed + 149) - 0.5;
      const chisel = (chA + chB) * 0.5;
      // Micro: fine mineral pitting & crystalline limestone grit
      const pitN = fastPow2Noise(u * 64, v * 64, 63, seed + 193);
      const pitMask = pitN < 0.08 ? 1.0 - pitN / 0.08 : 0.0;
      const fleck = fastPow2Noise(u * 32, v * 32, 31, seed + 227);
      const grit = fastPow2Noise(u * 128, v * 128, 127, seed + 257) - 0.5;

      const calcite = fleck > 0.91 ? 0.04 : fleck < 0.09 ? -0.045 : 0.0;
      const lum =
        1.0 +
        (cloud - 0.5) * 0.11 * cAmt * vAmt +
        (mineral - 0.5) * 0.04 * sD +
        chisel * 0.032 * sD +
        grit * 0.03 * sD +
        calcite -
        pitMask * (0.065 + 0.025 * wAmt);

      const warmShift = (drift - 0.5) * 9.0 * vAmt;
      const idx = (y * size + x) * 4;
      aData[idx] = clampByte(214 * lum + warmShift);
      aData[idx + 1] = clampByte(206 * lum + warmShift * 0.5);
      aData[idx + 2] = clampByte(190 * lum - warmShift * 0.6);
      aData[idx + 3] = 255;

      // Matte limestone roughness: 0.78..0.94 (bytes 199..240)
      const rT = clamp01(0.45 + (0.5 - cloud) * 0.25 + pitMask * 0.36 + Math.abs(chisel) * 0.20 + grit * 0.22);
      const rv = clampByte(199 + rT * 41);
      rData[idx] = rv;
      rData[idx + 1] = rv;
      rData[idx + 2] = rv;
      rData[idx + 3] = 255;

      const hb = clampByte(168 + (cloud - 0.5) * 24 + (mineral - 0.5) * 18 + chisel * 28 * sD + grit * 20 * sD - pitMask * 56);
      hData[idx] = hb;
      hData[idx + 1] = hb;
      hData[idx + 2] = hb;
      hData[idx + 3] = 255;
    }
  }

  ctxA.putImageData(imgA, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  ctxH.putImageData(imgH, 0, 0);
  return finalizePbrSet(cAlb, cRough, cH, 1.35 * sD, aniso);
}

/**
 * 12. Classical Carian-Ionian Carved Relief Atlas (R7 — interpretive architectural ornament, ZERO fake text).
 * Seamless horizontal relief frieze: upper bead-and-reel/egg-and-dart band, central alternating rosette patera
 * bosses & stylized acanthus/palmette vegetal scroll, lower molded cyma fillet.
 */
export function bakeClassicalReliefAtlas(opts: MultilayerBakeOpts): MultilayerPbrMaps {
  const { size, seed, aniso, surfaceDetail, weathering } = calibrateOpts(opts);
  const [cAlb, ctxA] = makeCanvas(size);
  const [cRough, ctxR] = makeCanvas(size);
  const [cH, ctxH] = makeCanvas(size);
  const imgA = ctxA.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);
  const imgH = ctxH.createImageData(size, size);

  const sD = clamp(surfaceDetail, 0.4, 1.5);
  const wAmt = clamp(weathering, 0.0, 1.4);
  const aData = imgA.data;
  const rData = imgR.data;
  const hData = imgH.data;
  const invSize = 1 / size;

  for (let y = 0; y < size; y++) {
    const v = y * invSize;
    for (let x = 0; x < size; x++) {
      const u = x * invSize;
      // Seamless base stone grain
      const cloud = fastFbm2(u, v, 4, seed + 11);
      const grit = fastPow2Noise(u * 64, v * 64, 63, seed + 61) - 0.5;
      const poreN = fastPow2Noise(u * 64, v * 64, 63, seed + 109);
      const pore = poreN < 0.06 ? (1.0 - poreN / 0.06) * 0.25 : 0.0;

      // Sculpted relief height profile in [0..1]
      let rel = 0.28;
      // Top fascia & egg-and-dart molding (v in 0.0..0.24)
      if (v < 0.07) {
        rel = 0.86;
      } else if (v < 0.21) {
        const eggV = (v - 0.07) / 0.14;
        const eggPhase = (u * 12.0) % 1.0;
        const dx = (eggPhase - 0.5) * 2.0;
        const dy = (eggV - 0.5) * 2.0;
        const egg = Math.max(0, 1.0 - (dx * dx * 1.45 + dy * dy * 1.1));
        const dart = Math.max(0, 1.0 - Math.abs(Math.abs(dx) - 0.86) * 9.0) * (1.0 - eggV * 0.4);
        rel = 0.30 + Math.max(egg * 0.58, dart * 0.42);
      } else if (v < 0.25) {
        // Bead-and-reel divider
        const bPhase = (u * 24.0) % 1.0;
        const bx = (bPhase - 0.5) * 2.0;
        const by = ((v - 0.21) / 0.04 - 0.5) * 2.0;
        rel = 0.34 + Math.max(0, 1.0 - (bx * bx * 1.2 + by * by)) * 0.46;
      } else if (v < 0.82) {
        // Central sculptural frieze: alternating 8-petal rosette boss & stylized palmette fan
        const cellU = (u * 4.0) % 1.0;
        const cellIdx = Math.floor(u * 4.0);
        const cx = (cellU - 0.5) * 2.0;
        const cy = ((v - 0.25) / 0.57 - 0.5) * 2.0;
        const r = Math.hypot(cx, cy);
        const ang = Math.atan2(cy, cx);
        if (cellIdx % 2 === 0) {
          // Rosette / patera medallion
          const ring = Math.exp(-Math.pow((r - 0.62) * 8.0, 2.0)) * 0.38;
          const petals = Math.max(0, Math.cos(ang * 8.0)) * smoothstep(0.16, 0.26, r) * (1.0 - smoothstep(0.50, 0.62, r));
          const boss = Math.max(0, 1.0 - r * r * 18.0) * 0.58;
          rel = 0.26 + Math.max(ring, petals * 0.48 + boss);
        } else {
          // Stylized Carian-Ionian palmette / acanthus scroll
          const sWave = Math.abs(cy - Math.sin(cx * Math.PI) * 0.24);
          const scroll = Math.exp(-sWave * sWave * 36.0) * 0.38;
          const fan = Math.max(0, Math.cos(Math.atan2(cy + 0.55, cx) * 7.0)) * (1.0 - smoothstep(0.32, 0.86, Math.hypot(cx, cy + 0.45))) * smoothstep(-0.6, 0.0, cy + 0.4);
          rel = 0.26 + Math.max(scroll, fan * 0.52);
        }
      } else if (v < 0.87) {
        // Lower astragal fillet
        rel = 0.38 + Math.sin(((v - 0.82) / 0.05) * Math.PI) * 0.34;
      } else {
        rel = 0.82;
      }

      // Subtle recess cavity patina/AO (matte limestone, NO dark black lines)
      const ao = 0.78 + 0.22 * clamp01(rel / 0.85);
      const lum = ao * (0.94 + (cloud - 0.5) * 0.10 + grit * 0.025 - pore * 0.18 * wAmt);
      const idx = (y * size + x) * 4;
      aData[idx] = clampByte(218 * lum);
      aData[idx + 1] = clampByte(210 * lum);
      aData[idx + 2] = clampByte(192 * lum);
      aData[idx + 3] = 255;

      // Matte carved stone roughness (0.80..0.94)
      const rv = clampByte(204 + (1.0 - rel) * 24 + pore * 20 + Math.abs(grit) * 18);
      rData[idx] = rv;
      rData[idx + 1] = rv;
      rData[idx + 2] = rv;
      rData[idx + 3] = 255;

      const hb = clampByte(clamp01(rel + grit * 0.03 * sD - pore * 0.2) * 255);
      hData[idx] = hb;
      hData[idx + 1] = hb;
      hData[idx + 2] = hb;
      hData[idx + 3] = 255;
    }
  }

  ctxA.putImageData(imgA, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  ctxH.putImageData(imgH, 0, 0);
  return finalizePbrSet(cAlb, cRough, cH, 3.2 * sD, aniso);
}
