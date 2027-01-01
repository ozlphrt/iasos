import * as THREE from 'three';

export type HistoricalFixtureFamily =
  | 'terracotta_lamp'
  | 'hanging_bronze_lamp'
  | 'candelabrum_stand'
  | 'wall_torch';

export interface FixtureFamilyGeometry {
  stoneGeo: THREE.BufferGeometry | null;
  clayGeo: THREE.BufferGeometry | null;
  bronzeGeo: THREE.BufferGeometry | null;
  ironGeo: THREE.BufferGeometry | null;
  woodGeo: THREE.BufferGeometry | null;
  /** Local flame positions relative to the fixture origin (wall-mounted back flush at z=0 facing +Z; floor stand base at y=0). */
  flameOffsets: ReadonlyArray<readonly [number, number, number]>;
  flameScale: number;
  isTorch: boolean;
}

interface Accum {
  pos: number[];
  nrm: number[];
  uv: number[];
  idx: number[];
}

function makeAccum(): Accum {
  return { pos: [], nrm: [], uv: [], idx: [] };
}

function appendGeo(a: Accum, geo: THREE.BufferGeometry, matrix?: THREE.Matrix4): void {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  if (matrix) g.applyMatrix4(matrix);
  if (!g.attributes.normal) g.computeVertexNormals();
  const pos = g.attributes.position as THREE.BufferAttribute;
  const nrm = g.attributes.normal as THREE.BufferAttribute;
  const uv = g.attributes.uv as THREE.BufferAttribute | undefined;
  const base = a.pos.length / 3;
  for (let i = 0; i < pos.count; i++) {
    a.pos.push(pos.getX(i), pos.getY(i), pos.getZ(i));
    a.nrm.push(nrm.getX(i), nrm.getY(i), nrm.getZ(i));
    if (uv) a.uv.push(uv.getX(i), uv.getY(i));
    else a.uv.push(0.5, 0.5);
    a.idx.push(base + i);
  }
  g.dispose();
}

function finalize(a: Accum): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(a.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(a.nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(a.uv, 2));
  g.setIndex(a.idx);
  g.computeBoundingSphere();
  return g;
}

function appendBox(
  a: Accum,
  w: number,
  h: number,
  d: number,
  tx: number,
  ty: number,
  tz: number,
  rx = 0,
  ry = 0,
  rz = 0
): void {
  const geo = new THREE.BoxGeometry(w, h, d);
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(tx, ty, tz),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(1, 1, 1)
  );
  appendGeo(a, geo, m);
  geo.dispose();
}

function appendTubeBetween(
  a: Accum,
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  r0: number,
  r1: number,
  segs = 7
): void {
  const dir = new THREE.Vector3().subVectors(p1, p0);
  const len = dir.length();
  if (len < 1e-4) return;
  const geo = new THREE.CylinderGeometry(r1, r0, len, segs, 1);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  const mid = new THREE.Vector3().addVectors(p0, p1).multiplyScalar(0.5);
  const m = new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1));
  appendGeo(a, geo, m);
  geo.dispose();
}

/**
 * Q1 — Mould-made Roman terracotta oil lamp resting on a carved limestone wall shelf
 * with tapered triangular corbel bracket. Back wall plane is at `z = 0`, facing `+Z`.
 */
