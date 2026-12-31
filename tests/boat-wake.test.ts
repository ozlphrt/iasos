import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  VesselWakeRibbon,
  WAKE_SEGMENTS,
  getWakeFoamColor,
  getWakeTroughColor,
} from '../src/world/boatWake.ts';
import { VESSEL_METRICS } from '../src/world/romanVessels.ts';

function ribbonWidthAtStation(ribbon: VesselWakeRibbon, station: number): number {
  const pos = ribbon.geometry.getAttribute('position') as THREE.BufferAttribute;
  const lx = pos.getX(station * 2);
  const lz = pos.getZ(station * 2);
  const rx = pos.getX(station * 2 + 1);
  const rz = pos.getZ(station * 2 + 1);
  return Math.hypot(rx - lx, rz - lz);
}

describe('Speed- & displacement-dependent curved Kelvin boat wakes', () => {
  it('scales wake length & width with speed and hull displacement, and hides when stopped', () => {
    const slow = new VesselWakeRibbon({ hullLength: 12, hullBeam: 3.2, cruiseSpeed: 5, displacementFactor: 0.68 }, 'daylight');
    const fast = new VesselWakeRibbon({ hullLength: 12, hullBeam: 3.2, cruiseSpeed: 5, displacementFactor: 0.68 }, 'daylight');
    const corbita = new VesselWakeRibbon({ hullLength: VESSEL_METRICS.corbita.length, hullBeam: VESSEL_METRICS.corbita.beam, cruiseSpeed: 4, displacementFactor: VESSEL_METRICS.corbita.displacementFactor }, 'daylight');
    const actuaria = new VesselWakeRibbon({ hullLength: VESSEL_METRICS.actuaria.length, hullBeam: VESSEL_METRICS.actuaria.beam, cruiseSpeed: 4, displacementFactor: VESSEL_METRICS.actuaria.displacementFactor }, 'daylight');
    const horia = new VesselWakeRibbon({ hullLength: VESSEL_METRICS.horia.length, hullBeam: VESSEL_METRICS.horia.beam, cruiseSpeed: 4, displacementFactor: VESSEL_METRICS.horia.displacementFactor }, 'daylight');
    try {
      expect(corbita.wakeLength).toBeGreaterThan(actuaria.wakeLength);
      expect(actuaria.wakeLength).toBeGreaterThan(horia.wakeLength);

      for (let i = 1; i <= 40; i++) {
        slow.update(0, i * 0.25, 0, 0.1, i * 0.1, 'daylight', 0, 0);
        fast.update(0, i * 0.60, 0, 0.1, i * 0.1, 'daylight', 0, 0);
        corbita.update(0, i * 0.4, 0, 0.1, i * 0.1, 'daylight', 0, 0);
        horia.update(0, i * 0.4, 0, 0.1, i * 0.1, 'daylight', 0, 0);
      }
      expect(fast.speedNorm).toBeGreaterThan(slow.speedNorm);
      expect(fast.isVisible).toBe(true);
      expect(ribbonWidthAtStation(fast, WAKE_SEGMENTS - 1)).toBeGreaterThan(
        ribbonWidthAtStation(slow, WAKE_SEGMENTS - 1)
      );
      expect(ribbonWidthAtStation(corbita, WAKE_SEGMENTS - 1)).toBeGreaterThan(
        ribbonWidthAtStation(horia, WAKE_SEGMENTS - 1)
      );

      // Stop the vessel and verify wake decays completely and hides
      const stopZ = 40 * 0.6;
      for (let i = 1; i <= 60; i++) {
        fast.update(0, stopZ, 0, 0.1, 4 + i * 0.1, 'daylight', 0, stopZ);
      }
      expect(fast.speedNorm).toBeLessThan(0.05);
      expect(fast.opacity).toBeLessThan(0.01);
      expect(fast.isVisible).toBe(false);
    } finally {
      slow.dispose();
      fast.dispose();
      corbita.dispose();
      actuaria.dispose();
      horia.dispose();
    }
  });

  it('tracks a 90-degree turn along historical world positions instead of rotating rigidly', () => {
    const ribbon = new VesselWakeRibbon(
      { hullLength: 15.6, hullBeam: 5.2, cruiseSpeed: 4.5, displacementFactor: 1.0 },
      'late_afternoon'
    );
    try {
      const r = 45;
      for (let i = 0; i <= 140; i++) {
        const theta = (i / 140) * (Math.PI * 0.5);
        const x = Math.sin(theta) * r;
        const z = -Math.cos(theta) * r;
        const heading = Math.atan2(Math.cos(theta), Math.sin(theta));
        ribbon.update(x, z, heading, 0.1, i * 0.1, 'late_afternoon', x, z);
      }
      expect(ribbon.isVisible).toBe(true);
      const pos = ribbon.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < pos.array.length; i++) {
        expect(Number.isFinite((pos.array as Float32Array)[i])).toBe(true);
      }
      // At end of 90° turn (x=sin(t)*r, z=-cos(t)*r), heading at t=PI/2 is purely +Z (bow.x ≈ r);
      // historical tail must stay back on the curved arc toward smaller x (NOT rotated onto heading!)
      const bow = ribbon.getSpinePoint(0);
      const tail = ribbon.getSpinePoint(WAKE_SEGMENTS - 1);
      expect(Math.abs(bow.x - r)).toBeLessThan(1.5);
      expect(tail.x).toBeLessThan(r - 6.0);
      expect(tail.z).toBeLessThan(-6.0);
      expect(ribbonWidthAtStation(ribbon, 12)).toBeGreaterThan(4.0);
    } finally {
      ribbon.dispose();
    }
  });

  it('fades wake smoothly to hidden at far camera distances and dims moonlit foam/troughs', () => {
    const ribbon = new VesselWakeRibbon({ hullLength: 12, hullBeam: 3.2, cruiseSpeed: 4, displacementFactor: 0.7 }, 'daylight');
    try {
      for (let i = 1; i <= 30; i++) {
        ribbon.update(0, i * 0.4, 0, 0.1, i * 0.1, 'daylight', 0, 0);
      }
      expect(ribbon.distFade).toBeCloseTo(1.0, 5);
      expect(ribbon.isVisible).toBe(true);

      // Mid fade range (360 m)
      ribbon.update(0, 12, 0, 0.016, 3.1, 'daylight', 360, 12);
      expect(ribbon.distFade).toBeGreaterThan(0.1);
      expect(ribbon.distFade).toBeLessThan(0.9);

      // Beyond fade-out range (520 m)
      ribbon.update(0, 12, 0, 0.016, 3.2, 'daylight', 520, 12);
      expect(ribbon.distFade).toBe(0);
      expect(ribbon.isVisible).toBe(false);
    } finally {
      ribbon.dispose();
    }

    const lum = (c: THREE.Color) => c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722;
    expect(lum(getWakeFoamColor('full_moon'))).toBeLessThan(lum(getWakeFoamColor('daylight')) * 0.55);
    expect(lum(getWakeTroughColor('full_moon'))).toBeLessThan(lum(getWakeTroughColor('daylight')) * 0.5);
  });
});
