import * as THREE from 'three';
import type { BoxCollider } from '../navigation/collisionEngine.ts';
import { MeshBuilder, rngFrom, tint, type V3 } from './proceduralKit.ts';
import { sampleTerrainHeight } from './terrain.ts';

/**
 * Bakdakhin / Horologhion Monumental Tomb ("Saat Kulesi") — Northern Mainland Cemetery No. 1.
 *
 * Metrics anchored to Masturzo 1996 / 2007-08 (B01), Berti et al. 2004 (B02), and
 * Baldıran & Pehlivan 2015/2020 (B04), refined visually against real-life field photographs:
 *   - Flat top roofline enclosing the internal elliptical pendentive sail vault (no protruding dome)
 *   - Unobstructed radial individual-brick terracotta voussoir arches (S 2.13 m, E/W 2.07 m)
 *   - Thin-coursed Carian schist-rubble & mortar exterior masonry with weathered corners
 *   - Pale-gray dressed limestone pier plinths, impost blocks, corner quoins & doorway framing
 *   - Segmental relieving arch built directly above the south doorway lintel
 *   - Warm aged golden-ochre lime plaster lining the interior closed North wall & sail vault
 *   - Natural stratified pale-gray limestone bedrock ledges stepping along the slope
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
  /** Slender reconstructed front columns (H/D per B01; historical reference). */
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
 * Lower burial vault is depressed (crownRise ≈ 0.84 m); upper pavilion vault is raised
 * elliptical (crownRise ≈ 1.48 m) fully enclosed inside the flat-roofed upper aedicula.
 */
export function createSailVaultGeometry(opts: SailVaultOptions): THREE.BufferGeometry {
  const seg = Math.max(8, opts.segments ?? 16);
  const hx = opts.spanX * 0.5;
  const hz = opts.spanZ * 0.5;
  const t = opts.thickness ?? 0;

  const evalY = (nx: number, nz: number, rise: number): number => {
    if (opts.elliptical) {
      const r2 = Math.min(1.0, (nx * nx + nz * nz) * 0.5);
      const sq = Math.max(0, 1.0 - r2);
      const center = Math.max(0, 1.0 - (nx * nx * 0.85 + nz * nz * 0.92));
      return rise * (0.48 * Math.sqrt(sq) + 0.52 * Math.pow(center, 0.72));
    }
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
 * Generates radial individual terracotta brick voussoirs (matching Photos 1–6)
 * aligned in the XY plane centered at (0, 0, 0), opening along +Z/-Z.
 */
export function createArchVoussoirRingGeometry(
  span: number,
  depth: number,
  ringThickness = 0.30,
  segments = 19
): THREE.BufferGeometry {
  const b = new MeshBuilder();
  const rng = rngFrom(Math.round(span * 1000) ^ 0x3b71);
  const rIn = span * 0.5;
  const count = Math.max(13, segments);
  const stepAng = Math.PI / count;
  const gapAng = 0.012; // thin mortar joint between radial bricks

  for (let i = 0; i < count; i++) {
    const a0 = i * stepAng + gapAng * 0.5;
    const a1 = (i + 1) * stepAng - gapAng * 0.5;
    const aMid = (a0 + a1) * 0.5;
    const radLen = ringThickness * (0.94 + rng() * 0.14);
    const brickDepth = depth * (0.96 + rng() * 0.08);
    const rOut = rIn + radLen;
    const radVec: V3 = [Math.cos(aMid), Math.sin(aMid), 0];
    const tanVec: V3 = [-Math.sin(aMid), Math.cos(aMid), 0];
    const zVec: V3 = [0, 0, 1];
    const chord = Math.max(0.06, 2 * ((rIn + rOut) * 0.5) * Math.sin((a1 - a0) * 0.5));
    const cx = Math.cos(aMid) * (rIn + radLen * 0.5);
    const cy = Math.sin(aMid) * (rIn + radLen * 0.5);
    // Warm aged Roman terracotta brick variation with weathered soot/mortar darkening on ~20%
    const isSoot = rng() < 0.20;
    const tone = (0.84 + rng() * 0.26) * (isSoot ? 0.78 : 1.0);
    b.setColor(0.80 * tone, 0.46 * tone, 0.33 * tone);
    b.chippedObox(
      [cx, cy, (rng() - 0.5) * 0.018],
      radVec,
      tanVec,
      zVec,
      radLen * 0.5,
      chord * 0.5,
      brickDepth * 0.5,
      { rng, bevel: 0.018, chip: 0.018, jitter: 0.018 }
    );
  }
  return b.build();
}

/**
 * Generates arched spandrel infill framing the outside of a radial brick voussoir arch ring
 * up to topH, recessed slightly behind the bricks to eliminate z-fighting.
 */
export function createArchSpandrelGeometry(
  span: number,
  topH: number,
  depth: number,
  segments = 18
): THREE.BufferGeometry {
  const r = span * 0.5;
  const rCut = r + 0.02;
  const shape = new THREE.Shape();
  shape.moveTo(-r, 0);
  shape.lineTo(-r, topH);
  shape.lineTo(r, topH);
  shape.lineTo(r, 0);
  shape.absarc(0, 0, rCut, 0, Math.PI, false);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: false,
    curveSegments: segments,
  });
  geo.translate(0, 0, -depth * 0.5);
  geo.computeVertexNormals();
  // Populate vertex colors so vertexColors-enabled kit.masonryLimestone matches upper schist piers
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n =
      Math.sin(x * 4.3 + y * 6.7 + z * 3.1) * 0.045 +
      Math.cos(x * 9.7 - y * 11.3 + z * 5.9) * 0.025;
    const tone = 0.96 + n;
    colors[i * 3] = Math.min(1, Math.max(0, 0.73 * tone));
    colors[i * 3 + 1] = Math.min(1, Math.max(0, 0.66 * tone));
    colors[i * 3 + 2] = Math.min(1, Math.max(0, 0.56 * tone));
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}

