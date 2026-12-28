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
  { id: 'zone-se-terraces', minX: 235, maxX: 325, minZ: 215, maxZ: 345 },
  // E10 #18: South hillside settlement quarter above House of the Mosaics
  { id: 'zone-south-quarter', minX: 112, maxX: 215, minZ: 405, maxZ: 482 },
  // Gentle eastern civic terrace between rotated Agora/Tripartite Building & Theatre / East Gate
  { id: 'zone-east-terrace', minX: 108, maxX: 162, minZ: 48, maxZ: 120 },
];

export const EXCLUSION_ZONES: RectZone[] = [
  { id: 'excl-agora', minX: -26, maxX: 108, minZ: -86, maxZ: 58 },
  { id: 'excl-south-agora', minX: -24, maxX: 44, minZ: 38, maxZ: 108 },
  { id: 'excl-theatre', minX: 164, maxX: 240, minZ: 114, maxZ: 186 },
  { id: 'excl-mosaics-house', minX: 186, maxX: 228, minZ: 496, maxZ: 552 },
  { id: 'excl-demeter', minX: 145, maxX: 188, minZ: 556, maxZ: 596 },
  { id: 'excl-acropolis', minX: 70, maxX: 205, minZ: 235, maxZ: 350 },
  { id: 'excl-east-approach', minX: 28, maxX: 300, minZ: -4, maxZ: 46 },
  { id: 'excl-se-terrace-street', minX: 195, maxX: 255, minZ: 185, maxZ: 360 },
  { id: 'excl-theatre-ascent', minX: 210, maxX: 295, minZ: 36, maxZ: 148 },
];

// Only true monument interiors/plazas exclude 3D wild maquis bushes — Acropolis flanks & hillsides grow naturally!
const VEG_MONUMENT_EXCLUSIONS: RectZone[] = EXCLUSION_ZONES.filter((z) =>
  ['excl-agora', 'excl-south-agora', 'excl-theatre', 'excl-mosaics-house', 'excl-demeter'].includes(z.id)
);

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
  { id: 'w-n0', x1: -48, z1: -94, x2: 10, z2: -104, height: 4.4 },
  { id: 'w-n1', x1: 26, z1: -104, x2: 90, z2: -102, height: 4.4 },
  { id: 'w-n2', x1: 90, z1: -102, x2: 230, z2: -90, height: 4.4 },
  { id: 'w-n3', x1: 230, z1: -90, x2: 328, z2: -55, height: 4.2 },
  { id: 'w-e0', x1: 328, z1: -55, x2: 286, z2: 11, height: 4.2 },
  { id: 'w-e1', x1: 286, z1: 29, x2: 356, z2: 80, height: 4.2 },
  { id: 'w-e2', x1: 356, z1: 80, x2: 384, z2: 180, height: 4.2 },
  { id: 'w-e3', x1: 384, z1: 180, x2: 376, z2: 300, height: 4.0 },
  { id: 'w-e4', x1: 376, z1: 300, x2: 336, z2: 410, height: 4.0 },
  { id: 'w-e5', x1: 336, z1: 410, x2: 280, z2: 520, height: 3.8 },
  { id: 'w-e6', x1: 280, z1: 520, x2: 242, z2: 625, height: 3.8 },
  { id: 'w-s1', x1: 242, z1: 625, x2: 175, z2: 650, height: 3.8 },
  { id: 'w-s2', x1: 175, z1: 650, x2: 118, z2: 605, height: 3.8 },
  { id: 'w-w1', x1: 118, z1: 605, x2: 98, z2: 520, height: 4.0 },
  { id: 'w-w2', x1: 98, z1: 520, x2: 56, z2: 440, height: 4.0 },
  { id: 'w-w3', x1: 56, z1: 440, x2: 22, z2: 360, height: 4.0 },
  { id: 'w-w4', x1: 22, z1: 360, x2: -12, z2: 270, height: 4.0 },
  { id: 'w-w5', x1: -12, z1: 270, x2: -36, z2: 180, height: 3.8 },
  { id: 'w-w6', x1: -36, z1: 180, x2: -42, z2: 90, height: 3.8 },
  { id: 'w-w7', x1: -42, z1: 90, x2: -48, z2: -94, height: 4.0 },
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
}

