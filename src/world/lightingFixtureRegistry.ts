import { CIVIC_ROT_Y, civicLocalToWorld, rotatePointAround, VILLA_ROT_Y } from './civicTransform.ts';
import { PENINSULA_WALL_SEGMENTS, type HousePlacement } from './cityBlockouts.ts';
import { theatreLocalToWorld, THEATRE_WORLD_ORIGIN, type WorldBrazierSpec } from './brazierRegistry.ts';
import { getHistoricalFixtureGeometry, type HistoricalFixtureFamily } from './lightingFixtureDesigns.ts';
import { MOSAICS_HOUSE_METRICS } from './MosaicsHouseComplex.tsx';
import { sampleTerrainHeight } from './terrain.ts';
import { HOUSE_DIMS, pickHouseVariant } from './proceduralHouse.ts';

export type { HistoricalFixtureFamily };

export interface HistoricalFixtureSpec {
  id: string;
  family: HistoricalFixtureFamily;
  zone: string;
  x: number;
  y: number;
  z: number;
  /** Outward facing yaw (`+Z` local projects away from the supporting wall). */
  rotY: number;
  scale: number;
  phase: number;
  flameWorldPositions: Array<[number, number, number]>;
  /** Occlusion-oriented warm light spill center (slightly off wall/floor along `spillNormal`). */
  spillPos: [number, number, number];
  spillNormal: [number, number, number];
  spillRadius: number;
  firelightWeight: number;
  isConjectural?: boolean;
}

function makeFixture(
  id: string,
  family: HistoricalFixtureFamily,
  zone: string,
  x: number,
  y: number,
  z: number,
  rotY: number,
  scale = 1.0,
  isConjectural = false
): HistoricalFixtureSpec {
  const geom = getHistoricalFixtureGeometry(family);
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  const rotLocal = (lx: number, ly: number, lz: number): [number, number, number] => [
    x + (lx * c + lz * s) * scale,
    y + ly * scale,
    z + (-lx * s + lz * c) * scale,
  ];
  const flameWorldPositions = geom.flameOffsets.map(([fx, fy, fz]) => rotLocal(fx, fy, fz));

  let spillPos: [number, number, number];
  let spillNormal: [number, number, number];
  let spillRadius: number;
  let firelightWeight: number;

  if (family === 'candelabrum_stand') {
    // Warm circular floor glow pool directly under the 3-arm bronze stand
    spillPos = [x, y + 0.05, z];
    spillNormal = [0, 1, 0];
    spillRadius = 4.6 * scale;
    firelightWeight = 0.72;
  } else if (family === 'wall_torch') {
    spillPos = rotLocal(0, 0.36, 0.055);
    spillNormal = [s, 0, c];
    spillRadius = 4.8 * scale;
    firelightWeight = 0.92;
  } else if (family === 'hanging_bronze_lamp') {
    spillPos = rotLocal(0, -0.10, 0.055);
    spillNormal = [s, 0, c];
    spillRadius = 3.4 * scale;
    firelightWeight = 0.56;
  } else {
    // terracotta_lamp on wall shelf
    spillPos = rotLocal(0, 0.16, 0.05);
    spillNormal = [s, 0, c];
    spillRadius = 2.6 * scale;
    firelightWeight = 0.40;
  }

  return {
    id,
    family,
    zone,
    x,
    y,
    z,
    rotY,
    scale,
    phase: x * 0.41 + z * 0.29 + y * 0.17,
    flameWorldPositions,
    spillPos,
    spillNormal,
    spillRadius,
    firelightWeight,
    isConjectural,
  };
}

function addCivicFixture(
  out: HistoricalFixtureSpec[],
  id: string,
  family: HistoricalFixtureFamily,
  zone: string,
  lx: number,
  ly: number,
  lz: number,
  localRotY: number,
  scale = 1.0,
  isConjectural = false
): void {
  const wp = civicLocalToWorld(lx, lz);
  out.push(makeFixture(id, family, zone, wp.x, ly, wp.z, CIVIC_ROT_Y + localRotY, scale, isConjectural));
}

