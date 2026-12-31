import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type VesselVariant = 'corbita' | 'actuaria' | 'horia';

export interface VesselMetrics {
  length: number;
  beam: number;
  freeboard: number;
  draft: number;
  wakeBeamScale: number;
  wakeLengthScale: number;
  /** Relative hull displacement driving wake length, wave height & foam intensity (0..1). */
  displacementFactor: number;
}

export const VESSEL_METRICS: Record<VesselVariant, VesselMetrics> = {
  corbita: {
    length: 15.6,
    beam: 5.2,
    freeboard: 1.95,
    draft: 1.15,
    wakeBeamScale: 1.15,
    wakeLengthScale: 1.25,
    displacementFactor: 1.0,
  },
  actuaria: {
    length: 11.8,
    beam: 3.2,
    freeboard: 1.25,
    draft: 0.75,
    wakeBeamScale: 0.9,
    wakeLengthScale: 1.05,
    displacementFactor: 0.68,
  },
  horia: {
    length: 6.4,
    beam: 2.15,
    freeboard: 0.88,
    draft: 0.52,
    wakeBeamScale: 0.7,
    wakeLengthScale: 0.75,
    displacementFactor: 0.42,
  },
};

export interface VesselLodGeometries {
  hullTimber: THREE.BufferGeometry;
  deckTimber: THREE.BufferGeometry;
  terracotta: THREE.BufferGeometry | null;
  bronze: THREE.BufferGeometry | null;
  linenSailing: THREE.BufferGeometry;
  linenFurled: THREE.BufferGeometry;
  oarsDeployed?: THREE.BufferGeometry | null;
  oarsStowed?: THREE.BufferGeometry | null;
}

export interface VesselVariantAssets {
  lod0: VesselLodGeometries;
  lod1: VesselLodGeometries;
}

export type VesselGeometryLibrary = Record<VesselVariant, VesselVariantAssets>;

export function countGeometryTriangles(geo: THREE.BufferGeometry | null | undefined): number {
  if (!geo) return 0;
  if (geo.index) return geo.index.count / 3;
  const pos = geo.getAttribute('position');
  return pos ? pos.count / 3 : 0;
}

export function countVesselLodTriangles(lod: VesselLodGeometries, sailing = true): number {
  return (
    countGeometryTriangles(lod.hullTimber) +
    countGeometryTriangles(lod.deckTimber) +
    countGeometryTriangles(lod.terracotta) +
    countGeometryTriangles(lod.bronze) +
    countGeometryTriangles(sailing ? lod.linenSailing : lod.linenFurled) +
    countGeometryTriangles(sailing ? lod.oarsDeployed : lod.oarsStowed)
  );
}

/**
 * Normalize and merge geometries into a single non-indexed BufferGeometry
 * with matching attributes: (position, normal, uv).
 */
function mergeNormalized(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  if (parts.length === 0) {
    throw new Error('mergeNormalized called with empty geometry list');
  }
  const normalized: THREE.BufferGeometry[] = [];
  for (const src of parts) {
    const g = src.index ? src.toNonIndexed() : src.clone();
    if (!g.getAttribute('normal')) {
      g.computeVertexNormals();
    }
    const pos = g.getAttribute('position');
    if (!g.getAttribute('uv')) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2));
    }
    // Strip extra attributes so mergeGeometries always succeeds
    for (const key of Object.keys(g.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'uv') {
        g.deleteAttribute(key);
      }
    }
    normalized.push(g);
    src.dispose();
  }
  const merged = mergeGeometries(normalized, false);
  for (const g of normalized) g.dispose();
  if (!merged) {
    throw new Error('mergeGeometries returned null while building Roman vessel');
  }
  return merged;
}

function mergeOptional(parts: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (parts.length === 0) return null;
  return mergeNormalized(parts);
}

function makeTransformed(
  geo: THREE.BufferGeometry,
  pos: [number, number, number],
  rot: [number, number, number] = [0, 0, 0],
  scale: [number, number, number] = [1, 1, 1]
): THREE.BufferGeometry {
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(pos[0], pos[1], pos[2]),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2], 'XYZ')),
    new THREE.Vector3(scale[0], scale[1], scale[2])
  );
  geo.applyMatrix4(m);
  return geo;
}

/** Cylinder connecting two 3D points (rigging stays, shrouds, yard braces, oars). */
function makeSegmentTube(
  a: [number, number, number],
  b: [number, number, number],
  rBottom: number,
  rTop: number,
  radialSegments = 6
): THREE.BufferGeometry {
  const va = new THREE.Vector3(a[0], a[1], a[2]);
  const vb = new THREE.Vector3(b[0], b[1], b[2]);
  const dir = new THREE.Vector3().subVectors(vb, va);
  const len = dir.length();
  const mid = new THREE.Vector3().addVectors(va, vb).multiplyScalar(0.5);
  const geo = new THREE.CylinderGeometry(rTop, rBottom, Math.max(0.01, len), radialSegments, 1);
  const quat = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    dir.normalize()
  );
  const m = new THREE.Matrix4().compose(mid, quat, new THREE.Vector3(1, 1, 1));
  geo.applyMatrix4(m);
  return geo;
}

