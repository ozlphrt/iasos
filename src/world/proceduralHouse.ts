import * as THREE from 'three';
import {
  MeshBuilder,
  clamp,
  geometryStats,
  hash01,
  hashString,
  rngFrom,
  smoothstep,
  tint,
  valueNoise3,
  vcross,
  vmad3,
  vnorm,
  vscale,
  vsub,
  type V3,
} from './proceduralKit.ts';
import { geoParamsKey, type GeoParams } from './geoParams.ts';

/**
 * Hierarchical, rule-based generator for generic Roman-period Anatolian courtyard houses
 * (confidence D, NOT attested for Iasos).
 *
 *   Level 1  primary forms   : body shell with real wall thickness, hip-less gable roof with true pitch,
 *                              rubble courtyard enclosure, optional lean-to annex / front portico.
 *   Level 2  structure       : rubble socle courses, quoins, extruded wall panels with *real* door and
 *                              window reveals (holes cut through the wall thickness), timber lintels,
 *                              stone sills, threshold, gate jambs, floor joists, rafters, barge boards.
 *   Level 3  fine detail     : individual tegulae + imbrices with per-tile height/colour/missing-tile
 *                              variation, hand-plastered wall bulge, plaster-loss rubble patches, coping
 *                              slabs, flagstone path, door planks, window bars.
 *
 * Everything is a pure function of (seed, GeoParams): deterministic, cached, rebuilt only when the
 * parameters change. A far LOD (few hundred triangles) is generated from the same layout.
 */

export const HOUSE_DIMS = {
  W: 7.4,
  D: 6.4,
  BD: 4.16,
  T: 0.55,
  hSingle: 3.3,
  hDouble: 6.25,
} as const;

const W = HOUSE_DIMS.W;
const D = HOUSE_DIMS.D;
const BD = HOUSE_DIMS.BD;
const T = HOUSE_DIMS.T;
const Z_BACK = -D / 2; // -3.2
const Z_FRONT = Z_BACK + BD; // +0.96 (courtyard side of the body)
const Z_YARD = D / 2; // +3.2
const Z_MID = (Z_BACK + Z_FRONT) / 2;

export interface HouseVariantSpec {
  kind: 'single' | 'double';
  index: number;
  annex: -1 | 0 | 1;
  portico: boolean;
}

export const HOUSE_VARIANTS: HouseVariantSpec[] = [
  { kind: 'single', index: 0, annex: 0, portico: false },
  { kind: 'single', index: 1, annex: 0, portico: false },
  { kind: 'single', index: 2, annex: -1, portico: false },
  { kind: 'single', index: 3, annex: 1, portico: false },
  { kind: 'single', index: 4, annex: 0, portico: true },
  { kind: 'double', index: 0, annex: 0, portico: false },
  { kind: 'double', index: 1, annex: 1, portico: false },
];

export function pickHouseVariant(h: {
  id: string;
  twoStorey: boolean;
  hasAnnex: boolean;
  annexOffsetSign: 1 | -1;
}): number {
  const r = (hashString(h.id) % 10007) / 10007;
  if (h.twoStorey) return r < 0.5 ? 5 : 6;
  if (h.hasAnnex) return h.annexOffsetSign > 0 ? 3 : 2;
  return r < 0.4 ? 0 : r < 0.75 ? 1 : 4;
}

/** R9: 100% of domestic houses show warm oil-lamp interior glow during dusk/dawn/full_moon. */
export function isHouseOccupied(_h: { id: string }): boolean {
  return true;
}

// Linear-space tint multipliers (materials carry the base hue/texture)
const C_RUBBLE: V3 = [0.62, 0.57, 0.5];
const C_DRESSED: V3 = [1.0, 0.97, 0.9];
const C_TIMBER: V3 = [0.84, 0.74, 0.64];
const C_TIMBER_DARK: V3 = [0.55, 0.47, 0.4];
const C_PLASTER: V3 = [1, 0.985, 0.95];
const C_DARK: V3 = [0.16, 0.125, 0.095];

interface Opening {
  lx0: number;
  y0: number;
  lx1: number;
  y1: number;
  door: boolean;
}

interface FaceFrame {
  name: 'front' | 'back' | 'right' | 'left';
  O: V3;
  U: V3;
  N: V3;
  width: number;
  gable: boolean;
  openings: Opening[];
}

interface HouseCtx {
  spec: HouseVariantSpec;
  params: GeoParams;
  irr: number;
  det: number;
  H: number;
  hs: number;
  pitch: number;
  tanP: number;
  rise: number;
  eaveO: number;
  verge: number;
  courtH: number;
  gateX: number;
  gateW: number;
  doorX: number; // world x of door centre
  faces: FaceFrame[];
  seed: number;
}

interface Builders {
  stone: MeshBuilder;
  plaster: MeshBuilder;
  timber: MeshBuilder;
  recess: MeshBuilder;
  roof: MeshBuilder;
}

export interface HouseVariantGeometry {
  near: {
    stone: THREE.BufferGeometry;
    plaster: THREE.BufferGeometry;
    timber: THREE.BufferGeometry;
    recess: THREE.BufferGeometry;
    roof: THREE.BufferGeometry;
    spill: THREE.BufferGeometry;
  };
  far: { body: THREE.BufferGeometry; roof: THREE.BufferGeometry; litWindows: THREE.BufferGeometry };
  stats: { nearTris: number; farTris: number };
}

const FRAME_Y: V3 = [0, 1, 0];

function frameAt(f: FaceFrame, lx: number, y: number, d: number): V3 {
  return [
    f.O[0] + f.U[0] * lx + f.N[0] * d,
    f.O[1] + y,
    f.O[2] + f.U[2] * lx + f.N[2] * d,
  ];
}

/** Axis-aligned box from min/max ranges. */
function rangeBox(
  b: MeshBuilder,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
  rng: () => number,
  jitter: number,
  skip = ''
): void {
  b.obox(
    [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2],
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
    Math.abs(x1 - x0) / 2,
    Math.abs(y1 - y0) / 2,
    Math.abs(z1 - z0) / 2,
    { rng, jitter, skip }
  );
}

/** Oriented box in a face frame: lx along U, y up, d along outward normal N. */
function frameBox(
  b: MeshBuilder,
  f: FaceFrame,
  lx: number,
  y: number,
  d: number,
  hx: number,
  hy: number,
  hd: number,
  rng: () => number,
  jitter = 0,
  skip = ''
): void {
  b.obox(frameAt(f, lx, y, d), f.U, FRAME_Y, f.N, hx, hy, hd, { rng, jitter, skip });
}

