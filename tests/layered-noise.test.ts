import { describe, expect, it } from 'vitest';
import {
  cellularVoronoi2D,
  DEFAULT_NOISE_PARAMS,
  directionalNoise2D,
  domainWarpedFbm2D,
  fbmNoise2D,
  GLSL_LAYERED_NOISE,
  normalizeNoiseParams,
  ridgedMultifractal2D,
} from '../src/world/seededNoise.ts';
import {
  AGORA_BASE_Y,
  BOULEUTERION_BASE_Y,
  MOSAICS_BASE_Y,
  sampleTerrainHeight,
  THEATRE_ORCHESTRA_Y,
} from '../src/world/terrain.ts';
import { civicLocalToWorld } from '../src/world/civicTransform.ts';

describe('Layered deterministic 3-scale procedural noise system', () => {
  it('normalizes and clamps all 7 noise controls safely', () => {
    const clamped = normalizeNoiseParams({
      seed: 2026.7,
      frequency: 9.0,
      amplitude: -1.0,
      octaves: 12,
      persistence: 0.99,
      domainWarp: 5.0,
      variationIntensity: Number.NaN,
    });
    expect(clamped.seed).toBe(2027);
    expect(clamped.frequency).toBe(2.2);
    expect(clamped.amplitude).toBe(0.0);
    expect(clamped.octaves).toBe(5);
    expect(clamped.persistence).toBe(0.75);
    expect(clamped.domainWarp).toBe(2.0);
    expect(clamped.variationIntensity).toBe(DEFAULT_NOISE_PARAMS.variationIntensity);
  });

  it('produces deterministic, bounded [0,1] outputs across fBM, ridged, Voronoi, warped, and directional noise', () => {
    for (let i = 0; i < 40; i++) {
      const x = (i - 20) * 0.73;
      const z = (i * 1.31) - 18.4;

      const f1 = fbmNoise2D(x, z, 1500, 4, 0.5);
      const f2 = fbmNoise2D(x, z, 1500, 4, 0.5);
      expect(f1).toBe(f2);
      expect(f1).toBeGreaterThanOrEqual(0);
      expect(f1).toBeLessThanOrEqual(1);

      const r = ridgedMultifractal2D(x, z, 1500, 3, 0.5);
      expect(r).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThanOrEqual(1);

      const v = cellularVoronoi2D(x, z, 1500);
      expect(v.edge).toBeGreaterThanOrEqual(0);
      expect(v.cellId).toBeGreaterThanOrEqual(0);
      expect(v.cellId).toBeLessThanOrEqual(1);

      const w = domainWarpedFbm2D(x, z, 1500, 4, 0.5, 1.2);
      expect(w).toBeGreaterThanOrEqual(0);
      expect(w).toBeLessThanOrEqual(1);

      const d = directionalNoise2D(x, z, 0.4, 4.0, 1500);
      expect(d).toBeGreaterThanOrEqual(0);
      expect(d).toBeLessThanOrEqual(1);
    }
  });

  it('differentiates ridged, warped, and anisotropic directional noise physically', () => {
    // Domain warp meaningfully diverges from unwarped fBM
    let warpDiff = 0;
    // Directional noise stretched along X varies faster across X than along Z
    let varX = 0;
    let varZ = 0;
    for (let i = 0; i < 30; i++) {
      const p = i * 0.27;
      warpDiff += Math.abs(
        domainWarpedFbm2D(p, p * 0.7, 1500, 3, 0.5, 1.5) -
          fbmNoise2D(p, p * 0.7, 1500, 3, 0.5)
      );
      varX += Math.abs(
        directionalNoise2D(p + 0.25, 0, 0, 5.0, 1500) - directionalNoise2D(p, 0, 0, 5.0, 1500)
      );
      varZ += Math.abs(
        directionalNoise2D(0, p + 0.25, 0, 5.0, 1500) - directionalNoise2D(0, p, 0, 5.0, 1500)
      );
    }
    expect(warpDiff / 30).toBeGreaterThan(0.05);
    expect(varX).toBeGreaterThan(varZ * 1.8);
  });

  it('exports GLSL_LAYERED_NOISE with all 6 live uniforms and 5 noise primitives', () => {
    for (const token of [
      'uniform float uNoiseFreq;',
      'uniform float uNoiseAmp;',
      'uniform float uNoiseOctaves;',
      'uniform float uNoisePersist;',
      'uniform float uNoiseWarp;',
      'uniform float uNoiseVar;',
      'float lnFbm(',
      'float lnRidged(',
      'vec2 lnVoronoi(',
      'vec2 lnDomainWarp(',
      'float lnDirectional(',
    ]) {
      expect(GLSL_LAYERED_NOISE).toContain(token);
    }
  });

  it('protects all measured monument pad elevations strictly from terrain noise displacement', () => {
    const agoraCenter = civicLocalToWorld(18, -26);
    const boulCenter = civicLocalToWorld(0, 37.5);
    expect(sampleTerrainHeight(agoraCenter.x, agoraCenter.z)).toBeCloseTo(AGORA_BASE_Y, 2);
    expect(sampleTerrainHeight(boulCenter.x, boulCenter.z)).toBeCloseTo(BOULEUTERION_BASE_Y, 2);
    expect(sampleTerrainHeight(207, 520)).toBeCloseTo(MOSAICS_BASE_Y, 2);
    expect(sampleTerrainHeight(201, 150)).toBeCloseTo(THEATRE_ORCHESTRA_Y, 2);
  });
});
