import * as THREE from 'three';
import {
  MeshBuilder,
  clamp,
  hash01,
  rngFrom,
  smoothstep,
  tint,
  valueNoise3,
  vadd,
  vscale,
  vsub,
  type V3,
} from './proceduralKit.ts';
import { geoParamsKey, type GeoParams } from './geoParams.ts';
import { PENINSULA_WALL_SEGMENTS, type WallSegmentSpec } from './cityBlockouts.ts';
import { sampleTerrainHeight } from './terrain.ts';

/**
 * Rule-based ashlar curtain-wall generator for the peninsula circuit (WAL-01: 2.0 m thick,
 * 2.80 m measured surviving lower courses = confidence B, conjectural upper courses = D).
 *
 *   - A global course grid (absolute world Y) stepped by terrain: tops follow the slope in whole-course
 *     increments like real stepped masonry instead of a smooth ribbon.
 *   - Every course gets its own seeded block layout (staggered joints, occasional short headers) for the
 *     outer and the inner face independently.
 *   - Each block is real geometry: a pillowed face with chamfered V-joints, per-corner hand-cut jitter,
 *     per-block tone, damp-staining near the ground, missing blocks near the surviving top.
 *   - Foundations are generated down to the lowest of the local ground / the ground at each face so
 *     cliffs are never left floating.
 *   - Chained segment joints get dressed corner piers; free ends (gates) get end faces.
 *   - Conjectural upper part carries alternating merlons.
 *
 * Collision / footprint: the centre-line, 2.0 m thickness and top envelope (ground + 2.80 / + height)
 * are preserved to within one course (≈ 0.4 m).
 */

export const WALL_DIMS = { thickness: 2.0, lowerH: 2.8 } as const;
export type WallPart = 'lower' | 'upper';

export interface WallJoins {
  joinStart: boolean;
  joinEnd: boolean;
}

export function wallJoins(segs: WallSegmentSpec[], i: number): WallJoins {
  const s = segs[i];
  const prev = segs[(i - 1 + segs.length) % segs.length];
  const next = segs[(i + 1) % segs.length];
  return {
    joinStart: Math.hypot(prev.x2 - s.x1, prev.z2 - s.z1) < 0.5,
    joinEnd: Math.hypot(next.x1 - s.x2, next.z1 - s.z2) < 0.5,
  };
}

const UP: V3 = [0, 1, 0];

interface FaceArgs {
  O: V3;
  t: V3;
  no: V3;
  s0: number;
  s1: number;
  yb: number;
  yt: number;
  df: number;
  top: boolean;
  startCap: boolean;
  endCap: boolean;
}

