import { expect, it } from 'vitest';
import { ROUTES } from '../src/data/siteData.ts';
import { distancePointToSegment, minDistanceToCityWalls } from '../src/world/cityBlockouts.ts';
import { buildRockLedges } from '../src/world/rockLedges.ts';
import { buildPeninsulaTerrainGeometry } from '../src/world/terrain.ts';

it('keeps the batched rock relief clear of paths and walls', () => {
  const terrain = buildPeninsulaTerrainGeometry(224, 264);
  const { geometry, colliders } = buildRockLedges(terrain);
  expect(colliders.length).toBeGreaterThan(0);
  const proportions = colliders.map(c => c.halfX / c.halfZ);
  expect(Math.min(...proportions)).toBeLessThan(0.5);
  expect(Math.max(...proportions)).toBeGreaterThan(3);
  expect(geometry.attributes.position.count / 3).toBeLessThan(75000);
  expect(geometry.attributes.color.count).toBe(geometry.attributes.position.count);
  for (const c of colliders) {
    const aboveGround = c.maxY - (c.minY + 2.5);
    expect(aboveGround).toBeLessThan(1.6 * Math.min(c.halfX, c.halfZ));
  }
  let clearance = Infinity;
  for (const { cx, cz, halfX, halfZ } of colliders) {
    const radius = Math.hypot(halfX, halfZ);
    clearance = Math.min(clearance, minDistanceToCityWalls(cx, cz) - radius);
    for (const route of ROUTES) {
      for (let i = 1; i < route.points.length; i++) {
        const a = route.points[i - 1], b = route.points[i];
        clearance = Math.min(clearance,
          distancePointToSegment(cx, cz, a.x, a.z, b.x, b.z) - radius - route.widthMeters / 2);
      }
    }
  }
  expect(clearance).toBeGreaterThan(1);
  terrain.dispose();
  geometry.dispose();
});
