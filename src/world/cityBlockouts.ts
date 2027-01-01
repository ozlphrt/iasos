import { ROUTES } from '../data/siteData.ts';
import { invRotatePointAround, VILLA_ROT_Y, worldToCivicLocal } from './civicTransform.ts';
import { createSeededRandom } from './coordinates.ts';
import { domainWarpedFbm2D } from './seededNoise.ts';
import { sampleTerrainHeight, SEA_LEVEL_Y } from './terrain.ts';

/**
 * Deterministic, zone-constrained domestic infill & coastal fortification circuit
 * aligned to the OpenStreetMap Bing-satellite peninsula shoreline (ODbL),
 * Copernicus GLO-30 topography (E16), and official archaeological maps (E03 Fig. 1, E10).
 */

export interface RectZone {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export const BUILDABLE_ZONES: RectZone[] = [
  // E10 #14–15: SE settlement terraces east of Acropolis & south of Theatre
  { id: 'zone-se-terraces', minX: 235, maxX: 356, minZ: 195, maxZ: 385 },
  // E10 #18: South hillside settlement quarter above House of the Mosaics
  { id: 'zone-south-quarter', minX: 96, maxX: 275, minZ: 368, maxZ: 492 },
  // Gentle eastern civic terrace between rotated Agora/Tripartite Building & Theatre / East Gate
  { id: 'zone-east-terrace', minX: 108, maxX: 162, minZ: 48, maxZ: 120 },
];

export const EXCLUSION_ZONES: RectZone[] = [
  { id: 'excl-agora', minX: -26, maxX: 108, minZ: -86, maxZ: 58 },
  { id: 'excl-south-agora', minX: -24, maxX: 44, minZ: 38, maxZ: 108 },
  { id: 'excl-theatre', minX: 164, maxX: 240, minZ: 114, maxZ: 186 },
  { id: 'excl-mosaics-house', minX: 186, maxX: 228, minZ: 496, maxZ: 552 },
  { id: 'excl-demeter', minX: 154, maxX: 176, minZ: 566, maxZ: 586 },
  { id: 'excl-acropolis', minX: 70, maxX: 205, minZ: 235, maxZ: 350 },
  { id: 'excl-east-approach', minX: 28, maxX: 300, minZ: -4, maxZ: 46 },
  { id: 'excl-se-terrace-street', minX: 195, maxX: 255, minZ: 185, maxZ: 360 },
  { id: 'excl-theatre-ascent', minX: 210, maxX: 295, minZ: 36, maxZ: 148 },
];

function signedDistBox2D(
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
 * Exact rotated signed distance (meters) from world `(wx, wz)` to the Hillside Theatre
 * footprint (negative strictly inside cavea seating bowl, stairs, diazoma, parodoi,
 * orchestra, stage, or skene; positive outside outer masonry retaining wall).
 * Theatre group sits at `(201, 27, 150)` rotated `-45°` around Y; semi-elliptical cavea
 * reaches `r = 32.75 m` with `ellipseRatioZ = 1.20` (`rz = 39.30 m`).
 */
export function signedDistanceToTheatre(wx: number, wz: number): number {
  const tl = invRotatePointAround(wx, wz, 201, 150, -Math.PI * 0.25);
  const lx = tl.x - 201;
  const lz = tl.z - 150;

  let dCavea: number;
  if (lz >= -2.0) {
    const e = Math.hypot(lx / 35.0, Math.max(0, lz) / 42.0);
    dCavea = (e - 1.0) * 35.0;
  } else {
    const clampedX = Math.max(-35.0, Math.min(35.0, lx));
    dCavea = Math.hypot(lx - clampedX, -2.0 - lz);
  }
  const dSkene = signedDistBox2D(lx, lz, -19.5, 19.5, -18.5, 8.0);
  const dParodos = signedDistBox2D(lx, lz, -35.5, 35.5, -4.5, 6.0);
  return Math.min(dCavea, dSkene, dParodos);
}

/**
 * Returns `true` when `(wx, wz)` falls inside the narrow unobstructed viewing apron
 * directly in front of the Theatre's east-facing exterior skene wall decal (R4).
 */
function inTheatreSkeneDecalApron(wx: number, wz: number): boolean {
  const tl = invRotatePointAround(wx, wz, 201, 150, -Math.PI * 0.25);
  const lx = tl.x - 201;
  const lz = tl.z - 150;
  return Math.abs(lx) <= 15.5 && lz >= -36.0 && lz <= -13.0;
}

/**
 * Deterministically pushes a candidate point radially outward from the Hillside Theatre
 * center `(201, 150)` until `signedDistanceToTheatre >= targetClear`. Returns `null` if
 * it cannot clear within a reasonable hillside search radius.
 */
function relocateOutsideTheatre(
  wx: number,
  wz: number,
  targetClear: number
): { x: number; z: number } | null {
  let dx = wx - 201;
  let dz = wz - 150;
  const len = Math.hypot(dx, dz);
  if (len < 1e-4) {
    dx = 1;
    dz = 0;
  } else {
    dx /= len;
    dz /= len;
  }
  let px = wx;
  let pz = wz;
  for (let step = 0; step < 42; step++) {
    px += dx * 1.5;
    pz += dz * 1.5;
    if (signedDistanceToTheatre(px, pz) >= targetClear && !inTheatreSkeneDecalApron(px, pz)) {
      return { x: px, z: pz };
    }
  }
  return null;
}

/**
 * Signed distance (meters) from a world-space point to the nearest tight monumental
 * building footprint (negative inside, 0 on exterior wall, positive outside).
 * Accounts for the rotated civic core transform so vegetation & stones naturally
 * thin out near real walls instead of leaving giant sterile rectangular halos.
 */
export function signedDistanceToMonuments(wx: number, wz: number): number {
  const cl = worldToCivicLocal(wx, wz);
  const dAgora = signedDistBox2D(cl.x, cl.z, -20.2, 56.4, -80.5, 28.0);
  const dPropylon = signedDistBox2D(cl.x, cl.z, 11.5, 24.5, -86.5, -79.8);
  const dNorthCauseway = signedDistBox2D(cl.x, cl.z, 13.6, 22.4, -112.0, -80.0);
  const dTripartite = signedDistBox2D(cl.x, cl.z, 61.5, 76.0, 2.5, 27.5);
  const dBoul = signedDistBox2D(cl.x, cl.z, -12.9, 12.9, 27.8, 46.6);
  const dSouthAgora = signedDistBox2D(cl.x, cl.z, 16.0, 38.0, 39.0, 89.0);
  const dTheatre = signedDistanceToTheatre(wx, wz);
  const vl = invRotatePointAround(wx, wz, 207, 517, VILLA_ROT_Y);
  const dVilla = signedDistBox2D(vl.x - 207, vl.z - 517, -10.3, 8.8, -11.5, 15.6);
  const dDemeter = signedDistBox2D(wx, wz, 155.8, 174.2, 568.3, 583.7);
  const dMausoleum = signedDistBox2D(wx, wz, -132.2, -91.8, -285.2, -236.8);
  const il = invRotatePointAround(wx, wz, 18, -142, -Math.PI * 0.22);
  const dIsthmusGate = signedDistBox2D(il.x - 18, il.z + 142, -13.8, 13.8, -13.8, 13.8);
  const dBakdakhin = signedDistBox2D(wx, wz, 302.5, 312.1, -830.0, -814.0);
  const dZeus = signedDistBox2D(wx, wz, 266.0, 286.0, 10.8, 25.2);
  return Math.min(
    dAgora,
    dPropylon,
    dNorthCauseway,
    dTripartite,
    dBoul,
    dSouthAgora,
    dTheatre,
    dVilla,
    dDemeter,
    dMausoleum,
    dIsthmusGate,
    dBakdakhin,
    dZeus
  );
}

/**
 * Signed distance (meters) from a world-space point to the nearest paved road/route edge
 * (negative = on the road deck, positive = meters outside the road edge).
 */
export function minDistanceToRoutes(wx: number, wz: number): number {
  let minD = Infinity;
  for (const route of ROUTES) {
    const halfW = route.widthMeters * 0.5;
    for (let i = 1; i < route.points.length; i++) {
      const a = route.points[i - 1];
      const b = route.points[i];
      const d = distancePointToSegment(wx, wz, a.x, a.z, b.x, b.z) - halfW;
      if (d < minD) minD = d;
    }
  }
  return minD;
}

function monSmoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export interface WallSegmentSpec {
  id: string;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  height: number;
}

/**
 * Peninsula fortification circuit following the true OSM satellite rim (~15–25 m inland).
 * Leaves clear 18 m opening at East Gate (x=286, z=11..29) and North Arrival axis.
 */
export const PENINSULA_WALL_SEGMENTS: WallSegmentSpec[] = [
  // North curtain (leaves clear 16 m arrival axis at x=10..26, z=-104)
  { id: 'w-n0', x1: -48, z1: -94, x2: -16, z2: -101, height: 4.4 },
  { id: 'w-n1', x1: -16, z1: -101, x2: 10, z2: -104, height: 4.4 },
  { id: 'w-n2', x1: 26, z1: -104, x2: 86, z2: -101, height: 4.4 },
  { id: 'w-n3', x1: 86, z1: -101, x2: 154, z2: -96, height: 4.4 },
  { id: 'w-n4', x1: 154, z1: -96, x2: 222, z2: -88, height: 4.3 },
  { id: 'w-n5', x1: 222, z1: -88, x2: 282, z2: -72, height: 4.2 },
  { id: 'w-n6', x1: 282, z1: -72, x2: 324, z2: -55, height: 4.2 },
  { id: 'w-e0a', x1: 324, z1: -55, x2: 306, z2: -22, height: 4.2 },
  { id: 'w-e0b', x1: 306, z1: -22, x2: 286, z2: 11, height: 4.2 },
  // East Gate opening at x=286, z=11..29 — East rocky cliff contour
  { id: 'w-e1a', x1: 286, z1: 29, x2: 334, z2: 54, height: 4.2 },
  { id: 'w-e1b', x1: 334, z1: 54, x2: 370, z2: 96, height: 4.2 },
  { id: 'w-e2', x1: 370, z1: 96, x2: 392, z2: 152, height: 4.1 },
  { id: 'w-e3', x1: 392, z1: 152, x2: 394, z2: 220, height: 4.0 },
  { id: 'w-e4', x1: 394, z1: 220, x2: 384, z2: 292, height: 4.0 },
  { id: 'w-e5', x1: 384, z1: 292, x2: 368, z2: 360, height: 4.0 },
  { id: 'w-e6', x1: 368, z1: 360, x2: 340, z2: 424, height: 3.9 },
  { id: 'w-e7', x1: 340, z1: 424, x2: 306, z2: 482, height: 3.8 },
  { id: 'w-e8', x1: 306, z1: 482, x2: 280, z2: 544, height: 3.8 },
  { id: 'w-e9', x1: 280, z1: 544, x2: 254, z2: 608, height: 3.8 },
  // Rounded southern cape contour
  { id: 'w-s0', x1: 254, z1: 608, x2: 228, z2: 636, height: 3.8 },
  { id: 'w-s1', x1: 228, z1: 636, x2: 194, z2: 650, height: 3.8 },
  { id: 'w-s2', x1: 194, z1: 650, x2: 164, z2: 648, height: 3.8 },
  { id: 'w-s3', x1: 164, z1: 648, x2: 138, z2: 630, height: 3.8 },
  { id: 'w-s4', x1: 138, z1: 630, x2: 118, z2: 602, height: 3.8 },
  // West coastal cliff contour
  { id: 'w-w0', x1: 118, z1: 602, x2: 112, z2: 554, height: 4.0 },
  { id: 'w-w1', x1: 112, z1: 554, x2: 98, z2: 506, height: 4.0 },
  { id: 'w-w2', x1: 98, z1: 506, x2: 72, z2: 456, height: 4.0 },
  { id: 'w-w3', x1: 72, z1: 456, x2: 44, z2: 406, height: 4.0 },
  { id: 'w-w4', x1: 44, z1: 406, x2: 18, z2: 356, height: 4.0 },
  { id: 'w-w5', x1: 18, z1: 356, x2: -4, z2: 296, height: 3.9 },
  { id: 'w-w6', x1: -4, z1: 296, x2: -24, z2: 234, height: 3.9 },
  { id: 'w-w7', x1: -24, z1: 234, x2: -38, z2: 168, height: 3.8 },
  { id: 'w-w8', x1: -38, z1: 168, x2: -42, z2: 96, height: 3.8 },
  { id: 'w-w9', x1: -42, z1: 96, x2: -46, z2: 24, height: 3.9 },
  { id: 'w-w10', x1: -46, z1: 24, x2: -49, z2: -36, height: 4.0 },
  { id: 'w-w11', x1: -49, z1: -36, x2: -48, z2: -94, height: 4.0 },
];

export function distancePointToSegment(
  px: number,
  pz: number,
  x1: number,
  z1: number,
  x2: number,
  z2: number
): number {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) return Math.hypot(px - x1, pz - z1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (pz - z1) * dz) / lenSq));
  return Math.hypot(px - (x1 + t * dx), pz - (z1 + t * dz));
}

