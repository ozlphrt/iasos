import type { BoxCollider, CylinderCollider } from '../navigation/collisionEngine.ts';
import type { HistoricalLayer } from '../data/schemas.ts';

/**
 * Roman Agora civic square layout scaled to Spanu 2013 Fig. 1 (E30, 0–100 m bar)
 * and Berti 2015 / Baldoni et al. / Bianchi et al. / Masturzo 1995 (E19–E21, E24):
 *   E30: Inner open courtyard (stylobate edge) = 62 × 82 m (x ∈ [-13, 49], z ∈ [-67, 15])
 *   E30: Outer ancient walled Agora area = 87 × 107 m
 *   E30: North & South double-aisled stoas = 13.5 m deep (with square inner support piers)
 *   E30: Bouleuterion sits behind the SW corner of the South Stoa (facade k = 25.644 m at z = 28.0)
 *   E30: Tripartite Building sits east of SE Agora corner (~14 × 23 m at x = 69, z = 15)
 *   AG-01: East portico columns = 4.14 m
 *   AG-02: East portico elevation = 6.17 m (entablature top, not roof ridge)
 *   AG-03: West portico depth = 7.25 m
 *   AG-04: East portico depth = 7.40 m
 *   AG-07: Preserved W back wall portion = 4.40 m
 *   AG-08: W back-wall marble dado height = 1.30 m
 *   NK-01: Central Agora Naiskos exterior = 2.454 × 2.144 m (at 4.0, -34.0)
 */

export const AGORA_METRICS = {
  centerX: 18.0,
  centerZ: -26.0,
  baseY: 4.5,
  // Spanu 2013 Fig. 1 (E30) scaled boundaries
  courtWidthEW: 62.0,
  courtLengthNS: 82.0,
  outerWidthEW: 87.0,
  outerLengthNS: 107.0,
  courtMinX: -13.0,
  courtMaxX: 49.0,
  courtMinZ: -67.0,
  courtMaxZ: 15.0,
  westStoaDepth: 7.25, // AG-03
  eastStoaDepth: 7.40, // AG-04
  northStoaDepth: 13.5, // E30 double-aisled
  southStoaDepth: 13.5, // E30 double-aisled
  // Outer back-wall edge coordinates (matching stoa depths)
  outerMinX: -20.25,
  outerMaxX: 56.40,
  outerMinZ: -80.50,
  outerMaxZ: 28.00,
  // Vertical order metrics (E19)
  colHeight: 4.14, // AG-01
  eastElevationTop: 6.17, // AG-02
  westWallSurvivingH: 4.40, // AG-07
  westMarbleDadoH: 1.30, // AG-08
  colRadius: 0.34,
  colSpacing: 3.45,
  wallHeight: 5.07,
  roofTopY: 4.5 + 7.2,
  portalHalfWidth: 4.2,
  // Central Agora Naiskos a Edicola (NK-01..07, Masturzo 1995, E24 — well west of x=18 axis)
  naiskosX: 4.0,
  naiskosZ: -34.0,
  naiskosExtW: 2.454,
  naiskosExtD: 2.144,
  naiskosInnerW: 1.886,
  naiskosInnerD: 1.867,
  naiskosOrthostatH: 3.130,
  naiskosArchitraveH: 0.285,
  naiskosBaseMouldH: 0.145,
  naiskosStepRise: 0.196,
  naiskosStepTread: 0.303,
  // SE Tripartite Building (E30, ~14 × 23 m immediately east of SE Agora corner)
  tripartiteX: 69.0,
  tripartiteZ: 15.0,
  tripartiteW: 14.0,
  tripartiteD: 23.0,
} as const;

export interface ColumnPos {
  x: number;
  z: number;
}

export function getAgoraColumnPositions(): ColumnPos[] {
  const cols: ColumnPos[] = [];
  const { courtMinX, courtMaxX, courtMinZ, courtMaxZ, centerX, centerZ } = AGORA_METRICS;
  const stepX = (courtMaxX - courtMinX) / 18; // 3.444 m
  const stepZ = (courtMaxZ - courtMinZ) / 24; // 3.417 m

  for (let i = 0; i <= 18; i++) {
    const cx = courtMinX + i * stepX;
    if (Math.abs(cx - centerX) < 3.6) continue;
    cols.push({ x: cx, z: courtMinZ });
    cols.push({ x: cx, z: courtMaxZ });
  }

  for (let j = 1; j < 24; j++) {
    const cz = courtMinZ + j * stepZ;
    if (Math.abs(cz - centerZ) < 3.2) continue;
    cols.push({ x: courtMinX, z: cz });
    cols.push({ x: courtMaxX, z: cz });
  }

  return cols;
}

/**
 * Double-aisled North & South stoa central support rows (Spanu 2013 Fig. 1 square piers
 * + Pagello N–S section E20). Skips North/South central portal & Bouleuterion doorway approach.
 */