/** One weathered hand-dressed ashlar block face with irregular chipped 8-point perimeter & worn bevels. */
function ashlarBlock(b: MeshBuilder, a: FaceArgs, rng: () => number, irr: number): void {
  const { O, t, no, s0, s1, yb, yt, df } = a;
  const Wp = (s: number, y: number, d: number): V3 => [O[0] + t[0] * s + no[0] * d, O[1] + y, O[2] + t[2] * s + no[2] * d];
  const hw = (s1 - s0) / 2;
  const hh = (yt - yb) / 2;
  const sm = (s0 + s1) / 2;
  const ym = (yb + yt) / 2;
  // Tighter authentic mortar bevels (eliminating CNC chocolate-bar deep 45° pyramid edges!)
  const baseEs = Math.min(0.022 + rng() * 0.036, hw * 0.22);
  const baseEy = Math.min(0.018 + rng() * 0.028, hh * 0.24);
  const cornerChip = () => (rng() < 0.42 ? (0.026 + rng() * 0.039) * irr : 0);
  const spalled = rng() < 0.16;
  const pp = (spalled ? -0.022 : 0.006) + (0.008 + rng() * 0.022) * irr;
  const j = 0.016 * irr;
  const jit = () => (rng() - 0.5) * 2 * j;
  const yJit = () => (rng() - 0.5) * 0.024 * irr;
  const base: V3[] = [Wp(s0, yb, df), Wp(s1, yb, df), Wp(s1, yt, df), Wp(s0, yt, df)];
  const c0 = Wp(s0 + baseEs + cornerChip(), yb + baseEy + cornerChip(), df + pp + jit());
  const c1 = Wp(s1 - baseEs - cornerChip(), yb + baseEy + cornerChip(), df + pp + jit());
  const c2 = Wp(s1 - baseEs - cornerChip(), yt - baseEy - cornerChip(), df + pp + jit());
  const c3 = Wp(s0 + baseEs + cornerChip(), yt - baseEy - cornerChip(), df + pp + jit());
  const front: V3[] = [c0, c1, c2, c3];
  // 4 organic mid-edge chipped points + slightly varied center vertex (8-triangle fan)
  const edgeNotch = () => (rng() < 0.32 ? (0.015 + rng() * 0.028) * irr : (rng() - 0.5) * 0.010 * irr);
  const m01 = Wp(sm + (rng() - 0.5) * hw * 0.24, yb + baseEy + edgeNotch(), df + pp + jit());
  const m12 = Wp(s1 - baseEs - edgeNotch(), ym + (rng() - 0.5) * hh * 0.24, df + pp + jit());
  const m23 = Wp(sm + (rng() - 0.5) * hw * 0.24, yt - baseEy - edgeNotch(), df + pp + jit());
  const m30 = Wp(s0 + baseEs + edgeNotch(), ym + (rng() - 0.5) * hh * 0.24, df + pp + jit());
  const midFace = Wp(sm + (rng() - 0.5) * hw * 0.14, ym + (rng() - 0.5) * hh * 0.14, df + pp + (rng() - 0.5) * 0.022 * irr);
  const centre = Wp(sm, ym, df);
  const tiltN = vadd(no, vadd(vscale(t, (rng() - 0.5) * 0.13 * irr), [0, (rng() - 0.5) * 0.10 * irr, 0]));
  const ring: V3[] = [c0, m01, c1, m12, c2, m23, c3, m30];
  for (let i = 0; i < 8; i++) {
    const pA = ring[i];
    const pB = ring[(i + 1) % 8];
    const fHint = vadd(tiltN, vscale(t, (rng() - 0.5) * 0.05 * irr));
    b.tri(midFace, pA, pB, fHint);
  }
  for (let i = 0; i < 4; i++) {
    const k = (i + 1) % 4;
    const mid: V3 = [(base[i][0] + base[k][0]) / 2, (base[i][1] + base[k][1]) / 2, (base[i][2] + base[k][2]) / 2];
    const dir = vsub(mid, centre);
    const dLen = Math.hypot(dir[0], dir[1], dir[2]) || 1;
    const edgeDir: V3 = [dir[0] / dLen, dir[1] / dLen, dir[2] / dLen];
    // Blend bevel normal strongly toward face normal to eliminate CNC-sharp 45° creases
    b.quad(base[i], base[k], front[k], front[i], vadd(vscale(no, 0.78), vscale(edgeDir, 0.22)));
  }
  b.quad(Wp(s0, yb, 0), Wp(s1, yb, 0), Wp(s1, yt, 0), Wp(s0, yt, 0), vscale(no, -1));
  if (a.top) b.quad(Wp(s0, yt + yJit(), df), Wp(s1, yt + yJit(), df), Wp(s1, yt + yJit(), 0), Wp(s0, yt + yJit(), 0), UP);
  if (a.startCap) b.quad(Wp(s0, yb, 0), Wp(s0, yb, df), Wp(s0, yt, df), Wp(s0, yt, 0), vscale(t, -1));
  if (a.endCap) b.quad(Wp(s1, yb, 0), Wp(s1, yb, df), Wp(s1, yt, df), Wp(s1, yt, 0), t);
}

