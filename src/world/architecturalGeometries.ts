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
