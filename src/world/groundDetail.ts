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
  if (signedDistanceToMonuments(x, z) < margin + 1.1) return false;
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
    if (y < 2 || !openGround(x, z, 6)) continue;
    // Smooth multi-scale geological undulation (18–38 m wavelengths — zero 4.3 m vertex egg-carton!)
    const broad = fbmNoise2D(x * 0.032, z * 0.032, 420, 3, 0.5) - 0.5;
    const roll = fbmNoise2D(x * 0.072 + 11.4, z * 0.072 - 7.8, 733, 2, 0.45) - 0.5;
    const monFade = Math.min(1, Math.max(0, (signedDistanceToMonuments(x, z) - 6) / 14));
    const edgeDist = Math.min(x - TERRAIN_MIN_X, TERRAIN_MAX_X - x, z - TERRAIN_MIN_Z, TERRAIN_MAX_Z - z);
    const edgeFade = Math.min(1, Math.max(0, (edgeDist - 2) / 18));
    const delta = (broad * 0.42 + roll * 0.16) * monFade * edgeFade;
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
  for (let i=0; i<12*density; i++) {
    const cx=(ix+rand())*CELL, cz=(iz+rand())*CELL;
    const y=surface(cx,cz);
    if (y<1.6 || !openGround(cx,cz,1.5)) continue;
    const monDist = signedDistanceToMonuments(cx, cz);
    if (monDist < 16.0 && rand() >= 0.26 + 0.74 * monSmoothstep(1.1, 16.0, monDist)) continue;
    const lush=valueNoise2D(cx/9,cz/9,seed+921);
    if (rand()>=0.16+lush*0.36) continue;
    const n=1+Math.floor(rand()*3);
    const scale=0.22+rand()*0.42;
    for (let k=0;k<n;k++) {
      const a=rand()*Math.PI*2, radius=k===0?0:rand()*1.4;
      const x=cx+Math.cos(a)*radius, z=cz+Math.sin(a)*radius;
      const h=surface(x,z);
      if (h<1.3 || Math.abs(h-y)>1) continue;
      items.push({x,y:h,z,size:scale*(k===0?1:0.32+rand()*0.6),angle:rand()*6.28,tint:rand(),bush:true});
    }
  }
  const rockRand = createSeededRandom(Math.floor(hash2D(ix,iz,seed+4099)*4294967296));
  for (let i=0; i<24*rockDensity; i++) {
    const cx=(ix+rockRand())*CELL, cz=(iz+rockRand())*CELL;
    const y=surface(cx,cz);
    if (y<1.6 || !openGround(cx,cz,1.5)) continue;
    const monDist = signedDistanceToMonuments(cx, cz);
    if (monDist < 16.0 && rockRand() >= 0.26 + 0.74 * monSmoothstep(1.1, 16.0, monDist)) continue;
    const n=1+Math.floor(rockRand()*7);
    const scale=0.045+rockRand()**2*0.18;
    for (let k=0;k<n;k++) {
      const a=rockRand()*Math.PI*2, radius=k===0?0:rockRand()*1.4;
      const x=cx+Math.cos(a)*radius, z=cz+Math.sin(a)*radius;
      const h=surface(x,z);
      if (h<1.3 || Math.abs(h-y)>1) continue;
      items.push({x,y:h,z,size:scale*(k===0?1:0.32+rockRand()*0.6),angle:rockRand()*6.28,tint:rockRand(),bush:false});
    }
  }
  return items;
}
