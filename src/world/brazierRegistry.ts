import { civicLocalToWorld, rotatePointAround, VILLA_ROT_Y } from './civicTransform.ts';
import { getBrazierDesignMeta, type BrazierVariant } from './brazierDesigns.ts';
import { sampleTerrainHeight } from './terrain.ts';

export interface BrazierFlickerSample {
  intensity: number;
  swayX: number;
  swayZ: number;
  rotJitter: number;
}

export interface WorldBrazierSpec {
  id: string;
  /** Architectural/functional brazier design variant. */
  variant: BrazierVariant;
  /** World base position (same datum passed to `<RomanBrazier position=... />`). */
  x: number;
  y: number;
  z: number;
  scale: number;
  /** World flame center Y (computed from variant's `flameOffsetY * scale`). */
  flameY: number;
  /** Effective firelight falloff radius in meters. */
  radius: number;
  /** Relative intensity multiplier (matches basin size). */
  weight: number;
  phase: number;
  /** True for non-strict conjectural fixtures (e.g., molehead watch towers). */
  isConjectural?: boolean;
}

/**
 * Coherent, band-limited 3-harmonic flame flicker (no harsh random strobe).
 * Shared by RomanBrazier meshes/halos, ground tripod shadow discs, shader firelight,
 * and pooled dynamic point lights so everything breathes in perfect lockstep.
 */
export function computeBrazierFlicker(
  time: number,
  phase: number,
  reducedMotion = false
): BrazierFlickerSample {
  if (reducedMotion) {
    return { intensity: 1.0, swayX: 0, swayZ: 0, rotJitter: 0 };
  }
  const t = time + phase;
  const raw =
    Math.sin(t * 5.1) * 0.055 +
    Math.sin(t * 9.7 + 1.3) * 0.038 +
    Math.sin(t * 16.3 + 2.7) * 0.022;
  const intensity = Math.max(0.87, Math.min(1.13, 1.0 + raw));
  const swayX = (Math.sin(t * 4.3 + 0.6) * 0.032 + Math.sin(t * 11.2) * 0.014);
  const swayZ = (Math.cos(t * 3.9 + 1.1) * 0.030 + Math.sin(t * 12.7 + 0.4) * 0.012);
  const rotJitter = Math.sin(t * 4.7 + 0.8) * 0.045;
  return { intensity, swayX, swayZ, rotJitter };
}

function makeCivicBrazier(
  id: string,
  variant: BrazierVariant,
  lx: number,
  baseY: number,
  lz: number,
  scale: number,
  radius: number,
  weight: number
): WorldBrazierSpec {
  const w = civicLocalToWorld(lx, lz);
  const meta = getBrazierDesignMeta(variant);
  return {
    id,
    variant,
    x: w.x,
    y: baseY,
    z: w.z,
    scale,
    flameY: baseY + meta.flameOffsetY * scale,
    radius,
    weight,
    phase: w.x * 0.37 + w.z * 0.53,
  };
}

const VILLA_BRAZIER_XZ = rotatePointAround(207.0, 520.0, 207.0, 517.0, VILLA_ROT_Y);
const DOMESTIC_META = getBrazierDesignMeta('domestic');

export const THEATRE_WORLD_ORIGIN = { x: 201, y: 27.0, z: 150, rotY: -Math.PI * 0.25 } as const;

export function theatreLocalToWorld(lx: number, ly: number, lz: number): { x: number; y: number; z: number } {
  const c = Math.cos(THEATRE_WORLD_ORIGIN.rotY);
  const s = Math.sin(THEATRE_WORLD_ORIGIN.rotY);
  return {
    x: THEATRE_WORLD_ORIGIN.x + lx * c + lz * s,
    y: THEATRE_WORLD_ORIGIN.y + ly,
    z: THEATRE_WORLD_ORIGIN.z - lx * s + lz * c,
  };
}

