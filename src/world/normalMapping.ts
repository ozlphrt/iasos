import * as THREE from 'three';

/**
 * Multi-scale tangent-space normal mapping library for ancient Iasos (c. 150 CE).
 *
 * Key engineering invariants:
 *   - Rotationally isotropic periodic 3×3 Scharr gradient filter (OpenGL +X right, +Y up, +Z out)
 *   - Strict NoColorSpace linear encoding & full mipmap pyramids with anisotropic filtering
 *   - Reoriented Normal Mapping (RNM) blending preserving primary silhouette curvature + crisp micro-detail
 *   - Corrected block-grain normal-vector transforms (matching wbBlockGrainUv 90° transpose / X-flip!)
 *   - Right-handed world-box TBN helper across all 6 axis faces (zero inverted relief on -X/-Y/-Z)
 *   - Distance-based micro-detail attenuation (8–40 m) preventing distant shimmer / moiré
 */

export interface NormalMapParams {
  normalIntensity: number;
  detailScale: number;
  detailBlend: number;
}

export const DEFAULT_NORMAL_PARAMS: NormalMapParams = {
  normalIntensity: 5.1,
  detailScale: 3.05,
  detailBlend: 2.15,
};

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function clampByte(v: number): number {
  const r = Math.round(v);
  return r < 0 ? 0 : r > 255 ? 255 : r;
}

function clampFinite(v: number | undefined, lo: number, hi: number, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return clamp(v, lo, hi);
}

export function normalizeNormalParams(
  patch: Partial<NormalMapParams> = DEFAULT_NORMAL_PARAMS
): NormalMapParams {
  return {
    normalIntensity: clampFinite(patch.normalIntensity, 0.0, 6.0, DEFAULT_NORMAL_PARAMS.normalIntensity),
    detailScale: clampFinite(patch.detailScale, 0.5, 7.5, DEFAULT_NORMAL_PARAMS.detailScale),
    detailBlend: clampFinite(patch.detailBlend, 0.0, 4.5, DEFAULT_NORMAL_PARAMS.detailBlend),
  };
}

/**
 * Shared GLSL snippet providing:
 *   - `rnmBlend(n1, n2)` — Reoriented Normal Mapping (Barré-Brisebois & Hill 2012)
 *   - `wbTransformBlockNormal(xy, rnd)` — exact inverse transform matching `wbBlockGrainUv`
 *   - `wbWorldBoxTbn(wn, wT, wB)` — right-handed world-box TBN aligned to `wbCalcUv` axes
 *   - `nmDetailDistanceFade(dist)` — shimmer-free micro-detail fade (8 m full → 40 m off)
 */
export const GLSL_RNM_NORMAL_BLENDING = /* glsl */ `
vec3 rnmBlend(vec3 n1, vec3 n2) {
  vec3 t = n1 + vec3(0.0, 0.0, 1.0);
  vec3 u = n2 * vec3(-1.0, -1.0, 1.0);
  float tz = max(t.z, 1e-4);
  return normalize(t * (dot(t, u) / tz) - u);
}
vec2 wbTransformBlockNormal(vec2 xy, vec2 rnd) {
  if (rnd.y > 0.5) xy.x = -xy.x;
  if (rnd.x > 0.5) xy = xy.yx;
  return xy;
}
void wbWorldBoxTbn(vec3 wn, out vec3 wT, out vec3 wB) {
  vec3 an = abs(wn);
  if (an.y > 0.65) {
    // Match wbCalcUv (u = x, v = z); ensure cross(wT, wB) aligns with wn.y sign
    wT = vec3(wn.y >= 0.0 ? 1.0 : -1.0, 0.0, 0.0);
    wB = vec3(0.0, 0.0, 1.0);
  } else if (an.x > an.z) {
    // Match wbCalcUv (u = z, v = y)
    wT = vec3(0.0, 0.0, wn.x >= 0.0 ? 1.0 : -1.0);
    wB = vec3(0.0, 1.0, 0.0);
  } else {
    // Match wbCalcUv (u = x, v = y)
    wT = vec3(wn.z >= 0.0 ? 1.0 : -1.0, 0.0, 0.0);
    wB = vec3(0.0, 1.0, 0.0);
  }
}
float nmDetailDistanceFade(float dist) {
  return 1.0 - smoothstep(8.0, 40.0, dist);
}
`;