export function buildAshlarWallGeometry(
  seg: WallSegmentSpec,
  segIndex: number,
  part: WallPart,
  params: GeoParams,
  seed: number,
  joins: WallJoins,
  sample: (x: number, z: number) => number = sampleTerrainHeight
): THREE.BufferGeometry {
  const irr = params.irregularity;
  const detail = clamp(params.detail, 0.6, 1.6);
  const T = WALL_DIMS.thickness;
  const lowerH = WALL_DIMS.lowerH;
  const H = seg.height;
  const dx = seg.x2 - seg.x1;
  const dz = seg.z2 - seg.z1;
  const L = Math.hypot(dx, dz);
  const t: V3 = [dx / L, 0, dz / L];
  const n: V3 = [dz / L, 0, -dx / L]; // outward (sea side) for the clockwise circuit
  const P0: V3 = [seg.x1, 0, seg.z1];
  const b = new MeshBuilder();

  const at = (s: number, d: number): [number, number] => [seg.x1 + t[0] * s + n[0] * d, seg.z1 + t[2] * s + n[2] * d];
  const BIN = 0.5;
  const sMin = joins.joinStart ? -0.55 : 0;
  const sMax = joins.joinEnd ? L + 0.55 : L;
  const nb = Math.ceil((sMax - sMin) / BIN) + 2;
  const gC = new Float32Array(nb);
  const gO = new Float32Array(nb);
  const gI = new Float32Array(nb);
  let gMin = Infinity;
  let gMax = -Infinity;
  for (let i = 0; i < nb; i++) {
    const s = sMin + i * BIN;
    const [cx, cz] = at(s, 0);
    const [ox, oz] = at(s, T / 2 + 1.2);
    const [ix, iz] = at(s, -T / 2 - 1.2);
    gC[i] = sample(cx, cz);
    gO[i] = sample(ox, oz);
    gI[i] = sample(ix, iz);
    gMin = Math.min(gMin, gC[i], gO[i], gI[i]);
    gMax = Math.max(gMax, gC[i]);
  }
  const bin = (s: number) => clamp(Math.round((s - sMin) / BIN), 0, nb - 1);

  const courseH = 0.38 + 0.08 * hash01(seed, segIndex, 11);
  const B = (k: number) => k * courseH + (hash01(seed, segIndex, k, 5) - 0.5) * 0.04 * irr;
  const topK = (y: number): number => {
    let k = Math.floor(y / courseH) - 1;
    while (B(k + 2) <= y) k++;
    while (B(k + 1) > y) k--;
    return k;
  };

  const kMin = Math.floor((gMin - 6.5) / courseH);
  const kMax = topK(gMax + H) + 1;
  const crenellate = part === 'upper';

  const wallTone = (yb: number, g: number, sc: number, k: number, h: number, rng: () => number, topExposed = false): V3 => {
    const damp = 1 - smoothstep(0, 1.85, yb - g);
    const nz = valueNoise3(sc * 0.28, yb * 0.9, h * 3.1, seed & 0xffff);
    const courseTone = 0.84 + 0.24 * hash01(seed, segIndex, k, 9);
    const roll = rng();
    // Authentic Carian quarry palette: aged ochre, pale bleached limestone, cool dove-grey & occasional ironstone
    const baseHue: V3 =
      roll < 0.38
        ? [0.66, 0.67, 0.66]
        : roll < 0.72
          ? [0.78, 0.77, 0.73]
          : roll > 0.88
            ? [0.58, 0.58, 0.56]
            : [0.72, 0.71, 0.68];
    const c = tint(baseHue, rng, 0.19, 0.05);
    let kk = courseTone * (0.82 + 0.26 * nz) * (1 - 0.36 * damp);
    let gr = topExposed ? 0.95 : 1.0;
    if (nz > 0.72) gr *= 0.90;
    if (topExposed) kk *= 0.92;
    kk = Math.max(0.34, kk);
    return [c[0] * kk, c[1] * kk * (gr * 1.01), c[2] * kk * (gr * 0.96 - damp * 0.06)];
  };

  for (const h of [1, -1]) {
    const no: V3 = h > 0 ? n : vscale(n, -1);
    for (let k = kMin; k <= kMax; k++) {
      const rng = rngFrom((Math.imul(seed | 0, 2654435761) ^ Math.imul(segIndex + 1, 40503) ^ Math.imul(k + 1000, 69069) ^ (h > 0 ? 0x1234567 : 0x7654321)) >>> 0);
      let s = sMin - rng() * 0.9;
      const yb = B(k);
      const yt = B(k + 1);
      while (s < sMax) {
        let len = 0.62 + rng() * 0.95;
        if (rng() < 0.1) len *= 0.55;
        len /= Math.sqrt(detail);
        const s0 = Math.max(s, sMin);
        const s1 = Math.min(s + len, sMax);
        s += len;
        if (s1 - s0 < 0.18) continue;
        const sc = (s0 + s1) / 2;
        const bi = bin(sc);
        const gc = gC[bi];
        const gs = h > 0 ? gO[bi] : gI[bi];
        const topL = topK(gc + lowerH);
        const topU = topK(gc + H);
        const isLower = yt > Math.min(gc, gs) - 0.55 && k <= topL;
        const isUpper = k > topL && k <= topU;
        if (part === 'lower' ? !isLower : !isUpper) continue;
        const isTop = part === 'lower' ? k === topL : k === topU;
        if (part === 'lower') {
          const pm = k === topL ? 0.06 : k === topL - 1 ? 0.014 : 0;
          if (pm > 0 && rng() < pm * irr) continue;
        }
        b.setColor(...wallTone(yb, gc, sc, k, h, rng, isTop || (part === 'lower' && k >= topL - 1)));
        ashlarBlock(
          b,
          {
            O: P0,
            t,
            no,
            s0,
            s1,
            yb,
            yt,
            df: T / 2,
            top: isTop,
            startCap: !joins.joinStart && s0 <= 1e-6,
            endCap: !joins.joinEnd && s1 >= L - 1e-6,
          },
          rng,
          irr
        );
      }
    }
  }

  // Dressed corner pier at chained joints
  if (joins.joinStart) {
    const P = T / 2 + 0.4;
    const gc = sample(seg.x1, seg.z1);
    let gm = gc;
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const [px, pz] = [seg.x1 + t[0] * P * sx + n[0] * P * sz, seg.z1 + t[2] * P * sx + n[2] * P * sz];
      gm = Math.min(gm, sample(px, pz));
    }
    const topL = topK(gc + lowerH);
    const topU = topK(gc + H);
    const kLo = topK(gm - 0.55);
    const faces: Array<{ no: V3; tf: V3 }> = [
      { no: n, tf: t },
      { no: vscale(n, -1), tf: vscale(t, -1) },
      { no: t, tf: [-t[2], 0, t[0]] },
      { no: vscale(t, -1), tf: [t[2], 0, -t[0]] },
    ];
    const prng = rngFrom((Math.imul(seed | 0, 2246822519) ^ Math.imul(segIndex + 3, 3266489917) ^ 0x51ed) >>> 0);
    for (let k = kLo; k <= (part === 'lower' ? topL : topU); k++) {
      if (part === 'upper' && k <= topL) continue;
      const yb = B(k);
      const yt = B(k + 1);
      for (const f of faces) {
        let s = -P - prng() * 0.7;
        while (s < P) {
          const len = 1.15 + prng() * 0.7;
          const s0 = Math.max(-P, s);
          const s1 = Math.min(P, s + len);
          s += len;
          if (s1 - s0 < 0.25) continue;
          b.setColor(...wallTone(yb, gc, (s0 + s1) / 2, k, 1, prng));
          ashlarBlock(
            b,
            { O: P0, t: f.tf, no: f.no, s0, s1, yb, yt, df: P, top: false, startCap: false, endCap: false },
            prng,
            irr
          );
        }
      }
    }
    const kTop = part === 'lower' ? topL : topU;
    const yTop = B(kTop + 1);
    b.setColor(0.96, 0.92, 0.84);
    const c = (sx: number, sz: number): V3 => [seg.x1 + t[0] * P * sx + n[0] * P * sz, yTop, seg.z1 + t[2] * P * sx + n[2] * P * sz];
    b.quad(c(-1, -1), c(1, -1), c(1, 1), c(-1, 1), UP);
  }

  // Conjectural parapet: weathered 2-course irregular ashlar merlons (no crisp LEGO cubes)
  if (crenellate) {
    const mrng = rngFrom((Math.imul(seed | 0, 374761393) ^ Math.imul(segIndex + 5, 668265263)) >>> 0);
    const pitch = 2.3;
    for (let i = 0; i * pitch < L - 0.5; i++) {
      const ms = i * pitch + 0.3 + (mrng() - 0.5) * 0.16 * irr;
      const ml = 0.92 + mrng() * 0.48 * irr + 0.1;
      if (ms + ml > L) break;
      if (mrng() < 0.12 * irr) continue; // collapsed merlon
      const bi = bin(ms + ml / 2);
      const yTop = B(topK(gC[bi] + H) + 1);
      const my = 0.72 + (mrng() - 0.5) * 0.24 * irr;
      const baseH = my * 0.56;
      const capH = my * 0.44;
      const brokenCap = mrng() < 0.18 * irr;

      // Course 1: wider weathered chipped base block seated into parapet wall top
      b.setColor(...tint([0.70, 0.70, 0.67], mrng, 0.18, 0.05));
      const baseCen = vadd(
        vadd(P0, vscale(t, ms + ml / 2)),
        vadd(vscale(n, T / 2 - 0.32), [0, yTop + baseH / 2, 0])
      );
      b.chippedObox(baseCen, t, UP, n, ml / 2, baseH / 2, 0.32, { rng: mrng, bevel: 0.055, chip: 0.045 * irr, jitter: 0.048 * irr, skip: '-y' });

      // Course 2: slightly inset, eroded/lichen-tinted chipped capstone (skipped on broken merlons)
      if (!brokenCap) {
        const capLen = ml * (0.86 + mrng() * 0.10);
        const capShift = (mrng() - 0.5) * 0.14 * irr;
        const capD = 0.28 + mrng() * 0.03;
        b.setColor(...tint([0.65, 0.65, 0.61], mrng, 0.20, 0.05));
        const capCen = vadd(
          vadd(P0, vscale(t, ms + ml / 2 + capShift)),
          vadd(vscale(n, T / 2 - 0.32 + (mrng() - 0.5) * 0.03), [0, yTop + baseH + capH / 2 - 0.015, 0])
        );
        b.chippedObox(capCen, t, UP, n, capLen / 2, capH / 2, capD, { rng: mrng, bevel: 0.055, chip: 0.045 * irr, jitter: 0.052 * irr, skip: '-y' });
      }
    }
  }
  return b.build();
}

const wallCache = new Map<string, THREE.BufferGeometry>();
export const wallGenStats = { builds: 0 };

/** Cached per (seed, irregularity, detail, segment, part); old parameter sets are disposed. */
export function getAshlarWallGeometry(segIndex: number, part: WallPart, params: GeoParams, seed: number): THREE.BufferGeometry {
  const pkey = geoParamsKey(seed, params);
  const key = `${pkey}#${segIndex}#${part}`;
  const hit = wallCache.get(key);
  if (hit) return hit;
  for (const [k, g] of wallCache) {
    if (!k.startsWith(`${pkey}#`)) {
      g.dispose();
      wallCache.delete(k);
    }
  }
  wallGenStats.builds += 1;
  const seg = PENINSULA_WALL_SEGMENTS[segIndex];
  const geo = buildAshlarWallGeometry(seg, segIndex, part, params, seed, wallJoins(PENINSULA_WALL_SEGMENTS, segIndex));
  wallCache.set(key, geo);
  return geo;
}