export function minDistanceToCityWalls(px: number, pz: number): number {
  let minD = Infinity;
  for (const seg of PENINSULA_WALL_SEGMENTS) {
    const d = distancePointToSegment(px, pz, seg.x1, seg.z1, seg.x2, seg.z2);
    if (d < minD) minD = d;
  }
  return minD;
}

export interface HousePlacement {
  id: string;
  zoneId: string;
  x: number;
  y: number;
  minCornerY: number;
  maxCornerY: number;
  z: number;
  sizeX: number;
  sizeZ: number;
  wallHeight: number;
  roofHeight: number;
  twoStorey: boolean;
  rotationY: number;
  ridgeTurn: 0 | 1;
  hasAnnex: boolean;
  annexOffsetSign: -1 | 1;
  paletteIndex: 0 | 1;
  generatorKind: 'east_contour_terrace' | 'south_orthogonal';
}

export function overlapsRect(
  axMin: number,
  axMax: number,
  azMin: number,
  azMax: number,
  r: RectZone
): boolean {
  return axMin < r.maxX && axMax > r.minX && azMin < r.maxZ && azMax > r.minZ;
}

export interface ProceduralRules {
  seed: number;
  houseSpacingM: number;
  houseScale: number;
  variation: number;
  vegetationDensity: number;
  rockDensity: number;
}

