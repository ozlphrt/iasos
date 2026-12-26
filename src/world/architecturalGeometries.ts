import * as THREE from 'three';

/**
 * Reusable sculpted classical architectural geometry builders (cached & disposed by caller).
 * Replaces crude boxes/cylinders with authentic profiles while preserving exact
 * monument bounding dimensions and collider envelopes.
 */

/** Molded Attic-Ionic column base (lower torus, concave scotia, upper torus & fillet). */
export function createAtticBaseGeometry(): THREE.LatheGeometry {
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
  const geo = new THREE.LatheGeometry(pts, 20);
  geo.computeVertexNormals();
  return geo;
}

/** Tapered classical column shaft with subtle entasis bulge, bottom apophyge & necking astragal. */
export function createEntasisColumnShaftGeometry(height = 3.85): THREE.LatheGeometry {
  const baseR = 0.34;
  const topR = 0.28;
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(baseR + 0.03, 0.0), // apophyge flare
    new THREE.Vector2(baseR + 0.01, 0.08),
  ];
  const segs = 12;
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

  const geo = new THREE.LatheGeometry(pts, 24);
  geo.computeVertexNormals();
  return geo;
}

/** Curved echinus / ovolo capital profile matching Ionic/Doric transitional proportions. */
export function createClassicalCapitalGeometry(): THREE.LatheGeometry {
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
  const geo = new THREE.LatheGeometry(pts, 20);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Corinthian bell-calathus capital with two tiered acanthus flare collars (Source A/C:
 * Roman Agora W/E porticoes use Corinthian order, NOT generic Doric!).
 */
export function createCorinthianCapitalGeometry(height = 0.44): THREE.LatheGeometry {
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
  const geo = new THREE.LatheGeometry(pts, 18);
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
  const hx = lengthX * 0.5;
  const hb = baseWidthZ * 0.5;
  const ht = topWidthZ * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-hb, 0);
  shape.lineTo(hb, 0);
  shape.lineTo(ht, height);
  shape.lineTo(-ht, height);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, { depth: lengthX, bevelEnabled: false });
  geo.translate(0, 0, -hx);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * True two-slope pitched gable roof extruded along X axis (centered at X=0, Y=0 base, Z=0 ridge).
 * Used for domestic terrace houses and temple/council roofs (zero flat boxes or cones!).
 */
export function createPitchedGableRoofGeometry(
  widthX: number,
  depthZ: number,
  ridgeHeight: number,
  overhang = 0.35
): THREE.BufferGeometry {
  const hz = depthZ / 2 + overhang;
  const wx = widthX + overhang * 2;
  const shape = new THREE.Shape();
  shape.moveTo(-hz, 0);
  shape.lineTo(hz, 0);
  shape.lineTo(0, ridgeHeight);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: wx,
    bevelEnabled: false,
  });
  // Extrude runs along +Z; rotate so ridge runs along X axis
  geo.translate(0, 0, -wx / 2);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sloped portico shed roof pitching downward along +Z (courtyard side) from backHeight to frontHeight.
 * Extruded along X axis, centered at (0, 0, 0) in X/Z with bottom at y = 0.
 */
export function createShedRoofGeometry(
  lengthX: number,
  depthZ: number,
  backHeight: number,
  frontHeight: number
): THREE.BufferGeometry {
  const hz = depthZ / 2;
  const thickness = 0.24;
  const shape = new THREE.Shape();
  shape.moveTo(-hz, 0);
  shape.lineTo(hz, 0);
  shape.lineTo(hz, frontHeight + thickness);
  shape.lineTo(-hz, backHeight + thickness);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: lengthX,
    bevelEnabled: false,
  });
  geo.translate(0, 0, -lengthX / 2);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/** Classical triangular pediment tympanum facing +/-Z. */