function makeCtx(spec: HouseVariantSpec, params: GeoParams, seed: number): HouseCtx {
  const key = (spec.kind === 'single' ? 1 : 2) * 100 + spec.index;
  const rng = rngFrom(Math.imul(seed | 0, 2654435761) ^ (key * 7919));
  const irr = params.irregularity;
  const det = params.detail;
  const single = spec.kind === 'single';
  const H = single ? HOUSE_DIMS.hSingle : HOUSE_DIMS.hDouble;
  const hs = (single ? 0.55 : 0.75) + (rng() - 0.5) * 0.12 * irr;
  const pitch = ((17 + rng() * 7) * Math.PI) / 180;
  const tanP = Math.tan(pitch);
  const rise = (BD / 2) * tanP;
  const eaveO = 0.36 + rng() * 0.14;
  const verge = 0.16 + rng() * 0.06;
  const courtH = (single ? 1.95 : 2.25) + rng() * 0.25;
  const gateW = 1.25 + rng() * 0.3;
  const gateX = (rng() - 0.5) * 2.4;
  const doorX = (rng() - 0.5) * 2.4;
  const Wp = W - 2 * T;

  const front: Opening[] = [];
  const doorW = 0.95 + rng() * 0.18;
  const dLx = Wp / 2 + doorX;
  front.push({ lx0: dLx - doorW / 2, y0: 0.14, lx1: dLx + doorW / 2, y1: 1.98 + rng() * 0.1, door: true });
  const winCandidates = [-2.3 + (rng() - 0.5) * 0.5, 2.3 + (rng() - 0.5) * 0.5];
  for (const wx of winCandidates) {
    if (Math.abs(wx - doorX) < 1.25) continue;
    const ww = 0.4 + rng() * 0.16;
    const wh = 0.5 + rng() * 0.13;
    const yc = single ? 2.1 + (rng() - 0.5) * 0.2 : 1.2;
    const ws = single ? 1 : 0.8;
    front.push({
      lx0: Wp / 2 + wx - (ww * ws) / 2,
      y0: yc - wh / 2,
      lx1: Wp / 2 + wx + (ww * ws) / 2,
      y1: yc + wh / 2,
      door: false,
    });
  }
  if (!single) {
    for (const wx of [-2.4, 0, 2.4]) {
      if (rng() < 0.15) continue;
      const ww = 0.5 + rng() * 0.12;
      const wh = 0.75 + rng() * 0.15;
      const yc = 4.55 + (rng() - 0.5) * 0.15;
      front.push({ lx0: Wp / 2 + wx - ww / 2, y0: yc - wh / 2, lx1: Wp / 2 + wx + ww / 2, y1: yc + wh / 2, door: false });
    }
  }
  const back: Opening[] = [];
  {
    const ww = 0.34 + rng() * 0.1;
    const wh = 0.42 + rng() * 0.1;
    const yc = single ? 2.25 : 4.5;
    const bx = (rng() - 0.5) * 3.4;
    back.push({ lx0: Wp / 2 + bx - ww / 2, y0: yc - wh / 2, lx1: Wp / 2 + bx + ww / 2, y1: yc + wh / 2, door: false });
  }
  const sideRight: Opening[] = [];
  const sideLeft: Opening[] = [];
  if (rng() < 0.65) {
    const ww = 0.38 + rng() * 0.08;
    const wh = 0.46 + rng() * 0.1;
    const yc = single ? 2.15 : 4.5;
    const cxSide = BD / 2 + (rng() - 0.5) * 0.8;
    (rng() < 0.5 ? sideRight : sideLeft).push({
      lx0: cxSide - ww / 2,
      y0: yc - wh / 2,
      lx1: cxSide + ww / 2,
      y1: yc + wh / 2,
      door: false,
    });
  }

  const faces: FaceFrame[] = [
    { name: 'front', O: [-W / 2 + T, 0, Z_FRONT], U: [1, 0, 0], N: [0, 0, 1], width: Wp, gable: false, openings: front },
    { name: 'back', O: [W / 2 - T, 0, Z_BACK], U: [-1, 0, 0], N: [0, 0, -1], width: Wp, gable: false, openings: back },
    { name: 'right', O: [W / 2, 0, Z_FRONT], U: [0, 0, -1], N: [1, 0, 0], width: BD, gable: true, openings: sideRight },
    { name: 'left', O: [-W / 2, 0, Z_BACK], U: [0, 0, 1], N: [-1, 0, 0], width: BD, gable: true, openings: sideLeft },
  ];

  return { spec, params, irr, det, H, hs, pitch, tanP, rise, eaveO, verge, courtH, gateX, gateW, doorX, faces, seed: seed ^ key };
}

/** Subdividing, displacing insertion of an extruded panel so plaster gets hand-made bulge & stains. */
function addPlasterPanel(
  b: MeshBuilder,
  ctx: HouseCtx,
  f: FaceFrame,
  holes: Opening[]
): void {
  const H = ctx.H;
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(f.width, 0);
  shape.lineTo(f.width, H);
  if (f.gable) shape.lineTo(f.width / 2, H + ctx.rise);
  shape.lineTo(0, H);
  shape.lineTo(0, 0);
  for (const h of holes) {
    const p = new THREE.Path();
    p.moveTo(h.lx0, h.y0);
    p.lineTo(h.lx1, h.y0);
    p.lineTo(h.lx1, h.y1);
    p.lineTo(h.lx0, h.y1);
    p.lineTo(h.lx0, h.y0);
    shape.holes.push(p);
  }
  const geo = new THREE.ExtrudeGeometry(shape, { depth: T, bevelEnabled: false, curveSegments: 1 });
  const origin: V3 = [f.O[0] - f.N[0] * T, 0, f.O[2] - f.N[2] * T];
  const m = new THREE.Matrix4().makeBasis(
    new THREE.Vector3(...f.U),
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(...f.N)
  );
  m.setPosition(origin[0], origin[1], origin[2]);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const idx = geo.index;
  const count = idx ? idx.count : pos.count;
  const v = new THREE.Vector3();
  const get = (k: number): V3 => {
    const i = idx ? idx.getX(k) : k;
    v.fromBufferAttribute(pos, i).applyMatrix4(m);
    return [v.x, v.y, v.z];
  };
  const seed = ctx.seed & 0xffff;
  const amp = 0.016 * ctx.irr;
  const displace = (p: V3): V3 => {
    const n = valueNoise3(p[0] * 0.7, p[1] * 0.55, p[2] * 0.7, seed) - 0.5;
    // purely positional displacement keeps opening reveals watertight
    const k = n * 2 * amp;
    return [p[0] + f.N[0] * k, p[1], p[2] + f.N[2] * k];
  };
  b.colorFn = (p: V3) => {
    const dirt = 1 - smoothstep(0.0, 0.95, p[1]);
    const stain = valueNoise3(p[0] * 0.9 + 3.1, p[1] * 0.6, p[2] * 0.9 - 1.7, seed + 9);
    const patch = valueNoise3(p[0] * 0.25, p[1] * 0.2, p[2] * 0.25, seed + 31);
    const k = 0.9 + stain * 0.14 + patch * 0.1 - dirt * 0.26;
    return [C_PLASTER[0] * k, C_PLASTER[1] * k * (1 - dirt * 0.03), C_PLASTER[2] * k * (1 - dirt * 0.1)];
  };
  const maxEdge = 0.95 / clamp(ctx.det, 0.6, 1.6);
  const emit = (a: V3, c: V3, d: V3, depth: number): void => {
    const e0 = Math.hypot(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    const e1 = Math.hypot(d[0] - c[0], d[1] - c[1], d[2] - c[2]);
    const e2 = Math.hypot(a[0] - d[0], a[1] - d[1], a[2] - d[2]);
    const longest = Math.max(e0, e1, e2);
    if (longest > maxEdge && depth < 7) {
      // bisect the longest edge (conforming because the rule depends only on edge length)
      if (longest === e0) {
        const m: V3 = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2];
        emit(a, m, d, depth + 1);
        emit(m, c, d, depth + 1);
      } else if (longest === e1) {
        const m: V3 = [(c[0] + d[0]) / 2, (c[1] + d[1]) / 2, (c[2] + d[2]) / 2];
        emit(a, c, m, depth + 1);
        emit(a, m, d, depth + 1);
      } else {
        const m: V3 = [(d[0] + a[0]) / 2, (d[1] + a[1]) / 2, (d[2] + a[2]) / 2];
        emit(a, c, m, depth + 1);
        emit(m, c, d, depth + 1);
      }
      return;
    }
    b.tri(displace(a), displace(c), displace(d));
  };
  for (let k = 0; k < count; k += 3) emit(get(k), get(k + 1), get(k + 2), 0);
  b.colorFn = null;
  geo.dispose();
}

function rubbleBlockTint(rng: () => number): V3 {
  const base = tint(C_RUBBLE, rng, 0.22, 0.09);
  return base;
}

/** Courses of jittered rubble/ashlar facing blocks along a straight run. */
function courseRun(
  b: MeshBuilder,
  ctx: HouseCtx,
  rng: () => number,
  a: V3,
  c: V3,
  outward: V3,
  height: number,
  thick: number,
  protrude: number,
  skipRanges: Array<[number, number]>,
  dressed = false
): void {
  const run = vsub(c, a);
  const len = Math.hypot(run[0], run[1], run[2]);
  const u = vnorm(run);
  const detail = clamp(ctx.det, 0.6, 1.6);
  let y = 0;
  while (y < height - 0.05) {
    const ch = Math.min(height - y, (0.17 + rng() * 0.13) / (dressed ? 1 : Math.sqrt(detail)));
    let s = -rng() * 0.5;
    while (s < len) {
      const bl = (0.3 + rng() * 0.55) / detail;
      const s0 = Math.max(0, s);
      const s1 = Math.min(len, s + bl);
      s += bl;
      if (s1 - s0 < 0.12) continue;
      let blocked = false;
      for (const [r0, r1] of skipRanges) if (s1 > r0 && s0 < r1) blocked = true;
      if (blocked) continue;
      const sc = (s0 + s1) / 2;
      const base = vmad3(a, u, sc, FRAME_Y, y + ch / 2, outward, protrude - thick / 2);
      b.setColor(...(dressed ? tint(C_DRESSED, rng, 0.07, 0.04) : rubbleBlockTint(rng)));
      b.obox(base, u, FRAME_Y, outward, (s1 - s0) / 2 - 0.004, ch / 2 - 0.004, thick / 2, {
        rng,
        jitter: 0.012 * ctx.irr,
        skip: '-y-z',
      });
    }
    y += ch;
  }
}

