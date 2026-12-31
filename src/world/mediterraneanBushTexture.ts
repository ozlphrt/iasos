import { domainWarpedFbm2D, fbmNoise2D, valueNoise2D } from './seededNoise.ts';
import { invRotatePointAround, VILLA_ROT_Y, worldToCivicLocal } from './civicTransform.ts';

/**
 * Organic 3-Scale Domain-Warped Fractal Mediterranean Maquis & Wild-Olive Terrain Field
 * Derived from 3 Google Maps zoom levels of the Iasos peninsula:
 *   - Macro (0.015 m⁻¹ warped ±12 m): large pale dusty clearings alternating with sprawling
 *     irregular connected Mediterranean maquis belts (ZERO grid periodicity or polka dots!).
 *   - Meso (0.085 m⁻¹ + rotated 37° 0.21 m⁻¹, warped ±2.4 m): irregular multi-headed clumps
 *     from 2–14 m plus occasional solitary shrubs.
 *   - Micro (0.85 m⁻¹ + 2.1 m⁻¹): crisp jagged cauliflower leafy margin ruffle & interior folds.
 *
 * Perimeter edges are sunlit muted silvery-sage (NO dark/black outline rings around bushes!),
 * dark foliage crevices live strictly inside interior leafy folds, and bare ground receives
 * a single-tap one-sided cast shadow strictly along live `uEnhSunDir.xz`.
 */

const ROT37_C = Math.cos((37 * Math.PI) / 180);
const ROT37_S = Math.sin((37 * Math.PI) / 180);