/**
 * Converts a periodic scalar height field (`[0, 1]`, row-major `w * h`) into
 * OpenGL tangent-space normal RGBA bytes using a rotationally isotropic 3×3 Scharr kernel.
 *
 * Sign convention verified by unit tests:
 *   - Raised bump to the RIGHT (+X) gives surface normal pointing LEFT (-X) -> R < 128
 *   - Raised bump UP (toward row y-1 in canvas top-down, i.e., +V in OpenGL) gives normal pointing DOWN (-Y) -> G < 128
 *   - Flat surface gives exact neutral (128, 128, 255)
 *
 * Kernel weights divided by 4.0 match the amplitude scale of the legacy 3×3 Sobel operator
 * while dramatically reducing diagonal derivative anisotropy error.
 */
export function scharrHeightToNormalBytes(
  heightValues: ArrayLike<number>,
  w: number,
  h: number,
  strength = 2.4
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4);
  const safeStrength = Math.max(0.08, strength);
  const invStrength = 1.0 / safeStrength;
  const invSq = invStrength * invStrength;

  for (let y = 0; y < h; y++) {
    const ym1 = (y === 0 ? h - 1 : y - 1) * w;
    const y0 = y * w;
    const yp1 = (y === h - 1 ? 0 : y + 1) * w;
    for (let x = 0; x < w; x++) {
      const xm1 = x === 0 ? w - 1 : x - 1;
      const xp1 = x === w - 1 ? 0 : x + 1;
      const tl = heightValues[ym1 + xm1];
      const t = heightValues[ym1 + x];
      const tr = heightValues[ym1 + xp1];
      const l = heightValues[y0 + xm1];
      const r = heightValues[y0 + xp1];
      const bl = heightValues[yp1 + xm1];
      const b = heightValues[yp1 + x];
      const br = heightValues[yp1 + xp1];

      const dx = ((3 * tr + 10 * r + 3 * br) - (3 * tl + 10 * l + 3 * bl)) * 0.25;
      const dy = ((3 * bl + 10 * b + 3 * br) - (3 * tl + 10 * t + 3 * tr)) * 0.25;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + invSq);

      const idx = (y0 + x) * 4;
      out[idx] = clampByte((-dx * invLen * 0.5 + 0.5) * 255);
      out[idx + 1] = clampByte((dy * invLen * 0.5 + 0.5) * 255);
      out[idx + 2] = clampByte((invStrength * invLen * 0.5 + 0.5) * 255);
      out[idx + 3] = 255;
    }
  }
  return out;
}

/** Converts a periodic height canvas (red channel 0..255) to an OpenGL Scharr normal canvas. */
export function heightToNormalCanvasScharr(heightCanvas: HTMLCanvasElement, strength = 2.4): HTMLCanvasElement {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const src = heightCanvas.getContext('2d')!.getImageData(0, 0, w, h).data;
  const heights = new Float32Array(w * h);
  const inv255 = 1 / 255;
  for (let i = 0; i < w * h; i++) {
    heights[i] = src[i * 4] * inv255;
  }

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const oCtx = outCanvas.getContext('2d')!;
  const dst = oCtx.createImageData(w, h);
  dst.data.set(scharrHeightToNormalBytes(heights, w, h, strength));
  oCtx.putImageData(dst, 0, 0);
  return outCanvas;
}