function rubbleWall(
  b: MeshBuilder,
  ctx: HouseCtx,
  rng: () => number,
  p0: V3,
  p1: V3,
  thick: number,
  height: number
): void {
  const run = vsub(p1, p0);
  const len = Math.hypot(run[0], run[1], run[2]);
  if (len < 0.05) return;
  const u = vnorm(run);
  const nrm: V3 = [-u[2], 0, u[0]];
  const detail = clamp(ctx.det, 0.6, 1.6);
  let y = 0;
  const top = height - 0.1;
  while (y < top - 0.04) {
    const ch = Math.min(top - y, (0.17 + rng() * 0.14) / Math.sqrt(detail));
    let s = -rng() * 0.4;
    while (s < len) {
      const bl = (0.28 + rng() * 0.6) / detail;
      const s0 = Math.max(0, s);
      const s1 = Math.min(len, s + bl);
      s += bl;
      if (s1 - s0 < 0.1) continue;
      const sc = (s0 + s1) / 2;
      const wob = (rng() - 0.5) * 0.05 * ctx.irr;
      const c = vmad3(p0, u, sc, FRAME_Y, y + ch / 2, nrm, wob);
      b.setColor(...rubbleBlockTint(rng));
      b.obox(c, u, FRAME_Y, nrm, (s1 - s0) / 2 - 0.004, ch / 2 - 0.004, thick / 2 + (rng() - 0.5) * 0.03, {
        rng,
        jitter: 0.014 * ctx.irr,
        skip: '-y',
      });
    }
    y += ch;
  }
  // Irregular coping slabs
  let s = -0.1;
  while (s < len) {
    const bl = 0.5 + rng() * 0.6;
    const s0 = Math.max(0, s);
    const s1 = Math.min(len, s + bl);
    s += bl;
    if (s1 - s0 < 0.15) continue;
    const sc = (s0 + s1) / 2;
    const th = 0.08 + rng() * 0.06;
    const c = vmad3(p0, u, sc, FRAME_Y, top + th / 2, nrm, 0);
    b.setColor(...tint(C_DRESSED, rng, 0.1, 0.05));
    b.obox(c, u, FRAME_Y, nrm, (s1 - s0) / 2 - 0.006, th / 2, thick / 2 + 0.06, {
      rng,
      jitter: 0.012 * ctx.irr,
      skip: '-y',
    });
  }
}

function addQuoins(sb: MeshBuilder, ctx: HouseCtx, rng: () => number): void {
  const corners: Array<[number, number, number, number]> = [
    [W / 2, Z_FRONT, 1, 1],
    [-W / 2, Z_FRONT, -1, 1],
    [W / 2, Z_BACK, 1, -1],
    [-W / 2, Z_BACK, -1, -1],
  ];
  for (const [cx, cz, sx, sz] of corners) {
    let y = ctx.hs;
    let i = (cx > 0 ? 1 : 0) + (cz > 0 ? 1 : 0);
    while (y < ctx.H - 0.1) {
      const qh = Math.min(ctx.H - 0.05 - y, 0.3 + rng() * 0.12);
      const long = 0.55 + rng() * 0.18;
      const short = 0.28 + rng() * 0.1;
      const faceLong = i % 2 === 0;
      sb.setColor(...tint(C_DRESSED, rng, 0.1, 0.05));
      const px = 0.035 * (0.6 + rng() * 0.8);
      const j = 0.007 * ctx.irr;
      if (faceLong) {
        rangeBox(sb, cx + sx * px, cx - sx * long, y, y + qh - 0.006, cz + sz * px, cz - sz * 0.28, rng, j, '-y');
        sb.setColor(...tint(C_DRESSED, rng, 0.1, 0.05));
        rangeBox(sb, cx + sx * px, cx - sx * 0.28, y, y + qh - 0.006, cz - sz * 0.28, cz - sz * (0.28 + short), rng, j, '-y');
      } else {
        rangeBox(sb, cx + sx * px, cx - sx * 0.28, y, y + qh - 0.006, cz + sz * px, cz - sz * long, rng, j, '-y');
        sb.setColor(...tint(C_DRESSED, rng, 0.1, 0.05));
        rangeBox(sb, cx - sx * 0.28, cx - sx * (0.28 + short), y, y + qh - 0.006, cz + sz * px, cz - sz * 0.28, rng, j, '-y');
      }
      y += qh;
      i++;
    }
  }
}

function addOpeningFurniture(B: Builders, ctx: HouseCtx, f: FaceFrame, o: Opening, rng: () => number): void {
  const w = o.lx1 - o.lx0;
  const h = o.y1 - o.y0;
  const xc = (o.lx0 + o.lx1) / 2;
  const yc = (o.y0 + o.y1) / 2;
  // R10: Lightweight enclosed warm-umber interior room alcove shell (real 3D depth visible in daylight!)
  const alcDepth = o.door ? 0.85 : 0.48;
  const backD = -T - alcDepth;
  const interiorShade: V3 = [0.40, 0.34, 0.28];
  const floorShade: V3 = [0.34, 0.29, 0.23];
  const ceilingShade: V3 = [0.28, 0.24, 0.19];
  const nIn = f.N;
  const uNeg: V3 = [-f.U[0], 0, -f.U[2]];
  // Back wall facing outward
  B.plaster.setColor(...interiorShade);
  B.plaster.quad(frameAt(f, o.lx0, o.y0, backD), frameAt(f, o.lx1, o.y0, backD), frameAt(f, o.lx1, o.y1, backD), frameAt(f, o.lx0, o.y1, backD), nIn);
  // Left & right reveals inside opening + alcove
  B.plaster.quad(frameAt(f, o.lx0, o.y0, -0.02), frameAt(f, o.lx0, o.y0, backD), frameAt(f, o.lx0, o.y1, backD), frameAt(f, o.lx0, o.y1, -0.02), f.U);
  B.plaster.quad(frameAt(f, o.lx1, o.y0, backD), frameAt(f, o.lx1, o.y0, -0.02), frameAt(f, o.lx1, o.y1, -0.02), frameAt(f, o.lx1, o.y1, backD), uNeg);
  // Floor & ceiling inside alcove
  B.plaster.setColor(...floorShade);
  B.plaster.quad(frameAt(f, o.lx0, o.y0, backD), frameAt(f, o.lx1, o.y0, backD), frameAt(f, o.lx1, o.y0, -0.02), frameAt(f, o.lx0, o.y0, -0.02), FRAME_Y);
  B.plaster.setColor(...ceilingShade);
  B.plaster.quad(frameAt(f, o.lx0, o.y1, -0.02), frameAt(f, o.lx1, o.y1, -0.02), frameAt(f, o.lx1, o.y1, backD), frameAt(f, o.lx0, o.y1, backD), [0, -1, 0]);
  // Nighttime oil-lamp glow backing pushed deep inside alcove (discarded in daylight by houseLitRecess shader)
  B.recess.setColor(...C_DARK);
  B.recess.quad(
    frameAt(f, o.lx0, o.y0, backD + 0.04),
    frameAt(f, o.lx1, o.y0, backD + 0.04),
    frameAt(f, o.lx1, o.y1, backD + 0.04),
    frameAt(f, o.lx0, o.y1, backD + 0.04),
    f.N
  );
  if (o.door) {
    // R10: Angle door slightly ajar (~28°) inward on half the variants so recessed room depth reads immediately
    const isAjar = ctx.spec.index % 2 === 0;
    const planks = 4;
    const pw = (w - 0.06) / planks;
    for (let i = 0; i < planks; i++) {
      const ph = h - 0.04 - rng() * 0.04 * ctx.irr;
      const frac = (i + 0.5) / planks;
      const doorShiftD = isAjar ? -0.22 - frac * w * 0.44 : -0.22;
      const doorLx = isAjar ? o.lx0 + 0.03 + frac * (w - 0.06) * 0.88 : o.lx0 + 0.03 + pw * (i + 0.5);
      B.timber.setColor(...tint(C_TIMBER, rng, 0.14, 0.05));
      frameBox(B.timber, f, doorLx, o.y0 + ph / 2 + 0.01, doorShiftD, pw / 2 - 0.004, ph / 2, 0.035, rng, 0.003 * ctx.irr);
    }
    if (!isAjar) {
      for (const by of [o.y0 + 0.35, o.y1 - 0.4]) {
        B.timber.setColor(...tint(C_TIMBER_DARK, rng, 0.1));
        frameBox(B.timber, f, xc, by, -0.17, w / 2 - 0.05, 0.05, 0.02, rng, 0.002);
      }
    }
    // timber jamb posts
    for (const sx of [-1, 1]) {
      B.timber.setColor(...tint(C_TIMBER, rng, 0.12, 0.05));
      frameBox(B.timber, f, sx < 0 ? o.lx0 - 0.07 : o.lx1 + 0.07, yc + 0.06, 0.02, 0.07, h / 2 + 0.12, 0.09, rng, 0.004 * ctx.irr);
    }
    // heavy lintel
    B.timber.setColor(...tint(C_TIMBER_DARK, rng, 0.1));
    frameBox(B.timber, f, xc, o.y1 + 0.17, 0.0, w / 2 + 0.38, 0.13, 0.16, rng, 0.006 * ctx.irr);
    // stone threshold
    B.stone.setColor(...tint(C_DRESSED, rng, 0.08, 0.04));
    frameBox(B.stone, f, xc, 0.06, 0.16 - T / 2, w / 2 + 0.25, 0.075, T / 2 + 0.16, rng, 0.005 * ctx.irr, '-y');
    // worn step
    B.stone.setColor(...tint(C_DRESSED, rng, 0.1, 0.05));
    frameBox(B.stone, f, xc + (rng() - 0.5) * 0.1, 0.03, 0.42, w / 2 + 0.1, 0.035, 0.12, rng, 0.006 * ctx.irr, '-y');
  } else {
    // stone sill + timber lintel + vertical bars
    B.stone.setColor(...tint(C_DRESSED, rng, 0.08, 0.04));
    frameBox(B.stone, f, xc, o.y0 - 0.035, 0.03, w / 2 + 0.12, 0.04, 0.13, rng, 0.004 * ctx.irr, '-y');
    B.timber.setColor(...tint(C_TIMBER_DARK, rng, 0.1));
    frameBox(B.timber, f, xc, o.y1 + 0.07, 0.0, w / 2 + 0.15, 0.075, 0.12, rng, 0.004 * ctx.irr);
    const bars = Math.max(2, Math.round(w / 0.14));
    for (let i = 1; i < bars; i++) {
      B.timber.setColor(...tint(C_TIMBER, rng, 0.08));
      frameBox(B.timber, f, o.lx0 + (w * i) / bars, yc, -0.14, 0.016, h / 2, 0.016, rng, 0.002);
    }
    // R10: Hinged exterior shutters folded open flanking the window reveal (real visible opening!)
    B.timber.setColor(...tint(C_TIMBER, rng, 0.10));
    frameBox(B.timber, f, o.lx0 - w * 0.20, yc, 0.04, w * 0.16, h * 0.46, 0.024, rng, 0.003);
    frameBox(B.timber, f, o.lx1 + w * 0.20, yc, 0.04, w * 0.16, h * 0.46, 0.024, rng, 0.003);
  }
}

