import { civicLocalToWorld, CIVIC_ROT_Y, rotatePointAround, VILLA_ROT_Y } from './civicTransform.ts';
import { PENINSULA_WALL_SEGMENTS, type HousePlacement } from './cityBlockouts.ts';
import {
  ALL_WORLD_BRAZIERS,
  BALIK_PAZARI_BRAZIERS,
  THEATRE_WORLD_ORIGIN,
  theatreLocalToWorld,
  type WorldBrazierSpec,
} from './brazierRegistry.ts';
import {
  buildHistoricalLightingFixtures,
  summarizeFixtureInventory,
  type HistoricalFixtureFamily,
  type HistoricalFixtureSpec,
} from './lightingFixtureRegistry.ts';
import { MOSAICS_HOUSE_METRICS } from './MosaicsHouseComplex.tsx';
import { HOUSE_DIMS } from './proceduralHouse.ts';
import { sampleTerrainHeight } from './terrain.ts';

export interface WallPlane {
  id: string;
  /** World-space endpoints at the mounting face (already offset by wall half-thickness). */
  ax: number;
  az: number;
  bx: number;
  bz: number;
  /** Outward unit normal in XZ. */
  nx: number;
  nz: number;
  minY: number;
  maxY: number;
  /** Optional forbidden spans along segment parameter `s` in meters (doorways/niches). */
  openings?: Array<[number, number]>;
}

export interface FixtureAuditIssue {
  id: string;
  kind: 'wall-distance' | 'wall-height' | 'wall-normal' | 'outdoor-candelabrum' | 'missing-support' | 'door-overlap';
  detail: string;
}

export interface FixtureAuditReport {
  valid: boolean;
  totalFixtures: number;
  totalBraziers: number;
  balikPazariBrazierCount: number;
  outdoorCandelabraCount: number;
  byFamily: Record<HistoricalFixtureFamily, number>;
  byZone: Record<string, number>;
  issues: FixtureAuditIssue[];
  removedOrRelocated: string[];
}

function civicWall(
  id: string,
  lx0: number,
  lz0: number,
  lx1: number,
  lz1: number,
  lnx: number,
  lnz: number,
  minY: number,
  maxY: number
): WallPlane {
  const a = civicLocalToWorld(lx0, lz0);
  const b = civicLocalToWorld(lx1, lz1);
  const c = Math.cos(CIVIC_ROT_Y);
  const s = Math.sin(CIVIC_ROT_Y);
  return {
    id,
    ax: a.x,
    az: a.z,
    bx: b.x,
    bz: b.z,
    nx: lnx * c + lnz * s,
    nz: -lnx * s + lnz * c,
    minY,
    maxY,
  };
}

function villaWall(
  id: string,
  lx0: number,
  lz0: number,
  lx1: number,
  lz1: number,
  lnx: number,
  lnz: number,
  minY: number,
  maxY: number
): WallPlane {
  const m = MOSAICS_HOUSE_METRICS;
  const a = rotatePointAround(m.cx + lx0, m.cz + lz0, m.cx, m.cz, VILLA_ROT_Y);
  const b = rotatePointAround(m.cx + lx1, m.cz + lz1, m.cx, m.cz, VILLA_ROT_Y);
  const c = Math.cos(VILLA_ROT_Y);
  const s = Math.sin(VILLA_ROT_Y);
  return {
    id,
    ax: a.x,
    az: a.z,
    bx: b.x,
    bz: b.z,
    nx: lnx * c + lnz * s,
    nz: -lnx * s + lnz * c,
    minY: m.baseY + minY,
    maxY: m.baseY + maxY,
  };
}

function theatreWall(
  id: string,
  lx0: number,
  lz0: number,
  lx1: number,
  lz1: number,
  lnx: number,
  lnz: number,
  minY: number,
  maxY: number
): WallPlane {
  const a = theatreLocalToWorld(lx0, 0, lz0);
  const b = theatreLocalToWorld(lx1, 0, lz1);
  const c = Math.cos(THEATRE_WORLD_ORIGIN.rotY);
  const s = Math.sin(THEATRE_WORLD_ORIGIN.rotY);
  return {
    id,
    ax: a.x,
    az: a.z,
    bx: b.x,
    bz: b.z,
    nx: lnx * c + lnz * s,
    nz: -lnx * s + lnz * c,
    minY: THEATRE_WORLD_ORIGIN.y + minY,
    maxY: THEATRE_WORLD_ORIGIN.y + maxY,
  };
}