function buildTerracottaLampFamily(): FixtureFamilyGeometry {
  const stone = makeAccum();
  const clay = makeAccum();

  // Horizontal carved shelf ledge (0.44 x 0.068 x 0.28 m)
  appendBox(stone, 0.44, 0.068, 0.28, 0, 0.0, 0.14);
  // Subtle lower moulding fillet
  appendBox(stone, 0.40, 0.025, 0.23, 0, -0.044, 0.115);
  // Tapered stepped triangular corbel bracket under shelf
  const corbelSteps: Array<[number, number, number, number]> = [
    [0.24, 0.055, 0.19, -0.08],
    [0.18, 0.06, 0.13, -0.135],
    [0.12, 0.06, 0.075, -0.19],
  ];
  for (const [w, h, d, cy] of corbelSteps) {
    appendBox(stone, w, h, d, 0, cy, d * 0.5);
  }

  // Mould-made Roman round oil lamp resting flush on shelf top (y = 0.034)
  const lampProfile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.062, 0.0),
    new THREE.Vector2(0.088, 0.028),
    new THREE.Vector2(0.092, 0.056),
    new THREE.Vector2(0.074, 0.082),
    new THREE.Vector2(0.056, 0.086),
    new THREE.Vector2(0.046, 0.072),
    new THREE.Vector2(0.015, 0.070),
    new THREE.Vector2(0.0, 0.070),
  ];
  const bodyGeo = new THREE.LatheGeometry(lampProfile, 14);
  appendGeo(clay, bodyGeo, new THREE.Matrix4().makeTranslation(0, 0.034, 0.13));
  bodyGeo.dispose();

  // Projecting wick nozzle toward +Z
  appendTubeBetween(
    clay,
    new THREE.Vector3(0, 0.082, 0.19),
    new THREE.Vector3(0, 0.106, 0.275),
    0.032,
    0.020,
    8
  );
  // Nozzle rim lip
  const rimGeo = new THREE.TorusGeometry(0.018, 0.006, 6, 10);
  appendGeo(
    clay,
    rimGeo,
    new THREE.Matrix4().compose(
      new THREE.Vector3(0, 0.109, 0.275),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI * 0.45, 0, 0)),
      new THREE.Vector3(1, 1, 1)
    )
  );
  rimGeo.dispose();

  // Rear ring loop handle toward -Z
  const handleGeo = new THREE.TorusGeometry(0.034, 0.010, 6, 12, Math.PI * 1.45);
  appendGeo(
    clay,
    handleGeo,
    new THREE.Matrix4().compose(
      new THREE.Vector3(0, 0.105, 0.052),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 2, -0.35)),
      new THREE.Vector3(1, 1, 1)
    )
  );
  handleGeo.dispose();

  return {
    stoneGeo: finalize(stone),
    clayGeo: finalize(clay),
    bronzeGeo: null,
    ironGeo: null,
    woodGeo: null,
    flameOffsets: [[0, 0.155, 0.278]],
    flameScale: 0.42,
    isTorch: false,
  };
}

/**
 * Q2 — Hanging Roman bronze oil lamp suspended on twin V-chains from a forged wall
 * scroll bracket. Backplate sits flush at `z = 0`, projecting outward along `+Z`.
 */
function buildHangingBronzeLampFamily(): FixtureFamilyGeometry {
  const bronze = makeAccum();

  // Vertical forged wall backplate
  appendBox(bronze, 0.055, 0.28, 0.020, 0, 0.05, 0.010);
  // Horizontal projecting bracket arm
  appendBox(bronze, 0.026, 0.026, 0.30, 0, 0.165, 0.16);
  // Lower diagonal scroll brace
  appendTubeBetween(
    bronze,
    new THREE.Vector3(0, 0.01, 0.02),
    new THREE.Vector3(0, 0.16, 0.16),
    0.011,
    0.011,
    6
  );
  // Hook ring at tip of bracket
  const hookGeo = new THREE.TorusGeometry(0.022, 0.006, 6, 10);
  appendGeo(
    bronze,
    hookGeo,
    new THREE.Matrix4().compose(
      new THREE.Vector3(0, 0.138, 0.30),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 2, 0)),
      new THREE.Vector3(1, 1, 1)
    )
  );
  hookGeo.dispose();

  // Top suspension ring + twin slender V-chains descending to lamp rim
  appendTubeBetween(bronze, new THREE.Vector3(0, 0.125, 0.30), new THREE.Vector3(0, 0.075, 0.30), 0.007, 0.007, 6);
  appendTubeBetween(bronze, new THREE.Vector3(0, 0.075, 0.30), new THREE.Vector3(-0.088, -0.17, 0.30), 0.006, 0.006, 5);
  appendTubeBetween(bronze, new THREE.Vector3(0, 0.075, 0.30), new THREE.Vector3(0.088, -0.17, 0.30), 0.006, 0.006, 5);
  // Rear stabilizing chain link
  appendTubeBetween(bronze, new THREE.Vector3(0, 0.075, 0.30), new THREE.Vector3(0, -0.165, 0.22), 0.0055, 0.0055, 5);

  // Pedestaled bronze oil-lamp bowl centered at (0, -0.22, 0.30)
  const bowlProfile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.048, 0.0),
    new THREE.Vector2(0.042, 0.022),
    new THREE.Vector2(0.098, 0.058),
    new THREE.Vector2(0.104, 0.084),
    new THREE.Vector2(0.086, 0.096),
    new THREE.Vector2(0.064, 0.072),
    new THREE.Vector2(0.0, 0.070),
  ];
  const bowlGeo = new THREE.LatheGeometry(bowlProfile, 14);
  appendGeo(bronze, bowlGeo, new THREE.Matrix4().makeTranslation(0, -0.255, 0.30));
  bowlGeo.dispose();

  // Projecting wick spout toward +Z
  appendTubeBetween(
    bronze,
    new THREE.Vector3(0, -0.195, 0.375),
    new THREE.Vector3(0, -0.170, 0.455),
    0.028,
    0.017,
    8
  );
  // Rear circular finger handle
  const handleGeo = new THREE.TorusGeometry(0.036, 0.009, 6, 12);
  appendGeo(
    bronze,
    handleGeo,
    new THREE.Matrix4().compose(
      new THREE.Vector3(0, -0.175, 0.19),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 2, 0)),
      new THREE.Vector3(1, 1, 1)
    )
  );
  handleGeo.dispose();

  return {
    stoneGeo: null,
    clayGeo: null,
    bronzeGeo: finalize(bronze),
    ironGeo: null,
    woodGeo: null,
    flameOffsets: [[0, -0.125, 0.455]],
    flameScale: 0.44,
    isTorch: false,
  };
}

