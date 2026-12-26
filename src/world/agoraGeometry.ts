import type { BoxCollider, CylinderCollider } from '../navigation/collisionEngine.ts';
import type { HistoricalLayer } from '../data/schemas.ts';

/**
 * Agora civic square layout (provisional 48 × 48 m outer envelope pending E09 survey vector).
 * Oriented cleanly in local metres centered at (0, 3.0, 0):
 *   - Open central marble plaza: x in [-16.5, 16.5], z in [-16.5, 16.5]
 *   - Four shaded stoa colonnade walkways: depth 5.5 m behind column line at ±16.5
 *   - Wide central openings on North (z=-24) and South (z=+24, toward Bouleuterion)
 *   - Side openings on West (x=-24, toward Western Harbour) and East (x=+24, toward East Gate)
 */

export const AGORA_METRICS = {
  baseY: 4.5,
  outerHalf: 24.0,
  colLineHalf: 16.5,
  colHeight: 4.8,
  colRadius: 0.34,
  colSpacing: 3.3,
  stoaDepth: 6.8,
  wallHeight: 5.8,
  roofTopY: 4.5 + 7.2,
  portalHalfWidth: 4.2,
} as const;

export interface ColumnPos {
  x: number;
  z: number;
}

export function getAgoraColumnPositions(): ColumnPos[] {
  const cols: ColumnPos[] = [];
  const L = AGORA_METRICS.colLineHalf;
  const step = AGORA_METRICS.colSpacing;

  // North & South rows (skip central portal gap for clean arrival/Bouleuterion axis)
  for (let x = -L; x <= L + 0.01; x += step) {
    const cx = Math.abs(x) < 0.01 ? 0 : x;
    if (Math.abs(cx) < AGORA_METRICS.portalHalfWidth - 0.8) continue;
    cols.push({ x: cx, z: -L });
    cols.push({ x: cx, z: L });
  }

  // West & East rows (skip corners already placed + side portals)
  for (let z = -L + step; z <= L - step + 0.01; z += step) {
    const cz = Math.abs(z) < 0.01 ? 0 : z;
    if (Math.abs(cz) < 2.8) continue;
    cols.push({ x: -L, z: cz });
    cols.push({ x: L, z: cz });
  }

  return cols;
}

export interface AgoraWallSpec {
  id: string;
  cx: number;
  cz: number;
  sizeX: number;
  sizeZ: number;
}

export function getAgoraBackWalls(): AgoraWallSpec[] {
  const H = AGORA_METRICS.outerHalf - 0.35;
  const p = AGORA_METRICS.portalHalfWidth;
  const segLen = AGORA_METRICS.outerHalf - p;
  const mid = p + segLen / 2;
  const sideP = 3.0;
  // Trim W/E back walls strictly inside N/S back walls (zero corner overlap)
  const sideOuter = AGORA_METRICS.outerHalf - 0.7;
  const sideSeg = sideOuter - sideP;
  const sideMid = sideP + sideSeg / 2;

  return [
    // North stoa back wall (central arrival opening)
    { id: 'agora-wall-n-w', cx: -mid, cz: -H, sizeX: segLen, sizeZ: 0.7 },
    { id: 'agora-wall-n-e', cx: mid, cz: -H, sizeX: segLen, sizeZ: 0.7 },
    // South stoa back wall (central opening leading to Bouleuterion)
    { id: 'agora-wall-s-w', cx: -mid, cz: H, sizeX: segLen, sizeZ: 0.7 },
    { id: 'agora-wall-s-e', cx: mid, cz: H, sizeX: segLen, sizeZ: 0.7 },
    // West stoa back wall (opening toward Western Harbour)
    { id: 'agora-wall-w-n', cx: -H, cz: -sideMid, sizeX: 0.7, sizeZ: sideSeg },
    { id: 'agora-wall-w-s', cx: -H, cz: sideMid, sizeX: 0.7, sizeZ: sideSeg },
    // East stoa back wall (opening toward East Gate / Theatre route)
    { id: 'agora-wall-e-n', cx: H, cz: -sideMid, sizeX: 0.7, sizeZ: sideSeg },
    { id: 'agora-wall-e-s', cx: H, cz: sideMid, sizeX: 0.7, sizeZ: sideSeg },
  ];
}

export function getAgoraColliders(layer: HistoricalLayer): Array<BoxCollider | CylinderCollider> {
  const result: Array<BoxCollider | CylinderCollider> = [];
  if (layer === 'evidence_now') {
    // In Evidence mode, standing colonnade roofs/walls are lowered to knee-height curbs (walkable)
    return result;
  }

  for (const w of getAgoraBackWalls()) {
    result.push({
      id: w.id,
      kind: 'box',
      minX: w.cx - w.sizeX / 2,
      maxX: w.cx + w.sizeX / 2,
      minY: AGORA_METRICS.baseY - 0.5,
      maxY: AGORA_METRICS.baseY + AGORA_METRICS.wallHeight,
      minZ: w.cz - w.sizeZ / 2,
      maxZ: w.cz + w.sizeZ / 2,
      blocksMovement: true,
      featureId: 'agora',
    });
  }

  getAgoraColumnPositions().forEach((c, idx) => {
    result.push({
      id: `agora-col-${idx}`,
      kind: 'cylinder',
      cx: c.x,
      cz: c.z,
      radius: AGORA_METRICS.colRadius + 0.04,
      minY: AGORA_METRICS.baseY,
      maxY: AGORA_METRICS.baseY + AGORA_METRICS.colHeight,
      blocksMovement: true,
      featureId: 'agora',
    });
  });

  return result;
}
