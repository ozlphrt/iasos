import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  ALL_WORLD_BRAZIERS,
  BALIK_PAZARI_BRAZIERS,
  BATCHED_CIVIC_BRAZIERS,
  BREAKWATER_PATH_BRAZIERS,
  DOCKSIDE_BRAZIERS,
  THEATRE_LOCAL_BRAZIERS,
  THEATRE_WORLD_ORIGIN,
  computeBrazierFlicker,
  selectNearestBraziers,
  theatreLocalToWorld,
} from '../src/world/brazierRegistry.ts';
import { auditAllWorldLighting } from '../src/world/lightingFixtureAudit.ts';
import { MOORED_SHIPS } from '../src/world/FortificationsAndHarbours.tsx';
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
import {
  disposeHistoricalFixtureGeometries,
  getHistoricalFixtureGeometry,
  type HistoricalFixtureFamily,
} from '../src/world/lightingFixtureDesigns.ts';
import {
  buildHistoricalLightingFixtures,
  summarizeFixtureInventory,
} from '../src/world/lightingFixtureRegistry.ts';
import { DEFAULT_PROCEDURAL_RULES, getSeededHousePlacements } from '../src/world/cityBlockouts.ts';
import { buildHouseVariantGeometry, isHouseOccupied } from '../src/world/proceduralHouse.ts';
import { DEFAULT_GEO_PARAMS } from '../src/world/geoParams.ts';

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

  it('registers all 62 braziers with unique IDs and pools nearest active ones with smooth outer fade', () => {
    expect(BALIK_PAZARI_BRAZIERS.length).toBe(4);
    expect(BREAKWATER_PATH_BRAZIERS.length).toBe(9);
    expect(BATCHED_CIVIC_BRAZIERS.length).toBe(51);
    expect(ALL_WORLD_BRAZIERS.length).toBe(62);
    expect(new Set(ALL_WORLD_BRAZIERS.map((b) => b.id)).size).toBe(62);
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
        ['theatre-stage-w', 'theatre-stage-e'],
        ['theatre-skene-door-w', 'theatre-skene-door-e'],
        ['theatre-diazoma-w', 'theatre-diazoma-e'],
        ['theatre-rear-w', 'theatre-rear-e'],
        ['balik-court-nw', 'balik-court-ne'],
        ['balik-court-sw', 'balik-court-se'],
        ['agora-ext-n-w', 'agora-ext-n-e'],
        ['s-agora-ext-n-w', 's-agora-ext-n-e'],
        ['dock-east-n', 'dock-east-s'],
      ];
      for (const [idA, idB] of pairs) {
        const pA = byId.get(idA)!;
        const pB = byId.get(idB)!;
        expect(pA.variant, `${idA}/${idB} variant`).toBe(pB.variant);
        expect(pA.scale, `${idA}/${idB} scale`).toBe(pB.scale);
      }

      // Paired molehead beacons must be upgraded civic beacons (scale 2.15)
      expect(byId.get('mole-east-tower')!.variant).toBe('civic');
      expect(byId.get('mole-east-tower')!.scale).toBeCloseTo(2.15, 3);
      expect(byId.get('mole-west-tower')!.variant).toBe('civic');
      expect(byId.get('mole-west-tower')!.scale).toBeCloseTo(2.15, 3);

      // Every brazier's flameY matches its variant's flameOffsetY * scale
      for (const s of ALL_WORLD_BRAZIERS) {
        const meta = getBrazierDesignMeta(s.variant);
        expect(s.flameY).toBeCloseTo(s.y + meta.flameOffsetY * s.scale, 5);
      }
    } finally {
      disposeBrazierDesignGeometries();
    }
  });

  it('places 10 symmetrically paired Theatre braziers (including stage/skene) clear of orchestra, stairs, and rear doorway', () => {
    expect(THEATRE_LOCAL_BRAZIERS.length).toBe(10);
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
      ['theatre-stage-w', 'theatre-stage-e'],
      ['theatre-skene-door-w', 'theatre-skene-door-e'],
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

  it('places 6 dockside civic braziers on solid quay stone safely clear of cargo crates and moored ships', () => {
    expect(DOCKSIDE_BRAZIERS.length).toBe(6);
    // Known crate cluster centers from FortificationsAndHarbours.tsx harbourCrateItems
    const crates: Array<[number, number]> = [
      [-71.5, 88.0], [-72.8, 89.1], [-71.9, 88.4],
      [-71.2, 130.0], [-72.5, 131.2], [-70.8, 117.5],
      [382.0, 18.0], [383.2, 19.1],
    ];
    for (const b of DOCKSIDE_BRAZIERS) {
      expect(b.variant).toBe('civic');
      expect(b.y).toBeCloseTo(1.35, 3);
      if (b.id.startsWith('dock-west-')) {
        expect(b.x).toBeGreaterThanOrEqual(-77.4);
        expect(b.x).toBeLessThanOrEqual(-64.6);
        expect(b.z).toBeGreaterThanOrEqual(76.6);
        expect(b.z).toBeLessThanOrEqual(143.4);
        // Clear of landing steps z in [95, 102]
        expect(b.z < 95 || b.z > 102, `${b.id} clears landing steps`).toBe(true);
      } else {
        expect(b.x).toBeGreaterThanOrEqual(378.6);
        expect(b.x).toBeLessThanOrEqual(391.4);
        expect(b.z).toBeGreaterThanOrEqual(-2.4);
        expect(b.z).toBeLessThanOrEqual(52.4);
      }
      for (const [cx, cz] of crates) {
        expect(Math.hypot(b.x - cx, b.z - cz), `${b.id} crate clearance`).toBeGreaterThanOrEqual(4.0);
      }
      for (const s of MOORED_SHIPS) {
        expect(Math.hypot(b.x - s.x, b.z - s.z), `${b.id} ship ${s.id} clearance`).toBeGreaterThanOrEqual(12.0);
      }
    }
    // Eastern Quay north/south symmetry around quay center z = 25.5
    const eastN = DOCKSIDE_BRAZIERS.find((b) => b.id === 'dock-east-n')!;
    const eastS = DOCKSIDE_BRAZIERS.find((b) => b.id === 'dock-east-s')!;
    expect(eastN.x).toBe(eastS.x);
    expect(eastN.z + eastS.z).toBeCloseTo(51.0, 2);
  });

  it('builds all 4 mockup historical fixture families, places >=150 world fixtures, and illuminates 100% of houses (R9)', () => {
    const families: HistoricalFixtureFamily[] = [
      'terracotta_lamp',
      'hanging_bronze_lamp',
      'candelabrum_stand',
      'wall_torch',
    ];
    try {
      for (const fam of families) {
        const a = getHistoricalFixtureGeometry(fam);
        const b = getHistoricalFixtureGeometry(fam);
        expect(a).toBe(b);
        expect(a.flameOffsets.length).toBeGreaterThanOrEqual(1);
        for (const geo of [a.stoneGeo, a.clayGeo, a.bronzeGeo, a.ironGeo, a.woodGeo]) {
          if (!geo) continue;
          const pos = geo.getAttribute('position').array as Float32Array;
          expect(pos.length).toBeGreaterThan(0);
          for (let i = 0; i < pos.length; i++) {
            expect(Number.isFinite(pos[i]), `${fam} non-finite vertex`).toBe(true);
          }
        }
      }
      expect(getHistoricalFixtureGeometry('candelabrum_stand').flameOffsets.length).toBe(3);

      const houses = getSeededHousePlacements(DEFAULT_PROCEDURAL_RULES);
      expect(houses.length).toBeGreaterThan(20);
      for (const h of houses) {
        expect(isHouseOccupied(h), `House ${h.id} must be lit in full_moon`).toBe(true);
      }

      // Far-LOD lit windows cover multiple faces (front, back, and sides)
      const hv = buildHouseVariantGeometry(0, DEFAULT_GEO_PARAMS, 1500);
      try {
        hv.far.litWindows.computeBoundingBox();
        const bb = hv.far.litWindows.boundingBox!;
        expect(bb.max.x - bb.min.x).toBeGreaterThan(6.0);
        expect(bb.max.z - bb.min.z).toBeGreaterThan(3.5);
      } finally {
        Object.values(hv.near).forEach((g) => g.dispose());
        hv.far.body.dispose();
        hv.far.roof.dispose();
        hv.far.litWindows.dispose();
      }

      const fixtures = buildHistoricalLightingFixtures(houses);
      const summary = summarizeFixtureInventory(fixtures);
      expect(summary.total).toBeGreaterThanOrEqual(120);
      for (const fam of families) {
        expect(summary.byFamily[fam], `Family ${fam} count`).toBeGreaterThan(0);
      }
      for (const f of fixtures) {
        expect(Number.isFinite(f.x) && Number.isFinite(f.y) && Number.isFinite(f.z)).toBe(true);
        expect(f.spillRadius).toBeGreaterThan(0);
        const nLen = Math.hypot(f.spillNormal[0], f.spillNormal[1], f.spillNormal[2]);
        expect(nLen).toBeCloseTo(1, 3);
      }

      const audit = auditAllWorldLighting(houses, fixtures, ALL_WORLD_BRAZIERS);
      expect(audit.balikPazariBrazierCount).toBe(4);
      expect(audit.outdoorCandelabraCount).toBe(0);
      expect(audit.issues, JSON.stringify(audit.issues, null, 2)).toEqual([]);
      expect(audit.valid).toBe(true);
    } finally {
      disposeHistoricalFixtureGeometries();
    }
  });
});
