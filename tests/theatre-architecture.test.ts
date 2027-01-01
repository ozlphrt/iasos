import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  buildTheatreStoneMeshes,
  THEATRE_ARCH_CONSTANTS,
} from '../src/world/theatreArchitecture.ts';
import { THEATRE_METRICS, THEATRE_SURVEY_METRICS } from '../src/world/TheatreComplex.tsx';
import { bakeCarianTheatreLimestone } from '../src/world/multilayerTextures.ts';
import { buildProductionLandmarkDecals } from '../src/world/ArchitecturalLandmarkDecals.tsx';
import {
  DEFAULT_PROCEDURAL_RULES,
  getSeededGroundClutter,
  getSeededTreePlacements,
  signedDistanceToTheatre,
} from '../src/world/cityBlockouts.ts';
import { buildRockLedges } from '../src/world/rockLedges.ts';
import { buildPeninsulaTerrainGeometry } from '../src/world/terrain.ts';

function assertFiniteBuffer(geo: THREE.BufferGeometry, attrName: string) {
  const attr = geo.getAttribute(attrName) as THREE.BufferAttribute;
  expect(attr).toBeTruthy();
  expect(attr.count).toBeGreaterThan(0);
  const arr = attr.array;
  let allFinite = true;
  for (let i = 0; i < arr.length; i++) {
    if (!Number.isFinite(arr[i])) {
      allFinite = false;
      break;
    }
  }
  expect(allFinite).toBe(true);
}

