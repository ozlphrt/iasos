import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  ALL_WORLD_BRAZIERS,
  THEATRE_LOCAL_BRAZIERS,
  THEATRE_WORLD_ORIGIN,
  computeBrazierFlicker,
  selectNearestBraziers,
  theatreLocalToWorld,
} from '../src/world/brazierRegistry.ts';
import {
  disposeBrazierDesignGeometries,
  getBrazierDesignGeometries,
  getBrazierDesignMeta,
  type BrazierVariant,
} from '../src/world/brazierDesigns.ts';
import {
  getLightingPresetConfig,
  LIGHTING_PRESET_ORDER,
  normalizeLightingPreset,
} from '../src/world/sunDirection.ts';

describe('Firepit illumination registry, coherent flicker & lighting presets', () => {
  it('defines all 4 lighting presets with monotonic night-to-day firelight and interior glow scales', () => {
    expect(LIGHTING_PRESET_ORDER).toEqual(['sunrise', 'daylight', 'late_afternoon', 'full_moon']);
    const day = getLightingPresetConfig('daylight');
    const dawn = getLightingPresetConfig('sunrise');
    const dusk = getLightingPresetConfig('late_afternoon');
    const moon = getLightingPresetConfig('full_moon');

    expect(moon.isNight).toBe(true);
    expect(day.isNight).toBe(false);
    expect(moon.fireScale).toBeGreaterThan(dusk.fireScale);
    expect(dusk.fireScale).toBeGreaterThan(dawn.fireScale);
    expect(dawn.fireScale).toBeGreaterThan(day.fireScale);
    expect(moon.interiorGlow).toBe(1.0);
    expect(day.interiorGlow).toBe(0.0);
    expect(dusk.interiorGlow).toBeGreaterThan(dawn.interiorGlow);
    expect(normalizeLightingPreset('unknown')).toBe('sunrise');
    expect(normalizeLightingPreset('full_moon')).toBe('full_moon');
  });

  it('produces smooth, bounded, coherent flickering without random flashing', () => {
    const fixed = computeBrazierFlicker(12.3, 0.5, true);
    expect(fixed.intensity).toBe(1.0);
    expect(fixed.swayX).toBe(0);
    expect(fixed.swayZ).toBe(0);

    let prev = computeBrazierFlicker(0, 1.25).intensity;
    for (let i = 1; i <= 600; i++) {
      const sample = computeBrazierFlicker(i * 0.016, 1.25);
      expect(sample.intensity).toBeGreaterThanOrEqual(0.87);
      expect(sample.intensity).toBeLessThanOrEqual(1.13);
      expect(Math.abs(sample.intensity - prev)).toBeLessThan(0.04);
      prev = sample.intensity;
    }
  });

  it('registers all 19 braziers and pools nearest active ones with smooth outer fade', () => {
    expect(ALL_WORLD_BRAZIERS.length).toBe(19);
    const agora0 = ALL_WORLD_BRAZIERS[0];
    const pool = selectNearestBraziers(agora0.x, agora0.flameY, agora0.z, ALL_WORLD_BRAZIERS, 2, 36);
    expect(pool.length).toBe(2);
    expect(pool[0].spec.id).toBe(agora0.id);
    expect(pool[0].fade).toBeCloseTo(1.0, 5);
    expect(pool[0].distSq).toBeLessThanOrEqual(pool[1].distSq);

    const far = selectNearestBraziers(900, 10, 900, ALL_WORLD_BRAZIERS, 2, 36);
    expect(far.length).toBe(0);

    const edge = selectNearestBraziers(agora0.x + 31, agora0.flameY, agora0.z, [agora0], 1, 36);
    expect(edge.length).toBe(1);
    expect(edge[0].fade).toBeGreaterThan(0);
    expect(edge[0].fade).toBeLessThan(1);
  });

  it('builds 4 cached shared-geometry brazier designs and keeps symmetrical pairs identical', () => {
    const variants: BrazierVariant[] = ['ceremonial', 'civic', 'domestic', 'harbour'];
    try {
      for (const v of variants) {
        const a = getBrazierDesignGeometries(v);
        const b = getBrazierDesignGeometries(v);
        expect(a, `${v} should be cached`).toBe(b);
        expect(a.metalGeo.getAttribute('position').count, `${v} metal verts`).toBeGreaterThan(30);
        expect(a.coalBedGeo.getAttribute('position').count, `${v} coal verts`).toBeGreaterThan(30);
        for (const geo of [a.metalGeo, a.coalBedGeo, a.stoneGeo]) {
          if (!geo) continue;
          const arr = geo.getAttribute('position').array as Float32Array;
          for (let i = 0; i < arr.length; i++) {
            expect(Number.isFinite(arr[i]), `${v} non-finite vertex`).toBe(true);
          }
        }
      }
      expect(getBrazierDesignGeometries('civic').stoneGeo).not.toBeNull();
      expect(getBrazierDesignGeometries('harbour').stoneGeo).not.toBeNull();
      expect(getBrazierDesignGeometries('ceremonial').stoneGeo).toBeNull();
      expect(getBrazierDesignGeometries('domestic').stoneGeo).toBeNull();

      // Symmetrical pairs must share exact variant and scale
      const byId = new Map(ALL_WORLD_BRAZIERS.map((s) => [s.id, s]));
      const pairs: Array<[string, string]> = [
        ['agora-n-w', 'agora-n-e'],
        ['agora-nk-w', 'agora-nk-e'],
        ['agora-s-w', 'agora-s-e'],
        ['boul-nw', 'boul-ne'],
        ['boul-sw', 'boul-se'],
        ['mole-east-tower', 'mole-west-tower'],
        ['theatre-parodos-w', 'theatre-parodos-e'],
        ['theatre-diazoma-w', 'theatre-diazoma-e'],
        ['theatre-rear-w', 'theatre-rear-e'],
      ];
      for (const [idA, idB] of pairs) {
        const pA = byId.get(idA)!;
        const pB = byId.get(idB)!;
        expect(pA.variant, `${idA}/${idB} variant`).toBe(pB.variant);
        expect(pA.scale, `${idA}/${idB} scale`).toBe(pB.scale);
      }

      // Every brazier's flameY matches its variant's flameOffsetY * scale
      for (const s of ALL_WORLD_BRAZIERS) {
        const meta = getBrazierDesignMeta(s.variant);
        expect(s.flameY).toBeCloseTo(s.y + meta.flameOffsetY * s.scale, 5);
      }
    } finally {
      disposeBrazierDesignGeometries();
    }
  });

  it('places 6 symmetrically paired Theatre braziers clear of orchestra, stairs, and rear doorway', () => {
    expect(THEATRE_LOCAL_BRAZIERS.length).toBe(6);
    // Verify theatreLocalToWorld matches Three.js Y-rotation matrix
    const mat = new THREE.Matrix4().makeRotationY(THEATRE_WORLD_ORIGIN.rotY);
    for (const b of THEATRE_LOCAL_BRAZIERS) {
      const v = new THREE.Vector3(b.lx, b.ly, b.lz).applyMatrix4(mat);
      const w = theatreLocalToWorld(b.lx, b.ly, b.lz);
      expect(w.x).toBeCloseTo(THEATRE_WORLD_ORIGIN.x + v.x, 4);
      expect(w.y).toBeCloseTo(THEATRE_WORLD_ORIGIN.y + v.y, 4);
      expect(w.z).toBeCloseTo(THEATRE_WORLD_ORIGIN.z + v.z, 4);
    }

    const byId = new Map(THEATRE_LOCAL_BRAZIERS.map((b) => [b.id, b]));
    const symPairs: Array<[string, string]> = [
      ['theatre-parodos-w', 'theatre-parodos-e'],
      ['theatre-diazoma-w', 'theatre-diazoma-e'],
      ['theatre-rear-w', 'theatre-rear-e'],
    ];
    for (const [wId, eId] of symPairs) {
      const wl = byId.get(wId)!;
      const el = byId.get(eId)!;
      expect(wl.lx).toBeCloseTo(-el.lx, 4);
      expect(wl.ly).toBeCloseTo(el.ly, 4);
      expect(wl.lz).toBeCloseTo(el.lz, 4);
      expect(wl.variant).toBe(el.variant);
      expect(wl.scale).toBe(el.scale);
    }

    // Clear of orchestra rim (r = 8.48 m) and rear doorway (|x| < 2.615 m)
    expect(Math.hypot(byId.get('theatre-parodos-w')!.lx, byId.get('theatre-parodos-w')!.lz)).toBeGreaterThan(8.48);
    expect(Math.abs(byId.get('theatre-rear-w')!.lx)).toBeGreaterThan(2.615);
  });
});
