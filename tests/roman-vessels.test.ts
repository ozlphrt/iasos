import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  VESSEL_METRICS,
  countGeometryTriangles,
  countVesselLodTriangles,
  createVesselGeometryLibrary,
  disposeVesselGeometryLibrary,
  type VesselVariant,
} from '../src/world/romanVessels.ts';
import { MOORED_SHIPS, SAILING_SHIP_ROUTES } from '../src/world/FortificationsAndHarbours.tsx';
import { sampleTerrainHeight } from '../src/world/terrain.ts';

function assertFiniteGeometry(geo: THREE.BufferGeometry | null | undefined, label: string): void {
  if (!geo) return;
  for (const name of ['position', 'normal', 'uv']) {
    const attr = geo.getAttribute(name);
    expect(attr, `${label} missing ${name}`).toBeDefined();
    const arr = attr.array as Float32Array;
    for (let i = 0; i < arr.length; i++) {
      expect(Number.isFinite(arr[i]), `${label}.${name}[${i}] non-finite`).toBe(true);
    }
  }
}

describe('Historically grounded Roman Mediterranean vessels (c. 150 CE)', () => {
  it('builds finite watertight LOD0 and LOD1 geometries for all 3 variants with <40% LOD1 triangles', () => {
    const lib = createVesselGeometryLibrary();
    try {
      const variants: VesselVariant[] = ['corbita', 'actuaria', 'horia'];
      const expectedLengths: Record<VesselVariant, [number, number]> = {
        corbita: [14.0, 17.5],
        actuaria: [10.0, 13.5],
        horia: [5.5, 7.5],
      };

      for (const v of variants) {
        const asset = lib[v];
        for (const [tier, lod] of [
          ['lod0', asset.lod0],
          ['lod1', asset.lod1],
        ] as const) {
          assertFiniteGeometry(lod.hullTimber, `${v}.${tier}.hullTimber`);
          assertFiniteGeometry(lod.deckTimber, `${v}.${tier}.deckTimber`);
          assertFiniteGeometry(lod.terracotta, `${v}.${tier}.terracotta`);
          assertFiniteGeometry(lod.bronze, `${v}.${tier}.bronze`);
          assertFiniteGeometry(lod.linenSailing, `${v}.${tier}.linenSailing`);
          assertFiniteGeometry(lod.linenFurled, `${v}.${tier}.linenFurled`);
          assertFiniteGeometry(lod.oarsDeployed, `${v}.${tier}.oarsDeployed`);
          assertFiniteGeometry(lod.oarsStowed, `${v}.${tier}.oarsStowed`);
          expect(countGeometryTriangles(lod.hullTimber)).toBeGreaterThan(20);
          expect(countGeometryTriangles(lod.deckTimber)).toBeGreaterThan(4);
        }

        // Check hull freeboard, draft & length bounds
        asset.lod0.hullTimber.computeBoundingBox();
        const box = asset.lod0.hullTimber.boundingBox!;
        const lenZ = box.max.z - box.min.z;
        const [minL, maxL] = expectedLengths[v];
        expect(lenZ, `${v} length`).toBeGreaterThanOrEqual(minL);
        expect(lenZ, `${v} length`).toBeLessThanOrEqual(maxL);
        expect(box.min.y, `${v} draft`).toBeLessThan(-0.4);
        expect(box.max.y, `${v} freeboard`).toBeGreaterThan(VESSEL_METRICS[v].freeboard);

        // Verify upward-facing deck normals
        const deckNrm = asset.lod0.deckTimber.getAttribute('normal') as THREE.BufferAttribute;
        let upCount = 0;
        for (let i = 0; i < deckNrm.count; i++) {
          if (deckNrm.getY(i) > 0.5) upCount++;
        }
        expect(upCount, `${v} upward deck normals`).toBeGreaterThan(6);

        // Verify substantial LOD1 triangle reduction (< 40% of LOD0)
        const tris0 = countVesselLodTriangles(asset.lod0, true);
        const tris1 = countVesselLodTriangles(asset.lod1, true);
        expect(tris1, `${v} LOD1 tris (${tris1}) vs LOD0 (${tris0})`).toBeLessThan(tris0 * 0.4);
      }

      // Corbita should include cargo amphorae/roof & bronze fittings; actuaria should have oars
      expect(lib.corbita.lod0.terracotta).not.toBeNull();
      expect(lib.corbita.lod0.bronze).not.toBeNull();
      expect(lib.actuaria.lod0.oarsDeployed).not.toBeNull();
      expect(lib.actuaria.lod0.oarsStowed).not.toBeNull();
    } finally {
      disposeVesselGeometryLibrary(lib);
    }
  });

  it('places 6 Western + 5 Eastern moored vessels and 10 natural bay routes safely in deep water', () => {
    const wh = MOORED_SHIPS.filter((s) => s.x < 100);
    const eh = MOORED_SHIPS.filter((s) => s.x > 300);
    expect(MOORED_SHIPS.length).toBeGreaterThanOrEqual(11);
    expect(wh.length).toBe(6);
    expect(eh.length).toBe(5);
    expect(SAILING_SHIP_ROUTES.length).toBeGreaterThanOrEqual(10);

    // Every moored hull sits in deep water, clear of Western molehead entrance, and spaced >= 16 m apart
    for (let i = 0; i < MOORED_SHIPS.length; i++) {
      const a = MOORED_SHIPS[i];
      expect(sampleTerrainHeight(a.x, a.z), `${a.id} depth`).toBeLessThan(-1.5);
      const inGateChannel = a.x >= -26 && a.x <= 32 && a.z >= 545 && a.z <= 615;
      expect(inGateChannel, `${a.id} blocks molehead gate`).toBe(false);
      for (let j = i + 1; j < MOORED_SHIPS.length; j++) {
        const b = MOORED_SHIPS[j];
        const d = Math.hypot(a.x - b.x, a.z - b.z);
        expect(d, `${a.id} vs ${b.id} too close (${d.toFixed(1)} m)`).toBeGreaterThanOrEqual(16);
      }
    }

    // All 10 sailing loops stay strictly in deep water (< -1.5 m) and clear of Western molehead channel
    for (const r of SAILING_SHIP_ROUTES) {
      const curve = new THREE.CatmullRomCurve3(
        r.points.map(([x, z]) => new THREE.Vector3(x, 0, z)),
        true,
        'centripetal'
      );
      for (let i = 0; i < 48; i++) {
        const p = curve.getPointAt(i / 48);
        expect(sampleTerrainHeight(p.x, p.z), `${r.id}@${i}`).toBeLessThan(-1.5);
        const inGateChannel = p.x >= -26 && p.x <= 32 && p.z >= 545 && p.z <= 615;
        expect(inGateChannel, `${r.id}@${i} enters molehead gate`).toBe(false);
      }
    }
  });
});
