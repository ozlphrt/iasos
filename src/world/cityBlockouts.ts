import { createSeededRandom } from './coordinates.ts';
import { sampleTerrainHeight, SEA_LEVEL_Y } from './terrain.ts';

/**
 * Deterministic, zone-constrained domestic infill & secondary city geometry,
 * registered onto the Copernicus GLO-30 (E16) peninsula footprint.
 * Enforces GEO-05: procedural houses never overlap monuments, reserved paths, or water.
 */

export interface RectZone {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export const BUILDABLE_ZONES: RectZone[] = [
  { id: 'zone-se-terraces', minX: 118, maxX: 196, minZ: 148, maxZ: 224 },
  { id: 'zone-south-quarter', minX: 24, maxX: 120, minZ: 430, maxZ: 500 },
  { id: 'zone-west-slope', minX: -95, maxX: -46, minZ: 68, maxZ: 148 },
];

export const EXCLUSION_ZONES: RectZone[] = [
  { id: 'excl-agora', minX: -32, maxX: 32, minZ: -44, maxZ: 52 },
  { id: 'excl-south-agora', minX: -28, maxX: 14, minZ: 50, maxZ: 84 },
  { id: 'excl-theatre', minX: 148, maxX: 242, minZ: 246, maxZ: 318 },
  { id: 'excl-mosaics-house', minX: 18, maxX: 50, minZ: 142, maxZ: 178 },
  { id: 'excl-demeter', minX: 40, maxX: 82, minZ: 520, maxZ: 562 },
  { id: 'excl-acropolis', minX: -12, maxX: 112, minZ: 295, maxZ: 398 },
  { id: 'excl-east-approach', minX: 42, maxX: 215, minZ: 12, maxZ: 58 },
  // Interpretive street corridor protecting route-mosaics-terraces across SE terraces
  { id: 'excl-se-terrace-street', minX: 70, maxX: 165, minZ: 160, maxZ: 192 },
  // Interpretive ascent corridor protecting route-theatre-ascent
  { id: 'excl-theatre-ascent', minX: 190, maxX: 222, minZ: 42, maxZ: 248 },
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

export function getSeededHousePlacements(seed = 1500): HousePlacement[] {
  const rand = createSeededRandom(seed);
  const placements: HousePlacement[] = [];
  let counter = 0;

  for (const zone of BUILDABLE_ZONES) {
    const stepX = 13.5;
    const stepZ = 13.5;
    for (let x = zone.minX + 5; x <= zone.maxX - 5; x += stepX) {
      for (let z = zone.minZ + 5; z <= zone.maxZ - 5; z += stepZ) {
        if (rand() < 0.2) continue;

        const sizeX = 6.2 + rand() * 3.0;
        const sizeZ = 5.8 + rand() * 3.0;
        const px = x + (rand() - 0.5) * 1.8;
        const pz = z + (rand() - 0.5) * 1.8;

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

        if (
          EXCLUSION_ZONES.some((ex) =>
            overlapsRect(px - halfX, px + halfX, pz - halfZ, pz + halfZ, ex)
          )
        ) {
          continue;
        }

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
          wallHeight: 3.3 + rand() * 2.4,
          roofHeight: 1.2 + rand() * 0.65,
          rotationY: (rand() - 0.5) * 0.18,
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
  kind: 'olive' | 'cypress';
}

export function getSeededTreePlacements(seed = 2026): TreePlacement[] {
  const rand = createSeededRandom(seed);
  const trees: TreePlacement[] = [];

  for (let i = 0; i < 240; i++) {
    const x = -380 + rand() * 720;
    const z = -320 + rand() * 920;
    const y = sampleTerrainHeight(x, z);
    if (y < SEA_LEVEL_Y + 2.2 || y > 52) continue;

    if (
      EXCLUSION_ZONES.some((ex) => overlapsRect(x - 3, x + 3, z - 3, z + 3, ex))
    ) {
      continue;
    }
    if (Math.abs(x + 60) < 30 && Math.abs(z + 180) < 34) continue;

    trees.push({
      x,
      y,
      z,
      scale: 0.78 + rand() * 0.95,
      rotY: rand() * Math.PI * 2,
      kind: rand() > 0.68 ? 'cypress' : 'olive',
    });
  }

  return trees;
}

export interface WallSegmentSpec {
  id: string;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  height: number;
}

/** Schematic peninsula circuit wall aligned roughly to the GLO-30 shoreline rim (E08 unacquired). */
export const PENINSULA_WALL_SEGMENTS: WallSegmentSpec[] = [
  { id: 'w-e1', x1: 42, z1: -32, x2: 148, z2: -8, height: 4.0 },
  { id: 'w-e2', x1: 148, z1: -8, x2: 205, z2: 26, height: 4.0 },
  { id: 'w-e3', x1: 205, z1: 42, x2: 235, z2: 165, height: 3.8 },
  { id: 'w-e4', x1: 235, z1: 165, x2: 220, z2: 330, height: 3.6 },
  { id: 'w-s1', x1: 220, z1: 330, x2: 132, z2: 520, height: 3.4 },
  { id: 'w-s2', x1: 132, z1: 520, x2: 18, z2: 555, height: 3.4 },
  { id: 'w-w1', x1: 18, z1: 555, x2: -86, z2: 390, height: 3.6 },
  { id: 'w-w2', x1: -86, z1: 390, x2: -102, z2: 170, height: 3.6 },
  { id: 'w-w3', x1: -102, z1: 170, x2: -76, z2: 22, height: 3.4 },
  { id: 'w-n1', x1: -76, z1: 22, x2: -24, z2: -38, height: 3.6 },
  { id: 'w-n2', x1: 18, z1: -38, x2: 42, z2: -32, height: 3.6 },
];
