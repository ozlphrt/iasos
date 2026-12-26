import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { createSeededRandom } from './coordinates.ts';

/**
 * Hardware-Mipmapped Triplanar PBR Terrain Material (v4):
 *   - Eliminates ALL un-mipmapped high-frequency shader noise, dFdx/dFdy 2×2 pixel artifacts,
 *     and concentric contour zebra rings visible from aerial/hillside cameras!
 *   - Bakes seamless 512×512 Mediterranean meadow/soil & Carian limestone cliff albedo + Sobel
 *     normal maps with full GPU mipmapping (`LinearMipmapLinearFilter`, `anisotropy = 8`)
 *   - Samples ground texture at two staggered rotated world scales to eliminate tiling repetition
 *   - Preserves triplanar cliff rock (#9), animated shallow-seabed water caustics (#22),
 *     and wet-shore roughness transition (#8)
 */

function makeCanvas(size = 512): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  return [c, c.getContext('2d')!];
}

function hash2(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function tileNoise(x: number, y: number, per: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const x0 = ((ix % per) + per) % per;
  const x1 = (x0 + 1) % per;
  const y0 = ((iy % per) + per) % per;
  const y1 = (y0 + 1) % per;
  const a = hash2(x0, y0, seed);
  const b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed);
  const d = hash2(x1, y1, seed);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

function fbmTile(u: number, v: number, baseFreq: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = baseFreq;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += tileNoise(u * freq, v * freq, freq, seed + i * 29) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

function finalizeMipTexture(canvas: HTMLCanvasElement, isColor: boolean): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 8;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function bakeSobelNormal(heightCanvas: HTMLCanvasElement, strength = 1.6): HTMLCanvasElement {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const src = heightCanvas.getContext('2d')!.getImageData(0, 0, w, h).data;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d')!;
  const dst = ctx.createImageData(w, h);
  const s = (x: number, y: number) => src[((((y % h) + h) % h) * w + (((x % w) + w) % w)) * 4] / 255;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (s(x + 1, y - 1) + 2 * s(x + 1, y) + s(x + 1, y + 1)) - (s(x - 1, y - 1) + 2 * s(x - 1, y) + s(x - 1, y + 1));
      const dy = (s(x - 1, y + 1) + 2 * s(x, y + 1) + s(x + 1, y + 1)) - (s(x - 1, y - 1) + 2 * s(x, y - 1) + s(x + 1, y - 1));
      const dz = 1.0 / strength;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz);
      const idx = (y * w + x) * 4;
      dst.data[idx] = Math.round(((-dx * inv) * 0.5 + 0.5) * 255);
      dst.data[idx + 1] = Math.round(((dy * inv) * 0.5 + 0.5) * 255);
      dst.data[idx + 2] = Math.round(((dz * inv) * 0.5 + 0.5) * 255);
      dst.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(dst, 0, 0);
  return out;
}

/** Seamless 512×512 Mediterranean coastal grass, warm ochre earth & maquis soil kit. */
function createMeadowGroundKit(size = 512) {
  const rand = createSeededRandom(5151);
  const [cAlb, ctxA] = makeCanvas(size);
  const [cH, ctxH] = makeCanvas(size);
  const imgA = ctxA.createImageData(size, size);
  const imgH = ctxH.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const baseN = fbmTile(u, v, 6, 17, 4);
      const patchN = fbmTile(u, v, 12, 43, 3);
      const fineN = fbmTile(u, v, 24, 91, 2);

      // Neutral pale-warm base tinted by macro biome colors in fragment shader
      const lum = 0.80 + baseN * 0.22 + (patchN - 0.5) * 0.14 + (fineN - 0.5) * 0.08;
      const idx = (y * size + x) * 4;
      imgA.data[idx] = Math.min(255, Math.max(0, Math.round(234 * lum)));
      imgA.data[idx + 1] = Math.min(255, Math.max(0, Math.round(228 * lum)));
      imgA.data[idx + 2] = Math.min(255, Math.max(0, Math.round(210 * lum)));
      imgA.data[idx + 3] = 255;

      const hv = Math.min(255, Math.max(0, Math.round(128 + (baseN - 0.5) * 70 + (fineN - 0.5) * 45)));
      imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = hv;
      imgH.data[idx + 3] = 255;
    }
  }
  ctxA.putImageData(imgA, 0, 0);
  ctxH.putImageData(imgH, 0, 0);

  // Soft overlapping organic dry grass tufts & thyme flecks (tile-wrapped cleanly)
  for (let i = 0; i < 650; i++) {
    const gx = rand() * size;
    const gy = rand() * size;
    const len = 8 + rand() * 14;
    const rad = 2.0 + rand() * 3.5;
    const ang = rand() * Math.PI * 2;
    const tone = rand();
    const fill = tone < 0.45 ? 'rgba(138, 146, 98, 0.20)' : tone < 0.8 ? 'rgba(176, 162, 118, 0.18)' : 'rgba(98, 114, 72, 0.18)';
    for (const ox of [-size, 0, size]) {
      if (gx + ox < -20 || gx + ox > size + 20) continue;
      for (const oy of [-size, 0, size]) {
        if (gy + oy < -20 || gy + oy > size + 20) continue;
        ctxA.save();
        ctxA.translate(gx + ox, gy + oy);
        ctxA.rotate(ang);
        ctxA.fillStyle = fill;
        ctxA.beginPath();
        ctxA.ellipse(0, 0, len * 0.5, rad * 0.5, 0, 0, Math.PI * 2);
        ctxA.fill();
        ctxA.restore();

        ctxH.save();
        ctxH.translate(gx + ox, gy + oy);
        ctxH.rotate(ang);
        ctxH.fillStyle = 'rgba(195,195,195,0.22)';
        ctxH.beginPath();
        ctxH.ellipse(0, 0, len * 0.45, rad * 0.45, 0, 0, Math.PI * 2);
        ctxH.fill();
        ctxH.restore();
      }
    }
  }

  return {
    map: finalizeMipTexture(cAlb, true),
    normalMap: finalizeMipTexture(bakeSobelNormal(cH, 1.4), false),
  };
}

