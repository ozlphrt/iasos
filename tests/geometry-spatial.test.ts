import { describe, expect, it } from 'vitest';
import {
  distance3D,
  forwardVectorFromHeadingDeg,
  headingDegFromVector,
  localToProjected,
  projectedToLocal,
} from '../src/world/coordinates.ts';
import { sampleTerrainHeight, SEA_LEVEL_Y } from '../src/world/terrain.ts';
import {
  BOULEUTERION_METRICS,
  getBouleuterionMeasurementEndpoints,
} from '../src/world/bouleuterionGeometry.ts';
import {
  BUILDABLE_ZONES,
  EXCLUSION_ZONES,
  getSeededHousePlacements,
  getSeededTreePlacements,
  minDistanceToCityWalls,
  overlapsRect,
} from '../src/world/cityBlockouts.ts';
import waypointsJson from '../data/site/waypoints.json';
import spatialRefJson from '../data/site/spatial-reference.json';
import type { SpatialReference } from '../src/data/schemas.ts';

describe('Spatial, terrain, E02 anchor & procedural zoning checks (GEO-01, 03, 04, 05)', () => {
  it('GEO-01: preserves +X east, +Y up, -Z north metric frame and round-trip transforms', () => {
    const north = forwardVectorFromHeadingDeg(0);
    const east = forwardVectorFromHeadingDeg(90);
    const south = forwardVectorFromHeadingDeg(180);
    expect(north.x).toBeCloseTo(0, 6);
    expect(north.z).toBeCloseTo(-1, 6);
    expect(east.x).toBeCloseTo(1, 6);
    expect(east.z).toBeCloseTo(0, 6);
    expect(south.x).toBeCloseTo(0, 6);
    expect(south.z).toBeCloseTo(1, 6);

    expect(headingDegFromVector(1, 0)).toBeCloseTo(90, 5);
    expect(headingDegFromVector(0, -1)).toBeCloseTo(0, 5);
    expect(headingDegFromVector(0, 1)).toBeCloseTo(180, 5);

    // Real EPSG:32635 calibrated_fallback ref (OSM Agora origin 37.279420N, 27.584050E) round-trips within 1e-5 m
    const ref = spatialRefJson as SpatialReference;
    const orig = { easting: 551788.76, northing: 4126001.91, elevation: 6.62 };
    const local = projectedToLocal(orig, ref)!;
    expect(local.x).toBeCloseTo(12.82, 2);
    expect(local.z).toBeCloseTo(28.0, 2);
    expect(local.y).toBeCloseTo(3.15, 2);

    const back = localToProjected(local, ref)!;
    expect(back.easting).toBeCloseTo(orig.easting, 5);
    expect(back.northing).toBeCloseTo(orig.northing, 5);
    expect(back.elevation).toBeCloseTo(orig.elevation, 5);

    // Explicitly returns null if origin fields are missing
    expect(
      projectedToLocal(orig, {
        ...ref,
        originEasting: null,
        originNorthing: null,
        originElevation: null,
      })
    ).toBeNull();
  });

  it('GEO-03: keeps all approved walking waypoints safely above sea level & harbour basins submerged', () => {
    for (const wp of waypointsJson) {
      const y = sampleTerrainHeight(wp.position.x, wp.position.z);
      expect(y, `${wp.id} must be dry above sea`).toBeGreaterThan(SEA_LEVEL_Y + 0.5);
    }
    // Real OSM-masked Western & Eastern Harbour basins are submerged
    expect(sampleTerrainHeight(-120, 260)).toBeLessThan(SEA_LEVEL_Y);
    expect(sampleTerrainHeight(460, 120)).toBeLessThan(SEA_LEVEL_Y);
    // Real GLO-30 Acropolis summit (53.86 m) rises sharply above Agora civic saddle (4.5 m)
    expect(sampleTerrainHeight(148, 284)).toBeGreaterThan(sampleTerrainHeight(0, 0) + 45);
  });

  it('GEO-04: matches E02 Bouleuterion measured endpoints k, a, c, e, j within 0.001 m', () => {
    const pairs = getBouleuterionMeasurementEndpoints();
    const expectedMap: Record<string, number> = {
      k: 25.644,
      a: 1.614,
      c: 1.516,
      e: 2.798,
      j: 11.051,
    };

    for (const p of pairs) {
      const actual = distance3D(p.start, p.end);
      expect(actual, `span ${p.marker}`).toBeCloseTo(expectedMap[p.marker], 3);
      expect(Math.abs(actual - p.expectedMeters)).toBeLessThan(0.001);
    }

    // Laser vs. photogrammetry delta on k is 0.018 m per E02 Table 1
    expect(
      Math.abs(BOULEUTERION_METRICS.facadeWidthKLaser - BOULEUTERION_METRICS.facadeWidthK)
    ).toBeCloseTo(0.018, 3);
  });

  it('GEO-05: deterministic seeded terrace houses never overlap monuments, paths, or water', () => {
    const runA = getSeededHousePlacements(1500);
    const runB = getSeededHousePlacements(1500);
    const runAlt = getSeededHousePlacements(9999);

    expect(runA.length).toBeGreaterThan(5);
    // Same seed gives identical output
    expect(runA).toEqual(runB);
    // Different seed changes layout
    expect(runA).not.toEqual(runAlt);

    for (const h of [...runA, ...runAlt]) {
      const minX = h.x - h.sizeX / 2;
      const maxX = h.x + h.sizeX / 2;
      const minZ = h.z - h.sizeZ / 2;
      const maxZ = h.z + h.sizeZ / 2;

      const zone = BUILDABLE_ZONES.find((z) => z.id === h.zoneId)!;
      expect(minX).toBeGreaterThanOrEqual(zone.minX);
      expect(maxX).toBeLessThanOrEqual(zone.maxX);
      expect(minZ).toBeGreaterThanOrEqual(zone.minZ);
      expect(maxZ).toBeLessThanOrEqual(zone.maxZ);

      // Zero overlap with any exclusion zone
      for (const ex of EXCLUSION_ZONES) {
        expect(
          overlapsRect(minX, maxX, minZ, maxZ, ex),
          `house ${h.id} overlaps ${ex.id}`
        ).toBe(false);
      }

      // Strictly dry ground above sea
      expect(sampleTerrainHeight(h.x, h.z)).toBeGreaterThan(SEA_LEVEL_Y + 2.0);

      // Strict city-wall clearance (no house ever cuts fortifications)
      expect(
        minDistanceToCityWalls(h.x, h.z),
        `house ${h.id} too close to city wall`
      ).toBeGreaterThanOrEqual(Math.hypot(h.sizeX / 2, h.sizeZ / 2) + 4.0);
    }

    // Verify seeded trees keep clearance from city walls and all placed houses
    const trees = getSeededTreePlacements(2026);
    expect(trees.length).toBeGreaterThan(100);
    for (const t of trees) {
      expect(minDistanceToCityWalls(t.x, t.z)).toBeGreaterThanOrEqual(4.5);
      for (const h of runA) {
        const inside =
          Math.abs(t.x - h.x) < h.sizeX / 2 + 1.8 &&
          Math.abs(t.z - h.z) < h.sizeZ / 2 + 1.8;
        expect(inside, `tree overlaps house ${h.id}`).toBe(false);
      }
    }
  });
});
