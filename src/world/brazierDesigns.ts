import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type BrazierVariant = 'ceremonial' | 'civic' | 'domestic' | 'harbour';

export interface BrazierDesignMeta {
  variant: BrazierVariant;
  /** World flame center height above base at scale = 1. */
  flameOffsetY: number;
  /** Coal bed height above base at scale = 1. */
  coalOffsetY: number;
  emberRadius: number;
  flameWidth: number;
  flameHeight: number;
  glowCoreScale: [number, number];
  glowCoronaScale: [number, number];
  shadowRadius: number;
  bounceRadius: number;
}

export interface BrazierDesignGeometries {
  metalGeo: THREE.BufferGeometry;
  stoneGeo: THREE.BufferGeometry | null;
  coalBedGeo: THREE.BufferGeometry;
  meta: BrazierDesignMeta;
}

const DESIGN_META: Record<BrazierVariant, BrazierDesignMeta> = {
  ceremonial: {
    variant: 'ceremonial',
    flameOffsetY: 1.34,
    coalOffsetY: 0.91,
    emberRadius: 0.34,
    flameWidth: 0.68,
    flameHeight: 0.90,
    glowCoreScale: [1.32, 1.56],
    glowCoronaScale: [2.75, 2.95],
    shadowRadius: 1.25,
    bounceRadius: 3.4,
  },
  civic: {
    variant: 'civic',
    flameOffsetY: 1.24,
    coalOffsetY: 0.85,
    emberRadius: 0.36,
    flameWidth: 0.64,
    flameHeight: 0.82,
    glowCoreScale: [1.22, 1.44],
    glowCoronaScale: [2.55, 2.75],
    shadowRadius: 1.22,
    bounceRadius: 3.3,
  },
  domestic: {
    variant: 'domestic',
    flameOffsetY: 0.96,
    coalOffsetY: 0.61,
    emberRadius: 0.24,
    flameWidth: 0.46,
    flameHeight: 0.64,
    glowCoreScale: [0.92, 1.12],
    glowCoronaScale: [1.95, 2.15],
    shadowRadius: 0.88,
    bounceRadius: 2.35,
  },
  harbour: {
    variant: 'harbour',
    flameOffsetY: 1.42,
    coalOffsetY: 0.99,
    emberRadius: 0.32,
    flameWidth: 0.66,
    flameHeight: 0.94,
    glowCoreScale: [1.36, 1.62],
    glowCoronaScale: [2.85, 3.05],
    shadowRadius: 1.18,
    bounceRadius: 3.55,
  },
};

export function getBrazierDesignMeta(variant: BrazierVariant): BrazierDesignMeta {
  return DESIGN_META[variant];
}

function normalizeAndMerge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const normalized: THREE.BufferGeometry[] = [];
  for (const src of parts) {
    const g = src.index ? src.toNonIndexed() : src.clone();
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const pos = g.getAttribute('position');
    if (!g.getAttribute('uv')) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2));
    }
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
  if (!merged) throw new Error('mergeGeometries returned null while building brazier design');
  return merged;
}

function xform(
  geo: THREE.BufferGeometry,
  pos: [number, number, number],
  rot: [number, number, number] = [0, 0, 0],
  scale: [number, number, number] = [1, 1, 1]
): THREE.BufferGeometry {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2]));
  m.compose(new THREE.Vector3(pos[0], pos[1], pos[2]), q, new THREE.Vector3(scale[0], scale[1], scale[2]));
  geo.applyMatrix4(m);
  return geo;
}

/** Deterministic lumpy glowing coal/billet bed tailored per brazier variant. */
function makeCoalBed(radius: number, count: number, heightScale: number, seed: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // Mound core
  parts.push(xform(new THREE.DodecahedronGeometry(radius * 0.72, 1), [0, 0.01, 0], [0, seed * 0.3, 0], [1, 0.32 * heightScale, 1]));
  let s = seed >>> 0;
  const rng = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < count; i++) {
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(rng()) * radius * 0.85;
    const sz = radius * (0.14 + rng() * 0.14);
    parts.push(
      xform(
        new THREE.DodecahedronGeometry(sz, 0),
        [Math.cos(a) * r, 0.03 + (1 - r / radius) * 0.08 * heightScale, Math.sin(a) * r],
        [rng() * Math.PI, rng() * Math.PI, rng() * Math.PI],
        [1.1 + rng() * 0.45, 0.65 + rng() * 0.35, 0.85 + rng() * 0.35]
      )
    );
  }
  return normalizeAndMerge(parts);
}

