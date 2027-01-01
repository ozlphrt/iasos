import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { twoScaleNoise2D } from './seededNoise.ts';

/**
 * Reusable sculpted classical architectural geometry builders (cached & disposed by caller).
 * Replaces crude boxes/cylinders with authentic profiles while preserving exact
 * monument bounding dimensions and collider envelopes.
 */

/** Molded Attic-Ionic column base (lower torus, concave scotia, upper torus & fillet). */
export function createAtticBaseGeometry(detail: 'balanced' | 'high' = 'high'): THREE.LatheGeometry {
  const pts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.45, 0.0),
    new THREE.Vector2(0.465, 0.03),
    new THREE.Vector2(0.455, 0.07),
    new THREE.Vector2(0.42, 0.095),
    new THREE.Vector2(0.37, 0.115),
    new THREE.Vector2(0.345, 0.145), // concave scotia
    new THREE.Vector2(0.365, 0.175),
    new THREE.Vector2(0.405, 0.195), // upper torus
    new THREE.Vector2(0.41, 0.22),
    new THREE.Vector2(0.38, 0.245),
    new THREE.Vector2(0.355, 0.26), // fillet
    new THREE.Vector2(0.0, 0.26),
  ];
  const geo = new THREE.LatheGeometry(pts, detail === 'high' ? 36 : 18);
  geo.computeVertexNormals();
  return geo;
}

/** Tapered classical column shaft with subtle entasis bulge, bottom apophyge & necking astragal. */
export function createEntasisColumnShaftGeometry(
  height = 3.85,
  detail: 'balanced' | 'high' = 'high'
): THREE.LatheGeometry {
  const baseR = 0.34;
  const topR = 0.28;
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(baseR + 0.03, 0.0), // apophyge flare
    new THREE.Vector2(baseR + 0.01, 0.08),
  ];
  const segs = detail === 'high' ? 12 : 7;
  for (let i = 1; i < segs; i++) {
    const t = i / segs;
    const y = 0.08 + t * (height - 0.18);
    // Classical entasis: slight convex swell peaking around t = 0.35
    const linearR = baseR + (topR - baseR) * t;
    const entasis = Math.sin(t * Math.PI) * 0.018;
    pts.push(new THREE.Vector2(linearR + entasis, y));
  }
  pts.push(new THREE.Vector2(topR + 0.005, height - 0.1));
  pts.push(new THREE.Vector2(topR + 0.03, height - 0.06)); // astragal ring
  pts.push(new THREE.Vector2(topR + 0.015, height));
  pts.push(new THREE.Vector2(0.0, height));

  const geo = new THREE.LatheGeometry(pts, detail === 'high' ? 40 : 28);
  geo.computeVertexNormals();
  return geo;
}

/** Curved echinus / ovolo capital profile matching Ionic/Doric transitional proportions. */
export function createClassicalCapitalGeometry(detail: 'balanced' | 'high' = 'high'): THREE.LatheGeometry {
  const pts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.295, 0.0),
    new THREE.Vector2(0.32, 0.045),
    new THREE.Vector2(0.38, 0.11), // echinus flare
    new THREE.Vector2(0.425, 0.18),
    new THREE.Vector2(0.435, 0.215),
    new THREE.Vector2(0.41, 0.24),
    new THREE.Vector2(0.0, 0.24),
  ];
  const geo = new THREE.LatheGeometry(pts, detail === 'high' ? 36 : 18);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Corinthian bell-calathus capital with two tiered acanthus flare collars (Source A/C:
 * Roman Agora W/E porticoes use Corinthian order, NOT generic Doric!).
 */
export function createCorinthianCapitalGeometry(
  height = 0.44,
  detail: 'balanced' | 'high' = 'high'
): THREE.BufferGeometry {
  const isHigh = detail === 'high';
  const pts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.285, 0.0),
    new THREE.Vector2(0.315, height * 0.12), // astragal collar
    new THREE.Vector2(0.305, height * 0.20),
    new THREE.Vector2(0.355, height * 0.34), // lower acanthus tier flare
    new THREE.Vector2(0.335, height * 0.44),
    new THREE.Vector2(0.405, height * 0.64), // upper acanthus leaf flare
    new THREE.Vector2(0.390, height * 0.74),
    new THREE.Vector2(0.445, height * 0.90), // volute lip
    new THREE.Vector2(0.455, height),
    new THREE.Vector2(0.0, height),
  ];
  const bell = new THREE.LatheGeometry(pts, isHigh ? 32 : 16);
  bell.computeVertexNormals();

  // Two rings of 8 acanthus leaves (curled ellipsoid blades) + 4 corner volute horns
  const leafW = isHigh ? 12 : 5;
  const leafH = isHigh ? 8 : 4;
  const parts: THREE.BufferGeometry[] = [bell];
  const addLeaf = (angle: number, radius: number, y: number, w: number, h: number, tilt: number) => {
    const leaf = new THREE.SphereGeometry(1, leafW, leafH);
    leaf.scale(w, h, w * 0.38);
    leaf.rotateX(tilt);
    leaf.translate(0, y, radius);
    leaf.rotateY(angle);
    parts.push(leaf);
  };
  for (let i = 0; i < 8; i++) {
    addLeaf((i / 8) * Math.PI * 2, 0.34, height * 0.30, height * 0.17, height * 0.27, -0.16);
    addLeaf(((i + 0.5) / 8) * Math.PI * 2, 0.40, height * 0.56, height * 0.15, height * 0.25, -0.34);
  }
  for (let i = 0; i < 4; i++) {
    const horn = new THREE.SphereGeometry(1, leafW, leafH);
    horn.scale(height * 0.15, height * 0.15, height * 0.26);
    horn.rotateX(-0.5);
    horn.translate(0, height * 0.9, 0.43);
    horn.rotateY(Math.PI / 4 + (i * Math.PI) / 2);
    parts.push(horn);
  }
  const geo = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  geo.computeVertexNormals();
  return geo;
}

/**
 * Trapezoidal rubble-core harbour breakwater mole (HB-07: 20 m seabed base tapering up
 * to HB-08: 5 m top deck width). Oriented along X axis, bottom at y = 0, top at y = height.
 */
export function createTrapezoidalMoleGeometry(
  lengthX: number,
  baseWidthZ: number,
  topWidthZ: number,
  height: number
): THREE.BufferGeometry {
  const hb = baseWidthZ * 0.5;
  const ht = topWidthZ * 0.5;
  const b = 0.08;
  const shape = new THREE.Shape();
  shape.moveTo(-hb + b, b);
  shape.lineTo(hb - b, b);
  shape.lineTo(ht - b, Math.max(b + 0.2, height - b));
  shape.lineTo(-ht + b, Math.max(b + 0.2, height - b));
  shape.closePath();

  const innerLen = Math.max(0.5, lengthX - 2 * b);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerLen,
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -innerLen * 0.5);
  geo.rotateY(Math.PI / 2);
  geo.clearGroups();
  geo.computeVertexNormals();
  return geo;
}

/**
 * True two-slope pitched gable roof extruded along X axis (centered at X=0, Y=0 base, Z=0 ridge).
 * Features chamfered eave fascias, flat ridge cap & edge bevels so no razor-sharp edges catch sky.
 */
export function createPitchedGableRoofGeometry(
  widthX: number,
  depthZ: number,
  ridgeHeight: number,
  overhang = 0.35
): THREE.BufferGeometry {
  const hz = depthZ / 2 + overhang;
  const wx = widthX + overhang * 2;
  const eaveT = Math.min(0.14, Math.max(0.05, ridgeHeight * 0.12));
  const ridgeB = Math.min(0.075, ridgeHeight * 0.07, hz * 0.045);
  const b = Math.min(0.062, eaveT * 0.48, wx * 0.025);
  const hzIn = Math.max(0.1, hz - b);
  const shape = new THREE.Shape();
  shape.moveTo(-hzIn, b);
  shape.lineTo(hzIn, b);
  shape.lineTo(hzIn, Math.max(b + 0.01, eaveT));
  shape.lineTo(ridgeB, Math.max(eaveT + 0.02, ridgeHeight - b));
  shape.lineTo(-ridgeB, Math.max(eaveT + 0.02, ridgeHeight - b));
  shape.lineTo(-hzIn, Math.max(b + 0.01, eaveT));
  shape.closePath();

  const innerLen = Math.max(0.1, wx - 2 * b);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerLen,
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: 3,
  });
  // Extrude runs along +Z; rotate so ridge runs along X axis
  geo.translate(0, 0, -innerLen * 0.5);
  geo.rotateY(Math.PI / 2);
  geo.clearGroups();
  geo.computeVertexNormals();
  smoothBevelNormals(geo, 0.48);
  return geo;
}

/**
 * Sloped portico shed roof pitching downward along -Z from backHeight (+Z) to frontHeight (-Z).
 * Extruded along X axis, centered at (0, 0, 0) in X/Z with bottom at y = 0, beveled on all edges.
 */
export function createShedRoofGeometry(
  lengthX: number,
  depthZ: number,
  backHeight: number,
  frontHeight: number
): THREE.BufferGeometry {
  const hz = depthZ / 2;
  const thickness = 0.24;
  const b = Math.min(0.060, thickness * 0.26, depthZ * 0.04);
  const hzIn = Math.max(0.1, hz - b);
  const shape = new THREE.Shape();
  shape.moveTo(-hzIn, b);
  shape.lineTo(hzIn, b);
  shape.lineTo(hzIn, Math.max(b + 0.02, frontHeight + thickness - b));
  shape.lineTo(-hzIn, Math.max(b + 0.02, backHeight + thickness - b));
  shape.closePath();

  const innerLen = Math.max(0.1, lengthX - 2 * b);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerLen,
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: 3,
  });
  geo.translate(0, 0, -innerLen * 0.5);
  geo.rotateY(Math.PI / 2);
  geo.clearGroups();
  geo.computeVertexNormals();
  smoothBevelNormals(geo, 0.48);
  return geo;
}

/** Classical triangular pediment tympanum facing +/-Z with chamfered eave corners & apex. */
export function createPedimentTriangleGeometry(
  widthX: number,
  heightY: number,
  depthZ = 0.72
): THREE.BufferGeometry {
  const hx = widthX / 2;
  const b = Math.min(0.055, depthZ * 0.12, heightY * 0.06);
  const eaveH = Math.min(0.09, heightY * 0.08);
  const apexB = Math.min(0.08, widthX * 0.012);
  const shape = new THREE.Shape();
  shape.moveTo(-hx + b, b);
  shape.lineTo(hx - b, b);
  shape.lineTo(hx - b, Math.max(b + 0.01, eaveH));
  shape.lineTo(apexB, Math.max(eaveH + 0.02, heightY - b));
  shape.lineTo(-apexB, Math.max(eaveH + 0.02, heightY - b));
  shape.lineTo(-hx + b, Math.max(b + 0.01, eaveH));
  shape.closePath();

  const innerDepth = Math.max(0.06, depthZ - 2 * b);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerDepth,
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -innerDepth * 0.5);
  geo.clearGroups();
  geo.computeVertexNormals();
  return geo;
}

/**
 * R6: Properly framed classical pediment with recessed triangular tympanum, solid rear closure,
 * projecting horizontal geison cornice, and projecting left/right raking geison mouldings.
 * Faces +/-Z with bottom at y = 0, centered in X and Z.
 */
