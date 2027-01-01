import * as THREE from 'three';
import type { ObbCollider } from '../navigation/collisionEngine.ts';
import { ROUTES } from '../data/siteData.ts';
import { BUILDABLE_ZONES, EXCLUSION_ZONES, distancePointToSegment, minDistanceToCityWalls, overlapsRect, signedDistanceToTheatre } from './cityBlockouts.ts';
import { createSeededRandom } from './coordinates.ts';
import { valueNoise2D } from './seededNoise.ts';
import { sampleTerrainHeight } from './terrain.ts';

// Photo-guided relief on the peninsula. These are inferred exposures, not surveyed features.
const protectedAreas = [...BUILDABLE_ZONES, ...EXCLUSION_ZONES.filter(z => z.id !== 'excl-acropolis')];
function clearOfStructures(x: number, z: number) {
  if (signedDistanceToTheatre(x, z) < 5.0) return false;
  if (protectedAreas.some(r => overlapsRect(x - 6, x + 6, z - 6, z + 6, r))) return false;
  if (minDistanceToCityWalls(x, z) < 7) return false;
  return !ROUTES.some(r => r.points.some((p, i) => {
    const q = r.points[i + 1];
    return q && distancePointToSegment(x, z, p.x, p.z, q.x, q.z) < 6 + r.widthMeters / 2;
  }));
}

export function buildRockLedges(terrain: THREE.BufferGeometry) {
  const { position, normal } = terrain.attributes;
  const random = createSeededRandom(7319);
  const vertices: number[] = [];
  const colors: number[] = [];
  function shade(light: number) {
    colors.push(light, light, light);
  }
  const colliders: ObbCollider[] = [];
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), z = position.getZ(i);
    const slope = 1 - normal.getY(i);
    if (x < -50 || x > 390 || z < 60 || z > 620 || position.getY(i) < 6 || slope < 0.038) continue;
    const patch = valueNoise2D(x / 32, z / 32, 682);
    if (random() > Math.min(0.32, (slope - 0.03) * 2.1) * (0.10 + patch)) continue;
    const angle = Math.atan2(normal.getX(i), normal.getZ(i)) + (random() - 0.5) * 0.48;
    const nx = Math.sin(angle), nz = Math.cos(angle);
    const height = Math.min(3.8, 0.45 + slope * 12) * (0.6 + random() * 0.65);
    // Adjacent fractured blocks share bedding direction and vary in depth and weathering.
    const count = 2 + Math.floor(random() * 4);
    let along = -count * 1.7;
    for (let b = 0; b < count; b++) {
      // Keep silhouette changes independent of the distribution of exposures.
      const shape = createSeededRandom(104729 + i * 7 + b);
      const form = shape();
      const slab = form < 0.3;
      const w = slab ? 2.45 + shape() * 1.35 : 0.85 + shape() * 2.1;
      const d = 0.75 + shape() * (slab ? 1.05 : 1.85);
      const offset = (random() - 0.5) * 3;
      const cx = x + nz * (along + w) + nx * offset;
      const cz = z - nx * (along + w) + nz * offset;
      along += w * 1.85;
      if (!clearOfStructures(cx, cz)) continue;
      const y = sampleTerrainHeight(cx, cz);
      if (y < 5 || sampleTerrainHeight(cx - nx * d, cz - nz * d) - sampleTerrainHeight(cx + nx * d, cz + nz * d) < d * 0.46) continue;
      // Limit exposed height by the shorter footprint axis, even on steep slopes.
      const h = Math.min(1.95, 0.82*Math.min(w,d), height * (slab ? 0.26 + shape()*0.4 : 0.34 + shape()*0.76));
      const sides = 5 + Math.floor(shape() * 6);
      const phase = shape() * Math.PI * 2;
      const rim = Array.from({ length: sides }, (_, j) => {
        const a = phase + (j + (shape()-0.5)*0.44) * Math.PI * 2 / sides;
        const u = Math.cos(a), v = Math.sin(a);
        const radius = (0.74 + shape()*0.26) / Math.max(Math.abs(u), Math.abs(v));
        return [u*radius, v*radius];
      });
      const tilt = (shape()-0.5) * Math.min(0.62, h/w);
      const dip = Math.min(0.03 + shape()*0.26, 0.27*h/d);
      const crown = h * (0.02 + shape() * 0.07);
      colliders.push({
        kind: 'obb', id: 'ledge-' + colliders.length, featureId: 'acropolis-ridge',
        cx, cz, halfX: w, halfZ: d, rotY: angle, minY: y - 2.5,
        maxY: y + h + Math.max(crown, w*Math.abs(tilt) + d*dip + 0.06),
        blocksMovement: true,
      });
      // Each ring carries elevation, radius and ambient light reaching the recess.
      const rings = [[-2.5,1.08,0.58],[0,1,0.88]];
      const seams = h < 0.52 ? 0 : h > 1.25 && shape() < 0.48 ? 2 : 1;
      for (let s = 0; s < seams; s++) {
        const level = h * (s + 0.76 + shape()*0.48) / (seams + 1);
        const gap = Math.min(0.14, h*0.16);
        rings.push([level-gap,0.98,0.92], [level,0.62+shape()*0.16,0.16], [level+gap,0.96,0.84]);
      }
      rings.push([h, 0.68 + shape()*0.27, 1]);
      const lean = (shape()-0.5)*0.42;
      // Fractures pinch out on one side instead of encircling every block.
      const breakAngle = shape()*Math.PI*2;
      const exposure = rim.map(([a,c]) => Math.max(0, Math.min(1,
        0.48 + 0.52*(a*Math.cos(breakAngle)+c*Math.sin(breakAngle)) + (shape()-0.5)*0.4)));
      const light = (r: number, j: number) => r < 2 ? rings[r][2] : 1 - (1-rings[r][2])*exposure[j];
      const points = rings.map(([level, radius], r) => rim.map(([a,c], j) => {
        const scale = r > 1 && r < rings.length-1 ? 0.94 + (radius-0.94)*exposure[j] : radius;
        const rise = Math.max(0, level/h);
        const u = w * (a * scale + lean*rise + (shape()-0.5)*0.12);
        const v = d * (c * scale + (shape()-0.5)*0.13);
        return [cx + nz*u + nx*v, y + level + (a*w*tilt - c*d*dip)*rise + (shape()-0.5)*0.07, cz - nx*u + nz*v];
      }));
      for (let j = 0; j < rim.length; j++) {
        const k = (j + 1) % rim.length;
        for (let r = 1; r < rings.length; r++) {
          const lo = points[r - 1], hi = points[r];
          vertices.push(...lo[j], ...hi[j], ...hi[k], ...lo[j], ...hi[k], ...lo[k]);
          shade(light(r-1,j)); shade(light(r,j)); shade(light(r,k));
          shade(light(r-1,j)); shade(light(r,k)); shade(light(r-1,k));
        }
        const top = points[points.length - 1];
        vertices.push(cx + nz*w*lean, y + h + crown, cz - nx*w*lean, ...top[k], ...top[j]);
        shade(1); shade(1); shade(1);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return { geometry, colliders };
}
