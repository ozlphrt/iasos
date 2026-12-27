import type { BoxCollider } from '../navigation/collisionEngine.ts';
import { civicLocalToWorld } from './civicTransform.ts';

/**
 * Pure metric specification for the Iasos Bouleuterion (council hall),
 * anchored directly to E02 (Pehlivan, Baldıran & Pehlivan 2022, Fig. 4 & Table 1):
 *   k = 25.644 m  (NE facade baseline — laser: 25.662 m, Δ = 0.018 m)
 *   a = 1.614 m   (NE entrance threshold opening)
 *   e = 2.798 m   (flat straight segment of horseshoe orchestra)
 *   j = 11.051 m  (NW corner-to-jamb facade span)
 *
 * Provisional global placement sits immediately behind the south stoa of the Agora
 * with facade k running along z = 28.0 m (centered at x = 0).
 */

export const BOULEUTERION_METRICS = {
  baseY: 4.65,
  facadeZ: 28.0,
  backZ: 46.5, // depth = 18.5 m (provisional envelope matching Fig. 4 aspect ratio)
  facadeWidthK: 25.644, // E02 Table 1 marker 'k' (photogrammetry)
  facadeWidthKLaser: 25.662, // E02 Table 1 marker 'k' (laser)
  doorWidthA: 1.614, // E02 Table 1 marker 'a' (NE entrance opening)
  doorCenterX: -6.0, // offset inside NE facade aligned with wp-bouleuterion-door
  nicheWidthC: 1.516, // E02 Table 1 marker 'c' (NE wall niche)
  nicheCenterX: 6.5,
  orchestraFlatSpanE: 2.798, // E02 Table 1 marker 'e'
  orchestraZ: 34.4,
  nwWallSpanJ: 11.051, // E02 Table 1 marker 'j'
  klimaxStepF: 0.295, // E02 Table 1 marker 'f' (first step of klimax)
  wallThickness: 0.78,
  lowerWallHeight: 1.55, // surviving shell proxy (A/B)
  upperWallHeight: 5.4, // reconstructed upper wall above lower shell (C)
  roofPeakY: 4.65 + 1.55 + 5.4 + 2.3, // conjectural timber truss peak (D)
  caveaRadiusInner: 3.2,
  caveaRadiusOuter: 9.8,
  caveaTiers: 9,
  caveaCenterZ: 38.4,
} as const;

export interface MeasurementEndpointPair {
  marker: string;
  expectedMeters: number;
  start: { x: number; y: number; z: number };
  end: { x: number; y: number; z: number };
}

/** Authoritative world-space endpoints of E02 measured spans for automated GEO-04 checks. */
export function getBouleuterionMeasurementEndpoints(): MeasurementEndpointPair[] {
  const m = BOULEUTERION_METRICS;
  const halfK = m.facadeWidthK / 2;
  const halfA = m.doorWidthA / 2;
  const halfE = m.orchestraFlatSpanE / 2;
  const halfC = m.nicheWidthC / 2;
  const y = m.baseY;

  return [
    {
      marker: 'k',
      expectedMeters: m.facadeWidthK,
      start: { ...civicLocalToWorld(-halfK, m.facadeZ), y },
      end: { ...civicLocalToWorld(halfK, m.facadeZ), y },
    },
    {
      marker: 'a',
      expectedMeters: m.doorWidthA,
      start: { ...civicLocalToWorld(m.doorCenterX - halfA, m.facadeZ), y },
      end: { ...civicLocalToWorld(m.doorCenterX + halfA, m.facadeZ), y },
    },
    {
      marker: 'c',
      expectedMeters: m.nicheWidthC,
      start: { ...civicLocalToWorld(m.nicheCenterX - halfC, m.facadeZ), y },
      end: { ...civicLocalToWorld(m.nicheCenterX + halfC, m.facadeZ), y },
    },
    {
      marker: 'e',
      expectedMeters: m.orchestraFlatSpanE,
      start: { ...civicLocalToWorld(-halfE, m.orchestraZ), y },
      end: { ...civicLocalToWorld(halfE, m.orchestraZ), y },
    },
    {
      marker: 'j',
      expectedMeters: m.nwWallSpanJ,
      start: { ...civicLocalToWorld(-halfK, m.facadeZ), y },
      end: { ...civicLocalToWorld(-halfK, m.facadeZ + m.nwWallSpanJ), y },
    },
  ];
}