function overlapsOpening(f: FaceFrame, x0: number, x1: number, y0: number, y1: number): boolean {
  for (const o of f.openings) {
    if (x1 > o.lx0 - 0.45 && x0 < o.lx1 + 0.45 && y1 > o.y0 - 0.45 && y0 < o.y1 + 0.45) return true;
  }
  return false;
}

/** Plaster-loss patches: courses of rubble showing through where the render has fallen away. */
function addPlasterLoss(B: Builders, ctx: HouseCtx, rng: () => number): void {
  const count = 2 + (rng() < 0.55 ? 1 : 0) + (rng() < 0.3 ? 1 : 0);
  for (let n = 0; n < count; n++) {
    const f = ctx.faces[Math.floor(rng() * ctx.faces.length)];
    const hw = 0.35 + rng() * 0.45;
    const hh = 0.3 + rng() * 0.4;
    const xc = hw + 0.15 + rng() * Math.max(0.1, f.width - 2 * hw - 0.3);
    const yc = ctx.hs + hh * 0.7 + rng() * 0.7;
    if (overlapsOpening(f, xc - hw, xc + hw, yc - hh, yc + hh)) continue;
    let y = yc - hh;
    while (y < yc + hh) {
      const rh = 0.14 + rng() * 0.1;
      let x = xc - hw;
      while (x < xc + hw) {
        const bl = 0.18 + rng() * 0.22;
        const cx = x + bl / 2;
        const cy = y + rh / 2;
        const e = ((cx - xc) / hw) ** 2 + ((cy - yc) / hh) ** 2;
        x += bl;
        if (e > 0.85 + (rng() - 0.5) * 0.4) continue;
        B.stone.setColor(...rubbleBlockTint(rng));
        const pro = 0.025 + rng() * 0.03;
        frameBox(B.stone, f, cx, cy, pro - 0.07, bl / 2 - 0.006, rh / 2 - 0.006, 0.07, rng, 0.01 * ctx.irr, '-y-z');
      }
      y += rh;
    }
  }
}

interface TileOpts {
  seedKey: number;
}