export interface BakdakhinGeometrySet {
  /** Structural thin-coursed schist-rubble masonry core (seed-invariant bounding box). */
  coreMasonryGeo: THREE.BufferGeometry;
  /** Pale-gray dressed limestone pier plinths, impost blocks, corner quoins & doorway relieving arch. */
  southFacingGeo: THREE.BufferGeometry;
  /** Warm aged ochre interior lime plaster lining the closed North blind-arch wall & pier reveals. */
  limePlasterGeo: THREE.BufferGeometry;
  /** Crisp flat dark top roof cap & stepped lower-to-upper shoulder coping ledges. */
  corniceGeo: THREE.BufferGeometry;
  /** Lower depressed sail vault (intrados + shell). */
  lowerVaultGeo: THREE.BufferGeometry;
  /** Upper raised elliptical sail vault (enclosed cleanly below flat roof cap). */
  upperVaultGeo: THREE.BufferGeometry;
  /** Three radial individual-brick terracotta voussoir arch rings (S 2.13 m, E/W 2.07 m). */
  southArchRingGeo: THREE.BufferGeometry;
  sideArchRingGeo: THREE.BufferGeometry;
  /** Spandrels framing the three open arches cleanly up to the flat top roofline. */
  southSpandrelGeo: THREE.BufferGeometry;
  sideSpandrelGeo: THREE.BufferGeometry;
  /** Natural stratified pale-gray limestone bedrock ledges hugging the slope. */
  bedrockPlinthGeo: THREE.BufferGeometry;
  dispose: () => void;
}

/**
 * Pure deterministic builder for the Bakdakhin/Horologhion tomb matching the 6 field photos.
 * Structural coordinates use a fixed RNG so `coreMasonryGeo`'s bounding box is strictly
 * invariant across seeds; `seed` only subtly shifts cladding/rock variation.
 */
