import * as THREE from 'three';
import type { BoxCollider } from '../navigation/collisionEngine.ts';
import { MeshBuilder, rngFrom, tint, type V3 } from './proceduralKit.ts';
import { sampleTerrainHeight } from './terrain.ts';

/**
 * Bakdakhin / Horologhion Monumental Tomb ("Saat Kulesi") — Northern Mainland Cemetery No. 1.
 *
 * Metrics anchored to Masturzo 1996 / 2007-08 (B01), Berti et al. 2004 (B02), and
 * Baldıran & Pehlivan 2015/2020 (B04), using Masturzo's Roman design foot ≈ 0.296 m.
 * Upper pavilion is intentionally non-square (4.04 × 4.14 m) per B01 pp. 96-97.
 * No clock face, bell, clock mechanism, modern iron gate, or modern restoration brick.
 */
export const BAKDAKHIN_METRICS = {
  /** 37.286854° N, 27.587519° E relative to Agora origin (37.279420° N, 27.584050° E). */
  anchorX: 307.3,
  anchorZ: -825.1,
  romanFootM: 0.296,
  totalHeightApprox: 9.06,
  /** Slightly irregular upper aedicula exterior (13.65 × 14 ft). */
  upperExtW: 4.04,
  upperExtD: 4.14,
  upperChamberW: 2.43,
  /** Lower burial chamber exterior proportioned from B02 photos & B01 niche spans (provisional T). */
  lowerExtW: 4.86,
  lowerExtD: 4.98,
  lowerDoorW: 1.24,
  lowerDoorH: 2.08,
  /** Lower chamber three arcosolia/niches (B01 p. 94 metric text). */
  lowerNicheW: 2.29,
  sideNicheD: 0.52,
  rearNicheD: 0.88,
  /** Stepped datums (B01 pp. 96-97 design feet). */
  frontUpperDatumY: 4.44, // 15 ft above west base ref
  sidePierBaseY: 4.14, // ~1 ft lower than front datum
  rearCorniceY: 3.55, // rear dividing cornice above local base
  archSpringY: 6.81, // +8 ft above front upper datum
  /** Three open upper arches (south slightly wider than E/W). */
  southArchSpan: 2.13, // ~7.2 ft
  sideArchSpan: 2.07, // ~7.0 ft
  /** Slender reconstructed front columns (H/D per B01). */
  frontColumnH: 2.37, // ~8 ft
  frontColumnDia: 0.20, // ~2/3 ft
  frontColumnRecess: 0.30, // ~1 ft behind face
  sideFrontPierW: 1.12, // ~3.8 ft
  sideRearPierW: 0.98, // ~3.3 ft
  /** Front stepped architectural transition (NOT a ground-to-upper staircase). */
  frontStepRise: 1.04, // ~3.5 ft
  /** Lower south dressed limestone facing imprint zone (5 courses × 0.46 m). */
  lowerSouthFacingCourses: 5,
  lowerSouthCourseH: 0.46,
  /** Rear plaster false ashlar alternating courses (B01 M). */
  rearFalseCourseA: 0.43,
  rearFalseCourseB: 0.38,
  /** Upper arch brick ring module (B01 M). */
  archBrickModule: 0.30,
  /** Lower interior clear floor elevation above local bedrock datum. */
  lowerFloorY: 0.22,
} as const;

export interface SailVaultOptions {
  spanX: number;
  spanZ: number;
  baseY: number;
  crownRise: number;
  segments?: number;
  /** True for raised upper elliptical sail vault; false for depressed lower vault. */
  elliptical?: boolean;
  /** Optional shell thickness to generate watertight inner+outer extrados shell. */
  thickness?: number;
}

/**
 * Generates a doubly-curved sail vault (pendentive dome trimmed to rectangular wall perimeter).
 * Lower burial vault is depressed (crownRise ≈ 0.85 m); upper pavilion vault is raised
 * elliptical (crownRise ≈ 1.48 m) with visibly distinct section curvature.
 */