function buildCeremonial(): BrazierDesignGeometries {
  const metal: THREE.BufferGeometry[] = [];
  // Three tall splayed bronze tripod legs with lion-paw feet and knee moldings
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    // Paw foot pad
    metal.push(xform(new THREE.CylinderGeometry(0.055, 0.082, 0.06, 8), [ca * 0.44, 0.03, sa * 0.44]));
    // Splayed main leg shaft leaning slightly inward toward the bowl rim
    const leg = new THREE.CylinderGeometry(0.032, 0.044, 0.90, 8);
    const pBottom = new THREE.Vector3(ca * 0.42, 0.05, sa * 0.42);
    const pTop = new THREE.Vector3(ca * 0.25, 0.92, sa * 0.25);
    const mid = pBottom.clone().add(pTop).multiplyScalar(0.5);
    const dir = pTop.clone().sub(pBottom).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    leg.applyMatrix4(new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1)));
    metal.push(leg);
    // Volute bracket cap supporting the bowl
    metal.push(xform(new THREE.BoxGeometry(0.08, 0.11, 0.10), [ca * 0.27, 0.90, sa * 0.27], [0, -a, 0]));
    // Decorative ring handle outside the bowl rim
    metal.push(
      xform(
        new THREE.TorusGeometry(0.068, 0.014, 8, 16),
        [Math.cos(a + Math.PI / 3) * 0.455, 0.87, Math.sin(a + Math.PI / 3) * 0.455],
        [0, -(a + Math.PI / 3) + Math.PI / 2, 0]
      )
    );
  }
  // Triangular lower & upper cross-stretchers (horizontal rings)
  metal.push(xform(new THREE.TorusGeometry(0.32, 0.022, 8, 18), [0, 0.36, 0], [Math.PI / 2, 0, 0]));
  metal.push(xform(new THREE.TorusGeometry(0.255, 0.018, 8, 18), [0, 0.72, 0], [Math.PI / 2, 0, 0]));
  // Wide fluted gadrooned bronze bowl with stepped molded rim
  const profile = [
    new THREE.Vector2(0.0, 0.67),
    new THREE.Vector2(0.18, 0.69),
    new THREE.Vector2(0.32, 0.75),
    new THREE.Vector2(0.41, 0.86),
    new THREE.Vector2(0.45, 0.92),
    new THREE.Vector2(0.46, 0.96),
    new THREE.Vector2(0.39, 0.96),
    new THREE.Vector2(0.34, 0.84),
    new THREE.Vector2(0.0, 0.80),
  ];
  metal.push(new THREE.LatheGeometry(profile, 24));
  // Fluted bosses around bowl belly
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI * 2) / 12;
    metal.push(
      xform(
        new THREE.CapsuleGeometry(0.016, 0.09, 3, 6),
        [Math.cos(a) * 0.39, 0.85, Math.sin(a) * 0.39],
        [0.42 * Math.sin(a), 0, -0.42 * Math.cos(a)]
      )
    );
  }
  return {
    metalGeo: normalizeAndMerge(metal),
    stoneGeo: null,
    coalBedGeo: makeCoalBed(0.34, 18, 1.25, 101),
    meta: DESIGN_META.ceremonial,
  };
}

function buildCivic(): BrazierDesignGeometries {
  const stone: THREE.BufferGeometry[] = [];
  const metal: THREE.BufferGeometry[] = [];
  // Stepped square dressed limestone plinth (robust public civic monument look)
  stone.push(xform(new THREE.BoxGeometry(0.86, 0.16, 0.86), [0, 0.08, 0]));
  stone.push(xform(new THREE.BoxGeometry(0.66, 0.42, 0.66), [0, 0.37, 0]));
  stone.push(xform(new THREE.BoxGeometry(0.76, 0.10, 0.76), [0, 0.63, 0]));
  // Four short bronze corner scroll feet lifting the heavy fire-pan off the limestone cap
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      metal.push(xform(new THREE.BoxGeometry(0.085, 0.10, 0.085), [sx * 0.29, 0.73, sz * 0.29]));
      // Flanged corner lug/finial
      metal.push(xform(new THREE.CylinderGeometry(0.028, 0.042, 0.09, 8), [sx * 0.36, 0.90, sz * 0.36]));
    }
  }
  // Heavy octagonal flanged public bronze fire-basin (rotate around Z after PI/2 X-flip so rim stays flat!)
  metal.push(xform(new THREE.CylinderGeometry(0.45, 0.36, 0.18, 8), [0, 0.82, 0]));
  metal.push(xform(new THREE.TorusGeometry(0.44, 0.032, 8, 8), [0, 0.90, 0], [Math.PI / 2, 0, Math.PI / 8]));
  // Iron corner strap bands
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    metal.push(xform(new THREE.BoxGeometry(0.05, 0.19, 0.04), [Math.cos(a) * 0.40, 0.82, Math.sin(a) * 0.40], [0, -a, 0]));
  }
  return {
    metalGeo: normalizeAndMerge(metal),
    stoneGeo: normalizeAndMerge(stone),
    coalBedGeo: makeCoalBed(0.35, 16, 1.05, 202),
    meta: DESIGN_META.civic,
  };
}

