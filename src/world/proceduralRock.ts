import * as THREE from 'three';
import { MeshBuilder, clamp, hash01, lerp, rngFrom, smoothstep, valueNoise3, type V3 } from './proceduralKit.ts';
import { geoParamsKey, type GeoParams } from './geoParams.ts';

/**
 * Fractured Carian limestone boulders: a convex-ish solid carved by random cleavage planes,
 * then given bedding-plane strata (ledges, overhangs, per-layer lateral offsets), a flattened
 * ground-contact base and low-amplitude surface noise. Flat shaded + per-face vertex colour so
 * each rock reads as split rock rather than a smoothed egg. Five variants x two LODs.
 */

export const ROCK_VARIANT_COUNT = 5;

export interface RockGeometrySet {
  near: THREE.BufferGeometry;
  far: THREE.BufferGeometry;
}

interface RockShape {
  cuts: Array<{ n: V3; d: number }>;
  scale: V3;
  layer: number;
  floorY: number;
}

function makeShape(variant: number, seed: number): RockShape {
  const rng = rngFrom((Math.imul(seed | 0, 2654435761) ^ Math.imul(variant + 11, 40503) ^ 0xa5a5) >>> 0);
  const cuts: Array<{ n: V3; d: number }> = [];
  const nc = 7 + Math.floor(rng() * 5);
  for (let i = 0; i < nc; i++) {
    const phi = rng() * Math.PI * 2;
    const cy = (rng() - 0.5) * 1.5; // bias away from poles so strata read horizontally
    const rr = Math.sqrt(Math.max(0, 1 - cy * cy));
    cuts.push({ n: [Math.cos(phi) * rr, cy, Math.sin(phi) * rr], d: 0.56 + rng() * 0.28 });
  }
  return {
    cuts,
    scale: [1.0 + (rng() - 0.3) * 0.35, 0.62 + rng() * 0.26, 0.86 + rng() * 0.3],
    layer: 0.26 + rng() * 0.12,
    floorY: -(0.36 + rng() * 0.08),
  };
}

function deform(p0: V3, shape: RockShape, variant: number, seed: number, irr: number, strata: number): V3 {
  let [x, y, z] = p0;
  for (const c of shape.cuts) {
    const k = x * c.n[0] + y * c.n[1] + z * c.n[2] - c.d;
    if (k > 0) {
      x -= k * c.n[0];
      y -= k * c.n[1];
      z -= k * c.n[2];
    }
  }
  x *= shape.scale[0];
  y *= shape.scale[1];
  z *= shape.scale[2];
  // bedding-plane strata: stepped ledges with per-layer lateral offset and slight overhang
  if (strata > 0) {
    const yy = y / shape.layer;
    const k = Math.floor(yy);
    const fr = yy - k;
    const step = smoothstep(0.32, 0.68, fr);
    const yNew = (k + lerp(fr, step, 0.58 * strata)) * shape.layer;
    const lat = 1 + (hash01(seed, variant, k, 3) - 0.5) * 0.16 * irr * strata - 0.05 * fr * strata;
    x *= lat;
    z *= lat;
    y = yNew;
  }
  if (y < shape.floorY) y = shape.floorY;
  const nz = valueNoise3(x * 3.3 + variant * 7.1, y * 3.3, z * 3.3, seed & 0xffff) - 0.5;
  const nm = 1 + nz * 0.09 * irr;
  return [x * nm, y, z * nm];
}

function buildOne(variant: number, params: GeoParams, seed: number, lod: 0 | 1): THREE.BufferGeometry {
  const shape = makeShape(variant, seed);
  const irr = params.irregularity;
  // Crisp angular cleaved Carian limestone facets (180 tris near / 30 tris far, ratio 6.0× > 5)
  const ico = lod === 0 ? new THREE.IcosahedronGeometry(1, 2) : new THREE.SphereGeometry(1, 5, 4).toNonIndexed();
  const pos = ico.attributes.position as THREE.BufferAttribute;
  const b = new MeshBuilder();
  const strata = lod === 0 ? 1 : 0.85;
  const P: V3[] = [];
  for (let i = 0; i < pos.count; i++) {
    const p0: V3 = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    P.push(deform(p0, shape, variant, seed, irr, strata));
  }
  const colorOf = (cy: number, nx: number): V3 => {
    const layer = Math.floor(cy / shape.layer);
    // Pale weathered silver-grey Carian limestone matching ledgeRock with baked basal AO darkening
    const tone = 0.88 + 0.18 * hash01(seed, variant, layer, 17);
    const ao = 0.68 + 0.32 * smoothstep(shape.floorY, shape.floorY + 0.45, cy);
    const cool = 0.96 + 0.04 * nx;
    return [tone * ao * cool * 1.02, tone * ao * 1.00, tone * ao * (0.96 - 0.03 * nx)];
  };
  for (let i = 0; i < pos.count; i += 3) {
    const a = P[i];
    const c = P[i + 1];
    const d = P[i + 2];
    const cen: V3 = [(a[0] + c[0] + d[0]) / 3, (a[1] + c[1] + d[1]) / 3, (a[2] + c[2] + d[2]) / 3];
    const nx = valueNoise3(cen[0] * 1.7, cen[1] * 1.7, cen[2] * 1.7, variant + 31) - 0.5;
    b.setColor(...colorOf(cen[1], nx));
    b.tri(a, c, d, cen);
  }
  ico.dispose();
  return b.build();
}

