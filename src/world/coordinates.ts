import type { SpatialReference } from '../data/schemas.ts';

/**
 * Single authoritative local-metric coordinate convention for Iasos 150 CE:
 *   +X = East (metres)
 *   +Y = Up   (metres)
 *   -Z = North (metres)   (+Z = South)
 *   Heading = clockwise degrees from true north (0 = North/-Z, 90 = East/+X, 180 = South/+Z, 270 = West/-X).
 */

export const DEG2RAD = Math.PI / 180;
export const RAD2DEG = 180 / Math.PI;

export function normalizeHeadingDeg(deg: number): number {
  const m = deg % 360;
  return m < 0 ? m + 360 : m;
}

/** Unit horizontal forward vector in local scene space (+X east, -Z north) for clockwise heading from north. */
export function forwardVectorFromHeadingDeg(headingDeg: number): { x: number; z: number } {
  const rad = headingDeg * DEG2RAD;
  return {
    x: Math.sin(rad),
    z: -Math.cos(rad),
  };
}

/** Unit horizontal right vector (+90 deg clockwise from forward). */
export function rightVectorFromHeadingDeg(headingDeg: number): { x: number; z: number } {
  const rad = (headingDeg + 90) * DEG2RAD;
  return {
    x: Math.sin(rad),
    z: -Math.cos(rad),
  };
}

/** Clockwise heading in [0, 360) from horizontal vector (dx, dz). */
export function headingDegFromVector(dx: number, dz: number): number {
  return normalizeHeadingDeg(Math.atan2(dx, -dz) * RAD2DEG);
}

export function compassCardinal(headingDeg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round(normalizeHeadingDeg(headingDeg) / 45) % 8;
  return dirs[idx];
}

export interface LocalPoint {
  x: number;
  y: number;
  z: number;
}

export interface ProjectedPoint {
  easting: number;
  northing: number;
  elevation: number;
}

/**
 * Convert projected metric coordinates (e.g. UTM 35N) into local scene coordinates.
 * Returns null explicitly if the spatial reference origin is unresolved (never silently substitutes 0).
 */
export function projectedToLocal(
  pt: ProjectedPoint,
  ref: SpatialReference
): LocalPoint | null {
  if (
    ref.originEasting === null ||
    ref.originNorthing === null ||
    ref.originElevation === null
  ) {
    return null;
  }
  return {
    x: pt.easting - ref.originEasting,
    y: pt.elevation - ref.originElevation,
    z: -(pt.northing - ref.originNorthing),
  };
}

/**
 * Inverse transform from local scene coordinates back to projected metric coordinates.
 * Returns null explicitly if the spatial reference origin is unresolved.
 */
export function localToProjected(
  pt: LocalPoint,
  ref: SpatialReference
): ProjectedPoint | null {
  if (
    ref.originEasting === null ||
    ref.originNorthing === null ||
    ref.originElevation === null
  ) {
    return null;
  }
  return {
    easting: pt.x + ref.originEasting,
    northing: -pt.z + ref.originNorthing,
    elevation: pt.y + ref.originElevation,
  };
}

/** Horizontal Euclidean distance in metres. */
export function distance2D(
  a: { x: number; z: number },
  b: { x: number; z: number }
): number {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

/** 3D Euclidean distance in metres. */
export function distance3D(a: LocalPoint, b: LocalPoint): number {
  return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
}

/** Deterministic PRNG (Mulberry32) for repeatable procedural textures & constrained housing. */
export function createSeededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