function addVillaFixture(
  out: HistoricalFixtureSpec[],
  id: string,
  family: HistoricalFixtureFamily,
  lx: number,
  ly: number,
  lz: number,
  localRotY: number,
  scale = 1.0
): void {
  const wp = rotatePointAround(
    MOSAICS_HOUSE_METRICS.cx + lx,
    MOSAICS_HOUSE_METRICS.cz + lz,
    MOSAICS_HOUSE_METRICS.cx,
    MOSAICS_HOUSE_METRICS.cz,
    VILLA_ROT_Y
  );
  out.push(
    makeFixture(
      id,
      family,
      'villa-i',
      wp.x,
      MOSAICS_HOUSE_METRICS.baseY + ly,
      wp.z,
      VILLA_ROT_Y + localRotY,
      scale,
      true
    )
  );
}

function addTheatreFixture(
  out: HistoricalFixtureSpec[],
  id: string,
  family: HistoricalFixtureFamily,
  lx: number,
  ly: number,
  lz: number,
  localRotY: number,
  scale = 1.0
): void {
  const wp = theatreLocalToWorld(lx, ly, lz);
  out.push(
    makeFixture(
      id,
      family,
      'theatre',
      wp.x,
      wp.y,
      wp.z,
      THEATRE_WORLD_ORIGIN.rotY + localRotY,
      scale,
      true
    )
  );
}

/**
 * Deterministic world-wide registry for all 4 approved historical lighting families (R9):
 *   1. `terracotta_lamp`: Roman mould-made clay oil lamp on carved limestone wall shelf (Q1)
 *   2. `hanging_bronze_lamp`: bronze lamp on forged scroll bracket & twin chains (Q2)
 *   3. `candelabrum_stand`: tall 3-arm bronze candelabrum with claw tripod feet (Q3)
 *   4. `wall_torch`: angled torch in forged iron bracket & openwork basket (Q4)
 *
 * Retains all 24 existing `ALL_WORLD_BRAZIERS` untouched.
 */