export function createClassicalFramedPedimentGeometry(
  widthX: number,
  heightY: number,
  depthZ = 1.0,
  frameDepth = 0.28
): THREE.BufferGeometry {
  const hx = widthX * 0.5;
  const geisonH = Math.max(0.14, Math.min(0.28, heightY * 0.14));
  const rakingW = Math.max(0.16, Math.min(0.32, heightY * 0.15));
  const tympDepth = Math.max(0.20, depthZ - frameDepth * 0.5);
  const parts: THREE.BufferGeometry[] = [];

  // 1. Solid recessed triangular tympanum backing spanning full rear depth so oblique angles never show gaps
  const tymp = createPedimentTriangleGeometry(widthX - 0.12, heightY - 0.06, tympDepth);
  tymp.translate(0, 0.04, -frameDepth * 0.25);
  parts.push(tymp.index ? tymp.toNonIndexed() : tymp);

  // 2. Projecting horizontal geison cornice beam across full pediment width
  const horiz = new RoundedBoxGeometry(widthX + 0.36, geisonH, depthZ + 0.18, 2, Math.min(0.04, geisonH * 0.2));
  horiz.translate(0, geisonH * 0.5, 0.05);
  parts.push(horiz.index ? horiz.toNonIndexed() : horiz);

  // 3. Projecting left & right raking geison mouldings matching true roof pitch
  const slopeRun = hx + 0.12;
  const slopeRise = heightY - geisonH * 0.4;
  const slopeLen = Math.hypot(slopeRun, slopeRise) + 0.18;
  const slopeAng = Math.atan2(slopeRise, slopeRun);
  for (const sgn of [-1, 1]) {
    const beam = new RoundedBoxGeometry(slopeLen, rakingW, depthZ + 0.22, 2, Math.min(0.04, rakingW * 0.18));
    beam.rotateZ(-sgn * slopeAng);
    beam.translate(sgn * (slopeRun * 0.5), geisonH * 0.45 + slopeRise * 0.5 + rakingW * 0.32, 0.06);
    parts.push(beam.index ? beam.toNonIndexed() : beam);
  }

  const normalized = parts.map((g) => {
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    if (!g.getAttribute('uv')) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2));
    }
    for (const k of Object.keys(g.attributes)) {
      if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    }
    return g;
  });
  const merged = mergeGeometries(normalized, false);
  parts.forEach((p) => p.dispose());
  normalized.forEach((p) => { if (!parts.includes(p)) p.dispose(); });
  if (!merged) throw new Error('Failed to merge classical framed pediment geometry');
  merged.computeVertexNormals();
  return merged;
}

/**
 * True extruded semicircular Roman stone arch bay (centered in X and Z, base at y = 0).
 * Used for the 1st c. CE Northern Aqueduct (E15) and Mainland Mausoleum arcaded enclosure (E15).
 */
export function createRomanArchBayGeometry(
  bayWidth: number,
  pierWidth: number,
  archHeight: number,
  totalHeight: number,
  depth: number
): THREE.BufferGeometry {
  const hw = bayWidth * 0.5;
  const openingW = Math.max(0.4, bayWidth - pierWidth);
  const r = openingW * 0.5;
  const springY = Math.max(0.2, archHeight - r);

  const shape = new THREE.Shape();
  shape.moveTo(-hw, 0);
  shape.lineTo(hw, 0);
  shape.lineTo(hw, totalHeight);
  shape.lineTo(-hw, totalHeight);
  shape.closePath();

  const hole = new THREE.Path();
  hole.moveTo(-r, 0);
  hole.lineTo(-r, springY);
  hole.absarc(0, springY, r, Math.PI, 0, true);
  hole.lineTo(r, 0);
  hole.closePath();
  shape.holes.push(hole);

  const b = Math.min(0.11, pierWidth * 0.085, depth * 0.085);
  const innerDepth = Math.max(0.08, depth - 2 * b);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerDepth,
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: 3,
    curveSegments: 32,
  });
  geo.translate(0, 0, -innerDepth * 0.5);
  geo.clearGroups();
  geo.computeVertexNormals();
  smoothBevelNormals(geo, 0.55);
  return geo;
}

/** Sculpted Roman terracotta amphora profile for Agora & harbour dressing. */
export function createAmphoraGeometry(): THREE.LatheGeometry {
  const pts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.04, 0.02),
    new THREE.Vector2(0.075, 0.14),
    new THREE.Vector2(0.165, 0.34),
    new THREE.Vector2(0.195, 0.48), // shoulder
    new THREE.Vector2(0.15, 0.58),
    new THREE.Vector2(0.068, 0.65), // neck
    new THREE.Vector2(0.065, 0.78),
    new THREE.Vector2(0.095, 0.83), // flared lip
    new THREE.Vector2(0.078, 0.84),
    new THREE.Vector2(0.0, 0.82),
  ];
  const geo = new THREE.LatheGeometry(pts, 28);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Closed solid terrain-conforming ashlar fortification wall ribbon.
 * Follows terrain elevation every `<= stepMeters` with deeply anchored foundations
 * (terrainY - 4.5 m) and top wall-walk at terrainY + wallHeight plus a raised outer parapet lip
 * (+0.65 m high, 0.55 m thick). Never floats, never sinks below terrain!
 */
export interface WallRibbonOptions {
  baseOffsetY?: number;
  hasParapet?: boolean;
  outwardSign?: 1 | -1;
  startJoinDir?: [number, number];
  endJoinDir?: [number, number];
  startHeight?: number;
  endHeight?: number;
}

function smoothBevelNormals(geo: THREE.BufferGeometry, cosThreshold = 0.52): void {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const nrm = geo.attributes.normal as THREE.BufferAttribute;
  if (!pos || !nrm) return;
  const buckets = new Map<string, number[]>();
  for (let i = 0; i < pos.count; i++) {
    const key = `${Math.round(pos.getX(i) * 200)},${Math.round(pos.getY(i) * 200)},${Math.round(pos.getZ(i) * 200)}`;
    let list = buckets.get(key);
    if (!list) {
      list = [];
      buckets.set(key, list);
    }
    list.push(i);
  }
  const out = new Float32Array(nrm.array.length);
  for (const list of buckets.values()) {
    for (let a = 0; a < list.length; a++) {
      const i = list[a];
      const nix = nrm.getX(i), niy = nrm.getY(i), niz = nrm.getZ(i);
      let sx = 0, sy = 0, sz = 0;
      for (let b = 0; b < list.length; b++) {
        const j = list[b];
        const njx = nrm.getX(j), njy = nrm.getY(j), njz = nrm.getZ(j);
        if (nix * njx + niy * njy + niz * njz >= cosThreshold) {
          sx += njx;
          sy += njy;
          sz += njz;
        }
      }
      const len = Math.hypot(sx, sy, sz) || 1;
      out[i * 3] = sx / len;
      out[i * 3 + 1] = sy / len;
      out[i * 3 + 2] = sz / len;
    }
  }
  (nrm.array as Float32Array).set(out);
  nrm.needsUpdate = true;
}

