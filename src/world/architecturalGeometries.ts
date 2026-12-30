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

  const geo = new THREE.LatheGeometry(pts, detail === 'high' ? 40 : 20);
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
  const ridgeB = Math.min(0.06, ridgeHeight * 0.06, hz * 0.04);
  const b = Math.min(0.045, eaveT * 0.45, wx * 0.02);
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
    bevelSegments: 2,
  });
  // Extrude runs along +Z; rotate so ridge runs along X axis
  geo.translate(0, 0, -innerLen * 0.5);
  geo.rotateY(Math.PI / 2);
  geo.clearGroups();
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sloped portico shed roof pitching downward along +Z (courtyard side) from backHeight to frontHeight.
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
  const b = Math.min(0.038, thickness * 0.16, depthZ * 0.03);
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
    bevelSegments: 2,
  });
  geo.translate(0, 0, -innerLen * 0.5);
  geo.rotateY(Math.PI / 2);
  geo.clearGroups();
  geo.computeVertexNormals();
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

  const b = Math.min(0.035, pierWidth * 0.06, depth * 0.06);
  const innerDepth = Math.max(0.08, depth - 2 * b);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerDepth,
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: 2,
    curveSegments: 32,
  });
  geo.translate(0, 0, -innerDepth * 0.5);
  geo.clearGroups();
  geo.computeVertexNormals();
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
  const dx = x2 - x1;
  const dz = z2 - z1;
  const totalLen = Math.hypot(dx, dz);
  const segs = Math.max(4, Math.ceil(totalLen / stepMeters));
  const dirX = dx / totalLen;
  const dirZ = dz / totalLen;
  // Perpendicular normal oriented outward when outwardSign = -1 on clockwise loops
  const nx = -dirZ * outwardSign;
  const nz = dirX * outwardSign;
  const ht = thickness * 0.5;
  const parapetT = 0.55;
  const parapetH = hasParapet ? 0.65 : 0.0;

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
    // Flip winding when outwardSign = -1 so face normals always point outward!
    if (outwardSign === 1) {
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    } else {
      indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
    }
  };

  for (let i = 0; i < segs; i++) {
    const t0 = i / segs;
    const t1 = (i + 1) / segs;
    const ax = x1 + dx * t0;
    const az = z1 + dz * t0;
    const bx = x1 + dx * t1;
    const bz = z1 + dz * t1;
    const ya = sampleHeight(ax, az);
    const yb = sampleHeight(bx, bz);
    const u0 = (t0 * totalLen) / 6;
    const u1 = (t1 * totalLen) / 6;

    const aBot = baseOffsetY !== undefined ? ya + baseOffsetY : ya - 4.5;
    const bBot = baseOffsetY !== undefined ? yb + baseOffsetY : yb - 4.5;
    const aWalk = ya + wallHeight;
    const bWalk = yb + wallHeight;
    const aPar = aWalk + parapetH;
    const bPar = bWalk + parapetH;

    if (!hasParapet) {
      // Clean flat-topped chamfered lower surviving courses (no parapet or merlons!)
      const ch = Math.min(0.05, thickness * 0.12);
      const aOL: [number, number, number] = [ax + nx * ht, aBot, az + nz * ht];
      const bOL: [number, number, number] = [bx + nx * ht, bBot, bz + nz * ht];
      const bOH: [number, number, number] = [bx + nx * ht, bWalk - ch, bz + nz * ht];
      const aOH: [number, number, number] = [ax + nx * ht, aWalk - ch, az + nz * ht];
      const bIL: [number, number, number] = [bx - nx * ht, bBot, bz - nz * ht];
      const aIL: [number, number, number] = [ax - nx * ht, aBot, az - nz * ht];
      const aIH: [number, number, number] = [ax - nx * ht, aWalk - ch, az - nz * ht];
      const bIH: [number, number, number] = [bx - nx * ht, bWalk - ch, bz - nz * ht];
      const aOT: [number, number, number] = [ax + nx * (ht - ch), aWalk, az + nz * (ht - ch)];
      const bOT: [number, number, number] = [bx + nx * (ht - ch), bWalk, bz + nz * (ht - ch)];
      const aIT: [number, number, number] = [ax - nx * (ht - ch), aWalk, az - nz * (ht - ch)];
      const bIT: [number, number, number] = [bx - nx * (ht - ch), bWalk, bz - nz * (ht - ch)];

      pushQuad(aOL, bOL, bOH, aOH, u0, u1, 0, 1.4);
      pushQuad(bIL, aIL, aIH, bIH, u1, u0, 0, 1.4);
      pushQuad(aOH, bOH, bOT, aOT, u0, u1, 0, 0.05);
      pushQuad(aIT, aOT, bOT, bIT, u0, u1, 0, 0.5);
      pushQuad(bIH, aIH, aIT, bIT, u1, u0, 0, 0.05);
      if (i === 0) pushQuad(aIL, aOL, aOT, aIT, 0, 0.5, 0, 1.4);
      if (i === segs - 1) pushQuad(bOL, bIL, bIT, bOT, 0, 0.5, 0, 1.4);
      continue;
    }

    // Outer face (+n side) rises to parapet chamfer base (exact top envelope preserved by chamfer)
    const b = Math.min(0.06, parapetT * 0.16, parapetH * 0.16);
    const aOL: [number, number, number] = [ax + nx * ht, aBot, az + nz * ht];
    const bOL: [number, number, number] = [bx + nx * ht, bBot, bz + nz * ht];
    const bOH: [number, number, number] = [bx + nx * ht, bPar - b, bz + nz * ht];
    const aOH: [number, number, number] = [ax + nx * ht, aPar - b, az + nz * ht];
    pushQuad(aOL, bOL, bOH, aOH, u0, u1, 0, 2.2);

    // Inner face (-n side) rises to wall-walk
    const bIL: [number, number, number] = [bx - nx * ht, bBot, bz - nz * ht];
    const aIL: [number, number, number] = [ax - nx * ht, aBot, az - nz * ht];
    const aIH: [number, number, number] = [ax - nx * ht, aWalk, az - nz * ht];
    const bIH: [number, number, number] = [bx - nx * ht, bWalk, bz - nz * ht];
    pushQuad(bIL, aIL, aIH, bIH, u1, u0, 0, 2.0);

    // Wall-walk flat top surface (from -ht to ht - parapetT)
    const pOff = ht - parapetT;
    const aPI: [number, number, number] = [ax + nx * pOff, aWalk, az + nz * pOff];
    const bPI: [number, number, number] = [bx + nx * pOff, bWalk, bz + nz * pOff];
    pushQuad(aIH, aPI, bPI, bIH, u0, u1, 0, 0.5);

    // Parapet inner step face up to chamfer base
    const aPT: [number, number, number] = [ax + nx * pOff, aPar - b, az + nz * pOff];
    const bPT: [number, number, number] = [bx + nx * pOff, bPar - b, bz + nz * pOff];
    pushQuad(bPI, aPI, aPT, bPT, u1, u0, 0, 0.25);

    // Parapet top cap with 0.06 m 45-degree chamfer bevels on outer (+ht) & inner (+pOff) edges
    const aOT: [number, number, number] = [ax + nx * (ht - b), aPar, az + nz * (ht - b)];
    const bOT: [number, number, number] = [bx + nx * (ht - b), bPar, bz + nz * (ht - b)];
    const aIT: [number, number, number] = [ax + nx * (pOff + b), aPar, az + nz * (pOff + b)];
    const bIT: [number, number, number] = [bx + nx * (pOff + b), bPar, bz + nz * (pOff + b)];

    pushQuad(aOH, bOH, bOT, aOT, u0, u1, 0, 0.06);
    pushQuad(aIT, aOT, bOT, bIT, u0, u1, 0, 0.2);
    pushQuad(bPT, aPT, aIT, bIT, u1, u0, 0, 0.06);

    if (i % 2 === 0) {
      const mH = 0.72;
      const tA = t0 + (t1 - t0) * 0.14;
      const tB = t0 + (t1 - t0) * 0.78;
      const mx1 = x1 + dx * tA, mz1 = z1 + dz * tA;
      const mx2 = x1 + dx * tB, mz2 = z1 + dz * tB;
      const ym1 = sampleHeight(mx1, mz1) + wallHeight + parapetH;
      const ym2 = sampleHeight(mx2, mz2) + wallHeight + parapetH;
      const m1OB: [number, number, number] = [mx1 + nx * ht, ym1, mz1 + nz * ht];
      const m2OB: [number, number, number] = [mx2 + nx * ht, ym2, mz2 + nz * ht];
      const m2OT: [number, number, number] = [mx2 + nx * ht, ym2 + mH, mz2 + nz * ht];
      const m1OT: [number, number, number] = [mx1 + nx * ht, ym1 + mH, mz1 + nz * ht];
      const m1IB: [number, number, number] = [mx1 + nx * pOff, ym1, mz1 + nz * pOff];
      const m2IB: [number, number, number] = [mx2 + nx * pOff, ym2, mz2 + nz * pOff];
      const m2IT: [number, number, number] = [mx2 + nx * pOff, ym2 + mH, mz2 + nz * pOff];
      const m1IT: [number, number, number] = [mx1 + nx * pOff, ym1 + mH, mz1 + nz * pOff];
      pushQuad(m1OB, m2OB, m2OT, m1OT, u0, u1, 0, 0.35);
      pushQuad(m2IB, m1IB, m1IT, m2IT, u1, u0, 0, 0.35);
      pushQuad(m1IT, m1OT, m2OT, m2IT, u0, u1, 0, 0.25);
      pushQuad(m1IB, m1OB, m1OT, m1IT, 0, 0.25, 0, 0.35);
      pushQuad(m2OB, m2IB, m2IT, m2OT, 0, 0.25, 0, 0.35);
    }

    // End caps on first & last segments
    if (i === 0) {
      pushQuad(aIL, aOL, aOH, aPT, 0, 0.5, 0, 2.0);
      pushQuad(aIL, aPT, aPI, aIH, 0, 0.5, 0, 2.0);
    }
    if (i === segs - 1) {
      pushQuad(bOL, bIL, bIH, bPI, 0, 0.5, 0, 2.0);
      pushQuad(bOL, bPI, bPT, bOH, 0, 0.5, 0, 2.0);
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
  const raw = minDim * 0.032 + Math.min(maxDim, 10) * 0.0035;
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
  const geo = new THREE.BoxGeometry(lengthX, thickness, depthZ, segX, 1, segZ);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const hz = depthZ * 0.5;
  const hx = Math.max(0.01, lengthX * 0.5);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const tz = (z + hz) / Math.max(0.01, depthZ); // 0 at back, 1 at front eave
    const tx = x / hx;
    const slopeY = backY * (1 - tz) + frontY * tz;
    // Slight centuries-old roof sag along span & gentle eave ripple
    const sag = -0.055 * (1 - tx * tx) * Math.sin(tz * Math.PI);
    const ripple =
      (Math.sin(x * 0.82 + seed * 0.31) * 0.024 +
        Math.cos(x * 1.93 - z * 1.41 + seed * 0.67) * 0.014) *
      (0.5 + 0.5 * tz);
    const edgeRound = Math.abs(tx) > 0.94 || tz > 0.94 || tz < 0.06 ? -0.022 : 0;
    pos.setXYZ(i, x, y + slopeY + sag + ripple + edgeRound, z);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Subdivided pitched gable roof deck with organic ridge sag, softened eaves & hand-laid wobble.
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
  const geo = new THREE.BoxGeometry(wx, 0.24, dz, 14, 1, 8);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const hx = Math.max(0.01, wx * 0.5);
  const hz = Math.max(0.01, dz * 0.5);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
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
  return geo;
}
