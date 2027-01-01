import * as THREE from 'three';

export const VEG_TILE_SIZE = 90;
/** Smaller cluster tile size breaks up synchronized hillside LOD transitions without quadtree overhead (R8). */
export const VEG_CLUSTER_TILE_SIZE = 56;

/**
 * Deterministic per-cluster threshold stagger in [0.86, 1.14] (±14%) so adjacent
 * vegetation clusters transition gradually across approach distances instead of popping in unison.
 */
export function computeClusterThresholdStagger(tileX: number, tileZ: number): number {
  let h = Math.imul(tileX, 374761393) + Math.imul(tileZ, 668265263) + 1901;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  const u = ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  return 0.86 + u * 0.28;
}

/**
 * Pure symmetric hysteresis resolver for 3-tier vegetation LOD (`0` hero, `1` mid, `2` far/culled).
 * Guarantees strict deadband across both `0 <-> 1` and `1 <-> 2` boundaries.
 */
export function resolveClusterLodWithHysteresis(
  projPx: number,
  prevLod: 0 | 1 | 2 | undefined,
  lod0Px: number,
  lod1Px: number,
  stagger = 1.0,
  hysteresis = 0.18
): 0 | 1 | 2 {
  const t0Base = lod0Px * stagger;
  const t1Base = lod1Px * stagger;
  const h = Math.max(0, Math.min(0.45, hysteresis));
  if (prevLod === 0) {
    if (projPx >= t0Base * (1 - h)) return 0;
    return projPx >= t1Base * (1 - h) ? 1 : 2;
  }
  if (prevLod === 1) {
    if (projPx > t0Base * (1 + h)) return 0;
    if (projPx < t1Base * (1 - h)) return 2;
    return 1;
  }
  if (prevLod === 2) {
    if (projPx > t0Base * (1 + h)) return 0;
    if (projPx > t1Base * (1 + h)) return 1;
    return 2;
  }
  return projPx > t0Base ? 0 : projPx > t1Base ? 1 : 2;
}

export interface SpatialTile<T> {
  key: string;
  tileX: number;
  tileZ: number;
  items: T[];
  bounds: THREE.Box3;
  center: THREE.Vector3;
  radius: number;
}

/**
 * Buckets world-space instances into fixed spatial tiles with padded bounding boxes
 * so off-screen tiles (and their shadow casters near edges) can be culled cleanly.
 */
export function groupInstancesIntoSpatialTiles<T extends { x: number; y: number; z: number }>(
  items: T[],
  tileSize = VEG_TILE_SIZE,
  padXZ = 10,
  padY = 10
): SpatialTile<T>[] {
  const safeTile = Math.max(10, tileSize);
  const map = new Map<string, { tileX: number; tileZ: number; items: T[] }>();

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const tx = Math.floor(item.x / safeTile);
    const tz = Math.floor(item.z / safeTile);
    const key = `${tx},${tz}`;
    let bucket = map.get(key);
    if (!bucket) {
      bucket = { tileX: tx, tileZ: tz, items: [] };
      map.set(key, bucket);
    }
    bucket.items.push(item);
  }

  const tiles: SpatialTile<T>[] = [];
  for (const [key, bucket] of map) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;

    for (let i = 0; i < bucket.items.length; i++) {
      const it = bucket.items[i];
      if (it.x < minX) minX = it.x;
      if (it.x > maxX) maxX = it.x;
      if (it.y < minY) minY = it.y;
      if (it.y > maxY) maxY = it.y;
      if (it.z < minZ) minZ = it.z;
      if (it.z > maxZ) maxZ = it.z;
    }

    const bounds = new THREE.Box3(
      new THREE.Vector3(minX - padXZ, minY - 1, minZ - padXZ),
      new THREE.Vector3(maxX + padXZ, maxY + padY, maxZ + padXZ)
    );
    const center = new THREE.Vector3();
    bounds.getCenter(center);
    const size = new THREE.Vector3();
    bounds.getSize(size);
    const radius = size.length() * 0.5;

    tiles.push({
      key,
      tileX: bucket.tileX,
      tileZ: bucket.tileZ,
      items: bucket.items,
      bounds,
      center,
      radius,
    });
  }

  return tiles;
}

export function isTileInFrustum(tile: SpatialTile<unknown>, frustum: THREE.Frustum): boolean {
  return frustum.intersectsBox(tile.bounds);
}

export function filterVisibleTiles<T>(
  tiles: SpatialTile<T>[],
  frustum: THREE.Frustum
): SpatialTile<T>[] {
  const out: SpatialTile<T>[] = [];
  for (let i = 0; i < tiles.length; i++) {
    if (isTileInFrustum(tiles[i], frustum)) out.push(tiles[i]);
  }
  return out;
}