export function getAgoraInnerNSColumns(): ColumnPos[] {
  const cols: ColumnPos[] = [];
  const { courtMinX, courtMaxX, centerX, courtMinZ, northStoaDepth, courtMaxZ, southStoaDepth } = AGORA_METRICS;
  const northMidZ = courtMinZ - northStoaDepth / 2; // -73.75
  const southMidZ = courtMaxZ + southStoaDepth / 2; // +21.75
  const step = (courtMaxX - courtMinX) / 9; // ~6.889 m

  for (let i = 0; i <= 9; i++) {
    const cx = courtMinX + i * step;
    if (Math.abs(cx - centerX) < 4.6) continue;
    cols.push({ x: cx, z: northMidZ });
    // Keep SW Bouleuterion approach & doorway a (x = -6.0, z = 25 -> 28) completely clear
    if (Math.abs(cx - -6.0) >= 2.6) {
      cols.push({ x: cx, z: southMidZ });
    }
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
  const t = 0.7;
  const { outerMinX, outerMaxX, outerMinZ, outerMaxZ, centerX, centerZ, portalHalfWidth } = AGORA_METRICS;

  // North back wall (z = -80.15), split around North portal x ∈ [13.8, 22.2]
  const nZ = outerMinZ + t / 2;
  const nWLen = centerX - portalHalfWidth - outerMinX;
  const nELen = outerMaxX - (centerX + portalHalfWidth);

  // South back wall (z = +27.65):
  //   - West stub up to Bouleuterion NW corner (-12.90)
  //   - OPEN across Bouleuterion E02 facade (x ∈ [-12.90, +12.90]) so Bouleuterion forms the wall cleanly!
  //   - Short segment between Bouleuterion NE corner (+12.90) and South portal west edge (+14.80)
  //   - East segment from South portal east edge (+21.20) to outerMaxX (+56.40)
  const sZ = outerMaxZ - t / 2;
  const sWestLen = -12.9 - outerMinX;
  const sMidLen = 14.8 - 12.9;
  const sEastLen = outerMaxX - 21.2;

  // West & East back walls trimmed strictly between N/S inner wall faces (z ∈ [-79.80, +27.30])
  const ewMinZ = outerMinZ + t;
  const ewMaxZ = outerMaxZ - t;
  const sidePortalHalf = 3.2;
  const ewNLen = centerZ - sidePortalHalf - ewMinZ;
  const ewSLen = ewMaxZ - (centerZ + sidePortalHalf);
  const wX = outerMinX + t / 2;
  const eX = outerMaxX - t / 2;

  return [
    { id: 'agora-wall-n-w', cx: outerMinX + nWLen / 2, cz: nZ, sizeX: nWLen, sizeZ: t },
    { id: 'agora-wall-n-e', cx: outerMaxX - nELen / 2, cz: nZ, sizeX: nELen, sizeZ: t },
    { id: 'agora-wall-s-w', cx: outerMinX + sWestLen / 2, cz: sZ, sizeX: sWestLen, sizeZ: t },
    { id: 'agora-wall-s-mid', cx: 12.9 + sMidLen / 2, cz: sZ, sizeX: sMidLen, sizeZ: t },
    { id: 'agora-wall-s-e', cx: 21.2 + sEastLen / 2, cz: sZ, sizeX: sEastLen, sizeZ: t },
    { id: 'agora-wall-w-n', cx: wX, cz: ewMinZ + ewNLen / 2, sizeX: t, sizeZ: ewNLen },
    { id: 'agora-wall-w-s', cx: wX, cz: ewMaxZ - ewSLen / 2, sizeX: t, sizeZ: ewSLen },
    { id: 'agora-wall-e-n', cx: eX, cz: ewMinZ + ewNLen / 2, sizeX: t, sizeZ: ewNLen },
    { id: 'agora-wall-e-s', cx: eX, cz: ewMaxZ - ewSLen / 2, sizeX: t, sizeZ: ewSLen },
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

  getAgoraInnerNSColumns().forEach((c, idx) => {
    result.push({
      id: `agora-inner-pier-${idx}`,
      kind: 'cylinder',
      cx: c.x,
      cz: c.z,
      radius: 0.42,
      minY: AGORA_METRICS.baseY,
      maxY: AGORA_METRICS.baseY + AGORA_METRICS.colHeight,
      blocksMovement: true,
      featureId: 'agora',
    });
  });

  // Measured Central Agora Naiskos a Edicola collider (well west of central x=18 walk axis)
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

  // SE Tripartite Building perimeter walls (3.0 m west entry opening facing Agora SE)
  const tx = AGORA_METRICS.tripartiteX;
  const tz = AGORA_METRICS.tripartiteZ;
  const hw = AGORA_METRICS.tripartiteW / 2;
  const hd = AGORA_METRICS.tripartiteD / 2;
  result.push(
    { id: 'tripartite-wall-n', kind: 'box', minX: tx - hw, maxX: tx + hw, minY: AGORA_METRICS.baseY - 0.5, maxY: AGORA_METRICS.baseY + 5.5, minZ: tz - hd, maxZ: tz - hd + 0.7, blocksMovement: true, featureId: 'tripartite-building' },
    { id: 'tripartite-wall-s', kind: 'box', minX: tx - hw, maxX: tx + hw, minY: AGORA_METRICS.baseY - 0.5, maxY: AGORA_METRICS.baseY + 5.5, minZ: tz + hd - 0.7, maxZ: tz + hd, blocksMovement: true, featureId: 'tripartite-building' },
    { id: 'tripartite-wall-e', kind: 'box', minX: tx + hw - 0.7, maxX: tx + hw, minY: AGORA_METRICS.baseY - 0.5, maxY: AGORA_METRICS.baseY + 5.5, minZ: tz - hd, maxZ: tz + hd, blocksMovement: true, featureId: 'tripartite-building' },
    { id: 'tripartite-wall-wn', kind: 'box', minX: tx - hw, maxX: tx - hw + 0.7, minY: AGORA_METRICS.baseY - 0.5, maxY: AGORA_METRICS.baseY + 5.5, minZ: tz - hd, maxZ: tz - 1.5, blocksMovement: true, featureId: 'tripartite-building' },
    { id: 'tripartite-wall-ws', kind: 'box', minX: tx - hw, maxX: tx - hw + 0.7, minY: AGORA_METRICS.baseY - 0.5, maxY: AGORA_METRICS.baseY + 5.5, minZ: tz + 1.5, maxZ: tz + hd, blocksMovement: true, featureId: 'tripartite-building' }
  );

  return result;
}
