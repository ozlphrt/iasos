/**
 * Deterministic, world-space seeded procedural noise at two scales.
 * Guarantees camera-invariant variation that breaks up visible repetition
 * while preserving the overall shape of geometry and terrain.
 */

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Deterministic integer hash returning [0, 1). */
export function hash2D(ix: number, iz: number, seed: number): number {
  let n =
    Math.imul(ix | 0, 374761393) +
    Math.imul(iz | 0, 668265263) +
    Math.imul(seed | 0, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** Smooth Hermite value noise returning [0, 1]. */
export function valueNoise2D(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);
  const a = hash2D(ix, iz, seed);
  const b = hash2D(ix + 1, iz, seed);
  const c = hash2D(ix, iz + 1, seed);
  const d = hash2D(ix + 1, iz + 1, seed);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

/**
 * Two-scale world-space noise blending a broad macro field with a finer detail field.
 * Always returns a bounded value in [0, 1].
 */
export function twoScaleNoise2D(
  x: number,
  z: number,
  seed: number,
  macroScale = 0.045,
  detailScale = 0.28,
  detailWeight = 0.35
): number {
  const w = clamp01(detailWeight);
  const macro = valueNoise2D(x * macroScale, z * macroScale, seed);
  const detail = valueNoise2D(x * detailScale + 17.3, z * detailScale - 9.1, seed + 137);
  return clamp01(macro * (1 - w) + detail * w);
}

/**
 * Shared GLSL snippet matching the two-scale seeded noise convention
 * for world-space shader breakup in proceduralMaterials.ts and TerrainSurface.tsx.
 */
export const GLSL_SEEDED_TWO_SCALE_NOISE = /* glsl */ `
float snHash2(vec2 p, float seed) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031 + vec3(0.11, 0.23, 0.37) * fract(seed * 0.0173));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float snValue2(vec2 p, float seed) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(snHash2(i + vec2(0.0, 0.0), seed), snHash2(i + vec2(1.0, 0.0), seed), u.x),
    mix(snHash2(i + vec2(0.0, 1.0), seed), snHash2(i + vec2(1.0, 1.0), seed), u.x),
    u.y
  );
}
float snTwoScale(vec2 p, float seed, float macroFreq, float detailFreq, float detailWeight) {
  float macro = snValue2(p * macroFreq, seed);
  float detail = snValue2(p * detailFreq + vec2(17.3, -9.1), seed + 137.0);
  float w = clamp(detailWeight, 0.0, 1.0);
  return mix(macro, detail, w);
}
`;

// === PHASE 5: Layered Deterministic 3-Scale Procedural Noise System ===

export interface LayeredNoiseParams {
  seed: number;
  frequency: number;
  amplitude: number;
  octaves: number;
  persistence: number;
  domainWarp: number;
  variationIntensity: number;
}

export const DEFAULT_NOISE_PARAMS: LayeredNoiseParams = {
  seed: 1500,
  frequency: 3.05,
  amplitude: 3.2,
  octaves: 4,
  persistence: 0.75,
  domainWarp: 0.55,
  variationIntensity: 2.6,
};

function clampRange(v: number | undefined, lo: number, hi: number, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return v < lo ? lo : v > hi ? hi : v;
}

export function normalizeNoiseParams(
  patch: Partial<LayeredNoiseParams> = DEFAULT_NOISE_PARAMS
): LayeredNoiseParams {
  return {
    seed:
      typeof patch.seed === 'number' && Number.isFinite(patch.seed)
        ? Math.round(patch.seed)
        : DEFAULT_NOISE_PARAMS.seed,
    frequency: clampRange(patch.frequency, 0.4, 6.6, DEFAULT_NOISE_PARAMS.frequency),
    amplitude: clampRange(patch.amplitude, 0.0, 5.4, DEFAULT_NOISE_PARAMS.amplitude),
    octaves: Math.round(clampRange(patch.octaves, 1, 5, DEFAULT_NOISE_PARAMS.octaves)),
    persistence: clampRange(patch.persistence, 0.25, 0.95, DEFAULT_NOISE_PARAMS.persistence),
    domainWarp: clampRange(patch.domainWarp, 0.0, 6.0, DEFAULT_NOISE_PARAMS.domainWarp),
    variationIntensity: clampRange(
      patch.variationIntensity,
      0.0,
      4.8,
      DEFAULT_NOISE_PARAMS.variationIntensity
    ),
  };
}

/** Multi-octave fractional Brownian motion (fBM) returning bounded [0, 1]. */
export function fbmNoise2D(
  x: number,
  z: number,
  seed: number,
  octaves = 4,
  persistence = 0.5,
  lacunarity = 2.04
): number {
  const nOct = Math.max(1, Math.min(5, Math.round(octaves)));
  const pers = Math.max(0.1, Math.min(0.9, persistence));
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = 1;
  for (let i = 0; i < nOct; i++) {
    sum += valueNoise2D(x * freq + i * 11.7, z * freq - i * 7.3, seed + i * 31) * amp;
    norm += amp;
    amp *= pers;
    freq *= lacunarity;
  }
  return clamp01(norm > 0 ? sum / norm : 0.5);
}

/** Sharp ridged multifractal noise for karst limestone strata, ridges, and erosion gullies ([0, 1]). */
export function ridgedMultifractal2D(
  x: number,
  z: number,
  seed: number,
  octaves = 3,
  persistence = 0.5,
  lacunarity = 2.1
): number {
  const nOct = Math.max(1, Math.min(5, Math.round(octaves)));
  const pers = Math.max(0.1, Math.min(0.9, persistence));
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = 1;
  for (let i = 0; i < nOct; i++) {
    const n = valueNoise2D(x * freq + i * 13.1, z * freq - i * 5.9, seed + i * 47);
    const r = 1 - Math.abs(n * 2 - 1);
    sum += r * r * amp;
    norm += amp;
    amp *= pers;
    freq *= lacunarity;
  }
  return clamp01(norm > 0 ? sum / norm : 0.5);
}

export interface CellularSample2D {
  d1: number;
  d2: number;
  edge: number;
  cellId: number;
}

/** Deterministic 3×3 cellular Voronoi noise for stone block clusters and fractured bedrock. */
export function cellularVoronoi2D(x: number, z: number, seed: number): CellularSample2D {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  let d1Sq = 1e9;
  let d2Sq = 1e9;
  let bestId = 0;
  for (let oz = -1; oz <= 1; oz++) {
    for (let ox = -1; ox <= 1; ox++) {
      const cx = ix + ox;
      const cz = iz + oz;
      const jx = hash2D(cx, cz, seed) * 0.8 + 0.1;
      const jz = hash2D(cx, cz, seed + 193) * 0.8 + 0.1;
      const dx = cx + jx - x;
      const dz = cz + jz - z;
      const dSq = dx * dx + dz * dz;
      if (dSq < d1Sq) {
        d2Sq = d1Sq;
        d1Sq = dSq;
        bestId = hash2D(cx, cz, seed + 701);
      } else if (dSq < d2Sq) {
        d2Sq = dSq;
      }
    }
  }
  const d1 = Math.sqrt(d1Sq);
  const d2 = Math.sqrt(d2Sq);
  return { d1, d2, edge: Math.max(0, d2 - d1), cellId: bestId };
}

/** Domain-warped fBM eliminating linear grid axes and producing organic geological flow ([0, 1]). */
export function domainWarpedFbm2D(
  x: number,
  z: number,
  seed: number,
  octaves = 4,
  persistence = 0.5,
  warpStrength = 1.0
): number {
  const wx = (fbmNoise2D(x + 2.3, z - 4.1, seed + 101, Math.min(3, octaves), persistence) - 0.5) * 2.0 * warpStrength;
  const wz = (fbmNoise2D(x + 8.7, z + 3.3, seed + 211, Math.min(3, octaves), persistence) - 0.5) * 2.0 * warpStrength;
  return fbmNoise2D(x + wx, z + wz, seed, octaves, persistence);
}

/** Directional anisotropic noise stretched along `angleRad` (for rain streaks, wind drift, strata). */
export function directionalNoise2D(
  x: number,
  z: number,
  angleRad: number,
  stretch: number,
  seed: number
): number {
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  const u = (x * c - z * s) * Math.max(1, stretch);
  const v = x * s + z * c;
  return fbmNoise2D(u, v, seed, 3, 0.5);
}

/**
 * Shared GLSL snippet providing 3-scale layered noise primitives with distance-aware octave LOD:
 *   - `lnFbm(p, seed, octs, persist)`       — bounded fractal Brownian motion (1..5 octaves)
 *   - `lnRidged(p, seed, octs, persist)`    — sharp ridged multifractal (karst ridges, gullies, veins)
 *   - `lnVoronoi(p, seed)`                  — 3×3 cellular Voronoi returning vec2(edgeDist, cellId)
 *   - `lnDomainWarp(p, seed, warpAmt)`      — organic domain coordinate warp
 *   - `lnDirectional(p, seed, dir, stretch)`— anisotropic directional streaks (rain wash, slope flow)
 */
export const GLSL_LAYERED_NOISE = /* glsl */ `
uniform float uNoiseFreq;
uniform float uNoiseAmp;
uniform float uNoiseOctaves;
uniform float uNoisePersist;
uniform float uNoiseWarp;
uniform float uNoiseVar;

float lnFbm(vec2 p, float seed, int octs, float persist) {
  float sum = 0.0;
  float amp = 0.5;
  float norm = 0.0;
  vec2 q = p;
  mat2 lnOctRot = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 5; i++) {
    if (i >= octs) break;
    sum += snValue2(q, seed + float(i) * 31.0) * amp;
    norm += amp;
    amp *= persist;
    q = lnOctRot * q * 2.04 + vec2(11.7, -7.3);
  }
  return norm > 0.0 ? sum / norm : 0.5;
}

float lnRidged(vec2 p, float seed, int octs, float persist) {
  float sum = 0.0;
  float amp = 0.5;
  float norm = 0.0;
  vec2 q = p;
  mat2 lnOctRot = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 5; i++) {
    if (i >= octs) break;
    float n = snValue2(q, seed + float(i) * 47.0);
    float r = 1.0 - abs(n * 2.0 - 1.0);
    sum += r * r * amp;
    norm += amp;
    amp *= persist;
    q = lnOctRot * q * 2.10 + vec2(13.1, -5.9);
  }
  return norm > 0.0 ? sum / norm : 0.5;
}

vec2 lnVoronoi(vec2 p, float seed) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  float d1Sq = 1e6;
  float d2Sq = 1e6;
  float bestId = 0.0;
  for (int oz = -1; oz <= 1; oz++) {
    for (int ox = -1; ox <= 1; ox++) {
      vec2 g = vec2(float(ox), float(oz));
      vec2 cell = i + g;
      vec2 jitter = vec2(
        snHash2(cell, seed),
        snHash2(cell, seed + 193.0)
      ) * 0.8 + 0.1;
      vec2 diff = g + jitter - f;
      float dSq = dot(diff, diff);
      if (dSq < d1Sq) {
        d2Sq = d1Sq;
        d1Sq = dSq;
        bestId = snHash2(cell, seed + 701.0);
      } else if (dSq < d2Sq) {
        d2Sq = dSq;
      }
    }
  }
  return vec2(max(0.0, sqrt(d2Sq) - sqrt(d1Sq)), bestId);
}

vec2 lnDomainWarp(vec2 p, float seed, float warpAmt) {
  float wx = (lnFbm(p + vec2(2.3, -4.1), seed + 101.0, 2, 0.5) - 0.5) * 2.0 * warpAmt;
  float wz = (lnFbm(p + vec2(8.7, 3.3), seed + 211.0, 2, 0.5) - 0.5) * 2.0 * warpAmt;
  return p + vec2(wx, wz);
}

float lnDirectional(vec2 p, float seed, vec2 dir, float stretch) {
  vec2 d = normalize(dir);
  vec2 perp = vec2(-d.y, d.x);
  vec2 dp = vec2(dot(p, perp) * max(1.0, stretch), dot(p, d));
  return lnFbm(dp, seed, 2, 0.5);
}
`;
