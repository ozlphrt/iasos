import { describe, expect, it } from 'vitest';
import {
  bakeGiVolumes,
  sampleVolumeAtLocal,
} from '../src/world/globalIllumination.ts';

describe('Multi-bounce Global Illumination baker & SH light probe', () => {
  it('bakes Civic Core & Villa I irradiance volumes fast, finite, and within VRAM budget', () => {
    const gi = bakeGiVolumes('late_afternoon', 'balanced');
    try {
      expect(gi.civic).not.toBeNull();
      expect(gi.villa).not.toBeNull();
      expect(gi.totalBakeMs).toBeLessThan(500);
      expect(gi.totalVramBytes).toBeLessThan(512 * 1024);

      for (const coeff of gi.probeSh.coefficients) {
        expect(Number.isFinite(coeff.x)).toBe(true);
        expect(Number.isFinite(coeff.y)).toBe(true);
        expect(Number.isFinite(coeff.z)).toBe(true);
      }

      const upD = gi.civic!.upTex.image.data as Uint8Array;
      let sum = 0;
      for (let i = 0; i < upD.length; i++) {
        expect(Number.isFinite(upD[i])).toBe(true);
        sum += upD[i];
      }
      expect(sum).toBeGreaterThan(0);
    } finally {
      gi.dispose();
    }
  });

  it('produces strong sky occlusion & warm bounced irradiance from Agora plaza into North Stoa', () => {
    const gi = bakeGiVolumes('late_afternoon', 'balanced');
    try {
      const plaza = sampleVolumeAtLocal(gi.civic!, 18.0, 5.8, -26.0);
      const northStoa = sampleVolumeAtLocal(gi.civic!, 18.0, 7.2, -76.0);

      expect(plaza.skyVis).toBeGreaterThan(0.75);
      expect(northStoa.skyVis).toBeLessThan(0.45);
      expect(northStoa.upRad[0]).toBeGreaterThan(0.06);
      expect(northStoa.upRad[1]).toBeGreaterThan(0.03);
      expect(northStoa.skyVis).toBeLessThan(plaza.skyVis);
    } finally {
      gi.dispose();
    }
  });

  it('separates sunlit Villa I peristyle from shaded Room 2 interior with positive bounce', () => {
    const gi = bakeGiVolumes('late_afternoon', 'balanced');
    try {
      const peristyle = sampleVolumeAtLocal(gi.villa!, 0.0, 25.0, 9.0);
      const room2 = sampleVolumeAtLocal(gi.villa!, 5.5, 25.0, -7.0);

      expect(peristyle.skyVis).toBeGreaterThan(room2.skyVis + 0.2);
      expect(room2.skyVis).toBeLessThan(0.5);
      expect(room2.upRad[0] + room2.sideRad[0]).toBeGreaterThan(0.06);
    } finally {
      gi.dispose();
    }
  });

  it('shifts bounced irradiance warmer in late afternoon than clear daylight', () => {
    const aft = bakeGiVolumes('late_afternoon', 'balanced');
    const day = bakeGiVolumes('daylight', 'balanced');
    try {
      const pAft = sampleVolumeAtLocal(aft.civic!, 18.0, 5.8, -26.0);
      const pDay = sampleVolumeAtLocal(day.civic!, 18.0, 5.8, -26.0);
      const ratioAft = pAft.upRad[0] / Math.max(1e-4, pAft.upRad[2]);
      const ratioDay = pDay.upRad[0] / Math.max(1e-4, pDay.upRad[2]);
      expect(ratioAft).toBeGreaterThan(ratioDay);
    } finally {
      aft.dispose();
      day.dispose();
    }
  });

  it('Low quality preset skips 3D volumes (0 VRAM) while providing a valid SH light probe', () => {
    const low = bakeGiVolumes('late_afternoon', 'low');
    try {
      expect(low.civic).toBeNull();
      expect(low.villa).toBeNull();
      expect(low.totalVramBytes).toBe(0);
      expect(low.totalBakeMs).toBeLessThan(100);
      expect(low.sunBounceColor.r).toBeGreaterThan(0.3);
      for (const coeff of low.probeSh.coefficients) {
        expect(Number.isFinite(coeff.x)).toBe(true);
        expect(Number.isFinite(coeff.y)).toBe(true);
        expect(Number.isFinite(coeff.z)).toBe(true);
      }
    } finally {
      low.dispose();
    }
  });
});
