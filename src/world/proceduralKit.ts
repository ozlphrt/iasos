import * as THREE from 'three';
import { createSeededRandom } from './coordinates.ts';

/**
 * Shared kit for hierarchical, rule-based procedural modelling (houses, ashlar walls, fractured rock).
 * Everything is deterministic: geometry is a pure function of (seed, parameters), so it can be
 * cached and rebuilt only when parameters change. Every builder emits flat-shaded real geometry
 * (position, normal, uv, vertex colour) that renders in a single draw call per material.
 */

export type V3 = [number, number, number];

export const rngFrom = createSeededRandom;

/** Deterministic integer hash returning [0, 1). */
export function hash01(a: number, b = 0, c = 0, d = 0): number {
  let n =
    Math.imul(a | 0, 374761393) ^
    Math.imul(b | 0, 668265263) ^
    Math.imul(c | 0, 1442695041) ^
    Math.imul(d | 0, -2048144777);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Smooth trilinear value noise in [0, 1]. */
export function valueNoise3(x: number, y: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const w = fz * fz * (3 - 2 * fz);
  const h = (dx: number, dy: number, dz: number) => hash01(ix + dx, iy + dy, iz + dz, seed);
  const x00 = h(0, 0, 0) * (1 - u) + h(1, 0, 0) * u;
  const x10 = h(0, 1, 0) * (1 - u) + h(1, 1, 0) * u;
  const x01 = h(0, 0, 1) * (1 - u) + h(1, 0, 1) * u;
  const x11 = h(0, 1, 1) * (1 - u) + h(1, 1, 1) * u;
  const y0 = x00 * (1 - v) + x10 * v;
  const y1 = x01 * (1 - v) + x11 * v;
  return y0 * (1 - w) + y1 * w;
}

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

export const vadd = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const vsub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const vscale = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
export const vdot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const vcross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const vlen = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export function vnorm(a: V3): V3 {
  const l = vlen(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}
export const vlerp = (a: V3, b: V3, t: number): V3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
/** a + u*du + v*dv + w*dw */
export const vmad3 = (a: V3, u: V3, du: number, v: V3, dv: number, w: V3, dw: number): V3 => [
  a[0] + u[0] * du + v[0] * dv + w[0] * dw,
  a[1] + u[1] * du + v[1] * dv + w[1] * dw,
  a[2] + u[2] * du + v[2] * dv + w[2] * dw,
];

const FACE_LOOPS: Record<string, [number, number, number, number]> = {
  '+x': [1, 3, 7, 5],
  '-x': [0, 4, 6, 2],
  '+y': [2, 6, 7, 3],
  '-y': [0, 1, 5, 4],
  '+z': [4, 5, 7, 6],
  '-z': [0, 2, 3, 1],
};

export interface BoxOptions {
  rng?: () => number;
  /** Per-corner random displacement amplitude (metres) giving hand-cut, non-orthogonal blocks. */
  jitter?: number;
  /** Faces to omit, e.g. '-y' or '-y+x'. */
  skip?: string;
}

/**
 * Flat-shaded mesh accumulator. Winding is repaired automatically from an outward hint, so callers
 * never need to reason about vertex order.
 */
export class MeshBuilder {
  private pos: number[] = [];
  private nor: number[] = [];
  private col: number[] = [];
  private uvs: number[] = [];
  private idx: number[] = [];
  color: V3 = [1, 1, 1];
  colorFn: ((p: V3) => V3) | null = null;

  get triangles(): number {
    return this.idx.length / 3;
  }

  setColor(r: number, g: number, b: number): void {
    this.color = [r, g, b];
  }

  private pushVertex(p: V3, n: V3): number {
    const c = this.colorFn ? this.colorFn(p) : this.color;
    this.pos.push(p[0], p[1], p[2]);
    this.nor.push(n[0], n[1], n[2]);
    this.col.push(c[0], c[1], c[2]);
    const ax = Math.abs(n[0]);
    const ay = Math.abs(n[1]);
    const az = Math.abs(n[2]);
    if (ay >= ax && ay >= az) this.uvs.push(p[0], p[2]);
    else if (ax >= az) this.uvs.push(p[2], p[1]);
    else this.uvs.push(p[0], p[1]);
    return this.pos.length / 3 - 1;
  }

  tri(a: V3, b: V3, c: V3, hint?: V3): void {
    let n = vcross(vsub(b, a), vsub(c, a));
    const l = vlen(n);
    if (l < 1e-10) return;
    n = vscale(n, 1 / l);
    let p1 = b;
    let p2 = c;
    if (hint && vdot(n, hint) < 0) {
      p1 = c;
      p2 = b;
      n = vscale(n, -1);
    }
    const i0 = this.pushVertex(a, n);
    const i1 = this.pushVertex(p1, n);
    const i2 = this.pushVertex(p2, n);
    this.idx.push(i0, i1, i2);
  }

  quad(a: V3, b: V3, c: V3, d: V3, hint?: V3): void {
    let n = vcross(vsub(b, a), vsub(c, a));
    if (vlen(n) < 1e-10) n = vcross(vsub(c, a), vsub(d, a));
    const l = vlen(n);
    if (l < 1e-10) return;
    n = vscale(n, 1 / l);
    let p1 = b;
    let p3 = d;
    if (hint && vdot(n, hint) < 0) {
      p1 = d;
      p3 = b;
      n = vscale(n, -1);
    }
    const i0 = this.pushVertex(a, n);
    const i1 = this.pushVertex(p1, n);
    const i2 = this.pushVertex(c, n);
    const i3 = this.pushVertex(p3, n);
    this.idx.push(i0, i1, i2, i0, i2, i3);
  }

  /** Hexahedron from 8 corners indexed by bit pattern (x=1, y=2, z=4). */
  hexa(c: V3[], skip = ''): void {
    const center: V3 = [0, 0, 0];
    for (const p of c) {
      center[0] += p[0] / 8;
      center[1] += p[1] / 8;
      center[2] += p[2] / 8;
    }
    for (const key of Object.keys(FACE_LOOPS)) {
      if (skip.includes(key)) continue;
      const [i, j, k, l] = FACE_LOOPS[key];
      const mid: V3 = [
        (c[i][0] + c[j][0] + c[k][0] + c[l][0]) / 4,
        (c[i][1] + c[j][1] + c[k][1] + c[l][1]) / 4,
        (c[i][2] + c[j][2] + c[k][2] + c[l][2]) / 4,
      ];
      this.quad(c[i], c[j], c[k], c[l], vsub(mid, center));
    }
  }

  /** Oriented box: centre, orthonormal axes and half extents (+ optional hand-cut jitter). */
  obox(
    c: V3,
    ax: V3,
    ay: V3,
    az: V3,
    hx: number,
    hy: number,
    hz: number,
    opt: BoxOptions = {}
  ): void {
    const corners: V3[] = [];
    const j = opt.jitter ?? 0;
    const r = opt.rng;
    for (let i = 0; i < 8; i++) {
      const sx = i & 1 ? hx : -hx;
      const sy = i & 2 ? hy : -hy;
      const sz = i & 4 ? hz : -hz;
      const p = vmad3(c, ax, sx, ay, sy, az, sz);
      if (j > 0 && r) {
        p[0] += (r() - 0.5) * 2 * j;
        p[1] += (r() - 0.5) * 2 * j;
        p[2] += (r() - 0.5) * 2 * j;
      }
      corners.push(p);
    }
    this.hexa(corners, opt.skip ?? '');
  }

  /** Axis-aligned (optionally yawed) box centred at (cx,cy,cz) with full sizes. */
  box(
    cx: number,
    cy: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    yaw = 0,
    opt: BoxOptions = {}
  ): void {
    const cs = Math.cos(yaw);
    const sn = Math.sin(yaw);
    this.obox([cx, cy, cz], [cs, 0, -sn], [0, 1, 0], [sn, 0, cs], sx / 2, sy / 2, sz / 2, opt);
  }

  /**
   * Weathered chamfered/chipped oriented box: 6 inset faces connected by 12 beveled edge strips
   * and 8 broken corner triangles with subtle darker edge shading for authentic ancient masonry.
   */
  chippedObox(
    c: V3,
    ax: V3,
    ay: V3,
    az: V3,
    hx: number,
    hy: number,
    hz: number,
    opt: BoxOptions & { bevel?: number; chip?: number } = {}
  ): void {
    const bevel = Math.min(opt.bevel ?? 0.04, hx * 0.34, hy * 0.34, hz * 0.34);
    const chipMax = opt.chip ?? bevel * 0.7;
    const j = opt.jitter ?? 0;
    const r = opt.rng;
    const skip = opt.skip ?? '';
    const rand = () => (r ? r() : 0.5);
    const savedCol: V3 = [this.color[0], this.color[1], this.color[2]];

    // Pre-generate 3-axis inset corner coordinates for each of the 6 faces
    // Face corner ordering matches CCW outward view for each face
    const pt = (sx: number, sy: number, sz: number): V3 => {
      const p = vmad3(c, ax, sx, ay, sy, az, sz);
      if (j > 0 && r) {
        p[0] += (r() - 0.5) * 2 * j;
        p[1] += (r() - 0.5) * 2 * j;
        p[2] += (r() - 0.5) * 2 * j;
      }
      return p;
    };

    // Each of the 8 cube corners has independent chipped insets on X, Y, Z axes
    const cxIn = new Float32Array(8);
    const cyIn = new Float32Array(8);
    const czIn = new Float32Array(8);
    for (let i = 0; i < 8; i++) {
      cxIn[i] = Math.min(hx * 0.42, bevel + rand() * chipMax);
      cyIn[i] = Math.min(hy * 0.42, bevel + rand() * chipMax);
      czIn[i] = Math.min(hz * 0.42, bevel + rand() * chipMax);
    }

    // For each corner i (x=1, y=2, z=4), compute its 3 inset vertices on the +X/-X, +Y/-Y, +Z/-Z faces
    const vX: V3[] = [];
    const vY: V3[] = [];
    const vZ: V3[] = [];
    for (let i = 0; i < 8; i++) {
      const sx = i & 1 ? 1 : -1;
      const sy = i & 2 ? 1 : -1;
      const sz = i & 4 ? 1 : -1;
      vX.push(pt(sx * hx, sy * (hy - cyIn[i]), sz * (hz - czIn[i])));
      vY.push(pt(sx * (hx - cxIn[i]), sy * hy, sz * (hz - czIn[i])));
      vZ.push(pt(sx * (hx - cxIn[i]), sy * (hy - cyIn[i]), sz * hz));
    }

    // 6 main inset faces
    if (!skip.includes('+x')) this.quad(vX[1], vX[5], vX[7], vX[3], ax);
    if (!skip.includes('-x')) this.quad(vX[0], vX[2], vX[6], vX[4], vscale(ax, -1));
    if (!skip.includes('+y')) this.quad(vY[2], vY[3], vY[7], vY[6], ay);
    if (!skip.includes('-y')) this.quad(vY[0], vY[4], vY[5], vY[1], vscale(ay, -1));
    if (!skip.includes('+z')) this.quad(vZ[4], vZ[6], vZ[7], vZ[5], az);
    if (!skip.includes('-z')) this.quad(vZ[0], vZ[1], vZ[3], vZ[2], vscale(az, -1));

    // Slightly darken chamfered edges & chipped corners for authentic recessed wear
    const edgeShade = 0.88 + rand() * 0.05;
    this.setColor(savedCol[0] * edgeShade, savedCol[1] * edgeShade, savedCol[2] * edgeShade);

    const emitEdge = (a: V3, b: V3, cPt: V3, d: V3, hint: V3, skipA: boolean, skipB: boolean) => {
      if (skipA && skipB) return;
      this.quad(a, b, cPt, d, hint);
    };

    // 4 edges parallel to X (joining Y and Z faces)
    emitEdge(vY[0], vY[1], vZ[1], vZ[0], vadd(vscale(ay, -1), vscale(az, -1)), skip.includes('-y'), skip.includes('-z'));
    emitEdge(vY[2], vY[3], vZ[3], vZ[2], vadd(ay, vscale(az, -1)), skip.includes('+y'), skip.includes('-z'));
    emitEdge(vY[4], vY[5], vZ[5], vZ[4], vadd(vscale(ay, -1), az), skip.includes('-y'), skip.includes('+z'));
    emitEdge(vY[6], vY[7], vZ[7], vZ[6], vadd(ay, az), skip.includes('+y'), skip.includes('+z'));

    // 4 edges parallel to Y (joining X and Z faces)
    emitEdge(vX[0], vX[2], vZ[2], vZ[0], vadd(vscale(ax, -1), vscale(az, -1)), skip.includes('-x'), skip.includes('-z'));
    emitEdge(vX[1], vX[3], vZ[3], vZ[1], vadd(ax, vscale(az, -1)), skip.includes('+x'), skip.includes('-z'));
    emitEdge(vX[4], vX[6], vZ[6], vZ[4], vadd(vscale(ax, -1), az), skip.includes('-x'), skip.includes('+z'));
    emitEdge(vX[5], vX[7], vZ[7], vZ[5], vadd(ax, az), skip.includes('+x'), skip.includes('+z'));

    // 4 edges parallel to Z (joining X and Y faces)
    emitEdge(vX[0], vX[4], vY[4], vY[0], vadd(vscale(ax, -1), vscale(ay, -1)), skip.includes('-x'), skip.includes('-y'));
    emitEdge(vX[1], vX[5], vY[5], vY[1], vadd(ax, vscale(ay, -1)), skip.includes('+x'), skip.includes('-y'));
    emitEdge(vX[2], vX[6], vY[6], vY[2], vadd(vscale(ax, -1), ay), skip.includes('-x'), skip.includes('+y'));
    emitEdge(vX[3], vX[7], vY[7], vY[3], vadd(ax, ay), skip.includes('+x'), skip.includes('+y'));

    // 8 chipped corner triangles
    for (let i = 0; i < 8; i++) {
      const sx = i & 1 ? 1 : -1;
      const sy = i & 2 ? 1 : -1;
      const sz = i & 4 ? 1 : -1;
      if (skip.includes(sy > 0 ? '+y' : '-y') && skip.includes(sx > 0 ? '+x' : '-x') && skip.includes(sz > 0 ? '+z' : '-z')) {
        continue;
      }
      const outDir = vadd(vadd(vscale(ax, sx), vscale(ay, sy)), vscale(az, sz));
      this.tri(vX[i], vY[i], vZ[i], outDir);
    }

    this.setColor(savedCol[0], savedCol[1], savedCol[2]);
  }

  /** Append an existing (e.g. Extrude) geometry through a matrix with optional per-vertex colour. */
  addGeometry(geo: THREE.BufferGeometry, m: THREE.Matrix4): void {
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const idx = geo.index;
    const count = idx ? idx.count : pos.count;
    const v = new THREE.Vector3();
    const get = (k: number): V3 => {
      const i = idx ? idx.getX(k) : k;
      v.fromBufferAttribute(pos, i).applyMatrix4(m);
      return [v.x, v.y, v.z];
    };
    for (let k = 0; k < count; k += 3) {
      this.tri(get(k), get(k + 1), get(k + 2));
    }
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    g.setIndex(this.idx);
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

/** Tint helper: base colour modulated by seeded brightness/warmth amplitude. */
export function tint(base: V3, rng: () => number, amp: number, warm = 0.06): V3 {
  const b = 1 + (rng() - 0.5) * 2 * amp;
  const w = (rng() - 0.5) * 2 * warm;
  return [base[0] * b * (1 + w), base[1] * b, base[2] * b * (1 - w)];
}

export function geometryStats(geo: THREE.BufferGeometry): { triangles: number; vertices: number } {
  const idx = geo.index;
  const pos = geo.attributes.position;
  return { triangles: idx ? idx.count / 3 : pos.count / 3, vertices: pos.count };
}

/** Cheap structural fingerprint of a geometry (used for determinism / rebuild tests). */
export function geometryFingerprint(geo: THREE.BufferGeometry): string {
  const p = geo.attributes.position.array as ArrayLike<number>;
  let h = 2166136261;
  const stride = Math.max(1, Math.floor(p.length / 4096));
  for (let i = 0; i < p.length; i += stride) {
    h ^= Math.round(p[i] * 1000);
    h = Math.imul(h, 16777619);
  }
  return `${p.length}:${(h >>> 0).toString(16)}`;
}
