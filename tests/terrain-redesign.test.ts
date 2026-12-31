import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  evalTerrainDistributionAt,
  isTerrainCleared,
} from '../src/world/terrainDistribution.ts';
import {
  disposeAllTerrainMaquisAtlases,
  disposeAllTerrainScreeAtlases,
  getTerrainMaquisAtlas,
  getTerrainScreeAtlas,
} from '../src/world/terrainDetailAtlas.ts';
import {
  DEFAULT_PROCEDURAL_RULES,
  getSeededGroundClutter,
  getSeededTreePlacements,
  signedDistanceToMonuments,
} from '../src/world/cityBlockouts.ts';
import { createScreeStoneGeometry } from '../src/world/proceduralRock.ts';
import { civicLocalToWorld } from '../src/world/civicTransform.ts';

describe('Multiscale baked Mediterranean terrain redesign', () => {
  it('clears monuments, aqueduct, harbours and paved routes while keeping open hills unmasked', () => {
    const agoraCenter = civicLocalToWorld(18, -26);
    expect(isTerrainCleared(agoraCenter.x, agoraCenter.z)).toBe(0);
    // Theatre & House of the Mosaics & Balik Pazari
    expect(isTerrainCleared(201, 150)).toBe(0);
    expect(isTerrainCleared(207, 517)).toBe(0);
    expect(isTerrainCleared(-112, -261)).toBe(0);
    // Northern Aqueduct & Western Harbour quay
    expect(isTerrainCleared(-78, -295)).toBe(0);
    expect(isTerrainCleared(-70, 110)).toBe(0);
    // Paved Civic Arrival route
    expect(isTerrainCleared(73.75, -68.36)).toBe(0);
    // Open hillside slope on SE Acropolis
    expect(isTerrainCleared(140, 290)).toBeGreaterThan(0.9);
  });

  it('produces deterministic, bounded, non-uniform distribution masks', () => {
    let lowScree = 0;
    let highScree = 0;
    for (let iz = 0; iz < 10; iz++) {
      for (let ix = 0; ix < 10; ix++) {
        const wx = 120 + ix * 14.3;
        const wz = 240 + iz * 13.7;
        const slope = ix < 4 ? 0.02 : 0.22;
        const a = evalTerrainDistributionAt(wx, wz, 28, slope, 1500);
        const b = evalTerrainDistributionAt(wx, wz, 28, slope, 1500);
        expect(a).toEqual(b);
        for (const k of ['scrub', 'scree', 'gravelEarth', 'siteClear', 'erosion', 'pathShoulder'] as const) {
          expect(a[k]).toBeGreaterThanOrEqual(0);
          expect(a[k]).toBeLessThanOrEqual(1);
        }
        if (a.scree < 0.35) lowScree++;
        if (a.scree > 0.55) highScree++;
      }
    }
    expect(lowScree).toBeGreaterThan(5);
    expect(highScree).toBeGreaterThan(5);
  });

  it('generates a cached 512x512 mipmapped limestone scree atlas with matte roughness', () => {
    const a = getTerrainScreeAtlas(1500, 4);
    const b = getTerrainScreeAtlas(1500, 4);
    expect(a).toBe(b); // cached singleton
    expect(a.albedoAO.image.width).toBe(512);
    expect(a.albedoAO.image.height).toBe(512);
    expect(a.albedoAO.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(a.normalRough.colorSpace).toBe(THREE.NoColorSpace);
    expect(a.albedoAO.generateMipmaps).toBe(true);
    expect(a.normalRough.generateMipmaps).toBe(true);

    const nr = a.normalRough.image.data as Uint8Array;
    let roughSum = 0;
    const count = 512 * 512;
    for (let i = 0; i < count; i++) roughSum += nr[i * 4 + 2] / 255;
    expect(roughSum / count).toBeGreaterThanOrEqual(0.84);
    disposeAllTerrainScreeAtlases();
  });

  it('builds low-poly cleaved Carian limestone scree stones with vertex colors', () => {
    const g = createScreeStoneGeometry(701);
    const tris = g.index ? g.index.count / 3 : g.attributes.position.count / 3;
    expect(tris).toBeGreaterThan(10);
    expect(tris).toBeLessThanOrEqual(40);
    expect(g.attributes.color).toBeDefined();
    expect(g.attributes.normal).toBeDefined();
    g.dispose();
  });

  it('generates a cached 512x512 mipmapped Mediterranean maquis atlas with matte organic clusters', () => {
    const a = getTerrainMaquisAtlas(1500, 4);
    const b = getTerrainMaquisAtlas(1500, 4);
    expect(a).toBe(b);
    expect(a.albedoCov.image.width).toBe(512);
    expect(a.albedoCov.image.height).toBe(512);
    expect(a.albedoCov.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(a.normalRough.colorSpace).toBe(THREE.NoColorSpace);
    expect(a.albedoCov.generateMipmaps).toBe(true);
    expect(a.normalRough.generateMipmaps).toBe(true);

    const ac = a.albedoCov.image.data as Uint8Array;
    const nr = a.normalRough.image.data as Uint8Array;
    const count = 512 * 512;
    let roughSum = 0;
    let openGround = 0;
    let shrubCrown = 0;
    for (let i = 0; i < count; i++) {
      const cov = ac[i * 4 + 3] / 255;
      if (cov < 0.15) openGround++;
      if (cov > 0.65) shrubCrown++;
      roughSum += nr[i * 4 + 2] / 255;
    }
    expect(roughSum / count).toBeGreaterThanOrEqual(0.83);
    expect(openGround).toBeGreaterThan(count * 0.25);
    expect(shrubCrown).toBeGreaterThan(count * 0.20);
    disposeAllTerrainMaquisAtlases();
  });

  it('clears mainland monuments, unlocks coastal plains, and keeps narrow beaches bare', () => {
    // Newly registered mainland & eastern clearances
    expect(isTerrainCleared(18, -142)).toBe(0); // Isthmus Gate ruins
    expect(isTerrainCleared(307.3, -825.1)).toBe(0); // Bakdakhin Tomb
    expect(isTerrainCleared(276, 18)).toBe(0); // Zeus Megistos Precinct

    // Narrow beaches stay bare (elev = 0.35 m -> scrub === 0)
    expect(evalTerrainDistributionAt(-180, -210, 0.35, 0.02, 1500).scrub).toBe(0);

    // Coastal plains (elev = 1.8 m, gentle slope) receive organic non-zero scrub coverage
    let plainScrubHits = 0;
    for (let iz = 0; iz < 8; iz++) {
      for (let ix = 0; ix < 8; ix++) {
        const s = evalTerrainDistributionAt(-280 + ix * 19.5, -290 + iz * 17.3, 1.8, 0.03, 1500);
        if (s.scrub > 0.12) plainScrubHits++;
      }
    }
    expect(plainScrubHits).toBeGreaterThan(10);
  });

  it('extends mainland scrub placement past z=-360 and into coastal plains without invading monuments', () => {
    const clutter = getSeededGroundClutter(DEFAULT_PROCEDURAL_RULES);
    const scrubs = clutter.filter((c) => c.kind === 'scrub');
    const northMainland = scrubs.filter((c) => c.z < -360);
    const coastalPlain = scrubs.filter((c) => c.z < -120 && c.y >= 1.0 && c.y <= 2.6);
    expect(northMainland.length).toBeGreaterThan(40);
    expect(coastalPlain.length).toBeGreaterThan(10);
    for (const s of scrubs) {
      expect(signedDistanceToMonuments(s.x, s.z)).toBeGreaterThanOrEqual(0.64);
    }
    // Existing tree placement remains intact and deterministic
    const trees = getSeededTreePlacements(DEFAULT_PROCEDURAL_RULES);
    expect(trees.length).toBeGreaterThan(1000);
  });
});