export function buildAllSupportWalls(houses: ReadonlyArray<HousePlacement>): WallPlane[] {
  const walls: WallPlane[] = [];
  const egY = sampleTerrainHeight(286, 20.0);
  const t1Y = sampleTerrainHeight(286, 13.8);
  const t2Y = sampleTerrainHeight(286, 26.5);

  // Roman Agora back walls (inner & outer faces)
  walls.push(civicWall('agora-n-in-w', -19.55, -79.80, 13.8, -79.80, 0, 1, 4.8, 9.1));
  walls.push(civicWall('agora-n-in-e', 22.2, -79.80, 55.70, -79.80, 0, 1, 4.8, 9.1));
  walls.push(civicWall('agora-n-out-w', -20.25, -80.50, 13.8, -80.50, 0, -1, 4.5, 9.1));
  walls.push(civicWall('agora-n-out-e', 22.2, -80.50, 56.40, -80.50, 0, -1, 4.5, 9.1));
  walls.push(civicWall('agora-s-in-e', 21.2, 27.30, 55.70, 27.30, 0, -1, 4.8, 9.1));
  walls.push(civicWall('agora-s-out-e', 12.9, 28.00, 14.8, 28.00, 0, 1, 4.5, 9.1));
  walls.push(civicWall('agora-s-out-e2', 21.2, 28.00, 56.40, 28.00, 0, 1, 4.5, 9.1));
  walls.push(civicWall('agora-w-in-n', -19.55, -79.80, -19.55, -29.2, 1, 0, 4.8, 9.1));
  walls.push(civicWall('agora-w-in-s', -19.55, -22.8, -19.55, 27.30, 1, 0, 4.8, 9.1));
  walls.push(civicWall('agora-e-in-n', 55.70, -79.80, 55.70, -29.2, -1, 0, 4.8, 9.1));
  walls.push(civicWall('agora-e-in-s', 55.70, -22.8, 55.70, 27.30, -1, 0, 4.8, 9.1));

  // Bouleuterion interior walls
  walls.push(civicWall('boul-w-in', -12.04, 28.39, -12.04, 45.72, 1, 0, 4.65, 9.8));
  walls.push(civicWall('boul-e-in', 12.04, 28.39, 12.04, 45.72, -1, 0, 4.65, 9.8));
  walls.push(civicWall('boul-s-in', -12.04, 45.72, 12.04, 45.72, 0, -1, 4.65, 9.8));

  // Balik Pazari enclosure walls (centered at -112, -261, baseY=2.8, h=4.54 => top=7.50)
  walls.push({ id: 'balik-n-in', ax: -131.41, az: -284.41, bx: -92.59, bz: -284.41, nx: 0, nz: 1, minY: 2.96, maxY: 7.50 });
  walls.push({ id: 'balik-s-in', ax: -131.41, az: -237.59, bx: -92.59, bz: -237.59, nx: 0, nz: -1, minY: 2.96, maxY: 7.50 });
  walls.push({ id: 'balik-w-in', ax: -131.41, az: -284.41, bx: -131.41, bz: -237.59, nx: 1, nz: 0, minY: 2.96, maxY: 7.50 });
  walls.push({ id: 'balik-e-in-n', ax: -92.59, az: -284.41, bx: -92.59, bz: -263.6, nx: -1, nz: 0, minY: 2.96, maxY: 7.50 });
  walls.push({ id: 'balik-e-in-s', ax: -92.59, az: -258.4, bx: -92.59, bz: -237.59, nx: -1, nz: 0, minY: 2.96, maxY: 7.50 });
  walls.push({ id: 'balik-e-out-n', ax: -91.81, az: -284.8, bx: -91.81, bz: -263.6, nx: 1, nz: 0, minY: 2.96, maxY: 7.50 });
  walls.push({ id: 'balik-e-out-s', ax: -91.81, az: -258.4, bx: -91.81, bz: -237.2, nx: 1, nz: 0, minY: 2.96, maxY: 7.50 });
  walls.push({ id: 'balik-portal-n', ax: -91.425, az: -264.0, bx: -91.425, bz: -262.6, nx: 1, nz: 0, minY: 2.96, maxY: 7.3 });
  walls.push({ id: 'balik-portal-s', ax: -91.425, az: -259.4, bx: -91.425, bz: -258.0, nx: 1, nz: 0, minY: 2.96, maxY: 7.3 });

  // Villa I walls
  walls.push(villaWall('villa-n-out', -9.80, -11.325, 8.25, -11.325, 0, -1, 0.16, 4.95));
  walls.push(villaWall('villa-e-in', 7.925, -10.67, 7.925, 14.715, -1, 0, 0.16, 4.95));
  walls.push(villaWall('villa-w-in', -9.475, -10.67, -9.475, 14.715, 1, 0, 0.16, 4.95));
  walls.push(villaWall('villa-s-in', -9.475, 14.715, 7.925, 14.715, 0, -1, 0.16, 4.95));
  walls.push(villaWall('villa-r5-s', -9.1, -1.82, -5.2, -1.82, 0, 1, 0.16, 3.0));
  walls.push(villaWall('villa-r2-s', 4.15, -3.41, 7.15, -3.41, 0, 1, 0.16, 3.0));

  // East Gate & Towers
  walls.push({ id: 'eg-e-n', ax: 287.0, az: 17.0, bx: 287.0, bz: 18.885, nx: 1, nz: 0, minY: egY, maxY: egY + 3.6 });
  walls.push({ id: 'eg-e-s', ax: 287.0, az: 21.115, bx: 287.0, bz: 23.1, nx: 1, nz: 0, minY: egY, maxY: egY + 3.6 });
  walls.push({ id: 'eg-w-n', ax: 285.0, az: 17.0, bx: 285.0, bz: 18.885, nx: -1, nz: 0, minY: egY, maxY: egY + 3.6 });
  walls.push({ id: 'eg-w-s', ax: 285.0, az: 21.115, bx: 285.0, bz: 23.1, nx: -1, nz: 0, minY: egY, maxY: egY + 3.6 });
  walls.push({ id: 'eg-t1-e', ax: 289.2, az: 10.6, bx: 289.2, bz: 17.0, nx: 1, nz: 0, minY: t1Y, maxY: t1Y + 5.7 });
  walls.push({ id: 'eg-t2-e', ax: 289.3, az: 23.1, bx: 289.3, bz: 29.9, nx: 1, nz: 0, minY: t2Y, maxY: t2Y + 5.0 });

  // Western Harbour Molehead Towers & Warehouse
  walls.push({ id: 'mole-e-w', ax: 28.14, az: 576.64, bx: 28.14, bz: 583.36, nx: -1, nz: 0, minY: 1.45, maxY: 8.8 });
  walls.push({ id: 'mole-w-e', ax: -22.14, az: 576.64, bx: -22.14, bz: 583.36, nx: 1, nz: 0, minY: 1.45, maxY: 8.8 });
  walls.push({ id: 'wh-w', ax: -54.40, az: 125.3, bx: -54.40, bz: 146.7, nx: -1, nz: 0, minY: 1.18, maxY: 5.0 });

  // Theatre skene walls (east exterior & stage-facing interior)
  walls.push(theatreWall('th-skene-out', -11.9, -13.906, 11.9, -13.906, 0, -1, 1.32, 8.68));
  walls.push(theatreWall('th-skene-in', -11.9, -12.094, 11.9, -12.094, 0, 1, 1.32, 8.68));

  // Peninsula fortification walls (both sides)
  PENINSULA_WALL_SEGMENTS.forEach((seg, i) => {
    const dx = seg.x2 - seg.x1;
    const dz = seg.z2 - seg.z1;
    const len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len;
    const nz = dx / len;
    const gy = sampleTerrainHeight((seg.x1 + seg.x2) * 0.5, (seg.z1 + seg.z2) * 0.5);
    walls.push({
      id: `fort-seg-${i}-a`,
      ax: seg.x1 + nx * 1.0,
      az: seg.z1 + nz * 1.0,
      bx: seg.x2 + nx * 1.0,
      bz: seg.z2 + nz * 1.0,
      nx,
      nz,
      minY: gy - 1.5,
      maxY: gy + 3.6,
    });
  });

  // Domestic house front walls
  for (const h of houses) {
    const turn = h.ridgeTurn === 1;
    const yaw = h.rotationY + (turn ? Math.PI / 2 : 0);
    const sx = (turn ? h.sizeZ : h.sizeX) / HOUSE_DIMS.W;
    const sz = (turn ? h.sizeX : h.sizeZ) / HOUSE_DIMS.D;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const lz = 0.96 * sz;
    const hx = 3.65 * sx;
    walls.push({
      id: `house-front-${h.id}`,
      ax: h.x + (-hx * c + lz * s),
      az: h.z + (hx * s + lz * c),
      bx: h.x + (hx * c + lz * s),
      bz: h.z + (-hx * s + lz * c),
      nx: s,
      nz: c,
      minY: h.maxCornerY + 0.35,
      maxY: h.maxCornerY + 0.35 + h.wallHeight,
    });
  }

  return walls;
}

