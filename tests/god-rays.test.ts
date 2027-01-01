import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  BALANCED_SUN_DISC_SAMPLE_INDICES,
  buildVolumetricShaftsGeometry,
  clipRayToBounds,
  computeEffectiveGodRaysConfig,
  computeSolarGlareIntensity,
  computeSunScreenFade,
  DEFAULT_GOD_RAYS_PARAMS,
  normalizeGodRaysParams,
  stepSunOcclusion,
  SUN_DISC_SAMPLE_OFFSETS,
  type LightApertureSpec,
} from '../src/world/godRaysMath.ts';

describe('Volumetric light shafts & depth-aware god rays', () => {
  it('normalizes and clamps all 6 god-rays controls safely', () => {
    const clamped = normalizeGodRaysParams({
      enabled: true,
      scatteringIntensity: 99,
      beamSoftness: -2,
      atmosphericDensity: Number.NaN,
      falloff: 99,
      samplingQuality: 'bogus' as 'auto',
      maxDistance: 1000,
    });
    expect(clamped.scatteringIntensity).toBe(6);
    expect(clamped.beamSoftness).toBe(0.2);
    expect(clamped.atmosphericDensity).toBe(DEFAULT_GOD_RAYS_PARAMS.atmosphericDensity);
    expect(clamped.falloff).toBe(6.6);
    expect(clamped.samplingQuality).toBe('auto');
    expect(clamped.maxDistance).toBe(960);
  });

  it('resolves effective screen-space & volumetric config across quality presets and overrides', () => {
    const off = computeEffectiveGodRaysConfig({ ...DEFAULT_GOD_RAYS_PARAMS, enabled: false }, 'high', 'late_afternoon');
    expect(off.enabled).toBe(false);
    expect(off.volumetricEnabled).toBe(false);
    expect(off.screenSpaceEnabled).toBe(false);

    const autoLow = computeEffectiveGodRaysConfig(DEFAULT_GOD_RAYS_PARAMS, 'low', 'late_afternoon');
    expect(autoLow.enabled).toBe(false);

    const explicitLowPreset = computeEffectiveGodRaysConfig(
      { ...DEFAULT_GOD_RAYS_PARAMS, samplingQuality: 'medium' },
      'low',
      'late_afternoon'
    );
    expect(explicitLowPreset.volumetricEnabled).toBe(true);
    expect(explicitLowPreset.screenSpaceEnabled).toBe(false); // Low has no EffectComposer

    const bal = computeEffectiveGodRaysConfig(DEFAULT_GOD_RAYS_PARAMS, 'balanced', 'late_afternoon');
    const hi = computeEffectiveGodRaysConfig(DEFAULT_GOD_RAYS_PARAMS, 'high', 'late_afternoon');
    expect(bal.screenSpaceEnabled).toBe(true);
    expect(hi.samples).toBeGreaterThan(bal.samples);
    expect(hi.resolutionScale).toBeGreaterThan(bal.resolutionScale);
    expect(hi.clampMax).toBeLessThanOrEqual(0.75);
    expect(hi.exposure).toBeLessThanOrEqual(0.48);
  });

  it('clips rays strictly to floorY and inward-facing wall planes (0.00 m bleed)', () => {
    // Ray traveling (+0.8, -0.2, 0) from (0, 6, 0): hits floor at t=30, hits wall x=8 at t=10
    const origin = { x: 0, y: 6, z: 0 };
    const dir = new THREE.Vector3(0.8, -0.2, 0).normalize();
    const tWall = clipRayToBounds(
      origin,
      dir,
      0,
      [{ point: [8, 0, 0], normal: [-1, 0, 0] }],
      50
    );
    const hitX = origin.x + dir.x * tWall;
    expect(hitX).toBeCloseTo(8.0, 5);

    const tFloor = clipRayToBounds(origin, dir, 4.0, [], 50);
    const hitY = origin.y + dir.y * tFloor;
    expect(hitY).toBeCloseTo(4.0, 5);
  });

  it('emits zero geometry for back-lit apertures and flips active Agora stoa with sun direction', () => {
    const eastBay: LightApertureSpec = {
      id: 'east-bay',
      center: [49, 7, 0],
      uAxis: [0, 0, 1],
      vAxis: [0, 1, 0],
      width: 2.75,
      height: 3.85,
      inwardNormal: [1, 0, 0],
      floorY: 4.72,
      maxLength: 18,
      intensityScale: 1,
      dappled: 0,
      clipPlanes: [{ point: [55.95, 4.72, 0], normal: [-1, 0, 0] }],
      seed: 1,
    };
    const westBay: LightApertureSpec = {
      ...eastBay,
      id: 'west-bay',
      center: [-13, 7, 0],
      inwardNormal: [-1, 0, 0],
      clipPlanes: [{ point: [-19.85, 4.72, 0], normal: [1, 0, 0] }],
    };

    // Late afternoon sun in SW -> travel direction (+X, -Y, -Z) lights EAST bay only
    const pmSun = new THREE.Vector3(-190, 62, 120).normalize();
    const pmBuilt = buildVolumetricShaftsGeometry([eastBay, westBay], pmSun);
    expect(pmBuilt.activeShaftCount).toBe(1);
    const pmPos = pmBuilt.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pmPos.count; i++) {
      expect(pmPos.getY(i)).toBeGreaterThanOrEqual(4.72 - 1e-4);
      expect(pmPos.getX(i)).toBeLessThanOrEqual(55.95 + 1e-3);
      expect(Number.isFinite(pmPos.getX(i))).toBe(true);
    }
    pmBuilt.geometry.dispose();

    // Morning daylight sun in NE -> travel direction (-X, -Y, +Z) lights WEST bay only
    const amSun = new THREE.Vector3(140, 145, -90).normalize();
    const amBuilt = buildVolumetricShaftsGeometry([eastBay, westBay], amSun);
    expect(amBuilt.activeShaftCount).toBe(1);
    const amPos = amBuilt.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < amPos.count; i++) {
      expect(amPos.getY(i)).toBeGreaterThanOrEqual(4.72 - 1e-4);
      expect(amPos.getX(i)).toBeGreaterThanOrEqual(-19.85 - 1e-3);
    }
    amBuilt.geometry.dispose();
  });

  it('provides 9-point occlusion kernel with smooth anti-flicker temporal filtering and off-frame fade', () => {
    expect(SUN_DISC_SAMPLE_OFFSETS.length).toBe(9);
    expect(SUN_DISC_SAMPLE_OFFSETS[0]).toEqual([0, 0]);
    expect(BALANCED_SUN_DISC_SAMPLE_INDICES).toHaveLength(5);
    expect(BALANCED_SUN_DISC_SAMPLE_INDICES[0]).toBe(0);

    const step1 = stepSunOcclusion(1.0, 0.0, 0.016, false);
    expect(step1).toBeGreaterThan(0.8);
    expect(step1).toBeLessThan(1.0);
    expect(stepSunOcclusion(1.0, 0.0, 0.016, true)).toBe(0.0);

    expect(computeSunScreenFade({ x: 0, y: 0, z: -1 }, { x: 0, y: 0, z: 1 }, 0, 0, -1)).toBe(0);
    expect(computeSunScreenFade({ x: 0, y: 0, z: -1 }, { x: 0, y: 0, z: -1 }, 0, 0, 0.5)).toBe(1);
    expect(computeSunScreenFade({ x: 0, y: 0, z: -1 }, { x: 0, y: 0, z: -1 }, 1.25, 0, 0.5)).toBe(0);
  });

  it('strictly disables sun shafts and solar glare in full_moon and gates glare by view & occlusion', () => {
    for (const quality of ['low', 'balanced', 'high'] as const) {
      const moonCfg = computeEffectiveGodRaysConfig(DEFAULT_GOD_RAYS_PARAMS, quality, 'full_moon');
      expect(moonCfg.enabled).toBe(false);
      expect(moonCfg.volumetricEnabled).toBe(false);
      expect(moonCfg.screenSpaceEnabled).toBe(false);
      expect(moonCfg.weight).toBe(0);
      expect(moonCfg.exposure).toBe(0);
    }

    // Zero in Moonlight regardless of view angle or occlusion
    expect(computeSolarGlareIntensity(1.0, 1.0, true, 1.0, 1.5)).toBe(0);
    // Zero when looking away from sun
    expect(computeSolarGlareIntensity(-0.5, 1.0, false, 1.0, 1.5)).toBe(0);
    expect(computeSolarGlareIntensity(0.1, 1.0, false, 1.0, 1.5)).toBe(0);
    // Zero when fully occluded behind solid wall
    expect(computeSolarGlareIntensity(1.0, 0.0, false, 1.0, 1.5)).toBe(0);

    // Partial peeking produces intermediate glare; unobstructed direct sun is stronger
    const partial = computeSolarGlareIntensity(0.98, 0.4, false, 1.0, 1.5);
    const full = computeSolarGlareIntensity(0.98, 1.0, false, 1.0, 1.5);
    expect(partial).toBeGreaterThan(0);
    expect(full).toBeGreaterThan(partial);
    expect(full).toBeLessThanOrEqual(1.6);
  });
});
