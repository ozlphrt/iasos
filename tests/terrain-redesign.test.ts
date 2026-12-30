import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  evalTerrainDistributionAt,
  isTerrainCleared,
} from '../src/world/terrainDistribution.ts';
import { getTerrainScreeAtlas, disposeAllTerrainScreeAtlases } from '../src/world/terrainDetailAtlas.ts';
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
});