/** Real tegula/imbrex tiling of a rectangular roof plane. */
function tileSlope(
  rb: MeshBuilder,
  tb: MeshBuilder,
  ctx: HouseCtx,
  O: V3,
  u: V3,
  v: V3,
  width: number,
  length: number,
  opt: TileOpts
): void {
  const n = vnorm(vcross(u, v));
  const detail = clamp(ctx.det, 0.6, 1.6);
  const ncol = Math.max(4, Math.round(width / (0.3 / detail)));
  const cw = width / ncol;
  const nrow = Math.max(2, Math.round(length / (0.52 / Math.sqrt(detail))));
  const rl = length / nrow;
  const r = rngFrom(opt.seedKey);
  const P = (s: number, uo: number, lift: number): V3 => vmad3(O, v, s, u, uo, n, lift);
  const irr = ctx.irr;
  const prevHigh = new Array<number>(ncol).fill(-0.03);
  const base = opt.seedKey & 0xfff;
  // Gentle low-frequency rafter-bay sag so roof planes breathe organically instead of reading laser-flat
  const sag = (s: number, uo: number): number =>
    (Math.sin((uo / Math.max(0.5, width)) * Math.PI * Math.max(2, Math.round(width / 2.2)) + (base % 17)) * 0.014 +
      (valueNoise3(s * 0.45, uo * 0.42, 0.7, base + 91) - 0.5) * 0.028) *
    irr;
  // Authentic weathered Aegean terracotta variation (zero dark soot mud blotches)
  const tileTint = (row: number, col: number, imbrex: boolean): V3 => {
    const patch = valueNoise3(row * 0.62, col * 0.31, 1.5, base);
    const bleach = valueNoise3(row * 0.48 + 9, col * 0.27, 4.5, base + 7);
    let c: V3 = tint([1, 1, 1], r, 0.14, 0.08);
    // Occasional slightly warmer replacement tile or sun-bleached dusty tile
    const pick = r();
    if (pick < 0.07) c = [c[0] * 1.12, c[1] * 0.96, c[2] * 0.88];
    else if (pick > 0.93) c = [c[0] * 1.07, c[1] * 1.06, c[2] * 1.02];
    const dustK = smoothstep(0.52, 0.92, patch);
    c = [c[0] * (1 - 0.12 * dustK), c[1] * (1 - 0.13 * dustK), c[2] * (1 - 0.11 * dustK)];
    if (bleach > 0.78) c = [c[0] * 0.97, c[1] * 1.02, c[2] * 0.90];
    const k = imbrex ? 1.05 : 0.97;
    return [c[0] * k, c[1] * k, c[2] * k];
  };

  for (let row = 0; row < nrow; row++) {
    const s0Base = row * rl;
    const s1Base = (row + 1) * rl;
    for (let col = 0; col < ncol; col++) {
      // Independent per-tile down-slope slip, lateral edge jitter, yaw skew & 4-corner clay warp
      const slipped = r() < 0.045 * irr ? 0.045 * irr : 0;
      const dSlip = (r() - 0.5) * 0.048 * irr - slipped;
      const s0 = s0Base + dSlip;
      const s1 = s1Base + dSlip + (r() - 0.5) * 0.018 * irr;
      const yaw = (r() - 0.5) * 0.028 * irr;
      const lat = (r() - 0.5) * 0.020 * irr;
      const u0b = col * cw + 0.004 + lat;
      const u1b = (col + 1) * cw - 0.004 + lat + (r() - 0.5) * 0.010 * irr;
      const u0t = u0b + yaw;
      const u1t = u1b + yaw;
      const j = r() * 0.016 * irr;
      const tiltL = (r() - 0.5) * 0.020 * irr;
      const tiltR = (r() - 0.5) * 0.020 * irr;
      const warp = (r() - 0.5) * 0.014 * irr;
      const midU = (u0b + u1b) * 0.5;
      const sOffL = sag(s0, midU);
      const sOffH = sag(s1, midU);
      const lBL = 0.030 + j + tiltL + sOffL;
      const lBR = 0.030 + j + tiltR + sOffL;
      const lTR = 0.004 + j * 0.55 - tiltL * 0.5 + warp + sOffH;
      const lTL = 0.004 + j * 0.55 - tiltR * 0.5 - warp + sOffH;

      rb.setColor(...tileTint(row, col, false));
      rb.quad(P(s0, u0b, lBL), P(s0, u1b, lBR), P(s1, u1t, lTR), P(s1, u0t, lTL), n);
      // visible riser (tile thickness) at the lower edge
      const below = row === 0 ? -0.03 + sOffL : prevHigh[col];
      rb.setColor(...tileTint(row, col, false).map((x) => x * 0.84) as V3);
      rb.quad(P(s0, u0b, below), P(s0, u1b, below), P(s0, u1b, lBR), P(s0, u0b, lBL), [-v[0], -v[1], -v[2]]);
      prevHigh[col] = (lTL + lTR) * 0.5;
    }
    // imbrex half-round covers with wavy lateral alignment, yaw skew, slip, roll & size variation
    for (let c = 0; c <= ncol; c++) {
      const missing = c > 0 && c < ncol && r() < 0.035 * irr;
      if (missing) continue;
      const bigSlip = r() < 0.08 * irr ? 0.075 * irr : 0;
      const slipS = (r() - 0.35) * 0.074 * irr + bigSlip;
      const chipped = r() < 0.05 * irr ? 0.065 * irr : 0;
      const ucBot = c * cw + (r() - 0.5) * 0.036 * irr;
      const ucTop = ucBot + (r() - 0.5) * 0.048 * irr;
      const hw = (0.054 + (r() - 0.5) * 0.012 * irr);
      const hh = 0.054 * (0.85 + r() * 0.31);
      const roll = (r() - 0.5) * 0.022 * irr;
      const sa = s0Base + 0.004 - slipS;
      const sb = s1Base + 0.035 - slipS - chipped;
      const sOffA = sag(sa, ucBot);
      const sOffB = sag(sb, ucTop);
      const lb = 0.018 + (row === 0 ? 0.006 : 0) + (r() - 0.5) * 0.012 * irr + sOffA;
      const lbTop = 0.006 + (r() - 0.5) * 0.012 * irr + sOffB;
      const L0 = P(sa, ucBot - hw, lb - roll);
      const L1 = P(sa, ucBot - hw * 0.62, lb + hh - roll * 0.4);
      const R1 = P(sa, ucBot + hw * 0.62, lb + hh + roll * 0.4);
      const R0 = P(sa, ucBot + hw, lb + roll);
      const L0b = P(sb, ucTop - hw * 0.88, lbTop - roll);
      const L1b = P(sb, ucTop - hw * 0.54, lbTop + hh - roll * 0.4);
      const R1b = P(sb, ucTop + hw * 0.54, lbTop + hh + roll * 0.4);
      const R0b = P(sb, ucTop + hw * 0.88, lbTop + roll);
      rb.setColor(...tileTint(row, c, true));
      rb.quad(L0, L0b, L1b, L1, [-u[0] + n[0], -u[1] + n[1], -u[2] + n[2]]);
      rb.quad(L1, L1b, R1b, R1, n);
      rb.quad(R0, R1, R1b, R0b, [u[0] + n[0], u[1] + n[1], u[2] + n[2]]);
      rb.quad(L0, L1, R1, R0, [-v[0], -v[1], -v[2]]);
    }
  }
  // timber deck underside (visible from beneath the eaves)
  tb.setColor(...C_TIMBER_DARK);
  tb.quad(P(0, 0, -0.07), P(0, width, -0.07), P(length, width, -0.07), P(length, 0, -0.07), [-n[0], -n[1], -n[2]]);
}

function addGableRoof(B: Builders, ctx: HouseCtx, rng: () => number): void {
  const Wr = W + 2 * ctx.verge;
  const cosP = Math.cos(ctx.pitch);
  const sinP = Math.sin(ctx.pitch);
  const L = (BD / 2 + ctx.eaveO) / cosP;
  const yE = ctx.H - ctx.eaveO * ctx.tanP;
  const slopes: Array<{ E: V3; u: V3; v: V3; name: string }> = [
    { E: [-Wr / 2, yE, Z_MID + BD / 2 + ctx.eaveO], u: [1, 0, 0], v: [0, sinP, -cosP], name: 'f' },
    { E: [Wr / 2, yE, Z_MID - BD / 2 - ctx.eaveO], u: [-1, 0, 0], v: [0, sinP, cosP], name: 'b' },
  ];
  let si = 0;
  for (const s of slopes) {
    const n = vnorm(vcross(s.u, s.v));
    tileSlope(B.roof, B.timber, ctx, s.E, s.u, s.v, Wr, L, { seedKey: (ctx.seed ^ (si * 7717)) >>> 0 });
    // rafter tails visible beneath the eave
    const eaveLen = ctx.eaveO / cosP;
    let x = 0.18;
    while (x < Wr - 0.1) {
      const len = eaveLen + 0.06 + (rng() - 0.5) * 0.1 * ctx.irr;
      B.timber.setColor(...tint(C_TIMBER, rng, 0.14, 0.05));
      B.timber.obox(
        vmad3(s.E, s.u, x, s.v, len / 2 - 0.02, n, -0.1),
        s.u,
        n,
        s.v,
        0.042,
        0.056,
        len / 2,
        { rng, jitter: 0.004 * ctx.irr }
      );
      x += 0.5 + (rng() - 0.5) * 0.06 * ctx.irr;
    }
    // fascia board along the drip edge
    B.timber.setColor(...tint(C_TIMBER_DARK, rng, 0.1));
    B.timber.obox(vmad3(s.E, s.u, Wr / 2, s.v, 0.02, n, -0.03), s.u, n, s.v, Wr / 2, 0.06, 0.022, { rng, jitter: 0.003 * ctx.irr });
    // barge boards on both rakes
    for (const ux of [0.0, Wr]) {
      B.timber.setColor(...tint(C_TIMBER_DARK, rng, 0.1));
      B.timber.obox(vmad3(s.E, s.u, ux, s.v, L / 2, n, -0.02), s.u, n, s.v, 0.03, 0.075, L / 2, { rng, jitter: 0.004 * ctx.irr });
    }
    si++;
  }
  // ridge cap tiles with natural hand-laid length, height, lateral & angular wobble
  const yR = ctx.H + (BD / 2) * ctx.tanP;
  let x = -Wr / 2 + 0.2;
  while (x < Wr / 2 - 0.1) {
    const len = 0.34 + rng() * 0.16;
    const latOff = (rng() - 0.5) * 0.034 * ctx.irr;
    const hOff = (rng() - 0.5) * 0.026 * ctx.irr;
    const yawWob = (rng() - 0.5) * 0.06 * ctx.irr;
    const cu = Math.cos(yawWob);
    const su = Math.sin(yawWob);
    const tiltWob = (rng() - 0.5) * 0.05 * ctx.irr;
    B.roof.setColor(...tint([0.99, 0.96, 0.92], rng, 0.14, 0.07));
    B.roof.obox(
      [x + len / 2, yR + 0.075 + hOff, Z_MID + latOff],
      [cu, tiltWob, su],
      [-tiltWob, 1, 0],
      [-su, 0, cu],
      len / 2 - 0.006,
      0.048 + rng() * 0.012,
      0.102 + rng() * 0.016,
      {
        rng,
        jitter: 0.010 * ctx.irr,
        skip: '-y',
      }
    );
    x += len;
  }
}