export function buildBakdakhinGeometries(seed = 1500): BakdakhinGeometrySet {
  const m = BAKDAKHIN_METRICS;
  const structRng = rngFrom(0x5aa7);
  const rng = rngFrom(seed ^ 0x5aa7);
  const X: V3 = [1, 0, 0];
  const Y: V3 = [0, 1, 0];
  const Z: V3 = [0, 0, 1];

  // --- 1. Structural thin-coursed schist-rubble masonry core (fixed structural seed -> invariant bbox!) ---
  const core = new MeshBuilder();
  const lhx = m.lowerExtW * 0.5; // 2.43 m
  const lhz = m.lowerExtD * 0.5; // 2.49 m
  const chx = 1.24; // interior chamber half-width (~2.48 m clear)
  const chz = 1.24;
  const lowerTop = m.frontUpperDatumY; // 4.44 m
  const wallT_E = lhx - chx; // 1.19 m thick
  const wallT_N = lhz - chz; // 1.25 m thick
  const doorH = m.lowerDoorH; // 2.08 m
  const doorHalf = m.lowerDoorW * 0.5; // 0.62 m

  const pushBox = (
    b: MeshBuilder,
    cx: number,
    cy: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    col: V3,
    r?: () => number,
    jitter = 0
  ) => {
    b.setColor(...col);
    b.obox([cx, cy, cz], X, Y, Z, sx * 0.5, sy * 0.5, sz * 0.5, r && jitter > 0 ? { rng: r, jitter } : undefined);
  };

  const pushChipped = (
    b: MeshBuilder,
    cx: number,
    cy: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    col: V3,
    r?: () => number,
    opts: { bevel?: number; chip?: number; jitter?: number; tilt?: number } = {}
  ) => {
    b.setColor(...col);
    let ax: V3 = X;
    let ay: V3 = Y;
    let az: V3 = Z;
    if (r && opts.tilt && opts.tilt > 0) {
      const a = (r() - 0.5) * 2 * opts.tilt;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      ax = [ca, sa, 0];
      ay = [-sa, ca, 0];
    }
    b.chippedObox([cx, cy, cz], ax, ay, az, sx * 0.5, sy * 0.5, sz * 0.5, {
      rng: r,
      bevel: opts.bevel ?? 0.022,
      chip: opts.chip ?? 0.022,
      jitter: opts.jitter ?? 0.018,
    });
  };

  /** Picks authentic thin-coursed Carian schist/buff/terracotta-chinking masonry stone tint. */
  const schistColor = (r: () => number): V3 => {
    const pick = r();
    if (pick < 0.34) return tint([0.59, 0.60, 0.58], r, 0.16, 0.04); // cool gray weathered schist
    if (pick < 0.46) return tint([0.74, 0.49, 0.35], r, 0.14, 0.04); // terracotta brick chinking
    return tint([0.69, 0.63, 0.53], r, 0.16, 0.04); // warm sandy-buff rubble stone
  };

  /** Adds thin-coursed rough chipped schist stone relief bands across exterior masonry faces. */
  const addSchistCladFace = (
    b: MeshBuilder,
    axis: 'x' | 'z',
    coord: number,
    sign: number,
    sMin: number,
    sMax: number,
    yMin: number,
    yMax: number,
    r: () => number,
    cutout?: (s: number, y: number) => boolean
  ) => {
    let y = yMin;
    while (y < yMax - 0.04) {
      const ch = 0.085 + r() * 0.075;
      const effH = Math.min(ch, yMax - y);
      const cy = y + effH * 0.5;
      let s = sMin;
      while (s < sMax - 0.05) {
        const bw = Math.min(sMax - s, 0.18 + r() * 0.36);
        const cs = s + bw * 0.5;
        if (!cutout || !cutout(cs, cy)) {
          if (r() < 0.07) {
            // Occasional missing/recessed dark weathered mortar pocket
            const col: V3 = [0.34, 0.32, 0.29];
            if (axis === 'z') {
              pushBox(b, cs, cy, coord + sign * 0.008, bw - 0.014, effH - 0.012, 0.025, col);
            } else {
              pushBox(b, coord + sign * 0.008, cy, cs, 0.025, effH - 0.012, bw - 0.014, col);
            }
          } else {
            const d = 0.055 + r() * 0.085;
            const col = schistColor(r);
            if (axis === 'z') {
              pushChipped(b, cs, cy, coord + sign * (d * 0.30), bw - 0.010, effH - 0.008, d, col, r, {
                bevel: 0.022,
                chip: 0.024,
                jitter: 0.020,
                tilt: 0.06,
              });
            } else {
              pushChipped(b, coord + sign * (d * 0.30), cy, cs, d, effH - 0.008, bw - 0.010, col, r, {
                bevel: 0.022,
                chip: 0.024,
                jitter: 0.020,
                tilt: 0.06,
              });
            }
          }
        }
        s += bw;
      }
      y += ch;
    }
  };

  // Lower floor slab seated deep into bedrock
  pushBox(core, 0, m.lowerFloorY - 0.9, 0, m.lowerExtW + 0.04, 1.8, m.lowerExtD + 0.04, [0.64, 0.62, 0.57]);

  // South lower wall with real rectangular entrance doorway (1.24 × 2.08 m)
  const sSideW = lhx - doorHalf;
  const sWallT = lhz - chz;
  const sWallCz = lhz - sWallT * 0.5;
  pushBox(core, -(doorHalf + sSideW * 0.5), lowerTop * 0.5, sWallCz, sSideW, lowerTop, sWallT, [0.72, 0.65, 0.54]);
  pushBox(core, doorHalf + sSideW * 0.5, lowerTop * 0.5, sWallCz, sSideW, lowerTop, sWallT, [0.72, 0.65, 0.54]);
  const lintelH = lowerTop - doorH;
  pushBox(core, 0, doorH + lintelH * 0.5, sWallCz, m.lowerDoorW + 0.02, lintelH, sWallT, [0.70, 0.63, 0.52]);

  // North lower wall (outer backing behind 0.88 m deep rear burial niche)
  const nBackT = wallT_N - m.rearNicheD;
  pushBox(core, 0, lowerTop * 0.5, -lhz + nBackT * 0.5, m.lowerExtW, lowerTop, nBackT, [0.71, 0.64, 0.53]);
  const nCheekW = lhx - m.lowerNicheW * 0.5;
  pushBox(core, -(lhx - nCheekW * 0.5), lowerTop * 0.5, -chz - m.rearNicheD * 0.5, nCheekW, lowerTop, m.rearNicheD, [0.69, 0.63, 0.52]);
  pushBox(core, lhx - nCheekW * 0.5, lowerTop * 0.5, -chz - m.rearNicheD * 0.5, nCheekW, lowerTop, m.rearNicheD, [0.69, 0.63, 0.52]);
  pushBox(core, 0, 0.56, -chz - m.rearNicheD * 0.5, m.lowerNicheW, 0.68, m.rearNicheD - 0.04, [0.74, 0.69, 0.61]);

  // East & West lower walls (outer backing behind 0.52 m side arcosolia niches)
  const ewBackT = wallT_E - m.sideNicheD;
  const ewCheekD = lhz - m.lowerNicheW * 0.5;
  for (const side of [-1, 1]) {
    pushBox(core, side * (lhx - ewBackT * 0.5), lowerTop * 0.5, 0, ewBackT, lowerTop, m.lowerExtD, [0.71, 0.64, 0.53]);
    pushBox(core, side * (chx + m.sideNicheD * 0.5), lowerTop * 0.5, -(lhz - ewCheekD * 0.5), m.sideNicheD, lowerTop, ewCheekD, [0.69, 0.63, 0.52]);
    pushBox(core, side * (chx + m.sideNicheD * 0.5), lowerTop * 0.5, lhz - ewCheekD * 0.5, m.sideNicheD, lowerTop, ewCheekD, [0.69, 0.63, 0.52]);
    // Recessed dark weep/putlog hole visible near shoulder in Photos 1 & 3
    pushBox(core, side * (lhx + 0.01), 3.72, 0.72, 0.08, 0.24, 0.26, [0.28, 0.25, 0.22]);
  }

  // Upper open aedicula pavilion (non-square 4.04 × 4.14 m, closed North wall, flat top at 8.62 m!)
  const uhx = m.upperExtW * 0.5; // 2.02 m
  const uhz = m.upperExtD * 0.5; // 2.07 m
  const uChamberHalf = m.upperChamberW * 0.5; // 1.215 m
  const southPierW = (m.upperExtW - m.southArchSpan) * 0.5; // 0.955 m
  const pierFrontD = m.sideFrontPierW; // 1.12 m
  const pierRearD = m.sideRearPierW; // 0.98 m
  const upperBaseY = m.frontUpperDatumY; // 4.44 m
  const sideSpringH = m.archSpringY - m.sidePierBaseY; // 2.67 m
  const frontPierH = m.archSpringY - upperBaseY; // 2.37 m
  const upperTopWallY = 8.62; // clean flat roofline clearing all brick arch crowns (~8.18 m)!

  // Upper floor deck sitting over lower vault
  pushBox(core, 0, upperBaseY - 0.14, 0, m.upperExtW, 0.28, m.upperExtD, [0.72, 0.67, 0.58]);

  // Stepped masonry shoulder transitioning cleanly from lower chamber (4.86×4.98) to upper pavilion (4.04×4.14)
  pushBox(core, 0, m.frontUpperDatumY - 0.32, uhz + 0.20, m.lowerExtW - 0.06, 0.52, 0.42, [0.72, 0.65, 0.54], structRng, 0.015);
  pushBox(core, 0, m.sidePierBaseY - 0.22, 0, m.lowerExtW - 0.04, 0.42, m.lowerExtD - 0.10, [0.70, 0.63, 0.52]);

  // Four upper compound corner piers rising to archSpringY (6.81 m) with stepped vertical jamb reveals
  for (const side of [-1, 1]) {
    // South front corner pier
    pushBox(
      core,
      side * (uhx - southPierW * 0.5),
      upperBaseY + frontPierH * 0.5,
      uhz - pierFrontD * 0.5,
      southPierW,
      frontPierH,
      pierFrontD,
      [0.73, 0.65, 0.54]
    );
    // Side return lower shoulder tie
    pushBox(
      core,
      side * (uhx - (uhx - uChamberHalf) * 0.5),
      m.sidePierBaseY + sideSpringH * 0.5,
      uhz - pierFrontD * 0.5,
      uhx - uChamberHalf,
      sideSpringH,
      pierFrontD * 0.72,
      [0.71, 0.64, 0.53]
    );
    // Rear corner pier (NE & NW)
    pushBox(
      core,
      side * (uhx - southPierW * 0.5),
      m.rearCorniceY + (m.archSpringY - m.rearCorniceY) * 0.5,
      -uhz + pierRearD * 0.5,
      southPierW,
      m.archSpringY - m.rearCorniceY,
      pierRearD,
      [0.72, 0.64, 0.53]
    );
    // Upper corner pilasters framing the arch spandrels strictly up to flat roofline (8.62 m)
    const spandrelH = upperTopWallY - m.archSpringY;
    pushBox(
      core,
      side * (uhx - southPierW * 0.5),
      m.archSpringY + spandrelH * 0.5,
      uhz - 0.34,
      southPierW,
      spandrelH,
      0.68,
      [0.73, 0.66, 0.55]
    );
    pushBox(
      core,
      side * (uhx - 0.34),
      m.archSpringY + spandrelH * 0.5,
      0,
      0.68,
      spandrelH,
      m.upperExtD,
      [0.72, 0.65, 0.54]
    );
  }

  // Closed North (rear) upper wall spanning cleanly up to flat roofline (8.62 m)
  const nUpperT = uhz - uChamberHalf;
  pushBox(
    core,
    0,
    m.rearCorniceY + (upperTopWallY - m.rearCorniceY) * 0.5,
    -uhz + nUpperT * 0.5,
    m.upperExtW,
    upperTopWallY - m.rearCorniceY,
    nUpperT,
    [0.73, 0.65, 0.54]
  );

  // Upper perimeter top wall header courses STRICTLY ABOVE the brick arch crowns (y = 8.20..8.62 m!)
  const headerBot = m.archSpringY + m.southArchSpan * 0.5 + 0.32; // ~8.20 m
  const headerH = upperTopWallY - headerBot; // ~0.42 m
  const headerMidY = headerBot + headerH * 0.5;
  pushBox(core, 0, headerMidY, uhz - 0.34, m.upperExtW, headerH, 0.68, [0.74, 0.67, 0.56]);
  pushBox(core, 0, headerMidY, -uhz + 0.34, m.upperExtW, headerH, 0.68, [0.74, 0.67, 0.56]);
  pushBox(core, -uhx + 0.34, headerMidY, 0, 0.68, headerH, m.upperExtD, [0.74, 0.67, 0.56]);
  pushBox(core, uhx - 0.34, headerMidY, 0, 0.68, headerH, m.upperExtD, [0.74, 0.67, 0.56]);

  // Apply thin-coursed rough chipped schist cladding right out to outer corners on ALL faces
  addSchistCladFace(
    core, 'z', lhz - 0.02, 1, -lhx + 0.02, lhx - 0.02, 0.05, lowerTop - 0.08, structRng,
    (sx, sy) => sy < doorH + 0.18 && Math.abs(sx) < doorHalf + 0.22
  );
  addSchistCladFace(core, 'z', -lhz + 0.02, -1, -lhx + 0.02, lhx - 0.02, 0.05, m.rearCorniceY - 0.04, structRng);
  addSchistCladFace(core, 'x', -lhx + 0.02, -1, -lhz + 0.02, lhz - 0.02, 0.05, m.sidePierBaseY - 0.04, structRng);
  addSchistCladFace(core, 'x', lhx - 0.02, 1, -lhz + 0.02, lhz - 0.02, 0.05, m.sidePierBaseY - 0.04, structRng);

  // Upper exterior piers (below arch springings)
  for (const side of [-1, 1]) {
    const pxMin = side < 0 ? -uhx + 0.02 : uhx - southPierW + 0.02;
    const pxMax = side < 0 ? -uhx + southPierW - 0.02 : uhx - 0.02;
    addSchistCladFace(core, 'z', uhz - 0.02, 1, pxMin, pxMax, upperBaseY + 0.12, m.archSpringY - 0.14, structRng);
    addSchistCladFace(core, 'x', side * (uhx - 0.02), side, uhz - pierFrontD + 0.02, uhz - 0.02, m.sidePierBaseY + 0.12, m.archSpringY - 0.14, structRng);
    addSchistCladFace(core, 'x', side * (uhx - 0.02), side, -uhz + 0.02, -uhz + pierRearD - 0.02, m.rearCorniceY + 0.12, m.archSpringY - 0.14, structRng);
  }

  // Full rough chipped schist cladding across ALL upper arch spandrels & top header walls (y = 6.81..8.56 m)
  const archCutSouth = (sx: number, sy: number) =>
    sy >= m.archSpringY - 0.04 && Math.hypot(sx, sy - m.archSpringY) < m.southArchSpan * 0.5 + 0.25;
  const archCutSide = (sz: number, sy: number) =>
    sy >= m.archSpringY - 0.04 && Math.hypot(sz, sy - m.archSpringY) < m.sideArchSpan * 0.5 + 0.25;
  addSchistCladFace(core, 'z', uhz - 0.02, 1, -uhx + 0.02, uhx - 0.02, m.archSpringY, upperTopWallY - 0.06, structRng, archCutSouth);
  addSchistCladFace(core, 'z', -uhz + 0.02, -1, -uhx + 0.02, uhx - 0.02, m.rearCorniceY + 0.12, upperTopWallY - 0.06, structRng);
  addSchistCladFace(core, 'x', uhx - 0.02, 1, -uhz + 0.02, uhz - 0.02, m.archSpringY, upperTopWallY - 0.06, structRng, archCutSide);
  addSchistCladFace(core, 'x', -uhx + 0.02, -1, -uhz + 0.02, uhz - 0.02, m.archSpringY, upperTopWallY - 0.06, structRng, archCutSide);

  // --- 2. Aged pale-gray dressed limestone accents: multi-block doorway, relieving arch, imposts & quoins ---
  const accents = new MeshBuilder();
  const faceZ = lhz + 0.05;
  const stoneGray = (r: () => number): V3 => tint([0.67, 0.67, 0.64], r, 0.11, 0.03);

  // Lower south doorway jambs broken into 5 weathered chipped blocks per side + weathered lintel
  const jambBlocks = 5;
  const jBlockH = doorH / jambBlocks;
  for (const side of [-1, 1]) {
    for (let jb = 0; jb < jambBlocks; jb++) {
      pushChipped(
        accents,
        side * (doorHalf + 0.11 + (rng() - 0.5) * 0.015),
        (jb + 0.5) * jBlockH,
        faceZ - 0.02 + (rng() - 0.5) * 0.015,
        0.23,
        jBlockH - 0.010,
        0.20,
        stoneGray(rng),
        rng,
        { bevel: 0.030, chip: 0.028, jitter: 0.018 }
      );
    }
  }
  pushChipped(accents, 0, doorH + 0.11, faceZ, m.lowerDoorW + 0.50, 0.23, 0.22, stoneGray(rng), rng, {
    bevel: 0.032,
    chip: 0.028,
    jitter: 0.018,
  });

  // Segmental chipped stone/brick relieving arch above the south doorway lintel
  const relSpan = 1.85;
  const relR = 1.32;
  const relCenterY = doorH - 0.52;
  const relCount = 13;
  for (let i = 0; i < relCount; i++) {
    const a = -0.58 + (i / (relCount - 1)) * 1.16;
    const xPos = Math.sin(a) * relR;
    if (Math.abs(xPos) > relSpan * 0.55) continue;
    const yPos = relCenterY + Math.cos(a) * relR;
    const radV: V3 = [Math.sin(a), Math.cos(a), 0];
    const tanV: V3 = [Math.cos(a), -Math.sin(a), 0];
    accents.setColor(...tint(i % 2 === 0 ? [0.71, 0.56, 0.44] : [0.66, 0.65, 0.61], rng, 0.12, 0.04));
    accents.chippedObox([xPos, yPos, faceZ + 0.03], radV, tanV, Z, 0.16, 0.075, 0.09, {
      rng,
      bevel: 0.020,
      chip: 0.020,
      jitter: 0.016,
    });
  }

  // Aged pale-gray dressed limestone pier plinth blocks, impost ledges & corner quoins
  for (const side of [-1, 1]) {
    pushChipped(accents, side * (uhx - southPierW * 0.5), upperBaseY + 0.11, uhz - 0.14, southPierW + 0.06, 0.22, 0.36, stoneGray(rng), rng, { bevel: 0.030, chip: 0.026, jitter: 0.016 });
    pushChipped(accents, side * (m.southArchSpan * 0.5 + 0.22), m.archSpringY - 0.09, uhz - 0.34, 0.50, 0.18, 0.76, stoneGray(rng), rng, { bevel: 0.028, chip: 0.024, jitter: 0.016 });
    pushChipped(accents, side * (uhx - 0.34), m.archSpringY - 0.09, m.sideArchSpan * 0.5 + 0.22, 0.76, 0.18, 0.50, stoneGray(rng), rng, { bevel: 0.028, chip: 0.024, jitter: 0.016 });
    pushChipped(accents, side * (uhx - 0.34), m.archSpringY - 0.09, -(m.sideArchSpan * 0.5 + 0.22), 0.76, 0.18, 0.50, stoneGray(rng), rng, { bevel: 0.028, chip: 0.024, jitter: 0.016 });
    pushChipped(accents, side * (uhx - 0.14), 6.28, uhz - 0.10, 0.36, 0.26, 0.28, stoneGray(rng), rng, { bevel: 0.030, chip: 0.026, jitter: 0.018 });
    pushChipped(accents, side * (uhx - 0.12), 5.38, uhz - 0.10, 0.32, 0.24, 0.26, stoneGray(rng), rng, { bevel: 0.028, chip: 0.024, jitter: 0.018 });
    pushChipped(accents, side * (lhx - 0.20), 3.30, lhz + 0.02, 0.38, 0.24, 0.14, stoneGray(rng), rng, { bevel: 0.026, chip: 0.024, jitter: 0.016 });
  }
  // Small carved pale marble commemorative/titulus plaque on south front right of doorway
  pushChipped(accents, 1.38, 2.52, faceZ + 0.03, 0.44, 0.36, 0.07, [0.79, 0.78, 0.74], rng, { bevel: 0.016, chip: 0.014, jitter: 0.008 });

  // --- 3. Aged warm golden-ochre lime plaster lining interior closed North wall & pier reveals ---
  const plaster = new MeshBuilder();
  const addOchrePanel = (
    fixedAxis: 'x' | 'z',
    coord: number,
    sign: number,
    sMin: number,
    sMax: number,
    yStart: number,
    yEnd: number
  ) => {
    let y = yStart;
    while (y < yEnd - 0.05) {
      const rh = Math.min(0.46, yEnd - y);
      const cy = y + rh * 0.5;
      let s = sMin;
      while (s < sMax - 0.05) {
        const bw = Math.min(sMax - s, 0.65 + rng() * 0.35);
        const cs = s + bw * 0.5;
        const c = tint([0.82, 0.67, 0.49], rng, 0.14, 0.05);
        if (fixedAxis === 'z') {
          pushBox(plaster, cs, cy, coord + sign * 0.02, bw - 0.008, rh - 0.008, 0.04, c);
        } else {
          pushBox(plaster, coord + sign * 0.02, cy, cs, 0.04, rh - 0.008, bw - 0.008, c);
        }
        s += bw;
      }
      y += rh;
    }
  };
  // Warm golden-ochre interior face of closed North wall (seen clearly through the arches in Photos 1, 2, 4!)
  addOchrePanel('z', -uChamberHalf, 1, -uChamberHalf + 0.06, uChamberHalf - 0.06, upperBaseY + 0.05, m.archSpringY + 0.65);
  // Surviving ochre plaster patches inside upper pier inner reveals
  for (const side of [-1, 1]) {
    addOchrePanel('x', side * uChamberHalf, -side, -uhz + 0.36, -uhz + pierRearD - 0.04, upperBaseY + 0.15, m.archSpringY - 0.05);
  }
  // Subtle surviving weathered plaster traces on lower rear exterior wall
  addOchrePanel('z', -lhz, -1, -1.65, 1.55, 1.2, 2.75);

  // --- 4. Segmented weathered dark top roof coping & chipped shoulder coping stones ---
  const cornice = new MeshBuilder();
  const addCopingRow = (
    axis: 'x' | 'z',
    sMin: number,
    sMax: number,
    fixed: number,
    y: number,
    thickY: number,
    depth: number,
    baseCol: V3
  ) => {
    let s = sMin;
    while (s < sMax - 0.05) {
      const len = Math.min(sMax - s, 0.55 + rng() * 0.45);
      const cs = s + len * 0.5;
      const col = tint(baseCol, rng, 0.12, 0.04);
      if (axis === 'x') {
        pushChipped(cornice, cs, y + (rng() - 0.5) * 0.012, fixed, len - 0.012, thickY, depth, col, rng, {
          bevel: 0.025,
          chip: 0.022,
          jitter: 0.016,
        });
      } else {
        pushChipped(cornice, fixed, y + (rng() - 0.5) * 0.012, cs, depth, thickY, len - 0.012, col, rng, {
          bevel: 0.025,
          chip: 0.022,
          jitter: 0.016,
        });
      }
      s += len;
    }
  };
  // Inner dark roof cap + segmented weathered perimeter coping slabs
  pushBox(cornice, 0, upperTopWallY + 0.04, 0, m.upperExtW - 0.06, 0.08, m.upperExtD - 0.06, [0.44, 0.43, 0.41]);
  addCopingRow('x', -uhx - 0.06, uhx + 0.06, uhz - 0.08, upperTopWallY + 0.05, 0.11, 0.30, [0.48, 0.47, 0.44]);
  addCopingRow('x', -uhx - 0.06, uhx + 0.06, -uhz + 0.08, upperTopWallY + 0.05, 0.11, 0.30, [0.48, 0.47, 0.44]);
  addCopingRow('z', -uhz + 0.08, uhz - 0.08, uhx - 0.08, upperTopWallY + 0.05, 0.11, 0.30, [0.48, 0.47, 0.44]);
  addCopingRow('z', -uhz + 0.08, uhz - 0.08, -uhx + 0.08, upperTopWallY + 0.05, 0.11, 0.30, [0.48, 0.47, 0.44]);
  // Segmented weathered shoulder coping bands on lower chamber transition
  addCopingRow('x', -lhx - 0.05, lhx + 0.05, lhz + 0.05, m.frontUpperDatumY - 0.04, 0.11, 0.19, [0.60, 0.60, 0.57]);
  for (const side of [-1, 1]) {
    addCopingRow('z', -lhz - 0.04, lhz + 0.04, side * (lhx + 0.05), m.sidePierBaseY - 0.04, 0.11, 0.19, [0.60, 0.60, 0.57]);
  }
  addCopingRow('x', -lhx - 0.05, lhx + 0.05, -lhz - 0.05, m.rearCorniceY - 0.04, 0.11, 0.19, [0.60, 0.60, 0.57]);

  // --- 5. Natural stratified pale-gray limestone bedrock ledges hugging the slope (Photos 1, 3, 5) ---
  const rock = new MeshBuilder();
  const baseH = sampleTerrainHeight(m.anchorX, m.anchorZ);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + (rng() - 0.5) * 0.35;
    const rad = 2.65 + rng() * 1.45;
    const sx = 1.65 + rng() * 1.75;
    const sy = 0.20 + rng() * 0.20;
    const sz = 1.35 + rng() * 1.25;
    const groundHere = sampleTerrainHeight(
      m.anchorX + Math.cos(a) * rad,
      m.anchorZ + Math.sin(a) * rad
    );
    const localY = groundHere - baseH;
    pushBox(
      rock,
      Math.cos(a) * rad,
      localY - sy * 0.12,
      Math.sin(a) * rad,
      sx,
      sy,
      sz,
      tint([0.67, 0.68, 0.68], rng, 0.10, 0.03),
      rng,
      0.045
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

  // Upper elliptical sail vault ENCLOSED cleanly inside the upper pavilion beneath the flat roof cap!
  const upperVaultGeo = createSailVaultGeometry({
    spanX: m.upperChamberW + 0.24,
    spanZ: m.upperChamberW + 0.34,
    baseY: m.archSpringY - 0.05,
    crownRise: 1.48,
    segments: 18,
    elliptical: true,
    thickness: 0.18,
  });

  const southArchRingGeo = createArchVoussoirRingGeometry(m.southArchSpan, 0.72, m.archBrickModule, 19);
  const sideArchRingGeo = createArchVoussoirRingGeometry(m.sideArchSpan, 0.72, m.archBrickModule, 19);
  const spandrelTopH = upperTopWallY - m.archSpringY;
  const southSpandrelGeo = createArchSpandrelGeometry(m.southArchSpan, spandrelTopH, 0.62, 18);
  const sideSpandrelGeo = createArchSpandrelGeometry(m.sideArchSpan, spandrelTopH, 0.62, 18);

  const coreMasonryGeo = core.build();
  const southFacingGeo = accents.build();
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