export const DEFAULT_PROCEDURAL_RULES: ProceduralRules = {
  seed: 1500,
  houseSpacingM: 14.0,
  houseScale: 1.0,
  variation: 1.0,
  vegetationDensity: 1.0,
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
  };
}

function rulesCacheKey(r: ProceduralRules): string {
  return `${r.seed}|${r.houseSpacingM.toFixed(2)}|${r.houseScale.toFixed(2)}|${r.variation.toFixed(2)}|${r.vegetationDensity.toFixed(2)}`;
}

const houseCache = new Map<string, HousePlacement[]>();
const treeCache = new Map<string, TreePlacement[]>();
const clutterCache = new Map<string, ClutterPlacement[]>();
const cacheStats = { houseRebuilds: 0, treeRebuilds: 0, clutterRebuilds: 0 };

export function getProceduralCacheStats() {
  return { ...cacheStats };
}

function canPlaceHouse(
  px: number,
  pz: number,
  halfX: number,
  halfZ: number,
  zone: RectZone
): boolean {
  if (
    px - halfX < zone.minX ||
    px + halfX > zone.maxX ||
    pz - halfZ < zone.minZ ||
    pz + halfZ > zone.maxZ
  ) {
    return false;
  }
  if (
    EXCLUSION_ZONES.some((ex) =>
      overlapsRect(px - halfX, px + halfX, pz - halfZ, pz + halfZ, ex)
    )
  ) {
    return false;
  }
  if (minDistanceToCityWalls(px, pz) < Math.hypot(halfX, halfZ) + 4.5) {
    return false;
  }
  return sampleTerrainHeight(px, pz) >= SEA_LEVEL_Y + 2.5;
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
 * Eastern slope contour-following terrace generator (Spanu 2017 p. 235, E32):
 * aligns each house parallel to the local topographic contour gradient with irregular terrace steps.
 */
function generateEasternTerraceHouses(
  zone: RectZone,
  rules: ProceduralRules,
  rand: () => number,
  counterRef: { value: number }
): HousePlacement[] {
  const out: HousePlacement[] = [];
  const v = rules.variation;
  const sc = rules.houseScale;
  const stepX = rules.houseSpacingM;
  const stepZ = rules.houseSpacingM * 1.04;
  const cx = (zone.minX + zone.maxX) * 0.5;
  const cz = (zone.minZ + zone.maxZ) * 0.5;
  const rx = (zone.maxX - zone.minX) * 0.5;
  const rz = (zone.maxZ - zone.minZ) * 0.5;
  for (let x = zone.minX + 5; x <= zone.maxX - 5; x += stepX) {
    const rowShift = ((Math.round((x - zone.minX) / stepX) % 2) * 2.2 - 1.1) * Math.min(1, v);
    for (let z = zone.minZ + 5; z <= zone.maxZ - 5; z += stepZ) {
      if (rand() < 0.22) continue;
      const sizeX = (7.4 + (rand() - 0.5) * 2.6 * v) * sc;
      const sizeZ = (6.4 + (rand() - 0.5) * 2.4 * v) * sc;
      const px = x + (rand() - 0.5) * 1.8 * v;
      const pz = z + rowShift + (rand() - 0.5) * 1.6 * v;
      // Soften rigid rectangular edge with organic elliptical contour boundary
      if (Math.hypot((px - cx) / rx, (pz - cz) / rz) > 0.96 + (rand() - 0.5) * 0.24) continue;
      if (!canPlaceHouse(px, pz, sizeX / 2, sizeZ / 2, zone)) continue;
      const gx = sampleTerrainHeight(px + 2, pz) - sampleTerrainHeight(px - 2, pz);
      const gz = sampleTerrainHeight(px, pz + 2) - sampleTerrainHeight(px, pz - 2);
      // Long axis runs along contour (perpendicular to steepest slope gradient)
      const contourAngle = Math.hypot(gx, gz) > 0.08 ? Math.atan2(gz, gx) : 0;
      const jitter = (rand() - 0.5) * 0.14 * v;
      out.push(
        buildHouseRecord(
          `house-${zone.id}-${counterRef.value++}`,
          zone.id,
          px,
          pz,
          sizeX,
          sizeZ,
          contourAngle + jitter,
          'east_contour_terrace',
          rand,
          v
        )
      );
    }
  }
  return out;
}

/**
 * Southern orthogonal neighbourhood generator (Spanu 2017 p. 235, E32):
 * aligns plots orthogonally to the Villa I / southern sanctuary orientation (-20°).
 */
function generateSouthernOrthogonalHouses(
  zone: RectZone,
  rules: ProceduralRules,
  rand: () => number,
  counterRef: { value: number }
): HousePlacement[] {
  const out: HousePlacement[] = [];
  const v = rules.variation;
  const sc = rules.houseScale;
  const orthoRotY = (-20 * Math.PI) / 180; // aligned with Villa I / southern sanctuary axis
  const stepX = rules.houseSpacingM;
  const stepZ = rules.houseSpacingM * 0.96;
  for (let x = zone.minX + 5; x <= zone.maxX - 5; x += stepX) {
    for (let z = zone.minZ + 5; z <= zone.maxZ - 5; z += stepZ) {
      if (rand() < 0.22) continue;
      const sizeX = (7.0 + (rand() - 0.5) * 2.2 * v) * sc;
      const sizeZ = (6.8 + (rand() - 0.5) * 2.2 * v) * sc;
      const px = x + (rand() - 0.5) * 0.8 * v;
      const pz = z + (rand() - 0.5) * 0.8 * v;
      if (!canPlaceHouse(px, pz, sizeX / 2, sizeZ / 2, zone)) continue;
      out.push(
        buildHouseRecord(
          `house-${zone.id}-${counterRef.value++}`,
          zone.id,
          px,
          pz,
          sizeX,
          sizeZ,
          orthoRotY + (rand() - 0.5) * 0.03 * v,
          'south_orthogonal',
          rand,
          v
        )
      );
    }
  }
  return out;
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
      placements.push(...generateSouthernOrthogonalHouses(zone, rules, rand, counterRef));
    } else {
      placements.push(...generateEasternTerraceHouses(zone, rules, rand, counterRef));
    }
  }

  houseCache.set(key, placements);
  return placements;
}

