/**
 * Shared rigid 2D transform aligning the Iasos Civic Core (Agora, North Propylon,
 * SE Tripartite Building, Bouleuterion & elongated South Agora) and Villa I to the
 * archived iasos.org Missione Archeologica Italiana map & Spanu 2013 Fig. 1 (E30).
 *
 * Right-handed Y-up (+X east, +Y up, +Z south):
 *   A rotation of `rotY = -28.9°` around +Y rotates North (0, -1) clockwise toward
 *   NNE (+0.483, -0.875), matching the 28.9° CW civic axis documented in
 *   docs/IASOS_REGISTERED_SITE_GEOMETRY.md.
 */

export const CIVIC_PIVOT_X = 0;
export const CIVIC_PIVOT_Z = 28.0;
export const CIVIC_HEADING_OFFSET_DEG = 28.9;
export const CIVIC_ROT_Y = (-CIVIC_HEADING_OFFSET_DEG * Math.PI) / 180;

export const VILLA_HEADING_OFFSET_DEG = 20.0;
export const VILLA_ROT_Y = (-VILLA_HEADING_OFFSET_DEG * Math.PI) / 180;

export function rotatePointAround(
  x: number,
  z: number,
  pivotX: number,
  pivotZ: number,
  rotY: number
): { x: number; z: number } {
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  const dx = x - pivotX;
  const dz = z - pivotZ;
  return {
    x: pivotX + dx * cos + dz * sin,
    z: pivotZ - dx * sin + dz * cos,
  };
}

export function invRotatePointAround(
  x: number,
  z: number,
  pivotX: number,
  pivotZ: number,
  rotY: number
): { x: number; z: number } {
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  const dx = x - pivotX;
  const dz = z - pivotZ;
  return {
    x: pivotX + dx * cos - dz * sin,
    z: pivotZ + dx * sin + dz * cos,
  };
}

export function civicLocalToWorld(lx: number, lz: number): { x: number; z: number } {
  return rotatePointAround(lx, lz, CIVIC_PIVOT_X, CIVIC_PIVOT_Z, CIVIC_ROT_Y);
}

export function worldToCivicLocal(wx: number, wz: number): { x: number; z: number } {
  return invRotatePointAround(wx, wz, CIVIC_PIVOT_X, CIVIC_PIVOT_Z, CIVIC_ROT_Y);
}