export function createTerrainConformingWallGeometry(
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  wallHeight: number,
  thickness: number,
  sampleHeight: (x: number, z: number) => number,
  stepMeters = 6,
  options?: WallRibbonOptions
): THREE.BufferGeometry {
  const baseOffsetY = options?.baseOffsetY;
  const hasParapet = options?.hasParapet ?? true;
  const outwardSign = options?.outwardSign ?? 1;
  const startJoinDir = options?.startJoinDir;
  const endJoinDir = options?.endJoinDir;
  const startH = options?.startHeight ?? wallHeight;
  const endH = options?.endHeight ?? wallHeight;
  const dx = x2 - x1;
  const dz = z2 - z1;
  const totalLen = Math.hypot(dx, dz);
  const segs = Math.max(4, Math.ceil(totalLen / stepMeters));
  const dirX = dx / totalLen;
  const dirZ = dz / totalLen;
  // Perpendicular normal oriented outward when outwardSign = -1 on clockwise loops
  const nx = -dirZ * outwardSign;
  const nz = dirX * outwardSign;
  const computeMiter = (connDir?: [number, number]): [number, number] => {
    if (!connDir) return [nx, nz];
    const cl = Math.hypot(connDir[0], connDir[1]) || 1;
    const cdx = connDir[0] / cl;
    const cdz = connDir[1] / cl;
    const cnx = -cdz * outwardSign;
    const cnz = cdx * outwardSign;
    const bx = nx + cnx;
    const bz = nz + cnz;
    const bl = Math.hypot(bx, bz);
    if (bl < 1e-4) return [nx, nz];
    const mx = bx / bl;
    const mz = bz / bl;
    const cosHalf = Math.max(0.55, mx * nx + mz * nz);
    return [mx / cosHalf, mz / cosHalf];
  };
  const startMiter = computeMiter(startJoinDir);
  const endMiter = computeMiter(endJoinDir);
  const ht = thickness * 0.5;
  const parapetT = 0.55;
  const parapetH = hasParapet ? 0.65 : 0.0;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const pushOrientedQuad = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    d: [number, number, number],
    ua: number, ub: number, va: number, vb: number,
    expNx: number, expNy: number, expNz: number
  ) => {
    const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
    const acx = c[0] - a[0], acy = c[1] - a[1], acz = c[2] - a[2];
    const fnx = aby * acz - abz * acy;
    const fny = abz * acx - abx * acz;
    const fnz = abx * acy - aby * acx;
    const base = positions.length / 3;
    positions.push(...a, ...b, ...c, ...d);
    uvs.push(ua, va, ub, va, ub, vb, ua, vb);
    if (fnx * expNx + fny * expNy + fnz * expNz >= 0) {
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    } else {
      indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
    }
  };

  const ec = Math.min(0.14, totalLen * 0.08, thickness * 0.18);

  // Helper: 3-axis beveled merlon sitting cleanly on the parapet top (all 4 vertical corners + top 4 edges chamfered)
  const pushBeveledMerlon = (
    mx1: number, mz1: number, mx2: number, mz2: number,
    ym1: number, ym2: number, mH: number,
    pOffVal: number, uA: number, uB: number
  ) => {
    const mLen = Math.hypot(mx2 - mx1, mz2 - mz1);
    const pThick = ht - pOffVal;
    const mb = Math.min(0.105, mLen * 0.24, pThick * 0.24, mH * 0.24);
    // Inward-shifted start/end along wall axis
    const sx1 = mx1 + dirX * mb, sz1 = mz1 + dirZ * mb;
    const sx2 = mx2 - dirX * mb, sz2 = mz2 - dirZ * mb;
    const oFull = ht, iFull = pOffVal;
    const oIn = ht - mb, iIn = pOffVal + mb;
    const y1T = ym1 + mH, y2T = ym2 + mH;
    const y1B = y1T - mb, y2B = y2T - mb;
    const pt = (px: number, py: number, pz: number, nOff: number): [number, number, number] => [px + nx * nOff, py, pz + nz * nOff];

    // 8 lower chamfer-ring vertices (bottom & top-bevel shoulder)
    const b0 = pt(sx1, ym1, sz1, oFull), b1 = pt(sx2, ym2, sz2, oFull);
    const b2 = pt(mx2, ym2, mz2, oIn),   b3 = pt(mx2, ym2, mz2, iIn);
    const b4 = pt(sx2, ym2, sz2, iFull), b5 = pt(sx1, ym1, sz1, iFull);
    const b6 = pt(mx1, ym1, mz1, iIn),   b7 = pt(mx1, ym1, mz1, oIn);

    const s0 = pt(sx1, y1B, sz1, oFull), s1 = pt(sx2, y2B, sz2, oFull);
    const s2 = pt(mx2, y2B, mz2, oIn),   s3 = pt(mx2, y2B, mz2, iIn);
    const s4 = pt(sx2, y2B, sz2, iFull), s5 = pt(sx1, y1B, sz1, iFull);
    const s6 = pt(mx1, y1B, mz1, iIn),   s7 = pt(mx1, y1B, mz1, oIn);

    // 4 vertical faces + 4 vertical 45-deg corner bevels
    pushOrientedQuad(b0, b1, s1, s0, uA, uB, 0, 0.35, nx, 0, nz);
    pushOrientedQuad(b1, b2, s2, s1, 0, 0.06, 0, 0.35, nx + dirX, 0, nz + dirZ);
    pushOrientedQuad(b2, b3, s3, s2, 0, 0.25, 0, 0.35, dirX, 0, dirZ);
    pushOrientedQuad(b3, b4, s4, s3, 0, 0.06, 0, 0.35, -nx + dirX, 0, -nz + dirZ);
    pushOrientedQuad(b4, b5, s5, s4, uB, uA, 0, 0.35, -nx, 0, -nz);
    pushOrientedQuad(b5, b6, s6, s5, 0, 0.06, 0, 0.35, -nx - dirX, 0, -nz - dirZ);
    pushOrientedQuad(b6, b7, s7, s6, 0, 0.25, 0, 0.35, -dirX, 0, -dirZ);
    pushOrientedQuad(b7, b0, s0, s7, 0, 0.06, 0, 0.35, nx - dirX, 0, nz - dirZ);

    // Recessed flat top cap + 45-deg top perimeter bevel band
    const t0 = pt(sx1, y1T, sz1, oIn), t1 = pt(sx2, y2T, sz2, oIn);
    const t2 = pt(sx2, y2T, sz2, iIn), t3 = pt(sx1, y1T, sz1, iIn);
    pushOrientedQuad(s0, s1, t1, t0, uA, uB, 0, 0.06, nx, 1, nz);
    pushOrientedQuad(s2, s3, t2, t1, 0, 0.25, 0, 0.06, dirX, 1, dirZ);
    pushOrientedQuad(s4, s5, t3, t2, uB, uA, 0, 0.06, -nx, 1, -nz);
    pushOrientedQuad(s6, s7, t0, t3, 0, 0.25, 0, 0.06, -dirX, 1, -dirZ);
    pushOrientedQuad(s1, s2, t1, t1, 0, 0.05, 0, 0.05, nx + dirX, 1, nz + dirZ);
    pushOrientedQuad(s3, s4, t2, t2, 0, 0.05, 0, 0.05, -nx + dirX, 1, -nz + dirZ);
    pushOrientedQuad(s5, s6, t3, t3, 0, 0.05, 0, 0.05, -nx - dirX, 1, -nz - dirZ);
    pushOrientedQuad(s7, s0, t0, t0, 0, 0.05, 0, 0.05, nx - dirX, 1, nz - dirZ);
    pushOrientedQuad(t3, t0, t1, t2, uA, uB, 0, 0.22, 0, 1, 0);
  };

  const pushOrientedTri = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    ua: number, va: number, ub: number, vb: number, uc: number, vc: number,
    expNx: number, expNy: number, expNz: number
  ) => {
    const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
    const acx = c[0] - a[0], acy = c[1] - a[1], acz = c[2] - a[2];
    const fnx = aby * acz - abz * acy;
    const fny = abz * acx - abx * acz;
    const fnz = abx * acy - aby * acx;
    const base = positions.length / 3;
    positions.push(...a, ...b, ...c);
    uvs.push(ua, va, ub, vb, uc, vc);
    if (fnx * expNx + fny * expNy + fnz * expNz >= 0) {
      indices.push(base, base + 1, base + 2);
    } else {
      indices.push(base, base + 2, base + 1);
    }
  };

  const chFlat = Math.min(0.14, thickness * 0.18);
  const bPar = Math.min(0.12, parapetT * 0.24, parapetH * 0.24);
  const wbWalk = Math.min(0.13, thickness * 0.18);
  const pOff = ht - parapetT;
  const endInsetN = Math.min(ec, parapetT * 0.25);

  const ringPt = (
    px: number,
    py: number,
    pz: number,
    nOff: number,
    ox = nx,
    oz = nz
  ): [number, number, number] => [
    px + ox * nOff,
    py,
    pz + oz * nOff,
  ];

  // Uniform N=8 cross-section ring for flat lower wall courses (ordered outer-bottom -> top -> inner-bottom)
  const makeFlatRing = (
    px: number, pz: number, bot: number, mid: number, walk: number, insetN: number, insetY: number, ox = nx, oz = nz
  ): Array<[number, number, number]> => [
    ringPt(px, bot, pz, ht - insetN, ox, oz),
    ringPt(px, mid, pz, ht - insetN, ox, oz),
    ringPt(px, walk - chFlat - insetY * 0.3, pz, ht - insetN, ox, oz),
    ringPt(px, walk - insetY, pz, ht - chFlat - insetN * 0.5, ox, oz),
    ringPt(px, walk - insetY, pz, -(ht - chFlat - insetN * 0.5), ox, oz),
    ringPt(px, walk - chFlat - insetY * 0.3, pz, -(ht - insetN), ox, oz),
    ringPt(px, mid, pz, -(ht - insetN), ox, oz),
    ringPt(px, bot, pz, -(ht - insetN), ox, oz),
  ];

  // Uniform N=11 cross-section ring for parapet upper wall courses (ordered outer-bottom -> parapet -> walk -> inner-bottom)
  const makeParapetRing = (
    px: number, pz: number, bot: number, mid: number, walk: number, par: number, insetN: number, insetY: number, ox = nx, oz = nz
  ): Array<[number, number, number]> => [
    ringPt(px, bot, pz, ht - insetN, ox, oz),
    ringPt(px, mid, pz, ht - insetN, ox, oz),
    ringPt(px, par - bPar - insetY * 0.3, pz, ht - insetN, ox, oz),
    ringPt(px, par - insetY, pz, ht - bPar - insetN * 0.5, ox, oz),
    ringPt(px, par - insetY, pz, pOff + bPar + insetN * 0.35, ox, oz),
    ringPt(px, par - bPar - insetY * 0.3, pz, pOff + insetN * 0.35, ox, oz),
    ringPt(px, walk - insetY * 0.35, pz, pOff + insetN * 0.35, ox, oz),
    ringPt(px, walk - insetY * 0.6, pz, -(ht - wbWalk - insetN * 0.5), ox, oz),
    ringPt(px, walk - wbWalk - insetY * 0.3, pz, -(ht - insetN), ox, oz),
    ringPt(px, mid, pz, -(ht - insetN), ox, oz),
    ringPt(px, bot, pz, -(ht - insetN), ox, oz),
  ];

  const flatNormals: Array<[number, number, number]> = [
    [nx, 0, nz],
    [nx, 0, nz],
    [nx, 1, nz],
    [0, 1, 0],
    [-nx, 1, -nz],
    [-nx, 0, -nz],
    [-nx, 0, -nz],
  ];
  const flatVs = [0, 0.7, 1.4, 1.5, 2.0, 2.1, 2.8, 3.5];

  const parapetNormals: Array<[number, number, number]> = [
    [nx, 0, nz],
    [nx, 0, nz],
    [nx, 1, nz],
    [0, 1, 0],
    [-nx, 1, -nz],
    [-nx, 0, -nz],
    [0, 1, 0],
    [-nx, 1, -nz],
    [-nx, 0, -nz],
    [-nx, 0, -nz],
  ];
  const parapetVs = [0, 1.1, 2.2, 2.3, 2.5, 2.6, 2.85, 3.35, 3.45, 4.45, 5.45];

  const bridgeRings = (
    ringA: Array<[number, number, number]>,
    ringB: Array<[number, number, number]>,
    uA: number, uB: number,
    endBiasX = 0, endBiasZ = 0
  ) => {
    const normals = hasParapet ? parapetNormals : flatNormals;
    const vs = hasParapet ? parapetVs : flatVs;
    for (let k = 0; k < ringA.length - 1; k++) {
      const en = normals[k];
      pushOrientedQuad(
        ringA[k], ringB[k], ringB[k + 1], ringA[k + 1],
        uA, uB, vs[k], vs[k + 1],
        en[0] + endBiasX, en[1], en[2] + endBiasZ
      );
    }
  };

  // Watertight end-cap triangulation sharing 100% of ring vertices (ZERO T-junctions or corner holes!)
  const capRing = (ring: Array<[number, number, number]>, cDx: number, cDz: number) => {
    if (!hasParapet) {
      pushOrientedQuad(ring[7], ring[0], ring[1], ring[6], 0, 0.5, 0, 0.7, cDx, 0, cDz);
      pushOrientedQuad(ring[6], ring[1], ring[2], ring[5], 0, 0.5, 0.7, 1.4, cDx, 0, cDz);
      pushOrientedQuad(ring[5], ring[2], ring[3], ring[4], 0, 0.5, 1.4, 1.5, cDx, 0, cDz);
    } else {
      pushOrientedQuad(ring[10], ring[0], ring[1], ring[9], 0, 0.5, 0, 1.1, cDx, 0, cDz);
      pushOrientedQuad(ring[9], ring[1], ring[6], ring[8], 0, 0.5, 1.1, 2.0, cDx, 0, cDz);
      pushOrientedTri(ring[8], ring[6], ring[7], 0, 0.1, 0.5, 0.1, 0.08, 0.25, cDx, 0, cDz);
      pushOrientedQuad(ring[1], ring[2], ring[5], ring[6], 0, 0.2, 1.1, 2.2, cDx, 0, cDz);
      pushOrientedQuad(ring[2], ring[3], ring[4], ring[5], 0, 0.2, 2.2, 2.32, cDx, 0, cDz);
    }
  };

  const heightAt = (t: number): number => {
    if (t <= 0.15) {
      const k = t / 0.15;
      return startH + (wallHeight - startH) * k;
    }
    if (t >= 0.85) {
      const k = (t - 0.85) / 0.15;
      return wallHeight + (endH - wallHeight) * k;
    }
    return wallHeight;
  };

  for (let i = 0; i < segs; i++) {
    const t0 = i / segs;
    const t1 = (i + 1) / segs;
    const rawAx = x1 + dx * t0;
    const rawAz = z1 + dz * t0;
    const rawBx = x1 + dx * t1;
    const rawBz = z1 + dz * t1;
    const isStartJoined = i === 0 && Boolean(startJoinDir);
    const isEndJoined = i === segs - 1 && Boolean(endJoinDir);
    const ax = i === 0 && !isStartJoined ? rawAx + dirX * ec : rawAx;
    const az = i === 0 && !isStartJoined ? rawAz + dirZ * ec : rawAz;
    const bx = i === segs - 1 && !isEndJoined ? rawBx - dirX * ec : rawBx;
    const bz = i === segs - 1 && !isEndJoined ? rawBz - dirZ * ec : rawBz;
    const ya = sampleHeight(rawAx, rawAz);
    const yb = sampleHeight(rawBx, rawBz);
    const hA = heightAt(t0);
    const hB = heightAt(t1);
    const u0 = (t0 * totalLen) / 6;
    const u1 = (t1 * totalLen) / 6;

    const aBot = baseOffsetY !== undefined ? ya + baseOffsetY : ya - 4.5;
    const bBot = baseOffsetY !== undefined ? yb + baseOffsetY : yb - 4.5;
    const aMid = (aBot + ya + hA) * 0.5;
    const bMid = (bBot + yb + hB) * 0.5;
    const aWalk = ya + hA;
    const bWalk = yb + hB;
    const aPar = aWalk + parapetH;
    const bPar = bWalk + parapetH;

    const [aOx, aOz] = isStartJoined ? startMiter : [nx, nz];
    const [bOx, bOz] = isEndJoined ? endMiter : [nx, nz];

    const ringA = hasParapet
      ? makeParapetRing(ax, az, aBot, aMid, aWalk, aPar, 0, 0, aOx, aOz)
      : makeFlatRing(ax, az, aBot, aMid, aWalk, 0, 0, aOx, aOz);
    const ringB = hasParapet
      ? makeParapetRing(bx, bz, bBot, bMid, bWalk, bPar, 0, 0, bOx, bOz)
      : makeFlatRing(bx, bz, bBot, bMid, bWalk, 0, 0, bOx, bOz);

    bridgeRings(ringA, ringB, u0, u1);

    // 3-axis beveled weathered merlons (keep clear of mitered corner joints)
    if (hasParapet && i % 2 === 0 && !(isStartJoined && t0 < 0.01) && !(isEndJoined && t1 > 0.99)) {
      const mH = 0.68 + 0.08 * Math.sin(i * 2.1 + x1 * 0.13);
      const tA = t0 + (t1 - t0) * 0.14;
      const tB = t0 + (t1 - t0) * 0.78;
      const mx1 = x1 + dx * tA, mz1 = z1 + dz * tA;
      const mx2 = x1 + dx * tB, mz2 = z1 + dz * tB;
      const ym1 = sampleHeight(mx1, mz1) + heightAt(tA) + parapetH;
      const ym2 = sampleHeight(mx2, mz2) + heightAt(tB) + parapetH;
      pushBeveledMerlon(mx1, mz1, mx2, mz2, ym1, ym2, mH, pOff, u0, u1);
    }

    // Watertight beveled end caps matching exact ring vertex counts & mid-height splits (open gate ends only)
    if (i === 0 && !startJoinDir) {
      const capA = hasParapet
        ? makeParapetRing(rawAx, rawAz, aBot, aMid, aWalk, aPar, endInsetN, ec * 0.35)
        : makeFlatRing(rawAx, rawAz, aBot, aMid, aWalk, endInsetN, ec * 0.35);
      bridgeRings(capA, ringA, u0 - 0.05, u0, -dirX, -dirZ);
      capRing(capA, -dirX, -dirZ);
    }
    if (i === segs - 1 && !endJoinDir) {
      const capB = hasParapet
        ? makeParapetRing(rawBx, rawBz, bBot, bMid, bWalk, bPar, endInsetN, ec * 0.35)
        : makeFlatRing(rawBx, rawBz, bBot, bMid, bWalk, endInsetN, ec * 0.35);
      bridgeRings(ringB, capB, u1, u1 + 0.05, dirX, dirZ);
      capRing(capB, dirX, dirZ);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  // Fixed world-position seed ensures identical corner vertices displace identically across mitered segments
  const weatheredGeo = weatherGeometryVertices(geo, 0.024, 0.018, 701);
  smoothBevelNormals(weatheredGeo, 0.52);
  return weatheredGeo;
}

/**
 * Watertight seaworthy double-ended Roman merchant ship (oneraria / corbita, 14 m long × 4.7 m beam).
 * Features solid lofted outer hull, upward-facing deck (correct winding!), thick gunwale cap rail,
 * inner bulwark walls down to deck, and closed bow/stern stemposts — zero backface see-through gaps.
 */
export function createRomanShipHullGeometry(): THREE.BufferGeometry {
  const halfLen = 7.0;
  const maxBeam = 2.35;
  const railW = 0.18;
  const stations = 16;
  const ringPts = 11; // port outer gunwale -> keel -> starboard outer gunwale

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const stationAt = (i: number) => {
    const t = i / stations;
    const s = (t - 0.5) * 2.0; // -1 = stern, +1 = bow
    const z = s * halfLen;
    const beamFactor = Math.pow(Math.max(0.0, 1.0 - s * s), 0.56);
    const beam = Math.max(0.16, maxBeam * beamFactor);
    const sheer = Math.pow(Math.abs(s), 2.2) * 1.30; // rises proudly to +2.95 m at bow & stern
    const keelY = -1.15 + Math.pow(Math.abs(s), 2.8) * 0.62;
    const gunwaleY = 1.65 + sheer;
    const deckY = 1.22 + sheer * 0.72;
    return { t, s, z, beam, sheer, keelY, gunwaleY, deckY };
  };

  // 1. Outer hull shell (normals pointing outward/downward)
  for (let i = 0; i <= stations; i++) {
    const st = stationAt(i);
    for (let j = 0; j < ringPts; j++) {
      const a = (j / (ringPts - 1)) * Math.PI; // 0 (+X starboard) -> PI (-X port)
      const x = Math.cos(a) * st.beam;
      const depthSin = Math.sin(a);
      const y = st.gunwaleY - depthSin * (st.gunwaleY - st.keelY);
      positions.push(x, y, st.z);
      uvs.push(st.t * 4, j / (ringPts - 1));
    }
  }
  for (let i = 0; i < stations; i++) {
    for (let j = 0; j < ringPts - 1; j++) {
      const a = i * ringPts + j;
      const b = a + 1;
      const c = (i + 1) * ringPts + j + 1;
      const d = (i + 1) * ringPts + j;
      indices.push(a, d, b, b, d, c);
    }
  }

  // 2. Solid upward-facing wooden deck (winding: a -> d -> b yields +Y normal!)
  const deckBase = positions.length / 3;
  for (let i = 0; i <= stations; i++) {
    const st = stationAt(i);
    const inB = Math.max(0.06, st.beam - railW * 0.85);
    positions.push(-inB, st.deckY, st.z, inB, st.deckY, st.z);
    uvs.push(0, st.t * 4, 1, st.t * 4);
  }
  for (let i = 0; i < stations; i++) {
    const a = deckBase + i * 2;
    const b = a + 1;
    const c = a + 3;
    const d = a + 2;
    indices.push(a, d, b, b, d, c);
  }

  // Helper to add watertight bulwark strip (top cap rail + inner wall descending to deck)
  const addBulwarkSide = (side: 1 | -1) => {
    const capBase = positions.length / 3;
    for (let i = 0; i <= stations; i++) {
      const st = stationAt(i);
      const outX = side * st.beam;
      const inX = side * Math.max(0.04, st.beam - railW);
      positions.push(outX, st.gunwaleY, st.z, inX, st.gunwaleY, st.z);
      uvs.push(st.t * 4, 0, st.t * 4, 0.25);
    }
    for (let i = 0; i < stations; i++) {
      const a = capBase + i * 2;
      const b = a + 1;
      const c = a + 3;
      const d = a + 2;
      if (side === 1) indices.push(a, b, d, b, c, d);
      else indices.push(a, d, b, b, d, c);
    }

    const wallBase = positions.length / 3;
    for (let i = 0; i <= stations; i++) {
      const st = stationAt(i);
      const inX = side * Math.max(0.04, st.beam - railW);
      positions.push(inX, st.gunwaleY, st.z, inX, st.deckY, st.z);
      uvs.push(st.t * 4, 0.35, st.t * 4, 0.0);
    }
    for (let i = 0; i < stations; i++) {
      const a = wallBase + i * 2;
      const b = a + 1;
      const c = a + 3;
      const d = a + 2;
      if (side === 1) indices.push(a, b, d, b, c, d);
      else indices.push(a, d, b, b, d, c);
    }
  };
  addBulwarkSide(1);
  addBulwarkSide(-1);

  // 3. Closed bow & stern stempost endcaps so end-on views are completely solid
  const addEndCap = (stationIdx: number, facePositiveZ: boolean) => {
    const st = stationAt(stationIdx);
    const centerIdx = positions.length / 3;
    positions.push(0, st.gunwaleY * 0.5 + st.keelY * 0.5, st.z);
    uvs.push(0.5, 0.5);
    const ringStart = stationIdx * ringPts;
    for (let j = 0; j < ringPts - 1; j++) {
      const p0 = ringStart + j;
      const p1 = ringStart + j + 1;
      if (facePositiveZ) indices.push(centerIdx, p1, p0);
      else indices.push(centerIdx, p0, p1);
    }
  };
  addEndCap(0, false);
  addEndCap(stations, true);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Watertight coastal Aegean fishing skiff / lembos (~6.8 m long × 2.15 m beam)
 * with proud freeboard, solid upward-facing deck, thick gunwale rail, inner bulwark,
 * and closed stempost endcaps.
 */
export function createRomanFishingBoatGeometry(): THREE.BufferGeometry {
  const halfLen = 3.4;
  const maxBeam = 1.08;
  const railW = 0.11;
  const stations = 12;
  const ringPts = 9;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const stationAt = (i: number) => {
    const t = i / stations;
    const s = (t - 0.5) * 2.0;
    const z = s * halfLen;
    const beamFactor = Math.pow(Math.max(0.0, 1.0 - s * s), 0.62);
    const beam = Math.max(0.10, maxBeam * beamFactor);
    const sheer = Math.pow(Math.abs(s), 2.1) * 0.56;
    const keelY = -0.65 + Math.pow(Math.abs(s), 2.7) * 0.34;
    const gunwaleY = 0.85 + sheer;
    const deckY = 0.52 + sheer * 0.70;
    return { t, s, z, beam, sheer, keelY, gunwaleY, deckY };
  };

  for (let i = 0; i <= stations; i++) {
    const st = stationAt(i);
    for (let j = 0; j < ringPts; j++) {
      const a = (j / (ringPts - 1)) * Math.PI;
      const x = Math.cos(a) * st.beam;
      const depthSin = Math.sin(a);
      const y = st.gunwaleY - depthSin * (st.gunwaleY - st.keelY);
      positions.push(x, y, st.z);
      uvs.push(st.t * 2.5, j / (ringPts - 1));
    }
  }
  for (let i = 0; i < stations; i++) {
    for (let j = 0; j < ringPts - 1; j++) {
      const a = i * ringPts + j;
      const b = a + 1;
      const c = (i + 1) * ringPts + j + 1;
      const d = (i + 1) * ringPts + j;
      indices.push(a, d, b, b, d, c);
    }
  }

  // Upward-facing deck/benches
  const deckBase = positions.length / 3;
  for (let i = 0; i <= stations; i++) {
    const st = stationAt(i);
    const inB = Math.max(0.04, st.beam - railW * 0.85);
    positions.push(-inB, st.deckY, st.z, inB, st.deckY, st.z);
    uvs.push(0, st.t * 2.5, 1, st.t * 2.5);
  }
  for (let i = 0; i < stations; i++) {
    const a = deckBase + i * 2;
    const b = a + 1;
    const c = a + 3;
    const d = a + 2;
    indices.push(a, d, b, b, d, c);
  }

  const addBulwarkSide = (side: 1 | -1) => {
    const capBase = positions.length / 3;
    for (let i = 0; i <= stations; i++) {
      const st = stationAt(i);
      const outX = side * st.beam;
      const inX = side * Math.max(0.03, st.beam - railW);
      positions.push(outX, st.gunwaleY, st.z, inX, st.gunwaleY, st.z);
      uvs.push(st.t * 2.5, 0, st.t * 2.5, 0.25);
    }
    for (let i = 0; i < stations; i++) {
      const a = capBase + i * 2;
      const b = a + 1;
      const c = a + 3;
      const d = a + 2;
      if (side === 1) indices.push(a, b, d, b, c, d);
      else indices.push(a, d, b, b, d, c);
    }

    const wallBase = positions.length / 3;
    for (let i = 0; i <= stations; i++) {
      const st = stationAt(i);
      const inX = side * Math.max(0.03, st.beam - railW);
      positions.push(inX, st.gunwaleY, st.z, inX, st.deckY, st.z);
      uvs.push(st.t * 2.5, 0.35, st.t * 2.5, 0.0);
    }
    for (let i = 0; i < stations; i++) {
      const a = wallBase + i * 2;
      const b = a + 1;
      const c = a + 3;
      const d = a + 2;
      if (side === 1) indices.push(a, b, d, b, c, d);
      else indices.push(a, d, b, b, d, c);
    }
  };
  addBulwarkSide(1);
  addBulwarkSide(-1);

  const addEndCap = (stationIdx: number, facePositiveZ: boolean) => {
    const st = stationAt(stationIdx);
    const centerIdx = positions.length / 3;
    positions.push(0, st.gunwaleY * 0.5 + st.keelY * 0.5, st.z);
    uvs.push(0.5, 0.5);
    const ringStart = stationIdx * ringPts;
    for (let j = 0; j < ringPts - 1; j++) {
      const p0 = ringStart + j;
      const p1 = ringStart + j + 1;
      if (facePositiveZ) indices.push(centerIdx, p1, p0);
      else indices.push(centerIdx, p0, p1);
    }
  };
  addEndCap(0, false);
  addEndCap(stations, true);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Curved billowing square Roman linen sail geometry. */
export function createBillowingSailGeometry(width = 5.4, height = 3.5): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(width, height, 10, 8);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const nx = x / (width / 2);
    const ny = y / (height / 2);
    const belly = Math.max(0, 1 - ny * ny * 0.72) * (1 - nx * nx * 0.35) * 0.82;
    pos.setZ(i, belly);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * True hollow-ring annular arc sector for amphitheater / bouleuterion seating tiers & diazoma.
 * Uses Three.js CylinderGeometry angle convention: x = r * sin(theta), z = r * cos(theta),
 * so theta = 0 points along +Z, -PI/2 along -X, +PI/2 along +X.
 * Bottom sits at y = 0, flat horizontal bench tread at y = height.
 * Guarantees the inner orchestra and all lower seating tiers remain 100% open and visible!
 */
export function createCaveaTierArcGeometry(
  innerRadius: number,
  outerRadius: number,
  height: number,
  thetaStart: number,
  thetaLength: number,
  segments = 36,
  ellipseRatioZ = 1.0
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const pushQuad = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    d: [number, number, number],
    ua: number, ub: number, va: number, vb: number
  ) => {
    const base = positions.length / 3;
    positions.push(...a, ...b, ...c, ...d);
    uvs.push(ua, va, ub, va, ub, vb, ua, vb);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  const vH = height / 2.0;
  const radialLen = Math.max(0.1, outerRadius - innerRadius);
  let arcAccum = 0;

  for (let i = 0; i < segments; i++) {
    const t0 = thetaStart + (i / segments) * thetaLength;
    const t1 = thetaStart + ((i + 1) / segments) * thetaLength;
    const s0 = Math.sin(t0), c0 = Math.cos(t0) * ellipseRatioZ;
    const s1 = Math.sin(t1), c1 = Math.cos(t1) * ellipseRatioZ;
    const u0 = arcAccum / 3.0;
    arcAccum += Math.hypot(outerRadius * (s1 - s0), outerRadius * (c1 - c0));
    const u1 = arcAccum / 3.0;

    // 8 corners of this wedge slice
    const i0b: [number, number, number] = [innerRadius * s0, 0, innerRadius * c0];
    const i1b: [number, number, number] = [innerRadius * s1, 0, innerRadius * c1];
    const i0t: [number, number, number] = [innerRadius * s0, height, innerRadius * c0];
    const i1t: [number, number, number] = [innerRadius * s1, height, innerRadius * c1];

    const o0b: [number, number, number] = [outerRadius * s0, 0, outerRadius * c0];
    const o1b: [number, number, number] = [outerRadius * s1, 0, outerRadius * c1];
    const o0t: [number, number, number] = [outerRadius * s0, height, outerRadius * c0];
    const o1t: [number, number, number] = [outerRadius * s1, height, outerRadius * c1];

    // Inner vertical riser (normal pointing inward toward r = 0; explicit UVs so horizontal courses stay horizontal!)
    {
      const base = positions.length / 3;
      positions.push(...i0b, ...i0t, ...i1t, ...i1b);
      uvs.push(u0, 0, u0, vH, u1, vH, u1, 0);
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    // Outer vertical wall (normal pointing outward away from r = 0)
    pushQuad(o0b, o1b, o1t, o0t, u0, u1, 0, vH);
    // Top flat horizontal bench tread (normal pointing +Y)
    pushQuad(i0t, o0t, o1t, i1t, u0, u1, 0, radialLen / 2.0);
    // Bottom face (normal pointing -Y)
    pushQuad(i0b, i1b, o1b, o0b, u0, u1, 0, radialLen / 2.0);

    // Start & end radial caps closing the arc ends cleanly
    if (i === 0) {
      pushQuad(i0b, o0b, o0t, i0t, 0, radialLen / 2.0, 0, vH);
    }
    if (i === segments - 1) {
      pushQuad(o1b, i1b, i1t, o1t, 0, radialLen / 2.0, 0, vH);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Object-scaled chamfer/bevel width clamped so small trims stay crisp while
 * large stone walls/platforms catch subtle grazing sunlight without distorting silhouette.
 */
export function computeScaledBevel(w: number, h: number, d: number): number {
  const minDim = Math.min(w, h, d);
  const maxDim = Math.max(w, h, d);
  const raw = minDim * 0.055 + Math.min(maxDim, 12) * 0.005;
  return Math.min(Math.max(0.012, raw), 0.095, minDim * 0.20);
}

/**
 * #1 Beveling — True 3-axis chamfered/beveled box preserving exact outer dimensions (w, h, d).
 * Catches thin sunlight specular highlights on all 12 edges & 8 corners while keeping planar
 * faces flat and BoxGeometry-compatible UVs intact.
 */
export function createBeveledBoxGeometry(
  w: number,
  h: number,
  d: number,
  bevel?: number,
  segments = 2
): THREE.BufferGeometry {
  const b =
    bevel !== undefined
      ? Math.min(bevel, Math.min(w, h, d) * 0.22)
      : computeScaledBevel(w, h, d);
  const geo = new RoundedBoxGeometry(w, h, d, segments, b);
  // Rewrite UVs in physical meters with U strictly aligned to each box's longest dimension
  // so wood grain always runs longitudinally along beams, purlins, posts, and planks.
  const posAttr = geo.attributes.position as THREE.BufferAttribute;
  const nrmAttr = geo.attributes.normal as THREE.BufferAttribute;
  const uvAttr = geo.attributes.uv as THREE.BufferAttribute;
  const dims = [w, h, d];
  const longAxis = w >= h && w >= d ? 0 : h >= d ? 1 : 2;
  for (let i = 0; i < posAttr.count; i++) {
    const px = posAttr.getX(i);
    const py = posAttr.getY(i);
    const pz = posAttr.getZ(i);
    const coords = [px, py, pz];
    const ax = Math.abs(nrmAttr.getX(i));
    const ay = Math.abs(nrmAttr.getY(i));
    const az = Math.abs(nrmAttr.getZ(i));
    const nAxis = ax >= ay && ax >= az ? 0 : ay >= az ? 1 : 2;
    const tA = nAxis === 0 ? 1 : 0;
    const tB = nAxis === 2 ? 1 : 2;
    const swap = tB === longAxis || (nAxis === longAxis && dims[tB] > dims[tA]);
    uvAttr.setXY(i, swap ? coords[tB] : coords[tA], swap ? coords[tA] : coords[tB]);
  }
  uvAttr.needsUpdate = true;
  geo.clearGroups(); // single-material mesh: 1 draw call instead of 6!
  geo.computeVertexNormals();
  smoothBevelNormals(geo, 0.55);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * #2 Subdivision + #4 Displacement mapping — Subdivided organic limestone boulder
 * with seeded 3-octave stratified Carian rock displacement modifying BOTH silhouette and shadows.
 */
export function createDisplacedBoulderGeometry(seed = 77): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1, 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    // Seeded two-scale value noise blended across orthogonal projections (zero sin*cos periodicity!)
    const nXZ = twoScaleNoise2D(v.x * 2.2, v.z * 2.2, seed, 0.72, 2.6, 0.34);
    const nYX = twoScaleNoise2D(v.y * 2.2 + 4.3, v.x * 2.2 - 1.9, seed + 53, 0.72, 2.6, 0.34);
    const n = nXZ * 0.56 + nYX * 0.44;
    const disp = 1.0 + (n - 0.5) * 0.46;
    // Slight natural flattening on bottom so boulders rest firmly on slopes
    const bottomFlatten = v.y < -0.55 ? 0.82 : 1.0;
    pos.setXYZ(i, v.x * disp, v.y * disp * bottomFlatten, v.z * disp);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * #2 Subdivision + #30 World Dressing — Classical Roman bronze tripod fire-brazier basin.
 * Smooth 24-segment LatheGeometry with flared rim, fluted pedestal & moulded base.
 */
export function createBronzeBrazierGeometry(): THREE.LatheGeometry {
  const pts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.32, 0.0),
    new THREE.Vector2(0.34, 0.05),
    new THREE.Vector2(0.24, 0.10),
    new THREE.Vector2(0.11, 0.18),
    new THREE.Vector2(0.085, 0.48),
    new THREE.Vector2(0.125, 0.56), // mid collar
    new THREE.Vector2(0.095, 0.62),
    new THREE.Vector2(0.13, 0.72),
    new THREE.Vector2(0.32, 0.82), // bowl underside
    new THREE.Vector2(0.41, 0.94),
    new THREE.Vector2(0.46, 1.02), // flared bronze lip
    new THREE.Vector2(0.42, 1.05),
    new THREE.Vector2(0.34, 0.93),
    new THREE.Vector2(0.0, 0.86),
  ];
  const geo = new THREE.LatheGeometry(pts, 40);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Low-profile irregular lumpy charred-coal heap (r ≈ 0.34 m, height ≈ 0.14 m, flat bottom at y = 0)
 * that sits nestled cleanly inside createBronzeBrazierGeometry() (inner floor y = 0.86, rim y = 1.02).
 */
export function createBrazierCoalBedGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // Flattened displaced hemisphere base mound
  const base = new THREE.SphereGeometry(0.33, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.5);
  base.scale(1.0, 0.34, 1.0);
  const bPos = base.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < bPos.count; i++) {
    const vx = bPos.getX(i);
    const vy = bPos.getY(i);
    const vz = bPos.getZ(i);
    const n = twoScaleNoise2D(vx * 7.5 + 3.1, vz * 7.5 - 2.4, 311, 0.85, 2.5, 0.38);
    const topBoost = vy > 0.01 ? 0.78 + n * 0.44 : 1.0;
    bPos.setXYZ(i, vx * (0.94 + n * 0.12), Math.max(0, vy * topBoost), vz * (0.94 + n * 0.12));
  }
  base.computeVertexNormals();
  parts.push(base.toNonIndexed());
  base.dispose();

  // 7 small angular displaced charcoal chunks resting on top of the mound
  const lumpSpecs: Array<[number, number, number, number, number, number, number]> = [
    [0.0, 0.095, 0.02, 0.09, 0.048, 0.075, 0.3],
    [-0.12, 0.082, 0.08, 0.075, 0.042, 0.06, 1.1],
    [0.13, 0.078, 0.07, 0.072, 0.04, 0.058, 2.2],
    [-0.08, 0.085, -0.11, 0.068, 0.044, 0.055, 0.8],
    [0.10, 0.082, -0.10, 0.074, 0.038, 0.062, 1.9],
    [-0.20, 0.060, -0.02, 0.062, 0.034, 0.052, 2.7],
    [0.21, 0.058, -0.01, 0.060, 0.032, 0.048, 0.5],
  ];
  for (let li = 0; li < lumpSpecs.length; li++) {
    const [lx, ly, lz, sx, sy, sz, rot] = lumpSpecs[li];
    const lump = new THREE.DodecahedronGeometry(1, 0);
    lump.scale(sx, sy, sz);
    lump.rotateY(rot);
    lump.rotateX(0.25 * (li % 3 - 1));
    lump.translate(lx, ly, lz);
    lump.computeVertexNormals();
    parts.push(lump.toNonIndexed());
    lump.dispose();
  }

  const merged = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

/** Graceful sculpted Roman draped toga honorific statue + circular plinth (~1.85 m tall). */
export function createClassicalStatueGeometry(): THREE.LatheGeometry {
  const pts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.32, 0.0),
    new THREE.Vector2(0.32, 0.14), // plinth
    new THREE.Vector2(0.24, 0.18),
    new THREE.Vector2(0.26, 0.45), // lower toga hem
    new THREE.Vector2(0.22, 0.72), // draped knees
    new THREE.Vector2(0.25, 1.02), // hip toga fold
    new THREE.Vector2(0.28, 1.24), // chest / sinus drape
    new THREE.Vector2(0.26, 1.38), // shoulders
    new THREE.Vector2(0.11, 1.45), // neck
    new THREE.Vector2(0.10, 1.50),
    new THREE.Vector2(0.125, 1.62), // head
    new THREE.Vector2(0.11, 1.72),
    new THREE.Vector2(0.06, 1.78),
    new THREE.Vector2(0.0, 1.80),
  ];
  const geo = new THREE.LatheGeometry(pts, 32);
  geo.computeVertexNormals();
  return geo;
}

/** 3 intersecting angled grass cards for dense single-draw-call instanced meadow tufts. */
export function createCrossGrassTuftGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI) / 3;
    const ca = Math.cos(a) * 0.5;
    const sa = Math.sin(a) * 0.5;
    const b = i * 4;
    positions.push(
      -ca, 0, -sa,
      ca, 0, sa,
      ca, 0.9, sa,
      -ca, 0.9, -sa
    );
    const nx = -Math.sin(a);
    const nz = Math.cos(a);
    normals.push(nx, 0.35, nz, nx, 0.35, nz, nx, 0.35, nz, nx, 0.35, nz);
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    indices.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

interface RawMeshBuf {
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
}

function appendBox(buf: RawMeshBuf, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number) {
  const minD = Math.min(sx, sy, sz);
  const tmp =
    minD >= 0.025
      ? createBeveledBoxGeometry(sx, sy, sz, Math.min(0.014, minD * 0.18), 1)
      : new THREE.BoxGeometry(sx, sy, sz);
  tmp.translate(cx, cy, cz);
  const pos = tmp.attributes.position as THREE.BufferAttribute;
  const nrm = tmp.attributes.normal as THREE.BufferAttribute;
  const uv = tmp.attributes.uv as THREE.BufferAttribute;
  const idx = tmp.index;
  const offset = buf.positions.length / 3;
  for (let i = 0; i < pos.count; i++) {
    buf.positions.push(pos.getX(i), pos.getY(i), pos.getZ(i));
    buf.normals.push(nrm.getX(i), nrm.getY(i), nrm.getZ(i));
    buf.uvs.push(uv.getX(i), uv.getY(i));
  }
  if (idx) {
    for (let i = 0; i < idx.count; i++) {
      buf.indices.push(offset + idx.getX(i));
    }
  } else {
    for (let i = 0; i < pos.count; i++) {
      buf.indices.push(offset + i);
    }
  }
  tmp.dispose();
}

function toBufferGeometry(buf: RawMeshBuf): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(buf.positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(buf.normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uvs, 2));
  g.setIndex(buf.indices);
  g.computeBoundingSphere();
  return g;
}

export interface SculptedHouseKit {
  plasterBodyGeo: THREE.BufferGeometry;
  stoneTrimGeo: THREE.BufferGeometry;
  timberDetailGeo: THREE.BufferGeometry;
  tiledRoofGeo: THREE.BufferGeometry;
  recessGeo: THREE.BufferGeometry;
  dispose: () => void;
}

/**
 * Multi-part sculpted Roman Mediterranean hillside dwelling kit (unit-scaled X ∈ [-0.5, 0.5],
 * Z ∈ [-0.5, 0.5], Y ∈ [0, 1] walls so exact GEO-05 terrace bounds stay preserved!):
 *   - Corner pilasters, stringcourse ledge, 3D window sills/lintels, doorway surround
 *   - Recessed dark window alcoves + 3D louvered cedar shutters
 *   - Overhanging 2nd-floor Mediterranean timber balcony with corbel brackets
 *   - Exposed roof eave rafter tails, chimney pot & pitched terracotta roof with ridge cap!
 */
export function createSculptedRomanHouseKit(): SculptedHouseKit {
  const body: RawMeshBuf = { positions: [], normals: [], uvs: [], indices: [] };
  const trim: RawMeshBuf = { positions: [], normals: [], uvs: [], indices: [] };
  const timber: RawMeshBuf = { positions: [], normals: [], uvs: [], indices: [] };
  const recess: RawMeshBuf = { positions: [], normals: [], uvs: [], indices: [] };

  // Main lime-plaster dwelling volume + rooftop chimney pot
  appendBox(body, 0, 0.5, 0, 1.0, 1.0, 1.0);
  appendBox(body, 0.28, 1.18, -0.18, 0.14, 0.36, 0.14);

  // Stone trim: base plinth, mid-storey stringcourse, top cornice, 4 corner pilasters, chimney cap
  appendBox(trim, 0, 0.06, 0, 1.03, 0.12, 1.03);
  appendBox(trim, 0, 0.50, 0, 1.05, 0.045, 1.05);
  appendBox(trim, 0, 0.985, 0, 1.06, 0.05, 1.06);
  appendBox(trim, 0.28, 1.37, -0.18, 0.18, 0.04, 0.18);
  for (const sx of [-0.48, 0.48]) {
    for (const sz of [-0.48, 0.48]) {
      appendBox(trim, sx, 0.5, sz, 0.08, 1.0, 0.08);
    }
  }

  // Front (+Z) & back (-Z) sculpted windows with recessed glass pane, sill, lintel & open cedar shutters
  for (const side of [1, -1]) {
    const faceZ = side * 0.5;
    for (const wx of [-0.26, 0.26]) {
      appendBox(recess, wx, 0.72, faceZ + side * 0.008, 0.13, 0.20, 0.02);
      appendBox(trim, wx, 0.60, faceZ + side * 0.025, 0.16, 0.03, 0.06);
      appendBox(trim, wx, 0.835, faceZ + side * 0.028, 0.17, 0.035, 0.065);
      // Open louvered shutters flanking window
      appendBox(timber, wx - 0.095, 0.72, faceZ + side * 0.02, 0.045, 0.20, 0.025);
      appendBox(timber, wx + 0.095, 0.72, faceZ + side * 0.02, 0.045, 0.20, 0.025);
    }
  }

  // Front ground doorway with recessed jambs & heavy timber lintel
  appendBox(recess, 0, 0.21, 0.508, 0.16, 0.34, 0.02);
  appendBox(trim, -0.10, 0.21, 0.525, 0.04, 0.36, 0.055);
  appendBox(trim, 0.10, 0.21, 0.525, 0.04, 0.36, 0.055);
  appendBox(timber, 0, 0.40, 0.53, 0.25, 0.045, 0.065);

  // Overhanging 2nd-floor timber Mediterranean balcony with support corbel brackets (+Z face)
  appendBox(timber, 0, 0.535, 0.58, 0.48, 0.04, 0.16);
  appendBox(timber, 0, 0.665, 0.65, 0.48, 0.03, 0.03); // top rail
  for (const bx of [-0.21, -0.07, 0.07, 0.21]) {
    appendBox(timber, bx, 0.60, 0.65, 0.025, 0.13, 0.025); // balusters
  }
  for (const cx of [-0.18, 0.18]) {
    appendBox(timber, cx, 0.48, 0.56, 0.04, 0.09, 0.13); // corbels
  }

  // Exposed roof eave rafter tails along both long eaves
  for (let i = -3; i <= 3; i++) {
    const rx = i * 0.15;
    appendBox(timber, rx, 0.99, 0.54, 0.032, 0.038, 0.10);
    appendBox(timber, rx, 0.99, -0.54, 0.032, 0.038, 0.10);
  }

  // Pitched terracotta gable roof + raised central ridge beam cap (chamfered eaves & ridge, base y = 0, peak ~0.95)
  const roofShape = new THREE.Shape();
  roofShape.moveTo(-0.564, 0.016);
  roofShape.lineTo(0.564, 0.016);
  roofShape.lineTo(0.564, 0.056);
  roofShape.lineTo(0.03, 0.934);
  roofShape.lineTo(-0.03, 0.934);
  roofShape.lineTo(-0.564, 0.056);
  roofShape.closePath();
  const gRoof = new THREE.ExtrudeGeometry(roofShape, {
    depth: 1.128,
    bevelEnabled: true,
    bevelThickness: 0.016,
    bevelSize: 0.016,
    bevelSegments: 1,
  });
  gRoof.translate(0, 0, -0.564);
  gRoof.rotateY(Math.PI / 2);
  gRoof.clearGroups();
  const roofBuf: RawMeshBuf = { positions: [], normals: [], uvs: [], indices: [] };
  {
    const pos = gRoof.attributes.position as THREE.BufferAttribute;
    const nrm = gRoof.attributes.normal as THREE.BufferAttribute;
    const uv = gRoof.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      roofBuf.positions.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      roofBuf.normals.push(nrm.getX(i), nrm.getY(i), nrm.getZ(i));
      roofBuf.uvs.push(uv.getX(i), uv.getY(i));
    }
    const gIdx = gRoof.index;
    if (gIdx) {
      for (let i = 0; i < gIdx.count; i++) roofBuf.indices.push(gIdx.getX(i));
    } else {
      for (let i = 0; i < pos.count; i++) roofBuf.indices.push(i);
    }
  }
  gRoof.dispose();
  // Central ridge beam cap
  appendBox(roofBuf, 0, 0.96, 0, 1.18, 0.09, 0.10);

  const plasterBodyGeo = toBufferGeometry(body);
  const stoneTrimGeo = toBufferGeometry(trim);
  const timberDetailGeo = toBufferGeometry(timber);
  const tiledRoofGeo = toBufferGeometry(roofBuf);
  const recessGeo = toBufferGeometry(recess);

  return {
    plasterBodyGeo,
    stoneTrimGeo,
    timberDetailGeo,
    tiledRoofGeo,
    recessGeo,
    dispose: () => {
      plasterBodyGeo.dispose();
      stoneTrimGeo.dispose();
      timberDetailGeo.dispose();
      tiledRoofGeo.dispose();
      recessGeo.dispose();
    },
  };
}

/** Generic Roman-period Anatolian courtyard house (confidence D, NOT attested for Iasos).
 * Unit footprint X in [-0.5, 0.5], Z in [-0.5, 0.5], wall height scaled to Y in [0, 1]:
 *   - Plastered body occupies the rear 65 % (z -0.5..0.15); the front 35 % is a walled courtyard
 *     with a gate gap, so the house wraps a small open yard.
 *   - Small door + small windows only: no balcony, no shutters, no chimney.
 *   - Low-pitched gable terracotta roof over the body only, with plain eave rafter tails.
 * `storeys` controls where openings sit (fractions of wall height) so openings stay human-sized.
 */
export function createGenericRomanHouseKit(storeys: 1 | 2): SculptedHouseKit {
  const body: RawMeshBuf = { positions: [], normals: [], uvs: [], indices: [] };
  const trim: RawMeshBuf = { positions: [], normals: [], uvs: [], indices: [] };
  const timber: RawMeshBuf = { positions: [], normals: [], uvs: [], indices: [] };
  const recess: RawMeshBuf = { positions: [], normals: [], uvs: [], indices: [] };

  const BZ0 = -0.5; // body back
  const BZ1 = 0.15; // body front (faces courtyard)
  const bodyD = BZ1 - BZ0;
  const bodyCz = (BZ0 + BZ1) / 2;

  // Plastered main volume
  appendBox(body, 0, 0.5, bodyCz, 1.0, 1.0, bodyD);

  // Courtyard enclosure walls (~2.2 m high in either variant)
  const courtH = storeys === 1 ? 0.68 : 0.37;
  const gap = 0.08;
  const cwT = 0.035;
  appendBox(body, -0.5 + cwT / 2, courtH / 2, (BZ1 + 0.5) / 2, cwT, courtH, 0.5 - BZ1); // west
  appendBox(body, 0.5 - cwT / 2, courtH / 2, (BZ1 + 0.5) / 2, cwT, courtH, 0.5 - BZ1); // east
  appendBox(body, -0.5 + (0.5 - gap) / 2, courtH / 2, 0.5 - cwT / 2, 0.5 - gap, courtH, cwT); // front-left
  appendBox(body, 0.5 - (0.5 - gap) / 2, courtH / 2, 0.5 - cwT / 2, 0.5 - gap, courtH, cwT); // front-right
  // Coping stones on the courtyard walls
  appendBox(trim, -0.5 + cwT / 2, courtH + 0.01, (BZ1 + 0.5) / 2, cwT + 0.012, 0.02, 0.5 - BZ1 + 0.01);
  appendBox(trim, 0.5 - cwT / 2, courtH + 0.01, (BZ1 + 0.5) / 2, cwT + 0.012, 0.02, 0.5 - BZ1 + 0.01);
  appendBox(trim, -0.5 + (0.5 - gap) / 2, courtH + 0.01, 0.5 - cwT / 2, 0.5 - gap, 0.02, cwT + 0.012);
  appendBox(trim, 0.5 - (0.5 - gap) / 2, courtH + 0.01, 0.5 - cwT / 2, 0.5 - gap, 0.02, cwT + 0.012);
  // Stone gate jambs
  appendBox(trim, -gap, courtH / 2, 0.5 - cwT / 2, 0.025, courtH, cwT + 0.02);
  appendBox(trim, gap, courtH / 2, 0.5 - cwT / 2, 0.025, courtH, cwT + 0.02);

  // Trim: low stone footing + plain cornice
  appendBox(trim, 0, 0.025, bodyCz, 1.02, 0.05, bodyD + 0.02);
  appendBox(trim, 0, 0.99, bodyCz, 1.03, 0.03, bodyD + 0.03);
  if (storeys === 2) appendBox(trim, 0, 0.5, bodyCz, 1.02, 0.025, bodyD + 0.02); // stringcourse

  // Openings on courtyard face (z = BZ1): one small door + small windows
  const doorH = storeys === 1 ? 0.62 : 0.33;
  appendBox(recess, 0, doorH / 2, BZ1 + 0.004, 0.11, doorH, 0.012);
  appendBox(trim, -0.065, doorH / 2, BZ1 + 0.012, 0.018, doorH, 0.03);
  appendBox(trim, 0.065, doorH / 2, BZ1 + 0.012, 0.018, doorH, 0.03);
  appendBox(timber, 0, doorH + 0.012, BZ1 + 0.014, 0.16, 0.022, 0.035); // timber lintel

  const winY = storeys === 1 ? 0.6 : 0.2;
  const winH = storeys === 1 ? 0.17 : 0.07;
  const winW = 0.06;
  for (const wx of [-0.3, 0.3]) {
    appendBox(recess, wx, winY, BZ1 + 0.004, winW, winH, 0.012);
    appendBox(trim, wx, winY - winH / 2 - 0.012, BZ1 + 0.012, winW + 0.02, 0.014, 0.03); // sill
  }
  if (storeys === 2) {
    for (const wx of [-0.3, 0, 0.3]) {
      appendBox(recess, wx, 0.76, BZ1 + 0.004, winW, 0.085, 0.012);
      appendBox(trim, wx, 0.76 - 0.0425 - 0.012, BZ1 + 0.012, winW + 0.02, 0.014, 0.03);
    }
  }
  // Small high window in the rear wall
  appendBox(recess, 0.22, storeys === 1 ? 0.7 : 0.78, BZ0 - 0.004, 0.05, storeys === 1 ? 0.12 : 0.06, 0.012);

  // Exposed rafter tails at both long eaves
  for (let i = -3; i <= 3; i++) {
    const rx = i * 0.15;
    appendBox(timber, rx, 1.0, BZ1 + 0.075, 0.03, 0.03, 0.09);
    appendBox(timber, rx, 1.0, BZ0 - 0.075, 0.03, 0.03, 0.09);
  }

  // Low-pitched terracotta gable roof over the body only (chamfered eaves & ridge, ridge along X)
  const halfSpan = bodyD / 2 + 0.08 - 0.016;
  const roofShape = new THREE.Shape();
  roofShape.moveTo(-halfSpan, 0.016);
  roofShape.lineTo(halfSpan, 0.016);
  roofShape.lineTo(halfSpan, 0.056);
  roofShape.lineTo(0.03, 0.934);
  roofShape.lineTo(-0.03, 0.934);
  roofShape.lineTo(-halfSpan, 0.056);
  roofShape.closePath();
  const gRoof = new THREE.ExtrudeGeometry(roofShape, {
    depth: 1.108,
    bevelEnabled: true,
    bevelThickness: 0.016,
    bevelSize: 0.016,
    bevelSegments: 1,
  });
  gRoof.translate(0, 0, -0.554);
  gRoof.rotateY(Math.PI / 2); // ridge along X, span along Z
  gRoof.translate(0, 0, bodyCz);
  gRoof.clearGroups();
  const roofBuf: RawMeshBuf = { positions: [], normals: [], uvs: [], indices: [] };
  {
    const pos = gRoof.attributes.position as THREE.BufferAttribute;
    const nrm = gRoof.attributes.normal as THREE.BufferAttribute;
    const uv = gRoof.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      roofBuf.positions.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      roofBuf.normals.push(nrm.getX(i), nrm.getY(i), nrm.getZ(i));
      roofBuf.uvs.push(uv.getX(i), uv.getY(i));
    }
    const gIdx = gRoof.index;
    if (gIdx) {
      for (let i = 0; i < gIdx.count; i++) roofBuf.indices.push(gIdx.getX(i));
    } else {
      for (let i = 0; i < pos.count; i++) roofBuf.indices.push(i);
    }
  }
  gRoof.dispose();
  appendBox(roofBuf, 0, 0.955, bodyCz, 1.16, 0.06, 0.06); // plain ridge tiles

  const plasterBodyGeo = toBufferGeometry(body);
  const stoneTrimGeo = toBufferGeometry(trim);
  const timberDetailGeo = toBufferGeometry(timber);
  const tiledRoofGeo = toBufferGeometry(roofBuf);
  const recessGeo = toBufferGeometry(recess);
  return {
    plasterBodyGeo,
    stoneTrimGeo,
    timberDetailGeo,
    tiledRoofGeo,
    recessGeo,
    dispose: () => {
      plasterBodyGeo.dispose();
      stoneTrimGeo.dispose();
      timberDetailGeo.dispose();
      tiledRoofGeo.dispose();
      recessGeo.dispose();
    },
  };
}

