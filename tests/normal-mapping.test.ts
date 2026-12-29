import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  bakeBrazierCoalNormalMap,
  bakeBronzeGrilleNormalMap,
  bakeOliveBarkNormalKit,
  createDetailNormalLibrary,
  DEFAULT_NORMAL_PARAMS,
  GLSL_RNM_NORMAL_BLENDING,
  normalizeNormalParams,
  scharrHeightToNormalBytes,
} from '../src/world/normalMapping.ts';

function makeMockCanvasEnv() {
  const prevDoc = (globalThis as { document?: unknown }).document;
  const prevImg = (globalThis as { ImageData?: unknown }).ImageData;
  (globalThis as { document?: unknown }).document = {
    createElement: () => {
      let cw = 64;
      let ch = 64;
      let stored: { width: number; height: number; data: Uint8ClampedArray } = {
        width: cw,
        height: ch,
        data: new Uint8ClampedArray(cw * ch * 4),
      };
      return {
        get width() { return cw; },
        set width(v: number) { cw = v; },
        get height() { return ch; },
        set height(v: number) { ch = v; },
        getContext: () => ({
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
        }),
        get pixels() { return stored.data; },
      };
    },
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
  return () => {
    (globalThis as { document?: unknown }).document = prevDoc;
    (globalThis as { ImageData?: unknown }).ImageData = prevImg;
  };
}

function measureNormalTextureStats(tex: THREE.CanvasTexture) {
  const pixels = (tex.image as { pixels: Uint8ClampedArray }).pixels;
  const n = pixels.length / 4;
  let sumZ = 0;
  let sumAbsX = 0;
  let sumAbsY = 0;
  let lenErrMax = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const nx = pixels[i] / 127.5 - 1;
    const ny = pixels[i + 1] / 127.5 - 1;
    const nz = pixels[i + 2] / 127.5 - 1;
    sumZ += nz;
    sumAbsX += Math.abs(nx);
    sumAbsY += Math.abs(ny);
    const err = Math.abs(Math.hypot(nx, ny, nz) - 1);
    if (err > lenErrMax) lenErrMax = err;
  }
  return { meanZ: sumZ / n, meanAbsX: sumAbsX / n, meanAbsY: sumAbsY / n, lenErrMax };
}

describe('Multi-scale Scharr & RNM tangent-space normal mapping', () => {
  it('normalizes and clamps all 3 normal-mapping controls safely', () => {
    const clamped = normalizeNormalParams({
      normalIntensity: 9.0,
      detailScale: 0.1,
      detailBlend: -1.0,
    });
    expect(clamped.normalIntensity).toBe(6.0);
    expect(clamped.detailScale).toBe(0.5);
    expect(clamped.detailBlend).toBe(0.0);
    expect(normalizeNormalParams({ normalIntensity: Number.NaN }).normalIntensity).toBe(
      DEFAULT_NORMAL_PARAMS.normalIntensity
    );
  });

  it('produces exact neutral (128,128,255) on flat height and correct OpenGL signs on raised bump', () => {
    const flat = new Float32Array(16 * 16).fill(0.5);
    const flatBytes = scharrHeightToNormalBytes(flat, 16, 16, 2.4);
    for (let i = 0; i < flatBytes.length; i += 4) {
      expect(flatBytes[i]).toBe(128);
      expect(flatBytes[i + 1]).toBe(128);
      expect(flatBytes[i + 2]).toBe(255);
      expect(flatBytes[i + 3]).toBe(255);
    }

    // Raised Gaussian bump at center (8, 8):
    //   - Left slope (6, 8) faces LEFT (-X) -> R < 128
    //   - Right slope (10, 8) faces RIGHT (+X) -> R > 128
    //   - Upper slope (8, 6) in top-down canvas (+V OpenGL) faces UP (+Y) -> G > 128
    //   - Lower slope (8, 10) faces DOWN (-Y) -> G < 128
    const bump = new Float32Array(16 * 16);
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        bump[y * 16 + x] = Math.exp(-((x - 8) ** 2 + (y - 8) ** 2) / 10);
      }
    }
    const bytes = scharrHeightToNormalBytes(bump, 16, 16, 2.5);
    const at = (x: number, y: number) => {
      const idx = (y * 16 + x) * 4;
      return [bytes[idx], bytes[idx + 1], bytes[idx + 2]] as const;
    };
    expect(at(6, 8)[0]).toBeLessThan(110);
    expect(at(10, 8)[0]).toBeGreaterThan(145);
    expect(at(8, 6)[1]).toBeGreaterThan(145);
    expect(at(8, 10)[1]).toBeLessThan(110);
    expect(at(8, 8)[2]).toBeGreaterThan(240);
  });

  it('provides GLSL RNM blending, block-normal inverse transform, and right-handed world-box TBN', () => {
    expect(GLSL_RNM_NORMAL_BLENDING).toContain('vec3 rnmBlend(');
    expect(GLSL_RNM_NORMAL_BLENDING).toContain('vec2 wbTransformBlockNormal(');
    expect(GLSL_RNM_NORMAL_BLENDING).toContain('void wbWorldBoxTbn(');
    expect(GLSL_RNM_NORMAL_BLENDING).toContain('float nmDetailDistanceFade(');
  });

  it('bakes all 7 material-specific detail normals + olive bark + bronze grille + coal normals linearly with mipmaps', () => {
    const restore = makeMockCanvasEnv();
    try {
      const lib = createDetailNormalLibrary(1500, 'low', 4);
      const bark = bakeOliveBarkNormalKit(1500, 64, 4);
      const grille = bakeBronzeGrilleNormalMap(64, 4);
      const coals = bakeBrazierCoalNormalMap(1500, 64, 4);

      const allNormals = [
        lib.stoneMicro,
        lib.marbleMicro,
        lib.woodFiber,
        lib.plasterGrit,
        lib.terracottaClay,
        lib.metalMachining,
        lib.fabricWeave,
        bark.normalMap,
        grille,
        coals,
      ];

      for (const tex of allNormals) {
        expect(tex.colorSpace).toBe(THREE.NoColorSpace);
        expect(tex.generateMipmaps).toBe(true);
        expect(tex.minFilter).toBe(THREE.LinearMipmapLinearFilter);
        expect(tex.wrapS).toBe(THREE.RepeatWrapping);
        expect(tex.wrapT).toBe(THREE.RepeatWrapping);
        const stats = measureNormalTextureStats(tex);
        expect(stats.meanZ).toBeGreaterThan(0.55);
        expect(stats.lenErrMax).toBeLessThan(0.05);
      }

      expect(bark.roughnessMap.colorSpace).toBe(THREE.NoColorSpace);

      // Anisotropy check: wood fiber has stronger X-gradient (vertical grain) than Y-gradient;
      // plain-weave fabric is nearly isotropic between X and Y!
      const woodStats = measureNormalTextureStats(lib.woodFiber);
      const fabStats = measureNormalTextureStats(lib.fabricWeave);
      expect(woodStats.meanAbsX).toBeGreaterThan(woodStats.meanAbsY * 1.6);
      expect(Math.abs(fabStats.meanAbsX - fabStats.meanAbsY)).toBeLessThan(
        Math.max(fabStats.meanAbsX, fabStats.meanAbsY) * 0.25
      );

      lib.dispose();
      bark.normalMap.dispose();
      bark.roughnessMap.dispose();
      grille.dispose();
      coals.dispose();
    } finally {
      restore();
    }
  });
});