const cache = new Map<string, RockGeometrySet[]>();
export const rockGenStats = { builds: 0 };

export function getRockGeometrySet(seed: number, params: GeoParams): RockGeometrySet[] {
  const key = geoParamsKey(seed, params);
  const hit = cache.get(key);
  if (hit) return hit;
  rockGenStats.builds += 1;
  const set: RockGeometrySet[] = [];
  for (let v = 0; v < ROCK_VARIANT_COUNT; v++) {
    set.push({ near: buildOne(v, params, seed, 0), far: buildOne(v, params, seed, 1) });
  }
  cache.set(key, set);
  while (cache.size > 2) {
    const first = cache.keys().next().value as string;
    for (const s of cache.get(first) ?? []) {
      s.near.dispose();
      s.far.dispose();
    }
    cache.delete(first);
  }
  return set;
}

export interface RockItem {
  x: number;
  y: number;
  z: number;
  yaw: number;
  sx: number;
  sy: number;
  sz: number;
  variant: number;
}

/**
 * Turns seeded boulder placements into scatter clusters: a parent rock plus 0-3 scree fragments that sit
 * on the terrain in its downslope lee, so rocks read as weathered outcrops, not isolated eggs.
 */
export function buildRockItems(
  boulders: Array<{ x: number; y: number; z: number; scaleX: number; scaleY: number; scaleZ: number; rotY: number }>,
  seed: number,
  irr: number,
  sampleY: (x: number, z: number) => number
): RockItem[] {
  const out: RockItem[] = [];
  boulders.forEach((bd, i) => {
    const r = rngFrom((Math.imul(seed | 0, 1597334677) ^ Math.imul(i + 1, 2654435761)) >>> 0);
    const variant = Math.floor(r() * ROCK_VARIANT_COUNT) % ROCK_VARIANT_COUNT;
    const sink = 0.08 * bd.scaleY;
    out.push({
      x: bd.x,
      y: bd.y - sink,
      z: bd.z,
      yaw: bd.rotY,
      sx: bd.scaleX * 0.95,
      sy: bd.scaleX * 0.95 * clamp(bd.scaleY / bd.scaleX, 0.8, 1.5),
      sz: bd.scaleZ * 0.95,
      variant,
    });
    const nScree = Math.round(r() * 3 * Math.min(1.2, 0.4 + irr * 0.6));
    for (let s = 0; s < nScree; s++) {
      const ang = r() * Math.PI * 2;
      const dist = (0.7 + r() * 1.2) * bd.scaleX;
      const sx = bd.x + Math.cos(ang) * dist;
      const sz = bd.z + Math.sin(ang) * dist;
      const k = 0.18 + r() * 0.26;
      out.push({
        x: sx,
        y: sampleY(sx, sz) - 0.03,
        z: sz,
        yaw: r() * Math.PI * 2,
        sx: bd.scaleX * k,
        sy: bd.scaleY * k * (0.7 + r() * 0.5),
        sz: bd.scaleZ * k,
        variant: Math.floor(r() * ROCK_VARIANT_COUNT) % ROCK_VARIANT_COUNT,
      });
    }
  });
  return out;
}

/**
 * Single crisp, low-poly cleaved Carian limestone scree stone (20 tris, flat-shaded facets,
 * flattened ground-contact base, pale silver-grey limestone vertex colors with baked basal AO)
 * for sparse 20–60 cm near-camera instanced accents transitioning into baked terrain cobbles.
 */
export function createScreeStoneGeometry(seed = 701): THREE.BufferGeometry {
  const rng = rngFrom((Math.imul(seed | 0, 2654435761) ^ 0x9e3779b9) >>> 0);
  const cuts: Array<{ n: V3; d: number }> = [];
  for (let i = 0; i < 6; i++) {
    const phi = (i / 6) * Math.PI * 2 + (rng() - 0.5) * 0.55;
    const cy = (rng() - 0.5) * 1.35;
    const rr = Math.sqrt(Math.max(0, 1 - cy * cy));
    cuts.push({ n: [Math.cos(phi) * rr, cy, Math.sin(phi) * rr], d: 0.52 + rng() * 0.30 });
  }
  const ico = new THREE.IcosahedronGeometry(1, 0);
  const pos = ico.attributes.position as THREE.BufferAttribute;
  const b = new MeshBuilder();
  const P: V3[] = [];
  const floorY = -0.34;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    for (const c of cuts) {
      const k = x * c.n[0] + y * c.n[1] + z * c.n[2] - c.d;
      if (k > 0) {
        x -= k * c.n[0];
        y -= k * c.n[1];
        z -= k * c.n[2];
      }
    }
    x *= 1.18;
    y *= 0.62;
    z *= 0.86;
    if (y < floorY) y = floorY;
    P.push([x, y, z]);
  }
  for (let i = 0; i < P.length; i += 3) {
    const a = P[i];
    const c = P[i + 1];
    const d = P[i + 2];
    const cen: V3 = [(a[0] + c[0] + d[0]) / 3, (a[1] + c[1] + d[1]) / 3, (a[2] + c[2] + d[2]) / 3];
    const ao = 0.66 + 0.34 * smoothstep(floorY, floorY + 0.42, cen[1]);
    const faceTone = 0.90 + 0.14 * hash01(seed, i, 7, 13);
    b.setColor(faceTone * ao * 1.01, faceTone * ao * 0.99, faceTone * ao * 0.94);
    b.tri(a, c, d, cen);
  }
  ico.dispose();
  return b.build();
}
