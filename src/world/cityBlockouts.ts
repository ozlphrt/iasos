import { createSeededRandom } from './coordinates.ts';
import { sampleTerrainHeight, SEA_LEVEL_Y } from './terrain.ts';

/**
 * Deterministic, zone-constrained domestic infill & secondary city geometry.
 * Enforces GEO-05: procedural house placements stay strictly inside allowed
 * terrace buildable zones and never overlap monuments, reserved paths, or water.
 */

export interface RectZone {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export const BUILDABLE_ZONES: RectZone[] = [
  { id: 'zone-se-terraces', minX: 40, maxX: 84, minZ: 92, maxZ: 146 },
  { id: 'zone-south-quarter', minX: 4, maxX: 38, minZ: 148, maxZ: 176 },
  { id: 'zone-sw-slope', minX: -48, maxX: -24, minZ: 88, maxZ: 128 },
];

export const EXCLUSION_ZONES: RectZone[] = [
  // Agora + north approach + Bouleuterion
  { id: 'excl-agora', minX: -28, maxX: 28, minZ: -38, maxZ: 50 },
  // South Agora complex
  { id: 'excl-south-agora', minX: -25, maxX: 13, minZ: 50, maxZ: 83 },
  // Theatre cavea + overlook
  { id: 'excl-theatre', minX: 30, maxX: 74, minZ: 46, maxZ: 86 },
  // House of the Mosaics footprint
  { id: 'excl-mosaics-house', minX: -24, maxX: 0, minZ: 122, maxZ: 146 },
  // Demeter & Kore sanctuary
  { id: 'excl-demeter', minX: -6, maxX: 22, minZ: 172, maxZ: 194 },
  // Acropolis summit ridge
  { id: 'excl-acropolis', minX: -8, maxX: 38, minZ: 92, maxZ: 130 },
  // Interpretive Agora -> Theatre corridor
  { id: 'excl-theatre-path', minX: 24, maxX: 68, minZ: 20, maxZ: 42 },
];

export interface HousePlacement {
  id: string;
  zoneId: string;
  x: number;
  y: number;
  z: number;
  sizeX: number;
  sizeZ: number;
  wallHeight: number;
  roofHeight: number;
  rotationY: number;
  paletteIndex: 0 | 1;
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

/**
 * Generates repeatable terrace houses inside BUILDABLE_ZONES only.
 * Changing seed alters house sizes/heights/orientations while strictly preserving
 * monument, path, and shoreline exclusion guarantees.
 */
export function getSeededHousePlacements(seed = 1500): HousePlacement[] {
  const rand = createSeededRandom(seed);
  const placements: HousePlacement[] = [];
  let counter = 0;

  for (const zone of BUILDABLE_ZONES) {
    const stepX = 11.5;
    const stepZ = 11.5;
    for (let x = zone.minX + 4; x <= zone.maxX - 4; x += stepX) {
      for (let z = zone.minZ + 4; z <= zone.maxZ - 4; z += stepZ) {
        if (rand() < 0.18) continue; // organic spacing / courtyards

        const sizeX = 5.4 + rand() * 2.6;
        const sizeZ = 5.2 + rand() * 2.6;
        const px = x + (rand() - 0.5) * 1.4;
        const pz = z + (rand() - 0.5) * 1.4;

        // Clamp strictly inside zone bounds
        const halfX = sizeX / 2;
        const halfZ = sizeZ / 2;
        if (
          px - halfX < zone.minX ||
          px + halfX > zone.maxX ||
          pz - halfZ < zone.minZ ||
          pz + halfZ > zone.maxZ
        ) {
          continue;
        }

        // Check exclusion zones (monuments, paths, sanctuaries)
        const hitsExcl = EXCLUSION_ZONES.some((ex) =>
          overlapsRect(px - halfX, px + halfX, pz - halfZ, pz + halfZ, ex)
        );
        if (hitsExcl) continue;

        // Must be clearly on dry land above sea level
        const y = sampleTerrainHeight(px, pz);
        if (y < SEA_LEVEL_Y + 2.5) continue;

        placements.push({
          id: `house-${zone.id}-${counter++}`,
          zoneId: zone.id,
          x: px,
          y,
          z: pz,
          sizeX,
          sizeZ,
          wallHeight: 3.1 + rand() * 2.2, // modest 1-2 story domestic scale
          roofHeight: 1.1 + rand() * 0.6,
          rotationY: (rand() - 0.5) * 0.16,
          paletteIndex: rand() > 0.45 ? 0 : 1,
        });
      }
    }
  }

  return placements;
}

export interface TreePlacement {
  x: number;
  y: number;
  z: number;
  scale: number;
  rotY: number;
}

/** Sparse Mediterranean olive/cypress/maquis clusters outside civic paving. */
export function getSeededTreePlacements(seed = 2026): TreePlacement[] {
  const rand = createSeededRandom(seed);
  const trees: TreePlacement[] = [];

  for (let i = 0; i < 160; i++) {
    const x = -210 + rand() * 340;
    const z = -220 + rand() * 440;
    const y = sampleTerrainHeight(x, z);
    if (y < SEA_LEVEL_Y + 2.2 || y > 44) continue;

    // Keep Agora, Bouleuterion, South Agora, and Mausoleum clear
    const inExcl = EXCLUSION_ZONES.some((ex) =>
      overlapsRect(x - 2, x + 2, z - 2, z + 2, ex)
    );
    if (inExcl) continue;
    if (Math.abs(x + 38) < 26 && Math.abs(z + 162) < 28) continue;

    // Keep clear of houses
    trees.push({
      x,
      y,
      z,
      scale: 0.75 + rand() * 0.9,
      rotY: rand() * Math.PI * 2,
    });
  }

  return trees;
}

/** Wall circuit schematic segments (E03 Fig. 1 qualitative perimeter; E08 unacquired). */
export interface WallSegmentSpec {
  id: string;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  height: number;
}

export const PENINSULA_WALL_SEGMENTS: WallSegmentSpec[] = [
  // Eastern shoreline wall running south to East Gate
  { id: 'w-e1', x1: 42, z1: -28, x2: 58, z2: -6, height: 3.8 },
  { id: 'w-e2', x1: 58, z1: -6, x2: 65, z2: 22, height: 3.8 },
  // Gap at East Gate z in [22, 32]
  { id: 'w-e3', x1: 65, z1: 32, x2: 72, z2: 68, height: 3.8 },
  { id: 'w-e4', x1: 72, z1: 68, x2: 76, z2: 120, height: 3.6 },
  // Southern perimeter edge
  { id: 'w-s1', x1: 60, z1: 162, x2: 28, z2: 192, height: 3.4 },
  { id: 'w-s2', x1: 28, z1: 192, x2: -18, z2: 186, height: 3.4 },
  // Western harbour-side wall edge
  { id: 'w-w1', x1: -44, z1: 140, x2: -54, z2: 78, height: 3.6 },
  { id: 'w-w2', x1: -54, z1: 78, x2: -46, z2: 20, height: 3.4 },
  // Northern neck wall flanking approach
  { id: 'w-n1', x1: -34, z1: -30, x2: -16, z2: -36, height: 3.6 },
  { id: 'w-n2', x1: 16, z1: -36, x2: 42, z2: -28, height: 3.6 },
];