export interface LocalBrazierSpec {
  id: string;
  variant: BrazierVariant;
  lx: number;
  ly: number;
  lz: number;
  scale: number;
  radius: number;
  weight: number;
}

const THEATRE_DIAZ_R = 20.45;
const THEATRE_DIAZ_THETA = 0.435 * Math.PI;
const THEATRE_ELLIPSE_Z = 1.20;
// Rear entrance TH-03 jamb pier centers (r = 32.375, opening 5.23 m + 0.65 m jambs, top y = 13.15)
const THEATRE_REAR_R = 32.375;
const THEATRE_REAR_THETA = (2.615 + 0.325) / THEATRE_REAR_R;

const CIVIC_META = getBrazierDesignMeta('civic');

function makeWorldBrazier(
  id: string,
  variant: BrazierVariant,
  x: number,
  y: number,
  z: number,
  scale: number,
  radius: number,
  weight: number,
  isConjectural = false
): WorldBrazierSpec {
  const meta = getBrazierDesignMeta(variant);
  return {
    id,
    variant,
    x,
    y,
    z,
    scale,
    flameY: y + meta.flameOffsetY * scale,
    radius,
    weight,
    phase: x * 0.37 + z * 0.53,
    isConjectural,
  };
}

export const THEATRE_LOCAL_BRAZIERS: ReadonlyArray<LocalBrazierSpec> = [
  // Pair 1: parodos / stage wing flanking ceremonial bronze tripods
  { id: 'theatre-parodos-w', variant: 'ceremonial', lx: -10.6, ly: 0.20, lz: -6.9, scale: 1.15, radius: 12.0, weight: 1.15 },
  { id: 'theatre-parodos-e', variant: 'ceremonial', lx: 10.6, ly: 0.20, lz: -6.9, scale: 1.15, radius: 12.0, weight: 1.15 },
  // Pair 1b (R2): stage front left/right approved stone-pedestal braziers on logeion platform top (y = 1.325)
  { id: 'theatre-stage-w', variant: 'civic', lx: -9.4, ly: 1.325, lz: -9.6, scale: 1.20, radius: 14.0, weight: 1.25 },
  { id: 'theatre-stage-e', variant: 'civic', lx: 9.4, ly: 1.325, lz: -9.6, scale: 1.20, radius: 14.0, weight: 1.25 },
  // Pair 1c (R2): stage skene entrance flank pair clear of doorways at 0, ±5.436
  { id: 'theatre-skene-door-w', variant: 'civic', lx: -3.2, ly: 1.325, lz: -11.4, scale: 1.20, radius: 14.0, weight: 1.25 },
  { id: 'theatre-skene-door-e', variant: 'civic', lx: 3.2, ly: 1.325, lz: -11.4, scale: 1.20, radius: 14.0, weight: 1.25 },
  // Pair 2: diazoma circulation flanks (dead center between flank stairs ±0.52π and first internal stairs ±0.347π)
  {
    id: 'theatre-diazoma-w',
    variant: 'civic',
    lx: -Math.sin(THEATRE_DIAZ_THETA) * THEATRE_DIAZ_R,
    ly: 5.94,
    lz: Math.cos(THEATRE_DIAZ_THETA) * THEATRE_DIAZ_R * THEATRE_ELLIPSE_Z,
    scale: 0.95,
    radius: 10.5,
    weight: 1.0,
  },
  {
    id: 'theatre-diazoma-e',
    variant: 'civic',
    lx: Math.sin(THEATRE_DIAZ_THETA) * THEATRE_DIAZ_R,
    ly: 5.94,
    lz: Math.cos(THEATRE_DIAZ_THETA) * THEATRE_DIAZ_R * THEATRE_ELLIPSE_Z,
    scale: 0.95,
    radius: 10.5,
    weight: 1.0,
  },
  // Pair 3: rear uphill entrance (TH-03) dressed stone jamb pier beacons (clear of 5.23 m doorway & ambulatory)
  {
    id: 'theatre-rear-w',
    variant: 'civic',
    lx: -Math.sin(THEATRE_REAR_THETA) * THEATRE_REAR_R,
    ly: 13.15,
    lz: Math.cos(THEATRE_REAR_THETA) * THEATRE_REAR_R * THEATRE_ELLIPSE_Z,
    scale: 0.82,
    radius: 11.0,
    weight: 1.0,
  },
  {
    id: 'theatre-rear-e',
    variant: 'civic',
    lx: Math.sin(THEATRE_REAR_THETA) * THEATRE_REAR_R,
    ly: 13.15,
    lz: Math.cos(THEATRE_REAR_THETA) * THEATRE_REAR_R * THEATRE_ELLIPSE_Z,
    scale: 0.82,
    radius: 11.0,
    weight: 1.0,
  },
];