/**
 * Q3 — Tall floor-standing 3-arm bronze candelabrum with scrolled tripod claw feet,
 * ringed column shaft, ornamental acanthus finial, and 3 dished oil-lamp arms.
 * Base rests flush on `y = 0`.
 */
function buildCandelabrumStandFamily(): FixtureFamilyGeometry {
  const bronze = makeAccum();

  // 3 curved tripod claw feet anchored at y = 0 (radius 0.28 m)
  for (let i = 0; i < 3; i++) {
    const ang = (i * Math.PI * 2) / 3;
    const cx = Math.cos(ang);
    const cz = Math.sin(ang);
    appendTubeBetween(
      bronze,
      new THREE.Vector3(cx * 0.28, 0.02, cz * 0.28),
      new THREE.Vector3(cx * 0.16, 0.12, cz * 0.16),
      0.022,
      0.026,
      7
    );
    appendTubeBetween(
      bronze,
      new THREE.Vector3(cx * 0.16, 0.12, cz * 0.16),
      new THREE.Vector3(0, 0.22, 0),
      0.026,
      0.036,
      7
    );
    // Claw paw pad grounded on y=0
    appendBox(bronze, 0.068, 0.030, 0.068, cx * 0.285, 0.015, cz * 0.285, 0, -ang, 0);
  }

  // Slender turned/ringed bronze column shaft (y = 0.20..1.48 m)
  const shaftProfile = [
    new THREE.Vector2(0.0, 0.18),
    new THREE.Vector2(0.060, 0.18),
    new THREE.Vector2(0.072, 0.22),
    new THREE.Vector2(0.038, 0.29),
    new THREE.Vector2(0.032, 0.56),
    new THREE.Vector2(0.052, 0.60),
    new THREE.Vector2(0.030, 0.64),
    new THREE.Vector2(0.026, 0.96),
    new THREE.Vector2(0.048, 1.00),
    new THREE.Vector2(0.025, 1.04),
    new THREE.Vector2(0.022, 1.32),
    new THREE.Vector2(0.056, 1.36),
    new THREE.Vector2(0.030, 1.44),
    new THREE.Vector2(0.045, 1.54),
    new THREE.Vector2(0.018, 1.66),
    new THREE.Vector2(0.0, 1.70),
  ];
  const shaftGeo = new THREE.LatheGeometry(shaftProfile, 12);
  appendGeo(bronze, shaftGeo);
  shaftGeo.dispose();

  // 3 graceful curved branching arms (120° apart) carrying drip saucers & oil lamps
  const flameOffsets: Array<readonly [number, number, number]> = [];
  const dishR = 0.22;
  for (let i = 0; i < 3; i++) {
    const ang = (i * Math.PI * 2) / 3;
    const cx = Math.cos(ang);
    const cz = Math.sin(ang);
    appendTubeBetween(
      bronze,
      new THREE.Vector3(cx * 0.03, 1.34, cz * 0.03),
      new THREE.Vector3(cx * 0.14, 1.30, cz * 0.14),
      0.014,
      0.012,
      6
    );
    appendTubeBetween(
      bronze,
      new THREE.Vector3(cx * 0.14, 1.30, cz * 0.14),
      new THREE.Vector3(cx * dishR, 1.40, cz * dishR),
      0.012,
      0.010,
      6
    );
    const saucerGeo = new THREE.CylinderGeometry(0.068, 0.036, 0.032, 10);
    appendGeo(bronze, saucerGeo, new THREE.Matrix4().makeTranslation(cx * dishR, 1.415, cz * dishR));
    saucerGeo.dispose();
    const cupGeo = new THREE.CylinderGeometry(0.036, 0.028, 0.038, 8);
    appendGeo(bronze, cupGeo, new THREE.Matrix4().makeTranslation(cx * dishR, 1.445, cz * dishR));
    cupGeo.dispose();
    flameOffsets.push([cx * dishR, 1.49, cz * dishR]);
  }

  return {
    stoneGeo: null,
    clayGeo: null,
    bronzeGeo: finalize(bronze),
    ironGeo: null,
    woodGeo: null,
    flameOffsets,
    flameScale: 0.46,
    isTorch: false,
  };
}