export interface BouleuterionWallSpec {
  id: string;
  cx: number;
  cz: number;
  sizeX: number;
  sizeZ: number;
  lowerHeight: number;
  upperHeight: number;
}

/** Discrete enclosing wall segments leaving the EXACT E02 doorway 'a' (1.614 m) open! */
export function getBouleuterionWallSpecs(): BouleuterionWallSpec[] {
  const m = BOULEUTERION_METRICS;
  const halfK = m.facadeWidthK / 2; // 12.822
  const halfA = m.doorWidthA / 2; // 0.807
  const t = m.wallThickness;
  const doorLeft = m.doorCenterX - halfA; // -6.807
  const doorRight = m.doorCenterX + halfA; // -5.193

  // Front NE facade split into two piers around the exact opening 'a' (width 1.614 m)
  const frontLeftW = doorLeft - -halfK;
  const frontRightW = halfK - doorRight;
  // Trim side walls strictly between inner faces of front & back walls (zero corner overlap)
  const sideStartZ = m.facadeZ + t / 2;
  const sideEndZ = m.backZ - t;
  const sideLen = sideEndZ - sideStartZ;
  const sideMidZ = (sideStartZ + sideEndZ) / 2;

  return [
    {
      id: 'boul-front-west',
      cx: -halfK + frontLeftW / 2,
      cz: m.facadeZ,
      sizeX: frontLeftW,
      sizeZ: t,
      lowerHeight: m.lowerWallHeight,
      upperHeight: m.upperWallHeight,
    },
    {
      id: 'boul-front-east',
      cx: doorRight + frontRightW / 2,
      cz: m.facadeZ,
      sizeX: frontRightW,
      sizeZ: t,
      lowerHeight: m.lowerWallHeight,
      upperHeight: m.upperWallHeight,
    },
    {
      id: 'boul-west-wall',
      cx: -halfK + t / 2,
      cz: sideMidZ,
      sizeX: t,
      sizeZ: sideLen,
      lowerHeight: m.lowerWallHeight,
      upperHeight: m.upperWallHeight,
    },
    {
      id: 'boul-east-wall',
      cx: halfK - t / 2,
      cz: sideMidZ,
      sizeX: t,
      sizeZ: sideLen,
      lowerHeight: m.lowerWallHeight,
      upperHeight: m.upperWallHeight,
    },
    {
      id: 'boul-back-wall',
      cx: 0,
      cz: m.backZ - t / 2,
      sizeX: m.facadeWidthK,
      sizeZ: t,
      lowerHeight: m.lowerWallHeight,
      upperHeight: m.upperWallHeight,
    },
  ];
}

export function getBouleuterionColliders(): BoxCollider[] {
  const m = BOULEUTERION_METRICS;
  const walls = getBouleuterionWallSpecs();
  const colliders: BoxCollider[] = walls.map((w) => ({
    id: w.id,
    kind: 'box',
    minX: w.cx - w.sizeX / 2,
    maxX: w.cx + w.sizeX / 2,
    minY: m.baseY - 0.5,
    maxY: m.baseY + w.lowerHeight + w.upperHeight,
    minZ: w.cz - w.sizeZ / 2,
    maxZ: w.cz + w.sizeZ / 2,
    blocksMovement: true,
    featureId: 'bouleuterion',
  }));

  // Back curved cavea solid seating block (stops walking through rear masonry, leaves orchestra floor open)
  colliders.push({
    id: 'boul-cavea-rear',
    kind: 'box',
    minX: -9.5,
    maxX: 9.5,
    minY: m.baseY - 0.5,
    maxY: m.baseY + 4.0,
    minZ: m.caveaCenterZ + 2.8,
    maxZ: m.backZ - 0.78,
    blocksMovement: true,
    featureId: 'bouleuterion',
  });

  return colliders;
}
