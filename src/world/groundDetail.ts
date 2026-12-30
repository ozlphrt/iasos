import type { BufferGeometry } from 'three';
import { ROUTES } from '../data/siteData.ts';
import {
  BUILDABLE_ZONES,
  distancePointToSegment,
  overlapsRect,
  signedDistanceToMonuments,
} from './cityBlockouts.ts';
import { createSeededRandom } from './coordinates.ts';
import { fbmNoise2D, hash2D, valueNoise2D } from './seededNoise.ts';
import { evalTerrainDistributionAt, isTerrainCleared } from './terrainDistribution.ts';
import { sampleTerrainNormal, TERRAIN_MAX_X, TERRAIN_MIN_X, TERRAIN_MAX_Z, TERRAIN_MIN_Z } from './terrain.ts';

const paths = ROUTES.flatMap(r => r.points.slice(1).map((b,i) => ({
  a:r.points[i], b, margin:r.widthMeters/2 + 1.2,
})));
function monSmoothstep(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}
export function openGround(x:number, z:number, margin = 0) {
  if (BUILDABLE_ZONES.some(r => overlapsRect(x-margin,x+margin,z-margin,z+margin,r))) return false;
  if (signedDistanceToMonuments(x, z) < margin + 0.25) return false;
  return !paths.some(({a,b,margin:m}) => x >= Math.min(a.x,b.x)-m-margin && x <= Math.max(a.x,b.x)+m+margin &&
    z >= Math.min(a.z,b.z)-m-margin && z <= Math.max(a.z,b.z)+m+margin &&
    distancePointToSegment(x,z,a.x,a.z,b.x,b.z) <= m+margin);
}

// Match the actual PlaneGeometry triangles, including the diagonal between grid corners.
// Sampling the underlying DEM directly can leave small pebbles floating above a slope.
export function terrainSurface(mesh: BufferGeometry, cols:number, rows:number) {
  const p = mesh.attributes.position;
  return (x:number,z:number) => {
    const u = (x-TERRAIN_MIN_X)*cols/(TERRAIN_MAX_X-TERRAIN_MIN_X);
    const v = (z-TERRAIN_MIN_Z)*rows/(TERRAIN_MAX_Z-TERRAIN_MIN_Z);
    if (u<0 || u>=cols || v<0 || v>=rows) return -Infinity;
    const i = Math.floor(u), j = Math.floor(v);
    const a = i+j*(cols+1), b = a+cols+1;
    const s = u-i, t = v-j;
    return s+t <= 1 ? p.getY(a)*(1-s-t)+p.getY(a+1)*s+p.getY(b)*t
      : p.getY(b+1)*(s+t-1)+p.getY(a+1)*(1-t)+p.getY(b)*(1-s);
  };
}

export function roughenGround(mesh: BufferGeometry) {
  const pos = mesh.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (y < 1.8) continue;
    const dMon = signedDistanceToMonuments(x, z);
    if (dMon <= 0.15) continue;
    const clearFade = monSmoothstep(0.05, 0.55, isTerrainCleared(x, z));
    if (clearFade <= 0.001) continue;
    const monRamp = dMon < 4.5 ? (dMon <= 0.2 ? 0 : 0.22 + 0.78 * monSmoothstep(0.4, 4.5, dMon)) : 1.0;
    const maxUp = dMon < 3.5 ? 0.24 : 2.2;
    const edgeDist = Math.min(x - TERRAIN_MIN_X, TERRAIN_MAX_X - x, z - TERRAIN_MIN_Z, TERRAIN_MAX_Z - z);
    const edgeFade = Math.min(1, Math.max(0, (edgeDist - 2) / 18));
    // Sculpt real 3D rolling Mediterranean micro-hills, karst knolls & subtle bumps across open ground
    const hills = (fbmNoise2D(x * 0.028, z * 0.028, 420, 3, 0.52) - 0.38) * 1.95;
    const mounds = (fbmNoise2D(x * 0.068 + 11.4, z * 0.068 - 7.8, 733, 2, 0.48) - 0.42) * 0.92;
    const bumps = (valueNoise2D(x * 0.105 - 4.2, z * 0.105 + 9.7, 911) - 0.45) * 0.36;
    const raw = hills + mounds + bumps;
    // Clamp negative dips gently so water tables & distant terrain never poke through,
    // and cap upward rise right outside wall footings so earth banks organically without burying doors
    const delta = Math.max(-0.08, Math.min(maxUp, raw * clearFade * monRamp * edgeFade));
    pos.setY(i, y + delta);
  }
  pos.needsUpdate = true;
  mesh.computeVertexNormals();
  // Re-stitch boundary normals directly to analytical terrain normals so no seam crease appears
  const norm = mesh.attributes.normal;
  if (norm) {
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      if (
        x <= TERRAIN_MIN_X + 1e-3 ||
        x >= TERRAIN_MAX_X - 1e-3 ||
        z <= TERRAIN_MIN_Z + 1e-3 ||
        z >= TERRAIN_MAX_Z - 1e-3
      ) {
        const n = sampleTerrainNormal(x, z);
        norm.setXYZ(i, n.x, n.y, n.z);
      }
    }
    norm.needsUpdate = true;
  }
}

