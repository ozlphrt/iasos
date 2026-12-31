import { civicLocalToWorld, rotatePointAround, VILLA_ROT_Y } from './civicTransform.ts';
import { getBrazierDesignMeta, type BrazierVariant } from './brazierDesigns.ts';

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
const HARBOUR_META = getBrazierDesignMeta('harbour');

/** Canonical world coordinates of all Roman fire braziers across Iasos. */
export const ALL_WORLD_BRAZIERS: ReadonlyArray<WorldBrazierSpec> = [
  // Roman Agora (6 ceremonial bronze tripod braziers, scale 1.38)
  makeCivicBrazier('agora-n-w', 'ceremonial', 14.8, 4.8, -78.5, 1.38, 12.5, 1.25),
  makeCivicBrazier('agora-n-e', 'ceremonial', 21.2, 4.8, -78.5, 1.38, 12.5, 1.25),
  makeCivicBrazier('agora-nk-w', 'ceremonial', 1.7, 4.68, -32.2, 1.38, 12.5, 1.2),
  makeCivicBrazier('agora-nk-e', 'ceremonial', 6.3, 4.68, -32.2, 1.38, 12.5, 1.2),
  makeCivicBrazier('agora-s-w', 'ceremonial', 14.8, 4.8, 25.4, 1.38, 12.5, 1.25),
  makeCivicBrazier('agora-s-e', 'ceremonial', 21.2, 4.8, 25.4, 1.38, 12.5, 1.25),
  // Bouleuterion (4 civic limestone-plinth braziers, scale 1.0)
  makeCivicBrazier('boul-nw', 'civic', -7.6, 4.8, 26.8, 1.0, 9.5, 0.95),
  makeCivicBrazier('boul-ne', 'civic', -4.4, 4.8, 26.8, 1.0, 9.5, 0.95),
  makeCivicBrazier('boul-sw', 'civic', -3.8, 4.83, 33.4, 1.0, 9.5, 0.95),
  makeCivicBrazier('boul-se', 'civic', 3.8, 4.83, 33.4, 1.0, 9.5, 0.95),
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
  // Western Harbour Molehead Towers (2 utilitarian harbour fire-basket beacons, scale 1.45)
  {
    id: 'mole-east-tower',
    variant: 'harbour',
    x: 31.5 - 0.6,
    y: 1.45 + 8.28,
    z: 580 + 0.6,
    scale: 1.45,
    flameY: 1.45 + 8.28 + HARBOUR_META.flameOffsetY * 1.45,
    radius: 14.0,
    weight: 1.35,
    phase: 30.9 * 0.37 + 580.6 * 0.53,
    isConjectural: true,
  },
  {
    id: 'mole-west-tower',
    variant: 'harbour',
    x: -25.5 + 0.6,
    y: 1.45 + 8.28,
    z: 580 - 0.6,
    scale: 1.45,
    flameY: 1.45 + 8.28 + HARBOUR_META.flameOffsetY * 1.45,
    radius: 14.0,
    weight: 1.35,
    phase: -24.9 * 0.37 + 579.4 * 0.53,
    isConjectural: true,
  },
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