function makeTheatreBrazier(b: LocalBrazierSpec): WorldBrazierSpec {
  const w = theatreLocalToWorld(b.lx, b.ly, b.lz);
  const meta = getBrazierDesignMeta(b.variant);
  return {
    id: b.id,
    variant: b.variant,
    x: w.x,
    y: w.y,
    z: w.z,
    scale: b.scale,
    flameY: w.y + meta.flameOffsetY * b.scale,
    radius: b.radius,
    weight: b.weight,
    phase: w.x * 0.37 + w.z * 0.53,
  };
}

/** R2: Prominent Council-Hall-style stone-pedestal braziers on both commercial quays. */
export const DOCKSIDE_BRAZIERS: ReadonlyArray<WorldBrazierSpec> = [
  // Western Quay (3 braziers along landward edge x = -66.2, safe from steps/cargo/vessels)
  makeWorldBrazier('dock-west-n', 'civic', -66.2, 1.35, 79.5, 1.25, 15.0, 1.25),
  makeWorldBrazier('dock-west-mid', 'civic', -66.2, 1.35, 105.5, 1.25, 15.0, 1.25),
  makeWorldBrazier('dock-west-s', 'civic', -66.2, 1.35, 140.5, 1.25, 15.0, 1.25),
  // Eastern Quay (3 symmetrical braziers along landward edge x = 380.2)
  makeWorldBrazier('dock-east-n', 'civic', 380.2, 1.35, 2.5, 1.25, 15.0, 1.25),
  makeWorldBrazier('dock-east-mid', 'civic', 380.2, 1.35, 25.5, 1.25, 15.0, 1.25),
  makeWorldBrazier('dock-east-s', 'civic', 380.2, 1.35, 48.5, 1.25, 15.0, 1.25),
];

/** R2: EXACTLY FOUR matching stone-pedestal braziers symmetrically framing Balık Pazarı courtyard. */
export const BALIK_PAZARI_BRAZIERS: ReadonlyArray<WorldBrazierSpec> = [
  makeWorldBrazier('balik-court-nw', 'civic', -122.5, 3.0, -274.5, 1.18, 14.0, 1.20),
  makeWorldBrazier('balik-court-ne', 'civic', -101.5, 3.0, -274.5, 1.18, 14.0, 1.20),
  makeWorldBrazier('balik-court-sw', 'civic', -122.5, 3.0, -247.5, 1.18, 14.0, 1.20),
  makeWorldBrazier('balik-court-se', 'civic', -101.5, 3.0, -247.5, 1.18, 14.0, 1.20),
];