/**
 * Q4 — Angled wall torch in forged iron wall bracket with lower collar & openwork basket.
 * Wall mounting strap sits flush at `z = 0`, torch tilts outward along `+Z`.
 */
function buildWallTorchFamily(): FixtureFamilyGeometry {
  const iron = makeAccum();
  const wood = makeAccum();

  // Vertical forged iron wall strap
  appendBox(iron, 0.055, 0.46, 0.020, 0, 0.0, 0.010);
  // Lower anchor ring & brace
  appendTubeBetween(iron, new THREE.Vector3(0, -0.18, 0.02), new THREE.Vector3(0, -0.12, 0.10), 0.012, 0.012, 6);
  // Upper protruding iron support arm + collar ring holding shaft
  appendTubeBetween(iron, new THREE.Vector3(0, 0.10, 0.02), new THREE.Vector3(0, 0.06, 0.165), 0.013, 0.012, 6);
  const collarGeo = new THREE.TorusGeometry(0.044, 0.010, 6, 10);
  appendGeo(
    iron,
    collarGeo,
    new THREE.Matrix4().compose(
      new THREE.Vector3(0, 0.06, 0.165),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI * 0.5 - 0.31, 0, 0)),
      new THREE.Vector3(1, 1, 1)
    )
  );
  collarGeo.dispose();

  // Tapered wrapped-timber torch shaft tilted ~18° outward away from wall
  const pBot = new THREE.Vector3(0, -0.22, 0.065);
  const pTop = new THREE.Vector3(0, 0.39, 0.265);
  appendTubeBetween(wood, pBot, pTop, 0.022, 0.048, 8);
  // Pitch-soaked rag head cap
  const headGeo = new THREE.CylinderGeometry(0.066, 0.046, 0.12, 8);
  const qTilt = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3().subVectors(pTop, pBot).normalize()
  );
  appendGeo(wood, headGeo, new THREE.Matrix4().compose(new THREE.Vector3(0, 0.42, 0.275), qTilt, new THREE.Vector3(1, 1, 1)));
  headGeo.dispose();

  // Openwork forged iron fire-basket crown ribs & rim
  const rimTop = new THREE.TorusGeometry(0.078, 0.010, 6, 10);
  appendGeo(
    iron,
    rimTop,
    new THREE.Matrix4().compose(
      new THREE.Vector3(0, 0.46, 0.288),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI * 0.5 - 0.31, 0, 0)),
      new THREE.Vector3(1, 1, 1)
    )
  );
  rimTop.dispose();
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const rx = Math.cos(a);
    const rz = Math.sin(a);
    appendTubeBetween(
      iron,
      new THREE.Vector3(rx * 0.048, 0.34, 0.248 + rz * 0.048),
      new THREE.Vector3(rx * 0.078, 0.46, 0.288 + rz * 0.078),
      0.008,
      0.008,
      5
    );
  }

  return {
    stoneGeo: null,
    clayGeo: null,
    bronzeGeo: null,
    ironGeo: finalize(iron),
    woodGeo: finalize(wood),
    flameOffsets: [[0, 0.54, 0.315]],
    flameScale: 0.92,
    isTorch: true,
  };
}

const cache = new Map<HistoricalFixtureFamily, FixtureFamilyGeometry>();

export function getHistoricalFixtureGeometry(family: HistoricalFixtureFamily): FixtureFamilyGeometry {
  const hit = cache.get(family);
  if (hit) return hit;
  let built: FixtureFamilyGeometry;
  switch (family) {
    case 'terracotta_lamp':
      built = buildTerracottaLampFamily();
      break;
    case 'hanging_bronze_lamp':
      built = buildHangingBronzeLampFamily();
      break;
    case 'candelabrum_stand':
      built = buildCandelabrumStandFamily();
      break;
    case 'wall_torch':
      built = buildWallTorchFamily();
      break;
  }
  cache.set(family, built);
  return built;
}

export function disposeHistoricalFixtureGeometries(): void {
  for (const g of cache.values()) {
    g.stoneGeo?.dispose();
    g.clayGeo?.dispose();
    g.bronzeGeo?.dispose();
    g.ironGeo?.dispose();
    g.woodGeo?.dispose();
  }
  cache.clear();
}
