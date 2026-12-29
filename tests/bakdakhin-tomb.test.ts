import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  BAKDAKHIN_METRICS,
  buildBakdakhinGeometries,
  getBakdakhinColliders,
} from '../src/world/bakdakhinGeometry.ts';
import { weatherGeometryVertices } from '../src/world/architecturalGeometries.ts';
import { sampleTerrainHeight } from '../src/world/terrain.ts';

function boundingHeight(geo: { computeBoundingBox: () => void; boundingBox: { max: { y: number }; min: { y: number } } | null }): number {
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  return bb.max.y - bb.min.y;
}

describe('Bakdakhin / Horologhion Monumental Tomb (B01 Masturzo metrics)', () => {
  it('encodes B01 provisional Roman-foot proportions and non-square upper pavilion', () => {
    expect(BAKDAKHIN_METRICS.totalHeightApprox).toBeCloseTo(9.06, 2);
    expect(BAKDAKHIN_METRICS.upperExtW).toBeCloseTo(4.04, 2);
    expect(BAKDAKHIN_METRICS.upperExtD).toBeCloseTo(4.14, 2);
    // Intentionally non-square per B01 pp. 96-97
    expect(BAKDAKHIN_METRICS.upperExtW).not.toBeCloseTo(BAKDAKHIN_METRICS.upperExtD, 2);
    expect(BAKDAKHIN_METRICS.southArchSpan).toBeGreaterThan(BAKDAKHIN_METRICS.sideArchSpan);
    expect(BAKDAKHIN_METRICS.lowerNicheW).toBeCloseTo(2.29, 2);
    expect(BAKDAKHIN_METRICS.rearNicheD).toBeGreaterThan(BAKDAKHIN_METRICS.sideNicheD);
  });

  it('builds seed-invariant structural dimensions and distinct lower vs upper sail vault curvature', () => {
    const a = buildBakdakhinGeometries(1500);
    const b = buildBakdakhinGeometries(4242);

    a.coreMasonryGeo.computeBoundingBox();
    b.coreMasonryGeo.computeBoundingBox();
    const bbA = a.coreMasonryGeo.boundingBox!;
    const bbB = b.coreMasonryGeo.boundingBox!;
    expect(bbA.min.x).toBeCloseTo(bbB.min.x, 4);
    expect(bbA.max.x).toBeCloseTo(bbB.max.x, 4);
    expect(bbA.max.y).toBeCloseTo(bbB.max.y, 4);
    expect(bbA.min.z).toBeCloseTo(bbB.min.z, 4);
    expect(bbA.max.z).toBeCloseTo(bbB.max.z, 4);

    // Depressed lower sail vault is noticeably flatter than raised elliptical upper pavilion vault
    const lowerRise = boundingHeight(a.lowerVaultGeo);
    const upperRise = boundingHeight(a.upperVaultGeo);
    expect(upperRise).toBeGreaterThan(lowerRise + 0.4);

    // Three open arch rings exist with non-empty vertex buffers
    expect(a.southArchRingGeo.attributes.position.count).toBeGreaterThan(50);
    expect(a.sideArchRingGeo.attributes.position.count).toBeGreaterThan(50);
    expect(a.southFacingGeo.attributes.position.count).toBeGreaterThan(50);
    expect(a.limePlasterGeo.attributes.position.count).toBeGreaterThan(100);

    a.dispose();
    b.dispose();
  });

  it('leaves the south lower burial chamber doorway unobstructed for walk-in inspection', () => {
    const cols = getBakdakhinColliders();
    expect(cols.length).toBe(5);
    const m = BAKDAKHIN_METRICS;
    const baseY = sampleTerrainHeight(m.anchorX, m.anchorZ);
    const testY = baseY + 1.0;
    const testZ = m.anchorZ + m.lowerExtD * 0.5 - 0.3;

    // Door center (anchorX) must be completely clear of every wall collider
    const blockedAtDoor = cols.some(
      (c) =>
        m.anchorX >= c.minX &&
        m.anchorX <= c.maxX &&
        testY >= c.minY &&
        testY <= c.maxY &&
        testZ >= c.minZ &&
        testZ <= c.maxZ
    );
    expect(blockedAtDoor).toBe(false);

    // Flanking solid south pier walls must block passage
    const pierX = m.anchorX + 1.5;
    const blockedAtPier = cols.some(
      (c) =>
        pierX >= c.minX &&
        pierX <= c.maxX &&
        testY >= c.minY &&
        testY <= c.maxY &&
        testZ >= c.minZ &&
        testZ <= c.maxZ
    );
    expect(blockedAtPier).toBe(true);
  });

  it('populates non-dark vertex colors on arch spandrels for vertexColors masonry materials', () => {
    const geos = buildBakdakhinGeometries(1500);
    for (const spandrel of [geos.southSpandrelGeo, geos.sideSpandrelGeo]) {
      const col = spandrel.attributes.color;
      expect(col).toBeDefined();
      expect(col.count).toBe(spandrel.attributes.position.count);
      for (let i = 0; i < col.count; i++) {
        expect(col.getX(i)).toBeGreaterThan(0.4);
        expect(col.getY(i)).toBeGreaterThan(0.35);
        expect(col.getZ(i)).toBeGreaterThan(0.3);
      }
    }
    geos.dispose();
  });

  it('clamps weatherGeometryVertices displacement to guard against seed/amplitude swaps', () => {
    const subtle = weatherGeometryVertices(new THREE.BoxGeometry(2, 2, 2, 2, 2, 2), 0.04, 0.03, 712);
    subtle.computeBoundingBox();
    expect(Math.abs(subtle.boundingBox!.min.x)).toBeLessThanOrEqual(1.1);
    expect(Math.abs(subtle.boundingBox!.max.x)).toBeLessThanOrEqual(1.1);
    expect(Math.abs(subtle.boundingBox!.min.y)).toBeLessThanOrEqual(1.1);
    expect(Math.abs(subtle.boundingBox!.max.y)).toBeLessThanOrEqual(1.1);
    expect(Math.abs(subtle.boundingBox!.min.z)).toBeLessThanOrEqual(1.1);
    expect(Math.abs(subtle.boundingBox!.max.z)).toBeLessThanOrEqual(1.1);
    subtle.dispose();

    const swapped = weatherGeometryVertices(new THREE.BoxGeometry(2, 2, 2, 2, 2, 2), 500, 500, 101);
    swapped.computeBoundingBox();
    expect(Math.abs(swapped.boundingBox!.min.x)).toBeLessThanOrEqual(1.6);
    expect(Math.abs(swapped.boundingBox!.max.x)).toBeLessThanOrEqual(1.6);
    expect(Math.abs(swapped.boundingBox!.min.y)).toBeLessThanOrEqual(1.6);
    expect(Math.abs(swapped.boundingBox!.max.y)).toBeLessThanOrEqual(1.6);
    expect(Math.abs(swapped.boundingBox!.min.z)).toBeLessThanOrEqual(1.6);
    expect(Math.abs(swapped.boundingBox!.max.z)).toBeLessThanOrEqual(1.6);
    swapped.dispose();
  });
});