export const CELL = 12;
export interface Scatter { x:number; y:number; z:number; size:number; angle:number; tint:number; bush:boolean }
export function groundCell(
  ix:number,
  iz:number,
  seed:number,
  density:number,
  surface:(x:number,z:number)=>number,
  rockDensity = density
) {
  const rand = createSeededRandom(Math.floor(hash2D(ix,iz,seed)*4294967296));
  const items: Scatter[] = [];
  // Sparse near-camera silhouette shrubs driven by baked/shared scrub distribution mask
  const bushTries = Math.max(1, Math.round(7 * density));
  for (let i=0; i<bushTries; i++) {
    const cx=(ix+rand())*CELL, cz=(iz+rand())*CELL;
    const y=surface(cx,cz);
    if (y<1.8 || !openGround(cx,cz,0.45)) continue;
    const nrm = sampleTerrainNormal(cx, cz);
    const slope = 1 - Math.max(0, nrm.y);
    const dist = evalTerrainDistributionAt(cx, cz, y, slope, seed);
    if (dist.siteClear < 0.12) continue;
    const monDist = signedDistanceToMonuments(cx, cz);
    if (monDist < 2.2 && rand() >= 0.55 + 0.45 * monSmoothstep(0.45, 2.2, monDist)) continue;
    const wallTuftBonus = monDist >= 0.45 && monDist < 3.8 ? 0.26 : 0;
    const lush = valueNoise2D(cx/9,cz/9,seed+921);
    if (rand() >= 0.14 + dist.scrub * 0.50 + lush * 0.16 + wallTuftBonus) continue;
    const n=1+Math.floor(rand()*2);
    const scale=0.28+rand()*0.46;
    for (let k=0;k<n;k++) {
      const a=rand()*Math.PI*2, radius=k===0?0:0.4+rand()*1.45;
      const x=cx+Math.cos(a)*radius, z=cz+Math.sin(a)*radius;
      const h=surface(x,z);
      if (h<1.4 || Math.abs(h-y)>1.1 || !openGround(x,z,0.35)) continue;
      items.push({x,y:h,z,size:scale*(k===0?1:0.40+rand()*0.52),angle:rand()*6.283,tint:rand(),bush:true});
    }
  }
  // Sparse 20–60 cm angular cleaved limestone stones (half-extent radius 0.10–0.30 m)
  // clustered organically by slope, erosion gullies, scree zones, wall footings & rocky path shoulders
  const rockRand = createSeededRandom(Math.floor(hash2D(ix,iz,seed+4099)*4294967296));
  const rockTries = Math.max(1, Math.round(12 * rockDensity));
  for (let i=0; i<rockTries; i++) {
    const cx=(ix+rockRand())*CELL, cz=(iz+rockRand())*CELL;
    const y=surface(cx,cz);
    if (y<1.6 || !openGround(cx,cz,0.30)) continue;
    const nrm = sampleTerrainNormal(cx, cz);
    const slope = 1 - Math.max(0, nrm.y);
    const dist = evalTerrainDistributionAt(cx, cz, y, slope, seed);
    if (dist.siteClear < 0.10) continue;
    const monDist = signedDistanceToMonuments(cx, cz);
    const wallRubbleBonus = monDist >= 0.30 && monDist < 4.2 ? 0.32 : 0;
    const prob = 0.10 + dist.scree * 0.62 + dist.pathShoulder * 0.34 + wallRubbleBonus;
    if (rockRand() >= prob) continue;
    if (monDist < 1.8 && rockRand() >= 0.65 + 0.35 * monSmoothstep(0.30, 1.8, monDist)) continue;
    const n = 1 + Math.floor(rockRand() * (dist.scree > 0.45 ? 4 : 2));
    // Primary stone diameter ~36–88 cm -> radius 0.18..0.44 m (matches larger baked limestone slabs)
    const baseR = 0.18 + rockRand() * rockRand() * 0.26;
    for (let k=0;k<n;k++) {
      const a=rockRand()*Math.PI*2, radius=k===0?0:0.42+rockRand()*1.45;
      const x=cx+Math.cos(a)*radius, z=cz+Math.sin(a)*radius;
      const h=surface(x,z);
      if (h<1.3 || Math.abs(h-y)>1.2 || !openGround(x,z,0.25)) continue;
      // Companion stones stay within 22–72 cm natural angular fragment range
      const sz = Math.max(0.11, Math.min(0.44, baseR * (k===0?1:0.50+rockRand()*0.44)));
      items.push({x,y:h,z,size:sz,angle:rockRand()*6.283,tint:rockRand(),bush:false});
    }
  }
  return items;
}