export interface MediterraneanBushFieldSample {
  bushMask: number;
  lobeInterior: number;
  speciesId: number;
  shadowMask: number;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Returns 1.0 when (wx, wz) lies inside a protected civic/monument footprint where
 * wild maquis bushes must not grow, 0.0 on open hillsides, with a soft transition margin.
 */
export function bushExclusionFactor(wx: number, wz: number): number {
  const cl = worldToCivicLocal(wx, wz);
  const dxCivic = Math.max(-26 - cl.x, 0, cl.x - 78);
  const dzCivic = Math.max(-106 - cl.z, 0, cl.z - 94);
  const dCivic = Math.hypot(dxCivic, dzCivic);
  const exCivic = 1 - smoothstep(0, 7.5, dCivic);

  const dTheatre = Math.hypot(wx - 201, wz - 150);
  const exTheatre = 1 - smoothstep(32, 41, dTheatre);

  const vl = invRotatePointAround(wx, wz, 207, 517, VILLA_ROT_Y);
  const vx = vl.x - 207;
  const vz = vl.z - 517;
  const dxVilla = Math.max(-10.2 - vx, 0, vx - 8.7);
  const dzVilla = Math.max(-11.4 - vz, 0, vz - 15.5);
  const dVilla = Math.hypot(dxVilla, dzVilla);
  const exVilla = 1 - smoothstep(0, 3.5, dVilla);

  return Math.max(exCivic, exTheatre, exVilla);
}

export function isInsideBushExclusion(wx: number, wz: number): boolean {
  return bushExclusionFactor(wx, wz) > 0.5;
}

function sampleRawThicketDensity(wx: number, wz: number, seed: number): {
  field: number;
  lobe: number;
  speciesId: number;
} {
  // Macro thicket/clearing belt (0.015 m^-1 warped ±12 m)
  const macroBelt = domainWarpedFbm2D(wx * 0.015, wz * 0.015, seed + 307, 3, 0.52, 0.18 * 1.0);
  // Meso irregular clumps: two rotated domain-warped fBM layers (0.085 and 0.21 m^-1)
  const wA = (fbmNoise2D(wx * 0.065 + 4.3, wz * 0.065 - 7.1, seed + 409, 2, 0.5) - 0.5) * 4.8;
  const wB = (fbmNoise2D(wx * 0.065 - 9.2, wz * 0.065 + 2.7, seed + 503, 2, 0.5) - 0.5) * 4.8;
  const px = wx + wA;
  const pz = wz + wB;

  const clumpA = fbmNoise2D(px * 0.085, pz * 0.085, seed + 601, 3, 0.55);
  const rx = px * ROT37_C - pz * ROT37_S;
  const rz = px * ROT37_S + pz * ROT37_C;
  const clumpB = fbmNoise2D(rx * 0.21 + 13.7, rz * 0.21 - 8.3, seed + 887, 2, 0.52);

  // Micro cauliflower margin ruffle
  const microA = valueNoise2D(wx * 0.85, wz * 0.85, seed + 919);
  const microB = valueNoise2D(wx * 2.1 + 5.1, wz * 2.1 - 3.7, seed + 971);
  const ruffle = (microA - 0.5) * 0.16 + (microB - 0.5) * 0.08;

  const field = clamp01(macroBelt * 0.42 + clumpA * 0.36 + clumpB * 0.22 + ruffle);
  const lobe = clamp01(microA * 0.62 + microB * 0.38);
  const speciesId = fbmNoise2D(wx * 0.055 - 3.1, wz * 0.055 + 8.4, seed + 211, 2, 0.5);
  return { field, lobe, speciesId };
}

/**
 * Pure deterministic CPU evaluator for the 3-scale organic fractal Mediterranean maquis field.
 */
export function evalMaquisThicketField(
  wx: number,
  wz: number,
  elev: number,
  slope: number,
  sunDirX: number,
  sunDirZ: number,
  seed = 1500
): MediterraneanBushFieldSample {
  const excl = bushExclusionFactor(wx, wz);
  const elevOk = smoothstep(0.75, 2.0, elev) * (1 - 0.28 * smoothstep(48, 82, elev));
  const slopeOk = 1 - smoothstep(0.34, 0.52, slope);
  const siteMask = (1 - excl) * elevOk * slopeOk;

  if (siteMask <= 0.001) {
    return { bushMask: 0, lobeInterior: 0, speciesId: 0, shadowMask: 1 };
  }

  const base = sampleRawThicketDensity(wx, wz, seed);
  const thresh = 0.47 - (siteMask - 0.5) * 0.04;
  const bushMask = smoothstep(thresh - 0.042, thresh + 0.042, base.field) * siteMask;
  const interior = clamp01((base.field - (thresh - 0.02)) / 0.22);
  const lobeInterior = clamp01(base.lobe * (0.55 + 0.45 * interior));

  let shadowMask = 1;
  if (bushMask < 0.40) {
    const sLen = Math.hypot(sunDirX, sunDirZ) || 1;
    const sh = sampleRawThicketDensity(
      wx + (sunDirX / sLen) * 1.15,
      wz + (sunDirZ / sLen) * 1.15,
      seed
    );
    const shCover = smoothstep(thresh - 0.05, thresh + 0.06, sh.field) * siteMask;
    shadowMask = 1 - shCover * 0.42;
  }

  return {
    bushMask,
    lobeInterior,
    speciesId: base.speciesId,
    shadowMask: clamp01(shadowMask),
  };
}

/**
 * Low-frequency maquis density (macro belt + two meso clump layers) — everything except the cheap
 * per-pixel micro ruffle. Pure function of world position + seed, so it can be baked once into a
 * world-space texture (see `maquisFieldBake.ts`) and sampled with a single tap at runtime.
 * Range is [0, 1] (weights sum to 1.0). Requires `GLSL_SEEDED_TWO_SCALE_NOISE` + `GLSL_LAYERED_NOISE`.
 */
export const GLSL_MB_BASE_FIELD = /* glsl */ `
float mbBaseAnalytic(vec2 wp, float seed) {
  // Macro belt (0.015 m^-1 warped ±12 m): big dusty clearings vs sprawling maquis thickets
  vec2 macroWarp = lnDomainWarp(wp * 0.015, seed + 307.0, 0.18);
  float macroBelt = lnFbm(macroWarp, seed + 307.0, 3, 0.52);

  // Meso clumps: two rotated domain-warped fBM layers (0.085 & 0.21 m^-1, warp ±2.4 m)
  vec2 w = vec2(
    lnFbm(wp * 0.065 + vec2(4.3, -7.1), seed + 409.0, 2, 0.5) - 0.5,
    lnFbm(wp * 0.065 + vec2(-9.2, 2.7), seed + 503.0, 2, 0.5) - 0.5
  ) * 4.8;
  vec2 p = wp + w;
  float clumpA = lnFbm(p * 0.085, seed + 601.0, 3, 0.55);
  vec2 pRot = vec2(p.x * 0.7986355 - p.y * 0.6018150, p.x * 0.6018150 + p.y * 0.7986355);
  float clumpB = lnFbm(pRot * 0.21 + vec2(13.7, -8.3), seed + 887.0, 2, 0.52);
  return clamp(macroBelt * 0.42 + clumpA * 0.36 + clumpB * 0.22, 0.0, 1.0);
}
`;

/**
 * Shared GLSL snippet providing the 3-scale organic fractal Mediterranean maquis field
 * for `TerrainSurface.tsx`. Requires `GLSL_SEEDED_TWO_SCALE_NOISE`, `GLSL_LAYERED_NOISE`,
 * and `uniform vec3 uEnhSunDir;`. The low-frequency base is supplied by the caller as a baked
 * texture tap (`bakedBase` >= 0) or computed analytically when `bakedBase` < 0.
 */
export const GLSL_MEDITERRANEAN_BUSH = /* glsl */ `
${GLSL_MB_BASE_FIELD}
float mbExclusionMask(vec2 wp) {
  // Civic Core rotated plateau (inverse CIVIC_ROT_Y = -28.9 deg around (0, 28))
  float cdx = wp.x;
  float cdz = wp.y - 28.0;
  vec2 cl = vec2(cdx * 0.87546 + cdz * 0.48328, 28.0 - cdx * 0.48328 + cdz * 0.87546);
  vec2 dCivic = vec2(max(-26.0 - cl.x, max(0.0, cl.x - 78.0)), max(-106.0 - cl.y, max(0.0, cl.y - 94.0)));
  float exCivic = 1.0 - smoothstep(0.0, 7.5, length(dCivic));

  // Carved Theatre bowl (201, 150, radius 36 m)
  float exTheatre = 1.0 - smoothstep(32.0, 41.0, length(wp - vec2(201.0, 150.0)));

  // House of the Mosaics / Villa I rotated -20 deg footprint around (207, 517)
  float vdx = wp.x - 207.0;
  float vdz = wp.y - 517.0;
  vec2 vl = vec2(vdx * 0.93969 + vdz * 0.34202, -vdx * 0.34202 + vdz * 0.93969);
  vec2 dVilla = vec2(max(-10.2 - vl.x, max(0.0, vl.x - 8.7)), max(-11.4 - vl.y, max(0.0, vl.y - 15.5)));
  float exVilla = 1.0 - smoothstep(0.0, 3.5, length(dVilla));

  return max(exCivic, max(exTheatre, exVilla));
}

// Compact gradient kernels on a triangular lattice. Return height and its
// two derivatives together so lighting follows the same folds as the colour.
vec3 mbKernel(vec2 cell, vec2 d, float seed) {
  float angle = 6.2831853 * snHash2(cell, seed);
  vec2 g = vec2(cos(angle), sin(angle));
  float t = max(0.5 - dot(d,d), 0.0);
  float h = dot(g,d);
  return t*t*t * vec3(t*h, t*g - 8.0*h*d);
}
vec3 mbFolds(vec2 p, float seed) {
  vec2 cell = floor(p + (p.x+p.y)*0.3660254);
  vec2 d = p - cell + (cell.x+cell.y)*0.211324865;
  vec2 stepCell = d.x > d.y ? vec2(1,0) : vec2(0,1);
  return 42.0 * (mbKernel(cell, d, seed)
    + mbKernel(cell+stepCell, d-stepCell+0.211324865, seed)
    + mbKernel(cell+1.0, d-0.57735027, seed));
}
vec3 mbSampleFieldRaw(vec2 wp, float seed, float camDist, float bakedBase, out vec2 relief) {
  float base = bakedBase >= 0.0 ? bakedBase : mbBaseAnalytic(wp, seed);

  vec2 p = wp + 1.35 * (vec2(snValue2(wp*0.32, seed+53.0),
    snValue2(wp*0.27+7.2, seed+97.0)) - 0.5);
  mat2 turn = mat2(0.8,0.6,-0.6,0.8);
  vec3 a = mbFolds(p*0.64, seed+919.0) * (1.0-smoothstep(120.0,300.0,camDist));
  vec3 b = vec3(0.0);
  if (camDist < 115.0) {
    b = mbFolds(turn*p*1.73, seed+971.0) * (1.0-smoothstep(38.0,115.0,camDist));
  }
  relief = -0.068*a.yz - 0.042*(b.yz*turn);
  float ruffle = 0.14*a.x + 0.075*b.x;

  float field = clamp(base + ruffle, 0.0, 1.0);
  float lobe = clamp(0.5 + 0.40*a.x + 0.23*b.x, 0.0, 1.0);
  float species = snValue2(wp * 0.055 + vec2(-3.1, 8.4), seed + 211.0);
  return vec3(field, lobe, species);
}

// Returns vec4(bushMask, lobeHeight, speciesId, shadowMask) — zero black perimeter rings!
vec4 mbEvaluateField(
  vec2 wp,
  float elev,
  float slope,
  float camDist,
  float macroDens,
  float seed,
  out float outInterior,
  out vec2 relief,
  float bakedBase,
  float bakedBaseShadow
) {
  float excl = mbExclusionMask(wp);
  float elevOk = smoothstep(0.75, 2.0, elev) * (1.0 - 0.28 * smoothstep(48.0, 82.0, elev));
  float slopeOk = 1.0 - smoothstep(0.34, 0.52, slope);
  float siteMask = (1.0 - excl) * elevOk * slopeOk;
  relief = vec2(0.0);
  if (siteMask <= 0.002) {
    outInterior = 0.0;
    return vec4(0.0, 0.0, 0.0, 1.0);
  }

  vec3 s = mbSampleFieldRaw(wp, seed, camDist, bakedBase, relief);
  float thresh = mix(0.51, 0.40, clamp(macroDens, 0.0, 1.0));
  float edgeW = mix(0.042, 0.075, smoothstep(160.0, 420.0, camDist));
  float bushMask = smoothstep(thresh - edgeW, thresh + edgeW, s.x) * siteMask;
  float interior = clamp((s.x - (thresh - 0.02)) / 0.22, 0.0, 1.0);
  outInterior = interior;

  // One-sided live sun-direction cast shadow strictly on bare earth beside thickets
  float shMask = 1.0;
  if (bushMask < 0.40 && camDist < 380.0) {
    vec2 sDir = uEnhSunDir.xz;
    float sLen = length(sDir);
    if (sLen > 1e-4) {
      vec2 unusedRelief;
      vec3 shS = mbSampleFieldRaw(wp + (sDir / sLen) * 1.15, seed, camDist, bakedBaseShadow, unusedRelief);
      float shCov = smoothstep(thresh - 0.05, thresh + 0.06, shS.x) * siteMask;
      float shFade = 1.0 - smoothstep(260.0, 380.0, camDist);
      shMask = 1.0 - shCov * 0.42 * shFade * (1.0-smoothstep(0.0,0.4,bushMask));
    }
  }

  return vec4(bushMask, s.y, s.z, clamp(shMask, 0.56, 1.0));
}

// Calibrated linear PBR Mediterranean maquis foliage (sunlit sage perimeter, dark crevices ONLY inside!)
vec3 mbFolCol(float lobeHeight, float interiorMask, float speciesId) {
  vec3 edgeSage = vec3(0.168, 0.188, 0.145);   // silvery-sage outer margin matched to Iasos photo
  vec3 domeOlive = vec3(0.150, 0.176, 0.128);  // desaturated olive-grey crown domes
  vec3 crevDark = vec3(0.056, 0.068, 0.050);   // dark crevices ONLY inside deep interior folds
  // Mix crevices strictly using interiorMask so outer edges stay crisp & silvery-sage
  float fold = smoothstep(0.18, 0.72, lobeHeight);
  vec3 innerCol = mix(crevDark, domeOlive, fold);
  vec3 base = mix(edgeSage, innerCol, smoothstep(0.15, 0.65, interiorMask));
  vec3 tint = speciesId < 0.36
    ? vec3(1.04, 1.04, 0.99)
    : (speciesId < 0.74 ? vec3(0.86, 0.97, 0.90) : vec3(1.08, 1.02, 0.86));
  return base * tint;
}
`;