export function createSailVaultGeometry(opts: SailVaultOptions): THREE.BufferGeometry {
  const seg = Math.max(8, opts.segments ?? 16);
  const hx = opts.spanX * 0.5;
  const hz = opts.spanZ * 0.5;
  const t = opts.thickness ?? 0;

  const evalY = (nx: number, nz: number, rise: number): number => {
    if (opts.elliptical) {
      // Corner pendentive transitions into higher central elliptical cupola
      const r2 = Math.min(1.0, (nx * nx + nz * nz) * 0.5);
      const sq = Math.max(0, 1.0 - r2);
      const center = Math.max(0, 1.0 - (nx * nx * 0.85 + nz * nz * 0.92));
      return rise * (0.48 * Math.sqrt(sq) + 0.52 * Math.pow(center, 0.72));
    }
    // Depressed lower sail vault: flatter low-profile spherical cap trimmed to walls
    const r2 = Math.min(1.0, (nx * nx + nz * nz) * 0.5);
    return rise * Math.sqrt(Math.max(0, 1.0 - r2));
  };

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const pushShell = (yOff: number, rise: number, flip: boolean) => {
    const start = positions.length / 3;
    for (let iz = 0; iz <= seg; iz++) {
      const vz = iz / seg;
      const nz = vz * 2 - 1;
      for (let ix = 0; ix <= seg; ix++) {
        const vx = ix / seg;
        const nx = vx * 2 - 1;
        positions.push(nx * hx, opts.baseY + yOff + evalY(nx, nz, rise), nz * hz);
        uvs.push(vx * 2, vz * 2);
      }
    }
    const stride = seg + 1;
    for (let iz = 0; iz < seg; iz++) {
      for (let ix = 0; ix < seg; ix++) {
        const a = start + iz * stride + ix;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        if (flip) {
          indices.push(a, b, d, a, d, c);
        } else {
          indices.push(a, d, b, a, c, d);
        }
      }
    }
  };

  // Underside (intrados) faces downward into chamber
  pushShell(0, opts.crownRise, true);
  if (t > 0) {
    // Upper outer extrados shell faces upward
    pushShell(t, opts.crownRise + t * 0.55, false);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates radial terracotta brick voussoir arch geometry (module ≈ 0.30 m)
 * aligned in the XY plane centered at (0, 0, 0), opening along +Z/-Z.
 */
export function createArchVoussoirRingGeometry(
  span: number,
  depth: number,
  ringThickness = 0.30,
  segments = 15
): THREE.BufferGeometry {
  const rIn = span * 0.5;
  const rOut = rIn + ringThickness;
  const shape = new THREE.Shape();
  shape.absarc(0, 0, rOut, 0, Math.PI, false);
  shape.lineTo(-rIn, 0);
  shape.absarc(0, 0, rIn, Math.PI, 0, true);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.012,
    bevelSegments: 1,
    curveSegments: segments,
  });
  geo.translate(0, 0, -depth * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates arched spandrel infill above an open semicircular arch ring up to topY.
 */
export function createArchSpandrelGeometry(
  span: number,
  topH: number,
  depth: number,
  segments = 16
): THREE.BufferGeometry {
  const r = span * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-r, 0);
  shape.lineTo(-r, topH);
  shape.lineTo(r, topH);
  shape.lineTo(r, 0);
  shape.absarc(0, 0, r, 0, Math.PI, false);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: false,
    curveSegments: segments,
  });
  geo.translate(0, 0, -depth * 0.5);
  geo.computeVertexNormals();
  return geo;
}

export interface BakdakhinGeometrySet {
  /** Structural rubble-mortar masonry core (seed-invariant measured dimensions). */
  coreMasonryGeo: THREE.BufferGeometry;
  /** Reconstructed lower south dressed limestone facing (5 × 0.46 m courses, 0.30 m pilaster margins). */
  southFacingGeo: THREE.BufferGeometry;
  /** Reconstructed matte lime plaster with alternating 0.43 / 0.38 m false ashlar incisions. */
  limePlasterGeo: THREE.BufferGeometry;
  /** Dividing cornice stepping across front/side/rear datums + stepped transition. */
  corniceGeo: THREE.BufferGeometry;
  /** Lower depressed sail vault (intrados + shell). */
  lowerVaultGeo: THREE.BufferGeometry;
  /** Upper raised elliptical sail vault (intrados + extrados shell). */
  upperVaultGeo: THREE.BufferGeometry;
  /** Three radial brick arch voussoir rings (S 2.13 m, E/W 2.07 m). */
  southArchRingGeo: THREE.BufferGeometry;
  sideArchRingGeo: THREE.BufferGeometry;
  /** Spandrels framing the three open arches up to cornice line. */
  southSpandrelGeo: THREE.BufferGeometry;
  sideSpandrelGeo: THREE.BufferGeometry;
  /** Stepped natural bedrock plinth conforming to north-sloping ground. */
  bedrockPlinthGeo: THREE.BufferGeometry;
  dispose: () => void;
}