export const DEFAULT_PROCEDURAL_RULES: ProceduralRules = {
  seed: 1500,
  houseSpacingM: 14.0,
  houseScale: 1.0,
  variation: 2.2,
  vegetationDensity: 3.05,
  rockDensity: 4.05,
};

export function normalizeProceduralRules(
  input?: number | Partial<ProceduralRules>,
  defaultSeed = DEFAULT_PROCEDURAL_RULES.seed
): ProceduralRules {
  if (typeof input === 'number') {
    return { ...DEFAULT_PROCEDURAL_RULES, seed: Math.round(input) };
  }
  const r = input ?? {};
  return {
    seed: Number.isFinite(r.seed) ? Math.round(r.seed!) : defaultSeed,
    houseSpacingM: Math.max(10.5, Math.min(54.0, r.houseSpacingM ?? DEFAULT_PROCEDURAL_RULES.houseSpacingM)),
    houseScale: Math.max(0.8, Math.min(3.54, r.houseScale ?? DEFAULT_PROCEDURAL_RULES.houseScale)),
    variation: Math.max(0, Math.min(4.5, r.variation ?? DEFAULT_PROCEDURAL_RULES.variation)),
    vegetationDensity: Math.max(0.35, Math.min(4.5, r.vegetationDensity ?? DEFAULT_PROCEDURAL_RULES.vegetationDensity)),
    rockDensity: Math.max(0, Math.min(4.5, r.rockDensity ?? DEFAULT_PROCEDURAL_RULES.rockDensity)),
  };
}

function rulesCacheKey(r: ProceduralRules): string {
  return `${r.seed}|${r.houseSpacingM.toFixed(2)}|${r.houseScale.toFixed(2)}|${r.variation.toFixed(2)}|${r.vegetationDensity.toFixed(2)}|${r.rockDensity.toFixed(2)}`;
}

const houseCache = new Map<string, HousePlacement[]>();
const treeCache = new Map<string, TreePlacement[]>();
const clutterCache = new Map<string, ClutterPlacement[]>();
const cacheStats = { houseRebuilds: 0, treeRebuilds: 0, clutterRebuilds: 0 };

export function getProceduralCacheStats() {
  return { ...cacheStats };
}