function pointToWallDist(px: number, pz: number, w: WallPlane): number {
  const vx = w.bx - w.ax;
  const vz = w.bz - w.az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq < 1e-6) return Math.hypot(px - w.ax, pz - w.az);
  const t = Math.max(0, Math.min(1, ((px - w.ax) * vx + (pz - w.az) * vz) / lenSq));
  return Math.hypot(px - (w.ax + vx * t), pz - (w.az + vz * t));
}

export const REMOVED_OR_RELOCATED_FIXTURES: ReadonlyArray<string> = [
  'Removed 14 outdoor agora-cand-0..13 (replaced by 8 grounded civic braziers)',
  'Relocated floating agora-hang-13 (z=-86.2) to matched North Stoa exterior pair at z=-80.50',
  'Removed 6 dangling s-agora-hang-0..5 & 6 outdoor s-agora-cand-0..5 (replaced by 4 grounded civic braziers)',
  'Removed 4 weak boul-cand-* (replaced by 2 new interior civic braziers + upgraded bema pair)',
  'Snapped boul-hang-w/e/sw/se from buried/outside coords onto true Bouleuterion interior faces',
  'Removed 6 outdoor balik-cand-0..5 (replaced by EXACTLY 4 symmetrical civic braziers in courtyard)',
  'Relocated floating villa-hang-pastas-w/e (z=2.4) onto Room 2/5 interior south walls',
  'Moved villa-cand-w/e strictly inside sheltered northern pastas (z=-1.2)',
  'Removed 4 floating isthmus-torch-0..3 (low ruined walls lack mounting height)',
  'Snapped 4 fortification wall-torch-0..3 programmatically onto PENINSULA_WALL_SEGMENTS faces',
  'Relocated floating theatre-torch-par-w/e (z=-4.45) onto solid inner stage skene wall piers (lz=-12.094)',
  'Removed 2 outdoor dem-cand-w/e (replaced by 2 grounded civic braziers)',
  'Snapped house-lamp-* to solid front wall corners (±2.95*sx) flush at Z_FRONT=0.96*sz',
  'Upgraded harbour molehead beacons to paired civic scale=2.15 & added 9 breakwater path braziers',
];