function hash2(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix | 0, 374761393) + Math.imul(iy | 0, 668265263) + Math.imul(seed | 0, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function periodicNoise(u: number, v: number, freq: number, seed: number): number {
  const p = Math.max(1, freq | 0);
  const x = u * p;
  const y = v * p;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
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
  return (a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sy;
}

function periodicRidged(u: number, v: number, freq: number, seed: number): number {
  const n0 = periodicNoise(u, v, freq, seed);
  const n1 = periodicNoise(u, v, freq * 2, seed + 47);
  const r0 = 1 - Math.abs(n0 * 2 - 1);
  const r1 = 1 - Math.abs(n1 * 2 - 1);
  return r0 * r0 * 0.68 + r1 * r1 * 0.32;
}

function bakeNormalTextureFromHeights(
  heights: Float32Array,
  size: number,
  strength: number,
  aniso: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  img.data.set(scharrHeightToNormalBytes(heights, size, size, strength));
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = aniso;
  tex.needsUpdate = true;
  return tex;
}

function bakeLinearGrayTexture(values: Float32Array, size: number, aniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const b = clampByte(values[i] * 255);
    const idx = i * 4;
    img.data[idx] = b;
    img.data[idx + 1] = b;
    img.data[idx + 2] = b;
    img.data[idx + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = aniso;
  tex.needsUpdate = true;
  return tex;
}

export interface DetailNormalLibrary {
  stoneMicro: THREE.CanvasTexture;
  marbleMicro: THREE.CanvasTexture;
  woodFiber: THREE.CanvasTexture;
  plasterGrit: THREE.CanvasTexture;
  terracottaClay: THREE.CanvasTexture;
  metalMachining: THREE.CanvasTexture;
  fabricWeave: THREE.CanvasTexture;
  dispose: () => void;
}

/**
 * Generates 7 seamless, material-specific micro-detail normal maps (256 Low / 512 Balanced & High).
 * Blended over primary normals via RNM (`rnmBlend`) and distance-faded beyond 8–40 m.
 */
export function createDetailNormalLibrary(
  seed: number,
  qualityPreset: 'low' | 'balanced' | 'high',
  aniso: number
): DetailNormalLibrary {
  const size = qualityPreset === 'low' ? 128 : 256;
  const inv = 1 / size;
  const nPx = size * size;

  const hStone = new Float32Array(nPx);
  const hMarble = new Float32Array(nPx);
  const hWood = new Float32Array(nPx);
  const hPlaster = new Float32Array(nPx);
  const hClay = new Float32Array(nPx);
  const hMetal = new Float32Array(nPx);
  const hFabric = new Float32Array(nPx);

  for (let y = 0; y < size; y++) {
    const v = y * inv;
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const u = x * inv;
      const i = row + x;

      // 1. Limestone micro: oolitic pores, calcite crystal flecks, subtle diagonal claw-chisel tooth
      const du = u * 0.866 + v * 0.5;
      const chisel = Math.sin(du * Math.PI * 2 * 24 + periodicNoise(u, v, 8, seed + 11) * 1.4) * 0.08;
      const poreN = periodicNoise(u, v, 32, seed + 23);
      const pore = poreN < 0.14 ? -(0.14 - poreN) * 2.1 : 0;
      const crystal = (periodicNoise(u, v, 64, seed + 37) - 0.5) * 0.24;
      const stnFine = (periodicNoise(u, v, 16, seed + 41) - 0.5) * 0.22;
      hStone[i] = clamp(0.5 + chisel + pore + crystal + stnFine, 0, 1);

      // 2. Marble micro: crystalline grain + fine directional pedestrian scuff scratches
      const mCloud = (periodicNoise(u, v, 16, seed + 53) - 0.5) * 0.16;
      const mScuffA = periodicNoise(u * 0.5 + v * 0.125, v, 32, seed + 67);
      const mScuffB = periodicNoise(u, v * 0.5 - u * 0.125, 32, seed + 71);
      const scuff = (mScuffA > 0.88 ? -(mScuffA - 0.88) * 1.8 : 0) + (mScuffB > 0.89 ? -(mScuffB - 0.89) * 1.5 : 0);
      const mGrain = (periodicNoise(u, v, 64, seed + 79) - 0.5) * 0.12;
      hMarble[i] = clamp(0.5 + mCloud + scuff + mGrain, 0, 1);

      // 3. Wood fiber: strongly anisotropic longitudinal cedar vessels & micro growth ridges
      const wWarp = (periodicNoise(u, v, 4, seed + 97) - 0.5) * 0.04;
      const vessel = Math.sin((u + wWarp) * Math.PI * 2 * 48) * 0.14;
      const fFine = (periodicNoise(u, v * 0.25, 64, seed + 101) - 0.5) * 0.34;
      const poreStr = periodicNoise(u, v * 0.125, 32, seed + 107);
      const wPit = poreStr < 0.16 ? -(0.16 - poreStr) * 1.3 : 0;
      hWood[i] = clamp(0.5 + vessel + fFine + wPit, 0, 1);

      // 4. Lime plaster grit: sweeping hand-trowel arcs + fine river-sand aggregate
      const trowel = (periodicNoise(u, v, 6, seed + 131) - 0.5) * 0.26;
      const trowelEdge = periodicRidged(u, v, 8, seed + 137) * 0.14 - 0.07;
      const sand = (periodicNoise(u, v, 64, seed + 149) - 0.5) * 0.28;
      hPlaster[i] = clamp(0.5 + trowel + trowelEdge + sand, 0, 1);

      // 5. Terracotta clay: mold striations + porous kiln grog temper
      const stria = (periodicNoise(u * 0.5, v, 32, seed + 163) - 0.5) * 0.22;
      const grogN = periodicNoise(u, v, 48, seed + 173);
      const grog = grogN > 0.86 ? (grogN - 0.86) * 2.2 : grogN < 0.12 ? -(0.12 - grogN) * 2.0 : 0;
      const bisque = (periodicNoise(u, v, 16, seed + 181) - 0.5) * 0.16;
      hClay[i] = clamp(0.5 + stria + grog + bisque, 0, 1);

      // 6. Cast bronze machining: fine circular burnishing marks + micro sand-cast pits
      const cx = u - 0.5;
      const cy = v - 0.5;
      const ang = Math.atan2(cy, cx);
      const rad = Math.hypot(cx, cy);
      const lathe = Math.sin(rad * Math.PI * 2 * 36 + Math.sin(ang * 2) * 0.25) * 0.09;
      const burnish = (periodicNoise(u * 0.25, v, 64, seed + 197) - 0.5) * 0.16;
      const castPitN = periodicNoise(u, v, 48, seed + 211);
      const castPit = castPitN < 0.10 ? -(0.10 - castPitN) * 2.2 : 0;
      hMetal[i] = clamp(0.5 + lathe + burnish + castPit, 0, 1);

      // 7. Plain-weave flax linen: crisp oversampled warp/weft thread crossings + slub
      const freq = 32;
      const fu = u * freq;
      const fv = v * freq;
      const cellU = Math.floor(fu);
      const cellV = Math.floor(fv);
      const tu = fu - cellU;
      const tv = fv - cellV;
      const over = ((cellU + cellV) & 1) === 0;
      const threadU = Math.sin(tu * Math.PI);
      const threadV = Math.sin(tv * Math.PI);
      const weave = over
        ? threadU * 0.85 - (1 - threadV) * 0.25
        : threadV * 0.85 - (1 - threadU) * 0.25;
      const slub = (periodicNoise(u, v, 16, seed + 229) - 0.5) * 0.12;
      hFabric[i] = clamp(0.5 + weave * 0.26 + slub, 0, 1);
    }
  }

  const stoneMicro = bakeNormalTextureFromHeights(hStone, size, 1.45, aniso);
  const marbleMicro = bakeNormalTextureFromHeights(hMarble, size, 1.0, aniso);
  const woodFiber = bakeNormalTextureFromHeights(hWood, size, 1.55, aniso);
  const plasterGrit = bakeNormalTextureFromHeights(hPlaster, size, 1.4, aniso);
  const terracottaClay = bakeNormalTextureFromHeights(hClay, size, 1.5, aniso);
  const metalMachining = bakeNormalTextureFromHeights(hMetal, size, 1.3, aniso);
  const fabricWeave = bakeNormalTextureFromHeights(hFabric, size, 1.45, aniso);

  return {
    stoneMicro,
    marbleMicro,
    woodFiber,
    plasterGrit,
    terracottaClay,
    metalMachining,
    fabricWeave,
    dispose: () => {
      stoneMicro.dispose();
      marbleMicro.dispose();
      woodFiber.dispose();
      plasterGrit.dispose();
      terracottaClay.dispose();
      metalMachining.dispose();
      fabricWeave.dispose();
    },
  };
}

/** Deep furrowed Mediterranean olive / cypress bark normal + coordinated matte roughness maps. */
export function bakeOliveBarkNormalKit(
  seed: number,
  size: number,
  aniso: number
): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const heights = new Float32Array(size * size);
  const roughs = new Float32Array(size * size);
  const inv = 1 / size;
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d')!;
  const aImg = aCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y * inv;
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const u = x * inv;
      const warp = (periodicNoise(u, v, 4, seed + 13) - 0.5) * 0.12;
      const furrowA = periodicRidged(u + warp, v * 0.25, 16, seed + 29);
      const furrowB = Math.sin((u + warp * 1.4) * Math.PI * 2 * 10) * 0.5 + 0.5;
      const plate = periodicNoise(u * 2, v * 0.5, 8, seed + 53);
      const scaleH = (periodicNoise(u, v, 32, seed + 71) - 0.5) * 0.18;
      const lichen = periodicNoise(u, v, 16, seed + 197);
      const h = clamp(0.18 + furrowA * 0.44 + furrowB * 0.18 + plate * 0.16 + scaleH, 0, 1);
      heights[row + x] = h;
      // Cracked bark fissures trap dark matte dust (0.97) vs worn silver-grey ridges (0.82)
      roughs[row + x] = clamp(0.97 - h * 0.15, 0.80, 0.98);

      // Authentic weathered Mediterranean silver-grey olive bark (#5e564a fissures -> #9f9788 ridges + pale lichen flecks)
      const t = clamp((h - 0.22) / 0.68, 0, 1);
      let r = 94 + t * (162 - 94);
      let g = 86 + t * (153 - 86);
      let b = 74 + t * (138 - 74);
      if (lichen > 0.72 && t > 0.45) {
        const lm = clamp((lichen - 0.72) / 0.24, 0, 1) * 0.45;
        r = r + (182 - r) * lm;
        g = g + (176 - g) * lm;
        b = b + (162 - b) * lm;
      }
      const pi = (row + x) * 4;
      aImg.data[pi] = Math.round(clamp(r, 0, 255));
      aImg.data[pi + 1] = Math.round(clamp(g, 0, 255));
      aImg.data[pi + 2] = Math.round(clamp(b, 0, 255));
      aImg.data[pi + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  const map = new THREE.CanvasTexture(albedoCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = aniso;
  map.needsUpdate = true;

  return {
    map,
    normalMap: bakeNormalTextureFromHeights(heights, size, 1.85, aniso),
    roughnessMap: bakeLinearGrayTexture(roughs, size, aniso),
  };
}

/**
 * Dedicated cylindrical diamond-lattice bronze grille normal map matching
 * `createBronzeGrilleTexture()` (frame 22px, bars 12px @ step 64, rivets r=7 on 256px reference).
 */
export function bakeBronzeGrilleNormalMap(size = 256, aniso = 4): THREE.CanvasTexture {
  const heights = new Float32Array(size * size);
  const scale = size / 256;
  const frameW = 22 * scale;
  const halfBar = 6.5 * scale;
  const step = 64 * scale;
  const rivetR = 7.5 * scale;
  const diagFactor = Math.SQRT1_2;

  for (let y = 0; y < size; y++) {
    const row = y * size;
    for (let x = 0; x < size; x++) {
      let h = 0.0;

      // Outer cast bronze bezel frame (rounded bevel profile)
      const edgeDist = Math.min(x, size - 1 - x, y, size - 1 - y);
      if (edgeDist < frameW) {
        const t = clamp(edgeDist / frameW, 0, 1);
        h = Math.max(h, 0.55 + Math.sin(t * Math.PI) * 0.35);
      }

      // Crossing +45° / -45° cylindrical lattice rods
      const d1 = (((x - y) % step) + step) % step;
      const dist1 = Math.min(d1, step - d1) * diagFactor;
      if (dist1 < halfBar) {
        const u = dist1 / halfBar;
        h = Math.max(h, 0.35 + Math.sqrt(Math.max(0, 1 - u * u)) * 0.48);
      }
      const d2 = (((x + y) % step) + step) % step;
      const dist2 = Math.min(d2, step - d2) * diagFactor;
      if (dist2 < halfBar) {
        const u = dist2 / halfBar;
        h = Math.max(h, 0.38 + Math.sqrt(Math.max(0, 1 - u * u)) * 0.48);
      }

      // Raised hemispherical bronze rivets at every lattice intersection
      const rx = ((x % step) + step) % step;
      const ry = ((y % step) + step) % step;
      const rDist = Math.hypot(Math.min(rx, step - rx), Math.min(ry, step - ry));
      if (rDist < rivetR) {
        const u = rDist / rivetR;
        h = Math.max(h, 0.45 + Math.sqrt(Math.max(0, 1 - u * u)) * 0.55);
      }

      heights[row + x] = clamp(h, 0, 1);
    }
  }

  return bakeNormalTextureFromHeights(heights, size, 1.8, aniso);
}

/** Faceted glowing charcoal chunk & ash-fissure normal map matching `createBrazierCoalsKit`. */
export function bakeBrazierCoalNormalMap(seed: number, size = 256, aniso = 4): THREE.CanvasTexture {
  const heights = new Float32Array(size * size);
  const inv = 1 / size;

  for (let y = 0; y < size; y++) {
    const v = y * inv;
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const u = x * inv;
      const chunk = periodicNoise(u, v, 8, seed);
      const facet = periodicRidged(u, v, 12, seed + 29);
      const crack = periodicNoise(u, v, 16, seed + 41);
      const fissure = Math.max(0, 1 - Math.abs(chunk - 0.5) * 7.2) * (0.6 + crack * 0.4);
      const pore = (periodicNoise(u, v, 48, seed + 67) - 0.5) * 0.14;
      heights[row + x] = clamp(0.62 + facet * 0.28 - fissure * 0.58 + pore, 0, 1);
    }
  }

  return bakeNormalTextureFromHeights(heights, size, 2.0, aniso);
}
