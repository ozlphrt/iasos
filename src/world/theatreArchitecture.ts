import * as THREE from 'three';
import { BOULEUTERION_METRICS } from './bouleuterionGeometry.ts';

/**
 * Deterministic, rule-based ancient stone architecture builder for the Iasos Theatre (c. 150 CE).
 *
 * Controlling survey constants (Berti, Masturzo & Vittori 2015, MDIA 17 Figs. 8–10, E22):
 *   - Semi-elliptical cavea facing NE (TH-01 = 65.375 m wide, TH-02 = 39.225 m deep, ratio 1.20)
 *   - Orchestra inner diameter TH-04 = 8.154 m (framed by darker matte stone border ring)
 *   - Rear uphill entrance TH-03 = 5.230 m wide in outer peribolos retaining wall
 *   - Radial stair (klimax) clear width = 0.90 m (matching 3 local feet = 0.906 m module)
 *
 * Cross-checked with Texier Plates 143–144 (functioning ancient stone architecture, NOT ruins):
 *   - 6 seating wedges (kerkides) divided by 5 internal + 2 flank radial klimax stairways
 *   - 25 human-scale rows (13 lower ima cavea + mid-level diazoma & podium + 12 upper summa cavea)
 *   - Individual monolithic dressed limestone seat blocks with undercut heel space, concave cavetto,
 *     projecting bullnose lip, 15 mm front bevel, slight drainage pitch, recessed footrest trough,
 *     running-bond staggered 10 mm beveled radial joints, and continuous stone bedding underneath
 *   - Integrated radial stairways: 2 beveled dressed stone steps per seating row + 5 diazoma steps
 *   - Coursed ashlar analemma retaining walls on both radial flanks & coping-capped peribolos wall
 *
 * Strict seed invariance:
 *   `colorSeed` ONLY perturbs per-block linear vertex color RGB subtly within [0.93, 1.05].
 *   Geometry buffers (`position`, `normal`, `uv`, `index`) are bit-for-bit identical across seeds.
 */

export const THEATRE_ARCH_CONSTANTS = {
  // Semi-ellipse plan & survey dimensions (matching TheatreComplex THEATRE_SURVEY_METRICS)
  ellipseRatioZ: 1.20,
  thetaStart: -Math.PI * 0.52,
  thetaLength: Math.PI * 1.04,
  wedgeCount: 6,
  representativeWedgeIndex: 3, // Wedge #3: theta in [0 deg, +31.2 deg]

  // Surveyed radial dimensions (metres)
  orchestraInnerDia: 8.154, // TH-04
  orchestraOuterR: 8.05,
  euriposOuterR: 8.48,
  proedriaOuterR: 9.05,
  proedriaH: 0.48,

  // Seating tiers (25 rows total, ~28 deg ergonomic ancient Greek/Carian rake)
  imaRows: 13,
  summaRows: 12,
  rowRise: 0.42,
  imaRowRun: 0.78,
  summaRowRun: 0.80,

  // Mid-level diazoma walkway & podium wall
  diazomaWidth: 1.96, // r = 19.19 .. 21.15 m
  diazomaPodiumThick: 0.50, // r = 21.15 .. 21.65 m
  diazomaPodiumH: 1.02, // y = 5.94 .. 6.96 m (5 steps × 0.204 m)

  // Upper perimeter ambulatory & outer peribolos wall
  ambulatoryWidth: 0.75, // r = 31.25 .. 32.00 m
  peribolosInnerR: 32.00,
  peribolosOuterR: 32.75,
  peribolosBaseY: -4.0,
  peribolosTopY: 12.85,
  rearEntranceWidth: 5.230, // TH-03

  // Integrated radial stairways (klimakes) — 3 local feet = 0.906 m
  stairWidth: 0.90,
  jointGapM: 0.012,
  seatBevelM: 0.013,
  analemmaThick: 2.10,
  analemmaBaseY: -5.5,
} as const;

export interface TheatreStoneBuildOptions {
  mode: 'wedge' | 'full';
  colorSeed: number;
}

export interface TheatreStoneMeshes {
  /** Dressed matte Carian limestone: seat blocks, stairs, diazoma slabs, orchestra paving, coping. */
  seatGeo: THREE.BufferGeometry;
  /** Coursed matte ashlar Carian limestone: bedding, podium courses, analemma walls, border ring. */
  ashlarGeo: THREE.BufferGeometry;
  /** Curved outer peribolos retaining wall body (for seamless arc-length procedural ashlar shader). */
  peribolosGeo: THREE.BufferGeometry;
  dispose: () => void;
  stats: {
    seatBlockCount: number;
    stairStepCount: number;
    totalTriangles: number;
  };
}

type Vec3 = [number, number, number];
type RGB = [number, number, number];