/**
 * Pure deterministic builder for the Bakdakhin/Horologhion tomb. Structural dimensions
 * are invariant across seeds; seed only affects subtle stone hue/micro-chipping on cladding.
 */
export function buildBakdakhinGeometries(seed = 1500): BakdakhinGeometrySet {
  const m = BAKDAKHIN_METRICS;
  const rng = rngFrom(seed ^ 0x5aa7);
  const X: V3 = [1, 0, 0];
  const Y: V3 = [0, 1, 0];
  const Z: V3 = [0, 0, 1];

  // --- 1. Structural masonry core: hollow lower chamber + 3 arcosolia niches + 4 upper compound piers + closed N wall ---
  const core = new MeshBuilder();
  const lhx = m.lowerExtW * 0.5; // 2.43 m
  const lhz = m.lowerExtD * 0.5; // 2.49 m
  const chx = 1.24; // interior chamber half-width (~2.48 m clear)
  const chz = 1.24;
  const lowerTop = m.frontUpperDatumY;
  const wallT_E = lhx - chx; // 1.19 m thick (hosts 0.52 m niche cleanly!)
  const wallT_N = lhz - chz; // 1.25 m thick (hosts 0.88 m deeper rear niche cleanly!)
  const doorH = m.lowerDoorH;
  const doorHalf = m.lowerDoorW * 0.5;

  const pushBox = (
    b: MeshBuilder,
    cx: number,
    cy: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    col: V3,
    jitter = 0
  ) => {
    b.setColor(...col);
    b.obox([cx, cy, cz], X, Y, Z, sx * 0.5, sy * 0.5, sz * 0.5, jitter > 0 ? { rng, jitter } : undefined);
  };

  // Lower floor slab seated deep into bedrock (extends -1.6 m below datum for sloped rock)
  pushBox(core, 0, m.lowerFloorY - 0.9, 0, m.lowerExtW + 0.04, 1.8, m.lowerExtD + 0.04, [0.76, 0.72, 0.65]);

  // South lower wall with real rectangular entrance doorway (1.24 × 2.08 m)
  const sSideW = lhx - doorHalf;
  const sWallT = lhz - chz;
  const sWallCz = lhz - sWallT * 0.5;
  pushBox(core, -(doorHalf + sSideW * 0.5), lowerTop * 0.5, sWallCz, sSideW, lowerTop, sWallT, [0.78, 0.73, 0.65]);
  pushBox(core, doorHalf + sSideW * 0.5, lowerTop * 0.5, sWallCz, sSideW, lowerTop, sWallT, [0.78, 0.73, 0.65]);
  // Lintel mass above doorway
  const lintelH = lowerTop - doorH;
  pushBox(core, 0, doorH + lintelH * 0.5, sWallCz, m.lowerDoorW + 0.02, lintelH, sWallT, [0.75, 0.70, 0.62]);

  // North lower wall (outer backing behind 0.88 m deep rear burial niche, leaving real recess!)
  const nBackT = wallT_N - m.rearNicheD; // 0.37 m solid back wall
  pushBox(core, 0, lowerTop * 0.5, -lhz + nBackT * 0.5, m.lowerExtW, lowerTop, nBackT, [0.76, 0.72, 0.64]);
  // Flanking north niche cheeks (outside 2.29 m niche width)
  const nCheekW = lhx - m.lowerNicheW * 0.5;
  pushBox(core, -(lhx - nCheekW * 0.5), lowerTop * 0.5, -chz - m.rearNicheD * 0.5, nCheekW, lowerTop, m.rearNicheD, [0.75, 0.71, 0.63]);
  pushBox(core, lhx - nCheekW * 0.5, lowerTop * 0.5, -chz - m.rearNicheD * 0.5, nCheekW, lowerTop, m.rearNicheD, [0.75, 0.71, 0.63]);
  // Raised rear funerary arcosolium platform shelf inside deeper north niche
  pushBox(core, 0, 0.56, -chz - m.rearNicheD * 0.5, m.lowerNicheW, 0.68, m.rearNicheD - 0.04, [0.80, 0.76, 0.68]);

  // East & West lower walls (outer backing behind 0.52 m wide side arcosolia niches)
  const ewBackT = wallT_E - m.sideNicheD; // 0.67 m solid masonry backing
  const ewCheekD = lhz - m.lowerNicheW * 0.5;
  for (const side of [-1, 1]) {
    pushBox(core, side * (lhx - ewBackT * 0.5), lowerTop * 0.5, 0, ewBackT, lowerTop, m.lowerExtD, [0.76, 0.72, 0.64]);
    pushBox(core, side * (chx + m.sideNicheD * 0.5), lowerTop * 0.5, -(lhz - ewCheekD * 0.5), m.sideNicheD, lowerTop, ewCheekD, [0.75, 0.71, 0.63]);
    pushBox(core, side * (chx + m.sideNicheD * 0.5), lowerTop * 0.5, lhz - ewCheekD * 0.5, m.sideNicheD, lowerTop, ewCheekD, [0.75, 0.71, 0.63]);
    // Upper light aperture frame flanks (real small opening above arch height)
    pushBox(core, side * (lhx - ewBackT * 0.5), 3.35, 0, ewBackT + 0.02, 0.44, 0.52, [0.68, 0.64, 0.57]);
  }

  // Upper open aedicula pavilion (slightly non-square 4.04 × 4.14 m, closed North wall!)
  const uhx = m.upperExtW * 0.5; // 2.02 m
  const uhz = m.upperExtD * 0.5; // 2.07 m
  const uChamberHalf = m.upperChamberW * 0.5; // 1.215 m
  const southPierW = (m.upperExtW - m.southArchSpan) * 0.5; // 0.955 m (> 3 ft per B01!)
  const pierFrontD = m.sideFrontPierW; // 1.12 m
  const pierRearD = m.sideRearPierW; // 0.98 m
  const upperBaseY = m.frontUpperDatumY;
  const sideSpringH = m.archSpringY - m.sidePierBaseY; // ~2.67 m (9 ft per B01!)
  const frontPierH = m.archSpringY - upperBaseY; // 2.37 m (8 ft)
  const upperTopWallY = m.archSpringY + m.southArchSpan * 0.5 + 0.48; // ~8.35 m crown entablature

  // Upper floor deck sitting over lower vault
  pushBox(core, 0, upperBaseY - 0.14, 0, m.upperExtW, 0.28, m.upperExtD, [0.78, 0.74, 0.67]);

  // Two front compound corner piers (South face, with inner column recess socket!)
  for (const side of [-1, 1]) {
    const innerPierW = southPierW - m.frontColumnRecess; // ~0.655 m solid behind column recess
    pushBox(
      core,
      side * (uhx - innerPierW * 0.5),
      upperBaseY + frontPierH * 0.5,
      uhz - pierFrontD * 0.5,
      innerPierW,
      frontPierH,
      pierFrontD,
      [0.80, 0.76, 0.68]
    );
    // Socketed stone plinth block under slender front column
    pushBox(
      core,
      side * (m.southArchSpan * 0.5 + m.frontColumnRecess * 0.5),
      upperBaseY + 0.14,
      uhz - m.frontColumnRecess * 0.55,
      m.frontColumnRecess + 0.08,
      0.28,
      0.34,
      [0.83, 0.79, 0.71]
    );
    // Side return mass dropping slightly lower (to sidePierBaseY ≈ 4.14 m)
    pushBox(
      core,
      side * (uhx - (uhx - uChamberHalf) * 0.5),
      m.sidePierBaseY + sideSpringH * 0.5,
      uhz - pierFrontD * 0.5,
      uhx - uChamberHalf,
      sideSpringH,
      pierFrontD * 0.68,
      [0.77, 0.73, 0.65]
    );
    // Rear compound piers (North-East & North-West)
    pushBox(
      core,
      side * (uhx - southPierW * 0.5),
      m.rearCorniceY + (m.archSpringY - m.rearCorniceY) * 0.5,
      -uhz + pierRearD * 0.5,
      southPierW,
      m.archSpringY - m.rearCorniceY,
      pierRearD,
      [0.78, 0.74, 0.66]
    );
  }

  // Closed North (rear) upper wall spanning between rear compound piers
  const nUpperT = uhz - uChamberHalf;
  pushBox(
    core,
    0,
    m.rearCorniceY + (upperTopWallY - m.rearCorniceY) * 0.5,
    -uhz + nUpperT * 0.5,
    m.upperExtW,
    upperTopWallY - m.rearCorniceY,
    nUpperT,
    [0.79, 0.75, 0.67]
  );

  // Upper perimeter crown ring / entablature beams framing vault base
  const beamH = 0.44;
  pushBox(core, 0, upperTopWallY - beamH * 0.5, uhz - 0.36, m.upperExtW + 0.14, beamH, 0.72, [0.83, 0.79, 0.71]);
  pushBox(core, 0, upperTopWallY - beamH * 0.5, -uhz + 0.36, m.upperExtW + 0.14, beamH, 0.72, [0.83, 0.79, 0.71]);
  pushBox(core, -uhx + 0.36, upperTopWallY - beamH * 0.5, 0, 0.72, beamH, m.upperExtD + 0.14, [0.83, 0.79, 0.71]);
  pushBox(core, uhx - 0.36, upperTopWallY - beamH * 0.5, 0, 0.72, beamH, m.upperExtD + 0.14, [0.83, 0.79, 0.71]);

  // --- 2. Lower South Dressed Limestone Facing (5 × 0.46 m courses, 0.30 m pilaster margins) ---
  const facing = new MeshBuilder();
  const faceZ = lhz + 0.04;
  const pilMargin = 0.30;
  const faceSpanW = m.lowerExtW - pilMargin * 2;
  const startY = 0.45;
  for (let row = 0; row < m.lowerSouthFacingCourses; row++) {
    const cy = startY + (row + 0.5) * m.lowerSouthCourseH;
    const ch = m.lowerSouthCourseH - 0.015;
    let x = -faceSpanW * 0.5;
    while (x < faceSpanW * 0.5 - 0.05) {
      const bw = Math.min(faceSpanW * 0.5 - x, 0.72 + rng() * 0.48);
      const bx = x + bw * 0.5;
      // Leave clean cutout for rectangular South doorway
      if (cy < doorH + 0.05 && Math.abs(bx) < doorHalf + 0.18) {
        x += bw;
        continue;
      }
      pushBox(
        facing,
        bx,
        cy,
        faceZ,
        bw - 0.018,
        ch,
        0.09,
        tint([0.86, 0.82, 0.74], rng, 0.09, 0.04),
        0.008
      );
      x += bw;
    }
  }
  // Corner pilasters framing the dressed south facing
  for (const side of [-1, 1]) {
    pushBox(facing, side * (lhx - pilMargin * 0.5), 2.15, faceZ + 0.02, pilMargin, 3.85, 0.12, [0.84, 0.80, 0.72], 0.006);
  }

  // --- 3. Reconstructed Lime Plaster Shell (alternating 0.43 / 0.38 m false ashlar on N, E, W) ---
  const plaster = new MeshBuilder();
  const addFalseAshlarFace = (
    fixedAxis: 'x' | 'z',
    coord: number,
    sign: number,
    spanMin: number,
    spanMax: number,
    yStart: number,
    yEnd: number
  ) => {
    let y = yStart;
    let r = 0;
    while (y < yEnd - 0.05) {
      const rh = r % 2 === 0 ? m.rearFalseCourseA : m.rearFalseCourseB;
      const effH = Math.min(rh, yEnd - y);
      const cy = y + effH * 0.5;
      let s = spanMin + (r % 2 === 1 ? 0.36 : 0);
      while (s < spanMax - 0.05) {
        const bw = Math.min(spanMax - s, 0.88 + rng() * 0.32);
        const cs = s + bw * 0.5;
        const c = tint([0.91, 0.89, 0.83], rng, 0.05, 0.02);
        if (fixedAxis === 'z') {
          pushBox(plaster, cs, cy, coord + sign * 0.025, bw - 0.012, effH - 0.012, 0.05, c);
        } else {
          pushBox(plaster, coord + sign * 0.025, cy, cs, 0.05, effH - 0.012, bw - 0.012, c);
        }
        s += bw;
      }
      y += rh;
      r += 1;
    }
  };
  addFalseAshlarFace('z', -lhz, -1, -lhx, lhx, 0.35, m.rearCorniceY - 0.08);
  addFalseAshlarFace('x', -lhx, -1, -lhz, lhz, 0.35, m.sidePierBaseY - 0.12);
  addFalseAshlarFace('x', lhx, 1, -lhz, lhz, 0.35, m.sidePierBaseY - 0.12);
  addFalseAshlarFace('z', -uhz, -1, -uhx, uhx, m.rearCorniceY + 0.18, upperTopWallY - 0.44);

  // --- 4. Articulated Dividing Cornice & Stepped South Transition (distinct front/side/rear datums) ---
  const cornice = new MeshBuilder();
  // Front upper datum cornice (y = 4.44 m)
  pushBox(cornice, 0, m.frontUpperDatumY - 0.08, lhz + 0.12, m.lowerExtW + 0.32, 0.22, 0.36, [0.85, 0.81, 0.74]);
  // Stepped architectural transition on south front (~1.04 m total rise, NOT a staircase to upper chamber)
  for (let s = 0; s < 3; s++) {
    const rise = m.frontStepRise * ((s + 1) / 3);
    pushBox(
      cornice,
      0,
      m.frontUpperDatumY - 1.04 + rise - 0.16,
      lhz + 0.26 - s * 0.12,
      m.upperExtW + 0.4 - s * 0.28,
      0.26,
      0.34,
      [0.82, 0.78, 0.70]
    );
  }
  // Side lower datum cornices (y = 4.14 m)
  for (const side of [-1, 1]) {
    pushBox(cornice, side * (lhx + 0.11), m.sidePierBaseY - 0.06, 0, 0.34, 0.22, m.lowerExtD + 0.24, [0.84, 0.80, 0.72]);
  }
  // Rear lower datum cornice (y = 3.55 m)
  pushBox(cornice, 0, m.rearCorniceY - 0.06, -lhz - 0.12, m.lowerExtW + 0.32, 0.22, 0.36, [0.83, 0.79, 0.71]);
  // Upper crown projecting coping cornice
  pushBox(cornice, 0, upperTopWallY + 0.08, 0, m.upperExtW + 0.42, 0.22, m.upperExtD + 0.42, [0.85, 0.81, 0.73]);

  // --- 5. Stepped rocky foundation conforming to natural north-sloping ground ---
  const rock = new MeshBuilder();
  const baseH = sampleTerrainHeight(m.anchorX, m.anchorZ);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + rng() * 0.4;
    const rad = 2.55 + rng() * 1.15;
    const sy = 0.75 + rng() * 0.65;
    const groundHere = sampleTerrainHeight(
      m.anchorX + Math.cos(a) * rad,
      m.anchorZ + Math.sin(a) * rad
    );
    const localY = groundHere - baseH;
    pushBox(
      rock,
      Math.cos(a) * rad,
      localY - sy * 0.15,
      Math.sin(a) * rad,
      1.6 + rng() * 1.3,
      sy,
      1.4 + rng() * 1.1,
      tint([0.62, 0.59, 0.53], rng, 0.14, 0.05),
      0.14
    );
  }

  const lowerVaultGeo = createSailVaultGeometry({
    spanX: chx * 2,
    spanZ: chz * 2,
    baseY: 3.12,
    crownRise: 0.84,
    segments: 14,
    elliptical: false,
    thickness: 0.24,
  });

  const upperVaultGeo = createSailVaultGeometry({
    spanX: m.upperExtW - 0.18,
    spanZ: m.upperExtD - 0.18,
    baseY: upperTopWallY - 0.28,
    crownRise: 1.48,
    segments: 18,
    elliptical: true,
    thickness: 0.22,
  });

  const southArchRingGeo = createArchVoussoirRingGeometry(m.southArchSpan, 0.68, m.archBrickModule, 16);
  const sideArchRingGeo = createArchVoussoirRingGeometry(m.sideArchSpan, 0.68, m.archBrickModule, 16);
  const spandrelTopH = upperTopWallY - m.archSpringY - 0.12;
  const southSpandrelGeo = createArchSpandrelGeometry(m.southArchSpan, spandrelTopH, 0.58, 16);
  const sideSpandrelGeo = createArchSpandrelGeometry(m.sideArchSpan, spandrelTopH, 0.58, 16);

  const coreMasonryGeo = core.build();
  const southFacingGeo = facing.build();
  const limePlasterGeo = plaster.build();
  const corniceGeo = cornice.build();
  const bedrockPlinthGeo = rock.build();

  return {
    coreMasonryGeo,
    southFacingGeo,
    limePlasterGeo,
    corniceGeo,
    lowerVaultGeo,
    upperVaultGeo,
    southArchRingGeo,
    sideArchRingGeo,
    southSpandrelGeo,
    sideSpandrelGeo,
    bedrockPlinthGeo,
    dispose: () => {
      coreMasonryGeo.dispose();
      southFacingGeo.dispose();
      limePlasterGeo.dispose();
      corniceGeo.dispose();
      lowerVaultGeo.dispose();
      upperVaultGeo.dispose();
      southArchRingGeo.dispose();
      sideArchRingGeo.dispose();
      southSpandrelGeo.dispose();
      sideSpandrelGeo.dispose();
      bedrockPlinthGeo.dispose();
    },
  };
}