export function auditAllWorldLighting(
  houses: ReadonlyArray<HousePlacement>,
  fixtures: ReadonlyArray<HistoricalFixtureSpec> = buildHistoricalLightingFixtures(houses),
  braziers: ReadonlyArray<WorldBrazierSpec> = ALL_WORLD_BRAZIERS
): FixtureAuditReport {
  const walls = buildAllSupportWalls(houses);
  const issues: FixtureAuditIssue[] = [];
  const summary = summarizeFixtureInventory(fixtures);
  let outdoorCandelabraCount = 0;

  for (const f of fixtures) {
    if (f.family === 'candelabrum_stand') {
      // Strictly allowed only inside sheltered interior rooms (currently only Villa I pastas)
      if (!f.id.startsWith('villa-cand-')) {
        outdoorCandelabraCount += 1;
        issues.push({ id: f.id, kind: 'outdoor-candelabrum', detail: `Candelabrum placed outdoors in zone ${f.zone}` });
      }
      continue;
    }

    // Wall-mounted fixture: check contact distance <= 0.12 m, normal alignment dot >= 0.90, and Y within wall bounds
    const fnx = Math.sin(f.rotY);
    const fnz = Math.cos(f.rotY);
    let bestWall: WallPlane | null = null;
    let bestDist = Infinity;
    for (const w of walls) {
      const dot = w.nx * fnx + w.nz * fnz;
      if (dot < 0.90) continue;
      const d = pointToWallDist(f.x, f.z, w);
      if (d < bestDist) {
        bestDist = d;
        bestWall = w;
      }
    }
    if (!bestWall) {
      issues.push({ id: f.id, kind: 'missing-support', detail: `No wall face matches facing normal (${fnx.toFixed(2)}, ${fnz.toFixed(2)})` });
    } else if (bestDist > 0.12) {
      issues.push({ id: f.id, kind: 'wall-distance', detail: `Distance ${bestDist.toFixed(3)} m from nearest wall ${bestWall.id}` });
    } else if (f.y < bestWall.minY + 0.1 || f.y > bestWall.maxY - 0.1) {
      issues.push({
        id: f.id,
        kind: 'wall-height',
        detail: `Y=${f.y.toFixed(2)} outside wall ${bestWall.id} bounds [${bestWall.minY.toFixed(2)}, ${bestWall.maxY.toFixed(2)}]`,
      });
    }
  }

  const balikPazariBrazierCount = braziers.filter((b) => b.id.startsWith('balik-court-')).length;
  if (balikPazariBrazierCount !== BALIK_PAZARI_BRAZIERS.length || balikPazariBrazierCount !== 4) {
    issues.push({
      id: 'balik-court',
      kind: 'missing-support',
      detail: `Expected exactly 4 Balık Pazarı courtyard braziers, got ${balikPazariBrazierCount}`,
    });
  }

  return {
    valid: issues.length === 0,
    totalFixtures: fixtures.length,
    totalBraziers: braziers.length,
    balikPazariBrazierCount,
    outdoorCandelabraCount,
    byFamily: summary.byFamily,
    byZone: summary.byZone,
    issues,
    removedOrRelocated: [...REMOVED_OR_RELOCATED_FIXTURES],
  };
}
