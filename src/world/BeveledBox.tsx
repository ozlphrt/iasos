import { useMemo } from 'react';
import type * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { computeScaledBevel, createBeveledBoxGeometry } from './architecturalGeometries.ts';

const beveledBoxCache = new Map<string, THREE.BufferGeometry>();

/**
 * Returns a shared, cached 3-axis beveled box geometry matching exact outer dimensions
 * `(w, h, d)` with zero per-frame allocations and zero extra draw calls.
 */
export function getCachedBeveledBoxGeometry(
  w: number,
  h: number,
  d: number,
  bevel?: number,
  segments = 1
): THREE.BufferGeometry {
  const b =
    bevel !== undefined
      ? Math.min(bevel, Math.min(w, h, d) * 0.22)
      : computeScaledBevel(w, h, d);
  const key = `${w.toFixed(3)}|${h.toFixed(3)}|${d.toFixed(3)}|${b.toFixed(4)}|${segments}`;
  const existing = beveledBoxCache.get(key);
  if (existing) return existing;
  const geo = createBeveledBoxGeometry(w, h, d, b, segments);
  beveledBoxCache.set(key, geo);
  return geo;
}

export interface BeveledBoxBatchItem {
  pos: [number, number, number];
  size: [number, number, number];
  rot?: [number, number, number];
  bevel?: number;
  segments?: number;
}

/**
 * Merges static same-material beveled boxes into one draw call.
 * Caller is responsible for disposing the returned geometry on unmount/rebuild.
 */
export function mergeBeveledBoxes(
  items: ReadonlyArray<BeveledBoxBatchItem>,
  defaultBevel?: number,
  defaultSegments = 1
): THREE.BufferGeometry | null {
  if (items.length === 0) return null;
  const parts: THREE.BufferGeometry[] = [];
  for (const it of items) {
    const [w, h, d] = it.size;
    const b =
      it.bevel !== undefined
        ? Math.min(it.bevel, Math.min(w, h, d) * 0.22)
        : defaultBevel !== undefined
          ? Math.min(defaultBevel, Math.min(w, h, d) * 0.22)
          : computeScaledBevel(w, h, d);
    const raw = createBeveledBoxGeometry(w, h, d, b, it.segments ?? defaultSegments);
    const g = raw.index ? raw.toNonIndexed() : raw;
    if (g !== raw) raw.dispose();
    if (it.rot) {
      if (it.rot[0]) g.rotateX(it.rot[0]);
      if (it.rot[1]) g.rotateY(it.rot[1]);
      if (it.rot[2]) g.rotateZ(it.rot[2]);
    }
    g.translate(it.pos[0], it.pos[1], it.pos[2]);
    // Keep strictly position/normal/uv so mergeGeometries never rejects attribute mismatch
    for (const key of Object.keys(g.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'uv') {
        g.deleteAttribute(key);
      }
    }
    parts.push(g);
  }
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (merged) merged.computeBoundingSphere();
  return merged;
}

/**
 * Drop-in replacement for `<boxGeometry args={[w, h, d]} />` on architectural stonework,
 * adding subtle object-scaled 3-axis bevels while preserving exact outer bounds & colliders.
 */
export function BeveledBox({
  args,
  bevel,
  segments = 1,
}: {
  args: [number, number, number];
  bevel?: number;
  segments?: number;
}) {
  const [w, h, d] = args;
  const geo = useMemo(
    () => getCachedBeveledBoxGeometry(w, h, d, bevel, segments),
    [w, h, d, bevel, segments]
  );
  return <primitive object={geo} attach="geometry" />;
}