export function createPedimentTriangleGeometry(
  widthX: number,
  heightY: number,
  depthZ = 0.72
): THREE.BufferGeometry {
  const hx = widthX / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-hx, 0);
  shape.lineTo(hx, 0);
  shape.lineTo(0, heightY);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: depthZ,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.04,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -depthZ / 2);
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
  const geo = new THREE.LatheGeometry(pts, 14);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Closed solid terrain-conforming ashlar fortification wall ribbon.
 * Follows terrain elevation every `<= stepMeters` with deeply anchored foundations
 * (terrainY - 4.5 m) and top wall-walk at terrainY + wallHeight plus a raised outer parapet lip
 * (+0.65 m high, 0.55 m thick). Never floats, never sinks below terrain!
 */
export function createTerrainConformingWallGeometry(
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  wallHeight: number,
  thickness: number,
  sampleHeight: (x: number, z: number) => number,
  stepMeters = 6
): THREE.BufferGeometry {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const totalLen = Math.hypot(dx, dz);
  const segs = Math.max(4, Math.ceil(totalLen / stepMeters));
  const dirX = dx / totalLen;
  const dirZ = dz / totalLen;
  // Perpendicular normal pointing to left/right side of segment
  const nx = -dirZ;
  const nz = dirX;
  const ht = thickness * 0.5;
  const parapetT = 0.55;
  const parapetH = 0.65;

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

    const aBot = ya - 4.5;
    const bBot = yb - 4.5;
    const aWalk = ya + wallHeight;
    const bWalk = yb + wallHeight;
    const aPar = aWalk + parapetH;
    const bPar = bWalk + parapetH;

    // Outer face (+n side) rises all the way to parapet top
    const aOL: [number, number, number] = [ax + nx * ht, aBot, az + nz * ht];
    const bOL: [number, number, number] = [bx + nx * ht, bBot, bz + nz * ht];
    const bOH: [number, number, number] = [bx + nx * ht, bPar, bz + nz * ht];
    const aOH: [number, number, number] = [ax + nx * ht, aPar, az + nz * ht];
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

    // Parapet inner step face
    const aPT: [number, number, number] = [ax + nx * pOff, aPar, az + nz * pOff];
    const bPT: [number, number, number] = [bx + nx * pOff, bPar, bz + nz * pOff];
    pushQuad(bPI, aPI, aPT, bPT, u1, u0, 0, 0.25);

    // Parapet top cap
    pushQuad(aPT, aOH, bOH, bPT, u0, u1, 0, 0.2);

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
 * Curved double-ended Roman merchant ship (oneraria) hull (~12 m long × 4 m beam).
 * Lofted cross-sections with rising prow/sternpost sheer and rounded bilge.
 */
export function createRomanShipHullGeometry(): THREE.BufferGeometry {
  const halfLen = 6.2;
  const maxBeam = 2.1;
  const stations = 12;
  const ringPts = 9; // port gunwale -> keel -> starboard gunwale

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= stations; i++) {
    const t = i / stations; // 0 = stern, 1 = bow
    const s = (t - 0.5) * 2.0; // -1..1
    const z = s * halfLen;
    // Smooth elliptical taper with slightly fuller stern
    const beamFactor = Math.pow(Math.max(0.0, 1.0 - s * s), 0.58);
    const beam = Math.max(0.14, maxBeam * beamFactor);
    const sheer = Math.pow(Math.abs(s), 2.4) * 0.92;
    const keelY = -0.85 + Math.pow(Math.abs(s), 3.0) * 0.58;
    const gunwaleY = 0.72 + sheer;

    for (let j = 0; j < ringPts; j++) {
      const a = (j / (ringPts - 1)) * Math.PI; // 0 (port) -> PI (starboard)
      const x = Math.cos(a) * beam;
      const depthSin = Math.sin(a);
      const y = gunwaleY - depthSin * (gunwaleY - keelY);
      positions.push(x, y, z);
      uvs.push(t * 3, j / (ringPts - 1));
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

  // Flat wooden deck closing the hull top
  const deckBase = positions.length / 3;
  for (let i = 0; i <= stations; i++) {
    const t = i / stations;
    const s = (t - 0.5) * 2.0;
    const z = s * halfLen;
    const beamFactor = Math.pow(Math.max(0.0, 1.0 - s * s), 0.58);
    const beam = Math.max(0.14, maxBeam * beamFactor);
    const sheer = Math.pow(Math.abs(s), 2.4) * 0.92;
    const deckY = 0.55 + sheer * 0.85;
    positions.push(-beam, deckY, z, beam, deckY, z);
    uvs.push(0, t * 3, 1, t * 3);
  }
  for (let i = 0; i < stations; i++) {
    const a = deckBase + i * 2;
    const b = a + 1;
    const c = a + 3;
    const d = a + 2;
    indices.push(a, b, d, b, c, d);
  }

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

  const midR = (innerRadius + outerRadius) * 0.5;
  const vH = height / 2.0;
  const radialLen = Math.max(0.1, outerRadius - innerRadius);

  for (let i = 0; i < segments; i++) {
    const t0 = thetaStart + (i / segments) * thetaLength;
    const t1 = thetaStart + ((i + 1) / segments) * thetaLength;
    const s0 = Math.sin(t0), c0 = Math.cos(t0) * ellipseRatioZ;
    const s1 = Math.sin(t1), c1 = Math.cos(t1) * ellipseRatioZ;
    const u0 = ((i / segments) * thetaLength * midR) / 3.0;
    const u1 = (((i + 1) / segments) * thetaLength * midR) / 3.0;

    // 8 corners of this wedge slice
    const i0b: [number, number, number] = [innerRadius * s0, 0, innerRadius * c0];
    const i1b: [number, number, number] = [innerRadius * s1, 0, innerRadius * c1];
    const i0t: [number, number, number] = [innerRadius * s0, height, innerRadius * c0];
    const i1t: [number, number, number] = [innerRadius * s1, height, innerRadius * c1];

    const o0b: [number, number, number] = [outerRadius * s0, 0, outerRadius * c0];
    const o1b: [number, number, number] = [outerRadius * s1, 0, outerRadius * c1];
    const o0t: [number, number, number] = [outerRadius * s0, height, outerRadius * c0];
    const o1t: [number, number, number] = [outerRadius * s1, height, outerRadius * c1];

    // Inner vertical riser (normal pointing inward toward r = 0)
    pushQuad(i0b, i0t, i1t, i1b, u0, u1, 0, vH);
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
 * #1 Beveling — Chamfered/beveled box preserving exact outer dimensions (w, h, d).
 * Catches thin sunlight specular highlights on plinths, abaci, benches, statue bases & bema blocks.
 */
export function createBeveledBoxGeometry(
  w: number,
  h: number,
  d: number,
  bevel = 0.04
): THREE.BufferGeometry {
  const b = Math.min(bevel, Math.min(w, h, d) * 0.22);
  const iw = Math.max(0.01, w - b * 2);
  const ih = Math.max(0.01, h - b * 2);
  const id = Math.max(0.01, d - b * 2);
  const hw = iw * 0.5;
  const hh = ih * 0.5;

  const shape = new THREE.Shape();
  shape.moveTo(-hw, -hh);
  shape.lineTo(hw, -hh);
  shape.lineTo(hw, hh);
  shape.lineTo(-hw, hh);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: id,
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: 2,
    curveSegments: 2,
  });
  geo.translate(0, 0, -id * 0.5);
  geo.computeVertexNormals();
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

  const s1 = seed * 0.13;
  const s2 = seed * 0.37;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n1 = Math.sin(v.x * 2.7 + s1) * Math.cos(v.y * 3.1 - s2) * Math.sin(v.z * 2.4 + s1);
    const n2 = Math.cos(v.x * 5.9 - v.z * 5.3 + s2) * Math.sin(v.y * 6.4 + s1);
    // Horizontal limestone bedding planes
    const strata = Math.sin(v.y * 7.8 + n1 * 1.4) * 0.08;
    const disp = 1.0 + n1 * 0.22 + n2 * 0.085 + strata;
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
  const geo = new THREE.LatheGeometry(pts, 24);
  geo.computeVertexNormals();
  return geo;
}