describe('Authentic ancient stone theatre architecture (TH-01..11 & Texier Pl. 143–144)', () => {
  it('preserves surveyed dimensions (Berti, Masturzo & Vittori 2015)', () => {
    expect(THEATRE_SURVEY_METRICS.caveaMaxWidth).toBeCloseTo(65.375, 3);
    expect(THEATRE_SURVEY_METRICS.centrelineDepth).toBeCloseTo(39.225, 3);
    expect(THEATRE_SURVEY_METRICS.ellipseRatioZ).toBeCloseTo(1.20, 3);
    expect(THEATRE_SURVEY_METRICS.rearEntranceWidth).toBeCloseTo(5.230, 3);
    expect(THEATRE_SURVEY_METRICS.orchestraDiameter).toBeCloseTo(8.154, 3);
    expect(THEATRE_SURVEY_METRICS.pulpitumThickness).toBeCloseTo(0.906, 3);
    expect(THEATRE_SURVEY_METRICS.stageDepth).toBeCloseTo(3.624, 3);
    expect(THEATRE_SURVEY_METRICS.skeneWallThickness).toBeCloseTo(1.812, 3);
    expect(THEATRE_SURVEY_METRICS.skeneBuildingDepth).toBeCloseTo(5.436, 3);
    expect(THEATRE_SURVEY_METRICS.skeneDoorwayWidth).toBeCloseTo(1.208, 3);
    expect(THEATRE_SURVEY_METRICS.skeneDoorwaySpacing).toBeCloseTo(5.436, 3);
    expect(THEATRE_METRICS.caveaTiers).toBe(25);
    expect(THEATRE_ARCH_CONSTANTS.imaRows + THEATRE_ARCH_CONSTANTS.summaRows).toBe(25);
  });

  it('builds finite dressed stone geometry with 2 integrated stair steps per row and 6× wedge scaling', () => {
    const wedge = buildTheatreStoneMeshes({ mode: 'wedge', colorSeed: 1500 });
    const full = buildTheatreStoneMeshes({ mode: 'full', colorSeed: 1500 });

    try {
      for (const geo of [
        wedge.seatGeo,
        wedge.ashlarGeo,
        wedge.peribolosGeo,
        full.seatGeo,
        full.ashlarGeo,
        full.peribolosGeo,
      ]) {
        assertFiniteBuffer(geo, 'position');
        assertFiniteBuffer(geo, 'normal');
        assertFiniteBuffer(geo, 'uv');
        assertFiniteBuffer(geo, 'color');
        expect(geo.getIndex()!.count).toBeGreaterThan(0);
      }

      // Single wedge has 2 bounding radial stairways × (25 rows × 2 steps + 5 diazoma steps) = 110 steps
      expect(wedge.stats.stairStepCount).toBe(2 * (25 * 2 + 5));
      // Full theatre has 7 radial stairways × (25 rows × 2 steps + 5 diazoma steps) = 385 steps
      expect(full.stats.stairStepCount).toBe(7 * (25 * 2 + 5));
      // Full theatre has roughly 6× the individual seat blocks of one representative wedge
      expect(full.stats.seatBlockCount).toBeGreaterThanOrEqual(wedge.stats.seatBlockCount * 5);
      expect(full.stats.seatBlockCount).toBeLessThanOrEqual(wedge.stats.seatBlockCount * 7);
    } finally {
      wedge.dispose();
      full.dispose();
    }
  });

  it('keeps measured geometry bit-for-bit invariant across procedural seeds while subtly varying surface tone', () => {
    const a = buildTheatreStoneMeshes({ mode: 'wedge', colorSeed: 1500 });
    const b = buildTheatreStoneMeshes({ mode: 'wedge', colorSeed: 9999 });

    try {
      for (const [ga, gb] of [
        [a.seatGeo, b.seatGeo],
        [a.ashlarGeo, b.ashlarGeo],
        [a.peribolosGeo, b.peribolosGeo],
      ] as const) {
        expect(ga.getAttribute('position').array).toEqual(gb.getAttribute('position').array);
        expect(ga.getAttribute('normal').array).toEqual(gb.getAttribute('normal').array);
        expect(ga.getAttribute('uv').array).toEqual(gb.getAttribute('uv').array);
        expect(ga.getIndex()!.array).toEqual(gb.getIndex()!.array);
      }

      const ca = a.seatGeo.getAttribute('color').array as Float32Array;
      const cb = b.seatGeo.getAttribute('color').array as Float32Array;
      let diffs = 0;
      let minVal = Infinity;
      let maxVal = -Infinity;
      for (let i = 0; i < ca.length; i++) {
        if (ca[i] < minVal) minVal = ca[i];
        if (ca[i] > maxVal) maxVal = ca[i];
        if (cb[i] < minVal) minVal = cb[i];
        if (cb[i] > maxVal) maxVal = cb[i];
        if (Math.abs(ca[i] - cb[i]) > 1e-4) diffs += 1;
      }
      expect(minVal).toBeGreaterThanOrEqual(0.84);
      expect(maxVal).toBeLessThanOrEqual(1.08);
      expect(diffs).toBeGreaterThan(0);
    } finally {
      a.dispose();
      b.dispose();
    }
  });

  it('bakes matte Carian theatre limestone PBR maps with physically realistic roughness (>= 0.75)', () => {
    const makePixelMockCanvas = () => {
      let cw = 64;
      let ch = 64;
      let stored: { width: number; height: number; data: Uint8ClampedArray<ArrayBufferLike> } = {
        width: cw,
        height: ch,
        data: new Uint8ClampedArray(cw * ch * 4),
      };
      const noop = () => {};
      const ctx = {
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        fillRect: noop,
        strokeRect: noop,
        clearRect: noop,
        createImageData: (w: number, h: number) => ({
          width: w,
          height: h,
          data: new Uint8ClampedArray(w * h * 4),
        }),
        getImageData: (_x: number, _y: number, w: number, h: number) =>
          stored.width === w && stored.height === h
            ? stored
            : { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) },
        putImageData: (img: { width: number; height: number; data: Uint8ClampedArray }) => {
          stored = img;
        },
      };
      return {
        get width() { return cw; },
        set width(v: number) { cw = v; },
        get height() { return ch; },
        set height(v: number) { ch = v; },
        getContext: () => ctx,
        get pixels() { return stored.data; },
      };
    };

    const prevDoc = (globalThis as { document?: unknown }).document;
    const prevImg = (globalThis as { ImageData?: unknown }).ImageData;
    (globalThis as { document?: unknown }).document = {
      createElement: () => makePixelMockCanvas(),
    };
    (globalThis as { ImageData?: unknown }).ImageData = class MockImageData {
      width: number;
      height: number;
      data: Uint8ClampedArray;
      constructor(w: number, h: number) {
        this.width = w;
        this.height = h;
        this.data = new Uint8ClampedArray(w * h * 4);
      }
    };

    try {
      for (const variant of ['dressed', 'coursed'] as const) {
        const maps = bakeCarianTheatreLimestone(
          {
            seed: 341,
            size: 64,
            aniso: 4,
            patternDensity: 1.0,
            contrast: 1.0,
            colorVariation: 1.0,
            surfaceDetail: 1.0,
            weathering: 1.0,
          },
          variant
        );
        expect(maps.map.colorSpace).toBe(THREE.SRGBColorSpace);
        expect(maps.roughnessMap.colorSpace).toBe(THREE.NoColorSpace);
        expect(maps.normalMap.colorSpace).toBe(THREE.NoColorSpace);

        const rData = (maps.roughnessMap.image as { pixels: Uint8ClampedArray }).pixels;
        let rSum = 0;
        const n = rData.length / 4;
        for (let i = 0; i < rData.length; i += 4) rSum += rData[i] / 255;
        const meanRoughness = rSum / n;
        expect(meanRoughness).toBeGreaterThanOrEqual(0.75);
        expect(meanRoughness).toBeLessThanOrEqual(0.96);

        // Verify valid OpenGL normal map (positive Z dominance)
        const nData = (maps.normalMap.image as { pixels: Uint8ClampedArray }).pixels;
        let zSum = 0;
        for (let i = 0; i < nData.length; i += 4) zSum += nData[i + 2] / 255;
        expect(zSum / n).toBeGreaterThan(0.8);

        maps.map.dispose();
        maps.roughnessMap.dispose();
        maps.normalMap.dispose();
      }
    } finally {
      (globalThis as { document?: unknown }).document = prevDoc;
      (globalThis as { ImageData?: unknown }).ImageData = prevImg;
    }
  });

  it('places the Theatre decal on the east-facing exterior skene wall (R4) and clears cavea/stage of trees, clutter, and ledges (R5)', () => {
    // R4: Theatre decal on exterior face (z_local = -13.96, facing East-NE away from cavea)
    const decals = buildProductionLandmarkDecals();
    const theatreDecal = decals.find((d) => d.id === 'ch05-theatre')!;
    expect(theatreDecal).toBeDefined();
    expect(theatreDecal.rot[1]).toBeCloseTo(-Math.PI * 0.25 + Math.PI, 4);
    expect(theatreDecal.surfaceLabel.toLowerCase()).toContain('exterior');
    // Exterior skene face lies strictly north-east of the orchestra center (201, 150)
    expect(theatreDecal.pos[0]).toBeGreaterThan(205);
    expect(theatreDecal.pos[2]).toBeLessThan(145);

    // R5: Exact rotated SDF is negative inside cavea/orchestra/skene and clears trees, scrubs, boulders & rock ledges
    expect(signedDistanceToTheatre(201, 150)).toBeLessThan(-10);
    // Upper SW cavea edge (previously clipped by undersized AABB!)
    expect(signedDistanceToTheatre(178, 174)).toBeLessThan(0);

    const trees = getSeededTreePlacements(DEFAULT_PROCEDURAL_RULES);
    for (const t of trees) {
      expect(
        signedDistanceToTheatre(t.x, t.z),
        `Tree at (${t.x.toFixed(1)}, ${t.z.toFixed(1)}) intrudes on theatre clearance`
      ).toBeGreaterThanOrEqual(4.5);
    }

    const clutter = getSeededGroundClutter(DEFAULT_PROCEDURAL_RULES);
    for (const c of clutter) {
      const minD = c.kind === 'boulder' ? 2.8 : 2.2;
      expect(
        signedDistanceToTheatre(c.x, c.z),
        `${c.kind} at (${c.x.toFixed(1)}, ${c.z.toFixed(1)}) intrudes on theatre`
      ).toBeGreaterThanOrEqual(minD);
    }

    const terrain = buildPeninsulaTerrainGeometry(112, 132);
    const { geometry, colliders } = buildRockLedges(terrain);
    try {
      for (const col of colliders) {
        expect(
          signedDistanceToTheatre(col.cx, col.cz),
          `Rock ledge ${col.id} at (${col.cx.toFixed(1)}, ${col.cz.toFixed(1)}) intrudes on theatre`
        ).toBeGreaterThanOrEqual(5.0);
      }
    } finally {
      terrain.dispose();
      geometry.dispose();
    }
  });
});