/** Seamless 512×512 domain-warped Carian limestone cliff rock kit (ZERO periodic stripes!). */
function createCliffRockKit(size = 512) {
  const [cAlb, ctxA] = makeCanvas(size);
  const [cH, ctxH] = makeCanvas(size);
  const imgA = ctxA.createImageData(size, size);
  const imgH = ctxH.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const wx = fbmTile(u, v, 4, 31, 3) - 0.5;
      const wy = fbmTile(u, v, 4, 59, 3) - 0.5;
      const n1 = fbmTile(u + wx * 0.18, v + wy * 0.18, 6, 73, 4);
      const n2 = fbmTile(u - wy * 0.14, v + wx * 0.14, 12, 97, 3);
      const shade = 0.74 + n1 * 0.28 + (n2 - 0.5) * 0.18;

      const idx = (y * size + x) * 4;
      imgA.data[idx] = Math.min(255, Math.max(0, Math.round(186 * shade)));
      imgA.data[idx + 1] = Math.min(255, Math.max(0, Math.round(176 * shade)));
      imgA.data[idx + 2] = Math.min(255, Math.max(0, Math.round(156 * shade)));
      imgA.data[idx + 3] = 255;

      const hv = Math.min(255, Math.max(10, Math.round(128 + (n1 - 0.5) * 110 + (n2 - 0.5) * 55)));
      imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = hv;
      imgH.data[idx + 3] = 255;
    }
  }
  ctxA.putImageData(imgA, 0, 0);
  ctxH.putImageData(imgH, 0, 0);

  return {
    map: finalizeMipTexture(cAlb, true),
    normalMap: finalizeMipTexture(bakeSobelNormal(cH, 1.9), false),
  };
}