/** Tube extruded along a Catmull-Rom curve for authentic curved stempost / cheniscus sternpost. */
function makeCurvedTimber(
  pts: Array<[number, number, number]>,
  radius: number,
  tubularSegments = 10,
  radialSegments = 6
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  return new THREE.TubeGeometry(curve, tubularSegments, radius, radialSegments, false);
}

/** Lightweight Roman cargo amphora (~112 tris each) for merchant deck stacks. */
function makeCompactAmphora(radialSegs = 8): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0.001, 0.0),
    new THREE.Vector2(0.055, 0.05),
    new THREE.Vector2(0.11, 0.19),
    new THREE.Vector2(0.20, 0.42),
    new THREE.Vector2(0.21, 0.56),
    new THREE.Vector2(0.085, 0.68),
    new THREE.Vector2(0.075, 0.84),
    new THREE.Vector2(0.105, 0.90),
    new THREE.Vector2(0.001, 0.90),
  ];
  return new THREE.LatheGeometry(pts, radialSegs);
}

/** Billowing brail-seamed Roman square sail (or flat low-poly sail for LOD1). */
function makeRomanSquareSail(
  width: number,
  height: number,
  segX: number,
  segY: number,
  billow: number,
  brailSeams: boolean
): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(width, height, segX, segY);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const nx = x / (width * 0.5);
    const ny = y / (height * 0.5);
    const verticalCurve = Math.max(0, 1 - ny * ny * 0.68);
    // Keep top edge tucked tight against yard (ny -> +1)
    const yardPin = 1.0 - Math.pow(Math.max(0, ny), 3.0) * 0.85;
    const horizCurve = 1.0 - nx * nx * 0.28;
    let z = verticalCurve * horizCurve * yardPin * billow;
    if (brailSeams) {
      // Subtle vertical brail-line puckers characteristic of Roman square sails
      const brailWave = Math.abs(Math.sin(nx * Math.PI * 2.5));
      z *= 0.86 + brailWave * 0.14;
      // Slight gentle curve on foot (bottom edge)
      if (ny < -0.5) {
        pos.setY(i, y + (1 - Math.abs(nx)) * height * 0.045);
      }
    }
    pos.setZ(i, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Watertight lofted Roman Mediterranean hull (+Z = bow, -Z = stern, y = 0 waterline).
 * Returns separate outer hull shell (`hullTimber`) and upward-facing recessed planked deck (`deckTimber`).
 */
interface HullLoftParams {
  length: number;
  beam: number;
  freeboardMid: number;
  sheerStern: number;
  sheerBow: number;
  draft: number;
  deckRecess: number;
  bulwarkThick: number;
  bowSharpness: number; // 1.0 = plump corbita, 1.8 = sleek actuaria
  sternFullness: number;
  stations: number;
  girthSteps: number; // steps from port gunwale -> keel -> starboard gunwale (must be even)
  waleOffsets?: number[];
  keelHeight: number;
  includeInnerBulwark: boolean;
}

function buildLoftedRomanHull(p: HullLoftParams): {
  hull: THREE.BufferGeometry;
  deck: THREE.BufferGeometry;
} {
  const halfL = p.length * 0.5;
  const halfB = p.beam * 0.5;
  const N = p.stations;
  const M = p.girthSteps;

  const hullParts: THREE.BufferGeometry[] = [];
  const deckParts: THREE.BufferGeometry[] = [];

  const stationBeam = (t: number): number => {
    // t in [0,1]: 0 = stern (-Z), 1 = bow (+Z)
    if (t <= 0 || t >= 1) return 0.002;
    const u = t * 2 - 1; // -1 stern .. +1 bow
    if (u >= 0) {
      return halfB * Math.pow(Math.max(0, 1 - Math.pow(u, 2.15)), 0.52 * p.bowSharpness);
    }
    return halfB * Math.pow(Math.max(0, 1 - Math.pow(-u, 2.25)), 0.48 * p.sternFullness);
  };

  const stationSheer = (t: number): number => {
    const u = t * 2 - 1;
    const s = u < 0 ? p.sheerStern : p.sheerBow;
    return p.freeboardMid + s * u * u;
  };

  const stationKeel = (t: number): number => {
    const u = t * 2 - 1;
    // Slight rocker rising gracefully at both ends
    return -p.draft * (1 - 0.62 * Math.pow(Math.abs(u), 2.4));
  };

  const crossPt = (t: number, j: number, inset = 0): [number, number, number] => {
    const z = -halfL + t * p.length;
    const b = Math.max(0.015, stationBeam(t) - inset);
    const sheerY = stationSheer(t);
    const keelY = Math.min(sheerY - 0.15, stationKeel(t) + inset * 0.6);
    // s in [-1..+1]: -1 port gunwale, 0 keel, +1 starboard gunwale
    const s = (j / M) * 2 - 1;
    const absS = Math.abs(s);
    // Wineglass / rounded Roman merchant bilge profile
    const x = Math.sign(s) * b * Math.pow(absS, 0.72);
    const yNorm = Math.pow(absS, 1.85);
    const y = keelY + (sheerY - keelY) * yNorm;
    return [x, y, z];
  };

  // 1) Outer hull loft
  const outerPos: number[] = [];
  const outerUv: number[] = [];
  const outerIdx: number[] = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    for (let j = 0; j <= M; j++) {
      const [x, y, z] = crossPt(t, j, 0);
      outerPos.push(x, y, z);
      outerUv.push(t * (p.length / 4), (j / M) * 2.0);
    }
  }
  const stride = M + 1;
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < M; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      // Outward winding for hull bottom & sides
      outerIdx.push(a, c, b);
      outerIdx.push(a, d, c);
    }
  }
  const outerGeo = new THREE.BufferGeometry();
  outerGeo.setAttribute('position', new THREE.Float32BufferAttribute(outerPos, 3));
  outerGeo.setAttribute('uv', new THREE.Float32BufferAttribute(outerUv, 2));
  outerGeo.setIndex(outerIdx);
  outerGeo.computeVertexNormals();
  hullParts.push(outerGeo);

  // 2) Inner bulwark rim & cap so hull looks solid & thick from above
  const capPos: number[] = [];
  const capUv: number[] = [];
  const capIdx: number[] = [];
  const addQuad = (
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    p3: [number, number, number],
    u0 = 0,
    u1 = 1
  ) => {
    const base = capPos.length / 3;
    capPos.push(...p0, ...p1, ...p2, ...p3);
    capUv.push(u0, 0, u1, 0, u1, 1, u0, 1);
    capIdx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  const deckPos: number[] = [];
  const deckUv: number[] = [];
  const deckIdx: number[] = [];
  const addDeckQuad = (
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    p3: [number, number, number],
    u0: number,
    u1: number,
    v0: number,
    v1: number
  ) => {
    const base = deckPos.length / 3;
    deckPos.push(...p0, ...p1, ...p2, ...p3);
    deckUv.push(u0, v0, u1, v0, u1, v1, u0, v1);
    // Upward (+Y) winding
    deckIdx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  for (let i = 0; i < N; i++) {
    const t0 = i / N;
    const t1 = (i + 1) / N;
    const z0 = -halfL + t0 * p.length;
    const z1 = -halfL + t1 * p.length;

    const b0 = stationBeam(t0);
    const b1 = stationBeam(t1);
    const bi0 = Math.max(0.01, b0 - p.bulwarkThick);
    const bi1 = Math.max(0.01, b1 - p.bulwarkThick);
    const s0 = stationSheer(t0);
    const s1 = stationSheer(t1);
    const d0 = s0 - p.deckRecess;
    const d1 = s1 - p.deckRecess;

    // Port & starboard gunwale top rails (facing +Y)
    addQuad([-b0, s0, z0], [-b1, s1, z1], [-bi1, s1, z1], [-bi0, s0, z0], t0 * 3, t1 * 3);
    addQuad([bi0, s0, z0], [bi1, s1, z1], [b1, s1, z1], [b0, s0, z0], t0 * 3, t1 * 3);

    if (p.includeInnerBulwark) {
      // Port inner bulwark wall (facing +X)
      addQuad([-bi0, s0, z0], [-bi1, s1, z1], [-bi1, d1, z1], [-bi0, d0, z0], t0 * 3, t1 * 3);
      // Starboard inner bulwark wall (facing -X)
      addQuad([bi0, d0, z0], [bi1, d1, z1], [bi1, s1, z1], [bi0, s0, z0], t0 * 3, t1 * 3);
    }

    // Recessed planked deck strip (strictly upward +Y normals)
    addDeckQuad([-bi0, d0, z0], [-bi1, d1, z1], [bi1, d1, z1], [bi0, d0, z0], 0, 1, t0 * 4, t1 * 4);
  }

  const capGeo = new THREE.BufferGeometry();
  capGeo.setAttribute('position', new THREE.Float32BufferAttribute(capPos, 3));
  capGeo.setAttribute('uv', new THREE.Float32BufferAttribute(capUv, 2));
  capGeo.setIndex(capIdx);
  capGeo.computeVertexNormals();
  hullParts.push(capGeo);

  const deckGeo = new THREE.BufferGeometry();
  deckGeo.setAttribute('position', new THREE.Float32BufferAttribute(deckPos, 3));
  deckGeo.setAttribute('uv', new THREE.Float32BufferAttribute(deckUv, 2));
  deckGeo.setIndex(deckIdx);
  deckGeo.computeVertexNormals();
  deckParts.push(deckGeo);

  // 3) External protruding keel bar along centerline bottom
  const keelPts: Array<[number, number, number]> = [];
  for (let i = 0; i <= 6; i++) {
    const t = 0.04 + (i / 6) * 0.92;
    keelPts.push([0, stationKeel(t) - p.keelHeight * 0.45, -halfL + t * p.length]);
  }
  hullParts.push(makeCurvedTimber(keelPts, p.keelHeight * 0.55, Math.max(6, Math.round(N * 0.6)), 5));

  // 4) Longitudinal external rub-rails (wales) on port & starboard sides
  if (p.waleOffsets && p.waleOffsets.length > 0) {
    for (const frac of p.waleOffsets) {
      for (const side of [-1, 1] as const) {
        const wPts: Array<[number, number, number]> = [];
        const steps = Math.max(6, Math.round(N * 0.6));
        for (let i = 0; i <= steps; i++) {
          const t = 0.04 + (i / steps) * 0.92;
          const jFrac = side < 0 ? M * (0.5 - 0.5 * frac) : M * (0.5 + 0.5 * frac);
          const [wx, wy, wz] = crossPt(t, jFrac, -0.02);
          wPts.push([wx, wy, wz]);
        }
        hullParts.push(makeCurvedTimber(wPts, p.bulwarkThick * 0.36, steps, 4));
      }
    }
  }

  return {
    hull: mergeNormalized(hullParts),
    deck: mergeNormalized(deckParts),
  };
}

/** Build a steering oar (*gubernaculum*) with loom, broad paddle blade, and tiller bar. */
function makeSteeringOarParts(
  hullParts: THREE.BufferGeometry[],
  deckParts: THREE.BufferGeometry[],
  side: 1 | -1,
  mount: [number, number, number],
  bladeDepth: number,
  scale = 1.0,
  includeTiller = true
): void {
  const [mx, my, mz] = mount;
  const end: [number, number, number] = [mx + side * 0.36 * scale, my - bladeDepth * scale, mz - 1.55 * scale];
  hullParts.push(makeSegmentTube([mx, my + 0.65 * scale, mz + 0.45 * scale], end, 0.068 * scale, 0.048 * scale, 6));
  const blade = new THREE.BoxGeometry(0.08 * scale, 1.15 * scale, 0.46 * scale);
  makeTransformed(
    blade,
    [end[0], end[1] + 0.3 * scale, end[2] + 0.14 * scale],
    [0.54, 0, side * -0.15]
  );
  deckParts.push(blade);
  if (includeTiller) {
    hullParts.push(
      makeSegmentTube(
        [mx, my + 0.52 * scale, mz + 0.35 * scale],
        [mx - side * 0.72 * scale, my + 0.56 * scale, mz + 0.25 * scale],
        0.042 * scale,
        0.036 * scale,
        5
      )
    );
  }
}

function buildCorbitaLod(isLod1: boolean): VesselLodGeometries {
  const m = VESSEL_METRICS.corbita;
  const { hull, deck } = buildLoftedRomanHull({
    length: m.length,
    beam: m.beam,
    freeboardMid: 1.92,
    sheerStern: 1.15,
    sheerBow: 0.92,
    draft: m.draft,
    deckRecess: isLod1 ? 0.18 : 0.32,
    bulwarkThick: 0.24,
    bowSharpness: 0.96,
    sternFullness: 0.92,
    stations: isLod1 ? 8 : 18,
    girthSteps: isLod1 ? 6 : 12,
    waleOffsets: isLod1 ? undefined : [0.88, 0.68],
    keelHeight: 0.22,
    includeInnerBulwark: !isLod1,
  });

  const hullParts: THREE.BufferGeometry[] = [hull];
  const deckParts: THREE.BufferGeometry[] = [deck];
  const terraParts: THREE.BufferGeometry[] = [];
  const bronzeParts: THREE.BufferGeometry[] = [];
  const sailParts: THREE.BufferGeometry[] = [];
  const furledParts: THREE.BufferGeometry[] = [];

  // Raised curved bow stempost
  hullParts.push(
    makeCurvedTimber(
      [
        [0, 1.35, 7.25],
        [0, 2.75, 7.72],
        [0, 3.65, 7.52],
        [0, 4.05, 7.12],
      ],
      isLod1 ? 0.15 : 0.17,
      isLod1 ? 5 : 10,
      isLod1 ? 5 : 6
    )
  );

  // Characteristic Roman inward-curving swan-neck sternpost (cheniscus / aplustre)
  hullParts.push(
    makeCurvedTimber(
      [
        [0, 1.65, -7.25],
        [0, 3.15, -7.85],
        [0, 4.25, -7.35],
        [0, 4.55, -6.48],
      ],
      isLod1 ? 0.16 : 0.18,
      isLod1 ? 6 : 12,
      isLod1 ? 5 : 6
    )
  );

  // Aft deckhouse (tugurium) + pitched terracotta roof
  deckParts.push(makeTransformed(new THREE.BoxGeometry(2.75, 1.28, 3.25), [0, 2.38, -4.45]));
  const roofL = makeTransformed(new THREE.BoxGeometry(1.75, 0.12, 3.55), [-0.72, 3.20, -4.45], [0, 0, 0.34]);
  const roofR = makeTransformed(new THREE.BoxGeometry(1.75, 0.12, 3.55), [0.72, 3.20, -4.45], [0, 0, -0.34]);
  terraParts.push(roofL, roofR);

  // Mainmast & spliced yardarm
  hullParts.push(makeSegmentTube([0, 1.5, 0.35], [0, 9.7, 0.35], 0.22, 0.12, isLod1 ? 6 : 10));
  hullParts.push(makeSegmentTube([-3.8, 7.85, 0.56], [3.8, 7.85, 0.56], 0.10, 0.085, isLod1 ? 5 : 8));

  // Forward canted artemon bowsprit mast & fore-yard
  hullParts.push(makeSegmentTube([0, 1.85, 5.15], [0, 5.75, 7.45], 0.13, 0.075, isLod1 ? 5 : 8));
  hullParts.push(makeSegmentTube([-1.85, 5.05, 7.08], [1.85, 5.05, 7.08], 0.06, 0.055, isLod1 ? 4 : 6));

  // Main square sail (sailing vs furled) + artemon foresail
  const mainSail = makeRomanSquareSail(6.8, 4.4, isLod1 ? 3 : 8, isLod1 ? 2 : 6, 1.05, !isLod1);
  makeTransformed(mainSail, [0, 5.6, 0.72]);
  sailParts.push(mainSail);

  const foreSail = makeRomanSquareSail(3.1, 2.0, isLod1 ? 2 : 5, isLod1 ? 2 : 4, 0.42, !isLod1);
  makeTransformed(foreSail, [0, 4.08, 7.12], [0.35, 0, 0]);
  sailParts.push(foreSail);

  furledParts.push(
    makeSegmentTube([-3.55, 7.62, 0.62], [3.55, 7.62, 0.62], 0.24, 0.24, isLod1 ? 5 : 8),
    makeSegmentTube([-1.68, 4.92, 7.12], [1.68, 4.92, 7.12], 0.13, 0.13, isLod1 ? 4 : 6)
  );

  // Twin quarter steering oars
  makeSteeringOarParts(hullParts, deckParts, -1, [-2.05, 1.55, -5.15], 2.25, 1.05, !isLod1);
  makeSteeringOarParts(hullParts, deckParts, 1, [2.05, 1.55, -5.15], 2.25, 1.05, !isLod1);

  if (!isLod1) {
    // Central cargo hatch coaming + wooden deck cross-planks
    deckParts.push(makeTransformed(new THREE.BoxGeometry(2.35, 0.42, 3.2), [0, 1.78, 2.15]));
    for (let k = -1; k <= 1; k++) {
      deckParts.push(makeTransformed(new THREE.BoxGeometry(2.25, 0.08, 0.42), [0, 2.02, 2.15 + k * 0.96]));
    }
    // Stacked cargo amphorae on foredeck
    const ampOffsets: Array<[number, number, number]> = [
      [-0.78, 1.62, 4.25],
      [-0.26, 1.62, 4.38],
      [0.26, 1.62, 4.32],
      [0.78, 1.62, 4.22],
      [-0.42, 1.62, 4.82],
      [0.42, 1.62, 4.82],
    ];
    for (const [ax, ay, az] of ampOffsets) {
      terraParts.push(makeTransformed(makeCompactAmphora(7), [ax, ay, az], [0.06, ax, 0], [0.92, 0.92, 0.92]));
    }
    // Bronze mast collar, stem collar & slung bow anchor
    bronzeParts.push(
      makeTransformed(new THREE.CylinderGeometry(0.24, 0.25, 0.22, 10), [0, 2.05, 0.35]),
      makeTransformed(new THREE.CylinderGeometry(0.20, 0.20, 0.28, 8), [0, 3.05, 7.62], [0.22, 0, 0]),
      makeTransformed(new THREE.TorusGeometry(0.18, 0.04, 6, 10), [1.35, 2.05, 6.25], [0, Math.PI * 0.38, 0]),
      makeSegmentTube([1.35, 1.92, 6.25], [1.45, 0.92, 6.18], 0.045, 0.04, 5),
      makeSegmentTube([1.15, 0.98, 6.32], [1.75, 0.98, 6.02], 0.042, 0.042, 5)
    );
    // Standing rigging: forestay, backstay & 2 shrouds per side (merged into linen)
    const rigging: THREE.BufferGeometry[] = [
      makeSegmentTube([0, 9.25, 0.35], [0, 3.6, 7.45], 0.042, 0.042, 5),
      makeSegmentTube([0, 9.25, 0.35], [0, 3.7, -7.25], 0.042, 0.042, 5),
      makeSegmentTube([0, 9.25, 0.35], [0, 5.65, 7.38], 0.035, 0.035, 4),
      makeSegmentTube([-0.15, 8.8, 0.35], [-2.42, 1.95, -0.35], 0.035, 0.035, 4),
      makeSegmentTube([-0.15, 8.8, 0.35], [-2.38, 1.95, 0.95], 0.035, 0.035, 4),
      makeSegmentTube([0.15, 8.8, 0.35], [2.42, 1.95, -0.35], 0.035, 0.035, 4),
      makeSegmentTube([0.15, 8.8, 0.35], [2.38, 1.95, 0.95], 0.035, 0.035, 4),
    ];
    for (const r of rigging) {
      sailParts.push(r.clone());
      furledParts.push(r);
    }
    // Steering oar frame cross-beams
    hullParts.push(
      makeSegmentTube([-2.15, 1.68, -5.0], [2.15, 1.68, -5.0], 0.08, 0.08, 5),
      makeTransformed(new THREE.BoxGeometry(0.18, 0.52, 0.18), [-2.18, 1.85, -5.0]),
      makeTransformed(new THREE.BoxGeometry(0.18, 0.52, 0.18), [2.18, 1.85, -5.0])
    );
  }

  return {
    hullTimber: mergeNormalized(hullParts),
    deckTimber: mergeNormalized(deckParts),
    terracotta: mergeOptional(terraParts),
    bronze: mergeOptional(bronzeParts),
    linenSailing: mergeNormalized(sailParts),
    linenFurled: mergeNormalized(furledParts),
  };
}

function buildActuariaLod(isLod1: boolean): VesselLodGeometries {
  const m = VESSEL_METRICS.actuaria;
  const { hull, deck } = buildLoftedRomanHull({
    length: m.length,
    beam: m.beam,
    freeboardMid: 1.24,
    sheerStern: 0.78,
    sheerBow: 0.68,
    draft: m.draft,
    deckRecess: isLod1 ? 0.14 : 0.24,
    bulwarkThick: 0.18,
    bowSharpness: 1.55,
    sternFullness: 1.18,
    stations: isLod1 ? 7 : 16,
    girthSteps: isLod1 ? 6 : 10,
    waleOffsets: isLod1 ? undefined : [0.85],
    keelHeight: 0.17,
    includeInnerBulwark: !isLod1,
  });

  const hullParts: THREE.BufferGeometry[] = [hull];
  const deckParts: THREE.BufferGeometry[] = [deck];
  const bronzeParts: THREE.BufferGeometry[] = [];
  const sailParts: THREE.BufferGeometry[] = [];
  const furledParts: THREE.BufferGeometry[] = [];
  const oarsDeployedParts: THREE.BufferGeometry[] = [];
  const oarsStowedParts: THREE.BufferGeometry[] = [];

  // Extended cutwater bow stem + curved sternpost
  hullParts.push(
    makeCurvedTimber(
      [
        [0, 0.45, 5.55],
        [0, 1.45, 6.28],
        [0, 2.35, 6.08],
      ],
      isLod1 ? 0.11 : 0.12,
      isLod1 ? 4 : 8,
      isLod1 ? 4 : 6
    ),
    makeCurvedTimber(
      [
        [0, 0.92, -5.48],
        [0, 2.25, -6.02],
        [0, 2.95, -5.52],
      ],
      isLod1 ? 0.11 : 0.12,
      isLod1 ? 4 : 9,
      isLod1 ? 4 : 6
    )
  );

  // Subtle aft helmsman's arched linen awning
  const aw = new THREE.CylinderGeometry(1.02, 1.02, 2.25, isLod1 ? 6 : 10, 1, true, 0, Math.PI);
  aw.rotateZ(Math.PI / 2);
  aw.rotateY(Math.PI / 2);
  aw.translate(0, 1.62, -3.65);
  sailParts.push(aw.clone());
  furledParts.push(aw);

  // Midship mast & shallow square sail
  hullParts.push(makeSegmentTube([0, 1.05, 0.35], [0, 7.15, 0.35], 0.14, 0.08, isLod1 ? 5 : 8));
  hullParts.push(makeSegmentTube([-2.75, 5.95, 0.48], [2.75, 5.95, 0.48], 0.072, 0.062, isLod1 ? 4 : 6));

  const mainSail = makeRomanSquareSail(5.1, 2.8, isLod1 ? 3 : 6, isLod1 ? 2 : 5, 0.72, !isLod1);
  makeTransformed(mainSail, [0, 4.45, 0.60]);
  sailParts.push(mainSail);
  furledParts.push(makeSegmentTube([-2.55, 5.80, 0.54], [2.55, 5.80, 0.54], 0.16, 0.16, isLod1 ? 5 : 7));

  // Twin steering oars
  makeSteeringOarParts(hullParts, deckParts, -1, [-1.32, 1.08, -4.15], 1.55, 0.78, !isLod1);
  makeSteeringOarParts(hullParts, deckParts, 1, [1.32, 1.08, -4.15], 1.55, 0.78, !isLod1);

  if (!isLod1) {
    // Bronze-sheathed cutwater ram / beak trim
    bronzeParts.push(
      makeTransformed(new THREE.BoxGeometry(0.18, 0.38, 0.72), [0, 0.35, 5.72], [-0.18, 0, 0])
    );
    // Fore-aft catwalk plank + 6 transverse rowing thwarts
    deckParts.push(makeTransformed(new THREE.BoxGeometry(0.46, 0.10, 6.2), [0, 1.24, 0.45]));
    for (let i = 0; i < 6; i++) {
      const tz = -1.95 + i * 0.92;
      const w = Math.max(1.55, 2.75 - Math.abs(tz) * 0.24);
      deckParts.push(makeTransformed(new THREE.BoxGeometry(w, 0.08, 0.32), [0, 1.08, tz]));
      // Banked side oars (deployed angled into sea when sailing, stowed inboard when moored)
      for (const side of [-1, 1] as const) {
        const gunX = side * (w * 0.5 + 0.05);
        oarsDeployedParts.push(
          makeSegmentTube([side * 0.45, 1.18, tz + 0.05], [side * 2.85, -0.05, tz - 0.58], 0.036, 0.028, 4)
        );
        const blade = new THREE.BoxGeometry(0.24, 0.04, 0.62);
        makeTransformed(blade, [side * 2.75, -0.02, tz - 0.56], [0.18, side * 0.22, 0]);
        oarsDeployedParts.push(blade);

        oarsStowedParts.push(
          makeSegmentTube([gunX * 0.88, 1.28, tz - 0.35], [gunX * 0.88, 1.28, tz + 0.85], 0.032, 0.026, 4)
        );
      }
    }
    // Awning frame poles
    for (const side of [-1, 1] as const) {
      hullParts.push(
        makeSegmentTube([side * 1.02, 1.15, -2.55], [side * 1.02, 1.72, -2.55], 0.04, 0.04, 4),
        makeSegmentTube([side * 1.02, 1.15, -4.72], [side * 1.02, 1.72, -4.72], 0.04, 0.04, 4)
      );
    }
    // Standing stays
    const rigging: THREE.BufferGeometry[] = [
      makeSegmentTube([0, 6.85, 0.35], [0, 2.25, 5.98], 0.03, 0.03, 4),
      makeSegmentTube([0, 6.85, 0.35], [0, 2.35, -5.52], 0.03, 0.03, 4),
      makeSegmentTube([-0.08, 6.6, 0.35], [-1.46, 1.26, 0.25], 0.026, 0.026, 4),
      makeSegmentTube([0.08, 6.6, 0.35], [1.46, 1.26, 0.25], 0.026, 0.026, 4),
    ];
    for (const r of rigging) {
      sailParts.push(r.clone());
      furledParts.push(r);
    }
  }

  return {
    hullTimber: mergeNormalized(hullParts),
    deckTimber: mergeNormalized(deckParts),
    terracotta: null,
    bronze: mergeOptional(bronzeParts),
    linenSailing: mergeNormalized(sailParts),
    linenFurled: mergeNormalized(furledParts),
    oarsDeployed: mergeOptional(oarsDeployedParts),
    oarsStowed: mergeOptional(oarsStowedParts),
  };
}

function buildHoriaLod(isLod1: boolean): VesselLodGeometries {
  const m = VESSEL_METRICS.horia;
  const { hull, deck } = buildLoftedRomanHull({
    length: m.length,
    beam: m.beam,
    freeboardMid: 0.86,
    sheerStern: 0.42,
    sheerBow: 0.48,
    draft: m.draft,
    deckRecess: isLod1 ? 0.12 : 0.22,
    bulwarkThick: 0.12,
    bowSharpness: 1.28,
    sternFullness: 1.18,
    stations: isLod1 ? 6 : 14,
    girthSteps: isLod1 ? 6 : 8,
    waleOffsets: isLod1 ? undefined : [0.9],
    keelHeight: 0.11,
    includeInnerBulwark: !isLod1,
  });

  const hullParts: THREE.BufferGeometry[] = [hull];
  const deckParts: THREE.BufferGeometry[] = [deck];
  const terraParts: THREE.BufferGeometry[] = [];
  const sailParts: THREE.BufferGeometry[] = [];
  const furledParts: THREE.BufferGeometry[] = [];
  const oarsDeployedParts: THREE.BufferGeometry[] = [];
  const oarsStowedParts: THREE.BufferGeometry[] = [];

  // Short double-ended stem/stern posts
  hullParts.push(
    makeCurvedTimber([[0, 0.55, 2.98], [0, 1.48, 3.22]], 0.068, 3, isLod1 ? 4 : 5),
    makeCurvedTimber([[0, 0.55, -2.98], [0, 1.42, -3.18]], 0.068, 3, isLod1 ? 4 : 5)
  );

  // Short raked fishing mast + sprit/yard
  hullParts.push(makeSegmentTube([0, 0.65, 0.22], [0, 4.45, -0.05], 0.088, 0.052, isLod1 ? 4 : 6));
  hullParts.push(makeSegmentTube([-1.58, 3.85, 0.12], [1.58, 3.85, 0.12], 0.044, 0.038, isLod1 ? 4 : 5));

  const mainSail = makeRomanSquareSail(2.95, 2.05, isLod1 ? 2 : 5, isLod1 ? 2 : 4, 0.45, !isLod1);
  makeTransformed(mainSail, [0, 2.82, 0.22]);
  sailParts.push(mainSail);
  furledParts.push(makeSegmentTube([-1.45, 3.74, 0.16], [1.45, 3.74, 0.16], 0.10, 0.10, isLod1 ? 4 : 6));

  // Starboard quarter steering oar
  makeSteeringOarParts(hullParts, deckParts, 1, [0.76, 0.72, -2.18], 1.15, 0.52, !isLod1);

  if (!isLod1) {
    // 3 transverse rowing thwarts
    for (const tz of [-1.05, 0.15, 1.25]) {
      const w = tz === 0.15 ? 1.82 : 1.52;
      deckParts.push(makeTransformed(new THREE.BoxGeometry(w, 0.065, 0.28), [0, 0.74, tz]));
    }
    // Wooden fish crate/basket & small terracotta water jar
    deckParts.push(makeTransformed(new THREE.CylinderGeometry(0.28, 0.22, 0.34, 8), [-0.36, 0.85, -1.62]));
    terraParts.push(makeTransformed(makeCompactAmphora(6), [0.38, 0.68, -1.55], [0.1, 0, 0.05], [0.62, 0.62, 0.62]));
    // 1 pair of rowing oars
    for (const side of [-1, 1] as const) {
      oarsDeployedParts.push(
        makeSegmentTube([side * 0.32, 0.82, 0.18], [side * 2.05, -0.04, -0.35], 0.028, 0.022, 4)
      );
      oarsStowedParts.push(
        makeSegmentTube([side * 0.72, 0.90, -0.85], [side * 0.72, 0.90, 1.15], 0.026, 0.022, 4)
      );
    }
  }

  return {
    hullTimber: mergeNormalized(hullParts),
    deckTimber: mergeNormalized(deckParts),
    terracotta: mergeOptional(terraParts),
    bronze: null,
    linenSailing: mergeNormalized(sailParts),
    linenFurled: mergeNormalized(furledParts),
    oarsDeployed: mergeOptional(oarsDeployedParts),
    oarsStowed: mergeOptional(oarsStowedParts),
  };
}

export function createVesselGeometryLibrary(): VesselGeometryLibrary {
  return {
    corbita: { lod0: buildCorbitaLod(false), lod1: buildCorbitaLod(true) },
    actuaria: { lod0: buildActuariaLod(false), lod1: buildActuariaLod(true) },
    horia: { lod0: buildHoriaLod(false), lod1: buildHoriaLod(true) },
  };
}

function disposeLod(lod: VesselLodGeometries): void {
  lod.hullTimber.dispose();
  lod.deckTimber.dispose();
  lod.terracotta?.dispose();
  lod.bronze?.dispose();
  lod.linenSailing.dispose();
  lod.linenFurled.dispose();
  lod.oarsDeployed?.dispose();
  lod.oarsStowed?.dispose();
}

export function disposeVesselGeometryLibrary(lib: VesselGeometryLibrary): void {
  for (const key of Object.keys(lib) as VesselVariant[]) {
    disposeLod(lib[key].lod0);
    disposeLod(lib[key].lod1);
  }
}
