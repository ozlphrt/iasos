import type * as THREE from 'three';
import { createGenericRomanHouseKit, createBeveledBoxGeometry, createDisplacedBoulderGeometry, createTerrainConformingWallGeometry } from '../src/world/architecturalGeometries.ts';
import { PENINSULA_WALL_SEGMENTS, getSeededGroundClutter, getSeededHousePlacements } from '../src/world/cityBlockouts.ts';
import { sampleTerrainHeight } from '../src/world/terrain.ts';
import { DEFAULT_GEO_PARAMS } from '../src/world/geoParams.ts';
import { geometryStats } from '../src/world/proceduralKit.ts';
import { getHouseGeometrySet, getPlinthGeometrySet, pickHouseVariant, plinthBucketFor } from '../src/world/proceduralHouse.ts';
import { getRockGeometrySet, buildRockItems } from '../src/world/proceduralRock.ts';
import { getAshlarWallGeometry } from '../src/world/proceduralWall.ts';
import { distancePointToSegment } from '../src/world/cityBlockouts.ts';

/** Offline triangle accounting for identical camera poses: legacy vs procedural LOD. */
const SEED = 1500;
const P = DEFAULT_GEO_PARAMS;
const tris = (g: THREE.BufferGeometry) => geometryStats(g).triangles;

const houses = getSeededHousePlacements(SEED);
const boulders = getSeededGroundClutter(SEED).filter((c) => c.kind === 'boulder');
const kit1 = createGenericRomanHouseKit(1);
const kit2 = createGenericRomanHouseKit(2);
const legacyHouse1 = [kit1.plasterBodyGeo, kit1.stoneTrimGeo, kit1.timberDetailGeo, kit1.tiledRoofGeo, kit1.recessGeo].reduce((a, g) => a + tris(g), 0);
const legacyHouse2 = [kit2.plasterBodyGeo, kit2.stoneTrimGeo, kit2.timberDetailGeo, kit2.tiledRoofGeo, kit2.recessGeo].reduce((a, g) => a + tris(g), 0);
const legacyPlinth = tris(createBeveledBoxGeometry(1, 1, 1, 0.035, 1));
const legacyRock = tris(createDisplacedBoulderGeometry(77));
const ribbonTris = PENINSULA_WALL_SEGMENTS.map((s) =>
  tris(createTerrainConformingWallGeometry(s.x1, s.z1, s.x2, s.z2, 2.8, 2.0, sampleTerrainHeight, 6, { hasParapet: false, outwardSign: -1 }))
);
const ribbonUpper = PENINSULA_WALL_SEGMENTS.map((s) =>
  tris(createTerrainConformingWallGeometry(s.x1, s.z1, s.x2, s.z2, s.height, 1.92, sampleTerrainHeight, 6, { baseOffsetY: 2.76, hasParapet: true, outwardSign: -1 }))
);

const hset = getHouseGeometrySet(SEED, P);
const pset = getPlinthGeometrySet(SEED, P);
const rset = getRockGeometrySet(SEED, P);
const rockItems = buildRockItems(boulders, SEED, P.irregularity, sampleTerrainHeight);

console.log('LEGACY per-instance tris: house1', legacyHouse1, 'house2', legacyHouse2, 'plinth', legacyPlinth, 'rock', legacyRock);
console.log('PROC per-instance tris: houseNear', hset.map((h) => h.stats.nearTris).join('/'), 'houseFar', hset.map((h) => h.stats.farTris).join('/'));
console.log('PROC plinth near', pset.map((p) => tris(p.near)).join('/'), 'far', pset.map((p) => tris(p.far)).join('/'));
console.log('PROC rock near', tris(rset[0].near), 'far', tris(rset[0].far), 'items (incl. scree)', rockItems.length, 'vs legacy boulders', boulders.length);
console.log('Totals: houses', houses.length, 'wall ribbon lower', ribbonTris.reduce((a, b) => a + b, 0), 'upper', ribbonUpper.reduce((a, b) => a + b, 0));

const poses: Array<[string, number, number, number]> = [
  ['W1 wall+boulder (350,10.5,238)', 350, 10.5, 238],
  ['R1 rock close (352,10.5,246)', 352, 10.5, 246],
  ['H1 double house (267,35,215)', 267.2, 35.3, 215.4],
  ['H2 annex house (252,43,343)', 251.6, 43.4, 343.5],
  ['H3 houses mid (215,62,215)', 215, 62, 215],
  ['S1 south quarter (130,34,455)', 130.3, 33.9, 454.9],
  ['E1 east wide (460,120,410)', 460, 120, 410],
];

for (const [name, cx, cy, cz] of poses) {
  let legacy = 0;
  let proc = 0;
  let nearHouses = 0;
  for (const h of houses) {
    legacy += (h.twoStorey ? legacyHouse2 : legacyHouse1) + legacyPlinth;
    const v = pickHouseVariant(h);
    const d = Math.hypot(h.x - cx, h.maxCornerY + 0.35 - cy, h.z - cz);
    const required = h.maxCornerY + 0.35 - (h.minCornerY - 2.2);
    const pb = plinthBucketFor(required);
    if (d < 82) {
      proc += hset[v].stats.nearTris + tris(pset[pb].near);
      nearHouses++;
    } else {
      proc += hset[v].stats.farTris + tris(pset[pb].far);
    }
  }
  const legacyRocks = boulders.length * legacyRock;
  let procRocks = 0;
  for (const r of rockItems) {
    const d = Math.hypot(r.x - cx, r.y - cy, r.z - cz);
    if (d < 58) procRocks += tris(rset[r.variant].near);
    else if (d < 430) procRocks += tris(rset[r.variant].far);
  }
  let legacyWall = ribbonTris.reduce((a, b) => a + b, 0) + ribbonUpper.reduce((a, b) => a + b, 0);
  let procWall = 0;
  let nearSegs = 0;
  PENINSULA_WALL_SEGMENTS.forEach((s, i) => {
    const d = distancePointToSegment(cx, cz, s.x1, s.z1, s.x2, s.z2);
    if (d < 150) {
      procWall += tris(getAshlarWallGeometry(i, 'lower', P, SEED)) + tris(getAshlarWallGeometry(i, 'upper', P, SEED));
      nearSegs++;
    } else procWall += ribbonTris[i] + ribbonUpper[i];
  });
  console.log(
    `POSE ${name}: nearHouses=${nearHouses} nearWallSegs=${nearSegs} | houses+plinths legacy=${legacy} proc=${proc} | rocks legacy=${legacyRocks} proc=${procRocks} | walls legacy=${legacyWall} proc=${procWall} | TOTAL legacy=${legacy + legacyRocks + legacyWall} proc=${proc + procRocks + procWall}`
  );
  legacyWall = 0;
}