function hashU32(a: number, b: number, c: number, seed: number): number {
  let n =
    Math.imul(a | 0, 374761393) +
    Math.imul(b | 0, 668265263) +
    Math.imul(c | 0, 2147483647) +
    Math.imul(seed | 0, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** Subtle matte Carian limestone per-block tonal variation in [0.93, 1.05]. */
function stoneColor(blockA: number, blockB: number, blockC: number, seed: number, darkBias = 1.0): RGB {
  const h1 = hashU32(blockA, blockB, blockC, seed);
  const h2 = hashU32(blockA + 17, blockB + 53, blockC + 97, seed + 131);
  const lum = (0.93 + h1 * 0.12) * darkBias;
  // Tiny warm-ivory vs cool-pale-grey limestone quarry variation
  const warm = (h2 - 0.5) * 0.042;
  return [
    Math.min(1.06, Math.max(0.72, lum + warm)),
    Math.min(1.05, Math.max(0.72, lum + warm * 0.25)),
    Math.min(1.05, Math.max(0.70, lum - warm * 0.7)),
  ];
}

function ellipsePos(r: number, theta: number, y: number): Vec3 {
  return [r * Math.sin(theta), y, r * Math.cos(theta) * THEATRE_ARCH_CONSTANTS.ellipseRatioZ];
}

/** Theatre seat profile fitted to the council hall's circular horseshoe. */
export function buildCouncilSeating() {
  const stone = new StoneMeshAccumulator();
  const m = BOULEUTERION_METRICS;
  const { aisleAngle: aisle, rowRun: run, rowRise: rise } = m;
  for (let row = 0; row < m.caveaTiers; row++) {
    const r = m.caveaRadiusInner + row*run + (row >= m.walkwayAfter ? m.walkwayWidth : 0);
    const y = row*rise;
    const half = m.aisleHalfWidth / (r + run/2);
    const sections = [[-m.halfSpan, -aisle-half], [-aisle+half, aisle-half], [aisle+half, m.halfSpan]];
    sections.forEach(([from, to], section) => {
      const count = Math.max(1, Math.round((to-from)*(r+run/2)/1.16));
      const gap = 0.004/r;
      for (let i = 0; i < count; i++) {
        const a = from + (to-from)*i/count;
        const b = from + (to-from)*(i+1)/count;
        pushProfiledSeatBlock(stone, r, y, run, rise, a+gap, b-gap,
          Math.max(2, Math.ceil((b-a)/0.085)), stoneColor(i, row, section, 743));
      }
    });
    for (const angle of [-aisle, aisle]) {
      for (let step = 0; step < 2; step++) {
        const front = r + step*run/2;
        pushCurvedStoneBlock(stone, front, front+run/2, y, y+(step+1)*rise/2,
          angle-half, angle+half, 3, 0.009, stoneColor(step,row,4,743,0.92));
      }
    }
  }
  // The shared sweep builds a theatre ellipse. Undo its depth scaling for this hall.
  return stone.toBufferGeometry().scale(1, 1, 1/THEATRE_ARCH_CONSTANTS.ellipseRatioZ);
}

/** Arc-length derivative ds/dθ on the semi-ellipse x = r sin θ, z = r·ERZ cos θ. */
function arcDeriv(r: number, theta: number): number {
  const erz = THEATRE_ARCH_CONSTANTS.ellipseRatioZ;
  const ct = Math.cos(theta);
  const st = Math.sin(theta);
  return r * Math.hypot(ct, erz * st);
}

/** Exact half-angle in radians corresponding to `halfMeters` arc length along radius `r`. */
function metersToRad(r: number, theta: number, meters: number): number {
  return meters / Math.max(0.5, arcDeriv(r, theta));
}

function sub3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function dot3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function normalize3(v: Vec3): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

/**
 * Lightweight indexed geometry accumulator writing explicit flat normals per quad
 * (so beveled seat edges & stone joints stay razor-crisp without pillow shading)
 * plus per-block linear vertex colors.
 */
class StoneMeshAccumulator {
  positions: number[] = [];
  normals: number[] = [];
  uvs: number[] = [];
  colors: number[] = [];
  indices: number[] = [];

  pushQuad(
    a: Vec3,
    b: Vec3,
    c: Vec3,
    d: Vec3,
    ua: number,
    va: number,
    ub: number,
    vb: number,
    uc: number,
    vc: number,
    ud: number,
    vd: number,
    color: RGB,
    expectedNormal?: Vec3
  ): void {
    const ab = sub3(b, a);
    const ac = sub3(c, a);
    let n = cross3(ab, ac);
    const len = Math.hypot(n[0], n[1], n[2]);
    if (len < 1e-7) return;
    n = [n[0] / len, n[1] / len, n[2] / len];

    let va0 = a, vb0 = b, vc0 = c, vd0 = d;
    let ua0 = ua, vaU = va, ub0 = ub, vbU = vb, uc0 = uc, vcU = vc, ud0 = ud, vdU = vd;
    if (expectedNormal && dot3(n, expectedNormal) < 0) {
      // Flip winding so normal always faces outward
      vb0 = d; vd0 = b;
      ub0 = ud; vbU = vd; ud0 = ub; vdU = vb;
      n = [-n[0], -n[1], -n[2]];
    }

    const base = this.positions.length / 3;
    this.positions.push(
      va0[0], va0[1], va0[2],
      vb0[0], vb0[1], vb0[2],
      vc0[0], vc0[1], vc0[2],
      vd0[0], vd0[1], vd0[2]
    );
    this.normals.push(
      n[0], n[1], n[2],
      n[0], n[1], n[2],
      n[0], n[1], n[2],
      n[0], n[1], n[2]
    );
    this.uvs.push(ua0, vaU, ub0, vbU, uc0, vcU, ud0, vdU);
    this.colors.push(
      color[0], color[1], color[2],
      color[0], color[1], color[2],
      color[0], color[1], color[2],
      color[0], color[1], color[2]
    );
    this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  pushTri(a: Vec3, b: Vec3, c: Vec3, ua: number, va: number, ub: number, vb: number, uc: number, vc: number, color: RGB, expectedNormal?: Vec3): void {
    let n = cross3(sub3(b, a), sub3(c, a));
    const len = Math.hypot(n[0], n[1], n[2]);
    if (len < 1e-7) return;
    n = [n[0] / len, n[1] / len, n[2] / len];
    let vb0 = b, vc0 = c, ub0 = ub, vbU = vb, uc0 = uc, vcU = vc;
    if (expectedNormal && dot3(n, expectedNormal) < 0) {
      vb0 = c; vc0 = b;
      ub0 = uc; vbU = vc; uc0 = ub; vcU = vb;
      n = [-n[0], -n[1], -n[2]];
    }
    const base = this.positions.length / 3;
    this.positions.push(a[0], a[1], a[2], vb0[0], vb0[1], vb0[2], vc0[0], vc0[1], vc0[2]);
    this.normals.push(n[0], n[1], n[2], n[0], n[1], n[2], n[0], n[1], n[2]);
    this.uvs.push(ua, va, ub0, vbU, uc0, vcU);
    this.colors.push(color[0], color[1], color[2], color[0], color[1], color[2], color[0], color[1], color[2]);
    this.indices.push(base, base + 1, base + 2);
  }

  toBufferGeometry(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geo.setIndex(this.indices);
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    return geo;
  }

  get triangleCount(): number {
    return this.indices.length / 3;
  }
}

/** Adds an axis-aligned/rotated beveled rectangular stone block into `acc`. */
function pushBeveledPrism(
  acc: StoneMeshAccumulator,
  origin: Vec3,
  axisU: Vec3,
  axisV: Vec3,
  axisW: Vec3,
  u0: number,
  u1: number,
  v0: number,
  v1: number,
  w0: number,
  w1: number,
  bevel: number,
  color: RGB
): void {
  const b = Math.min(bevel, (u1 - u0) * 0.18, (v1 - v0) * 0.18, (w1 - w0) * 0.18);
  const pt = (u: number, v: number, w: number): Vec3 => [
    origin[0] + axisU[0] * u + axisV[0] * v + axisW[0] * w,
    origin[1] + axisU[1] * u + axisV[1] * v + axisW[1] * w,
    origin[2] + axisU[2] * u + axisV[2] * v + axisW[2] * w,
  ];
  const nPos = (ax: Vec3): Vec3 => ax;
  const nNeg = (ax: Vec3): Vec3 => [-ax[0], -ax[1], -ax[2]];

  const ui0 = u0 + b, ui1 = u1 - b;
  const vi0 = v0 + b, vi1 = v1 - b;
  const wi0 = w0 + b, wi1 = w1 - b;
  const uLen = u1 - u0;
  const vLen = v1 - v0;
  const wLen = w1 - w0;

  // 6 inset main faces
  acc.pushQuad(pt(ui0, v1, wi0), pt(ui1, v1, wi0), pt(ui1, v1, wi1), pt(ui0, v1, wi1), 0, 0, uLen, 0, uLen, wLen, 0, wLen, color, nPos(axisV)); // +V (top)
  acc.pushQuad(pt(ui0, v0, wi1), pt(ui1, v0, wi1), pt(ui1, v0, wi0), pt(ui0, v0, wi0), 0, 0, uLen, 0, uLen, wLen, 0, wLen, color, nNeg(axisV)); // -V (bottom)
  acc.pushQuad(pt(ui0, vi0, w1), pt(ui1, vi0, w1), pt(ui1, vi1, w1), pt(ui0, vi1, w1), 0, 0, uLen, 0, uLen, vLen, 0, vLen, color, nPos(axisW)); // +W (front)
  acc.pushQuad(pt(ui1, vi0, w0), pt(ui0, vi0, w0), pt(ui0, vi1, w0), pt(ui1, vi1, w0), 0, 0, uLen, 0, uLen, vLen, 0, vLen, color, nNeg(axisW)); // -W (back)
  acc.pushQuad(pt(u1, vi0, wi1), pt(u1, vi0, wi0), pt(u1, vi1, wi0), pt(u1, vi1, wi1), 0, 0, wLen, 0, wLen, vLen, 0, vLen, color, nPos(axisU)); // +U (right)
  acc.pushQuad(pt(u0, vi0, wi0), pt(u0, vi0, wi1), pt(u0, vi1, wi1), pt(u0, vi1, wi0), 0, 0, wLen, 0, wLen, vLen, 0, vLen, color, nNeg(axisU)); // -U (left)

  if (b > 0.002) {
    // 4 top edge bevel strips (catch crisp grazing sky/sun highlights on every block joint!)
    acc.pushQuad(pt(ui0, v1, wi1), pt(ui1, v1, wi1), pt(ui1, vi1, w1), pt(ui0, vi1, w1), 0, 0, uLen, 0, uLen, b, 0, b, color, normalize3([axisV[0] + axisW[0], axisV[1] + axisW[1], axisV[2] + axisW[2]]));
    acc.pushQuad(pt(ui1, v1, wi0), pt(ui0, v1, wi0), pt(ui0, vi1, w0), pt(ui1, vi1, w0), 0, 0, uLen, 0, uLen, b, 0, b, color, normalize3([axisV[0] - axisW[0], axisV[1] - axisW[1], axisV[2] - axisW[2]]));
    acc.pushQuad(pt(ui1, v1, wi1), pt(ui1, v1, wi0), pt(u1, vi1, wi0), pt(u1, vi1, wi1), 0, 0, wLen, 0, wLen, b, 0, b, color, normalize3([axisV[0] + axisU[0], axisV[1] + axisU[1], axisV[2] + axisU[2]]));
    acc.pushQuad(pt(ui0, v1, wi0), pt(ui0, v1, wi1), pt(u0, vi1, wi1), pt(u0, vi1, wi0), 0, 0, wLen, 0, wLen, b, 0, b, color, normalize3([axisV[0] - axisU[0], axisV[1] - axisU[1], axisV[2] - axisU[2]]));
    // 4 vertical corner bevel strips
    acc.pushQuad(pt(u1, vi0, wi1), pt(ui1, vi0, w1), pt(ui1, vi1, w1), pt(u1, vi1, wi1), 0, 0, b, 0, b, vLen, 0, vLen, color, normalize3([axisU[0] + axisW[0], axisU[1] + axisW[1], axisU[2] + axisW[2]]));
    acc.pushQuad(pt(ui0, vi0, w1), pt(u0, vi0, wi1), pt(u0, vi1, wi1), pt(ui0, vi1, w1), 0, 0, b, 0, b, vLen, 0, vLen, color, normalize3([-axisU[0] + axisW[0], -axisU[1] + axisW[1], -axisU[2] + axisW[2]]));
    acc.pushQuad(pt(ui1, vi0, w0), pt(u1, vi0, wi0), pt(u1, vi1, wi0), pt(ui1, vi1, w0), 0, 0, b, 0, b, vLen, 0, vLen, color, normalize3([axisU[0] - axisW[0], axisU[1] - axisW[1], axisU[2] - axisW[2]]));
    acc.pushQuad(pt(u0, vi0, wi0), pt(ui0, vi0, w0), pt(ui0, vi1, w0), pt(u0, vi1, wi0), 0, 0, b, 0, b, vLen, 0, vLen, color, normalize3([-axisU[0] - axisW[0], -axisU[1] - axisW[1], -axisU[2] - axisW[2]]));
  }
}

/**
 * Adds a curved solid annular arc block (e.g., diazoma slab, podium stone, coping stone, curb)
 * with subtle radial & top bevels so every joint catches light cleanly!
 */
function pushCurvedStoneBlock(
  acc: StoneMeshAccumulator,
  rInner: number,
  rOuter: number,
  yBot: number,
  yTop: number,
  t0: number,
  t1: number,
  arcSegs: number,
  bevel: number,
  color: RGB,
  omitBottom = false
): void {
  const b = Math.min(bevel, (rOuter - rInner) * 0.22, (yTop - yBot) * 0.22);
  const tMid = (t0 + t1) * 0.5;
  const dtBev = Math.min((t1 - t0) * 0.16, metersToRad((rInner + rOuter) * 0.5, tMid, b));
  const ta = t0 + dtBev;
  const tb = t1 - dtBev;
  const yt = yTop - b;
  const ri = rInner + b;
  const ro = rOuter - b;

  // Sweep smooth top/outer/inner faces along [ta, tb]
  let arcAcc = 0;
  for (let s = 0; s < arcSegs; s++) {
    const s0 = ta + (s / arcSegs) * (tb - ta);
    const s1 = ta + ((s + 1) / arcSegs) * (tb - ta);
    const sM = (s0 + s1) * 0.5;
    const dArc = (s1 - s0) * arcDeriv((rInner + rOuter) * 0.5, sM);
    const u0 = arcAcc * 0.5;
    arcAcc += dArc;
    const u1 = arcAcc * 0.5;
    const vH = (yTop - yBot) * 0.5;
    const vR = (rOuter - rInner) * 0.5;
    const outDir = normalize3([Math.sin(sM), 0, Math.cos(sM) * THEATRE_ARCH_CONSTANTS.ellipseRatioZ]);
    const inDir: Vec3 = [-outDir[0], 0, -outDir[2]];

    // Top flat surface (inset by b)
    acc.pushQuad(
      ellipsePos(ri, s0, yTop),
      ellipsePos(ro, s0, yTop),
      ellipsePos(ro, s1, yTop),
      ellipsePos(ri, s1, yTop),
      u0, 0, u0, vR, u1, vR, u1, 0,
      color, [0, 1, 0]
    );
    // Inner face (+Y up to top bevel)
    acc.pushQuad(
      ellipsePos(rInner, s0, yBot),
      ellipsePos(rInner, s1, yBot),
      ellipsePos(rInner, s1, yt),
      ellipsePos(rInner, s0, yt),
      u0, 0, u1, 0, u1, vH, u0, vH,
      color, inDir
    );
    // Outer face
    acc.pushQuad(
      ellipsePos(rOuter, s0, yBot),
      ellipsePos(rOuter, s0, yt),
      ellipsePos(rOuter, s1, yt),
      ellipsePos(rOuter, s1, yBot),
      u0, 0, u0, vH, u1, vH, u1, 0,
      color, outDir
    );
    if (!omitBottom) {
      acc.pushQuad(
        ellipsePos(rInner, s0, yBot),
        ellipsePos(rInner, s1, yBot),
        ellipsePos(rOuter, s1, yBot),
        ellipsePos(rOuter, s0, yBot),
        u0, 0, u1, 0, u1, vR, u0, vR,
        color, [0, -1, 0]
      );
    }
    if (b > 0.002) {
      // Inner top bevel
      acc.pushQuad(
        ellipsePos(rInner, s0, yt),
        ellipsePos(rInner, s1, yt),
        ellipsePos(ri, s1, yTop),
        ellipsePos(ri, s0, yTop),
        u0, 0, u1, 0, u1, b, u0, b,
        color, normalize3([inDir[0], 1, inDir[2]])
      );
      // Outer top bevel
      acc.pushQuad(
        ellipsePos(ro, s0, yTop),
        ellipsePos(ro, s1, yTop),
        ellipsePos(rOuter, s1, yt),
        ellipsePos(rOuter, s0, yt),
        u0, 0, u1, 0, u1, b, u0, b,
        color, normalize3([outDir[0], 1, outDir[2]])
      );
    }
  }

  // Radial end caps + beveled return cheeks at t0 and t1
  const tan0 = normalize3([Math.cos(t0), 0, -Math.sin(t0) * THEATRE_ARCH_CONSTANTS.ellipseRatioZ]);
  const tan1 = normalize3([Math.cos(t1), 0, -Math.sin(t1) * THEATRE_ARCH_CONSTANTS.ellipseRatioZ]);
  const negTan0: Vec3 = [-tan0[0], 0, -tan0[2]];
  const vH = (yTop - yBot) * 0.5;
  const vR = (rOuter - rInner) * 0.5;
  // End t0 main cap
  acc.pushQuad(
    ellipsePos(ri, t0, yBot),
    ellipsePos(ro, t0, yBot),
    ellipsePos(ro, t0, yt),
    ellipsePos(ri, t0, yt),
    0, 0, vR, 0, vR, vH, 0, vH,
    color, negTan0
  );
  // End t1 main cap
  acc.pushQuad(
    ellipsePos(ro, t1, yBot),
    ellipsePos(ri, t1, yBot),
    ellipsePos(ri, t1, yt),
    ellipsePos(ro, t1, yt),
    0, 0, vR, 0, vR, vH, 0, vH,
    color, tan1
  );
  if (b > 0.002 && dtBev > 1e-5) {
    // Radial top bevels creating crisp recessed seams between stone blocks!
    acc.pushQuad(
      ellipsePos(ri, t0, yt),
      ellipsePos(ro, t0, yt),
      ellipsePos(ro, ta, yTop),
      ellipsePos(ri, ta, yTop),
      0, 0, vR, 0, vR, b, 0, b,
      color, normalize3([negTan0[0], 1, negTan0[2]])
    );
    acc.pushQuad(
      ellipsePos(ro, t1, yt),
      ellipsePos(ri, t1, yt),
      ellipsePos(ri, tb, yTop),
      ellipsePos(ro, tb, yTop),
      0, 0, vR, 0, vR, b, 0, b,
      color, normalize3([tan1[0], 1, tan1[2]])
    );
    // Radial side bevels (vertical front/back joint chamfers)
    acc.pushQuad(
      ellipsePos(rInner, ta, yBot),
      ellipsePos(ri, t0, yBot),
      ellipsePos(ri, t0, yt),
      ellipsePos(rInner, ta, yt),
      0, 0, b, 0, b, vH, 0, vH,
      color, normalize3([negTan0[0] - Math.sin(t0), 0, negTan0[2] - Math.cos(t0)])
    );
    acc.pushQuad(
      ellipsePos(ri, t1, yBot),
      ellipsePos(rInner, tb, yBot),
      ellipsePos(rInner, tb, yt),
      ellipsePos(ri, t1, yt),
      0, 0, b, 0, b, vH, 0, vH,
      color, normalize3([tan1[0] - Math.sin(t1), 0, tan1[2] - Math.cos(t1)])
    );
  }
}

/**
 * Adds ONE profiled Hellenistic/Carian monolithic stone seat block along `[t0, t1]` at `(rRow, yRow)`.
 * Profile (CW in (dr, dy) so every outward normal points cleanly away from block interior):
 *   undercut heel riser -> concave cavetto flare -> bullnose fascia -> 15 mm bevel ->
 *   bench top (slight drainage pitch) -> footrest bevel -> rear footrest trough -> rear anchor drop.
 */
function pushProfiledSeatBlock(
  acc: StoneMeshAccumulator,
  rRow: number,
  yRow: number,
  rowRun: number,
  rowRise: number,
  t0: number,
  t1: number,
  arcSegs: number,
  color: RGB
): void {
  const b = THEATRE_ARCH_CONSTANTS.seatBevelM;
  const rear = rowRun + 0.085;
  // Closed CW profile in local (dr, dy) metres relative to (rRow, yRow)
  const profile: ReadonlyArray<[number, number]> = [
    [0.090, 0.000],              // 0: deeper undercut heel space base (reads crisply from distance!)
    [0.090, rowRise * 0.64],     // 1: undercut vertical riser top (0.269 m)
    [0.020, rowRise * 0.745],    // 2: concave cavetto flare
    [0.000, rowRise * 0.785],    // 3: bullnose underside (0.330 m)
    [0.000, rowRise - b],        // 4: projecting bullnose fascia (0.407 m)
    [b,     rowRise],            // 5: 13 mm crisp front seat bevel (0.420 m)
    [0.380, rowRise - 0.006],    // 6: bench seat top (slight 6 mm drainage pitch)
    [0.398, rowRise - 0.024],    // 7: footrest step-down bevel
    [rear,  rowRise - 0.024],    // 8: footrest trough tucked cleanly under next row's riser
    [rear,  0.000],              // 9: rear solid anchor drop
  ];
  // Compute averaged outward miter inset at every profile vertex so bevel strips & end caps share exact vertices
  const inset = b * 0.85;
  const insetProfile: Array<[number, number]> = profile.map((pt, idx) => {
    const prev = profile[(idx - 1 + profile.length) % profile.length];
    const next = profile[(idx + 1) % profile.length];
    const l1 = Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) || 1;
    const l2 = Math.hypot(next[0] - pt[0], next[1] - pt[1]) || 1;
    const n1R = -(pt[1] - prev[1]) / l1;
    const n1Y = (pt[0] - prev[0]) / l1;
    const n2R = -(next[1] - pt[1]) / l2;
    const n2Y = (next[0] - pt[0]) / l2;
    const mR = n1R + n2R;
    const mY = n1Y + n2Y;
    const mLen = Math.hypot(mR, mY) || 1;
    // Keep bottom y >= 0 and front dr >= 0 strictly clamped
    return [
      Math.max(0, pt[0] - (mR / mLen) * inset),
      Math.max(0, pt[1] - (mY / mLen) * inset),
    ];
  });
  // Accumulate profile perimeter lengths for undistorted V UVs
  const profV: number[] = [0];
  for (let p = 0; p < profile.length; p++) {
    const a = profile[p];
    const q = profile[(p + 1) % profile.length];
    profV.push(profV[p] + Math.hypot(q[0] - a[0], q[1] - a[1]));
  }

  const tMid = (t0 + t1) * 0.5;
  const dtBev = Math.min((t1 - t0) * 0.14, metersToRad(rRow + 0.25, tMid, b));
  const ta = t0 + dtBev;
  const tb = t1 - dtBev;

  // Sweep each profile edge across [ta, tb] with flat face normals per strip (crisp bevels!)
  const ringCount = profile.length;
  for (let p = 0; p < ringCount; p++) {
    const [dr0, dy0] = profile[p];
    const [dr1, dy1] = profile[(p + 1) % ringCount];
    // Skip bottom face (always buried on bedding stone)
    if (p === ringCount - 1) continue;
    const v0 = profV[p] * 0.55;
    const v1 = profV[p + 1] * 0.55;

    let arcAcc = 0;
    for (let s = 0; s < arcSegs; s++) {
      const s0 = ta + (s / arcSegs) * (tb - ta);
      const s1 = ta + ((s + 1) / arcSegs) * (tb - ta);
      const sM = (s0 + s1) * 0.5;
      const dArc = (s1 - s0) * arcDeriv(rRow + (dr0 + dr1) * 0.5, sM);
      const u0 = arcAcc * 0.55;
      arcAcc += dArc;
      const u1 = arcAcc * 0.55;

      const dR = dr1 - dr0;
      const dY = dy1 - dy0;
      const radDir = normalize3([Math.sin(sM), 0, Math.cos(sM) * THEATRE_ARCH_CONSTANTS.ellipseRatioZ]);
      const expN = normalize3([-dY * radDir[0], dR, -dY * radDir[2]]);

      acc.pushQuad(
        ellipsePos(rRow + dr0, s0, yRow + dy0),
        ellipsePos(rRow + dr1, s0, yRow + dy1),
        ellipsePos(rRow + dr1, s1, yRow + dy1),
        ellipsePos(rRow + dr0, s1, yRow + dy0),
        u0, v0, u0, v1, u1, v1, u1, v0,
        color,
        expN
      );
    }

    // Radial bevel chamfer strip connecting outer face [ta..tb] down to inset joint ends [t0, t1] (exact shared vertices!)
    if (dtBev > 1e-5) {
      const tan0 = normalize3([Math.cos(t0), 0, -Math.sin(t0) * THEATRE_ARCH_CONSTANTS.ellipseRatioZ]);
      const tan1 = normalize3([Math.cos(t1), 0, -Math.sin(t1) * THEATRE_ARCH_CONSTANTS.ellipseRatioZ]);
      const pNext = (p + 1) % ringCount;
      const dLen = Math.hypot(dr1 - dr0, dy1 - dy0) || 1;
      const nR = -(dy1 - dy0) / dLen;
      const nY = (dr1 - dr0) / dLen;
      const ip0 = insetProfile[p];
      const ip1 = insetProfile[pNext];

      const a0 = ellipsePos(rRow + dr0, ta, yRow + dy0);
      const b0 = ellipsePos(rRow + dr1, ta, yRow + dy1);
      const c0 = ellipsePos(rRow + ip1[0], t0, yRow + ip1[1]);
      const d0 = ellipsePos(rRow + ip0[0], t0, yRow + ip0[1]);
      acc.pushQuad(a0, d0, c0, b0, 0, v0, b, v0, b, v1, 0, v1, color, [-tan0[0] + nR * 0.6, nY * 0.6, -tan0[2] + nR * 0.6]);

      const a1 = ellipsePos(rRow + dr0, tb, yRow + dy0);
      const b1 = ellipsePos(rRow + dr1, tb, yRow + dy1);
      const c1 = ellipsePos(rRow + ip1[0], t1, yRow + ip1[1]);
      const d1 = ellipsePos(rRow + ip0[0], t1, yRow + ip0[1]);
      acc.pushQuad(b1, c1, d1, a1, 0, v1, b, v1, b, v0, 0, v0, color, [tan1[0] + nR * 0.6, nY * 0.6, tan1[2] + nR * 0.6]);
    }
  }

  // Watertight radial end caps using the EXACT same insetProfile vertices as the bevel strips
  const tan0 = normalize3([Math.cos(t0), 0, -Math.sin(t0) * THEATRE_ARCH_CONSTANTS.ellipseRatioZ]);
  const tan1 = normalize3([Math.cos(t1), 0, -Math.sin(t1) * THEATRE_ARCH_CONSTANTS.ellipseRatioZ]);
  const endCapQuad = (theta: number, normal: Vec3, i0: number, i1: number, i2: number, i3: number) => {
    const p0 = insetProfile[i0], p1 = insetProfile[i1], p2 = insetProfile[i2], p3 = insetProfile[i3];
    acc.pushQuad(
      ellipsePos(rRow + p0[0], theta, yRow + p0[1]),
      ellipsePos(rRow + p1[0], theta, yRow + p1[1]),
      ellipsePos(rRow + p2[0], theta, yRow + p2[1]),
      ellipsePos(rRow + p3[0], theta, yRow + p3[1]),
      p0[0], p0[1], p1[0], p1[1], p2[0], p2[1], p3[0], p3[1],
      color, normal
    );
  };
  // Decompose the 10-vertex seat profile cleanly into 3 non-overlapping convex quads
  // Quad A: lower undercut block (0 -> 1 -> 8 -> 9) — wait: 1 is at y=0.273, 8 is at y=0.396, so split at profile[6/7]
  const capAt = (theta: number, n: Vec3) => {
    endCapQuad(theta, n, 0, 1, 8, 9);
    // Mid cavetto band (1 -> 2 -> 7 -> 8)
    endCapQuad(theta, n, 1, 2, 7, 8);
    // Upper bullnose & bench (3 -> 4 -> 5 -> 6) + connector (2 -> 3 -> 6 -> 7)
    endCapQuad(theta, n, 2, 3, 6, 7);
    endCapQuad(theta, n, 3, 4, 5, 6);
  };
  capAt(t0, [-tan0[0], 0, -tan0[2]]);
  capAt(t1, tan1);
}

/**
 * Adds a radial stairway (klimax) column at angle `thetaCenter`, clear width `stairWidth`.
 * Generates 2 beveled dressed stone steps per seating row + continuous stepped bedding stringer.
 */
function buildRadialStairRow(
  seatAcc: StoneMeshAccumulator,
  ashlarAcc: StoneMeshAccumulator,
  thetaCenter: number,
  rRow: number,
  yRow: number,
  rowRun: number,
  rowRise: number,
  rowIdx: number,
  stairIdx: number,
  colorSeed: number
): number {
  const c = THEATRE_ARCH_CONSTANTS;
  const hw = c.stairWidth * 0.5;
  const gap = c.jointGapM * 0.5;
  const halfStep0R = rRow + rowRun * 0.25;
  const halfStep1R = rRow + rowRun * 0.75;
  const dT0 = metersToRad(halfStep0R, thetaCenter, hw - gap);
  const dT1 = metersToRad(halfStep1R, thetaCenter, hw - gap);

  // Two steps per row (0.21 m rise each, flush with next row's bench height 0.42 m!)
  const hHalf = rowRise * 0.5;
  const col0 = stoneColor(stairIdx, rowIdx * 2, 11, colorSeed, 0.96);
  const col1 = stoneColor(stairIdx, rowIdx * 2 + 1, 13, colorSeed, 0.98);
  pushCurvedStoneBlock(seatAcc, rRow, rRow + rowRun * 0.52, yRow, yRow + hHalf, thetaCenter - dT0, thetaCenter + dT0, 1, 0.008, col0);
  pushCurvedStoneBlock(seatAcc, rRow + rowRun * 0.48, rRow + rowRun + 0.04, yRow + hHalf, yRow + rowRise, thetaCenter - dT1, thetaCenter + dT1, 1, 0.008, col1);

  // Solid recessed stone stringer backing directly beneath steps so zero gaps appear from side/low angles
  const dTStr = metersToRad(rRow + rowRun * 0.5, thetaCenter, hw + 0.05);
  const strCol = stoneColor(stairIdx, rowIdx, 29, colorSeed, 0.87);
  pushCurvedStoneBlock(ashlarAcc, rRow + 0.02, rRow + rowRun + 0.06, Math.max(-0.5, yRow - 1.15), yRow + 0.01, thetaCenter - dTStr, thetaCenter + dTStr, 1, 0.0, strCol, true);
  return 2;
}

/**
 * Adds a smooth curved wall ribbon (peribolos retaining wall) with true cumulative Euclidean
 * arc-length UVs on BOTH inner and outer faces so procedural ashlar runs strictly horizontally.
 */
function appendPeribolosRibbon(
  acc: StoneMeshAccumulator,
  rInner: number,
  rOuter: number,
  yBot: number,
  yTop: number,
  thetaStart: number,
  thetaLength: number,
  segments: number,
  color: RGB
): void {
  const vH = (yTop - yBot) / 2.0;
  const radW = (rOuter - rInner) / 2.0;
  let arcAccum = 0;

  for (let i = 0; i < segments; i++) {
    const t0 = thetaStart + (i / segments) * thetaLength;
    const t1 = thetaStart + ((i + 1) / segments) * thetaLength;
    const tM = (t0 + t1) * 0.5;
    const u0 = arcAccum / 3.0;
    arcAccum += (t1 - t0) * arcDeriv(rOuter, tM);
    const u1 = arcAccum / 3.0;

    const outDir = normalize3([Math.sin(tM), 0, Math.cos(tM) * THEATRE_ARCH_CONSTANTS.ellipseRatioZ]);
    const inDir: Vec3 = [-outDir[0], 0, -outDir[2]];

    // Inner face (explicit horizontal UVs!)
    acc.pushQuad(
      ellipsePos(rInner, t0, yBot),
      ellipsePos(rInner, t1, yBot),
      ellipsePos(rInner, t1, yTop),
      ellipsePos(rInner, t0, yTop),
      u0, 0, u1, 0, u1, vH, u0, vH,
      color, inDir
    );
    // Outer face
    acc.pushQuad(
      ellipsePos(rOuter, t0, yBot),
      ellipsePos(rOuter, t0, yTop),
      ellipsePos(rOuter, t1, yTop),
      ellipsePos(rOuter, t1, yBot),
      u0, 0, u0, vH, u1, vH, u1, 0,
      color, outDir
    );
    // Top face
    acc.pushQuad(
      ellipsePos(rInner, t0, yTop),
      ellipsePos(rOuter, t0, yTop),
      ellipsePos(rOuter, t1, yTop),
      ellipsePos(rInner, t1, yTop),
      u0, 0, u0, radW, u1, radW, u1, 0,
      color, [0, 1, 0]
    );
    // Start & end caps
    if (i === 0) {
      const n0 = normalize3([-Math.cos(t0), 0, Math.sin(t0) * THEATRE_ARCH_CONSTANTS.ellipseRatioZ]);
      acc.pushQuad(ellipsePos(rInner, t0, yBot), ellipsePos(rOuter, t0, yBot), ellipsePos(rOuter, t0, yTop), ellipsePos(rInner, t0, yTop), 0, 0, radW, 0, radW, vH, 0, vH, color, n0);
    }
    if (i === segments - 1) {
      const n1 = normalize3([Math.cos(t1), 0, -Math.sin(t1) * THEATRE_ARCH_CONSTANTS.ellipseRatioZ]);
      acc.pushQuad(ellipsePos(rOuter, t1, yBot), ellipsePos(rInner, t1, yBot), ellipsePos(rInner, t1, yTop), ellipsePos(rOuter, t1, yTop), 0, 0, radW, 0, radW, vH, 0, vH, color, n1);
    }
  }
}

/**
 * Adds a stepped coursed-ashlar analemma retaining wall flush along radial cut plane `theta`.
 * Individual horizontal courses (`courseH = 0.52 m`) of beveled blocks with running-bond stagger,
 * stepping up with the cavea slope and capped with projecting beveled stone coping slabs.
 */
function buildAnalemmaWall(
  ashlarAcc: StoneMeshAccumulator,
  seatAcc: StoneMeshAccumulator,
  theta: number,
  outwardSign: 1 | -1,
  colorSeed: number
): void {
  const c = THEATRE_ARCH_CONSTANTS;
  const rDir = normalize3([Math.sin(theta), 0, Math.cos(theta) * c.ellipseRatioZ]);
  // Outward perpendicular tangent pointing AWAY from seating bowl
  const tRaw = normalize3([Math.cos(theta), 0, -Math.sin(theta) * c.ellipseRatioZ]);
  const nOut: Vec3 = [tRaw[0] * outwardSign, 0, tRaw[2] * outwardSign];
  const up: Vec3 = [0, 1, 0];

  const wallRStart = c.euriposOuterR;
  const wallREnd = c.peribolosOuterR;
  const courseH = 0.52;
  const stepCount = 12;
  const segLen = (wallREnd - wallRStart) / stepCount;
  const blockLen = 1.24;
  const gap = c.jointGapM;

  // Approximate cavea seating height along radius r so analemma steps track the rake gracefully
  const imaStartR = c.proedriaOuterR;
  const diazomaInnerR = imaStartR + c.imaRows * c.imaRowRun;
  const diazomaOuterR = diazomaInnerR + c.diazomaWidth;
  const diazomaY = c.proedriaH + c.imaRows * c.rowRise;
  const podiumOuterR = diazomaOuterR + c.diazomaPodiumThick;
  const podiumTopY = diazomaY + c.diazomaPodiumH;
  const caveaYAtR = (r: number): number => {
    if (r <= imaStartR) return c.proedriaH;
    if (r <= diazomaInnerR) return c.proedriaH + ((r - imaStartR) / c.imaRowRun) * c.rowRise;
    if (r <= diazomaOuterR) return diazomaY;
    if (r <= podiumOuterR) return podiumTopY;
    const u = Math.min(c.summaRows, (r - podiumOuterR) / c.summaRowRun);
    return podiumTopY + u * c.rowRise;
  };

  // Inner edge sits flush against cavea radial cut face (slightly tucked 0.05 m inside so zero seam!)
  const wInner = -0.05;
  const wOuter = c.analemmaThick;

  for (let st = 0; st < stepCount; st++) {
    const rs0 = wallRStart + st * segLen;
    const rs1 = rs0 + segLen;
    // Track cavea elevation cleanly (+0.85 m parapet), snapped to masonry course heights (0.52 m)
    const rawTop = st === stepCount - 1 ? c.peribolosTopY : Math.min(c.peribolosTopY, caveaYAtR(rs1) + 0.85);
    const numCourses = Math.max(1, Math.round((rawTop - c.analemmaBaseY) / courseH));
    const topY = st === stepCount - 1 ? c.peribolosTopY : c.analemmaBaseY + numCourses * courseH;

    // Build genuine coursed beveled ashlar blocks above y = -1.2 m (solid core below grade)
    const ashlarFloorY = Math.max(c.analemmaBaseY, -1.6);
    if (ashlarFloorY > c.analemmaBaseY) {
      pushBeveledPrism(
        ashlarAcc, [0, 0, 0], nOut, up, rDir,
        wInner, wOuter, c.analemmaBaseY, ashlarFloorY + 0.02, rs0, rs1,
        0.0, stoneColor(st, 0, 91, colorSeed, 0.84)
      );
    }

    for (let ci = 0; ci < numCourses; ci++) {
      const y0 = c.analemmaBaseY + ci * courseH;
      const y1 = Math.min(topY, y0 + courseH);
      if (y1 <= ashlarFloorY) continue;
      const cy0 = Math.max(ashlarFloorY, y0);
      const stagger = (ci % 2 === 1) ? blockLen * 0.5 : 0;
      let rCur = rs0;
      let bIdx = 0;
      while (rCur < rs1 - 0.15) {
        const target = rCur === rs0 && stagger > 0 ? rs0 + stagger : rCur + blockLen;
        const rNext = target > rs1 - 0.45 ? rs1 : Math.min(rs1, target);
        const col = stoneColor(outwardSign > 0 ? 1 : 2, ci, st * 10 + bIdx, colorSeed, 0.96);
        pushBeveledPrism(
          ashlarAcc, [0, 0, 0], nOut, up, rDir,
          wInner, wOuter, cy0, y1 - gap * 0.5, rCur + gap * 0.5, rNext - gap * 0.5,
          0.014, col
        );
        rCur = rNext;
        bIdx++;
      }
    }

    // Projecting beveled dressed limestone coping cap stones crowning each stepped terrace
    const capH = 0.22;
    let cCur = rs0 - 0.06;
    let cIdx = 0;
    while (cCur < rs1 + 0.04) {
      const cNext = cCur + 1.15 > rs1 - 0.4 ? rs1 + 0.06 : cCur + 1.15;
      pushBeveledPrism(
        seatAcc, [0, 0, 0], nOut, up, rDir,
        wInner - 0.08, wOuter + 0.10, topY, topY + capH, cCur + gap * 0.4, cNext - gap * 0.4,
        0.015, stoneColor(outwardSign > 0 ? 3 : 4, st, cIdx, colorSeed, 1.01)
      );
      cCur = cNext;
      cIdx++;
    }
  }
}

/**
 * Builds the entire authentic stone theatre geometry (either the single representative seating
 * wedge for Gate 1 validation, or the full 6-wedge semi-elliptical theatre for Gate 2).
 */
export function buildTheatreStoneMeshes(options: TheatreStoneBuildOptions): TheatreStoneMeshes {
  const { mode, colorSeed } = options;
  const c = THEATRE_ARCH_CONSTANTS;
  const seatAcc = new StoneMeshAccumulator();
  const ashlarAcc = new StoneMeshAccumulator();
  const periAcc = new StoneMeshAccumulator();

  let seatBlockCount = 0;
  let stairStepCount = 0;

  const wedgeAngle = c.thetaLength / c.wedgeCount;
  const startWedge = mode === 'wedge' ? c.representativeWedgeIndex : 0;
  const endWedge = mode === 'wedge' ? c.representativeWedgeIndex + 1 : c.wedgeCount;

  const tModeMin = c.thetaStart + startWedge * wedgeAngle;
  const tModeMax = c.thetaStart + endWedge * wedgeAngle;

  // Compute exact stair boundary angles inside the requested mode
  const stairAngles: number[] = [];
  for (let wi = startWedge; wi <= endWedge; wi++) {
    stairAngles.push(c.thetaStart + wi * wedgeAngle);
  }

  // Row geometry descriptors (13 lower ima cavea + 12 upper summa cavea)
  interface RowSpec {
    rowIdx: number;
    r: number;
    y: number;
    run: number;
    isUpper: boolean;
  }
  const rows: RowSpec[] = [];
  const imaStartR = c.proedriaOuterR;
  const imaStartY = c.proedriaH;
  for (let i = 0; i < c.imaRows; i++) {
    rows.push({
      rowIdx: i,
      r: imaStartR + i * c.imaRowRun,
      y: imaStartY + i * c.rowRise,
      run: c.imaRowRun,
      isUpper: false,
    });
  }
  const diazomaInnerR = imaStartR + c.imaRows * c.imaRowRun; // 19.19
  const diazomaOuterR = diazomaInnerR + c.diazomaWidth;     // 21.15
  const diazomaY = imaStartY + c.imaRows * c.rowRise;       // 5.94
  const podiumOuterR = diazomaOuterR + c.diazomaPodiumThick; // 21.65
  const podiumTopY = diazomaY + c.diazomaPodiumH;           // 6.96

  for (let j = 0; j < c.summaRows; j++) {
    rows.push({
      rowIdx: c.imaRows + j,
      r: podiumOuterR + j * c.summaRowRun,
      y: podiumTopY + j * c.rowRise,
      run: c.summaRowRun,
      isUpper: true,
    });
  }
  const ambInnerR = podiumOuterR + c.summaRows * c.summaRowRun; // 31.25
  const ambY = podiumTopY + c.summaRows * c.rowRise;            // 12.00

  // 1. Substructure solid backing bowl (anchors seats & flanking stairs deeply so ZERO gaps/sun leaks appear!)
  const bowlCol = stoneColor(0, 0, 1, colorSeed, 0.80);
  {
    const segs = mode === 'wedge' ? 12 : 48;
    const stairPad = mode === 'wedge' ? metersToRad(c.peribolosOuterR, tModeMin, c.stairWidth * 0.55) : 0;
    const bStart = tModeMin - stairPad;
    const bSpan = tModeMax + stairPad - bStart;
    // Stepped continuous bedding under ima cavea & summa cavea (no exposed vertical strips)
    appendPeribolosRibbon(ashlarAcc, c.euriposOuterR + 0.06, diazomaOuterR + 0.1, -4.5, 0.02, bStart, bSpan, segs, bowlCol);
    appendPeribolosRibbon(ashlarAcc, diazomaInnerR + 0.04, c.peribolosInnerR + 0.05, -4.5, diazomaY - 0.14, bStart, bSpan, segs, bowlCol);
    appendPeribolosRibbon(ashlarAcc, podiumOuterR + 0.04, c.peribolosInnerR + 0.05, diazomaY - 0.14, podiumTopY - 0.06, bStart, bSpan, segs, bowlCol);
  }

  // 2. Front Proedria / Orchestra Podium Curb (individual curved dressed plinth + molded beveled cap)
  {
    const curbSpan = tModeMax - tModeMin;
    const midT = (tModeMin + tModeMax) * 0.5;
    const totalArc = curbSpan * arcDeriv(c.proedriaOuterR, midT);
    const nBlocks = Math.max(2, Math.round(totalArc / 1.25));
    const dt = curbSpan / nBlocks;
    for (let bi = 0; bi < nBlocks; bi++) {
      const b0 = tModeMin + bi * dt;
      const b1 = b0 + dt;
      const dGap = metersToRad(c.proedriaOuterR, (b0 + b1) * 0.5, c.jointGapM * 0.5);
      // Lower curb base
      pushCurvedStoneBlock(
        ashlarAcc, c.euriposOuterR, c.proedriaOuterR, -0.25, c.proedriaH - 0.16,
        b0 + dGap, b1 - dGap, 2, 0.012, stoneColor(bi, 1, 7, colorSeed, 0.94), true
      );
      // Molded projecting coping cap (0.16 m tall)
      pushCurvedStoneBlock(
        seatAcc, c.euriposOuterR - 0.045, c.proedriaOuterR + 0.02, c.proedriaH - 0.16, c.proedriaH,
        b0 + dGap, b1 - dGap, 2, 0.014, stoneColor(bi, 2, 7, colorSeed, 1.00)
      );
    }
  }

  // 3. Seating Wedges (individual monolithic profiled stone blocks with staggered running-bond joints!)
  for (let wi = startWedge; wi < endWedge; wi++) {
    const wtL = c.thetaStart + wi * wedgeAngle;
    const wtR = wtL + wedgeAngle;

    for (const row of rows) {
      // Reserve clear stair width along BOTH bounding klimakes of this wedge
      const rMid = row.r + row.run * 0.5;
      const halfStairL = metersToRad(rMid, wtL, c.stairWidth * 0.5);
      const halfStairR = metersToRad(rMid, wtR, c.stairWidth * 0.5);
      const spanL = wtL + halfStairL;
      const spanR = wtR - halfStairR;
      const spanRad = spanR - spanL;
      if (spanRad <= 0.01) continue;

      const tMid = (spanL + spanR) * 0.5;
      const arcLenM = spanRad * arcDeriv(rMid, tMid);
      const targetLen = 1.28;
      const fullCount = Math.max(1, Math.round(arcLenM / targetLen));
      const blockArcM = arcLenM / fullCount;
      const staggerM = row.rowIdx % 2 === 1 ? blockArcM * 0.5 : 0;

      // Partition row cleanly with half-block stagger on odd rows (never leaving slivers < 0.55 m)
      const edges: number[] = [0];
      if (staggerM > 0.55 && staggerM < arcLenM - 0.55) {
        let cur = staggerM;
        while (cur < arcLenM - 0.55) {
          edges.push(cur);
          cur += blockArcM;
        }
      } else {
        for (let k = 1; k < fullCount; k++) edges.push(k * blockArcM);
      }
      edges.push(arcLenM);

      // Continuous recessed dark-limestone bedding course under this row's blocks (zero light leaks & crisp horizontal rhythm!)
      pushCurvedStoneBlock(
        ashlarAcc, row.r + 0.095, row.r + row.run + 0.08, Math.max(-0.5, row.y - 0.65), row.y + 0.005,
        spanL, spanR, mode === 'wedge' ? 6 : 4, 0.0, stoneColor(wi, row.rowIdx, 3, colorSeed, 0.80), true
      );

      for (let bi = 0; bi < edges.length - 1; bi++) {
        const s0 = edges[bi] / arcLenM;
        const s1 = edges[bi + 1] / arcLenM;
        const bT0 = spanL + s0 * spanRad;
        const bT1 = spanL + s1 * spanRad;
        const bMid = (bT0 + bT1) * 0.5;
        const dGap = metersToRad(rMid, bMid, c.jointGapM * 0.5);
        if (bT1 - bT0 <= dGap * 2.5) continue;

        const blockColor = stoneColor(wi * 17 + bi, row.rowIdx, 41, colorSeed, 1.0);
        const arcSegs = mode === 'wedge' ? 3 : 2;
        pushProfiledSeatBlock(seatAcc, row.r, row.y, row.run, c.rowRise, bT0 + dGap, bT1 - dGap, arcSegs, blockColor);
        seatBlockCount += 1;
      }
    }
  }

  // 4. Integrated Radial Stairways (klimakes): 2 beveled stone steps per seating row + 5 diazoma steps
  stairAngles.forEach((thetaS, si) => {
    const absIdx = startWedge + si;
    for (const row of rows) {
      stairStepCount += buildRadialStairRow(seatAcc, ashlarAcc, thetaS, row.r, row.y, row.run, c.rowRise, row.rowIdx, absIdx, colorSeed);
    }
    // 5 integrated stone steps bridging the diazoma podium wall (y = 5.94 -> 6.96 m) flush with walkway
    const nDiaSteps = 5;
    const dStepRise = c.diazomaPodiumH / nDiaSteps;
    const dStartR = diazomaOuterR - 0.56;
    const dStepRun = (podiumOuterR - dStartR) / nDiaSteps;
    const hw = c.stairWidth * 0.5 - c.jointGapM * 0.5;
    for (let ds = 0; ds < nDiaSteps; ds++) {
      const sr0 = dStartR + ds * dStepRun;
      const sr1 = sr0 + dStepRun + (ds < nDiaSteps - 1 ? 0.025 : 0.02);
      const sy0 = diazomaY;
      const sy1 = diazomaY + (ds + 1) * dStepRise;
      const dT = metersToRad((sr0 + sr1) * 0.5, thetaS, hw);
      pushCurvedStoneBlock(
        seatAcc, sr0, sr1, sy0, sy1, thetaS - dT, thetaS + dT, 1, 0.008,
        stoneColor(absIdx, ds, 73, colorSeed, 0.96)
      );
      stairStepCount += 1;
    }
  });

  // 5. Mid-level Diazoma Walkway Slabs (2 concentric radial courses, staggered joints, beveled seams)
  {
    const radialCourses = 2;
    const courseW = c.diazomaWidth / radialCourses;
    for (let rc = 0; rc < radialCourses; rc++) {
      const r0 = diazomaInnerR + rc * courseW;
      const r1 = r0 + courseW;
      const rM = (r0 + r1) * 0.5;
      const span = tModeMax - tModeMin;
      const arcM = span * arcDeriv(rM, (tModeMin + tModeMax) * 0.5);
      const nSlabs = Math.max(2, Math.round(arcM / 1.05));
      const dt = span / nSlabs;
      const stag = rc % 2 === 1 ? dt * 0.5 : 0;
      const slabPts: number[] = [tModeMin];
      if (stag > 0) {
        for (let k = 0; k < nSlabs; k++) {
          const tv = tModeMin + stag + k * dt;
          if (tv > tModeMin + dt * 0.3 && tv < tModeMax - dt * 0.3) slabPts.push(tv);
        }
      } else {
        for (let k = 1; k < nSlabs; k++) slabPts.push(tModeMin + k * dt);
      }
      slabPts.push(tModeMax);

      for (let bi = 0; bi < slabPts.length - 1; bi++) {
        const b0 = slabPts[bi];
        const b1 = slabPts[bi + 1];
        const dGap = metersToRad(rM, (b0 + b1) * 0.5, c.jointGapM * 0.5);
        pushCurvedStoneBlock(
          seatAcc, r0 + c.jointGapM * 0.5, r1 - c.jointGapM * 0.5, diazomaY - 0.18, diazomaY,
          b0 + dGap, b1 - dGap, 1, 0.011, stoneColor(rc, bi, 59, colorSeed, 0.99), true
        );
      }
    }
  }

  // 6. Diazoma Podium Wall (coursed ashlar + molded overhanging coping cornice, cleanly open at EVERY stair!)
  for (let wi = startWedge; wi < endWedge; wi++) {
    const wtL = c.thetaStart + wi * wedgeAngle;
    const wtR = wtL + wedgeAngle;
    const dStairL = metersToRad(diazomaOuterR, wtL, c.stairWidth * 0.5);
    const dStairR = metersToRad(diazomaOuterR, wtR, c.stairWidth * 0.5);
    const pL = wtL + dStairL;
    const pR = wtR - dStairR;
    const pSpan = pR - pL;
    if (pSpan <= 0.02) continue;

    const arcM = pSpan * arcDeriv(diazomaOuterR, (pL + pR) * 0.5);
    const nBlk = Math.max(2, Math.round(arcM / 1.25));
    const dt = pSpan / nBlk;

    for (let bi = 0; bi < nBlk; bi++) {
      const b0 = pL + bi * dt;
      const b1 = b0 + dt;
      const dGap = metersToRad(diazomaOuterR, (b0 + b1) * 0.5, c.jointGapM * 0.5);
      // Course 0: plinth + lower ashlar
      pushCurvedStoneBlock(
        ashlarAcc, diazomaOuterR, podiumOuterR, diazomaY - 0.02, diazomaY + 0.42,
        b0 + dGap, b1 - dGap, 2, 0.012, stoneColor(wi, bi, 61, colorSeed, 0.94), true
      );
      // Course 1: upper ashlar
      pushCurvedStoneBlock(
        ashlarAcc, diazomaOuterR, podiumOuterR, diazomaY + 0.42, podiumTopY - 0.18,
        b0 + dGap, b1 - dGap, 2, 0.012, stoneColor(wi, bi, 67, colorSeed, 0.96), true
      );
      // Molded overhanging coping cornice
      pushCurvedStoneBlock(
        seatAcc, diazomaOuterR - 0.06, podiumOuterR + 0.02, podiumTopY - 0.18, podiumTopY,
        b0 + dGap, b1 - dGap, 2, 0.014, stoneColor(wi, bi, 71, colorSeed, 1.01)
      );
    }
  }

  // 7. Upper Perimeter Ambulatory walkway slabs
  {
    const span = tModeMax - tModeMin;
    const arcM = span * arcDeriv((ambInnerR + c.peribolosInnerR) * 0.5, (tModeMin + tModeMax) * 0.5);
    const nSlabs = Math.max(2, Math.round(arcM / 1.20));
    const dt = span / nSlabs;
    for (let bi = 0; bi < nSlabs; bi++) {
      const b0 = tModeMin + bi * dt;
      const b1 = b0 + dt;
      const dGap = metersToRad(c.peribolosInnerR - 0.4, (b0 + b1) * 0.5, c.jointGapM * 0.5);
      pushCurvedStoneBlock(
        seatAcc, ambInnerR, c.peribolosInnerR, ambY - 0.22, ambY,
        b0 + dGap, b1 - dGap, 1, 0.010, stoneColor(bi, 8, 83, colorSeed, 0.97), true
      );
    }
  }

  // 8. Outer Peribolos Retaining Wall + beveled coping cap stones (split cleanly at 5.230 m TH-03 rear entrance in full mode!)
  {
    const buildPeriArc = (tA: number, tB: number, segs: number, salt: number) => {
      if (tB <= tA + 0.01) return;
      appendPeribolosRibbon(
        periAcc, c.peribolosInnerR, c.peribolosOuterR, c.peribolosBaseY, c.peribolosTopY,
        tA, tB - tA, segs, [1, 1, 1]
      );
      const arcM = (tB - tA) * arcDeriv(c.peribolosOuterR, (tA + tB) * 0.5);
      const nCap = Math.max(2, Math.round(arcM / 1.32));
      const dt = (tB - tA) / nCap;
      for (let bi = 0; bi < nCap; bi++) {
        const b0 = tA + bi * dt;
        const b1 = b0 + dt;
        const dGap = metersToRad(c.peribolosOuterR, (b0 + b1) * 0.5, c.jointGapM * 0.5);
        pushCurvedStoneBlock(
          seatAcc, c.peribolosInnerR - 0.10, c.peribolosOuterR + 0.10,
          c.peribolosTopY, c.peribolosTopY + 0.25, b0 + dGap, b1 - dGap,
          1, 0.015, stoneColor(salt, bi, 97, colorSeed, 1.00)
        );
      }
    };

    if (mode === 'wedge') {
      buildPeriArc(tModeMin, tModeMax, 10, 1);
    } else {
      const halfRearGap = metersToRad(c.peribolosOuterR, 0, c.rearEntranceWidth * 0.5);
      buildPeriArc(c.thetaStart, -halfRearGap, 32, 1);
      buildPeriArc(halfRearGap, c.thetaStart + c.thetaLength, 32, 2);
      // Dressed stone jamb piers & threshold sill framing the 5.230 m rear entrance (TH-03)
      const jambRad = metersToRad(c.peribolosOuterR, 0, 0.65);
      pushCurvedStoneBlock(seatAcc, c.peribolosInnerR - 0.12, c.peribolosOuterR + 0.12, ambY - 0.1, c.peribolosTopY + 0.30, -halfRearGap - jambRad, -halfRearGap, 1, 0.015, stoneColor(5, 1, 99, colorSeed, 1.02));
      pushCurvedStoneBlock(seatAcc, c.peribolosInnerR - 0.12, c.peribolosOuterR + 0.12, ambY - 0.1, c.peribolosTopY + 0.30, halfRearGap, halfRearGap + jambRad, 1, 0.015, stoneColor(5, 2, 99, colorSeed, 1.02));
      pushCurvedStoneBlock(seatAcc, c.peribolosInnerR - 0.10, c.peribolosOuterR + 0.10, ambY - 0.35, ambY + 0.05, -halfRearGap, halfRearGap, 3, 0.012, stoneColor(5, 3, 99, colorSeed, 0.98));
    }
  }

  // 9. Flanking Stepped Coursed-Ashlar Analemma Retaining Walls (Full Mode only — enclose cavea flanks cleanly!)
  if (mode === 'full') {
    buildAnalemmaWall(ashlarAcc, seatAcc, c.thetaStart, -1, colorSeed);
    buildAnalemmaWall(ashlarAcc, seatAcc, c.thetaStart + c.thetaLength, 1, colorSeed);
  }

  // 10. Orchestra Paving (orthogonal central slabs inside 8.154 m TH-04 ring + radial outer courses + recessed euripos)
  {
    const innerR = c.orchestraInnerDia * 0.5; // 4.077 m
    const borderOuterR = innerR + 0.24;       // 4.317 m
    const orchY = 0.20;
    const borderY = 0.21;
    const euriposY = 0.04;

    if (mode === 'wedge') {
      // Wedge sector preview floor: crisp radial paving slabs + euripos + stone footbridges
      const ringDefs: Array<[number, number, number]> = [
        [0.4, innerR, 1.0],
        [borderOuterR, c.orchestraOuterR, 1.2],
      ];
      for (const [rA, rB, targetW] of ringDefs) {
        const span = tModeMax - tModeMin;
        const nS = Math.max(2, Math.round((span * arcDeriv((rA + rB) * 0.5, (tModeMin + tModeMax) * 0.5)) / targetW));
        const dt = span / nS;
        for (let bi = 0; bi < nS; bi++) {
          const b0 = tModeMin + bi * dt;
          const b1 = b0 + dt;
          const dG = metersToRad((rA + rB) * 0.5, (b0 + b1) * 0.5, c.jointGapM * 0.45);
          pushCurvedStoneBlock(seatAcc, rA + 0.005, rB - 0.005, 0.0, orchY, b0 + dG, b1 - dG, 1, 0.008, stoneColor(bi, Math.round(rA), 101, colorSeed, 1.00), true);
        }
      }
      pushCurvedStoneBlock(ashlarAcc, innerR, borderOuterR, 0.0, borderY, tModeMin, tModeMax, 8, 0.008, stoneColor(1, 1, 109, colorSeed, 0.84), true);
      pushCurvedStoneBlock(ashlarAcc, c.orchestraOuterR, c.euriposOuterR, -0.2, euriposY, tModeMin, tModeMax, 8, 0.0, stoneColor(1, 2, 109, colorSeed, 0.78), true);
    } else {
      // Solid matte stone bedding disc beneath inner TH-04 circle so zero dirt/gaps peek through seams
      const discSegs = 28;
      const bedCol = stoneColor(0, 0, 111, colorSeed, 0.85);
      const keyCol = stoneColor(0, 1, 113, colorSeed, 1.00);
      const centerR = 1.15;
      for (let i = 0; i < discSegs; i++) {
        const a0 = (i / discSegs) * Math.PI * 2;
        const a1 = ((i + 1) / discSegs) * Math.PI * 2;
        // Bedding fan at y = 0.17
        ashlarAcc.pushTri(
          [0, 0.17, 0],
          ellipsePos(innerR + 0.02, a0, 0.17),
          ellipsePos(innerR + 0.02, a1, 0.17),
          0, 0, Math.sin(a0) * 1.5, Math.cos(a0) * 1.5, Math.sin(a1) * 1.5, Math.cos(a1) * 1.5,
          bedCol, [0, 1, 0]
        );
        // Central dressed stone keystone medallion (r = 0 .. 1.15 m)
        seatAcc.pushTri(
          [0, orchY, 0],
          ellipsePos(centerR - 0.008, a0, orchY),
          ellipsePos(centerR - 0.008, a1, orchY),
          0, 0, Math.sin(a0) * 0.55, Math.cos(a0) * 0.55, Math.sin(a1) * 0.55, Math.cos(a1) * 0.55,
          keyCol, [0, 1, 0]
        );
      }
      // Two staggered concentric radial stone slab rings filling centerR -> innerR completely flush
      const innerRings: Array<[number, number, number]> = [
        [centerR, 2.60, 14],
        [2.60, innerR - 0.004, 22],
      ];
      innerRings.forEach(([rA, rB, cnt], rIdx) => {
        const dt = (Math.PI * 2) / cnt;
        const stag = rIdx % 2 === 1 ? dt * 0.5 : 0;
        for (let i = 0; i < cnt; i++) {
          const a0 = stag + i * dt;
          const a1 = a0 + dt;
          const dG = metersToRad((rA + rB) * 0.5, (a0 + a1) * 0.5, 0.005);
          pushCurvedStoneBlock(
            seatAcc, rA + 0.004, rB - 0.004, 0.0, orchY,
            a0 + dG, a1 - dG, 1, 0.008, stoneColor(rIdx + 2, i, 113, colorSeed, 1.00), true
          );
        }
      });
      // Darker matte limestone TH-04 border ring (beveled segments, full 360°)
      const ringSegs = 28;
      for (let i = 0; i < ringSegs; i++) {
        const a0 = (i / ringSegs) * Math.PI * 2;
        const a1 = ((i + 1) / ringSegs) * Math.PI * 2;
        pushCurvedStoneBlock(ashlarAcc, innerR, borderOuterR, 0.0, borderY, a0 + 0.002, a1 - 0.002, 1, 0.008, stoneColor(i, 3, 127, colorSeed, 0.84), true);
      }
      // Outer orchestra radial flagstone courses (2 concentric rings, full 360°)
      const oRings: Array<[number, number, number]> = [
        [borderOuterR + 0.01, (borderOuterR + c.orchestraOuterR) * 0.5, 32],
        [(borderOuterR + c.orchestraOuterR) * 0.5 + 0.01, c.orchestraOuterR, 40],
      ];
      oRings.forEach(([rA, rB, cnt], rIdx) => {
        const dt = (Math.PI * 2) / cnt;
        const stag = rIdx % 2 === 1 ? dt * 0.5 : 0;
        for (let i = 0; i < cnt; i++) {
          const a0 = stag + i * dt;
          const a1 = a0 + dt;
          pushCurvedStoneBlock(seatAcc, rA, rB, 0.0, orchY, a0 + 0.001, a1 - 0.001, 1, 0.008, stoneColor(rIdx, i, 131, colorSeed, 0.99), true);
        }
      });
      // Recessed stone euripos drainage gutter around seating front
      pushCurvedStoneBlock(ashlarAcc, c.orchestraOuterR, c.euriposOuterR, -0.25, euriposY, c.thetaStart, c.thetaStart + c.thetaLength, 36, 0.0, stoneColor(0, 9, 137, colorSeed, 0.78), true);
    }

    // Flush radial stone footbridge slabs crossing the euripos at each klimax stairway
    stairAngles.forEach((thetaS, si) => {
      const dT = metersToRad((c.orchestraOuterR + c.euriposOuterR) * 0.5, thetaS, c.stairWidth * 0.52);
      pushCurvedStoneBlock(seatAcc, c.orchestraOuterR - 0.02, c.euriposOuterR + 0.02, euriposY, orchY, thetaS - dT, thetaS + dT, 1, 0.009, stoneColor(si, 0, 149, colorSeed, 1.00));
    });
  }

  const seatGeo = seatAcc.toBufferGeometry();
  const ashlarGeo = ashlarAcc.toBufferGeometry();
  const peribolosGeo = periAcc.toBufferGeometry();

  return {
    seatGeo,
    ashlarGeo,
    peribolosGeo,
    dispose: () => {
      seatGeo.dispose();
      ashlarGeo.dispose();
      peribolosGeo.dispose();
    },
    stats: {
      seatBlockCount,
      stairStepCount,
      totalTriangles: seatAcc.triangleCount + ashlarAcc.triangleCount + periAcc.triangleCount,
    },
  };
}
