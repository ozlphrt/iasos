import * as THREE from 'three';
import { ROUTES } from '../data/siteData.ts';
import {
  BUILDABLE_ZONES,
  DEFAULT_PROCEDURAL_RULES,
  distancePointToSegment,
  getSeededHousePlacements,
  PENINSULA_WALL_SEGMENTS,
  signedDistanceToMonuments,
} from './cityBlockouts.ts';
import { domainWarpedFbm2D, fbmNoise2D, ridgedMultifractal2D } from './seededNoise.ts';
import {
  sampleTerrainHeight,
  TERRAIN_MAX_X,
  TERRAIN_MAX_Z,
  TERRAIN_MIN_X,
  TERRAIN_MIN_Z,
} from './terrain.ts';

/**
 * Deterministic multiscale Mediterranean terrain distribution & topographic clearance masks.
 * Computes slope, erosion curvature (convex bedrock ribs vs concave scree gullies),
 * archaeological/street/building clearances, rocky path shoulders, and organic non-periodic
 * masks for limestone scree, exposed calcareous earth/gravel, and low Mediterranean scrub.
 *
 * All GPU baking happens ONCE at init via `buildTerrainTopoClearanceTexture()` (cached singleton)
 * feeding `maquisFieldBake.ts` so runtime fragment shading needs only a single bilinear lookup.
 */

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

