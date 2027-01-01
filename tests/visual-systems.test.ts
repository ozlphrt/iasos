import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createSeededRandom } from '../src/world/coordinates.ts';
import { buildProductionLandmarkDecals } from '../src/world/ArchitecturalLandmarkDecals.tsx';
import { buildDecalTexture } from '../src/world/LabelDecalMockupPreview.tsx';
import {
  emitBrazierFlare,
  emitFootstepDust,
  emitLandingSettle,
  emitWaveSprayBurst,
  emitWindGust,
  TransientParticlePool,
} from '../src/world/particlePool.ts';
import {
  computeClusterThresholdStagger,
  filterVisibleTiles,
  groupInstancesIntoSpatialTiles,
  resolveClusterLodWithHysteresis,
} from '../src/world/vegetationTiles.ts';
import {
  createCypressLodGeometries,
  createFractalCypressGeometry,
  createFractalOliveTreeGeometries,
  createOliveLodGeometries,
} from '../src/world/fractalTrees.ts';
import { twoScaleNoise2D } from '../src/world/seededNoise.ts';
import {
  createAshlarKit,
  createMarblePavingKit,
  createMaterialKit,
  createTerracottaKit,
  DEFAULT_TEXTURE_PARAMS,
  getBakedTextureCacheKey,
  getBakedTextureRebuildCount,
  getOrBakeStaticProceduralSet,
  normalizeTextureParams,
} from '../src/world/proceduralMaterials.ts';
import { computeSunScreenFade } from '../src/world/godRaysMath.ts';
import {
  computeScaledBevel,
  createBeveledBoxGeometry,
  createRomanFishingBoatGeometry,
  createRomanShipHullGeometry,
} from '../src/world/architecturalGeometries.ts';
import {
  bakeCarianAshlarLimestone,
  bakeDomesticLimePlaster,
  bakeFiredTerracottaClay,
  bakeProconnesosMarblePaving,
  bakeRomanTegulaImbrexRoof,
} from '../src/world/multilayerTextures.ts';
import { MOORED_SHIPS, SAILING_SHIP_ROUTES } from '../src/world/FortificationsAndHarbours.tsx';
import { BOAT_DOCK_POINTS } from '../src/navigation/CameraRig.tsx';
import { sampleTerrainHeight, sampleWalkFloorHeight } from '../src/world/terrain.ts';
import { resolveWalkPositionFromCamera } from '../src/navigation/collisionEngine.ts';
import { WAYPOINTS } from '../src/data/siteData.ts';
import {
  atmoFogFarColor,
  atmoFogSunColor,
  atmoSunDir,
  buildAtmoFogFragmentChunk,
  computeEffectiveAtmoDensity,
  syncAtmospherePreset,
} from '../src/world/atmosphericFog.ts';
import {
  DEFAULT_PROCEDURAL_RULES,
  getProceduralCacheStats,
  getSeededGroundClutter,
  getSeededHousePlacements,
  getSeededTreePlacements,
} from '../src/world/cityBlockouts.ts';

