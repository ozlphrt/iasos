import { useMemo } from 'react';
import type * as THREE from 'three';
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
  segments = 2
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

/**
 * Drop-in replacement for `<boxGeometry args={[w, h, d]} />` on architectural stonework,
 * adding subtle object-scaled 3-axis bevels while preserving exact outer bounds & colliders.
 */
export function BeveledBox({
  args,
  bevel,
  segments = 2,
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
