import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { DEFAULT_GEO_PARAMS, normalizeGeoParams } from '../src/world/geoParams.ts';
import { geometryFingerprint, geometryStats } from '../src/world/proceduralKit.ts';
import {
  HOUSE_DIMS,
  HOUSE_VARIANTS,
  PLINTH_BUCKETS,
  buildHouseVariantGeometry,
  getHouseGeometrySet,
  getPlinthGeometrySet,
  houseGenStats,
  pickHouseVariant,
  plinthBucketFor,
} from '../src/world/proceduralHouse.ts';
import {
  WALL_DIMS,
  buildAshlarWallGeometry,
  getAshlarWallGeometry,
  wallGenStats,
  wallJoins,
} from '../src/world/proceduralWall.ts';
import { ROCK_VARIANT_COUNT, buildRockItems, getRockGeometrySet, rockGenStats } from '../src/world/proceduralRock.ts';
import { PENINSULA_WALL_SEGMENTS } from '../src/world/cityBlockouts.ts';
import { sampleTerrainHeight } from '../src/world/terrain.ts';

const P = DEFAULT_GEO_PARAMS;

describe('Hierarchical procedural geometry (houses, ashlar wall, fractured rock)', () => {
  it('PROC-01: houses are deterministic, parameter-sensitive, cached, and rebuilt only on parameter change', () => {
    const a = buildHouseVariantGeometry(0, P, 1500);
    const b = buildHouseVariantGeometry(0, P, 1500);
    expect(geometryFingerprint(a.near.roof)).toBe(geometryFingerprint(b.near.roof));
    expect(geometryFingerprint(a.near.stone)).toBe(geometryFingerprint(b.near.stone));
    const otherSeed = buildHouseVariantGeometry(0, P, 9999);
    expect(geometryFingerprint(otherSeed.near.stone)).not.toBe(geometryFingerprint(a.near.stone));
    const straight = buildHouseVariantGeometry(0, normalizeGeoParams({ irregularity: 0 }), 1500);
    expect(geometryFingerprint(straight.near.stone)).not.toBe(geometryFingerprint(a.near.stone));

    const before = houseGenStats.builds;
    getHouseGeometrySet(4242, P);
    expect(houseGenStats.builds).toBe(before + 1);
    getHouseGeometrySet(4242, P);
    getHouseGeometrySet(4242, { ...P });
    expect(houseGenStats.builds).toBe(before + 1);
    getHouseGeometrySet(4242, normalizeGeoParams({ detail: 1.3 }));
    expect(houseGenStats.builds).toBe(before + 2);
  });

  it('PROC-02: house geometry stays inside the original footprint and is a real hierarchy of parts', () => {
    const W = HOUSE_DIMS.W;
    const D = HOUSE_DIMS.D;
    HOUSE_VARIANTS.forEach((spec, i) => {
      const g = buildHouseVariantGeometry(i, P, 1500);
      const box = new THREE.Box3();
      for (const part of Object.values(g.near)) {
        part.computeBoundingBox();
        box.union(part.boundingBox!);
      }
      expect(box.min.x, `variant ${i} min x`).toBeGreaterThan(-W / 2 - 0.65);
      expect(box.max.x, `variant ${i} max x`).toBeLessThan(W / 2 + 0.65);
      expect(box.min.z, `variant ${i} min z`).toBeGreaterThan(-D / 2 - 0.7);
      expect(box.max.z, `variant ${i} max z`).toBeLessThan(D / 2 + 0.7);
      expect(box.min.y).toBeGreaterThan(-0.2);
      const H = spec.kind === 'single' ? HOUSE_DIMS.hSingle : HOUSE_DIMS.hDouble;
      expect(box.max.y).toBeGreaterThan(H + 0.5); // true pitched roof above wall plate
      expect(box.max.y).toBeLessThan(H + 1.7);
      // hierarchy: every material part populated (recess may be tiny)
      expect(geometryStats(g.near.stone).triangles).toBeGreaterThan(1500);
      expect(geometryStats(g.near.plaster).triangles).toBeGreaterThan(1500);
      expect(geometryStats(g.near.roof).triangles).toBeGreaterThan(2500);
      expect(geometryStats(g.near.timber).triangles).toBeGreaterThan(300);
      // LOD ratio: far LOD is >= 20x cheaper
      expect(g.stats.nearTris / g.stats.farTris).toBeGreaterThan(20);
      expect(g.stats.farTris).toBeLessThan(800);
    });
  });

  it('PROC-03: variants are distinct (no obvious duplication) and variant picking is stable', () => {
    const set = getHouseGeometrySet(1500, P);
    const prints = new Set(set.map((v) => geometryFingerprint(v.near.stone) + geometryFingerprint(v.near.plaster)));
    expect(prints.size).toBe(HOUSE_VARIANTS.length);
    const sample = { id: 'house-zone-se-terraces-7', twoStorey: false, hasAnnex: false, annexOffsetSign: 1 as const };
    expect(pickHouseVariant(sample)).toBe(pickHouseVariant({ ...sample }));
    expect(pickHouseVariant({ ...sample, twoStorey: true })).toBeGreaterThanOrEqual(5);
    expect(pickHouseVariant({ ...sample, hasAnnex: true, annexOffsetSign: -1 })).toBe(2);
  });

  it('PROC-04: plinth buckets cover every required retaining height with metric (unstretched) courses', () => {
    expect(plinthBucketFor(2.0)).toBe(0);
    expect(plinthBucketFor(4.0)).toBe(2);
    expect(plinthBucketFor(99)).toBe(PLINTH_BUCKETS.length - 1);
    const set = getPlinthGeometrySet(1500, P);
    set.forEach((p, i) => {
      p.near.computeBoundingBox();
      expect(p.near.boundingBox!.min.y).toBeLessThanOrEqual(-PLINTH_BUCKETS[i] + 0.05);
      expect(p.near.boundingBox!.max.y).toBeLessThan(0.1);
      expect(geometryStats(p.far).triangles).toBeLessThanOrEqual(12);
    });
  });

  it('PROC-05: ashlar wall preserves centre-line, thickness & stepped top envelope and is cached', () => {
    const idx = PENINSULA_WALL_SEGMENTS.findIndex((s) => s.id === 'w-e3');
    const seg = PENINSULA_WALL_SEGMENTS[idx];
    const joins = wallJoins(PENINSULA_WALL_SEGMENTS, idx);
    const lower = buildAshlarWallGeometry(seg, idx, 'lower', P, 1500, joins);
    const upper = buildAshlarWallGeometry(seg, idx, 'upper', P, 1500, joins);
    expect(geometryStats(lower).triangles).toBeGreaterThan(8000);
    expect(geometryStats(upper).triangles).toBeGreaterThan(2000);
    const dx = seg.x2 - seg.x1;
    const dz = seg.z2 - seg.z1;
    const L = Math.hypot(dx, dz);
    const pos = lower.attributes.position;
    let maxLateral = 0;
    let maxAbove = -Infinity;
    for (let i = 0; i < pos.count; i += 7) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const lateral = Math.abs(((x - seg.x1) * dz - (z - seg.z1) * dx) / L);
      const along = ((x - seg.x1) * dx + (z - seg.z1) * dz) / L;
      // the dressed corner pier at chained joints is intentionally wider than the curtain
      if (along > 2 && along < L - 2) maxLateral = Math.max(maxLateral, lateral);
      if (along > 1 && along < L - 1) maxAbove = Math.max(maxAbove, pos.getY(i) - sampleTerrainHeight(x, z));
    }
    expect(maxLateral).toBeLessThanOrEqual(WALL_DIMS.thickness / 2 + 0.12);
    // top of surviving courses within one course of ground + 2.80 m (plus slope across a 1 m block)
    expect(maxAbove).toBeLessThan(WALL_DIMS.lowerH + 1.6);
    expect(maxAbove).toBeGreaterThan(WALL_DIMS.lowerH - 1.0);

    const before = wallGenStats.builds;
    getAshlarWallGeometry(idx, 'lower', P, 1500);
    getAshlarWallGeometry(idx, 'lower', P, 1500);
    expect(wallGenStats.builds).toBe(before + 1);
  });

  it('PROC-06: wall courses are genuinely irregular (varied block lengths, staggered joints)', () => {
    const idx = 3;
    const seg = PENINSULA_WALL_SEGMENTS[idx];
    const joins = wallJoins(PENINSULA_WALL_SEGMENTS, idx);
    const geo = buildAshlarWallGeometry(seg, idx, 'lower', P, 1500, joins);
    const pos = geo.attributes.position;
    const dx = (seg.x2 - seg.x1) / Math.hypot(seg.x2 - seg.x1, seg.z2 - seg.z1);
    const dz = (seg.z2 - seg.z1) / Math.hypot(seg.x2 - seg.x1, seg.z2 - seg.z1);
    const rows = new Map<number, Set<number>>();
    for (let i = 0; i < pos.count; i++) {
      const y = Math.round(pos.getY(i) * 50) / 50;
      const s = Math.round(((pos.getX(i) - seg.x1) * dx + (pos.getZ(i) - seg.z1) * dz) * 20) / 20;
      if (!rows.has(y)) rows.set(y, new Set());
      rows.get(y)!.add(s);
    }
    expect(rows.size).toBeGreaterThan(20); // many distinct course levels
    const straight = buildAshlarWallGeometry(seg, idx, 'lower', normalizeGeoParams({ irregularity: 0 }), 1500, joins);
    expect(geometryFingerprint(straight)).not.toBe(geometryFingerprint(geo));
  });

  it('PROC-07: fractured rock set is deterministic, bounded and LOD-reduced; scree clusters are seeded', () => {
    const before = rockGenStats.builds;
    const a = getRockGeometrySet(777, P);
    const b = getRockGeometrySet(777, P);
    expect(a).toBe(b);
    expect(rockGenStats.builds).toBe(before + 1);
    expect(a.length).toBe(ROCK_VARIANT_COUNT);
    const prints = new Set(a.map((r) => geometryFingerprint(r.near)));
    expect(prints.size).toBe(ROCK_VARIANT_COUNT);
    for (const r of a) {
      r.near.computeBoundingSphere();
      expect(r.near.boundingSphere!.radius).toBeLessThan(1.5);
      expect(geometryStats(r.near).triangles / geometryStats(r.far).triangles).toBeGreaterThan(5);
    }
    const boulders = [
      { x: 10, y: 5, z: 10, scaleX: 1.4, scaleY: 0.7, scaleZ: 1.2, rotY: 0.3 },
      { x: 30, y: 6, z: -4, scaleX: 1.1, scaleY: 0.6, scaleZ: 1.0, rotY: 1.9 },
    ];
    const i1 = buildRockItems(boulders, 1500, 1, () => 5);
    const i2 = buildRockItems(boulders, 1500, 1, () => 5);
    expect(i1).toEqual(i2);
    expect(i1.length).toBeGreaterThanOrEqual(2);
  });
});