/** R2: 8 inner portico + 2 North Propylon exterior grounded stone-pedestal braziers. */
export const AGORA_PORTICO_BRAZIERS: ReadonlyArray<WorldBrazierSpec> = [
  makeCivicBrazier('agora-ext-n-w', 'civic', 11.4, 4.50, -85.2, 1.18, 13.5, 1.20),
  makeCivicBrazier('agora-ext-n-e', 'civic', 24.6, 4.50, -85.2, 1.18, 13.5, 1.20),
  makeCivicBrazier('agora-port-n-w', 'civic', 0.0, 4.80, -70.2, 1.08, 12.0, 1.10),
  makeCivicBrazier('agora-port-n-e', 'civic', 36.0, 4.80, -70.2, 1.08, 12.0, 1.10),
  makeCivicBrazier('agora-port-s-w', 'civic', 0.0, 4.80, 18.2, 1.08, 12.0, 1.10),
  makeCivicBrazier('agora-port-s-e', 'civic', 36.0, 4.80, 18.2, 1.08, 12.0, 1.10),
  makeCivicBrazier('agora-port-w-n', 'civic', -14.8, 4.80, -48.0, 1.08, 12.0, 1.10),
  makeCivicBrazier('agora-port-w-s', 'civic', -14.8, 4.80, -4.0, 1.08, 12.0, 1.10),
  makeCivicBrazier('agora-port-e-n', 'civic', 51.0, 4.80, -48.0, 1.08, 12.0, 1.10),
  makeCivicBrazier('agora-port-e-s', 'civic', 51.0, 4.80, -4.0, 1.08, 12.0, 1.10),
];

/** R2: 2 exterior north-entry + 4 interior court grounded stone-pedestal braziers for South Agora. */
export const SOUTH_AGORA_BRAZIERS: ReadonlyArray<WorldBrazierSpec> = [
  makeCivicBrazier('s-agora-ext-n-w', 'civic', 23.8, 4.90, 37.8, 1.12, 13.0, 1.18),
  makeCivicBrazier('s-agora-ext-n-e', 'civic', 30.2, 4.90, 37.8, 1.12, 13.0, 1.18),
  makeCivicBrazier('s-agora-court-nw', 'civic', 22.0, 5.08, 46.0, 1.08, 12.5, 1.15),
  makeCivicBrazier('s-agora-court-ne', 'civic', 32.0, 5.08, 46.0, 1.08, 12.5, 1.15),
  makeCivicBrazier('s-agora-court-sw', 'civic', 22.0, 5.08, 52.5, 1.08, 12.5, 1.15),
  makeCivicBrazier('s-agora-court-se', 'civic', 32.0, 5.08, 52.5, 1.08, 12.5, 1.15),
];

/** R2: 2 matched interior Bouleuterion braziers on open north floor (clear of cavea outer R = 10.70 m, doorway & niche). */
export const BOULEUTERION_INTERIOR_BRAZIERS: ReadonlyArray<WorldBrazierSpec> = [
  makeCivicBrazier('boul-int-w', 'civic', -9.6, 4.83, 29.6, 1.05, 11.5, 1.15),
  makeCivicBrazier('boul-int-e', 'civic', 9.6, 4.83, 29.6, 1.05, 11.5, 1.15),
];

/** R2: All 4 original Bouleuterion civic braziers (entrance pair + bema pair) moved into InstancedMesh batch. */
export const BOULEUTERION_BRAZIERS: ReadonlyArray<WorldBrazierSpec> = [
  makeCivicBrazier('boul-nw', 'civic', -7.6, 4.8, 26.8, 1.0, 9.5, 0.95),
  makeCivicBrazier('boul-ne', 'civic', -4.4, 4.8, 26.8, 1.0, 9.5, 0.95),
  makeCivicBrazier('boul-sw', 'civic', -3.8, 4.83, 33.4, 1.12, 12.0, 1.20),
  makeCivicBrazier('boul-se', 'civic', 3.8, 4.83, 33.4, 1.12, 12.0, 1.20),
];

/** R2: 2 grounded civic braziers flanking Demeter & Kore sanctuary entry (replacing outdoor candelabra). */
export const DEMETER_BRAZIERS: ReadonlyArray<WorldBrazierSpec> = (() => {
  let demMaxH = -Infinity;
  for (const dx of [-9.5, 0, 9.5]) {
    for (const dz of [-8.0, 0, 8.0]) {
      const h = sampleTerrainHeight(165 + dx, 576 + dz);
      if (h > demMaxH) demMaxH = h;
    }
  }
  const demY = demMaxH - 0.15 + 0.64;
  return [
    makeWorldBrazier('dem-brazier-w', 'civic', 161.5, demY, 581.0, 1.02, 12.0, 1.05, true),
    makeWorldBrazier('dem-brazier-e', 'civic', 168.5, demY, 581.0, 1.02, 12.0, 1.05, true),
  ];
})();

