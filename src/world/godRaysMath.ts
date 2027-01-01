import * as THREE from 'three';

/**
 * Pure god-rays & volumetric light-shaft math helpers:
 *   - Screen-space sun fade (`computeSunScreenFade`, preserved signature)
 *   - 6-parameter user control schema + normalization
 *   - Effective quality-tier config resolver (screen-space <GodRays> + volumetric shafts)
 *   - Exact ray-plane clipping so shafts NEVER bleed through opaque floors or back walls
 *   - Single-draw-call merged volumetric shaft geometry builder oriented along live `-sunDir`
 *   - 9-point concentric sun-disc occlusion kernel & anti-flicker temporal filter
 */

interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export type GodRaysSamplingQuality = 'auto' | 'low' | 'medium' | 'high';

export interface GodRaysParams {
  enabled: boolean;
  scatteringIntensity: number; // 0.0 .. 2.0
  beamSoftness: number;        // 0.2 .. 2.0
  atmosphericDensity: number;  // 0.0 .. 2.0
  falloff: number;             // 0.4 .. 2.2
  samplingQuality: GodRaysSamplingQuality;
  maxDistance: number;         // 40 .. 320 m
}

export const DEFAULT_GOD_RAYS_PARAMS: GodRaysParams = {
  enabled: true,
  scatteringIntensity: 1.5,
  beamSoftness: 1.0,
  atmosphericDensity: 1.0,
  falloff: 1.0,
  samplingQuality: 'auto',
  maxDistance: 180,
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function clampFinite(v: number | undefined, lo: number, hi: number, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return clamp(v, lo, hi);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function normalizeGodRaysParams(
  patch: Partial<GodRaysParams> = DEFAULT_GOD_RAYS_PARAMS
): GodRaysParams {
  const q = patch.samplingQuality;
  const validQuality: GodRaysSamplingQuality =
    q === 'auto' || q === 'low' || q === 'medium' || q === 'high'
      ? q
      : DEFAULT_GOD_RAYS_PARAMS.samplingQuality;
  return {
    enabled: typeof patch.enabled === 'boolean' ? patch.enabled : DEFAULT_GOD_RAYS_PARAMS.enabled,
    scatteringIntensity: clampFinite(patch.scatteringIntensity, 0, 6, DEFAULT_GOD_RAYS_PARAMS.scatteringIntensity),
    beamSoftness: clampFinite(patch.beamSoftness, 0.2, 6, DEFAULT_GOD_RAYS_PARAMS.beamSoftness),
    atmosphericDensity: clampFinite(patch.atmosphericDensity, 0, 6, DEFAULT_GOD_RAYS_PARAMS.atmosphericDensity),
    falloff: clampFinite(patch.falloff, 0.4, 6.6, DEFAULT_GOD_RAYS_PARAMS.falloff),
    samplingQuality: validQuality,
    maxDistance: clampFinite(patch.maxDistance, 40, 960, DEFAULT_GOD_RAYS_PARAMS.maxDistance),
  };
}

export interface EffectiveGodRaysConfig {
  enabled: boolean;
  volumetricEnabled: boolean;
  screenSpaceEnabled: boolean;
  tier: 'off' | 'low' | 'medium' | 'high';
  samples: number;
  resolutionScale: number;
  density: number;
  decay: number;
  weight: number;
  exposure: number;
  clampMax: number;
  noiseOctaves: 1 | 2;
}

export function computeEffectiveGodRaysConfig(
  params: GodRaysParams,
  qualityPreset: 'low' | 'balanced' | 'high',
  lightingPreset: 'daylight' | 'sunrise' | 'late_afternoon' | 'full_moon'
): EffectiveGodRaysConfig {
  const p = normalizeGodRaysParams(params);
  const isAfternoon = lightingPreset === 'late_afternoon';
  const isSunrise = lightingPreset === 'sunrise';
  const isNight = lightingPreset === 'full_moon';

  const tier: 'off' | 'low' | 'medium' | 'high' = !p.enabled || p.scatteringIntensity <= 0.001
    ? 'off'
    : p.samplingQuality === 'auto'
      ? qualityPreset === 'low'
        ? 'off'
        : qualityPreset === 'balanced'
          ? 'medium'
          : 'high'
      : p.samplingQuality;

  if (tier === 'off' || isNight) {
    return {
      enabled: false,
      volumetricEnabled: false,
      screenSpaceEnabled: false,
      tier: 'off',
      samples: 0,
      resolutionScale: 0,
      density: 0,
      decay: 0.9,
      weight: 0,
      exposure: 0,
      clampMax: 0.74,
      noiseOctaves: 1,
    };
  }

  const samples = tier === 'low' ? 10 : tier === 'medium' ? 12 : 24;
  const resolutionScale = tier === 'low' ? 0.30 : tier === 'medium' ? 0.35 : 0.55;
  const noiseOctaves: 1 | 2 = tier === 'low' ? 1 : 2;
  const density = clamp(0.62 + 0.28 * p.atmosphericDensity, 0.50, 0.96);
  const decay = clamp(0.955 - 0.032 * p.falloff + 0.014 * (p.beamSoftness - 1.0), 0.84, 0.965);
  const weight = clamp(
    (isSunrise ? 0.24 : isAfternoon ? 0.22 : 0.15) * p.scatteringIntensity,
    0,
    0.42
  );
  const exposure = clamp(
    (isSunrise ? 0.30 : isAfternoon ? 0.28 : 0.20) * p.scatteringIntensity,
    0,
    0.48
  );

  return {
    enabled: true,
    volumetricEnabled: true,
    // Screen-space <GodRays> requires EffectComposer (disabled on 'low' preset mobile fallback)
    screenSpaceEnabled: qualityPreset !== 'low',
    tier,
    samples,
    resolutionScale,
    density,
    decay,
    weight,
    exposure,
    clampMax: 0.74,
    noiseOctaves,
  };
}

export function computeSunScreenFade(
  camForward: Vec3Like,
  sunDir: Vec3Like,
  ndcX: number,
  ndcY: number,
  ndcZ: number
): number {
  const dot =
    camForward.x * sunDir.x +
    camForward.y * sunDir.y +
    camForward.z * sunDir.z;

  if (dot <= 0.05 || ndcZ > 1.0) {
    return 0;
  }

  const forwardFade = smoothstep(0.05, 0.25, dot);
  const edgeCoord = Math.max(Math.abs(ndcX), Math.abs(ndcY));
  const edgeFade = 1.0 - smoothstep(0.72, 1.18, edgeCoord);
  return clamp(forwardFade * edgeFade, 0, 1);
}

/**
 * Deterministic 9-point concentric sun-disc occlusion kernel (center + 8 ring points,
 * angular radius 0.010 rad). Eliminates popping/flickering when walking past columns & branches
 * while completely blocking rays behind solid walls, roofs, and hillsides.
 */
const RING_R = 0.010;
const DIAG_R = RING_R * Math.SQRT1_2;
export const SUN_DISC_SAMPLE_OFFSETS: ReadonlyArray<[number, number]> = [
  [0, 0],
  [RING_R, 0],
  [-RING_R, 0],
  [0, RING_R],
  [0, -RING_R],
  [DIAG_R, DIAG_R],
  [-DIAG_R, DIAG_R],
  [DIAG_R, -DIAG_R],
  [-DIAG_R, -DIAG_R],
];

/** Fast 5-point Balanced occlusion kernel (center + 4 cardinal rim samples) for partial edge peeking. */
export const BALANCED_SUN_DISC_SAMPLE_INDICES: readonly number[] = [0, 1, 2, 3, 4];

/**
 * Computes direct linear-HDR solar glare intensity for the Balanced-native sun glare billboard.
 * Returns exactly 0 in Moonlight, when looking away from the sun, or when fully occluded.
 */
export function computeSolarGlareIntensity(
  viewSunDot: number,
  occlusionFraction: number,
  isNight: boolean,
  presetWeight: number,
  scatteringIntensity = DEFAULT_GOD_RAYS_PARAMS.scatteringIntensity
): number {
  if (
    isNight ||
    occlusionFraction <= 0.001 ||
    viewSunDot <= 0.15 ||
    presetWeight <= 0 ||
    scatteringIntensity <= 0.001
  ) {
    return 0;
  }
  const alignment = smoothstep(0.18, 0.96, viewSunDot);
  const vis = clamp(occlusionFraction, 0, 1);
  const scatterScale = clamp(scatteringIntensity / 1.5, 0, 1.8);
  return clamp(alignment * vis * presetWeight * scatterScale, 0, 1.6);
}

/** Exponential temporal filter (tau = 0.14 s) with instant snap on camera teleport. */
export function stepSunOcclusion(
  current: number,
  target: number,
  deltaSec: number,
  teleported: boolean
): number {
  if (teleported) return clamp(target, 0, 1);
  const dt = Math.max(0, Math.min(0.25, deltaSec));
  const alpha = 1 - Math.exp(-dt / 0.14);
  return clamp(current + (target - current) * alpha, 0, 1);
}

/** Inward-facing half-space clipping plane: valid interior satisfies dot(p - point, normal) >= 0. */
export interface ClipPlane {
  point: [number, number, number];
  normal: [number, number, number];
}

export interface LightApertureSpec {
  id: string;
  center: [number, number, number];
  uAxis: [number, number, number];
  vAxis: [number, number, number];
  width: number;
  height: number;
  inwardNormal: [number, number, number];
  floorY: number;
  maxLength: number;
  intensityScale: number;
  /** 0 = clean architectural portal/colonnade, 1 = dappled olive canopy. */
  dappled: number;
  clipPlanes: ClipPlane[];
  seed: number;
}

/**
 * Clips ray `origin + t * dir` against `y = floorY` and every inward-facing `clipPlane`,
 * returning the maximum valid travel distance `t` in `[0, maxLength]`.
 * Guarantees 0.00 m bleed through opaque floors and back walls.
 */
export function clipRayToBounds(
  origin: Vec3Like,
  dir: Vec3Like,
  floorY: number,
  clipPlanes: ReadonlyArray<ClipPlane>,
  maxLength: number
): number {
  let bestT = Math.max(0, maxLength);

  if (dir.y < -1e-4) {
    const tFloor = (floorY - origin.y) / dir.y;
    if (tFloor <= 0) return 0;
    if (tFloor < bestT) bestT = tFloor;
  }

  for (let i = 0; i < clipPlanes.length; i++) {
    const pl = clipPlanes[i];
    const px = pl.point[0], py = pl.point[1], pz = pl.point[2];
    const nx = pl.normal[0], ny = pl.normal[1], nz = pl.normal[2];
    const denom = dir.x * nx + dir.y * ny + dir.z * nz;
    if (denom < -1e-4) {
      const dist = (origin.x - px) * nx + (origin.y - py) * ny + (origin.z - pz) * nz;
      const tPlane = -dist / denom;
      if (tPlane <= 0) return 0;
      if (tPlane < bestT) bestT = tPlane;
    }
  }

  return bestT;
}

export interface BuiltVolumetricShafts {
  geometry: THREE.BufferGeometry;
  activeShaftCount: number;
}

/**
 * Merges all sun-receiving architectural & canopy apertures into ONE indexed BufferGeometry.
 * Each active shaft emits a softly diverging 4-sided outer envelope plus 2 internal diagonal
 * cross-slices (preserving volume when walking inside or viewing near end-on).
 * Every longitudinal corner is clipped cleanly to `floorY` and `clipPlanes`.
 */
export function buildVolumetricShaftsGeometry(
  apertures: ReadonlyArray<LightApertureSpec>,
  sunDir: THREE.Vector3
): BuiltVolumetricShafts {
  const travel = sunDir.clone().normalize().negate(); // light travel direction (-sunDir)

  const positions: number[] = [];
  const normals: number[] = [];
  const beamCoords: number[] = []; // (u in [-1,1], v in [-1,1], t in [0,1])
  const beamMeta: number[] = [];   // (lengthM, intensityScale, seed, dappled)
  const indices: number[] = [];

  const tmpOrigin = new THREE.Vector3();
  const tmpCenter = new THREE.Vector3();
  const tmpU = new THREE.Vector3();
  const tmpV = new THREE.Vector3();
  const tmpN = new THREE.Vector3();
  const tmpEdgeA = new THREE.Vector3();
  const tmpEdgeB = new THREE.Vector3();
  const tmpFaceN = new THREE.Vector3();

  // Gentle angular divergence (~0.028 rad half-angle keeps architectural beams crisp & natural)
  const divU = 0.032;
  const divV = 0.026;

  const pushQuad = (
    p0: THREE.Vector3,
    p1: THREE.Vector3,
    p2: THREE.Vector3,
    p3: THREE.Vector3,
    c0: [number, number, number],
    c1: [number, number, number],
    c2: [number, number, number],
    c3: [number, number, number],
    meta: [number, number, number, number]
  ) => {
    tmpEdgeA.subVectors(p1, p0);
    tmpEdgeB.subVectors(p3, p0);
    tmpFaceN.crossVectors(tmpEdgeA, tmpEdgeB);
    if (tmpFaceN.lengthSq() < 1e-8) return;
    tmpFaceN.normalize();

    const base = positions.length / 3;
    positions.push(
      p0.x, p0.y, p0.z,
      p1.x, p1.y, p1.z,
      p2.x, p2.y, p2.z,
      p3.x, p3.y, p3.z
    );
    for (let k = 0; k < 4; k++) {
      normals.push(tmpFaceN.x, tmpFaceN.y, tmpFaceN.z);
      beamMeta.push(meta[0], meta[1], meta[2], meta[3]);
    }
    beamCoords.push(
      c0[0], c0[1], c0[2],
      c1[0], c1[1], c1[2],
      c2[0], c2[1], c2[2],
      c3[0], c3[1], c3[2]
    );
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  let activeShaftCount = 0;

  for (let ai = 0; ai < apertures.length; ai++) {
    const ap = apertures[ai];
    tmpN.set(ap.inwardNormal[0], ap.inwardNormal[1], ap.inwardNormal[2]).normalize();
    const align = travel.dot(tmpN);
    if (align <= 0.08) continue; // Sun does not shine into this opening

    tmpCenter.set(ap.center[0], ap.center[1], ap.center[2]);
    tmpU.set(ap.uAxis[0], ap.uAxis[1], ap.uAxis[2]).normalize();
    tmpV.set(ap.vAxis[0], ap.vAxis[1], ap.vAxis[2]).normalize();

    const hw = ap.width * 0.5;
    const hh = ap.height * 0.5;

    // 4 aperture start corners (inset slightly along +travel to avoid z-fighting lintels)
    const startCorners: THREE.Vector3[] = [];
    const endCorners: THREE.Vector3[] = [];
    const uvCorners: ReadonlyArray<[number, number]> = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ];
    let minLen = ap.maxLength;
    let avgLen = 0;

    for (let ci = 0; ci < 4; ci++) {
      const [cu, cv] = uvCorners[ci];
      const sc = new THREE.Vector3()
        .copy(tmpCenter)
        .addScaledVector(tmpU, cu * hw)
        .addScaledVector(tmpV, cv * hh)
        .addScaledVector(travel, 0.08);
      startCorners.push(sc);

      // Compute gently diverging ray clamped against floorY & every wall clip plane
      const rayDir = new THREE.Vector3()
        .copy(travel)
        .addScaledVector(tmpU, cu * divU)
        .addScaledVector(tmpV, cv * divV)
        .normalize();
      const tLen = clipRayToBounds(sc, rayDir, ap.floorY, ap.clipPlanes, ap.maxLength);
      if (tLen < minLen) minLen = tLen;
      avgLen += tLen * 0.25;
      endCorners.push(new THREE.Vector3().copy(sc).addScaledVector(rayDir, tLen));
    }

    if (avgLen < 0.75) continue;

    // Softly scale intensity by incidence angle so grazing rays ramp smoothly without popping
    const incidenceBoost = smoothstep(0.08, 0.55, align);
    const meta: [number, number, number, number] = [
      avgLen,
      ap.intensityScale * incidenceBoost,
      ap.seed,
      ap.dappled,
    ];

    // Outer 4-wall prism envelope
    for (let e = 0; e < 4; e++) {
      const en = (e + 1) % 4;
      pushQuad(
        startCorners[e],
        startCorners[en],
        endCorners[en],
        endCorners[e],
        [uvCorners[e][0], uvCorners[e][1], 0],
        [uvCorners[en][0], uvCorners[en][1], 0],
        [uvCorners[en][0], uvCorners[en][1], 1],
        [uvCorners[e][0], uvCorners[e][1], 1],
        meta
      );
    }

    // 2 internal diagonal cross-slices keep shafts volumetric when walking inside or looking along beam
    const pairs: ReadonlyArray<[number, number]> = [
      [0, 2],
      [1, 3],
    ];
    for (const [iA, iB] of pairs) {
      pushQuad(
        startCorners[iA],
        startCorners[iB],
        endCorners[iB],
        endCorners[iA],
        [uvCorners[iA][0], uvCorners[iA][1], 0],
        [uvCorners[iB][0], uvCorners[iB][1], 0],
        [uvCorners[iB][0], uvCorners[iB][1], 1],
        [uvCorners[iA][0], uvCorners[iA][1], 1],
        [meta[0], meta[1] * 0.62, meta[2] + 3.7, meta[3]]
      );
    }

    // Soft mid-plane sheet oriented to fill head-on viewing angles
    const midS0 = tmpOrigin.copy(tmpCenter).addScaledVector(tmpU, -hw).addScaledVector(travel, 0.08).clone();
    const midS1 = new THREE.Vector3().copy(tmpCenter).addScaledVector(tmpU, hw).addScaledVector(travel, 0.08);
    const tM0 = clipRayToBounds(midS0, travel, ap.floorY, ap.clipPlanes, ap.maxLength);
    const tM1 = clipRayToBounds(midS1, travel, ap.floorY, ap.clipPlanes, ap.maxLength);
    if (tM0 > 0.6 && tM1 > 0.6) {
      const midE0 = midS0.clone().addScaledVector(travel, tM0);
      const midE1 = midS1.clone().addScaledVector(travel, tM1);
      pushQuad(
        midS0,
        midS1,
        midE1,
        midE0,
        [-1, 0, 0],
        [1, 0, 0],
        [1, 0, 1],
        [-1, 0, 1],
        [meta[0], meta[1] * 0.52, meta[2] + 9.1, meta[3]]
      );
    }

    activeShaftCount += 1;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('aBeamCoord', new THREE.Float32BufferAttribute(beamCoords, 3));
  geometry.setAttribute('aBeamMeta', new THREE.Float32BufferAttribute(beamMeta, 4));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();

  return { geometry, activeShaftCount };
}