/**
 * Deterministic vertex weathering helper: subtly displaces geometry vertices and recomputes
 * normals so ancient stonework, arches, pediments, and roofs avoid ruler-straight CAD lines.
 */
export function weatherGeometryVertices(
  geo: THREE.BufferGeometry,
  ampXZ = 0.02,
  ampY = 0.02,
  seed = 101
): THREE.BufferGeometry {
  const safeXZ = Math.min(Math.max(0, ampXZ), 0.5);
  const safeY = Math.min(Math.max(0, ampY), 0.5);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n1 = Math.sin(x * 1.73 + z * 2.11 + y * 1.37 + seed * 0.41);
    const n2 = Math.cos(x * 3.19 - z * 2.83 + y * 2.47 + seed * 0.73);
    const n3 = Math.sin(x * 0.87 - y * 2.91 + z * 1.63 + seed * 1.13);
    pos.setXYZ(
      i,
      x + (n1 * 0.65 + n2 * 0.35) * safeXZ,
      y + (n3 * 0.6 + n1 * 0.4) * safeY,
      z + (n2 * 0.65 - n3 * 0.35) * safeXZ
    );
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Thin subdivided sloped roof deck (ZERO tall vertical terracotta-tiled backing wall!).
 * Slopes linearly from backY at -depthZ/2 down to frontY at +depthZ/2 with gentle organic sag
 * and hand-laid eave waviness.
 */
/**
 * Remaps a uniformly spaced BoxGeometry coordinate in [-half, +half] with `segs` divisions
 * so only the outermost ring sits inside a tight `edgeW` bevel strip while all inner rings
 * span the flat/sloped roof deck evenly (preserving exact 0 at center ridge for even `segs`).
 */
function tightEdgeCoord(val: number, half: number, segs: number, edgeW: number): number {
  const inner = Math.max(0.01, half - edgeW);
  const t = Math.max(-1, Math.min(1, val / Math.max(1e-5, half))); // [-1, 1]
  const u = (t + 1) * 0.5 * segs; // [0, segs]
  if (u <= 0.5) return -half;
  if (u >= segs - 0.5) return half;
  const i = Math.round(u); // 1 .. segs - 1
  if (segs <= 2) return 0;
  return -inner + ((i - 1) / (segs - 2)) * (inner * 2);
}

/**
 * Subdivided sloped shed roof slab with a tight rounded eave/gable lip (~7.5 cm),
 * organic ridge sag & subtle wave wobble — zero wide picture-frame border distortion.
 */
export function createSlopedTiledRoofSlabGeometry(
  lengthX: number,
  depthZ: number,
  backY: number,
  frontY: number,
  thickness = 0.24,
  segX = 18,
  segZ = 6,
  seed = 311
): THREE.BufferGeometry {
  const sx = Math.max(4, segX + 2);
  const sz = Math.max(4, segZ + 2);
  const geo = new THREE.BoxGeometry(lengthX, thickness, depthZ, sx, 3, sz);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const hz = depthZ * 0.5;
  const hx = Math.max(0.01, lengthX * 0.5);
  const hy = Math.max(0.02, thickness * 0.5);
  const r = Math.min(0.065, hy * 0.72, hz * 0.12, hx * 0.12);
  const edgeW = r * 1.15;
  const inX = Math.max(0.01, hx - r);
  const inY = Math.max(0.005, hy - r);
  const inZ = Math.max(0.01, hz - r);
  for (let i = 0; i < pos.count; i++) {
    let x = tightEdgeCoord(pos.getX(i), hx, sx, edgeW);
    let y = pos.getY(i);
    let z = tightEdgeCoord(pos.getZ(i), hz, sz, edgeW);
    // Project onto rounded inner core strictly inside the tight 7.5 cm border strip
    const cx = Math.max(-inX, Math.min(inX, x));
    const cy = Math.max(-inY, Math.min(inY, y));
    const cz = Math.max(-inZ, Math.min(inZ, z));
    const dx = x - cx;
    const dy = y - cy;
    const dz = z - cz;
    const dl = Math.hypot(dx, dy, dz);
    if (dl > 1e-5) {
      x = cx + (dx / dl) * r;
      y = cy + (dy / dl) * r;
      z = cz + (dz / dl) * r;
    }
    const tz = (z + hz) / Math.max(0.01, depthZ); // 0 at back, 1 at front eave
    const tx = x / hx;
    const slopeY = backY * (1 - tz) + frontY * tz;
    // Slight centuries-old roof sag along span & gentle eave ripple
    const sag = -0.055 * (1 - tx * tx) * Math.sin(tz * Math.PI);
    const ripple =
      (Math.sin(x * 0.82 + seed * 0.31) * 0.024 +
        Math.cos(x * 1.93 - z * 1.41 + seed * 0.67) * 0.014) *
      (0.5 + 0.5 * tz);
    pos.setXYZ(i, x, y + slopeY + sag + ripple, z);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  smoothBevelNormals(geo, 0.35);
  return geo;
}

/**
 * Subdivided pitched gable roof deck with a tight rounded eave/gable lip (~7.5 cm),
 * organic ridge sag & wobble — zero wide picture-frame border distortion.
 * Ridge runs along the X axis (centered at X=0, base Y=0, Z=0 ridge).
 */
export function createWeatheredGableRoofGeometry(
  widthX: number,
  depthZ: number,
  ridgeHeight: number,
  overhang = 0.35,
  seed = 419
): THREE.BufferGeometry {
  const wx = widthX + overhang * 2;
  const dz = depthZ + overhang * 2;
  const thickness = 0.24;
  const sx = 16;
  const sz = 10; // even so z=0 ridge stays exact
  const geo = new THREE.BoxGeometry(wx, thickness, dz, sx, 3, sz);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const hx = Math.max(0.01, wx * 0.5);
  const hy = Math.max(0.02, thickness * 0.5);
  const hz = Math.max(0.01, dz * 0.5);
  const r = Math.min(0.065, hy * 0.72, hz * 0.12, hx * 0.12);
  const edgeW = r * 1.15;
  const inX = Math.max(0.01, hx - r);
  const inY = Math.max(0.005, hy - r);
  const inZ = Math.max(0.01, hz - r);
  for (let i = 0; i < pos.count; i++) {
    let x = tightEdgeCoord(pos.getX(i), hx, sx, edgeW);
    let y = pos.getY(i);
    let z = tightEdgeCoord(pos.getZ(i), hz, sz, edgeW);
    const cx = Math.max(-inX, Math.min(inX, x));
    const cy = Math.max(-inY, Math.min(inY, y));
    const cz = Math.max(-inZ, Math.min(inZ, z));
    const dx = x - cx;
    const dy = y - cy;
    const dzv = z - cz;
    const dl = Math.hypot(dx, dy, dzv);
    if (dl > 1e-5) {
      x = cx + (dx / dl) * r;
      y = cy + (dy / dl) * r;
      z = cz + (dzv / dl) * r;
    }
    const az = Math.min(1, Math.abs(z) / hz);
    const tx = x / hx;
    const pitchY = ridgeHeight * (1 - az) + 0.12;
    const sag = -0.06 * (1 - tx * tx) * (1 - az * 0.6);
    const wave =
      Math.sin(x * 0.91 + seed * 0.29) * 0.022 +
      Math.cos(z * 1.47 + x * 0.63 + seed * 0.77) * 0.015;
    pos.setXYZ(i, x, y + pitchY + sag + wave, z);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  smoothBevelNormals(geo, 0.35);
  return geo;
}

export interface RadialArcTileCourse {
  innerR: number;
  outerR: number;
  count: number;
  angleOffset?: number;
}

/**
 * Generates ONE merged BufferGeometry of curved, individually cut arc-shaped stone voussoirs
 * arranged in staggered concentric courses (running-bond radial masonry), with clean mortar gaps,
 * subtle top-edge chamfers, polar UVs flowing along each arc, and slight per-slab tonal variation.
 */
export function createRadialArcTileCoursesGeometry(opts: {
  courses: RadialArcTileCourse[];
  height: number;
  gap?: number;
  arcSubdivs?: number;
  startAngle?: number;
  endAngle?: number;
  scaleZ?: number;
  centerDiscR?: number;
}): THREE.BufferGeometry {
  const {
    courses,
    height,
    gap = 0.014,
    arcSubdivs = 4,
    startAngle = 0,
    endAngle = Math.PI * 2,
    scaleZ = 1.0,
    centerDiscR = 0,
  } = opts;
  const fullCircle = Math.abs(endAngle - startAngle - Math.PI * 2) < 1e-4;
  const span = endAngle - startAngle;
  const chamfer = Math.min(0.012, height * 0.35);

  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];

  const pushTri = (
    ax: number, ay: number, az: number, au: number, av: number,
    bx: number, by: number, bz: number, bu: number, bv: number,
    cx: number, cy: number, cz: number, cu: number, cv: number,
    rCol: number, gCol: number, bCol: number
  ) => {
    positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    uvs.push(au, av, bu, bv, cu, cv);
    colors.push(rCol, gCol, bCol, rCol, gCol, bCol, rCol, gCol, bCol);
  };

  const pushQuad = (
    p0: [number, number, number], uv0: [number, number],
    p1: [number, number, number], uv1: [number, number],
    p2: [number, number, number], uv2: [number, number],
    p3: [number, number, number], uv3: [number, number],
    rCol: number, gCol: number, bCol: number
  ) => {
    pushTri(p0[0], p0[1], p0[2], uv0[0], uv0[1], p1[0], p1[1], p1[2], uv1[0], uv1[1], p2[0], p2[1], p2[2], uv2[0], uv2[1], rCol, gCol, bCol);
    pushTri(p0[0], p0[1], p0[2], uv0[0], uv0[1], p2[0], p2[1], p2[2], uv2[0], uv2[1], p3[0], p3[1], p3[2], uv3[0], uv3[1], rCol, gCol, bCol);
  };

  const slabHash = (ci: number, si: number) => {
    const s = Math.sin(ci * 127.1 + si * 311.7 + 19.3) * 43758.5453;
    return s - Math.floor(s);
  };

  const pt = (r: number, a: number, y: number): [number, number, number] => [
    Math.sin(a) * r,
    y,
    Math.cos(a) * r * scaleZ,
  ];

  // Optional central circular stone boss slab
  if (centerDiscR > 0.02) {
    const segs = 24;
    const h = slabHash(99, 1);
    const tone = 0.94 + h * 0.12;
    const topR = Math.max(0.01, centerDiscR - chamfer);
    for (let i = 0; i < segs; i++) {
      const a0 = startAngle + (i / segs) * span;
      const a1 = startAngle + ((i + 1) / segs) * span;
      const p0t = pt(topR, a0, height);
      const p1t = pt(topR, a1, height);
      const p0m = pt(centerDiscR, a0, height - chamfer);
      const p1m = pt(centerDiscR, a1, height - chamfer);
      const p0b = pt(centerDiscR, a0, 0);
      const p1b = pt(centerDiscR, a1, 0);
      // CCW when viewed from +Y (normal pointing +Y)
      pushTri(
        0, height, 0, 0.5, 0.5,
        p0t[0], p0t[1], p0t[2], 0.5 + Math.sin(a0) * 0.45, 0.5 + Math.cos(a0) * 0.45,
        p1t[0], p1t[1], p1t[2], 0.5 + Math.sin(a1) * 0.45, 0.5 + Math.cos(a1) * 0.45,
        tone, tone * 0.995, tone * 0.985
      );
      pushQuad(p0t, [0, 0], p0m, [0, 0.1], p1m, [1, 0.1], p1t, [1, 0], tone * 0.92, tone * 0.91, tone * 0.90);
      pushQuad(p0m, [0, 0], p0b, [0, 0.2], p1b, [1, 0.2], p1m, [1, 0], tone * 0.78, tone * 0.77, tone * 0.75);
    }
  }

  for (let ci = 0; ci < courses.length; ci++) {
    const { innerR, outerR, count, angleOffset = 0 } = courses[ci];
    const r0 = innerR + gap * 0.5;
    const r1 = outerR - gap * 0.5;
    if (r1 <= r0 + 0.02 || count <= 0) continue;
    const rMid = (r0 + r1) * 0.5;
    const dTheta = span / count;
    const gapAng = Math.min(dTheta * 0.18, gap / Math.max(0.25, rMid));
    const r0T = Math.min(rMid - 0.005, r0 + chamfer);
    const r1T = Math.max(rMid + 0.005, r1 - chamfer);

    for (let si = 0; si < count; si++) {
      const baseA0 = startAngle + angleOffset + si * dTheta;
      const a0 = baseA0 + gapAng * 0.5;
      const a1 = baseA0 + dTheta - gapAng * 0.5;
      if (!fullCircle && (a1 < startAngle - 0.001 || a0 > endAngle + 0.001)) continue;
      const clampedA0 = fullCircle ? a0 : Math.max(startAngle, a0);
      const clampedA1 = fullCircle ? a1 : Math.min(endAngle, a1);
      if (clampedA1 <= clampedA0 + 0.004) continue;

      const hVal = slabHash(ci, si);
      const tone = 0.89 + hVal * 0.19;
      const warm = (slabHash(ci + 7, si + 3) - 0.5) * 0.04;
      const cR = Math.min(1.08, tone + warm);
      const cG = Math.min(1.08, tone + warm * 0.35);
      const cB = Math.min(1.08, tone - warm * 0.45);
      const uShift = hVal * 1.7;
      const vShift = slabHash(ci + 3, si + 11) * 1.3;

      const a0T = clampedA0 + Math.min((clampedA1 - clampedA0) * 0.12, chamfer / Math.max(0.25, rMid));
      const a1T = clampedA1 - Math.min((clampedA1 - clampedA0) * 0.12, chamfer / Math.max(0.25, rMid));

      for (let k = 0; k < arcSubdivs; k++) {
        const f0 = k / arcSubdivs;
        const f1 = (k + 1) / arcSubdivs;
        const ta0 = a0T + (a1T - a0T) * f0;
        const ta1 = a0T + (a1T - a0T) * f1;
        const ba0 = clampedA0 + (clampedA1 - clampedA0) * f0;
        const ba1 = clampedA0 + (clampedA1 - clampedA0) * f1;
        const u0 = uShift + ta0 * rMid * 0.55;
        const u1 = uShift + ta1 * rMid * 0.55;
        const v0 = vShift + r0 * 0.55;
        const v1 = vShift + r1 * 0.55;

        // Top curved face (normal +Y)
        pushQuad(
          pt(r0T, ta0, height), [u0, v0],
          pt(r1T, ta0, height), [u0, v1],
          pt(r1T, ta1, height), [u1, v1],
          pt(r0T, ta1, height), [u1, v0],
          cR, cG, cB
        );
        // Outer chamfer & vertical face
        pushQuad(
          pt(r1T, ta0, height), [u0, v1],
          pt(r1, ba0, height - chamfer), [u0, v1 + 0.03],
          pt(r1, ba1, height - chamfer), [u1, v1 + 0.03],
          pt(r1T, ta1, height), [u1, v1],
          cR * 0.90, cG * 0.90, cB * 0.89
        );
        pushQuad(
          pt(r1, ba0, height - chamfer), [u0, 0],
          pt(r1, ba0, 0), [u0, 0.12],
          pt(r1, ba1, 0), [u1, 0.12],
          pt(r1, ba1, height - chamfer), [u1, 0],
          cR * 0.78, cG * 0.77, cB * 0.76
        );
        // Inner chamfer & vertical face
        pushQuad(
          pt(r0, ba0, height - chamfer), [u0, v0 - 0.03],
          pt(r0T, ta0, height), [u0, v0],
          pt(r0T, ta1, height), [u1, v0],
          pt(r0, ba1, height - chamfer), [u1, v0 - 0.03],
          cR * 0.90, cG * 0.90, cB * 0.89
        );
        pushQuad(
          pt(r0, ba0, 0), [u0, 0.12],
          pt(r0, ba0, height - chamfer), [u0, 0],
          pt(r0, ba1, height - chamfer), [u1, 0],
          pt(r0, ba1, 0), [u1, 0.12],
          cR * 0.78, cG * 0.77, cB * 0.76
        );
      }

      // Radial end caps (a0 & a1)
      pushQuad(
        pt(r0, clampedA0, 0), [0, 0],
        pt(r1, clampedA0, 0), [1, 0],
        pt(r1, clampedA0, height - chamfer), [1, 0.12],
        pt(r0, clampedA0, height - chamfer), [0, 0.12],
        cR * 0.76, cG * 0.75, cB * 0.74
      );
      pushQuad(
        pt(r1, clampedA1, 0), [1, 0],
        pt(r0, clampedA1, 0), [0, 0],
        pt(r0, clampedA1, height - chamfer), [0, 0.12],
        pt(r1, clampedA1, height - chamfer), [1, 0.12],
        cR * 0.76, cG * 0.75, cB * 0.74
      );
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}
