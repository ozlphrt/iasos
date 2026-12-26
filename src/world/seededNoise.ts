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
  return fract(sin(dot(p + vec2(seed * 0.137, seed * 0.293), vec2(127.1, 311.7))) * 43758.5453123);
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