function addCourtyard(B: Builders, ctx: HouseCtx, rng: () => number): void {
  const th = 0.5;
  const h = ctx.courtH;
  rubbleWall(B.stone, ctx, rng, [-W / 2 + th / 2, 0, Z_FRONT], [-W / 2 + th / 2, 0, Z_YARD], th, h);
  rubbleWall(B.stone, ctx, rng, [W / 2 - th / 2, 0, Z_FRONT], [W / 2 - th / 2, 0, Z_YARD], th, h);
  const zf = Z_YARD - th / 2;
  const g0 = ctx.gateX - ctx.gateW / 2;
  const g1 = ctx.gateX + ctx.gateW / 2;
  rubbleWall(B.stone, ctx, rng, [-W / 2 + th, 0, zf], [g0 - 0.22, 0, zf], th, h);
  rubbleWall(B.stone, ctx, rng, [g1 + 0.22, 0, zf], [W / 2 - th, 0, zf], th, h);
  // dressed gate jambs: stacked ashlar courses
  for (const [jx, dir] of [
    [g0 - 0.22, -1],
    [g1 + 0.22, 1],
  ] as Array<[number, number]>) {
    let y = 0;
    let i = 0;
    while (y < h + 0.08) {
      const ch = 0.3 + rng() * 0.08;
      const wide = 0.44 + (i % 2) * 0.16 + rng() * 0.04;
      B.stone.setColor(...tint(C_DRESSED, rng, 0.09, 0.05));
      rangeBox(B.stone, jx - dir * 0.22, jx + dir * (wide - 0.22), y, y + ch - 0.006, zf - th / 2 - 0.03, zf + th / 2 + 0.03, rng, 0.006 * ctx.irr, '-y');
      y += ch;
      i++;
    }
  }
  // timber gate lintel on corbels
  B.timber.setColor(...tint(C_TIMBER_DARK, rng, 0.1));
  B.timber.box(ctx.gateX, h + 0.2, zf, ctx.gateW + 1.0, 0.24, 0.3, 0, { rng, jitter: 0.006 * ctx.irr });
  // flagstone path from the gate to the door
  const dx0 = ctx.gateX;
  const dx1 = ctx.doorX;
  const nSlab = 7;
  for (let i = 0; i < nSlab; i++) {
    const t = (i + 0.5) / nSlab;
    const px = dx0 + (dx1 - dx0) * t + (rng() - 0.5) * 0.28 * ctx.irr;
    const pz = zf - 0.1 + (Z_FRONT + 0.55 - (zf - 0.1)) * t;
    const sw = 0.55 + rng() * 0.3;
    const sd = 0.45 + rng() * 0.3;
    B.stone.setColor(...tint(C_DRESSED, rng, 0.14, 0.06));
    B.stone.box(px, 0.018, pz, sw, 0.04, sd, (rng() - 0.5) * 0.5 * ctx.irr, { rng, jitter: 0.008 * ctx.irr, skip: '-y' });
  }
}

/** Lean-to roof (annex / portico) with posts, beam, rafters and real tiling. */
function addLeanTo(B: Builders, ctx: HouseCtx, rng: () => number, base: V3, u: V3, d: V3, len: number, depth: number, hHigh: number, hLow: number): void {
  const posts = Math.max(2, Math.round(len / 1.6) + 1);
  for (let i = 0; i < posts; i++) {
    const s = (len * i) / (posts - 1);
    const pBase = vmad3(base, u, s, d, depth, FRAME_Y, 0);
    B.stone.setColor(...tint(C_DRESSED, rng, 0.1, 0.05));
    B.stone.obox(vmad3(pBase, u, 0, FRAME_Y, 0.07, d, 0), u, FRAME_Y, d, 0.15, 0.07, 0.15, { rng, jitter: 0.006 * ctx.irr, skip: '-y' });
    B.timber.setColor(...tint(C_TIMBER, rng, 0.12, 0.05));
    B.timber.obox(vmad3(pBase, u, 0, FRAME_Y, (hLow - 0.14) / 2 + 0.14, d, 0), u, FRAME_Y, d, 0.08, (hLow - 0.14) / 2 - 0.02, 0.08, { rng, jitter: 0.004 * ctx.irr });
  }
  B.timber.setColor(...tint(C_TIMBER_DARK, rng, 0.1));
  B.timber.obox(vmad3(base, u, len / 2, d, depth, FRAME_Y, hLow - 0.08), u, FRAME_Y, d, len / 2 + 0.18, 0.1, 0.1, { rng, jitter: 0.005 * ctx.irr });
  const sdir = vnorm([ (d[0] * -depth), hHigh - hLow, d[2] * -depth ]);
  const sUp = vnorm(vcross(sdir, u));
  const sUpFix: V3 = sUp[1] < 0 ? vscale(sUp, -1) : sUp;
  const sl = Math.hypot(depth, hHigh - hLow);
  let s = 0.0;
  while (s <= len + 0.01) {
    B.timber.setColor(...tint(C_TIMBER, rng, 0.12, 0.05));
    const mid = vmad3(vmad3(base, u, s, d, depth / 2, FRAME_Y, (hHigh + hLow) / 2 - 0.1), u, 0, d, 0, FRAME_Y, 0);
    B.timber.obox(mid, u, sUpFix, sdir, 0.045, 0.055, sl / 2 + 0.1, { rng, jitter: 0.004 * ctx.irr });
    s += 0.55;
  }
  const out = 0.22;
  const E = vmad3(base, d, depth + out, FRAME_Y, hLow - out * ((hHigh - hLow) / depth) + 0.02, u, -0.18);
  const Wp = vmad3(base, d, 0, FRAME_Y, hHigh + 0.1, u, -0.18);
  const vv = vnorm(vsub(Wp, E));
  const length = Math.hypot(Wp[0] - E[0], Wp[1] - E[1], Wp[2] - E[2]);
  tileSlope(B.roof, B.timber, ctx, E, u, vv, len + 0.36, length, { seedKey: (ctx.seed ^ 0x5bd1e995) >>> 0 });
}

function addUpperFloorDetails(B: Builders, ctx: HouseCtx, rng: () => number): void {
  for (const f of ctx.faces.slice(0, 2)) {
    let x = 0.5;
    while (x < f.width - 0.4) {
      const jx = x + (rng() - 0.5) * 0.1 * ctx.irr;
      B.timber.setColor(...tint(C_TIMBER, rng, 0.14, 0.05));
      frameBox(B.timber, f, jx, 3.02 + (rng() - 0.5) * 0.04, 0.12, 0.07, 0.1, 0.2, rng, 0.004 * ctx.irr);
      x += 0.9 + rng() * 0.12;
    }
  }
  // stone string course at floor level
  for (const f of ctx.faces.slice(0, 2)) {
    let lx = 0;
    while (lx < f.width) {
      const bl = Math.min(f.width - lx, 0.6 + rng() * 0.5);
      B.stone.setColor(...tint(C_DRESSED, rng, 0.1, 0.05));
      frameBox(B.stone, f, lx + bl / 2, 3.35, 0.03, bl / 2 - 0.004, 0.05, 0.075, rng, 0.004 * ctx.irr, '-z');
      lx += bl;
    }
  }
}

function buildNearBuilders(spec: HouseVariantSpec, params: GeoParams, seed: number): { ctx: HouseCtx; B: Builders } {
  const ctx = makeCtx(spec, params, seed);
  const rng = rngFrom((ctx.seed ^ 0x9e3779b1) >>> 0);
  const B: Builders = {
    stone: new MeshBuilder(),
    plaster: new MeshBuilder(),
    timber: new MeshBuilder(),
    recess: new MeshBuilder(),
    roof: new MeshBuilder(),
  };

  // Level 2: wall shells with real openings
  for (const f of ctx.faces) {
    addPlasterPanel(B.plaster, ctx, f, f.openings);
    for (const o of f.openings) addOpeningFurniture(B, ctx, f, o, rng);
  }
  // socle courses around the body (leaving the doorway open)
  const door = ctx.faces[0].openings[0];
  const doorWorldX0 = ctx.doorX - (door.lx1 - door.lx0) / 2 - 0.12;
  const doorWorldX1 = ctx.doorX + (door.lx1 - door.lx0) / 2 + 0.12;
  const sk = ctx.hs;
  courseRun(B.stone, ctx, rng, [-W / 2, 0, Z_FRONT], [W / 2, 0, Z_FRONT], [0, 0, 1], sk, 0.34, 0.05, [[doorWorldX0 + W / 2, doorWorldX1 + W / 2]]);
  courseRun(B.stone, ctx, rng, [W / 2, 0, Z_BACK], [-W / 2, 0, Z_BACK], [0, 0, -1], sk, 0.34, 0.05, []);
  courseRun(B.stone, ctx, rng, [W / 2, 0, Z_FRONT], [W / 2, 0, Z_BACK], [1, 0, 0], sk, 0.34, 0.05, []);
  courseRun(B.stone, ctx, rng, [-W / 2, 0, Z_BACK], [-W / 2, 0, Z_FRONT], [-1, 0, 0], sk, 0.34, 0.05, []);
  if (rng() < 0.8) addQuoins(B.stone, ctx, rng);
  addPlasterLoss(B, ctx, rng);
  if (spec.kind === 'double') addUpperFloorDetails(B, ctx, rng);
  addGableRoof(B, ctx, rng);
  addCourtyard(B, ctx, rng);

  if (spec.annex !== 0) {
    const sx = spec.annex;
    const base: V3 = [sx * (W / 2 - 0.5), 0, Z_FRONT + 0.15];
    addLeanTo(B, ctx, rng, base, [0, 0, 1], [-sx, 0, 0], Z_YARD - 0.5 - (Z_FRONT + 0.15) - 0.15, 1.7, ctx.courtH - 0.1, 1.85);
  }
  if (spec.portico) {
    const d = ctx.doorX;
    addLeanTo(B, ctx, rng, [d - 1.9, 0, Z_FRONT], [1, 0, 0], [0, 0, 1], 3.8, 1.5, ctx.hs + 2.4, 2.0);
  }
  return { ctx, B };
}