/** R3: Modest grounded path braziers staggered along both Western Harbour breakwater flagstone decks (y = 1.46). */
export const BREAKWATER_PATH_BRAZIERS: ReadonlyArray<WorldBrazierSpec> = (() => {
  const out: WorldBrazierSpec[] = [
    // East Mole flat flagstone deck (x = 33..104, z = 580, width = 3.6 m, top y = 1.46)
    makeWorldBrazier('bw-east-0', 'civic', 47.0, 1.46, 578.85, 0.88, 12.0, 1.0, true),
    makeWorldBrazier('bw-east-1', 'civic', 63.0, 1.46, 581.15, 0.88, 12.0, 1.0, true),
    makeWorldBrazier('bw-east-2', 'civic', 79.0, 1.46, 578.85, 0.88, 12.0, 1.0, true),
    makeWorldBrazier('bw-east-3', 'civic', 95.0, 1.46, 581.15, 0.88, 12.0, 1.0, true),
  ];
  // West Mole flat flagstone deck (-158, 554) -> (-27, 580)
  const x0 = -158, z0 = 554, x1 = -27, z1 = 580;
  const dx = x1 - x0, dz = z1 - z0;
  const L = Math.hypot(dx, dz);
  const nx = -dz / L, nz = dx / L;
  const fracs = [0.16, 0.34, 0.52, 0.70, 0.86];
  fracs.forEach((t, i) => {
    const side = i % 2 === 0 ? 1 : -1;
    const x = x0 + dx * t + nx * side * 1.10;
    const z = z0 + dz * t + nz * side * 1.10;
    out.push(makeWorldBrazier(`bw-west-${i}`, 'civic', Number(x.toFixed(2)), 1.46, Number(z.toFixed(2)), 0.88, 12.0, 1.0, true));
  });
  return out;
})();

/** All 51 approved civic stone-pedestal braziers rendered via ONE 6-draw-call InstancedMesh batch (`BatchedCivicBraziers`). */
export const BATCHED_CIVIC_BRAZIERS: ReadonlyArray<WorldBrazierSpec> = [
  ...BALIK_PAZARI_BRAZIERS,
  ...AGORA_PORTICO_BRAZIERS,
  ...SOUTH_AGORA_BRAZIERS,
  ...BOULEUTERION_INTERIOR_BRAZIERS,
  ...BOULEUTERION_BRAZIERS,
  ...DEMETER_BRAZIERS,
  ...BREAKWATER_PATH_BRAZIERS,
  ...DOCKSIDE_BRAZIERS,
  ...THEATRE_LOCAL_BRAZIERS.map(makeTheatreBrazier).filter((b) => b.variant === 'civic'),
];

