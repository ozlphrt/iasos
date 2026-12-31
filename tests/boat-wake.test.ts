import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { VesselWakeRibbon, WAKE_SEGMENTS, getWakeFoamColor } from '../src/world/boatWake.ts';

function ribbonWidthAtStation(ribbon: VesselWakeRibbon, station: number): number {
  const pos = ribbon.geometry.getAttribute('position') as THREE.BufferAttribute;
  const lx = pos.getX(station * 2);
  const lz = pos.getZ(station * 2);
  const rx = pos.getX(station * 2 + 1);
  const rz = pos.getZ(station * 2 + 1);
  return Math.hypot(rx - lx, rz - lz);
}

describe('Speed-dependent curving Roman boat wakes', () => {
  it('scales speed norm & ribbon width with speed, and fades to hidden when stopped', () => {
    const slow = new VesselWakeRibbon({ hullLength: 12, hullBeam: 3.2, cruiseSpeed: 5 }, 'daylight');
    const fast = new VesselWakeRibbon({ hullLength: 12, hullBeam: 3.2, cruiseSpeed: 5 }, 'daylight');
    try {
      for (let i = 1; i <= 40; i++) {
        slow.update(0, i * 0.25, 0, 0.1, i * 0.1, 'daylight'); // 2.5 m/s
        fast.update(0, i * 0.60, 0, 0.1, i * 0.1, 'daylight'); // 6.0 m/s
      }
      expect(fast.speedNorm).toBeGreaterThan(slow.speedNorm);
      expect(fast.isVisible).toBe(true);
      expect(ribbonWidthAtStation(fast, WAKE_SEGMENTS - 1)).toBeGreaterThan(
        ribbonWidthAtStation(slow, WAKE_SEGMENTS - 1)
      );

      // Stop the vessel and verify wake decays completely and hides
      const stopZ = 40 * 0.6;
      for (let i = 1; i <= 60; i++) {
        fast.update(0, stopZ, 0, 0.1, 4 + i * 0.1, 'daylight');
      }
      expect(fast.speedNorm).toBeLessThan(0.05);
      expect(fast.opacity).toBeLessThan(0.01);
      expect(fast.isVisible).toBe(false);
    } finally {
      slow.dispose();
      fast.dispose();
    }
  });

  it('tracks a 90-degree turn with finite non-degenerate vertices', () => {
    const ribbon = new VesselWakeRibbon({ hullLength: 15.6, hullBeam: 5.2, cruiseSpeed: 4.5 }, 'late_afternoon');
    try {
      const r = 60;
      for (let i = 0; i <= 120; i++) {
        const theta = (i / 120) * (Math.PI * 0.5);
        const x = Math.sin(theta) * r;
        const z = -Math.cos(theta) * r;
        const heading = Math.atan2(Math.cos(theta), Math.sin(theta));
        ribbon.update(x, z, heading, 0.1, i * 0.1, 'late_afternoon');
      }
      expect(ribbon.isVisible).toBe(true);
      const pos = ribbon.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < pos.array.length; i++) {
        expect(Number.isFinite((pos.array as Float32Array)[i])).toBe(true);
      }
      // Mid-ribbon width stays strictly positive
      expect(ribbonWidthAtStation(ribbon, 10)).toBeGreaterThan(4.0);
    } finally {
      ribbon.dispose();
    }
  });

  it('dims moonlit foam luminance well below daylight foam', () => {
    const day = getWakeFoamColor('daylight');
    const moon = getWakeFoamColor('full_moon');
    const lum = (c: THREE.Color) => c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722;
    expect(lum(moon)).toBeLessThan(lum(day) * 0.55);
  });
});