export function buildHistoricalLightingFixtures(
  houses: ReadonlyArray<HousePlacement>
): HistoricalFixtureSpec[] {
  const out: HistoricalFixtureSpec[] = [];

  // ---------------------------------------------------------------------------
  // 1. ROMAN AGORA & NORTH PROPYLON (wall-mounted fixtures ONLY; outdoor candelabra replaced by 8 civic braziers)
  // ---------------------------------------------------------------------------
  // Inner stoa wall faces from AGORA_METRICS:
  //   North: z = -79.80 (+Z), South: z = +27.30 (-Z), West: x = -19.55 (+X), East: x = +55.70 (-X)
  //   Tabernae openings on E/W walls sit at z = -56, -42, -10, +4 (avoided with >= 3 m margin).
  const agoraHangSpecs: Array<[number, number, number, number]> = [
    // North stoa inner wall facing South (+Z_local => rotY = 0)
    [-8, 7.35, -79.80, 0], [8, 7.35, -79.80, 0], [28, 7.35, -79.80, 0], [42, 7.35, -79.80, 0],
    // East stoa inner wall facing West (-X_local => rotY = -π/2), clear of tabernae doors
    [55.70, 7.35, -62, -Math.PI / 2], [55.70, 7.35, -35, -Math.PI / 2], [55.70, 7.35, -17, -Math.PI / 2], [55.70, 7.35, 11, -Math.PI / 2],
    // West stoa inner wall facing East (+X_local => rotY = +π/2), clear of tabernae doors
    [-19.55, 7.35, -62, Math.PI / 2], [-19.55, 7.35, -35, Math.PI / 2], [-19.55, 7.35, -17, Math.PI / 2],
    // South stoa inner wall facing North (-Z_local => rotY = π) on solid wall east of portal
    [25.5, 7.35, 27.30, Math.PI], [42.0, 7.35, 27.30, Math.PI],
    // Matched exterior North Stoa lamps flanking the North Propylon portal (replaces floating z=-86.2 lamp!)
    [12.2, 7.15, -80.50, Math.PI],
    [23.8, 7.15, -80.50, Math.PI],
  ];
  agoraHangSpecs.forEach(([lx, ly, lz, rot], i) => {
    addCivicFixture(out, `agora-hang-${i}`, 'hanging_bronze_lamp', 'agora', lx, ly, lz, rot, 1.15);
  });

  // 10 terracotta oil lamps on carved wall shelves inside Agora stoa inner walls
  const agoraClaySpecs: Array<[number, number, number, number]> = [
    [-14, 6.25, -79.80, 0], [0, 6.25, -79.80, 0], [36, 6.25, -79.80, 0], [50, 6.25, -79.80, 0],
    [55.70, 6.25, -49, -Math.PI / 2], [55.70, 6.25, -21, -Math.PI / 2], [55.70, 6.25, -3, -Math.PI / 2],
    [-19.55, 6.25, -49, Math.PI / 2], [-19.55, 6.25, -21, Math.PI / 2],
    [33.5, 6.25, 27.30, Math.PI],
  ];
  agoraClaySpecs.forEach(([lx, ly, lz, rot], i) => {
    addCivicFixture(out, `agora-clay-${i}`, 'terracotta_lamp', 'agora', lx, ly, lz, rot, 1.15);
  });

  // 4 paired wall torches mounted flush on solid North & South Agora exterior walls flanking portals
  addCivicFixture(out, 'agora-torch-nw', 'wall_torch', 'agora', 13.3, 6.95, -80.50, Math.PI, 1.15);
  addCivicFixture(out, 'agora-torch-ne', 'wall_torch', 'agora', 22.7, 6.95, -80.50, Math.PI, 1.15);
  addCivicFixture(out, 'agora-torch-sw', 'wall_torch', 'agora', 14.0, 6.95, 28.00, 0, 1.15);
  addCivicFixture(out, 'agora-torch-se', 'wall_torch', 'agora', 22.0, 6.95, 28.00, 0, 1.15);

  // ---------------------------------------------------------------------------
  // 2. SOUTH AGORA (0 hanging lamps/candelabra — no perimeter enclosure walls; replaced by 4 civic braziers)
  //    BOULEUTERION (4 wall-mounted hanging bronze lamps flush on interior walls; weak candelabra replaced by civic braziers)
  // ---------------------------------------------------------------------------
  // Bouleuterion interior faces: x = ±(25.644/2 - 0.78) = ±12.042, south back wall z = 46.5 - 0.78 = 45.72 facing -Z (rotY = π)
  addCivicFixture(out, 'boul-hang-w', 'hanging_bronze_lamp', 'bouleuterion', -12.04, 7.0, 36.0, Math.PI / 2, 1.1);
  addCivicFixture(out, 'boul-hang-e', 'hanging_bronze_lamp', 'bouleuterion', 12.04, 7.0, 36.0, -Math.PI / 2, 1.1);
  addCivicFixture(out, 'boul-hang-sw', 'hanging_bronze_lamp', 'bouleuterion', -6.8, 7.0, 45.72, Math.PI, 1.1);
  addCivicFixture(out, 'boul-hang-se', 'hanging_bronze_lamp', 'bouleuterion', 6.8, 7.0, 45.72, Math.PI, 1.1);

  // ---------------------------------------------------------------------------
  // 3. BALIK PAZARI / MAINLAND MAUSOLEUM (outdoor candelabra removed -> replaced by EXACTLY 4 civic braziers)
  // ---------------------------------------------------------------------------
  // 8 hanging bronze lamps flush on shaded interior portico walls (±19.41 X, ±23.41 Z from (-112, -261))
  const mausHang: Array<[number, number, number]> = [
    [-120, -284.41, 0], [-104, -284.41, 0],
    [-120, -237.59, Math.PI], [-104, -237.59, Math.PI],
    [-131.41, -251, Math.PI / 2], [-131.41, -271, Math.PI / 2],
    [-92.59, -251, -Math.PI / 2], [-92.59, -271, -Math.PI / 2],
  ];
  mausHang.forEach(([mx, mz, rot], i) => {
    out.push(makeFixture(`balik-hang-${i}`, 'hanging_bronze_lamp', 'balik-pazari', mx, 5.45, mz, rot, 1.15));
  });
  // 4 paired wall torches flush on east exterior wall (x = -91.81) & East Portal piers (x = -91.425)
  out.push(makeFixture('balik-torch-pn', 'wall_torch', 'balik-pazari', -91.425, 5.15, -263.35, Math.PI / 2, 1.18));
  out.push(makeFixture('balik-torch-ps', 'wall_torch', 'balik-pazari', -91.425, 5.15, -258.65, Math.PI / 2, 1.18));
  out.push(makeFixture('balik-torch-dn', 'wall_torch', 'balik-pazari', -91.81, 5.15, -281.8, Math.PI / 2, 1.12));
  out.push(makeFixture('balik-torch-ds', 'wall_torch', 'balik-pazari', -91.81, 5.15, -265.8, Math.PI / 2, 1.12));

  // ---------------------------------------------------------------------------
  // 4. HOUSE OF THE MOSAICS / VILLA I (14 sheltered/wall-mounted fixtures)
  // ---------------------------------------------------------------------------
  // Exterior north wall face: lz = -11.0 - 0.325 = -11.325; inner E/W faces: lx = 7.925 / -9.475
  addVillaFixture(out, 'villa-clay-hero-n', 'terracotta_lamp', 4.4, 1.55, -11.325, Math.PI, 1.25);
  addVillaFixture(out, 'villa-clay-n-w', 'terracotta_lamp', -4.4, 1.55, -11.325, Math.PI, 1.15);
  addVillaFixture(out, 'villa-clay-peri-e1', 'terracotta_lamp', 7.925, 1.60, 4.0, -Math.PI / 2, 1.1);
  addVillaFixture(out, 'villa-clay-peri-e2', 'terracotta_lamp', 7.925, 1.60, 10.5, -Math.PI / 2, 1.1);
  addVillaFixture(out, 'villa-clay-peri-w1', 'terracotta_lamp', -9.475, 1.60, 4.0, Math.PI / 2, 1.1);
  addVillaFixture(out, 'villa-clay-peri-w2', 'terracotta_lamp', -9.475, 1.60, 10.5, Math.PI / 2, 1.1);
  // Hanging bronze lamps flanking north entrance, interior Room 2/5 divider south wall ends, and south inner wall
  addVillaFixture(out, 'villa-hang-hero-n', 'hanging_bronze_lamp', 3.0, 2.05, -11.325, Math.PI, 1.22);
  addVillaFixture(out, 'villa-hang-n-w', 'hanging_bronze_lamp', -5.4, 2.05, -11.325, Math.PI, 1.15);
  addVillaFixture(out, 'villa-hang-pastas-w', 'hanging_bronze_lamp', -7.15, 1.35, -1.82, 0, 1.08);
  addVillaFixture(out, 'villa-hang-pastas-e', 'hanging_bronze_lamp', 5.65, 1.35, -3.41, 0, 1.08);
  addVillaFixture(out, 'villa-hang-s-w', 'hanging_bronze_lamp', -4.5, 2.55, 14.715, Math.PI, 1.1);
  addVillaFixture(out, 'villa-hang-s-e', 'hanging_bronze_lamp', 3.5, 2.55, 14.715, Math.PI, 1.1);
  // 2 slender bronze candelabra restricted STRICTLY to sheltered interior northern pastas
  addVillaFixture(out, 'villa-cand-w', 'candelabrum_stand', -4.8, 0.16, -1.2, 0.8, 1.02);
  addVillaFixture(out, 'villa-cand-e', 'candelabrum_stand', 3.8, 0.16, -1.2, 2.4, 1.02);

  // ---------------------------------------------------------------------------
  // 5. EAST GATE & WESTERN HARBOUR (Isthmus Gate floating torches REMOVED — low ruined walls)
  // ---------------------------------------------------------------------------
  const egY = sampleTerrainHeight(286, 20.0);
  // Paired wall torches flush on East Gate curtain jamb faces (x = 286 ± 1.0)
  out.push(makeFixture('eg-torch-en', 'wall_torch', 'east-gate', 287.00, egY + 2.15, 17.95, Math.PI / 2, 1.18));
  out.push(makeFixture('eg-torch-es', 'wall_torch', 'east-gate', 287.00, egY + 2.15, 22.05, Math.PI / 2, 1.18));
  out.push(makeFixture('eg-torch-wn', 'wall_torch', 'east-gate', 285.00, egY + 2.15, 17.95, -Math.PI / 2, 1.18));
  out.push(makeFixture('eg-torch-ws', 'wall_torch', 'east-gate', 285.00, egY + 2.15, 22.05, -Math.PI / 2, 1.18));
  // Tower T.01 (half=3.2) & T.02 (halfX=3.3) outer eastern faces
  out.push(makeFixture('eg-torch-t1', 'wall_torch', 'east-gate', 289.20, sampleTerrainHeight(286, 13.8) + 2.5, 13.8, Math.PI / 2, 1.15));
  out.push(makeFixture('eg-torch-t2', 'wall_torch', 'east-gate', 289.30, sampleTerrainHeight(286, 26.5) + 2.5, 26.5, Math.PI / 2, 1.15));

  // Western Harbour Molehead Towers (shaft half = 3.36 => 31.5-3.36=28.14, -25.5+3.36=-22.14) & Waterfront Warehouse (west face -54.40)
  out.push(makeFixture('mole-e-torch-n', 'wall_torch', 'harbour-west', 28.14, 5.2, 578.5, -Math.PI / 2, 1.18, true));
  out.push(makeFixture('mole-e-torch-s', 'wall_torch', 'harbour-west', 28.14, 5.2, 581.5, -Math.PI / 2, 1.18, true));
  out.push(makeFixture('mole-w-torch-n', 'wall_torch', 'harbour-west', -22.14, 5.2, 578.5, Math.PI / 2, 1.18, true));
  out.push(makeFixture('mole-w-torch-s', 'wall_torch', 'harbour-west', -22.14, 5.2, 581.5, Math.PI / 2, 1.18, true));
  out.push(makeFixture('wh-torch-n', 'wall_torch', 'harbour-west', -54.40, 3.6, 127.0, -Math.PI / 2, 1.12, true));
  out.push(makeFixture('wh-torch-s', 'wall_torch', 'harbour-west', -54.40, 3.6, 145.0, -Math.PI / 2, 1.12, true));
  // Hanging bronze lamps centered between warehouse doors (doors at z = 130, 136, 142)
  [127.6, 133.0, 139.0, 144.4].forEach((mz, i) => {
    out.push(makeFixture(`wh-hang-${i}`, 'hanging_bronze_lamp', 'harbour-west', -54.40, 3.85, mz, -Math.PI / 2, 1.12, true));
  });

  // ---------------------------------------------------------------------------
  // 6. HILLSIDE THEATRE (all 6 torches flush on solid skene wall piers — floating parodos torches relocated!)
  // ---------------------------------------------------------------------------
  // Skene wall is at group z=-10.8, mesh z=-2.2 => lz=-13.0, thick=1.812 => east face -13.906, stage face -12.094
  addTheatreFixture(out, 'theatre-torch-skene-l', 'wall_torch', -8.8, 4.95, -13.906, Math.PI, 1.18);
  addTheatreFixture(out, 'theatre-torch-skene-m1', 'wall_torch', -2.7, 4.95, -13.906, Math.PI, 1.18);
  addTheatreFixture(out, 'theatre-torch-skene-m2', 'wall_torch', 2.7, 4.95, -13.906, Math.PI, 1.18);
  addTheatreFixture(out, 'theatre-torch-skene-r', 'wall_torch', 8.8, 4.95, -13.906, Math.PI, 1.18);
  addTheatreFixture(out, 'theatre-torch-stage-w', 'wall_torch', -8.2, 3.45, -12.094, 0, 1.15);
  addTheatreFixture(out, 'theatre-torch-stage-e', 'wall_torch', 8.2, 3.45, -12.094, 0, 1.15);

  // ---------------------------------------------------------------------------
  // 7. SANCTUARY OF DEMETER & KORE (outdoor candelabra removed -> replaced by 2 civic braziers in brazierRegistry.ts)
  // ---------------------------------------------------------------------------

  // ---------------------------------------------------------------------------
  // 8. ACROPOLIS / FORTIFICATION WALL TORCHES (snapped programmatically onto actual PENINSULA_WALL_SEGMENTS faces)
  // ---------------------------------------------------------------------------
  const targetSegIndices = [0, 3, 7, 11].filter((idx) => idx < PENINSULA_WALL_SEGMENTS.length);
  targetSegIndices.forEach((segIdx, i) => {
    const seg = PENINSULA_WALL_SEGMENTS[segIdx];
    const mx = (seg.x1 + seg.x2) * 0.5;
    const mz = (seg.z1 + seg.z2) * 0.5;
    const dx = seg.x2 - seg.x1;
    const dz = seg.z2 - seg.z1;
    const len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len;
    const nz = dx / len;
    const wx = mx + nx * 1.00;
    const wz = mz + nz * 1.00;
    const rotY = Math.atan2(nx, nz);
    out.push(makeFixture(`wall-torch-${i}`, 'wall_torch', 'fortifications', wx, sampleTerrainHeight(wx, wz) + 2.15, wz, rotY, 1.15, true));
  });

  // ---------------------------------------------------------------------------
  // 9. DOMESTIC RESIDENTIAL QUARTERS (56 terracotta oil lamps mounted flush on solid front wall corners!)
  // ---------------------------------------------------------------------------
  const houseStep = Math.max(1, Math.floor(houses.length / 56));
  let domesticCount = 0;
  for (let i = 0; i < houses.length && domesticCount < 56; i += houseStep) {
    const h = houses[i];
    const turn = h.ridgeTurn === 1;
    const yaw = h.rotationY + (turn ? Math.PI / 2 : 0);
    const sx = (turn ? h.sizeZ : h.sizeX) / HOUSE_DIMS.W;
    const sz = (turn ? h.sizeX : h.sizeZ) / HOUSE_DIMS.D;
    const variantIdx = pickHouseVariant(h);
    // Solid front wall corner strip (always clear of central door & flanking windows) flush at Z_FRONT = +0.96
    const localX = (variantIdx % 2 === 0 ? 2.95 : -2.95) * sx;
    const localZ = 0.96 * sz;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const wx = h.x + (localX * c + localZ * s);
    const wz = h.z + (-localX * s + localZ * c);
    const wy = h.maxCornerY + 0.35 + Math.min(1.85, h.wallHeight * 0.48);
    out.push(
      makeFixture(
        `house-lamp-${h.id}`,
        'terracotta_lamp',
        h.zoneId,
        wx,
        wy,
        wz,
        yaw,
        1.12,
        true
      )
    );
    domesticCount++;
  }

  return out;
}