/** Canonical world coordinates of all 62 Roman fire braziers across Iasos (unique IDs). */
export const ALL_WORLD_BRAZIERS: ReadonlyArray<WorldBrazierSpec> = [
  // Roman Agora (6 ceremonial bronze tripod braziers, scale 1.38)
  makeCivicBrazier('agora-n-w', 'ceremonial', 14.8, 4.8, -78.5, 1.38, 12.5, 1.25),
  makeCivicBrazier('agora-n-e', 'ceremonial', 21.2, 4.8, -78.5, 1.38, 12.5, 1.25),
  makeCivicBrazier('agora-nk-w', 'ceremonial', 1.7, 4.68, -32.2, 1.38, 12.5, 1.2),
  makeCivicBrazier('agora-nk-e', 'ceremonial', 6.3, 4.68, -32.2, 1.38, 12.5, 1.2),
  makeCivicBrazier('agora-s-w', 'ceremonial', 14.8, 4.8, 25.4, 1.38, 12.5, 1.25),
  makeCivicBrazier('agora-s-e', 'ceremonial', 21.2, 4.8, 25.4, 1.38, 12.5, 1.25),
  // House of the Mosaics / Villa I courtyard (1 domestic tripod-dish brazier, scale 1.0)
  {
    id: 'villa-i-court',
    variant: 'domestic',
    x: VILLA_BRAZIER_XZ.x,
    y: 23.68,
    z: VILLA_BRAZIER_XZ.z,
    scale: 1.0,
    flameY: 23.68 + DOMESTIC_META.flameOffsetY,
    radius: 9.0,
    weight: 0.95,
    phase: VILLA_BRAZIER_XZ.x * 0.37 + VILLA_BRAZIER_XZ.z * 0.53,
  },
  // Western Harbour Molehead Towers (R3: larger paired civic stone-pedestal beacons, scale 2.15)
  {
    id: 'mole-east-tower',
    variant: 'civic',
    x: 31.5 - 0.6,
    y: 1.45 + 8.28,
    z: 580 + 0.6,
    scale: 2.15,
    flameY: 1.45 + 8.28 + CIVIC_META.flameOffsetY * 2.15,
    radius: 22.0,
    weight: 1.65,
    phase: 30.9 * 0.37 + 580.6 * 0.53,
    isConjectural: true,
  },
  {
    id: 'mole-west-tower',
    variant: 'civic',
    x: -25.5 + 0.6,
    y: 1.45 + 8.28,
    z: 580 - 0.6,
    scale: 2.15,
    flameY: 1.45 + 8.28 + CIVIC_META.flameOffsetY * 2.15,
    radius: 22.0,
    weight: 1.65,
    phase: -24.9 * 0.37 + 579.4 * 0.53,
    isConjectural: true,
  },
  // Theatre ceremonial parodos tripods (the 8 civic Theatre braziers live in BATCHED_CIVIC_BRAZIERS)
  ...THEATRE_LOCAL_BRAZIERS.filter((b) => b.variant !== 'civic').map(makeTheatreBrazier),
  // All 51 batched civic stone-pedestal braziers
  ...BATCHED_CIVIC_BRAZIERS,
];

export interface SelectedBrazier {
  spec: WorldBrazierSpec;
  distSq: number;
  dist: number;
  fade: number;
}

/**
 * Selects up to `maxCount` nearest braziers within `maxDistM` of the camera,
 * applying a smooth outer fade (1.0 inside 72% of maxDistM, smoothstep to 0 at maxDistM)
 * so lights never pop on or off as you walk or fly.
 */
export function selectNearestBraziers(
  camX: number,
  camY: number,
  camZ: number,
  list: ReadonlyArray<WorldBrazierSpec>,
  maxCount: number,
  maxDistM: number
): SelectedBrazier[] {
  if (maxCount <= 0 || maxDistM <= 0 || list.length === 0) return [];
  const maxSq = maxDistM * maxDistM;
  const inner = maxDistM * 0.72;
  const candidates: SelectedBrazier[] = [];
  for (let i = 0; i < list.length; i++) {
    const spec = list[i];
    const dx = spec.x - camX;
    const dy = spec.flameY - camY;
    const dz = spec.z - camZ;
    const distSq = dx * dx + dy * dy + dz * dz;
    if (distSq > maxSq) continue;
    const dist = Math.sqrt(distSq);
    let fade = 1.0;
    if (dist > inner) {
      const t = Math.max(0, Math.min(1, (dist - inner) / Math.max(1e-3, maxDistM - inner)));
      fade = 1.0 - t * t * (3.0 - 2.0 * t);
    }
    candidates.push({ spec, distSq, dist, fade });
  }
  candidates.sort((a, b) => a.distSq - b.distSq);
  return candidates.length > maxCount ? candidates.slice(0, maxCount) : candidates;
}