interface RouteSegBBox {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  halfW: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

const ROUTE_SEGS: RouteSegBBox[] = ROUTES.flatMap((r) => {
  const halfW = r.widthMeters * 0.5;
  const pad = halfW + 7.0;
  const out: RouteSegBBox[] = [];
  for (let i = 1; i < r.points.length; i++) {
    const a = r.points[i - 1];
    const b = r.points[i];
    out.push({
      ax: a.x,
      az: a.z,
      bx: b.x,
      bz: b.z,
      halfW,
      minX: Math.min(a.x, b.x) - pad,
      maxX: Math.max(a.x, b.x) + pad,
      minZ: Math.min(a.z, b.z) - pad,
      maxZ: Math.max(a.z, b.z) + pad,
    });
  }
  return out;
});

function routeSignedDistanceFast(wx: number, wz: number): number {
  let minD = 9999;
  for (let i = 0; i < ROUTE_SEGS.length; i++) {
    const s = ROUTE_SEGS[i];
    if (wx < s.minX || wx > s.maxX || wz < s.minZ || wz > s.maxZ) continue;
    const d = distancePointToSegment(wx, wz, s.ax, s.az, s.bx, s.bz) - s.halfW;
    if (d < minD) minD = d;
  }
  return minD;
}

const WALL_SEGS: RouteSegBBox[] = PENINSULA_WALL_SEGMENTS.map((s) => {
  const pad = 5.0;
  return {
    ax: s.x1,
    az: s.z1,
    bx: s.x2,
    bz: s.z2,
    halfW: 0,
    minX: Math.min(s.x1, s.x2) - pad,
    maxX: Math.max(s.x1, s.x2) + pad,
    minZ: Math.min(s.z1, s.z2) - pad,
    maxZ: Math.max(s.z1, s.z2) + pad,
  };
});

function wallDistFast(wx: number, wz: number): number {
  let minD = 9999;
  for (let i = 0; i < WALL_SEGS.length; i++) {
    const s = WALL_SEGS[i];
    if (wx < s.minX || wx > s.maxX || wz < s.minZ || wz > s.maxZ) continue;
    const d = distancePointToSegment(wx, wz, s.ax, s.az, s.bx, s.bz);
    if (d < minD) minD = d;
  }
  return minD;
}

function rectSignedDist(
  x: number,
  z: number,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number
): number {
  const dx = Math.max(minX - x, 0, x - maxX);
  const dz = Math.max(minZ - z, 0, z - maxZ);
  if (dx > 0 || dz > 0) return Math.hypot(dx, dz);
  return -Math.min(x - minX, maxX - x, z - minZ, maxZ - z);
}

/**
 * Returns 0.0 inside streets, paved plazas, monuments, buildings, aqueduct & harbours,
 * ramping smoothly to 1.0 across 2–4 m into open natural hillside/landscape.
 */
export function isTerrainCleared(wx: number, wz: number): number {
  const dMon = signedDistanceToMonuments(wx, wz);
  const cMon = smoothstep(-0.2, 0.9, dMon);
  if (cMon <= 0.001) return 0;

  // Aqueduct north fragment & harbour quay aprons/warehouses
  const dAq = rectSignedDist(wx, wz, -84, -72, -317, -279);
  const dWH = rectSignedDist(wx, wz, -82, -47, 72, 152);
  const dEH = rectSignedDist(wx, wz, 374, 396, -6, 56);
  const cInfra = smoothstep(0.0, 1.2, Math.min(dAq, dWH, dEH));
  if (cInfra <= 0.001) return 0;

  // Domestic terrace house quarters: keep inner yards calm (soft 0.25 residual for subtle dirt/gravel)
  let cBuild = 1.0;
  for (let i = 0; i < BUILDABLE_ZONES.length; i++) {
    const r = BUILDABLE_ZONES[i];
    const d = rectSignedDist(wx, wz, r.minX, r.maxX, r.minZ, r.maxZ);
    const f = 0.22 + 0.78 * smoothstep(-2.0, 5.0, d);
    if (f < cBuild) cBuild = f;
  }

  // Streets & routes (deck cleared, tight shoulder edge)
  const dRoute = routeSignedDistanceFast(wx, wz);
  const cRoute = smoothstep(0.0, 0.8, dRoute);
  if (cRoute <= 0.001) return 0;

  // City fortification walls core only — allow undisturbed grass/scrub right up to both wall faces
  const dWall = wallDistFast(wx, wz);
  const cWall = smoothstep(0.65, 1.15, dWall);

  return Math.min(cMon, cInfra, cBuild, cRoute, cWall);
}

/**
 * Limestone talus/rubble & hardy weed fringe hugging exterior monument and city walls.
 */
export function wallFootFactor(wx: number, wz: number): number {
  const dMon = signedDistanceToMonuments(wx, wz);
  const dWall = wallDistFast(wx, wz) - 0.95;
  const dWhs = rectSignedDist(wx, wz, -54.5, -45.5, 125.2, 146.8);
  const d = Math.min(dMon, dWall, dWhs);
  if (d < -0.25 || d > 4.2) return 0;
  return smoothstep(-0.25, 0.25, d) * (1 - smoothstep(0.9, 3.8, d));
}

/**
 * Rocky limestone shoulder intensity [0..1] hugging unpaved hillside paths & edges.
 */
export function routeShoulderFactor(wx: number, wz: number): number {
  const dRoute = routeSignedDistanceFast(wx, wz);
  if (dRoute > 6.5 || dRoute < -0.5) return 0;
  return smoothstep(0.0, 1.3, dRoute) * (1 - smoothstep(2.0, 6.0, dRoute));
}

/**
 * Topographic erosion curvature in [0..1]:
 *   < 0.46 = convex exposed bedrock crest/spur
 *   ~ 0.50 = planar hillside
 *   > 0.54 = concave downslope gully/talus wash
 */
export function sampleErosionCurvature(wx: number, wz: number, radius = 4.5): number {
  const hC = sampleTerrainHeight(wx, wz);
  const avg =
    (sampleTerrainHeight(wx + radius, wz) +
      sampleTerrainHeight(wx - radius, wz) +
      sampleTerrainHeight(wx, wz + radius) +
      sampleTerrainHeight(wx, wz - radius)) *
    0.25;
  return clamp01(0.5 + (avg - hC) * 0.48);
}

export interface TerrainDistributionSample {
  scrub: number;
  scree: number;
  gravelEarth: number;
  siteClear: number;
  erosion: number;
  pathShoulder: number;
}

/**
 * Pure deterministic CPU evaluator matching the baked GPU world-space distribution field.
 * Used by `groundDetail.ts` for sparse 20–60 cm angular stones & silhouette shrubs and by tests.
 */
export function evalTerrainDistributionAt(
  wx: number,
  wz: number,
  elev: number,
  slope: number,
  seed = 1500
): TerrainDistributionSample {
  const siteClear = isTerrainCleared(wx, wz);
  const pathShoulder = routeShoulderFactor(wx, wz);
  const wallFoot = wallFootFactor(wx, wz);
  const erosion = sampleErosionCurvature(wx, wz, 4.5);

  // Non-periodic multi-scale warped noise (zero camo bands, zero circular clusters)
  const macro = domainWarpedFbm2D(wx * 0.013, wz * 0.013, seed + 307, 3, 0.52, 0.24);
  const meso = fbmNoise2D(wx * 0.048 + macro * 1.9, wz * 0.048 - macro * 1.4, seed + 601, 2, 0.55);
  const ridge = ridgedMultifractal2D(wx * 0.026 + 3.7, wz * 0.026 - 5.1, seed + 811, 2);

  // Unlock coastal plains (1.0–4.0 m) while keeping narrow beaches (< 0.75 m) cleanly clear
  const elevOkScrub = smoothstep(0.75, 2.0, elev) * (1 - 0.28 * smoothstep(48, 82, elev));
  const elevOkScree = smoothstep(1.1, 2.8, elev);
  const slopeOkScrub = 1 - smoothstep(0.28, 0.46, slope);

  // Irregular organic fallow/cultivated clearings on flat coastal plains (prevents uniform green carpets)
  const clearingNoise = domainWarpedFbm2D(wx * 0.0085, wz * 0.0085, seed + 1217, 2, 0.5, 0.22);
  const clearing =
    smoothstep(0.62, 0.84, clearingNoise) *
    (1 - smoothstep(0.05, 0.14, slope)) *
    smoothstep(1.2, 3.0, elev) *
    (1 - smoothstep(10.0, 20.0, elev));

  // Scrub: natural irregular phrygana/maquis patches avoiding bedrock ribs, steep cliffs, clearings & cleared sites
  const gullyBonus = smoothstep(0.49, 0.62, erosion) * 0.14;
  const scrubRaw = macro * 0.48 + meso * 0.36 + gullyBonus + wallFoot * 0.16 - (ridge - 0.5) * 0.20;
  const scrub = clamp01(smoothstep(0.40, 0.64, scrubRaw) * elevOkScrub * slopeOkScrub * siteClear * (1 - clearing * 0.75));

  // Scree: limestone cobble & talus accumulation on slopes, ridges, gullies, lowland rubble patches & wall footings
  const slopeScree = smoothstep(0.032, 0.20, slope) * 0.72;
  const convexRib = (1 - smoothstep(0.36, 0.52, erosion)) * 0.32 * smoothstep(2.5, 8.0, elev);
  const concaveWash = smoothstep(0.51, 0.66, erosion) * 0.48 * smoothstep(0.02, 0.16, slope + 0.03);
  const patchBreakup = smoothstep(0.30, 0.74, meso * 0.58 + ridge * 0.42);
  const lowlandScree = smoothstep(2.2, 4.0, elev) * 0.16 * patchBreakup;
  const scree = clamp01(
    Math.max(
      (slopeScree + convexRib + concaveWash) * (0.45 + 0.75 * patchBreakup) + lowlandScree,
      pathShoulder * (0.55 + 0.45 * meso),
      wallFoot * 0.42
    ) *
      elevOkScree *
      (0.28 + 0.72 * siteClear)
  );

  // Exposed dusty calcareous earth & 2–5 cm fine gravel vs dry grass
  const gravelEarth = clamp01(
    smoothstep(0.30, 0.72, (1 - macro) * 0.45 + meso * 0.35 + (1 - scrub) * 0.30 + pathShoulder * 0.35 + wallFoot * 0.42) *
      elevOkScree
  );

  return { scrub, scree, gravelEarth, siteClear, erosion, pathShoulder };
}

let cachedTopoTex: THREE.DataTexture | null = null;
let cachedTopoSize = 0;
let cachedWallFootTex: THREE.DataTexture | null = null;
let cachedWallFootSize = 0;

/**
 * Cached single-init DataTexture encoding static topography & archaeological clearance over the near terrain:
 *   R = siteClear (0 = monument/street/building/harbour, 1 = open landscape)
 *   G = slope (clamp((1 - n.y) * 2.0, 0, 1))
 *   B = erosionCurvature (0..1, <0.5 convex bedrock ridge, >0.5 concave scree wash)
 *   A = pathShoulder (0..1 rocky margins along paths)
 */
export function buildTerrainTopoClearanceTexture(size = 512): THREE.DataTexture {
  if (cachedTopoTex && cachedTopoSize === size) return cachedTopoTex;

  const total = size * size;
  const hGrid = new Float32Array(total);
  const data = new Uint8Array(total * 4);
  const spanX = TERRAIN_MAX_X - TERRAIN_MIN_X;
  const spanZ = TERRAIN_MAX_Z - TERRAIN_MIN_Z;
  const dx = spanX / size;
  const dz = spanZ / size;

  // Single-pass height sampling (9× faster than per-texel normal + curvature queries)
  for (let iy = 0; iy < size; iy++) {
    const wz = TERRAIN_MIN_Z + ((iy + 0.5) / size) * spanZ;
    const row = iy * size;
    for (let ix = 0; ix < size; ix++) {
      const wx = TERRAIN_MIN_X + ((ix + 0.5) / size) * spanX;
      hGrid[row + ix] = sampleTerrainHeight(wx, wz);
    }
  }

  for (let iy = 0; iy < size; iy++) {
    const wz = TERRAIN_MIN_Z + ((iy + 0.5) / size) * spanZ;
    const ym = iy > 0 ? iy - 1 : 0;
    const yp = iy < size - 1 ? iy + 1 : size - 1;
    const row = iy * size;
    for (let ix = 0; ix < size; ix++) {
      const wx = TERRAIN_MIN_X + ((ix + 0.5) / size) * spanX;
      const xm = ix > 0 ? ix - 1 : 0;
      const xp = ix < size - 1 ? ix + 1 : size - 1;

      const hC = hGrid[row + ix];
      const hL = hGrid[row + xm];
      const hR = hGrid[row + xp];
      const hD = hGrid[ym * size + ix];
      const hU = hGrid[yp * size + ix];

      const gx = (hR - hL) / (dx * (xp - xm));
      const gz = (hU - hD) / (dz * (yp - ym));
      const ny = 1 / Math.sqrt(gx * gx + 1 + gz * gz);
      const slopeEnc = clamp01((1 - ny) * 2.0);
      const avg = (hL + hR + hD + hU) * 0.25;
      const erosion = clamp01(0.5 + (avg - hC) * 0.48);

      const clear = isTerrainCleared(wx, wz);
      const shoulder = Math.max(routeShoulderFactor(wx, wz), wallFootFactor(wx, wz) * 0.85);

      const idx = (row + ix) * 4;
      data[idx] = Math.round(clear * 255);
      data[idx + 1] = Math.round(slopeEnc * 255);
      data[idx + 2] = Math.round(erosion * 255);
      data[idx + 3] = Math.round(shoulder * 255);
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.flipY = false;
  tex.needsUpdate = true;

  cachedTopoTex = tex;
  cachedTopoSize = size;
  return tex;
}

/**
 * Cached single-init RGBA DataTexture (R channel used) encoding undisturbed wall/building-base
 * verge intensity [0..1] within ~0..3.8 m outside ALL city walls, ALL monuments, harbour
 * warehouse, and ALL seeded terrace houses — strictly zeroed on paved road decks.
 */
export function buildWallFootMaskTexture(size = 1024): THREE.DataTexture {
  if (cachedWallFootTex && cachedWallFootSize === size) return cachedWallFootTex;

  const total = size * size;
  const data = new Uint8Array(total * 4);
  const spanX = TERRAIN_MAX_X - TERRAIN_MIN_X;
  const spanZ = TERRAIN_MAX_Z - TERRAIN_MIN_Z;
  const houses = getSeededHousePlacements(DEFAULT_PROCEDURAL_RULES);
  const houseBoxes = houses.map((h) => {
    const hw = h.sizeX * 0.5;
    const hd = h.sizeZ * 0.5;
    return {
      cx: h.x,
      cz: h.z,
      hw,
      hd,
      cos: Math.cos(-h.rotationY),
      sin: Math.sin(-h.rotationY),
      minX: h.x - hw - 4.2,
      maxX: h.x + hw + 4.2,
      minZ: h.z - hd - 4.2,
      maxZ: h.z + hd + 4.2,
    };
  });

  for (let iy = 0; iy < size; iy++) {
    const wz = TERRAIN_MIN_Z + ((iy + 0.5) / size) * spanZ;
    const row = iy * size;
    for (let ix = 0; ix < size; ix++) {
      const wx = TERRAIN_MIN_X + ((ix + 0.5) / size) * spanX;
      let wf = wallFootFactor(wx, wz);
      let shadeBias = 0;

      // Include all seeded residential house exteriors + north-side moss/shade bias
      if (wf < 0.99) {
        for (let hi = 0; hi < houseBoxes.length; hi++) {
          const b = houseBoxes[hi];
          if (wx < b.minX || wx > b.maxX || wz < b.minZ || wz > b.maxZ) continue;
          const dx = wx - b.cx;
          const dz = wz - b.cz;
          const lx = dx * b.cos - dz * b.sin;
          const lz = dx * b.sin + dz * b.cos;
          const d = rectSignedDist(lx, lz, -b.hw, b.hw, -b.hd, b.hd);
          if (d >= -0.25 && d <= 3.6) {
            const hf = smoothstep(-0.25, 0.25, d) * (1 - smoothstep(0.7, 3.3, d));
            if (hf > wf) {
              wf = hf;
              // North/sheltered side (lz < 0) receives stronger damp moss bias in G channel
              shadeBias = Math.max(shadeBias, clamp01(0.35 + (lz < 0 ? 0.55 : 0.0)));
            }
          }
        }
      }

      if (wf > 0.005) {
        const dRoute = routeSignedDistanceFast(wx, wz);
        const routeMask = smoothstep(-0.1, 0.55, dRoute);
        wf *= routeMask;
        // Deterministic sheltered north/damp bias sampled from terrain elevation gradient
        if (shadeBias < 0.01) {
          const hN = sampleTerrainHeight(wx, wz - 2.0);
          const hS = sampleTerrainHeight(wx, wz + 2.0);
          shadeBias = clamp01(0.42 + (hS - hN) * 0.25);
        }
        shadeBias *= routeMask;
      }

      const idx = (row + ix) * 4;
      data[idx] = Math.round(clamp01(wf) * 255);
      data[idx + 1] = Math.round(clamp01(shadeBias * wf) * 255);
      data[idx + 2] = 0;
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.flipY = false;
  tex.needsUpdate = true;

  cachedWallFootTex = tex;
  cachedWallFootSize = size;
  return tex;
}

export function disposeTerrainTopoClearanceTexture(): void {
  if (cachedTopoTex) {
    cachedTopoTex.dispose();
    cachedTopoTex = null;
    cachedTopoSize = 0;
  }
  if (cachedWallFootTex) {
    cachedWallFootTex.dispose();
    cachedWallFootTex = null;
    cachedWallFootSize = 0;
  }
}