/**
 * Converts key fixtures into lightweight `WorldBrazierSpec` records so `FirelightManager`'s
 * nearest-4 shader spill responds smoothly across Agora candelabra, East Gate torches,
 * Theatre torches, Villa I lamps, and Balık Pazarı lights with zero `<pointLight>`s in Balanced.
 */
export function fixturesToFirelightEmitters(
  fixtures: ReadonlyArray<HistoricalFixtureSpec>
): WorldBrazierSpec[] {
  const out: WorldBrazierSpec[] = [];
  for (const f of fixtures) {
    if (f.family === 'terracotta_lamp' && !f.zone.includes('villa')) continue;
    const fl = f.flameWorldPositions[0];
    if (!fl) continue;
    out.push({
      id: `fx-${f.id}`,
      variant: f.family === 'wall_torch' ? 'harbour' : 'domestic',
      x: fl[0],
      y: f.y,
      z: fl[2],
      scale: f.scale,
      flameY: fl[1],
      radius: f.spillRadius * 1.85,
      weight: f.firelightWeight,
      phase: f.phase,
      isConjectural: f.isConjectural,
    });
  }
  return out;
}

export interface FixtureInventorySummary {
  total: number;
  byFamily: Record<HistoricalFixtureFamily, number>;
  byZone: Record<string, number>;
}

export function summarizeFixtureInventory(
  fixtures: ReadonlyArray<HistoricalFixtureSpec>
): FixtureInventorySummary {
  const byFamily: Record<HistoricalFixtureFamily, number> = {
    terracotta_lamp: 0,
    hanging_bronze_lamp: 0,
    candelabrum_stand: 0,
    wall_torch: 0,
  };
  const byZone: Record<string, number> = {};
  for (const f of fixtures) {
    byFamily[f.family] += 1;
    byZone[f.zone] = (byZone[f.zone] || 0) + 1;
  }
  return { total: fixtures.length, byFamily, byZone };
}