function buildFar(ctx: HouseCtx, seed: number): { body: THREE.BufferGeometry; roof: THREE.BufferGeometry } {
  const rng = rngFrom((ctx.seed ^ 0x2545f491) >>> 0);
  const b = new MeshBuilder();
  const H = ctx.H;
  // socle
  b.setColor(...C_RUBBLE);
  b.box(0, ctx.hs / 2, Z_MID, W + 0.1, ctx.hs, BD + 0.1, 0, { skip: '-y' });
  // plaster body with gables
  b.colorFn = (p: V3) => {
    const k = 0.9 + valueNoise3(p[0] * 0.6, p[1] * 0.5, p[2] * 0.6, seed & 0xffff) * 0.18 - (1 - smoothstep(0, 0.9, p[1])) * 0.2;
    return [C_PLASTER[0] * k, C_PLASTER[1] * k, C_PLASTER[2] * k];
  };
  b.box(0, ctx.hs + (H - ctx.hs) / 2, Z_MID, W, H - ctx.hs, BD, 0, { skip: '-y' });
  for (const sx of [-1, 1]) {
    const x = sx * (W / 2);
    b.tri([x, H, Z_BACK], [x, H, Z_FRONT], [x, H + ctx.rise, Z_MID], [sx, 0, 0]);
  }
  b.colorFn = null;
  // openings as dark patches
  b.setColor(...C_DARK);
  for (const o of ctx.faces[0].openings) {
    const cx = -W / 2 + T + (o.lx0 + o.lx1) / 2;
    b.box(cx, (o.y0 + o.y1) / 2, Z_FRONT + 0.01, o.lx1 - o.lx0, o.y1 - o.y0, 0.04, 0, { skip: '-y' });
  }
  // courtyard walls
  b.setColor(...tint(C_RUBBLE, rng, 0.1));
  b.box(-W / 2 + 0.25, ctx.courtH / 2, (Z_FRONT + Z_YARD) / 2, 0.5, ctx.courtH, Z_YARD - Z_FRONT, 0, { skip: '-y' });
  b.box(W / 2 - 0.25, ctx.courtH / 2, (Z_FRONT + Z_YARD) / 2, 0.5, ctx.courtH, Z_YARD - Z_FRONT, 0, { skip: '-y' });
  const g0 = ctx.gateX - ctx.gateW / 2;
  const g1 = ctx.gateX + ctx.gateW / 2;
  const zf = Z_YARD - 0.25;
  b.box((-W / 2 + g0) / 2, ctx.courtH / 2, zf, g0 + W / 2, ctx.courtH, 0.5, 0, { skip: '-y' });
  b.box((W / 2 + g1) / 2, ctx.courtH / 2, zf, W / 2 - g1, ctx.courtH, 0.5, 0, { skip: '-y' });
  const body = b.build();

  // far roof: banded strips (pans + imbrices) carry the tile rhythm at distance
  const rbld = new MeshBuilder();
  const Wr = W + 2 * ctx.verge;
  const cosP = Math.cos(ctx.pitch);
  const sinP = Math.sin(ctx.pitch);
  const L = (BD / 2 + ctx.eaveO) / cosP;
  const yE = H - ctx.eaveO * ctx.tanP;
  const ncol = 16;
  const cw = Wr / ncol;
  const slopes: Array<{ E: V3; u: V3; v: V3 }> = [
    { E: [-Wr / 2, yE, Z_MID + BD / 2 + ctx.eaveO], u: [1, 0, 0], v: [0, sinP, -cosP] },
    { E: [Wr / 2, yE, Z_MID - BD / 2 - ctx.eaveO], u: [-1, 0, 0], v: [0, sinP, cosP] },
  ];
  for (const s of slopes) {
    const n = vnorm(vcross(s.u, s.v));
    for (let c = 0; c < ncol; c++) {
      const k = 0.9 + hash01(c, (seed & 0xff) + 3, 17) * 0.16;
      rbld.setColor(k * 0.94, k * 0.9, k * 0.88);
      const P = (sv: number, uo: number, lift: number): V3 => vmad3(s.E, s.v, sv, s.u, uo, n, lift);
      rbld.quad(P(0, c * cw, 0.02), P(0, (c + 1) * cw, 0.02), P(L, (c + 1) * cw, 0.02), P(L, c * cw, 0.02), n);
      rbld.setColor(k * 1.06, k * 1.0, k * 0.96);
      rbld.quad(P(0, (c + 0.5) * cw - 0.06, 0.07), P(0, (c + 0.5) * cw + 0.06, 0.07), P(L, (c + 0.5) * cw + 0.06, 0.07), P(L, (c + 0.5) * cw - 0.06, 0.07), n);
    }
    rbld.setColor(...C_TIMBER_DARK);
    rbld.quad(vmad3(s.E, n, -0.07, s.u, 0, s.v, 0), vmad3(s.E, n, -0.07, s.u, Wr, s.v, 0), vmad3(s.E, n, -0.07, s.u, Wr, s.v, L), vmad3(s.E, n, -0.07, s.u, 0, s.v, L), [-n[0], -n[1], -n[2]]);
  }
  return { body, roof: rbld.build() };
}