export function useTriplanarTerrainMaterial(): THREE.MeshStandardMaterial {
  const { material, textures } = useMemo(() => {
    const ground = createMeadowGroundKit(512);
    const rock = createCliffRockKit(512);
    const uTime = { value: 0 };

    const mat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.93,
      metalness: 0.0,
    });
    mat.userData.uTime = uTime;

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uCausticTime = uTime;
      shader.uniforms.uGroundMap = { value: ground.map };
      shader.uniforms.uGroundNormal = { value: ground.normalMap };
      shader.uniforms.uRockMap = { value: rock.map };
      shader.uniforms.uRockNormal = { value: rock.normalMap };

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec3 vTerrainWorldPos;
           varying vec3 vTerrainWorldNormal;`
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
           vec4 tWp = modelMatrix * vec4(transformed, 1.0);
           vTerrainWorldPos = tWp.xyz;
           vTerrainWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uCausticTime;
           uniform sampler2D uGroundMap;
           uniform sampler2D uGroundNormal;
           uniform sampler2D uRockMap;
           uniform sampler2D uRockNormal;
           varying vec3 vTerrainWorldPos;
           varying vec3 vTerrainWorldNormal;

           float tHash(vec2 p) {
             return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
           }
           float tNoise(vec2 p) {
             vec2 i = floor(p);
             vec2 f = fract(p);
             vec2 u = f * f * (3.0 - 2.0 * f);
             return mix(
               mix(tHash(i + vec2(0.0, 0.0)), tHash(i + vec2(1.0, 0.0)), u.x),
               mix(tHash(i + vec2(0.0, 1.0)), tHash(i + vec2(1.0, 1.0)), u.x),
               u.y
             );
           }
           float tFbmLow(vec2 p) {
             return tNoise(p) * 0.62 + tNoise(p * 2.05 + vec2(3.7, 1.9)) * 0.38;
           }
           vec2 rot2(vec2 p) {
             return vec2(0.80 * p.x - 0.60 * p.y, 0.60 * p.x + 0.80 * p.y);
           }`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           vec3 wp = vTerrainWorldPos;
           vec3 wn = normalize(vTerrainWorldNormal);
           float elev = wp.y;
           float slope = 1.0 - clamp(wn.y, 0.0, 1.0);

           // Strictly low-frequency macro biome modulation (never aliases at distance!)
           float nMacro = tFbmLow(wp.xz * 0.011);
           float nMid = tFbmLow(wp.xz * 0.028 + vec2(11.3, 4.7));

           // Domain-warped dual-scale rotated mipmapped ground texture (zero repeating patterns!)
           vec2 warp = vec2(tFbmLow(wp.xz * 0.017) - 0.5, tFbmLow(wp.xz * 0.017 + vec2(7.1, 3.3)) - 0.5) * 0.28;
           float gBlend = smoothstep(0.28, 0.72, nMacro);
           vec2 gUv1 = wp.xz / 18.0 + warp;
           vec2 gUv2 = rot2(wp.xz) / 47.0 - warp;
           vec3 gTex = mix(texture2D(uGroundMap, gUv1).rgb, texture2D(uGroundMap, gUv2).rgb, gBlend);

           // Genuine 3-axis triplanar mipmapped domain-warped limestone cliff rock (#9)
           vec3 blendW = abs(wn);
           blendW /= max(blendW.x + blendW.y + blendW.z, 0.001);
           vec3 rTex =
             texture2D(uRockMap, wp.zy / 18.0 + warp).rgb * blendW.x +
             texture2D(uRockMap, wp.xz / 18.0 + warp).rgb * blendW.y +
             texture2D(uRockMap, wp.xy / 18.0 + warp).rgb * blendW.z;

           // Authentic sunlit Carian Aegean Mediterranean biome palette
           vec3 deepBed = vec3(0.06, 0.19, 0.23);
           vec3 sandWet = vec3(0.36, 0.31, 0.24);
           vec3 sandDry = vec3(0.64, 0.56, 0.42);
           vec3 warmSoil = vec3(0.55, 0.46, 0.32);
           vec3 sageMaquis = vec3(0.35, 0.42, 0.23);
           vec3 summerGrass = vec3(0.49, 0.48, 0.29);
           vec3 karst = vec3(0.61, 0.57, 0.49);

           vec3 flatTint = mix(warmSoil, sageMaquis, smoothstep(0.30, 0.64, nMacro * 0.68 + nMid * 0.32));
           flatTint = mix(flatTint, summerGrass, smoothstep(0.46, 0.78, nMid) * smoothstep(1.5, 6.5, elev));
           flatTint = mix(flatTint, karst, smoothstep(28.0, 56.0, elev) * smoothstep(0.44, 0.72, nMacro));

           vec3 bioCol = mix(deepBed, sandWet, smoothstep(-2.4, 0.05, elev));
           bioCol = mix(bioCol, sandDry, smoothstep(0.18, 1.35, elev));
           bioCol = mix(bioCol, flatTint, smoothstep(1.1, 3.8, elev));

           float rockMask = smoothstep(0.14, 0.34, slope);
           vec3 finalCol = mix(bioCol * gTex * 1.08, rTex * vec3(0.95, 0.92, 0.86), rockMask);

           // #22 Animated shallow-seabed water caustics projected onto submerged rock & sand
           if (elev < 0.08 && elev > -4.6) {
             float cA = tFbmLow(wp.xz * 0.32 + vec2(uCausticTime * 0.22, -uCausticTime * 0.16));
             float cB = tFbmLow(wp.xz * 0.42 - vec2(uCausticTime * 0.18, uCausticTime * 0.21));
             float caust = pow(clamp(1.0 - abs(cA - cB) * 3.8, 0.0, 1.0), 3.0);
             float cFade = smoothstep(-4.5, -0.4, elev) * (1.0 - smoothstep(-0.15, 0.08, elev));
             finalCol += vec3(0.32, 0.54, 0.50) * caust * cFade;
           }

           diffuseColor.rgb = finalCol;`
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
           {
             // Clean hardware-mipmapped normal perturbation via world-space TBN (ZERO dFdx/dFdy artifacts!)
             float camDist = length(cameraPosition - vTerrainWorldPos);
             float nFade = 1.0 - smoothstep(45.0, 190.0, camDist);
             if (nFade > 0.01) {
               vec3 wn = normalize(vTerrainWorldNormal);
               float nSlope = 1.0 - clamp(wn.y, 0.0, 1.0);
               float nRockMask = smoothstep(0.14, 0.34, nSlope);
               vec2 nWarp = vec2(tFbmLow(vTerrainWorldPos.xz * 0.017) - 0.5, tFbmLow(vTerrainWorldPos.xz * 0.017 + vec2(7.1, 3.3)) - 0.5) * 0.28;
               float nBlend = smoothstep(0.28, 0.72, tFbmLow(vTerrainWorldPos.xz * 0.011));
               vec3 gn = mix(
                 texture2D(uGroundNormal, vTerrainWorldPos.xz / 18.0 + nWarp).xyz,
                 texture2D(uGroundNormal, rot2(vTerrainWorldPos.xz) / 47.0 - nWarp).xyz,
                 nBlend
               ) * 2.0 - 1.0;
               vec3 rn = mix(
                 texture2D(uRockNormal, vTerrainWorldPos.xz / 18.0 + nWarp).xyz,
                 texture2D(uRockNormal, rot2(vTerrainWorldPos.xz) / 47.0 - nWarp).xyz,
                 nBlend
               ) * 2.0 - 1.0;
               vec3 tn = mix(gn, rn, nRockMask);
               tn.xy *= mix(0.38, 0.65, nRockMask);
               vec3 wUp = vec3(1.0, 0.0, 0.0);
               vec3 wT = normalize(wUp - wn * dot(wUp, wn));
               vec3 wB = normalize(cross(wn, wT));
               vec3 wPert = normalize(wT * tn.x + wB * tn.y + wn * tn.z);
               vec3 vPert = normalize(mat3(viewMatrix) * wPert);
               normal = normalize(mix(normal, vPert, nFade));
             }
           }`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
           float wetShore = 1.0 - smoothstep(0.0, 0.85, vTerrainWorldPos.y);
           roughnessFactor = mix(0.93, 0.42, wetShore);`
        );
    };

    mat.customProgramCacheKey = () => 'iasos-triplanar-terrain-v4';
    return {
      material: mat,
      textures: [ground.map, ground.normalMap, rock.map, rock.normalMap],
    };
  }, []);

  useEffect(
    () => () => {
      textures.forEach((t) => t.dispose());
      material.dispose();
    },
    [material, textures]
  );

  return material;
}