describe('Visual engineering systems (particles, tiles, rules, noise, textures, god rays)', () => {
  it('TransientParticlePool strictly caps active count, reuses slots, and expires cleanly to 0', () => {
    const cap = 16;
    const pool = new TransientParticlePool(cap);
    const rand = createSeededRandom(42);

    // Emit well beyond capacity using all event emitters
    for (let i = 0; i < 12; i++) {
      emitFootstepDust(pool, i, 4.5, 0, 1, 0, i % 2 === 0, rand);
      expect(pool.activeCount).toBeLessThanOrEqual(cap);
      emitWaveSprayBurst(pool, -78, 0, 110, 1, 0, rand);
      expect(pool.activeCount).toBeLessThanOrEqual(cap);
    }
    expect(pool.totalReused).toBeGreaterThan(0);
    expect(pool.everAllocatedSlots).toBeLessThanOrEqual(cap);

    // Advance past longest possible lifetime; pool compacts cleanly to 0 active particles
    for (let step = 0; step < 30; step++) pool.step(0.15);
    expect(pool.activeCount).toBe(0);

    // Emit fresh cycle: slots are reused without growing capacity
    const beforeReused = pool.totalReused;
    const emberPool = new TransientParticlePool(8);
    emitBrazierFlare(emberPool, pool, 10, 5, -20, rand);
    emitWindGust(pool, 0, 4.5, 0, true, rand);
    emitLandingSettle(pool, 0, 4.5, 0, rand);
    expect(pool.totalReused).toBeGreaterThan(beforeReused);
    expect(pool.activeCount).toBeLessThanOrEqual(cap);
    expect(emberPool.activeCount).toBeLessThanOrEqual(8);

    for (let step = 0; step < 40; step++) {
      pool.step(0.15);
      emberPool.step(0.15);
    }
    expect(pool.activeCount).toBe(0);
    expect(emberPool.activeCount).toBe(0);
  });

  it('groups vegetation into spatial tiles and culls tiles outside camera frustum', () => {
    const items = [
      { x: 10, y: 5, z: 10 },
      { x: 25, y: 5, z: 15 },
      { x: -320, y: 8, z: -280 },
      { x: 420, y: 12, z: 520 },
    ];
    const tiles = groupInstancesIntoSpatialTiles(items, 140, 8, 10);
    expect(tiles.length).toBe(3);

    const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.5, 200);
    cam.position.set(15, 10, 60);
    cam.lookAt(15, 5, 10);
    cam.updateMatrixWorld();
    cam.updateProjectionMatrix();

    const mat = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    const frustum = new THREE.Frustum().setFromProjectionMatrix(mat);
    const visible = filterVisibleTiles(tiles, frustum);
    expect(visible.length).toBe(1);
    expect(visible[0].items.length).toBe(2);
  });

  it('caches procedural rules deterministically and rebuilds only when parameters change', () => {
    const rulesA = { ...DEFAULT_PROCEDURAL_RULES, seed: 1777, houseSpacingM: 14.0 };
    const before = getProceduralCacheStats();
    const h1 = getSeededHousePlacements(rulesA);
    const t1 = getSeededTreePlacements(rulesA);
    const c1 = getSeededGroundClutter(rulesA);
    const afterFirst = getProceduralCacheStats();
    expect(afterFirst.houseRebuilds).toBe(before.houseRebuilds + 1);
    expect(afterFirst.treeRebuilds).toBe(before.treeRebuilds + 1);
    expect(afterFirst.clutterRebuilds).toBe(before.clutterRebuilds + 1);

    // Repeating with identical rules must hit cache with zero rebuilds
    expect(getSeededHousePlacements(rulesA)).toBe(h1);
    expect(getSeededTreePlacements(rulesA)).toBe(t1);
    expect(getSeededGroundClutter(rulesA)).toBe(c1);
    expect(getProceduralCacheStats()).toEqual(afterFirst);

    // Changing spacing / density triggers deterministic rebuild
    const rulesB = { ...rulesA, houseSpacingM: 16.5, vegetationDensity: 0.7 };
    const h2 = getSeededHousePlacements(rulesB);
    const t2 = getSeededTreePlacements(rulesB);
    const afterSecond = getProceduralCacheStats();
    expect(afterSecond.houseRebuilds).toBe(afterFirst.houseRebuilds + 1);
    expect(afterSecond.treeRebuilds).toBe(afterFirst.treeRebuilds + 1);
    expect(h2.length).not.toBe(h1.length);
    expect(t2.length).toBeLessThan(t1.length);
  });

  it('twoScaleNoise2D is deterministic, bounded [0,1], and varies by seed', () => {
    const a1 = twoScaleNoise2D(42.5, -18.2, 1500);
    const a2 = twoScaleNoise2D(42.5, -18.2, 1500);
    const b = twoScaleNoise2D(42.5, -18.2, 2026);
    expect(a1).toBe(a2);
    expect(a1).toBeGreaterThanOrEqual(0);
    expect(a1).toBeLessThanOrEqual(1);
    expect(b).toBeGreaterThanOrEqual(0);
    expect(b).toBeLessThanOrEqual(1);
    expect(a1).not.toBe(b);
  });

  it('bakes static procedural texture data once per cache key without regenerating', () => {
    const p1 = { ...DEFAULT_TEXTURE_PARAMS, patternScale: 1.0, variation: 1.0, seed: 1500 };
    const p2 = { ...DEFAULT_TEXTURE_PARAMS, patternScale: 1.25, variation: 0.8, seed: 1500 };
    expect(getBakedTextureCacheKey(p1)).not.toBe(getBakedTextureCacheKey(p2));

    // All 7 parameters affect normalization bounds and cache keys
    expect(getBakedTextureCacheKey({ ...p1, patternDensity: 1.4 })).not.toBe(getBakedTextureCacheKey(p1));
    expect(getBakedTextureCacheKey({ ...p1, contrast: 1.3 })).not.toBe(getBakedTextureCacheKey(p1));
    expect(getBakedTextureCacheKey({ ...p1, surfaceDetail: 1.5 })).not.toBe(getBakedTextureCacheKey(p1));
    expect(getBakedTextureCacheKey({ ...p1, weathering: 0.4 })).not.toBe(getBakedTextureCacheKey(p1));
    const clamped = normalizeTextureParams({
      patternScale: 99,
      patternDensity: 0.1,
      contrast: 9,
      variation: -2,
      surfaceDetail: 9,
      weathering: 9,
      seed: 1500.6,
    });
    expect(clamped.patternScale).toBe(4.8);
    expect(clamped.patternDensity).toBe(0.5);
    expect(clamped.contrast).toBe(4.8);
    expect(clamped.variation).toBe(0.0);
    expect(clamped.surfaceDetail).toBe(5.4);
    expect(clamped.weathering).toBe(4.8);
    expect(clamped.seed).toBe(1501);

    const startCount = getBakedTextureRebuildCount();
    const v1 = getOrBakeStaticProceduralSet('unit-test-ns', p1, (p) => ({ k: `${p.seed}:${p.patternScale}` }));
    const v2 = getOrBakeStaticProceduralSet('unit-test-ns', p1, (p) => ({ k: `${p.seed}:${p.patternScale}` }));
    expect(v1).toBe(v2);
    expect(getBakedTextureRebuildCount()).toBe(startCount + 1);

    getOrBakeStaticProceduralSet('unit-test-ns', p2, (p) => ({ k: `${p.seed}:${p.patternScale}` }));
    expect(getBakedTextureRebuildCount()).toBe(startCount + 2);
  });

  it('computeSunScreenFade returns 1 centered, partial near edge, and 0 behind/off-frame', () => {
    const sunDir = { x: 0, y: 0, z: -1 };
    expect(computeSunScreenFade({ x: 0, y: 0, z: -1 }, sunDir, 0, 0, 0.5)).toBeCloseTo(1, 5);
    const edge = computeSunScreenFade({ x: 0, y: 0, z: -1 }, sunDir, 0.95, 0.1, 0.5);
    expect(edge).toBeGreaterThan(0);
    expect(edge).toBeLessThan(1);
    expect(computeSunScreenFade({ x: 0, y: 0, z: -1 }, sunDir, 1.3, 0, 0.5)).toBe(0);
    expect(computeSunScreenFade({ x: 0, y: 0, z: 1 }, sunDir, 0, 0, 0.5)).toBe(0);
    expect(computeSunScreenFade({ x: 0, y: 0, z: -1 }, sunDir, 0, 0, 1.2)).toBe(0);
  });

  it('scales 3-axis bevel widths per object while preserving exact outer bounding dimensions', () => {
    const cases: Array<[number, number, number]> = [
      [0.3, 0.2, 0.3],
      [4.83, 3.0, 5.6],
      [18.5, 0.9, 13.0],
    ];
    for (const [w, h, d] of cases) {
      const b = computeScaledBevel(w, h, d);
      const minDim = Math.min(w, h, d);
      expect(b).toBeGreaterThanOrEqual(0.012);
      expect(b).toBeLessThanOrEqual(0.095);
      expect(b).toBeLessThanOrEqual(minDim * 0.2 + 1e-9);

      const geo = createBeveledBoxGeometry(w, h, d);
      geo.computeBoundingBox();
      const box = geo.boundingBox!;
      expect(box.max.x - box.min.x).toBeCloseTo(w, 4);
      expect(box.max.y - box.min.y).toBeCloseTo(h, 4);
      expect(box.max.z - box.min.z).toBeCloseTo(d, 4);

      // Confirm beveled edge normals exist across all 3 axes (not purely axis-aligned cube normals)
      const nrm = geo.attributes.normal as THREE.BufferAttribute;
      let bevelXY = false;
      let bevelXZ = false;
      let bevelYZ = false;
      for (let i = 0; i < nrm.count; i++) {
        const ax = Math.abs(nrm.getX(i));
        const ay = Math.abs(nrm.getY(i));
        const az = Math.abs(nrm.getZ(i));
        if (ax > 0.2 && ay > 0.2) bevelXY = true;
        if (ax > 0.2 && az > 0.2) bevelXZ = true;
        if (ay > 0.2 && az > 0.2) bevelYZ = true;
      }
      expect(bevelXY && bevelXZ && bevelYZ).toBe(true);
      geo.dispose();
    }
  });

  it('builds physically differentiated PBR materials with correct color spaces and quality-tier sizing', () => {
    const makeMockCanvas = () => {
      let cw = 128;
      let ch = 128;
      const noop = () => {};
      const grad = { addColorStop: noop };
      const ctx = {
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        font: '',
        textAlign: 'left',
        textBaseline: 'alphabetic',
        globalAlpha: 1,
        fillRect: noop,
        strokeRect: noop,
        clearRect: noop,
        beginPath: noop,
        closePath: noop,
        moveTo: noop,
        lineTo: noop,
        quadraticCurveTo: noop,
        bezierCurveTo: noop,
        arc: noop,
        ellipse: noop,
        fill: noop,
        stroke: noop,
        save: noop,
        restore: noop,
        translate: noop,
        rotate: noop,
        scale: noop,
        fillText: noop,
        createLinearGradient: () => grad,
        createRadialGradient: () => grad,
        createImageData: (w: number, h: number) => ({
          width: w,
          height: h,
          data: new Uint8ClampedArray(w * h * 4),
        }),
        getImageData: (_x: number, _y: number, w: number, h: number) => ({
          width: w,
          height: h,
          data: new Uint8ClampedArray(w * h * 4),
        }),
        putImageData: noop,
      };
      return {
        get width() { return cw; },
        set width(v: number) { cw = v; },
        get height() { return ch; },
        set height(v: number) { ch = v; },
        getContext: () => ctx,
      };
    };

    const prevDoc = (globalThis as { document?: unknown }).document;
    const prevImgData = (globalThis as { ImageData?: unknown }).ImageData;
    const prevLoad = THREE.TextureLoader.prototype.load;
    (globalThis as { document?: unknown }).document = {
      createElement: (tag: string) => (tag === 'canvas' ? makeMockCanvas() : {}),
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
    THREE.TextureLoader.prototype.load = () => new THREE.Texture();

    try {
      const kitLow = createMaterialKit({ patternScale: 1, variation: 1, seed: 1500 }, 'low');
      const kitHigh = createMaterialKit({ patternScale: 1, variation: 1, seed: 1500 }, 'high');

      // Physical metal vs dielectric separation
      expect(kitHigh.bronzeHardware.metalness).toBeGreaterThanOrEqual(0.8);
      expect(kitHigh.bronzeHardware.metalnessMap).toBeTruthy();
      expect(kitHigh.bronzeHardware.normalMap).toBeTruthy();
      expect(kitHigh.bronzeHardware.roughnessMap).toBeTruthy();
      expect(kitHigh.bronzeGrille.metalnessMap).toBeTruthy();
      for (const mat of [
        kitHigh.limestoneWall,
        kitHigh.theatreCurvedWall,
        kitHigh.agoraMarblePaving,
        kitHigh.agoraMarbleColumn,
        kitHigh.timberDark,
        kitHigh.linenCanopy,
        kitHigh.houseRoof,
        kitHigh.fracturedRock,
        kitHigh.masonryLimestone,
      ]) {
        expect(mat.metalness).toBe(0);
      }
      expect(kitHigh.theatreCurvedWall.map).toBeTruthy();
      expect(kitHigh.theatreCurvedWall.roughnessMap).toBeTruthy();
      expect(kitHigh.theatreCurvedWall.map!.colorSpace).toBe(THREE.SRGBColorSpace);
      expect(kitHigh.theatreCurvedWall.roughnessMap!.colorSpace).toBe(THREE.NoColorSpace);

      // R6: Warm sunlit Carian limestone gate masonry stone (no near-black corner quoins)
      expect(kitHigh.gateMasonryStone).toBeTruthy();
      expect(kitHigh.gateMasonryStone.vertexColors).toBe(true);
      expect(kitHigh.gateMasonryStone.metalness).toBe(0);
      const gmCol = kitHigh.gateMasonryStone.color;
      const gmLuma = 0.2126 * gmCol.r + 0.7152 * gmCol.g + 0.0722 * gmCol.b;
      expect(gmLuma).toBeGreaterThan(0.7);

      // R7: Fine cm-scale stone tesserae Agora central mosaic resolution
      expect((kitHigh.agoraCenterEmblema.map!.image as { width: number }).width).toBe(2048);
      expect((kitLow.agoraCenterEmblema.map!.image as { width: number }).width).toBe(1024);

      // R8: Zero night-glow emissive on mid/far foliage LOD materials
      for (const fMat of [
        kitHigh.foliageOliveMid,
        kitHigh.foliageCypressMid,
        kitHigh.foliageHillCrown,
        kitHigh.foliageDistantCrown,
      ]) {
        expect(fMat.emissiveIntensity).toBe(0);
      }

      // Distinct coordinated maps on procedural assets (no more Plaster007 sharing!)
      expect(kitHigh.fracturedRock.map).not.toBe(kitHigh.housePlaster.map);
      expect(kitHigh.masonryLimestone.map).not.toBe(kitHigh.housePlaster.map);
      expect(kitHigh.houseRoof.map).not.toBe(kitHigh.housePlaster.map);
      expect(kitHigh.fracturedRock.map).not.toBe(kitHigh.masonryLimestone.map);

      // Coordinated normal + roughness maps on hero materials
      for (const mat of [
        kitHigh.linenCanopy,
        kitHigh.agoraMarbleColumn,
        kitHigh.bronzeHardware,
        kitHigh.romanGlass,
        kitHigh.opusSectileVestibule,
        kitHigh.mosaicFloor,
      ]) {
        expect(mat.normalMap).toBeTruthy();
        expect(mat.roughnessMap).toBeTruthy();
      }
      expect(kitHigh.linenCanopy).toBeInstanceOf(THREE.MeshPhysicalMaterial);
      expect(kitHigh.linenCanopy.sheen).toBeGreaterThan(0.3);

      // Strict color-space handling
      expect(kitHigh.agoraMarblePaving.map!.colorSpace).toBe(THREE.SRGBColorSpace);
      expect(kitHigh.bronzeHardware.map!.colorSpace).toBe(THREE.SRGBColorSpace);
      expect(kitHigh.linenCanopy.map!.colorSpace).toBe(THREE.SRGBColorSpace);
      expect(kitHigh.houseRoof.map!.colorSpace).toBe(THREE.SRGBColorSpace);
      expect(kitHigh.bronzeHardware.metalnessMap!.colorSpace).toBe(THREE.NoColorSpace);
      expect(kitHigh.bronzeHardware.roughnessMap!.colorSpace).toBe(THREE.NoColorSpace);
      expect(kitHigh.bronzeHardware.normalMap!.colorSpace).toBe(THREE.NoColorSpace);
      expect(kitHigh.linenCanopy.roughnessMap!.colorSpace).toBe(THREE.NoColorSpace);
      expect(kitHigh.agoraMarbleColumn.roughnessMap!.colorSpace).toBe(THREE.NoColorSpace);

      // Quality-tier procedural texture sizing
      const lowImg = kitLow.timberDark.map!.image as { width: number };
      const highImg = kitHigh.timberDark.map!.image as { width: number };
      expect(lowImg.width).toBeLessThanOrEqual(256);
      expect(highImg.width).toBe(512);

      kitLow.dispose();
      kitHigh.dispose();
    } finally {
      (globalThis as { document?: unknown }).document = prevDoc;
      (globalThis as { ImageData?: unknown }).ImageData = prevImgData;
      THREE.TextureLoader.prototype.load = prevLoad;
    }
  });

  it('multilayer procedural generators produce varied coordinated maps with zero dark baked shadows in terracotta', () => {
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

    const statsOf = (tex: THREE.CanvasTexture) => {
      const data = (tex.image as { pixels: Uint8ClampedArray }).pixels;
      let min = 255;
      let max = 0;
      let sum = 0;
      let lumSum = 0;
      const n = data.length / 4;
      for (let i = 0; i < data.length; i += 4) {
        const lum = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
        if (lum < min) min = lum;
        if (lum > max) max = lum;
        sum += data[i];
        lumSum += lum;
      }
      return { min, max, meanR: sum / n, meanLum: lumSum / n, span: max - min };
    };

    const prevDoc = (globalThis as { document?: unknown }).document;
    const prevImgData = (globalThis as { ImageData?: unknown }).ImageData;
    (globalThis as { document?: unknown }).document = {
      createElement: (tag: string) => (tag === 'canvas' ? makePixelMockCanvas() : {}),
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
      const paving = createMarblePavingKit(404, 128);
      const ashlar = createAshlarKit(101, '#c9bda7', '#9b8f7c', 6, 128);
      const terra = createTerracottaKit(707, 4, 2, 128);
      const terraB = createTerracottaKit(999, 4, 2, 128);

      // Coordinated color spaces
      for (const set of [paving, ashlar, terra]) {
        expect(set.map.colorSpace).toBe(THREE.SRGBColorSpace);
        expect(set.roughnessMap.colorSpace).toBe(THREE.NoColorSpace);
        expect(set.normalMap.colorSpace).toBe(THREE.NoColorSpace);
        expect(statsOf(set.map).span).toBeGreaterThan(8);
        expect(statsOf(set.roughnessMap).span).toBeGreaterThan(8);
        expect(statsOf(set.normalMap).span).toBeGreaterThan(4);
      }

      // Deterministic seed sensitivity
      expect(statsOf(terra.map).meanR).not.toBe(statsOf(terraB.map).meanR);

      // Zero dark painted overlap shadow stripes in terracotta albedo (no near-black pixels)
      const terraStats = statsOf(terra.map);
      expect(terraStats.min).toBeGreaterThan(55);
      expect(terraStats.meanLum).toBeGreaterThan(100);

      // Clean disposal
      [paving, ashlar, terra, terraB].forEach((s) => {
        s.map.dispose();
        s.roughnessMap.dispose();
        s.normalMap.dispose();
      });
    } finally {
      (globalThis as { document?: unknown }).document = prevDoc;
      (globalThis as { ImageData?: unknown }).ImageData = prevImgData;
    }
  });

  it('soft-saturated weathering stays physically bounded even at maximum slider settings', () => {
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

    const lumStats = (tex: THREE.CanvasTexture) => {
      const data = (tex.image as { pixels: Uint8ClampedArray }).pixels;
      let min = 255;
      let max = 0;
      let sum = 0;
      for (let i = 0; i < data.length; i += 4) {
        const lum = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
        if (lum < min) min = lum;
        if (lum > max) max = lum;
        sum += lum;
      }
      return { min, max, mean: sum / (data.length / 4), span: max - min };
    };

    const prevDoc = (globalThis as { document?: unknown }).document;
    const prevImgData = (globalThis as { ImageData?: unknown }).ImageData;
    (globalThis as { document?: unknown }).document = {
      createElement: (tag: string) => (tag === 'canvas' ? makePixelMockCanvas() : {}),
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
      const defOpts = {
        seed: 1500,
        size: 64,
        aniso: 4,
        patternDensity: 2.25,
        contrast: 2.7,
        colorVariation: 2.35,
        surfaceDetail: 4.5,
        weathering: 1.9,
      };
      const maxOpts = {
        ...defOpts,
        contrast: 4.8,
        colorVariation: 4.5,
        surfaceDetail: 5.4,
        weathering: 4.8,
      };

      const generators = [
        (o: typeof defOpts) => bakeCarianAshlarLimestone(o, '#c9bda7', '#9b8f7c', 6),
        (o: typeof defOpts) => bakeProconnesosMarblePaving(o),
        (o: typeof defOpts) => bakeFiredTerracottaClay(o, true),
        (o: typeof defOpts) => bakeDomesticLimePlaster(o, '#e4d8c0'),
        (o: typeof defOpts) => bakeRomanTegulaImbrexRoof(o),
      ];

      for (const gen of generators) {
        const a = gen(defOpts);
        const b = gen(maxOpts);
        const sDef = lumStats(a.map);
        const sMax = lumStats(b.map);
        expect(sDef.min).toBeGreaterThan(45);
        expect(sMax.min).toBeGreaterThan(45);
        expect(sDef.span).toBeGreaterThan(6);
        expect(sMax.span).toBeGreaterThan(6);
        expect(Math.abs(sMax.mean - sDef.mean)).toBeLessThan(28);
        [a, b].forEach((set) => {
          set.map.dispose();
          set.roughnessMap.dispose();
          set.normalMap.dispose();
        });
      }
    } finally {
      (globalThis as { document?: unknown }).document = prevDoc;
      (globalThis as { ImageData?: unknown }).ImageData = prevImgData;
    }
  });

  it('ship hulls are watertight with upward decks, proud freeboard, and deep-water routes', () => {
    const oneraria = createRomanShipHullGeometry();
    const lembos = createRomanFishingBoatGeometry();

    const checkHull = (geo: THREE.BufferGeometry, minFreeboard: number, maxDraft: number) => {
      geo.computeBoundingBox();
      const box = geo.boundingBox!;
      expect(box.max.y).toBeGreaterThan(minFreeboard);
      expect(box.min.y).toBeLessThan(maxDraft);
      const nrm = geo.getAttribute('normal') as THREE.BufferAttribute;
      let upCount = 0;
      for (let i = 0; i < nrm.count; i++) {
        if (nrm.getY(i) > 0.5) upCount++;
      }
      expect(upCount).toBeGreaterThan(8);
    };

    checkHull(oneraria, 1.5, -0.5);
    checkHull(lembos, 0.8, -0.5);
    oneraria.dispose();
    lembos.dispose();

    for (const s of MOORED_SHIPS) {
      expect(sampleTerrainHeight(s.x, s.z), `${s.id} depth`).toBeLessThan(-1.5);
    }

    for (const r of SAILING_SHIP_ROUTES) {
      const curve = new THREE.CatmullRomCurve3(
        r.points.map(([x, z]) => new THREE.Vector3(x, 0, z)),
        true,
        'centripetal'
      );
      for (let i = 0; i < 48; i++) {
        const p = curve.getPointAt(i / 48);
        expect(sampleTerrainHeight(p.x, p.z), `${r.id}@${i}`).toBeLessThan(-1.5);
      }
    }
  });

  it('boat tour starts at Eastern Harbour, sweeps around the bay clear of shore & ships, threads the Western Harbour gate, and docks at the port quay', () => {
    const start = BOAT_DOCK_POINTS[0];
    const end = BOAT_DOCK_POINTS[BOAT_DOCK_POINTS.length - 1];
    expect(start[0]).toBeGreaterThanOrEqual(398);
    expect(start[0]).toBeLessThanOrEqual(425);
    expect(start[1]).toBeGreaterThanOrEqual(0);
    expect(start[1]).toBeLessThanOrEqual(45);
    expect(end[0]).toBeGreaterThanOrEqual(-92);
    expect(end[0]).toBeLessThanOrEqual(-80);
    expect(end[1]).toBeGreaterThanOrEqual(105);
    expect(end[1]).toBeLessThanOrEqual(125);

    const curve = new THREE.CatmullRomCurve3(
      BOAT_DOCK_POINTS.map(([x, z]) => new THREE.Vector3(x, 4.6, z)),
      false,
      'centripetal'
    );
    let passedGate = false;
    for (let i = 0; i <= 120; i++) {
      const p = curve.getPointAt(i / 120);
      expect(sampleTerrainHeight(p.x, p.z), `boat@${i} (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`).toBeLessThan(-1.5);
      for (const s of MOORED_SHIPS) {
        const dist = Math.hypot(p.x - s.x, p.z - s.z);
        expect(dist, `boat@${i} too close to ${s.id} (${dist.toFixed(1)} m)`).toBeGreaterThanOrEqual(14);
      }
      if (Math.abs(p.z - 580) < 16 && p.x >= -15 && p.x <= 21) {
        passedGate = true;
      }
    }
    expect(passedGate).toBe(true);
  });

  it('resolveWalkPositionFromCamera keeps dry position or steps onto nearby quay preserving look heading', () => {
    // Directly over dry Agora courtyard -> stays at exact (34, -18) and preserves yaw/pitch
    const inAgora = resolveWalkPositionFromCamera(
      34,
      -18,
      142,
      -12,
      [],
      sampleWalkFloorHeight,
      WAYPOINTS,
      'roman_150ce'
    );
    expect(inAgora.x).toBeCloseTo(34, 4);
    expect(inAgora.z).toBeCloseTo(-18, 4);
    expect(inAgora.yawDeg).toBe(142);
    expect(inAgora.pitchDeg).toBe(-12);

    // Exiting Boat mode at docked quay location (-84.5, 114) -> steps onto adjacent dry shore (< 25 m)
    const fromDock = resolveWalkPositionFromCamera(
      -84.5,
      114,
      65,
      -5,
      [],
      sampleWalkFloorHeight,
      WAYPOINTS,
      'roman_150ce'
    );
    expect(sampleWalkFloorHeight(fromDock.x, fromDock.z)).toBeGreaterThanOrEqual(0.35);
    expect(Math.hypot(fromDock.x - (-84.5), fromDock.z - 114)).toBeLessThan(25);
    expect(fromDock.yawDeg).toBe(65);
  });

  it('atmospheric aerial perspective saturates cleanly and switches warm sunset vs daylight palettes', () => {
    expect(computeEffectiveAtmoDensity(0)).toBe(0);
    const d1 = computeEffectiveAtmoDensity(1.0);
    const d3 = computeEffectiveAtmoDensity(3.0);
    const d6 = computeEffectiveAtmoDensity(6.0);
    expect(d1).toBeGreaterThan(0.8);
    expect(d1).toBeLessThan(1.2);
    expect(d3).toBeGreaterThan(d1);
    expect(d6).toBeGreaterThan(d3);
    expect(d6).toBeLessThan(1.9);

    syncAtmospherePreset('late_afternoon', 1.0);
    expect(atmoSunDir.value.length()).toBeCloseTo(1, 5);
    const sunsetWarmth = atmoFogSunColor.value.r - atmoFogSunColor.value.b;

    syncAtmospherePreset('daylight', 1.0);
    expect(atmoSunDir.value.length()).toBeCloseTo(1, 5);
    const dayBlue = atmoFogFarColor.value.b - atmoFogFarColor.value.r;
    expect(sunsetWarmth).toBeGreaterThan(0.25);
    expect(dayBlue).toBeGreaterThan(0.05);

    const chunk = buildAtmoFogFragmentChunk('vBoxWPos');
    expect(chunk).toContain('_atHeightFactor');
    expect(chunk).toContain('_atMie');
    expect(chunk).toContain('_atValley');
  });

  it('places the Balık Pazarı decal on the unobstructed east exterior ashlar wall (R3)', () => {
    const decals = buildProductionLandmarkDecals();
    const balik = decals.find((d) => d.id === 'ch01-mausoleum')!;
    expect(balik).toBeDefined();
    expect(balik.pos[0]).toBeCloseTo(-91.75, 2);
    expect(balik.rot[1]).toBeCloseTo(Math.PI / 2, 4);
    expect(balik.surfaceLabel.toLowerCase()).toContain('east exterior');
    expect(decals.length).toBe(12);
  });

  it('maintains symmetric hysteresis and matched LOD0/LOD2 tree silhouettes (R8)', () => {
    // Stagger determinism & bounds
    const sA = computeClusterThresholdStagger(3, -4);
    const sB = computeClusterThresholdStagger(3, -4);
    expect(sA).toBe(sB);
    expect(sA).toBeGreaterThanOrEqual(0.86);
    expect(sA).toBeLessThanOrEqual(1.14);

    // Deadband prevents oscillation around 0 <-> 1 (140 px) and 1 <-> 2 (32 px)
    expect(resolveClusterLodWithHysteresis(130, 0, 140, 32, 1.0, 0.18)).toBe(0);
    expect(resolveClusterLodWithHysteresis(150, 1, 140, 32, 1.0, 0.18)).toBe(1);
    expect(resolveClusterLodWithHysteresis(170, 1, 140, 32, 1.0, 0.18)).toBe(0);
    expect(resolveClusterLodWithHysteresis(28, 1, 140, 32, 1.0, 0.18)).toBe(1);
    expect(resolveClusterLodWithHysteresis(36, 2, 140, 32, 1.0, 0.18)).toBe(2);
    expect(resolveClusterLodWithHysteresis(40, 2, 140, 32, 1.0, 0.18)).toBe(1);

    // Silhouette height parity between LOD0 and LOD2
    const maxY = (geo: THREE.BufferGeometry) => {
      geo.computeBoundingBox();
      return geo.boundingBox!.max.y;
    };
    const olive0 = createFractalOliveTreeGeometries(101);
    const oliveLod = createOliveLodGeometries(101);
    const cy0 = createFractalCypressGeometry(202);
    const cyLod = createCypressLodGeometries(202);
    try {
      const o0H = Math.max(maxY(olive0.trunkGeo), maxY(olive0.canopyGeo));
      const o2H = maxY(oliveLod.farGeos[0]);
      expect(Math.abs(o2H - o0H), `Olive LOD2 maxY=${o2H.toFixed(2)} vs LOD0=${o0H.toFixed(2)}`).toBeLessThanOrEqual(0.65);

      const c0H = Math.max(maxY(cy0.trunkGeo), maxY(cy0.canopyGeo));
      const c2H = maxY(cyLod.farGeos[0]);
      expect(Math.abs(c2H - c0H), `Cypress LOD2 maxY=${c2H.toFixed(2)} vs LOD0=${c0H.toFixed(2)}`).toBeLessThanOrEqual(0.65);
    } finally {
      olive0.trunkGeo.dispose();
      olive0.canopyGeo.dispose();
      oliveLod.dispose();
      cy0.trunkGeo.dispose();
      cy0.canopyGeo.dispose();
      cyLod.dispose();
    }
  });

  it('keeps all 12 production landmark decal canvas aspect ratios within 2% of their 3D plane aspect ratios (R14)', () => {
    const prevDoc = (globalThis as { document?: unknown }).document;
    const canvases: Array<{ width: number; height: number }> = [];
    (globalThis as { document?: unknown }).document = {
      createElement: (tag: string) => {
        if (tag !== 'canvas') return {};
        const rec = {
          width: 0,
          height: 0,
          getContext: () => ({
            save: () => {},
            restore: () => {},
            clearRect: () => {},
            fillRect: () => {},
            strokeRect: () => {},
            fillText: () => {},
            strokeText: () => {},
            beginPath: () => {},
            closePath: () => {},
            moveTo: () => {},
            lineTo: () => {},
            arc: () => {},
            ellipse: () => {},
            clip: () => {},
            fill: () => {},
            stroke: () => {},
            translate: () => {},
            rotate: () => {},
            scale: () => {},
            createLinearGradient: () => ({ addColorStop: () => {} }),
            createRadialGradient: () => ({ addColorStop: () => {} }),
            measureText: (t: string) => ({ width: t.length * 10 }),
            getImageData: (_x: number, _y: number, w: number, h: number) => ({
              width: w,
              height: h,
              data: new Uint8ClampedArray(w * h * 4),
            }),
            putImageData: () => {},
            font: '',
            fillStyle: '',
            strokeStyle: '',
            lineWidth: 1,
            lineJoin: 'round',
            textBaseline: 'middle',
            globalAlpha: 1,
            globalCompositeOperation: 'source-over',
          }),
        };
        canvases.push(rec);
        return rec;
      },
    };
    try {
      const decals = buildProductionLandmarkDecals();
      expect(decals.length).toBe(12);
      const southAgora = decals.find((d) => d.id === 'ch04-south-agora');
      expect(southAgora?.size).toEqual([14.2, 0.94]);

      for (const d of decals) {
        canvases.length = 0;
        const tex = buildDecalTexture('1', d);
        tex.dispose();
        const c = canvases[0];
        expect(c, `${d.id} canvas`).toBeTruthy();
        const canvasAspect = c.width / c.height;
        const planeAspect = d.size[0] / d.size[1];
        const ratio = canvasAspect / planeAspect;
        expect(
          Math.abs(ratio - 1),
          `${d.id}: canvas ${c.width}x${c.height} (${canvasAspect.toFixed(2)}) vs plane ${d.size[0]}x${d.size[1]} (${planeAspect.toFixed(2)})`
        ).toBeLessThanOrEqual(0.02);
      }
    } finally {
      (globalThis as { document?: unknown }).document = prevDoc;
    }
  });
});