function buildThresholdSpillGeometry(ctx: HouseCtx): THREE.BufferGeometry {
  const pos: number[] = [];
  const uvs: number[] = [];
  const idx: number[] = [];
  const front = ctx.faces[0];
  let base = 0;
  for (const o of front.openings) {
    if (!o.door && o.y0 > 2.2) continue; // ground doorway + low courtyard windows only
    const xc = -W / 2 + T + (o.lx0 + o.lx1) / 2;
    const hw = o.door ? (o.lx1 - o.lx0) * 0.95 : (o.lx1 - o.lx0) * 1.15;
    const len = o.door ? 2.15 : 1.35;
    const y = 0.045;
    const z0 = Z_FRONT + 0.04;
    const z1 = z0 + len;
    pos.push(
      xc - hw * 0.75, y, z0,
      xc + hw * 0.75, y, z0,
      xc + hw * 1.35, y, z1,
      xc - hw * 1.35, y, z1
    );
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
    base += 4;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function buildFarLitWindowsGeometry(ctx: HouseCtx): THREE.BufferGeometry {
  const b = new MeshBuilder();
  b.setColor(1, 1, 1);
  // Front openings (courtyard-facing)
  for (const o of ctx.faces[0].openings) {
    const cx = -W / 2 + T + (o.lx0 + o.lx1) / 2;
    const w = Math.max(0.32, (o.lx1 - o.lx0) * (o.door ? 0.65 : 0.90));
    const h = Math.max(0.36, (o.y1 - o.y0) * (o.door ? 0.72 : 0.92));
    b.box(cx, (o.y0 + o.y1) / 2, Z_FRONT + 0.045, w, h, 0.025, 0, { skip: '-y' });
  }
  // Multi-face far oil-lamp window quads on rear (Z_BACK) and side (±W/2) walls
  // so 100% of houses read warmly illuminated from every peninsula viewing angle (R9).
  const isTwoStorey = ctx.spec.kind === 'double';
  const yLow = ctx.hs + Math.min(1.85, (ctx.H - ctx.hs) * 0.56);
  const yHigh = isTwoStorey ? ctx.hs + (ctx.H - ctx.hs) * 0.74 : 0;
  // Back wall (-Z)
  for (const bx of [-W * 0.24, W * 0.24]) {
    b.box(bx, yLow, Z_BACK - 0.045, 0.78, 0.88, 0.025, 0, { skip: '-y' });
    if (isTwoStorey) b.box(bx, yHigh, Z_BACK - 0.045, 0.74, 0.84, 0.025, 0, { skip: '-y' });
  }
  // Side walls (±X)
  for (const sx of [-1, 1]) {
    b.box(sx * (W / 2 + 0.045), yLow, Z_MID, 0.025, 0.86, 0.78, 0, { skip: '-y' });
    if (isTwoStorey) {
      b.box(sx * (W / 2 + 0.045), yHigh, Z_MID, 0.025, 0.82, 0.74, 0, { skip: '-y' });
    }
  }
  return b.build();
}

export function buildHouseVariantGeometry(specIndex: number, params: GeoParams, seed: number): HouseVariantGeometry {
  const spec = HOUSE_VARIANTS[specIndex];
  const { ctx, B } = buildNearBuilders(spec, params, seed);
  const farBase = buildFar(ctx, seed);
  const far = { ...farBase, litWindows: buildFarLitWindowsGeometry(ctx) };
  const near = {
    stone: B.stone.build(),
    plaster: B.plaster.build(),
    timber: B.timber.build(),
    recess: B.recess.build(),
    roof: B.roof.build(),
    spill: buildThresholdSpillGeometry(ctx),
  };
  const nearTris = Object.values(near).reduce((a, g) => a + geometryStats(g).triangles, 0);
  const farTris = geometryStats(far.body).triangles + geometryStats(far.roof).triangles;
  return { near, far, stats: { nearTris, farTris } };
}

const houseCache = new Map<string, HouseVariantGeometry[]>();
export const houseGenStats = { builds: 0 };

function disposeHouseSet(set: HouseVariantGeometry[]): void {
  for (const v of set) {
    Object.values(v.near).forEach((g) => g.dispose());
    v.far.body.dispose();
    v.far.roof.dispose();
    v.far.litWindows.dispose();
    v.far.roof.dispose();
  }
}

/** Cached per (seed, irregularity, detail); rebuilt only when parameters change. */
export function getHouseGeometrySet(seed: number, params: GeoParams): HouseVariantGeometry[] {
  const key = geoParamsKey(seed, params);
  const hit = houseCache.get(key);
  if (hit) return hit;
  houseGenStats.builds += 1;
  const set = HOUSE_VARIANTS.map((_, i) => buildHouseVariantGeometry(i, params, seed));
  houseCache.set(key, set);
  while (houseCache.size > 2) {
    const first = houseCache.keys().next().value as string;
    const old = houseCache.get(first);
    if (old) disposeHouseSet(old);
    houseCache.delete(first);
  }
  return set;
}

// ---------------------------------------------------------------------------------------------
// Terrace plinth: irregular ashlar/rubble retaining platform with a flagstone-paved top.
// ---------------------------------------------------------------------------------------------

export const PLINTH_DIMS = { W: W + 0.85, D: D + 0.85 } as const;
export const PLINTH_BUCKETS = [2.8, 3.6, 4.8, 6.4] as const;

export function plinthBucketFor(requiredHeight: number): number {
  for (let i = 0; i < PLINTH_BUCKETS.length; i++) if (requiredHeight <= PLINTH_BUCKETS[i]) return i;
  return PLINTH_BUCKETS.length - 1;
}

export interface PlinthGeometry {
  near: THREE.BufferGeometry;
  far: THREE.BufferGeometry;
}

export function buildPlinthGeometry(bucket: number, params: GeoParams, seed: number): PlinthGeometry {
  const Hb = PLINTH_BUCKETS[bucket];
  const rng = rngFrom((Math.imul(seed | 0, 1597334677) ^ (bucket * 40503) ^ 0xabc123) >>> 0);
  const irr = params.irregularity;
  const detail = clamp(params.detail, 0.6, 1.6);
  const b = new MeshBuilder();
  const hx = PLINTH_DIMS.W / 2;
  const hz = PLINTH_DIMS.D / 2;
  // Faces: facing blocks (visible courses only down to the buried depth)
  const faces: Array<{ a: V3; c: V3; n: V3 }> = [
    { a: [-hx, 0, hz], c: [hx, 0, hz], n: [0, 0, 1] },
    { a: [hx, 0, -hz], c: [-hx, 0, -hz], n: [0, 0, -1] },
    { a: [hx, 0, hz], c: [hx, 0, -hz], n: [1, 0, 0] },
    { a: [-hx, 0, -hz], c: [-hx, 0, hz], n: [-1, 0, 0] },
  ];
  for (const f of faces) {
    const run = vsub(f.c, f.a);
    const len = Math.hypot(run[0], run[1], run[2]);
    const u = vnorm(run);
    let y = 0;
    let course = 0;
    while (y < Hb) {
      const ch = (0.3 + rng() * 0.16) / Math.sqrt(detail);
      const y1 = Math.min(Hb, y + ch);
      let s = -rng() * 0.8;
      while (s < len) {
        const bl = (0.55 + rng() * 0.8) / detail;
        const s0 = Math.max(0, s);
        const s1 = Math.min(len, s + bl);
        s += bl;
        if (s1 - s0 < 0.15) continue;
        const sc = (s0 + s1) / 2;
        const pro = 0.02 + rng() * 0.05;
        const centre = vmad3(f.a, u, sc, FRAME_Y, -(y + y1) / 2, f.n, pro - 0.3);
        b.setColor(...(course % 7 === 3 ? tint(C_DRESSED, rng, 0.1, 0.05) : tint([0.8, 0.76, 0.69], rng, 0.2, 0.08)));
        b.obox(centre, u, FRAME_Y, f.n, (s1 - s0) / 2 - 0.006, (y1 - y) / 2 - 0.006, 0.3, { rng, jitter: 0.016 * irr, skip: '-y-z' });
      }
      y = y1;
      course++;
    }
  }
  // flagstone-paved top: jittered grid of irregular slabs
  const cell = 0.95 / detail;
  const nx = Math.max(2, Math.round(PLINTH_DIMS.W / cell));
  const nz = Math.max(2, Math.round(PLINTH_DIMS.D / cell));
  const cx = PLINTH_DIMS.W / nx;
  const cz = PLINTH_DIMS.D / nz;
  const gx: V3[][] = [];
  for (let i = 0; i <= nx; i++) {
    gx[i] = [];
    for (let k = 0; k <= nz; k++) {
      const edge = i === 0 || i === nx || k === 0 || k === nz;
      const jx = edge && (i === 0 || i === nx) ? 0 : (rng() - 0.5) * cx * 0.35 * irr;
      const jz = edge && (k === 0 || k === nz) ? 0 : (rng() - 0.5) * cz * 0.35 * irr;
      gx[i][k] = [-hx + i * cx + jx, (rng() - 0.5) * 0.02 * irr, -hz + k * cz + jz];
    }
  }
  for (let i = 0; i < nx; i++) {
    for (let k = 0; k < nz; k++) {
      b.setColor(...tint([0.86, 0.82, 0.74], rng, 0.16, 0.07));
      const p00 = gx[i][k];
      const p10 = gx[i + 1][k];
      const p11 = gx[i + 1][k + 1];
      const p01 = gx[i][k + 1];
      // slight inset gives dark joints between slabs
      const c: V3 = [(p00[0] + p10[0] + p11[0] + p01[0]) / 4, (p00[1] + p10[1] + p11[1] + p01[1]) / 4, (p00[2] + p10[2] + p11[2] + p01[2]) / 4];
      const ins = (p: V3): V3 => [p[0] + (c[0] - p[0]) * 0.04, p[1] + 0.012, p[2] + (c[2] - p[2]) * 0.04];
      b.quad(ins(p00), ins(p10), ins(p11), ins(p01), [0, 1, 0]);
    }
  }
  const near = b.build();

  const fb = new MeshBuilder();
  fb.setColor(0.8, 0.76, 0.69);
  fb.box(0, -Hb / 2 + 0.005, 0, PLINTH_DIMS.W, Hb, PLINTH_DIMS.D, 0, { skip: '-y' });
  const far = fb.build();
  return { near, far };
}

const plinthCache = new Map<string, PlinthGeometry[]>();

export function getPlinthGeometrySet(seed: number, params: GeoParams): PlinthGeometry[] {
  const key = geoParamsKey(seed, params);
  const hit = plinthCache.get(key);
  if (hit) return hit;
  const set = PLINTH_BUCKETS.map((_, i) => buildPlinthGeometry(i, params, seed));
  plinthCache.set(key, set);
  while (plinthCache.size > 2) {
    const first = plinthCache.keys().next().value as string;
    const old = plinthCache.get(first);
    if (old)
      for (const p of old) {
        p.near.dispose();
        p.far.dispose();
      }
    plinthCache.delete(first);
  }
  return set;
}
