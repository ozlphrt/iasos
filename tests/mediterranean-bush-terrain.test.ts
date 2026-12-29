import { describe, expect, it } from 'vitest';
import {
  evalMaquisThicketField,
  GLSL_MEDITERRANEAN_BUSH,
  isInsideBushExclusion,
} from '../src/world/mediterraneanBushTexture.ts';
import { civicLocalToWorld } from '../src/world/civicTransform.ts';
import {
  createFractalOliveTreeGeometries,
  createMaquisBushGeometry,
} from '../src/world/fractalTrees.ts';
import { useIasosStore } from '../src/state/useIasosStore.ts';
import { bakeRomanTegulaImbrexRoof } from '../src/world/multilayerTextures.ts';

describe('Organic fractal Mediterranean maquis terrain, olive trees, 3D bushes & tooltip UX', () => {
  it('produces deterministic, bounded [0,1] samples with organic non-uniform clearings and thickets', () => {
    let bareHits = 0;
    let thicketHits = 0;
    for (let iz = 0; iz < 16; iz++) {
      for (let ix = 0; ix < 16; ix++) {
        const wx = 190 + ix * 9.3;
        const wz = 220 + iz * 11.7;
        const a = evalMaquisThicketField(wx, wz, 24, 0.10, -0.8, 0.5, 1500);
        const b = evalMaquisThicketField(wx, wz, 24, 0.10, -0.8, 0.5, 1500);
        expect(a).toEqual(b);
        expect(a.bushMask).toBeGreaterThanOrEqual(0);
        expect(a.bushMask).toBeLessThanOrEqual(1);
        expect(a.lobeInterior).toBeGreaterThanOrEqual(0);
        expect(a.lobeInterior).toBeLessThanOrEqual(1);
        expect(a.speciesId).toBeGreaterThanOrEqual(0);
        expect(a.speciesId).toBeLessThanOrEqual(1);
        expect(a.shadowMask).toBeGreaterThanOrEqual(0.55);
        expect(a.shadowMask).toBeLessThanOrEqual(1);
        if (a.bushMask < 0.15) bareHits++;
        if (a.bushMask > 0.70) thicketHits++;
      }
    }
    expect(bareHits).toBeGreaterThan(20);
    expect(thicketHits).toBeGreaterThan(20);
  });

  it('suppresses maquis strictly inside monuments and allows them on open hillsides', () => {
    const agoraCenter = civicLocalToWorld(18, -26);
    const boulCenter = civicLocalToWorld(0, 37.5);
    expect(isInsideBushExclusion(agoraCenter.x, agoraCenter.z)).toBe(true);
    expect(isInsideBushExclusion(boulCenter.x, boulCenter.z)).toBe(true);
    expect(isInsideBushExclusion(201, 150)).toBe(true);
    expect(isInsideBushExclusion(207, 520)).toBe(true);
    expect(isInsideBushExclusion(265, 290)).toBe(false);
    expect(isInsideBushExclusion(125, 310)).toBe(false);

    const inAgora = evalMaquisThicketField(agoraCenter.x, agoraCenter.z, 4.5, 0.01, -0.8, 0.5, 1500);
    expect(inAgora.bushMask).toBe(0);
    expect(inAgora.shadowMask).toBe(1);
  });

  it('exports GLSL_MEDITERRANEAN_BUSH with live sun shadow uniform and zero cellular dot helpers', () => {
    for (const token of [
      'mbExclusionMask',
      'mbSampleFieldRaw',
      'mbEvaluateField',
      'mbFolCol',
      'uEnhSunDir',
    ]) {
      expect(GLSL_MEDITERRANEAN_BUSH).toContain(token);
    }
    expect(GLSL_MEDITERRANEAN_BUSH).not.toContain('mbEvalLayer');
  });

  it('builds watertight olive trees and volumetric 3D maquis bushes with grounded AO vertex colors', () => {
    const olive = createFractalOliveTreeGeometries(101);
    const tTris = (olive.trunkGeo.index?.count ?? 0) / 3;
    const cTris = (olive.canopyGeo.index?.count ?? 0) / 3;
    expect(tTris + cTris).toBeGreaterThan(200);
    expect(tTris + cTris).toBeLessThan(2600);
    expect(olive.canopyGeo.attributes.color).toBeDefined();
    expect(olive.canopyGeo.attributes.normal).toBeDefined();
    expect(olive.trunkGeo.boundingSphere?.radius).toBeGreaterThan(1.5);

    const colAttr = olive.canopyGeo.attributes.color;
    let maxCol = 0;
    for (let i = 0; i < colAttr.count; i++) {
      maxCol = Math.max(maxCol, colAttr.getX(i), colAttr.getY(i), colAttr.getZ(i));
    }
    expect(maxCol).toBeLessThanOrEqual(0.95); // grounded, non-glowing crown AO

    const bush = createMaquisBushGeometry(303);
    const bTris = (bush.index?.count ?? 0) / 3;
    expect(bTris).toBeGreaterThan(40);
    expect(bTris).toBeLessThan(450);
    expect(bush.attributes.color).toBeDefined();
    olive.trunkGeo.dispose();
    olive.canopyGeo.dispose();
    bush.dispose();
  });

  it('enforces the 2-step building tooltip -> Field Guide -> dismiss UX flow', () => {
    const store = useIasosStore.getState();
    store.selectFeature(null);
    store.clearFeatureTooltip(null);

    store.showFeatureTooltip('mosaics-house', 320, 240);
    expect(useIasosStore.getState().tooltipFeature).toEqual({
      id: 'mosaics-house',
      x: 320,
      y: 240,
    });
    expect(useIasosStore.getState().selectedFeatureId).toBeNull();

    store.selectFeature('mosaics-house');
    expect(useIasosStore.getState().selectedFeatureId).toBe('mosaics-house');
    expect(useIasosStore.getState().tooltipFeature).toBeNull();

    store.selectFeature(null);
    expect(useIasosStore.getState().selectedFeatureId).toBeNull();
    expect(useIasosStore.getState().tooltipFeature).toBeNull();
  });

  it('bakes matte, varied ancient Roman tegula/imbrex terracotta PBR maps', () => {
    const buffers = new WeakMap<object, Uint8ClampedArray>();
    const makeCanvas = () => {
      const c = {
        width: 128,
        height: 128,
        getContext: () => ({
          createImageData: (w: number, h: number) => ({
            width: w,
            height: h,
            data: new Uint8ClampedArray(w * h * 4),
          }),
          putImageData: (img: { data: Uint8ClampedArray }) => {
            buffers.set(c, img.data);
          },
          getImageData: (_x: number, _y: number, w: number, h: number) => ({
            width: w,
            height: h,
            data: buffers.get(c) ?? new Uint8ClampedArray(w * h * 4),
          }),
        }),
      };
      return c;
    };
    const prevDoc = (globalThis as { document?: unknown }).document;
    (globalThis as { document?: unknown }).document = {
      createElement: (tag: string) => (tag === 'canvas' ? makeCanvas() : {}),
    };
    try {
      const kit = bakeRomanTegulaImbrexRoof({
        seed: 707,
        size: 128,
        aniso: 4,
        patternDensity: 1.0,
        contrast: 1.0,
        colorVariation: 1.0,
        surfaceDetail: 1.0,
        weathering: 1.0,
      });
      const alb = buffers.get(kit.map.image as object)!;
      const rgh = buffers.get(kit.roughnessMap.image as object)!;
      expect(alb).toBeDefined();
      expect(rgh).toBeDefined();
      let minR = 255;
      let maxR = 0;
      let minRough = 255;
      let maxRough = 0;
      for (let i = 0; i < alb.length; i += 4) {
        minR = Math.min(minR, alb[i]);
        maxR = Math.max(maxR, alb[i]);
        minRough = Math.min(minRough, rgh[i]);
        maxRough = Math.max(maxRough, rgh[i]);
      }
      expect(maxR - minR).toBeGreaterThan(35);
      expect(minRough).toBeGreaterThanOrEqual(194);
      expect(maxRough).toBeLessThanOrEqual(248);
      kit.map.dispose();
      kit.roughnessMap.dispose();
      kit.normalMap.dispose();
    } finally {
      (globalThis as { document?: unknown }).document = prevDoc;
    }
  });
});