function overlapsAnyHouse(x: number, z: number, margin: number, houses: HousePlacement[]): boolean {
  for (const h of houses) {
    if (
      Math.abs(x - h.x) < h.sizeX / 2 + margin &&
      Math.abs(z - h.z) < h.sizeZ / 2 + margin
    ) {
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
  const maxTrees = Math.max(250, Math.round(950 * rules.vegetationDensity));
  const maxAttempts = Math.round(2000 * Math.max(1, rules.vegetationDensity));
  const v = rules.variation;
  const trees: TreePlacement[] = [];

  for (let i = 0; i < maxAttempts; i++) {
    // 70% focused directly on the Iasos peninsula so hillsides hold rich olive & cypress groves
    const onPeninsula = rand() < 0.70;
    const x = onPeninsula ? -65 + rand() * 460 : -390 + rand() * 880;
    const z = onPeninsula ? -115 + rand() * 770 : -340 + rand() * 1080;
    const y = sampleTerrainHeight(x, z);
    if (y < SEA_LEVEL_Y + 2.0 || y > 66) continue;

    if (VEG_MONUMENT_EXCLUSIONS.some((ex) => overlapsRect(x - 3.5, x + 3.5, z - 3.5, z + 3.5, ex))) {
      continue;
    }
    if (Math.abs(x + 112) < 34 && Math.abs(z + 261) < 38) continue;
    if (minDistanceToCityWalls(x, z) < 5.0) continue;
    if (overlapsAnyHouse(x, z, 2.4, houses)) continue;

    trees.push({
      x,
      y,
      z,
      scale: 1.375 + (rand() - 0.5) * 1.05 * Math.min(1.25, v),
      rotY: rand() * Math.PI * 2,
      kind: rand() > 0.90 ? 'cypress' : 'olive', // olive is the dominant tree of Iasos
    });
    if (trees.length >= maxTrees) break;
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
  const key = `c:${clutterSeed}|h:${rulesCacheKey(normalizeProceduralRules(houseRules, 1500))}|d:${rules.vegetationDensity.toFixed(2)}|v:${rules.variation.toFixed(2)}`;
  const hit = clutterCache.get(key);
  if (hit) return hit;

  cacheStats.clutterRebuilds += 1;
  const rand = createSeededRandom(clutterSeed);
  const houses = getSeededHousePlacements(houseRules);
  const maxClutter = Math.max(1200, Math.round(5400 * rules.vegetationDensity));
  const maxAttempts = Math.round(7200 * Math.max(1, rules.vegetationDensity));
  const v = Math.max(0.2, Math.min(1.3, rules.variation));
  const clutter: ClutterPlacement[] = [];

  for (let i = 0; i < maxAttempts; i++) {
    // 70% of candidates directly on the Iasos peninsula (so Acropolis & flanks stay lush), 30% mainland hills
    const onPeninsula = rand() < 0.70;
    const x = onPeninsula ? -65 + rand() * 460 : -390 + rand() * 880;
    const z = onPeninsula ? -115 + rand() * 770 : -340 + rand() * 1080;
    const y = sampleTerrainHeight(x, z);
    if (y < SEA_LEVEL_Y + 0.8 || y > 68) continue;
    if (VEG_MONUMENT_EXCLUSIONS.some((ex) => overlapsRect(x - 2.5, x + 2.5, z - 2.5, z + 2.5, ex))) {
      continue;
    }
    if (minDistanceToCityWalls(x, z) < 3.5) continue;
    if (overlapsAnyHouse(x, z, 1.8, houses)) continue;

    const thicketDensity = domainWarpedFbm2D(x * 0.015, z * 0.015, clutterSeed + 109, 3, 0.52, 0.22);
    const spawnScrubCluster = rand() < 0.52 + thicketDensity * 0.38;

    if (spawnScrubCluster) {
      // Organic Mediterranean maquis cluster: 3-6 varied-size 3D bushes sharing a patch
      const clusterSize = thicketDensity > 0.48 ? 3 + Math.floor(rand() * 4) : 1 + Math.floor(rand() * 3);
      for (let c = 0; c < clusterSize; c++) {
        const ang = rand() * Math.PI * 2;
        const rad = c === 0 ? 0 : 0.8 + rand() * 2.8;
        const bx = x + Math.cos(ang) * rad;
        const bz = z + Math.sin(ang) * rad;
        const by = sampleTerrainHeight(bx, bz);
        if (by < SEA_LEVEL_Y + 0.8 || by > 68) continue;
        if (VEG_MONUMENT_EXCLUSIONS.some((ex) => overlapsRect(bx - 1.6, bx + 1.6, bz - 1.6, bz + 1.6, ex))) continue;
        if (minDistanceToCityWalls(bx, bz) < 3.0) continue;
        if (overlapsAnyHouse(bx, bz, 1.6, houses)) continue;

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
        if (clutter.length >= maxClutter) break;
      }
    } else if (rand() < 0.62) {
      const base = 1.15 + (rand() - 0.5) * 1.25 * Math.min(1.25, v);
      clutter.push({
        x,
        y,
        z,
        scaleX: base * (0.9 + rand() * 0.45 * v),
        scaleY: base * (0.45 + rand() * 0.35 * v),
        scaleZ: base * (0.85 + rand() * 0.45 * v),
        rotY: rand() * Math.PI * 2,
        kind: 'boulder',
      });
    }
    if (clutter.length >= maxClutter) break;
  }

  clutterCache.set(key, clutter);
  return clutter;
}