function buildDomestic(): BrazierDesignGeometries {
  const metal: THREE.BufferGeometry[] = [];
  // Compact low courtyard tripod-ring stand (intimate Pompeian / Ionian peristyle scale)
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    metal.push(xform(new THREE.CylinderGeometry(0.032, 0.046, 0.035, 8), [ca * 0.28, 0.0175, sa * 0.28]));
    const leg = new THREE.CylinderGeometry(0.020, 0.026, 0.56, 7);
    const pBottom = new THREE.Vector3(ca * 0.27, 0.03, sa * 0.27);
    const pTop = new THREE.Vector3(ca * 0.19, 0.56, sa * 0.19);
    const mid = pBottom.clone().add(pTop).multiplyScalar(0.5);
    const dir = pTop.clone().sub(pBottom).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    leg.applyMatrix4(new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1)));
    metal.push(leg);
  }
  // Slender mid ring stretcher
  metal.push(xform(new THREE.TorusGeometry(0.22, 0.014, 7, 16), [0, 0.26, 0], [Math.PI / 2, 0, 0]));
  // Shallow bronze-rimmed household dish
  const profile = [
    new THREE.Vector2(0.0, 0.48),
    new THREE.Vector2(0.14, 0.49),
    new THREE.Vector2(0.26, 0.55),
    new THREE.Vector2(0.32, 0.62),
    new THREE.Vector2(0.29, 0.64),
    new THREE.Vector2(0.23, 0.58),
    new THREE.Vector2(0.0, 0.55),
  ];
  metal.push(new THREE.LatheGeometry(profile, 20));
  return {
    metalGeo: normalizeAndMerge(metal),
    stoneGeo: null,
    coalBedGeo: makeCoalBed(0.24, 12, 0.9, 303),
    meta: DESIGN_META.domestic,
  };
}

function buildHarbour(): BrazierDesignGeometries {
  const stone: THREE.BufferGeometry[] = [];
  const metal: THREE.BufferGeometry[] = [];
  // Heavy octagonal dark-stone quay bollard base (weatherproof, wind-resistant)
  stone.push(xform(new THREE.CylinderGeometry(0.46, 0.52, 0.22, 8), [0, 0.11, 0]));
  stone.push(xform(new THREE.CylinderGeometry(0.34, 0.41, 0.44, 8), [0, 0.44, 0]));
  stone.push(xform(new THREE.CylinderGeometry(0.40, 0.36, 0.09, 8), [0, 0.70, 0]));
  // Utilitarian wrought-iron / dark-bronze barred fire-basket (8 ribs + 2 riveted hoops + solid grate pan)
  metal.push(xform(new THREE.CylinderGeometry(0.29, 0.24, 0.08, 10), [0, 0.78, 0]));
  metal.push(xform(new THREE.TorusGeometry(0.33, 0.024, 7, 16), [0, 0.89, 0], [Math.PI / 2, 0, 0]));
  metal.push(xform(new THREE.TorusGeometry(0.40, 0.028, 7, 16), [0, 1.07, 0], [Math.PI / 2, 0, 0]));
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI * 2) / 8;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const pBottom = new THREE.Vector3(ca * 0.26, 0.76, sa * 0.26);
    const pTop = new THREE.Vector3(ca * 0.41, 1.11, sa * 0.41);
    const mid = pBottom.clone().add(pTop).multiplyScalar(0.5);
    const dir = pTop.clone().sub(pBottom).normalize();
    const rib = new THREE.BoxGeometry(0.036, pTop.distanceTo(pBottom), 0.028);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    rib.applyMatrix4(new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1)));
    metal.push(rib);
  }
  return {
    metalGeo: normalizeAndMerge(metal),
    stoneGeo: normalizeAndMerge(stone),
    coalBedGeo: makeCoalBed(0.32, 20, 1.45, 404),
    meta: DESIGN_META.harbour,
  };
}

const cache = new Map<BrazierVariant, BrazierDesignGeometries>();

export function getBrazierDesignGeometries(variant: BrazierVariant): BrazierDesignGeometries {
  const hit = cache.get(variant);
  if (hit) return hit;
  let built: BrazierDesignGeometries;
  switch (variant) {
    case 'ceremonial':
      built = buildCeremonial();
      break;
    case 'civic':
      built = buildCivic();
      break;
    case 'domestic':
      built = buildDomestic();
      break;
    case 'harbour':
      built = buildHarbour();
      break;
  }
  cache.set(variant, built);
  return built;
}

export function disposeBrazierDesignGeometries(): void {
  for (const d of cache.values()) {
    d.metalGeo.dispose();
    d.stoneGeo?.dispose();
    d.coalBedGeo.dispose();
  }
  cache.clear();
}
