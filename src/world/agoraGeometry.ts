import type { BoxCollider, CylinderCollider } from '../navigation/collisionEngine.ts';
import type { HistoricalLayer } from '../data/schemas.ts';

/**
 * Agora civic square layout anchored to published measurements from
 * docs/IASOS_MEASURED_GEOMETRY.md (Sources A/B/C/F: Berti 2015, Baldoni et al. 2004,
 * Bianchi/Attanasio/Prochaska, Masturzo 1995):
 *   AG-01: East portico columns = 4.14 m
 *   AG-02: East portico elevation = 6.17 m (entablature top, not roof ridge)
 *   AG-03: West portico depth = 7.25 m
 *   AG-04: East portico depth = 7.40 m
 *   AG-07: Preserved W back wall portion = 4.40 m
 *   AG-08: W back-wall marble dado height = 1.30 m
 *   NK-01: Central Agora Naiskos exterior = 2.454 × 2.144 m (at -8.5, -4.5)
 */

export const AGORA_METRICS = {
  baseY: 4.5,
  outerHalf: 24.0,
  colLineHalf: 16.5,
  colHeight: 4.14, // AG-01 published East portico column height
  eastElevationTop: 6.17, // AG-02 published East portico elevation
  westStoaDepth: 7.25, // AG-03
  eastStoaDepth: 7.40, // AG-04
  westWallSurvivingH: 4.40, // AG-07
  westMarbleDadoH: 1.30, // AG-08
  colRadius: 0.34,
  colSpacing: 3.3,
  stoaDepth: 7.32,
  wallHeight: 5.07,
  roofTopY: 4.5 + 7.2,
  portalHalfWidth: 4.2,
  // Central Agora Naiskos a Edicola (NK-01..07, Masturzo 1995, E24)
  naiskosX: -8.5,
  naiskosZ: -4.5,
  naiskosExtW: 2.454,
  naiskosExtD: 2.144,
  naiskosInnerW: 1.886,
  naiskosInnerD: 1.867,
  naiskosOrthostatH: 3.130,
  naiskosArchitraveH: 0.285,
  naiskosBaseMouldH: 0.145,
  naiskosStepRise: 0.196,
  naiskosStepTread: 0.303,
} as const;

export interface ColumnPos {
  x: number;
  z: number;
}

export function getAgoraColumnPositions(): ColumnPos[] {
  const cols: ColumnPos[] = [];
  const L = AGORA_METRICS.colLineHalf;
  const step = AGORA_METRICS.colSpacing;

  for (let x = -L; x <= L + 0.01; x += step) {
    const cx = Math.abs(x) < 0.01 ? 0 : x;
    if (Math.abs(cx) < AGORA_METRICS.portalHalfWidth - 0.8) continue;
    cols.push({ x: cx, z: -L });
    cols.push({ x: cx, z: L });
  }

  for (let z = -L + step; z <= L - step + 0.01; z += step) {
    const cz = Math.abs(z) < 0.01 ? 0 : z;
    if (Math.abs(cz) < 2.8) continue;
    cols.push({ x: -L, z: cz });
    cols.push({ x: L, z: cz });
  }

  return cols;
}

/** Inner column rows for the double-aisled North & South porticoes (Source B Pagello section + Source C). */
export function getAgoraInnerNSColumns(): ColumnPos[] {
  const cols: ColumnPos[] = [];
  const innerZ = 20.1;
  for (let x = -16.5; x <= 16.5 + 0.01; x += 6.6) {
    const cx = Math.abs(x) < 0.01 ? 0 : x;
    if (Math.abs(cx) < AGORA_METRICS.portalHalfWidth + 0.8) continue;
    cols.push({ x: cx, z: -innerZ });
    cols.push({ x: cx, z: innerZ });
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
  const sideOuter = AGORA_METRICS.outerHalf - 0.7;
  const sideSeg = sideOuter - sideP;
  const sideMid = sideP + sideSeg / 2;

  return [
    { id: 'agora-wall-n-w', cx: -mid, cz: -H, sizeX: segLen, sizeZ: 0.7 },
    { id: 'agora-wall-n-e', cx: mid, cz: -H, sizeX: segLen, sizeZ: 0.7 },
    { id: 'agora-wall-s-w', cx: -mid, cz: H, sizeX: segLen, sizeZ: 0.7 },
    { id: 'agora-wall-s-e', cx: mid, cz: H, sizeX: segLen, sizeZ: 0.7 },
    { id: 'agora-wall-w-n', cx: -H, cz: -sideMid, sizeX: 0.7, sizeZ: sideSeg },
    { id: 'agora-wall-w-s', cx: -H, cz: sideMid, sizeX: 0.7, sizeZ: sideSeg },
    { id: 'agora-wall-e-n', cx: H, cz: -sideMid, sizeX: 0.7, sizeZ: sideSeg },
    { id: 'agora-wall-e-s', cx: H, cz: sideMid, sizeX: 0.7, sizeZ: sideSeg },
  ];
}

export function getAgoraColliders(layer: HistoricalLayer): Array<BoxCollider | CylinderCollider> {
  const result: Array<BoxCollider | CylinderCollider> = [];
  if (layer === 'evidence_now') {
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

  // Measured Central Agora Naiskos a Edicola collider (well clear of central x=0 walk axis!)
  result.push({
    id: 'agora-naiskos-cella',
    kind: 'box',
    minX: AGORA_METRICS.naiskosX - AGORA_METRICS.naiskosExtW / 2 - 0.3,
    maxX: AGORA_METRICS.naiskosX + AGORA_METRICS.naiskosExtW / 2 + 0.3,
    minY: AGORA_METRICS.baseY,
    maxY: AGORA_METRICS.baseY + 4.0,
    minZ: AGORA_METRICS.naiskosZ - AGORA_METRICS.naiskosExtD / 2 - 0.3,
    maxZ: AGORA_METRICS.naiskosZ + AGORA_METRICS.naiskosExtD / 2 + 0.3,
    blocksMovement: true,
    featureId: 'agora-naiskos',
  });

  return result;
}
