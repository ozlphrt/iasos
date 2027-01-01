import { CIVIC_ROT_Y, civicLocalToWorld, rotatePointAround, VILLA_ROT_Y } from './civicTransform.ts';
import type { HousePlacement } from './cityBlockouts.ts';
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
  // 1. ROMAN AGORA & NORTH PROPYLON (42 fixtures across all 4 families)
  // ---------------------------------------------------------------------------
  // 14 stately 3-arm bronze candelabra along the 4 inner colonnade walkways
  const agoraCandPos: Array<[number, number]> = [
    [-11.2, -62], [-11.2, -32], [-11.2, -2],
    [47.2, -62], [47.2, -38], [47.2, -16], [47.2, 6],
    [2.0, -71.5], [18.0, -71.5], [34.0, -71.5],
    [2.0, 18.8], [34.0, 18.8],
    [10.0, -48], [26.0, -48],
  ];
  agoraCandPos.forEach(([lx, lz], i) => {
    addCivicFixture(out, `agora-cand-${i}`, 'candelabrum_stand', 'agora', lx, 4.78, lz, (i * 0.7) % (Math.PI * 2), 1.08);
  });

  // 14 hanging bronze lamps on Agora inner stoa walls & North Propylon
  const agoraHangSpecs: Array<[number, number, number, number]> = [
    // North stoa wall facing South (+Z_local => rotY = 0)
    [-8, 7.35, -79.4, 0], [8, 7.35, -79.4, 0], [28, 7.35, -79.4, 0], [42, 7.35, -79.4, 0],
    // East stoa wall facing West (-X_local => rotY = -π/2)
    [55.3, 7.35, -56, -Math.PI / 2], [55.3, 7.35, -36, -Math.PI / 2], [55.3, 7.35, -16, -Math.PI / 2], [55.3, 7.35, 4, -Math.PI / 2],
    // West stoa wall facing East (+X_local => rotY = +π/2)
    [-19.1, 7.35, -56, Math.PI / 2], [-19.1, 7.35, -32, Math.PI / 2], [-19.1, 7.35, -8, Math.PI / 2],
    // South stoa wall facing North (-Z_local => rotY = π)
    [-4, 7.35, 26.8, Math.PI], [40, 7.35, 26.8, Math.PI],
    // North Propylon outer face north side
    [18.0, 7.35, -86.2, Math.PI],
  ];
  agoraHangSpecs.forEach(([lx, ly, lz, rot], i) => {
    addCivicFixture(out, `agora-hang-${i}`, 'hanging_bronze_lamp', 'agora', lx, ly, lz, rot, 1.15);
  });

  // 10 terracotta oil lamps on carved wall shelves inside Agora stoa piers
  const agoraClaySpecs: Array<[number, number, number, number]> = [
    [-14, 6.25, -79.4, 0], [0, 6.25, -79.4, 0], [36, 6.25, -79.4, 0], [50, 6.25, -79.4, 0],
    [55.3, 6.25, -46, -Math.PI / 2], [55.3, 6.25, -26, -Math.PI / 2], [55.3, 6.25, -6, -Math.PI / 2],
    [-19.1, 6.25, -44, Math.PI / 2], [-19.1, 6.25, -20, Math.PI / 2],
    [22, 6.25, 26.8, Math.PI],
  ];
  agoraClaySpecs.forEach(([lx, ly, lz, rot], i) => {
    addCivicFixture(out, `agora-clay-${i}`, 'terracotta_lamp', 'agora', lx, ly, lz, rot, 1.15);
  });

  // 4 paired wall torches framing North Propylon & South Exit arches
  addCivicFixture(out, 'agora-torch-nw', 'wall_torch', 'agora', 14.0, 6.95, -80.98, Math.PI, 1.15);
  addCivicFixture(out, 'agora-torch-ne', 'wall_torch', 'agora', 22.0, 6.95, -80.98, Math.PI, 1.15);
  addCivicFixture(out, 'agora-torch-sw', 'wall_torch', 'agora', 14.0, 6.95, 28.05, 0, 1.15);
  addCivicFixture(out, 'agora-torch-se', 'wall_torch', 'agora', 22.0, 6.95, 28.05, 0, 1.15);

  // ---------------------------------------------------------------------------
  // 2. SOUTH AGORA & BOULEUTERION (20 fixtures)
  // ---------------------------------------------------------------------------
  const southAgoraCand: Array<[number, number]> = [
    [20.5, 44], [33.5, 44], [20.5, 64], [33.5, 64], [20.5, 82], [33.5, 82],
  ];
  southAgoraCand.forEach(([lx, lz], i) => {
    addCivicFixture(out, `s-agora-cand-${i}`, 'candelabrum_stand', 'south-agora', lx, 4.78, lz, i * 1.1, 1.05);
  });
  const southAgoraHang: Array<[number, number, number, number]> = [
    [16.2, 7.1, 50, Math.PI / 2], [16.2, 7.1, 68, Math.PI / 2], [16.2, 7.1, 84, Math.PI / 2],
    [37.8, 7.1, 50, -Math.PI / 2], [37.8, 7.1, 68, -Math.PI / 2], [37.8, 7.1, 84, -Math.PI / 2],
  ];
  southAgoraHang.forEach(([lx, ly, lz, rot], i) => {
    addCivicFixture(out, `s-agora-hang-${i}`, 'hanging_bronze_lamp', 'south-agora', lx, ly, lz, rot, 1.1);
  });

  // Bouleuterion (4 candelabra + 4 hanging bronze lamps)
  addCivicFixture(out, 'boul-cand-nw', 'candelabrum_stand', 'bouleuterion', -9.2, 4.78, 30.2, 0.4, 1.04);
  addCivicFixture(out, 'boul-cand-ne', 'candelabrum_stand', 'bouleuterion', 9.2, 4.78, 30.2, 2.5, 1.04);
  addCivicFixture(out, 'boul-cand-sw', 'candelabrum_stand', 'bouleuterion', -9.2, 4.78, 42.5, 1.2, 1.04);
  addCivicFixture(out, 'boul-cand-se', 'candelabrum_stand', 'bouleuterion', 9.2, 4.78, 42.5, 4.0, 1.04);
  addCivicFixture(out, 'boul-hang-w', 'hanging_bronze_lamp', 'bouleuterion', -12.6, 7.0, 36.0, Math.PI / 2, 1.1);
  addCivicFixture(out, 'boul-hang-e', 'hanging_bronze_lamp', 'bouleuterion', 12.6, 7.0, 36.0, -Math.PI / 2, 1.1);
  addCivicFixture(out, 'boul-hang-sw', 'hanging_bronze_lamp', 'bouleuterion', -6.8, 7.0, 47.0, 0, 1.1);
  addCivicFixture(out, 'boul-hang-se', 'hanging_bronze_lamp', 'bouleuterion', 6.8, 7.0, 47.0, 0, 1.1);

  // ---------------------------------------------------------------------------
  // 3. BALIK PAZARI / MAINLAND MAUSOLEUM (18 fixtures: courtyard + East Portal)
  // ---------------------------------------------------------------------------
  // 6 candelabra around the marble courtyard & temple podium flanks
  const mausBaseY = 3.0;
  const mausCandOffsets: Array<[number, number]> = [
    [-124.5, -245.5], [-124.5, -276.5],
    [-99.5, -245.5], [-99.5, -276.5],
    [-108.0, -254.0], [-108.0, -268.0],
  ];
  mausCandOffsets.forEach(([mx, mz], i) => {
    out.push(makeFixture(`balik-cand-${i}`, 'candelabrum_stand', 'balik-pazari', mx, mausBaseY, mz, i * 0.9, 1.12));
  });
  // 8 hanging bronze lamps inside the 4 covered porticoes
  const mausHang: Array<[number, number, number]> = [
    [-120, -284.3, 0], [-104, -284.3, 0],
    [-120, -237.7, Math.PI], [-104, -237.7, Math.PI],
    [-131.3, -251, Math.PI / 2], [-131.3, -271, Math.PI / 2],
    [-92.7, -251, -Math.PI / 2], [-92.7, -271, -Math.PI / 2],
  ];
  mausHang.forEach(([mx, mz, rot], i) => {
    out.push(makeFixture(`balik-hang-${i}`, 'hanging_bronze_lamp', 'balik-pazari', mx, 5.45, mz, rot, 1.15));
  });
  // 4 paired wall torches flanking the East Portal & exterior east decal wall
  out.push(makeFixture('balik-torch-pn', 'wall_torch', 'balik-pazari', -91.78, 5.15, -263.4, Math.PI / 2, 1.18));
  out.push(makeFixture('balik-torch-ps', 'wall_torch', 'balik-pazari', -91.78, 5.15, -258.6, Math.PI / 2, 1.18));
  out.push(makeFixture('balik-torch-dn', 'wall_torch', 'balik-pazari', -91.78, 5.15, -281.8, Math.PI / 2, 1.12));
  out.push(makeFixture('balik-torch-ds', 'wall_torch', 'balik-pazari', -91.78, 5.15, -265.8, Math.PI / 2, 1.12));

  // ---------------------------------------------------------------------------
  // 4. HOUSE OF THE MOSAICS / VILLA I (14 fixtures including Q1 & Q2 hero anchors)
  // ---------------------------------------------------------------------------
  // Q1 hero terracotta lamps on Villa I north exterior wall & peristyle walls (clear of decal)
  addVillaFixture(out, 'villa-clay-hero-n', 'terracotta_lamp', 4.4, 1.55, -11.34, Math.PI, 1.25);
  addVillaFixture(out, 'villa-clay-n-w', 'terracotta_lamp', -4.4, 1.55, -11.34, Math.PI, 1.15);
  addVillaFixture(out, 'villa-clay-peri-e1', 'terracotta_lamp', 7.9, 1.60, 4.0, -Math.PI / 2, 1.1);
  addVillaFixture(out, 'villa-clay-peri-e2', 'terracotta_lamp', 7.9, 1.60, 10.5, -Math.PI / 2, 1.1);
  addVillaFixture(out, 'villa-clay-peri-w1', 'terracotta_lamp', -9.4, 1.60, 4.0, Math.PI / 2, 1.1);
  addVillaFixture(out, 'villa-clay-peri-w2', 'terracotta_lamp', -9.4, 1.60, 10.5, Math.PI / 2, 1.1);
  // Q2 hero hanging bronze lamps flanking Villa I north entrance (below decal) & inner pastas
  addVillaFixture(out, 'villa-hang-hero-n', 'hanging_bronze_lamp', 3.0, 2.05, -11.34, Math.PI, 1.22);
  addVillaFixture(out, 'villa-hang-n-w', 'hanging_bronze_lamp', -5.4, 2.05, -11.34, Math.PI, 1.15);
  addVillaFixture(out, 'villa-hang-pastas-w', 'hanging_bronze_lamp', -4.2, 2.65, 2.4, 0, 1.1);
  addVillaFixture(out, 'villa-hang-pastas-e', 'hanging_bronze_lamp', 3.4, 2.65, 2.4, 0, 1.1);
  addVillaFixture(out, 'villa-hang-s-w', 'hanging_bronze_lamp', -4.5, 2.55, 14.7, Math.PI, 1.1);
  addVillaFixture(out, 'villa-hang-s-e', 'hanging_bronze_lamp', 3.5, 2.55, 14.7, Math.PI, 1.1);
  // 2 bronze candelabra framing Villa I peristyle court
  addVillaFixture(out, 'villa-cand-w', 'candelabrum_stand', -4.8, 0.18, 8.2, 0.8, 1.02);
  addVillaFixture(out, 'villa-cand-e', 'candelabrum_stand', 3.8, 0.18, 8.2, 2.4, 1.02);

  // ---------------------------------------------------------------------------
  // 5. EAST GATE, ISTHMUS GATE & FORTIFICATIONS (16 wall torches)
  // ---------------------------------------------------------------------------
  const egY = sampleTerrainHeight(286, 20.0);
  // Paired Q4 hero wall torches flanking the East Gate exterior (+X) & interior (-X) jambs
  out.push(makeFixture('eg-torch-en', 'wall_torch', 'east-gate', 287.02, egY + 2.15, 17.95, Math.PI / 2, 1.18));
  out.push(makeFixture('eg-torch-es', 'wall_torch', 'east-gate', 287.02, egY + 2.15, 22.05, Math.PI / 2, 1.18));
  out.push(makeFixture('eg-torch-wn', 'wall_torch', 'east-gate', 284.98, egY + 2.15, 17.95, -Math.PI / 2, 1.18));
  out.push(makeFixture('eg-torch-ws', 'wall_torch', 'east-gate', 284.98, egY + 2.15, 22.05, -Math.PI / 2, 1.18));
  // Tower T.01 & T.02 outer eastern approach flanks
  out.push(makeFixture('eg-torch-t1', 'wall_torch', 'east-gate', 289.25, sampleTerrainHeight(286, 13.8) + 2.5, 13.8, Math.PI / 2, 1.15));
  out.push(makeFixture('eg-torch-t2', 'wall_torch', 'east-gate', 289.35, sampleTerrainHeight(286, 26.5) + 2.5, 26.5, Math.PI / 2, 1.15));

  // Isthmus Gate ruined jambs (anchored along rotated gate axis at 18, -142, rotY = -0.22π)
  const igBase = sampleTerrainHeight(18, -142);
  const igRot = -Math.PI * 0.22;
  const igOffs: Array<[number, number, number]> = [
    [-7.8, -6.5, Math.PI], [7.8, -6.5, Math.PI],
    [-7.8, 6.5, 0], [7.8, 6.5, 0],
  ];
  igOffs.forEach(([lx, lz, localRot], i) => {
    const wp = rotatePointAround(18 + lx, -142 + lz, 18, -142, igRot);
    out.push(makeFixture(`isthmus-torch-${i}`, 'wall_torch', 'isthmus-gate', wp.x, igBase + 2.1, wp.z, igRot + localRot, 1.15));
  });

  // Western Harbour Molehead Towers & Waterfront Warehouse (6 wall torches + 4 hanging bronze lamps)
  out.push(makeFixture('mole-e-torch-n', 'wall_torch', 'harbour-west', 28.05, 5.2, 578.5, -Math.PI / 2, 1.18, true));
  out.push(makeFixture('mole-e-torch-s', 'wall_torch', 'harbour-west', 28.05, 5.2, 581.5, -Math.PI / 2, 1.18, true));
  out.push(makeFixture('mole-w-torch-n', 'wall_torch', 'harbour-west', -22.05, 5.2, 578.5, Math.PI / 2, 1.18, true));
  out.push(makeFixture('mole-w-torch-s', 'wall_torch', 'harbour-west', -22.05, 5.2, 581.5, Math.PI / 2, 1.18, true));
  out.push(makeFixture('wh-torch-n', 'wall_torch', 'harbour-west', -54.52, 3.6, 127.0, -Math.PI / 2, 1.12, true));
  out.push(makeFixture('wh-torch-s', 'wall_torch', 'harbour-west', -54.52, 3.6, 145.0, -Math.PI / 2, 1.12, true));
  [-130.0, -134.0, -138.0, -142.0].forEach((mz, i) => {
    out.push(makeFixture(`wh-hang-${i}`, 'hanging_bronze_lamp', 'harbour-west', -54.52, 3.85, -mz, -Math.PI / 2, 1.12, true));
  });

  // ---------------------------------------------------------------------------
  // 6. HILLSIDE THEATRE (6 wall torches on parodos & east exterior skene wall!)
  // ---------------------------------------------------------------------------
  addTheatreFixture(out, 'theatre-torch-skene-l', 'wall_torch', -8.8, 4.95, -13.98, Math.PI, 1.18);
  addTheatreFixture(out, 'theatre-torch-skene-m1', 'wall_torch', -2.7, 4.95, -13.98, Math.PI, 1.18);
  addTheatreFixture(out, 'theatre-torch-skene-m2', 'wall_torch', 2.7, 4.95, -13.98, Math.PI, 1.18);
  addTheatreFixture(out, 'theatre-torch-skene-r', 'wall_torch', 8.8, 4.95, -13.98, Math.PI, 1.18);
  addTheatreFixture(out, 'theatre-torch-par-w', 'wall_torch', -14.2, 3.25, -4.45, Math.PI, 1.15);
  addTheatreFixture(out, 'theatre-torch-par-e', 'wall_torch', 14.2, 3.25, -4.45, Math.PI, 1.15);

  // ---------------------------------------------------------------------------
  // 7. SANCTUARY OF DEMETER & KORE (2 bronze candelabra)
  // ---------------------------------------------------------------------------
  let demMaxH = -Infinity;
  for (const dx of [-9.5, 0, 9.5]) {
    for (const dz of [-8.0, 0, 8.0]) {
      const h = sampleTerrainHeight(165 + dx, 576 + dz);
      if (h > demMaxH) demMaxH = h;
    }
  }
  const demY = demMaxH - 0.15;
  out.push(makeFixture('dem-cand-w', 'candelabrum_stand', 'demeter-kore', 161.2, demY, 583.0, 0.3, 1.08, true));
  out.push(makeFixture('dem-cand-e', 'candelabrum_stand', 'demeter-kore', 168.8, demY, 583.0, 2.8, 1.08, true));

  // ---------------------------------------------------------------------------
  // 8. ACROPOLIS / SE TERRACE FORTIFICATION TORCHES (4 torches)
  // ---------------------------------------------------------------------------
  const bastionPts: Array<[number, number, number]> = [
    [306, -22, Math.PI * 0.4],
    [334, 54, Math.PI * 0.3],
    [154, -96, Math.PI],
    [86, -101, Math.PI],
  ];
  bastionPts.forEach(([bx, bz, rot], i) => {
    out.push(makeFixture(`wall-torch-${i}`, 'wall_torch', 'fortifications', bx, sampleTerrainHeight(bx, bz) + 3.2, bz, rot, 1.18, true));
  });

  // ---------------------------------------------------------------------------
  // 9. DOMESTIC RESIDENTIAL QUARTERS (56 terracotta oil lamps mounted flush on house front walls!)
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
    // House front body wall sits at local z = +0.96 (`Z_FRONT`); offset by scaled size + 0.02 m
    const localX = (variantIdx % 2 === 0 ? 1.15 : -1.15) * sx;
    const localZ = 0.96 * sz + 0.02;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const wx = h.x + (localX * c + localZ * s);
    const wz = h.z + (-localX * s + localZ * c);
    const wy = h.maxCornerY + 0.35 + Math.min(1.95, h.wallHeight * 0.52);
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