const ACROPOLIS_RADIAL_X = 148;
const ACROPOLIS_RADIAL_Z = 284;

function wrapAngleRad(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function canPlaceHouse(
  px: number,
  pz: number,
  halfX: number,
  halfZ: number,
  rotationY: number,
  zone: RectZone
): boolean {
  // Strict unrotated AABB inside assigned zone (invariant tested by GEO-05)
  if (
    px - halfX < zone.minX ||
    px + halfX > zone.maxX ||
    pz - halfZ < zone.minZ ||
    pz + halfZ > zone.maxZ
  ) {
    return false;
  }
  const absCos = Math.abs(Math.cos(rotationY));
  const absSin = Math.abs(Math.sin(rotationY));
  const rotHalfX = absCos * halfX + absSin * halfZ;
  const rotHalfZ = absSin * halfX + absCos * halfZ;
  if (
    EXCLUSION_ZONES.some(
      (ex) =>
        overlapsRect(px - halfX, px + halfX, pz - halfZ, pz + halfZ, ex) ||
        overlapsRect(px - rotHalfX, px + rotHalfX, pz - rotHalfZ, pz + rotHalfZ, ex)
    )
  ) {
    return false;
  }
  if (minDistanceToCityWalls(px, pz) < Math.hypot(halfX, halfZ) + 4.5) {
    return false;
  }
  const cy = sampleTerrainHeight(px, pz);
  if (cy < SEA_LEVEL_Y + 2.5) return false;
  const c1 = sampleTerrainHeight(px - halfX, pz - halfZ);
  const c2 = sampleTerrainHeight(px + halfX, pz - halfZ);
  const c3 = sampleTerrainHeight(px - halfX, pz + halfZ);
  const c4 = sampleTerrainHeight(px + halfX, pz + halfZ);
  const minY = Math.min(cy, c1, c2, c3, c4);
  const maxY = Math.max(cy, c1, c2, c3, c4);
  // Avoid extreme cliffside drops that produce towering unnatural retaining plinths
  if (maxY - minY > 6.4) return false;
  return true;
}

function overlapsPlacedHouses(
  px: number,
  pz: number,
  sizeX: number,
  sizeZ: number,
  existing: HousePlacement[],
  laneGap: number
): boolean {
  const rNew = Math.hypot(sizeX * 0.5, sizeZ * 0.5);
  for (const h of existing) {
    const minDist = rNew + Math.hypot(h.sizeX * 0.5, h.sizeZ * 0.5) + laneGap;
    if (Math.hypot(px - h.x, pz - h.z) < minDist) {
      return true;
    }
  }
  return false;
}

function pickHouseFootprint(
  rand: () => number,
  sc: number,
  v: number
): { sizeX: number; sizeZ: number } {
  const blend = Math.min(1.15, Math.max(0.25, v));
  const roll = rand();
  let bx: number;
  let bz: number;
  if (roll < 0.25) {
    // Compact cottage
    bx = 5.6 + rand() * 1.4;
    bz = 4.9 + rand() * 1.1;
  } else if (roll < 0.58) {
    // Elongated terrace dwelling
    bx = 8.0 + rand() * 2.2;
    bz = 5.2 + rand() * 1.4;
  } else if (roll < 0.84) {
    // Courtyard dwelling
    bx = 7.4 + rand() * 2.0;
    bz = 6.6 + rand() * 1.8;
  } else {
    // Small workshop / outbuilding
    bx = 5.4 + rand() * 1.2;
    bz = 4.8 + rand() * 1.1;
  }
  const baseX = 7.2;
  const baseZ = 6.2;
  return {
    sizeX: (baseX + (bx - baseX) * blend) * sc,
    sizeZ: (baseZ + (bz - baseZ) * blend) * sc,
  };
}

function computeOrganicRadialAngle(
  px: number,
  pz: number,
  rand: () => number,
  v: number,
  style: 'terrace' | 'south'
): number {
  const radial = Math.atan2(pz - ACROPOLIS_RADIAL_Z, px - ACROPOLIS_RADIAL_X);
  const radialContour = radial + Math.PI * 0.5;
  const gx = sampleTerrainHeight(px + 2, pz) - sampleTerrainHeight(px - 2, pz);
  const gz = sampleTerrainHeight(px, pz + 2) - sampleTerrainHeight(px, pz - 2);
  let baseAngle = radialContour;
  if (Math.hypot(gx, gz) > 0.08) {
    const slopeContour = Math.atan2(gz, gx);
    const delta = wrapAngleRad(slopeContour - radialContour);
    baseAngle = radialContour + delta * 0.4;
  }
  const spread = Math.max(0.45, Math.min(2.0, v));
  const randomSweep =
    style === 'south'
      ? (rand() - 0.5) * 2.5 * spread
      : (rand() - 0.5) * 1.85 * spread;
  const wingChance = style === 'south' ? 0.4 : 0.35;
  const wingTurn = rand() < wingChance ? (rand() < 0.5 ? Math.PI * 0.5 : -Math.PI * 0.5) : 0;
  return wrapAngleRad(baseAngle + randomSweep + wingTurn);
}

function buildHouseRecord(
  id: string,
  zoneId: string,
  px: number,
  pz: number,
  sizeX: number,
  sizeZ: number,
  rotationY: number,
  generatorKind: 'east_contour_terrace' | 'south_orthogonal',
  rand: () => number,
  v: number
): HousePlacement {
  const halfX = sizeX / 2;
  const halfZ = sizeZ / 2;
  const c1 = sampleTerrainHeight(px - halfX, pz - halfZ);
  const c2 = sampleTerrainHeight(px + halfX, pz - halfZ);
  const c3 = sampleTerrainHeight(px - halfX, pz + halfZ);
  const c4 = sampleTerrainHeight(px + halfX, pz + halfZ);
  const y = sampleTerrainHeight(px, pz);
  const minCornerY = Math.min(y, c1, c2, c3, c4);
  const maxCornerY = Math.max(y, c1, c2, c3, c4);
  // Generic, unattested house form (confidence D): ~5/6 single storey (3.0-3.6 m), ~1/6 two storey
  const heightRoll = rand();
  const twoStorey = heightRoll > 5 / 6;
  const rawOneH = 3.0 + (heightRoll / (5 / 6)) * 0.6;
  const rawTwoH = 5.9 + ((heightRoll - 5 / 6) / (1 / 6)) * 0.7;
  const baseH = twoStorey ? 6.25 : 3.3;
  const rawH = twoStorey ? rawTwoH : rawOneH;
  const wallHeight = baseH + (rawH - baseH) * Math.min(1, v);
  return {
    id,
    zoneId,
    x: px,
    y,
    minCornerY,
    maxCornerY,
    z: pz,
    sizeX,
    sizeZ,
    wallHeight,
    roofHeight: 0.42 + rand() * 0.2 * Math.min(1.2, Math.max(0.25, v)),
    twoStorey,
    rotationY,
    ridgeTurn: rand() > 0.5 ? 1 : 0,
    hasAnnex: rand() > 0.42,
    annexOffsetSign: rand() > 0.5 ? 1 : -1,
    paletteIndex: rand() > 0.45 ? 0 : 1,
    generatorKind,
  };
}

/**
 * Organic scattered hamlet & hillside homestead generator for c. 150 CE Iasos:
 * replaces rigid Cartesian rows with seeded cluster nuclei, irregular noise-warped edges,
 * varied ancient house proportions, and randomly radial orientations fanning around the Acropolis.
 */
function generateOrganicScatteredHouses(
  zone: RectZone,
  generatorKind: 'east_contour_terrace' | 'south_orthogonal',
  rules: ProceduralRules,
  rand: () => number,
  counterRef: { value: number },
  existingAll: HousePlacement[]
): HousePlacement[] {
  const out: HousePlacement[] = [];
  const allPlaced: HousePlacement[] = [...existingAll];
  const v = rules.variation;
  const sc = rules.houseScale;
  const spacingFactor = rules.houseSpacingM / 14.0;
  const invSq = 1 / Math.max(0.25, spacingFactor * spacingFactor);

  const area = (zone.maxX - zone.minX) * (zone.maxZ - zone.minZ);
  const isSmallZone = zone.id === 'zone-east-terrace';
  const baseTarget = isSmallZone ? 8 : Math.round(area / 840);
  const target = isSmallZone
    ? Math.max(3, Math.min(14, Math.round(baseTarget * invSq)))
    : Math.max(4, Math.min(48, Math.round(baseTarget * invSq)));
  const clusterTarget = Math.max(2, Math.round(target * 0.68));

  const cx = (zone.minX + zone.maxX) * 0.5;
  const cz = (zone.minZ + zone.maxZ) * 0.5;
  const rx = (zone.maxX - zone.minX) * 0.5;
  const rz = (zone.maxZ - zone.minZ) * 0.5;

  // Seed 2–4 organic hamlet cluster nuclei inside the inner ~70% of the zone
  const nucleusCount = isSmallZone ? 2 : 3 + (rand() > 0.45 ? 1 : 0);
  const marginX = rx * 0.28;
  const marginZ = rz * 0.28;
  const nuclei: Array<{ x: number; z: number; radius: number }> = [];
  const minNucleusSep = Math.min(rx, rz) * 0.42;
  for (let attempt = 0; attempt < 80 && nuclei.length < nucleusCount; attempt++) {
    const nx = zone.minX + marginX + rand() * Math.max(1, zone.maxX - zone.minX - marginX * 2);
    const nz = zone.minZ + marginZ + rand() * Math.max(1, zone.maxZ - zone.minZ - marginZ * 2);
    if (sampleTerrainHeight(nx, nz) < SEA_LEVEL_Y + 2.5) continue;
    if (EXCLUSION_ZONES.some((ex) => overlapsRect(nx - 6, nx + 6, nz - 6, nz + 6, ex))) continue;
    if (nuclei.some((n) => Math.hypot(nx - n.x, nz - n.z) < minNucleusSep)) continue;
    nuclei.push({
      x: nx,
      z: nz,
      radius: (isSmallZone ? 16 : 26) + rand() * (isSmallZone ? 10 : 18),
    });
  }
  if (nuclei.length === 0) {
    nuclei.push({ x: cx, z: cz, radius: Math.min(rx, rz) * 0.65 });
  }

  const style: 'terrace' | 'south' = generatorKind === 'south_orthogonal' ? 'south' : 'terrace';

  const tryPlace = (px: number, pz: number, laneGap: number): boolean => {
    const { sizeX, sizeZ } = pickHouseFootprint(rand, sc, v);
    const rotY = computeOrganicRadialAngle(px, pz, rand, v, style);
    if (!canPlaceHouse(px, pz, sizeX * 0.5, sizeZ * 0.5, rotY, zone)) return false;
    if (overlapsPlacedHouses(px, pz, sizeX, sizeZ, allPlaced, laneGap)) return false;
    const rec = buildHouseRecord(
      `house-${zone.id}-${counterRef.value++}`,
      zone.id,
      px,
      pz,
      sizeX,
      sizeZ,
      rotY,
      generatorKind,
      rand,
      v
    );
    out.push(rec);
    allPlaced.push(rec);
    return true;
  };

  // Phase A: Organic radial clusters around hamlet nuclei with narrow varied ancient lanes
  const clusterAttempts = Math.max(60, target * 26);
  for (let i = 0; i < clusterAttempts && out.length < clusterTarget; i++) {
    const n = nuclei[Math.floor(rand() * nuclei.length)];
    const theta = rand() * Math.PI * 2;
    const dist = (5.5 + Math.pow(rand(), 0.72) * n.radius) * Math.min(1.6, spacingFactor);
    const px = n.x + Math.cos(theta) * dist;
    const pz = n.z + Math.sin(theta) * dist;
    const laneGap = (1.6 + rand() * 2.4) * spacingFactor;
    tryPlace(px, pz, laneGap);
  }

  // Phase B: Loose scattered homesteads inside a noise-warped irregular organic envelope
  const scatterAttempts = Math.max(80, target * 24);
  for (let i = 0; i < scatterAttempts && out.length < target; i++) {
    const px = zone.minX + 4 + rand() * Math.max(1, zone.maxX - zone.minX - 8);
    const pz = zone.minZ + 4 + rand() * Math.max(1, zone.maxZ - zone.minZ - 8);
    const ellip = Math.hypot((px - cx) / rx, (pz - cz) / rz);
    const edgeWarp = 0.92 + 0.22 * domainWarpedFbm2D(px * 0.022, pz * 0.022, rules.seed + 37, 2, 0.5, 0.25);
    if (ellip > edgeWarp) continue;
    const laneGap = (3.4 + rand() * 4.4) * spacingFactor;
    tryPlace(px, pz, laneGap);
  }

  return out;
}

/**
 * Eastern slope terrace neighbourhoods (Spanu 2017 p. 235, E32):
 * scattered contour-following & radially fanned ancient clusters.
 */
function generateEasternTerraceHouses(
  zone: RectZone,
  rules: ProceduralRules,
  rand: () => number,
  counterRef: { value: number },
  existingAll: HousePlacement[] = []
): HousePlacement[] {
  return generateOrganicScatteredHouses(zone, 'east_contour_terrace', rules, rand, counterRef, existingAll);
}

/**
 * Southern hillside neighbourhood (Spanu 2017 p. 235, E32):
 * scattered organic compounds with wide radial orientation diversity rather than rigid modern rows.
 */
function generateSouthernOrthogonalHouses(
  zone: RectZone,
  rules: ProceduralRules,
  rand: () => number,
  counterRef: { value: number },
  existingAll: HousePlacement[] = []
): HousePlacement[] {
  return generateOrganicScatteredHouses(zone, 'south_orthogonal', rules, rand, counterRef, existingAll);
}

export function getSeededHousePlacements(
  input: number | Partial<ProceduralRules> = DEFAULT_PROCEDURAL_RULES.seed
): HousePlacement[] {
  const rules = normalizeProceduralRules(input, 1500);
  const key = `h:${rulesCacheKey(rules)}`;
  const hit = houseCache.get(key);
  if (hit) return hit;

  cacheStats.houseRebuilds += 1;
  const rand = createSeededRandom(rules.seed);
  const placements: HousePlacement[] = [];
  const counterRef = { value: 0 };

  for (const zone of BUILDABLE_ZONES) {
    if (zone.id === 'zone-south-quarter') {
      placements.push(...generateSouthernOrthogonalHouses(zone, rules, rand, counterRef, placements));
    } else {
      placements.push(...generateEasternTerraceHouses(zone, rules, rand, counterRef, placements));
    }
  }

  houseCache.set(key, placements);
  return placements;
}

function overlapsAnyHouse(x: number, z: number, margin: number, houses: HousePlacement[]): boolean {
  for (const h of houses) {
    const r = Math.hypot(h.sizeX * 0.5, h.sizeZ * 0.5) + margin;
    if (Math.hypot(x - h.x, z - h.z) < r) {
      return true;
    }
  }
  return false;
}

export interface TreePlacement {
  x: number;
  y: number;
  z: number;
  scale: number;
  rotY: number;
  kind: 'olive' | 'cypress';
}

export function getSeededTreePlacements(
  input: number | Partial<ProceduralRules> = 2026
): TreePlacement[] {
  const isNum = typeof input === 'number';
  const rules = normalizeProceduralRules(input, 2026);
  const treeSeed = isNum ? rules.seed : rules.seed + 526;
  const houseRules = isNum ? 1500 : rules;
  const key = `t:${treeSeed}|h:${rulesCacheKey(normalizeProceduralRules(houseRules, 1500))}|d:${rules.vegetationDensity.toFixed(2)}|v:${rules.variation.toFixed(2)}`;
  const hit = treeCache.get(key);
  if (hit) return hit;

  cacheStats.treeRebuilds += 1;
  const rand = createSeededRandom(treeSeed);
  const houses = getSeededHousePlacements(houseRules);
  const maxTrees = Math.max(280, Math.round(1150 * rules.vegetationDensity));
  const maxAttempts = Math.round(4200 * Math.max(1, rules.vegetationDensity));
  const v = rules.variation;
  const trees: TreePlacement[] = [];

  for (let i = 0; i < maxAttempts && trees.length < maxTrees; i++) {
    // 68% focused directly on the Iasos peninsula Acropolis/flank slopes, 32% mainland hills
    const onPeninsula = rand() < 0.68;
    const x = onPeninsula ? -55 + rand() * 450 : -390 + rand() * 880;
    const z = onPeninsula ? -95 + rand() * 760 : -340 + rand() * 1080;
    const y = sampleTerrainHeight(x, z);
    // Smooth coastal & ridge treeline ramps instead of a hard elevation cliff
    if (y < SEA_LEVEL_Y + 3.5 || y > 72) continue;
    if (y < SEA_LEVEL_Y + 10.5 && rand() >= monSmoothstep(SEA_LEVEL_Y + 3.5, SEA_LEVEL_Y + 10.5, y)) continue;
    if (y > 58 && rand() >= 1 - monSmoothstep(58, 72, y)) continue;

    // Organic domain-warped Aegean hillside grove clustering (continuous cover with soft clearings)
    const grovePocket = domainWarpedFbm2D(x * 0.011, z * 0.011, treeSeed + 211, 3, 0.55, 0.25);
    if (rand() > 0.42 + grovePocket * 0.58) continue;

    const monDist = signedDistanceToMonuments(x, z);
    const inTheatreMargin = signedDistanceToTheatre(x, z) < 4.5 || inTheatreSkeneDecalApron(x, z);
    if (!inTheatreMargin) {
      if (monDist < 3.2) continue;
      if (monDist < 8.0) {
        const s = monSmoothstep(3.2, 8.0, monDist);
        if (rand() >= 0.35 + 0.65 * s) continue;
      }
      if (Math.abs(x + 112) < 24 && Math.abs(z + 261) < 28) continue;
      if (minDistanceToCityWalls(x, z) < 3.2) continue;
      if (minDistanceToRoutes(x, z) < 2.2) continue;
      if (overlapsAnyHouse(x, z, 2.2, houses)) continue;
    }

    // Natural Aegean hillside grove: 1–3 trees grouped loosely around pocket seed
    const clusterN = grovePocket > 0.56 ? 2 + Math.floor(rand() * 2) : 1;
    for (let c = 0; c < clusterN && trees.length < maxTrees; c++) {
      const ang = rand() * Math.PI * 2;
      const rad = c === 0 ? 0 : 4.2 + rand() * 6.5;
      let tx = x + Math.cos(ang) * rad;
      let tz = z + Math.sin(ang) * rad;
      if (signedDistanceToTheatre(tx, tz) < 4.5 || inTheatreSkeneDecalApron(tx, tz)) {
        const moved = relocateOutsideTheatre(tx, tz, 5.2);
        if (!moved) continue;
        tx = moved.x;
        tz = moved.z;
      }
      const ty = sampleTerrainHeight(tx, tz);
      if (ty < SEA_LEVEL_Y + 3.5 || ty > 72) continue;
      if (signedDistanceToTheatre(tx, tz) < 4.5 || inTheatreSkeneDecalApron(tx, tz)) continue;
      if (signedDistanceToMonuments(tx, tz) < 3.2) continue;
      if (Math.abs(tx + 112) < 24 && Math.abs(tz + 261) < 28) continue;
      if (minDistanceToCityWalls(tx, tz) < 3.2) continue;
      if (minDistanceToRoutes(tx, tz) < 2.2) continue;
      if (overlapsAnyHouse(tx, tz, 2.2, houses)) continue;

      const sp = rand();
      // Natural Carian hillside mix using only organic fractal olive & cypress trees (~74% olive, ~26% cypress)
      const kind: TreePlacement['kind'] = sp < 0.74 ? 'olive' : 'cypress';
      trees.push({
        x: tx,
        y: ty,
        z: tz,
        scale: 1.28 + (rand() - 0.5) * 0.92 * Math.min(1.25, v),
        rotY: rand() * Math.PI * 2,
        kind,
      });
    }
  }

  treeCache.set(key, trees);
  return trees;
}

export interface ClutterPlacement {
  x: number;
  y: number;
  z: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  rotY: number;
  kind: 'boulder' | 'scrub';
}

export function getSeededGroundClutter(
  input: number | Partial<ProceduralRules> = 3030
): ClutterPlacement[] {
  const isNum = typeof input === 'number';
  const rules = normalizeProceduralRules(input, 3030);
  const clutterSeed = isNum ? rules.seed : rules.seed + 1530;
  const houseRules = isNum ? 1500 : rules;
  const key = `c:${clutterSeed}|h:${rulesCacheKey(normalizeProceduralRules(houseRules, 1500))}|d:${rules.vegetationDensity.toFixed(2)}|r:${rules.rockDensity.toFixed(2)}|v:${rules.variation.toFixed(2)}`;
  const hit = clutterCache.get(key);
  if (hit) return hit;

  cacheStats.clutterRebuilds += 1;
  const rand = createSeededRandom(clutterSeed);
  const boulderRand = createSeededRandom(clutterSeed + 7919);
  const houses = getSeededHousePlacements(houseRules);
  const maxScrubs = Math.max(600, Math.round(3350 * rules.vegetationDensity));
  const scrubAttempts = Math.round(7200 * Math.max(1, rules.vegetationDensity));
  const maxBoulders = Math.round(900 * rules.rockDensity);
  const boulderAttempts = Math.round(2800 * Math.max(0.5, rules.rockDensity));
  const v = Math.max(0.2, Math.min(1.3, rules.variation));
  const clutter: ClutterPlacement[] = [];

  // Pass 1: organic Mediterranean maquis scrub clusters driven by vegetationDensity
  let scrubCount = 0;
  for (let i = 0; i < scrubAttempts && scrubCount < maxScrubs; i++) {
    // 70% of candidates directly on the Iasos peninsula (so Acropolis & flanks stay lush),
    // 30% across the wider mainland hills & coastal plains (including north past z = -360 & Bakdakhin Tomb)
    const onPeninsula = rand() < 0.7;
    const x = onPeninsula ? -65 + rand() * 460 : -620 + rand() * 1340;
    const z = onPeninsula ? -115 + rand() * 770 : -920 + rand() * 1660;
    const y = sampleTerrainHeight(x, z);
    // Keep narrow beaches (< 1.05 m) clear; smooth coastal elevation ramp across 1.05..2.3 m
    if (y < SEA_LEVEL_Y + 1.05 || y > 72) continue;
    if (y < SEA_LEVEL_Y + 2.3 && rand() >= monSmoothstep(SEA_LEVEL_Y + 1.05, SEA_LEVEL_Y + 2.3, y)) continue;
    const monDist = signedDistanceToMonuments(x, z);
    const inScrubTheatreMargin = signedDistanceToTheatre(x, z) < 2.2;
    if (!inScrubTheatreMargin) {
      if (monDist < 0.65) continue;
      if (monDist < 3.5) {
        const s = monSmoothstep(0.65, 3.5, monDist);
        if (rand() >= 0.45 + 0.55 * s) continue;
      }
      if (minDistanceToCityWalls(x, z) < 1.1) continue;
      if (minDistanceToRoutes(x, z) < 0.7) continue;
      if (overlapsAnyHouse(x, z, 0.75, houses)) continue;
    }

    // Match natural fallow/dry-grass clearings on flat coastal plains
    const clearingNoise = domainWarpedFbm2D(x * 0.0085, z * 0.0085, clutterSeed + 1217, 2, 0.5, 0.22);
    if (!onPeninsula && y < SEA_LEVEL_Y + 12 && clearingNoise > 0.66 && rand() < 0.72) continue;

    const thicketDensity = domainWarpedFbm2D(x * 0.015, z * 0.015, clutterSeed + 109, 3, 0.52, 0.22);
    if (rand() >= 0.46 + thicketDensity * 0.44) continue;

    const clusterSize = thicketDensity > 0.48 ? 3 + Math.floor(rand() * 4) : 1 + Math.floor(rand() * 3);
    for (let c = 0; c < clusterSize && scrubCount < maxScrubs; c++) {
      const ang = rand() * Math.PI * 2;
      const rad = c === 0 ? 0 : 0.8 + rand() * 2.8;
      let bx = x + Math.cos(ang) * rad;
      let bz = z + Math.sin(ang) * rad;
      if (signedDistanceToTheatre(bx, bz) < 2.2) {
        const moved = relocateOutsideTheatre(bx, bz, 3.5);
        if (!moved) continue;
        bx = moved.x;
        bz = moved.z;
      }
      const by = sampleTerrainHeight(bx, bz);
      if (by < SEA_LEVEL_Y + 1.0 || by > 72) continue;
      if (signedDistanceToTheatre(bx, bz) < 2.2) continue;
      if (signedDistanceToMonuments(bx, bz) < 0.65) continue;
      if (minDistanceToCityWalls(bx, bz) < 1.1) continue;
      if (minDistanceToRoutes(bx, bz) < 0.7) continue;
      if (overlapsAnyHouse(bx, bz, 0.75, houses)) continue;

      const base = 0.68 + rand() * 1.38 * Math.min(1.2, 0.55 + v * 0.45);
      clutter.push({
        x: bx,
        y: by,
        z: bz,
        scaleX: base * (0.85 + rand() * 0.48 * v),
        scaleY: base * (0.48 + rand() * 0.34 * v),
        scaleZ: base * (0.85 + rand() * 0.48 * v),
        rotY: rand() * Math.PI * 2,
        kind: 'scrub',
      });
      scrubCount += 1;
    }
  }

  // Pass 2: weathered limestone boulders driven independently by rockDensity
  if (maxBoulders > 0) {
    let boulderCount = 0;
    for (let i = 0; i < boulderAttempts && boulderCount < maxBoulders; i++) {
      const onPeninsula = boulderRand() < 0.7;
      let x = onPeninsula ? -65 + boulderRand() * 460 : -390 + boulderRand() * 880;
      let z = onPeninsula ? -115 + boulderRand() * 770 : -340 + boulderRand() * 1080;
      if (signedDistanceToTheatre(x, z) < 2.8) {
        const moved = relocateOutsideTheatre(x, z, 3.5);
        if (!moved) continue;
        x = moved.x;
        z = moved.z;
      }
      const y = sampleTerrainHeight(x, z);
      // Cluster scree/boulders on rocky hillsides and smaller lowland limestone rubble near monument walls
      if (y < SEA_LEVEL_Y + 3.2 || y > 68) continue;
      if (signedDistanceToTheatre(x, z) < 2.8) continue;
      const monDist = signedDistanceToMonuments(x, z);
      if (monDist < 1.1) continue;
      if (monDist < 4.5) {
        const s = monSmoothstep(1.1, 4.5, monDist);
        if (boulderRand() >= 0.45 + 0.55 * s) continue;
      }
      if (minDistanceToCityWalls(x, z) < 1.5) continue;
      if (minDistanceToRoutes(x, z) < 1.0) continue;
      if (overlapsAnyHouse(x, z, 1.1, houses)) continue;

      const isLowland = y < SEA_LEVEL_Y + 9.0;
      const base = isLowland
        ? 0.55 + boulderRand() * 0.40 * Math.min(1.15, v)
        : 1.15 + (boulderRand() - 0.5) * 1.25 * Math.min(1.25, v);
      clutter.push({
        x,
        y,
        z,
        scaleX: base * (0.9 + boulderRand() * 0.45 * v),
        scaleY: base * (0.45 + boulderRand() * 0.35 * v),
        scaleZ: base * (0.85 + boulderRand() * 0.45 * v),
        rotY: boulderRand() * Math.PI * 2,
        kind: 'boulder',
      });
      boulderCount += 1;
    }
  }

  clutterCache.set(key, clutter);
  return clutter;
}