/**
 * Static colliders for the lower burial chamber walls, leaving the 1.24 m South doorway
 * open so visitors can walk right inside to inspect the 3 arcosolia niches and sail vault.
 */
export function getBakdakhinColliders(): BoxCollider[] {
  const m = BAKDAKHIN_METRICS;
  const baseY = sampleTerrainHeight(m.anchorX, m.anchorZ);
  const cx = m.anchorX;
  const cz = m.anchorZ;
  const lhx = m.lowerExtW * 0.5;
  const lhz = m.lowerExtD * 0.5;
  const doorHalf = m.lowerDoorW * 0.5;
  const maxY = baseY + m.totalHeightApprox;
  const minY = baseY - 1.5;

  return [
    {
      id: 'bakdakhin-wall-n',
      kind: 'box',
      minX: cx - lhx,
      maxX: cx + lhx,
      minY,
      maxY,
      minZ: cz - lhz,
      maxZ: cz - 1.24,
      blocksMovement: true,
      featureId: 'baldachin-tomb',
    },
    {
      id: 'bakdakhin-wall-w',
      kind: 'box',
      minX: cx - lhx,
      maxX: cx - 1.24,
      minY,
      maxY,
      minZ: cz - 1.24,
      maxZ: cz + lhz,
      blocksMovement: true,
      featureId: 'baldachin-tomb',
    },
    {
      id: 'bakdakhin-wall-e',
      kind: 'box',
      minX: cx + 1.24,
      maxX: cx + lhx,
      minY,
      maxY,
      minZ: cz - 1.24,
      maxZ: cz + lhz,
      blocksMovement: true,
      featureId: 'baldachin-tomb',
    },
    {
      id: 'bakdakhin-wall-sw',
      kind: 'box',
      minX: cx - lhx,
      maxX: cx - doorHalf,
      minY,
      maxY,
      minZ: cz + 1.24,
      maxZ: cz + lhz,
      blocksMovement: true,
      featureId: 'baldachin-tomb',
    },
    {
      id: 'bakdakhin-wall-se',
      kind: 'box',
      minX: cx + doorHalf,
      maxX: cx + lhx,
      minY,
      maxY,
      minZ: cz + 1.24,
      maxZ: cz + lhz,
      blocksMovement: true,
      featureId: 'baldachin-tomb',
    },
  ];
}
