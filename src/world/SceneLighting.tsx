import { getLightingPresetConfig } from './sunDirection.ts';
import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer, SoftShadows } from '@react-three/drei';
import * as THREE from 'three';
import { useIasosStore, type LightingPreset, type QualityPreset } from '../state/useIasosStore.ts';
import {
  enhSunDir,
  giCivicSideTex,
  giCivicUpTex,
  giSeaBounceCol,
  giSkyBounceCol,
  giSunBounceCol,
  giUseVolume,
  giVillaSideTex,
  giVillaUpTex,
  houseInteriorGlow,
  houseInteriorTime,
  resetGiFallbackTextures,
} from './proceduralMaterials.ts';
import { bakeGiVolumes } from './globalIllumination.ts';
import {
  BALANCED_SUN_DISC_SAMPLE_INDICES,
  computeEffectiveGodRaysConfig,
  computeSolarGlareIntensity,
  computeSunScreenFade,
  stepSunOcclusion,
  SUN_DISC_SAMPLE_OFFSETS,
} from './godRaysMath.ts';
import { sampleTerrainHeight } from './terrain.ts';

const TERRAIN_RAY_STEPS = [4, 9, 16, 26, 40, 60, 88, 125, 175, 240, 330, 450, 620, 850, 1150, 1550];

// Lightweight epoch bumped by dynamic LOD layers (e.g. TiledVegetation shadow toggles)
// so dirty-flagged balanced/low shadow maps re-bake only when casters actually change.
let shadowDirtyEpoch = 0;
export function markShadowMapDirty(): void {
  shadowDirtyEpoch += 1;
}

/** Fast 16-step analytical heightfield occlusion march (replaces 256k-tri terrain raycasts!). */
function isTerrainBlockingSun(origin: THREE.Vector3, dir: THREE.Vector3): boolean {
  if (dir.y >= 0.45) return false;
  for (let i = 0; i < TERRAIN_RAY_STEPS.length; i++) {
    const t = TERRAIN_RAY_STEPS[i];
    const rx = origin.x + dir.x * t;
    const ry = origin.y + dir.y * t;
    const rz = origin.z + dir.z * t;
    if (ry > 140) return false;
    if (ry < sampleTerrainHeight(rx, rz) - 0.15) return true;
  }
  return false;
}

interface SceneLightingProps {
  lightingPreset: LightingPreset;
  qualityPreset: QualityPreset;
  onSunMeshReady?: (mesh: THREE.Mesh | null) => void;
}

const SKY_VERT = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vWorldDir = normalize(position);
    vec4 wp = vec4(position + cameraPosition, 1.0);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

function createSeamlessCloudNoiseTexture(size = 512): THREE.DataTexture {
  const hashP = (ix: number, iy: number, pX: number, pY: number, seed: number): number => {
    const x = ((ix % pX) + pX) % pX;
    const y = ((iy % pY) + pY) % pY;
    let h = Math.imul(x + seed * 37, 374761393) ^ Math.imul(y + seed * 101, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  const noiseP = (u: number, v: number, pX: number, pY: number, seed: number): number => {
    const x = u * pX;
    const y = v * pY;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const a = hashP(ix, iy, pX, pY, seed);
    const b = hashP(ix + 1, iy, pX, pY, seed);
    const c = hashP(ix, iy + 1, pX, pY, seed);
    const d = hashP(ix + 1, iy + 1, pX, pY, seed);
    return (a + (b - a) * ux) + ((c + (d - c) * ux) - (a + (b - a) * ux)) * uy;
  };
  // R15: Seamless periodic 2D Worley-billow generator for organic rounded cumulus domes (no smeared linear streaks)
  const worleyP = (u: number, v: number, cells: number, seed: number): number => {
    const x = u * cells;
    const y = v * cells;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    let minSq = 9.0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const cx = ix + dx;
        const cy = iy + dy;
        const px = cx + 0.12 + 0.76 * hashP(cx, cy, cells, cells, seed);
        const py = cy + 0.12 + 0.76 * hashP(cx, cy, cells, cells, seed + 59);
        const ddx = px - x;
        const ddy = py - y;
        const dSq = ddx * ddx + ddy * ddy;
        if (dSq < minSq) minSq = dSq;
      }
    }
    return 1.0 - Math.min(1.0, Math.sqrt(minSq));
  };
  const data = new Uint8Array(size * size * 4);
  for (let py = 0; py < size; py++) {
    const v = py / size;
    for (let px = 0; px < size; px++) {
      const u = px / size;
      // R: multi-octave Worley-billow cumulus domes (organic puffy Mediterranean fair-weather clouds)
      const w4 = worleyP(u, v, 4, 11);
      const w8 = worleyP(u, v, 8, 23);
      const w16 = worleyP(u, v, 16, 37);
      const n4 = noiseP(u, v, 4, 4, 41);
      const cum = w4 * 0.48 + w8 * 0.30 + w16 * 0.14 + n4 * 0.08;
      // G: billow edge erosion detail
      const det = w8 * 0.45 + w16 * 0.35 + noiseP(u, v, 32, 32, 107) * 0.20;
      // B: subtle organic high-altitude cirrus wisps (gentle diagonal stretch, no harsh bars)
      const cir =
        noiseP(u, v, 5, 8, 131) * 0.50 +
        noiseP(u, v, 10, 16, 149) * 0.32 +
        noiseP(u, v, 20, 32, 163) * 0.18;
      // A: broad fair-weather coverage + optical-thickness shading proxy
      const cov = noiseP(u, v, 2, 2, 179) * 0.55 + worleyP(u, v, 3, 197) * 0.45;
      const idx = (py * size + px) * 4;
      data[idx] = Math.max(0, Math.min(255, Math.round(cum * 255)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round(det * 255)));
      data[idx + 2] = Math.max(0, Math.min(255, Math.round(cir * 255)));
      data[idx + 3] = Math.max(0, Math.min(255, Math.round(cov * 255)));
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

const SKY_FRAG = /* glsl */ `
  uniform vec3 uZenithColor;
  uniform vec3 uMidColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uTime;
  uniform float uQuality; // 0 = low (baked clouds), 1 = balanced (baked multi-layer), 2 = high (14-step vol)
  uniform float uIsNight;
  uniform sampler2D uCloudNoise;
  varying vec3 vWorldDir;

  const float R_EARTH = 637100.0;
  const float H_BASE = 900.0;
  const float H_TOP = 1950.0;
  const float H_CIRRUS = 4200.0;

  // Sin-free Dave Hoskins hashes — zero precision banding or Moiré near the horizon
  float sHash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  float sHash3(vec3 p3) {
    p3 = fract(p3 * 0.1031);
    p3 += dot(p3, p3.zyx + 31.32);
    return fract((p3.x + p3.y) * p3.z);
  }
  float sNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(sHash(i + vec2(0.0, 0.0)), sHash(i + vec2(1.0, 0.0)), u.x),
      mix(sHash(i + vec2(0.0, 1.0)), sHash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }
  float sNoise3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    vec3 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(
        mix(sHash3(i + vec3(0,0,0)), sHash3(i + vec3(1,0,0)), u.x),
        mix(sHash3(i + vec3(0,1,0)), sHash3(i + vec3(1,1,0)), u.x), u.y),
      mix(
        mix(sHash3(i + vec3(0,0,1)), sHash3(i + vec3(1,0,1)), u.x),
        mix(sHash3(i + vec3(0,1,1)), sHash3(i + vec3(1,1,1)), u.x), u.y),
      u.z
    );
  }
  // Fast 2-octave rotated noise for weather fronts & cirrus
  float sFbm2Fast(vec2 p) {
    mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
    float v = sNoise(p) * 0.64;
    v += sNoise(rot * p * 2.12 + vec2(5.1, -3.7)) * 0.36;
    return v;
  }
  // 4-octave rotated domain-warped FBM for crisp natural Mediterranean clouds
  float sFbm4(vec2 p) {
    mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
    vec2 w = vec2(
      sNoise(p * 0.65 + vec2(1.7, 9.2)),
      sNoise(p * 0.65 + vec2(8.3, 2.8))
    ) - 0.5;
    vec2 q = p + w * 0.65;
    float v = sNoise(q) * 0.50;
    q = rot * q * 2.04 + vec2(4.7, -2.9);
    v += sNoise(q) * 0.27;
    q = rot * q * 2.11 + vec2(-3.1, 6.4);
    v += sNoise(q) * 0.14;
    q = rot * q * 2.08 + vec2(7.3, 1.9);
    v += sNoise(q) * 0.09;
    return v;
  }
  // Multi-octave cauliflower billow for cumulus turrets & wispy eroded edges
  float sCumulus3(vec3 p) {
    float n0 = sNoise3(p);
    float b0 = 1.0 - abs(n0 * 2.0 - 1.0);
    float n1 = sNoise3(p * 2.18 + vec3(7.3, -4.1, 11.2));
    float b1 = 1.0 - abs(n1 * 2.0 - 1.0);
    float n2 = sNoise3(p * 4.65 + vec3(-9.7, 6.2, -3.4));
    return n0 * 0.36 + (b0 * 0.62 + b1 * 0.28 + n2 * 0.10) * 0.64;
  }
  float hgPhase(float cosT, float g) {
    float g2 = g * g;
    return (1.0 - g2) / (4.0 * 3.14159265 * pow(max(0.05, 1.0 + g2 - 2.0 * g * cosT), 1.5));
  }
  float raySphereDist(float h, float dy) {
    float r = R_EARTH + h;
    float b = R_EARTH * dy;
    float c = R_EARTH * R_EARTH - r * r;
    float disc = b * b - c;
    return disc > 0.0 ? (-b + sqrt(disc)) : -1.0;
  }

  #ifdef VOLUMETRIC_CLOUDS
  // Fair-weather Mediterranean broken cloud streets (~35-48% cover, open azure lanes)
  float cloudCov(vec2 xz, vec2 wind) {
    float macro = sFbm4((xz + wind * 0.35) * 0.00018 + vec2(3.7, -2.1));
    float bank = sFbm2Fast((xz + wind * 0.65) * 0.00044 + vec2(-6.4, 8.2));
    return smoothstep(0.49, 0.80, macro * 0.65 + bank * 0.35);
  }

  // Fast 1-octave density tap used for self-shadow sun marching
  float cloudDensityFast(vec3 p, float cov, vec2 wind) {
    float alt = length(p + vec3(0.0, R_EARTH, 0.0)) - R_EARTH;
    float hNorm = clamp((alt - H_BASE) / (H_TOP - H_BASE), 0.0, 1.0);
    float bottomFade = smoothstep(0.0, 0.18, hNorm);
    float topHeight = 0.34 + cov * 0.58;
    float topFade = 1.0 - smoothstep(topHeight, min(1.0, topHeight + 0.36), hNorm);
    float covFade = smoothstep(0.0, 0.24, cov);
    float profile = bottomFade * topFade * covFade;
    if (profile < 0.004) return 0.0;
    vec3 q = vec3(p.x + wind.x, p.y, p.z + wind.y) * 0.00062;
    q.xz += vec2(hNorm * 0.24, -hNorm * 0.11);
    float n0 = sNoise3(q);
    float shape = n0 * 0.40 + (1.0 - abs(n0 * 2.0 - 1.0)) * 0.60;
    float thresh = mix(0.95, 0.36, cov);
    float baseC = smoothstep(thresh - 0.14, thresh + 0.24, shape) * profile;
    return max(0.0, baseC * 1.32);
  }

  // Sculpted volumetric cumulus density with cauliflower erosion on both Balanced & High
  float cloudDensity(vec3 p, float cov, vec2 wind, float detailWeight, bool isHigh, out float outHNorm) {
    float alt = length(p + vec3(0.0, R_EARTH, 0.0)) - R_EARTH;
    float hNorm = clamp((alt - H_BASE) / (H_TOP - H_BASE), 0.0, 1.0);
    outHNorm = hNorm;
    if (hNorm <= 0.001 || hNorm >= 0.999) return 0.0;

    float bottomFade = smoothstep(0.0, 0.18, hNorm);
    float topHeight = 0.34 + cov * 0.58;
    float topFade = 1.0 - smoothstep(topHeight, min(1.0, topHeight + 0.36), hNorm);
    float covFade = smoothstep(0.0, 0.24, cov);
    float profile = bottomFade * topFade * covFade;
    if (profile < 0.004) return 0.0;

    vec3 q = vec3(p.x + wind.x, p.y, p.z + wind.y) * 0.00062;
    q.xz += vec2(hNorm * 0.24, -hNorm * 0.11);
    float shape = sCumulus3(q);
    float thresh = mix(0.95, 0.36, cov);
    float baseC = smoothstep(thresh - 0.14, thresh + 0.24, shape) * profile;
    if (baseC <= 0.003) return 0.0;

    if (detailWeight > 0.01) {
      vec3 ep = q * (isHigh ? 3.25 : 2.75) + vec3(uTime * 0.008, -hNorm * 0.45, 4.9);
      float erode = 1.0 - sNoise3(ep);
      if (isHigh) {
        erode = erode * 0.72 + (1.0 - sNoise3(ep * 2.15 + vec3(2.3, -1.7, 5.1))) * 0.28;
      }
      baseC -= erode * (0.24 * (1.0 - hNorm * 0.38)) * detailWeight * covFade;
    }
    return max(0.0, baseC * 1.32);
  }
  #endif

  // High-altitude wind-sheared 3-octave wispy cirrus filaments
  vec3 applyCirrusLayer(vec3 col, vec3 dir, vec3 sunDir, float sunAmt) {
    float tC = raySphereDist(H_CIRRUS, dir.y);
    if (tC <= 0.0) return col;
    vec2 cp = dir.xz * tC * 0.00018 + vec2(uTime * 0.0014, -uTime * 0.0007);
    float w1 = sNoise(cp * 0.68 + vec2(1.9, 4.3));
    float w2 = sNoise(cp * 1.75 + vec2(-5.2, 2.1));
    vec2 stretched = vec2(cp.x * 2.15 - cp.y * 0.58, cp.x * 0.34 + cp.y * 0.94)
                   + (w1 - 0.5) * 0.62 + (w2 - 0.5) * 0.18;
    float streak = sFbm2Fast(stretched * 1.45) * 0.74 + sNoise(stretched * 3.85 + vec2(4.1, -2.6)) * 0.26;
    float fineWisps = smoothstep(0.46, 0.84, streak);
    float mCirrus = fineWisps * smoothstep(0.02, 0.16, dir.y) * exp(-tC * 0.000024);
    vec3 dayCirrus = mix(
      mix(uMidColor, vec3(0.95, 0.95, 0.94), 0.72),
      mix(vec3(1.0, 0.97, 0.91), uSunColor * 1.25, 0.45),
      smoothstep(0.0, 0.85, sunAmt) * 0.68 + 0.22
    );
    vec3 nightCirrus = mix(uMidColor * 0.72, uSunColor * 0.24, smoothstep(0.5, 0.98, sunAmt) * 0.5);
    vec3 cirrusCol = mix(dayCirrus, nightCirrus, uIsNight);
    return mix(col, cirrusCol, mCirrus * mix(0.46, 0.14, uIsNight));
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    vec3 sunDir = normalize(uSunDir);
    float h = clamp(dir.y, 0.0, 1.0);

    vec3 col = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.28, h));
    col = mix(col, uZenithColor, smoothstep(0.22, 0.85, h));

    float sunAmt = max(dot(dir, sunDir), 0.0);
    if (uIsNight > 0.5) {
      // Crisp sub-cell circular pinpoint stars above horizon (applied before clouds so clouds occlude them)
      vec2 sUv = vec2(atan(dir.z, dir.x) * 0.15915494, asin(clamp(dir.y, -1.0, 1.0)) * 0.63661977) * vec2(185.0, 92.0);
      vec2 sCell = floor(sUv);
      vec2 sFrac = fract(sUv);
      float starR = sHash(sCell + vec2(17.3, 41.9));
      if (starR > 0.962) {
        vec2 starOff = vec2(
          0.22 + 0.56 * sHash(sCell + vec2(5.1, 13.7)),
          0.22 + 0.56 * sHash(sCell + vec2(29.4, 7.3))
        );
        float dStar = length(sFrac - starOff);
        float starSize = mix(0.065, 0.115, smoothstep(0.962, 0.998, starR));
        float starPin = smoothstep(starSize, starSize * 0.14, dStar);
        float starTw = 0.72 + 0.28 * sin(uTime * 1.4 + starR * 42.0);
        float starVis = smoothstep(0.05, 0.26, dir.y) * (1.0 - smoothstep(0.985, 0.998, sunAmt));
        col += mix(vec3(0.82, 0.90, 1.0), vec3(1.0, 0.94, 0.84), fract(starR * 13.7)) * starPin * starVis * starTw * 1.35;
      }
      // Soft lunar Mie halo & crisp crater-shaded full moon disc
      col += uSunColor * pow(sunAmt, 9.0) * 0.14;
      col += uSunColor * pow(sunAmt, 52.0) * 0.24;
      col += uSunColor * pow(sunAmt, 360.0) * 0.42;
      float moonDisc = smoothstep(0.99905, 0.99935, sunAmt);
      if (moonDisc > 0.001) {
        float mare = 0.82 + 0.18 * sNoise(dir.xy * 110.0 + dir.z * 73.0);
        col = mix(col, vec3(1.02, 1.06, 1.12) * mare, moonDisc);
      }
    } else {
      // Feathered golden Aegean solar corona & soft Mie aureole (no harsh clipped white hole)
      col += uSunColor * pow(sunAmt, 8.0) * 0.16;
      col += uSunColor * pow(sunAmt, 42.0) * 0.24;
      col += uSunColor * pow(sunAmt, 420.0) * 0.48;
      col += vec3(1.0, 0.98, 0.92) * smoothstep(0.99962, 0.99994, sunAmt) * 1.85;
    }

    if (dir.y > 0.010) {
      vec2 wind = vec2(uTime * 9.5, -uTime * 4.8);

      #ifndef VOLUMETRIC_CLOUDS
        // R15: Pre-baked Worley-billow 512x512 RGBA cloud noise — EXACT same 4 texture taps (zero extra GPU cost!)
        // Smooth horizon-dome projection prevents smeared elongated clouds near the horizon.
        float projDy = dir.y + 0.14 * pow(1.0 - clamp(dir.y, 0.0, 1.0), 2.0);
        float sunElev = clamp(sunDir.y, 0.0, 1.0);
        float lowSun = 1.0 - smoothstep(0.10, 0.42, sunElev);
        float tCir = raySphereDist(H_CIRRUS + 1800.0, projDy);
        if (tCir > 0.0) {
          vec2 cirUv = (dir.xz * tCir + wind * 0.16) * 0.000038;
          vec4 cirTap = texture2D(uCloudNoise, vec2(cirUv.x * 1.10 - cirUv.y * 0.28, cirUv.x * 0.24 + cirUv.y * 1.02));
          float fineWisps = smoothstep(0.54, 0.86, cirTap.b * 0.74 + cirTap.g * 0.26);
          float mCirrus = fineWisps * smoothstep(0.06, 0.24, dir.y) * (1.0 - smoothstep(0.68, 0.98, dir.y)) * mix(0.28, 0.08, uIsNight);
          vec3 dayCirLit = mix(vec3(0.88, 0.87, 0.84), vec3(0.90, 0.64, 0.44), lowSun);
          vec3 dayCirrus = mix(mix(uMidColor, dayCirLit, 0.65), dayCirLit, smoothstep(0.0, 0.85, sunAmt) * 0.45 + 0.25);
          vec3 nightCirrus = mix(uMidColor * 0.70, uSunColor * 0.22, smoothstep(0.5, 0.98, sunAmt) * 0.45);
          col = mix(col, mix(dayCirrus, nightCirrus, uIsNight), mCirrus);
        }
        float tB = raySphereDist(H_BASE + 980.0, projDy);
        if (tB > 0.0) {
          vec2 uvC = (dir.xz * tB + wind * 0.44) * 0.000074;
          vec4 tapA = texture2D(uCloudNoise, uvC);
          vec4 tapB = texture2D(uCloudNoise, uvC * 1.88 + vec2(0.37, 0.61) + (tapA.rg - 0.5) * 0.12);
          vec2 sunStep = sunDir.xz * 0.042;
          float litTap = texture2D(uCloudNoise, uvC + sunStep).r;
          // Crisp Worley-billow cumulus domes eroded cleanly at margins
          float baseCum = tapA.r * mix(0.74, 1.14, tapA.a);
          float shape = baseCum - (1.0 - tapB.g) * 0.26;
          float edge = smoothstep(0.36, 0.68, shape);
          float thickness = clamp((shape - 0.30) * 1.8, 0.0, 1.0);
          float sunFactor = clamp(0.44 + (tapA.r - litTap) * 3.1 - thickness * 0.18 + pow(sunAmt, 2.2) * 0.32, 0.0, 1.0);
          // Linear-space shading calibrated by sun elevation before ACES (ZERO clipped white blobs!)
          vec3 dayShadow = mix(uMidColor * 0.54, vec3(0.34, 0.42, 0.54), 0.48);
          dayShadow = mix(dayShadow, vec3(0.28, 0.26, 0.32), lowSun * 0.55);
          vec3 dayMid = mix(mix(uMidColor * 0.82, vec3(0.76, 0.77, 0.78), 0.52), vec3(0.68, 0.52, 0.46), lowSun * 0.52);
          vec3 dayLit = mix(vec3(0.90, 0.89, 0.85), vec3(0.92, 0.60, 0.38), lowSun);
          vec3 nightShadow = uZenithColor * 0.55;
          vec3 nightMid = mix(uZenithColor * 0.82, uMidColor * 0.88, 0.50);
          vec3 nightLit = mix(uMidColor * 1.08, uSunColor * 0.28, 0.38);
          vec3 shadowCol = mix(dayShadow, nightShadow, uIsNight);
          vec3 midCol = mix(dayMid, nightMid, uIsNight);
          vec3 litCol = mix(dayLit, nightLit, uIsNight);
          vec3 cCol = mix(shadowCol, midCol, smoothstep(0.0, 0.52, sunFactor));
          cCol = mix(cCol, litCol, smoothstep(0.46, 1.0, sunFactor));
          // Gentle capped forward scatter rim (prevents bright sunrise/afternoon blowout)
          float rimPow = uIsNight > 0.5 ? 10.0 : 5.5;
          cCol += min(vec3(0.18), dayLit * pow(sunAmt, rimPow) * (1.0 - edge * 0.55) * mix(0.20, 0.05, uIsNight));
          float haze = 1.0 - exp(-tB * 0.000046);
          cCol = mix(cCol, uHorizonColor, haze * 0.68);
          float horizFade = smoothstep(0.055, 0.23, dir.y);
          float maxAlpha = uIsNight > 0.5 ? 0.28 : mix(0.84, 0.74, lowSun * 0.4);
          col = mix(col, cCol, edge * horizFade * maxAlpha);
        }
      #else
        col = applyCirrusLayer(col, dir, sunDir, sunAmt);
        float tStart = raySphereDist(H_BASE, dir.y);
        float tEnd = raySphereDist(H_TOP, dir.y);
        if (tStart > 0.0 && tEnd > tStart) {
          float maxRange = min(tEnd, tStart + 10800.0);
          // 3 pre-loop coverage taps skip clear sky completely with zero hard edges
          float cov0 = cloudCov(dir.xz * tStart, wind);
          float covMid = cloudCov(dir.xz * ((tStart + maxRange) * 0.5), wind);
          float cov1 = cloudCov(dir.xz * maxRange, wind);
          if (max(cov0, max(covMid, cov1)) > 0.002) {
            bool isHigh = uQuality > 1.5;
            int steps = isHigh ? 14 : 10;
            float dt = (maxRange - tStart) / float(steps);
            float extK = isHigh ? 0.0029 : 0.0033;
            float detailW = isHigh ? 0.92 : 0.72;
            // Uncorrelated per-pixel jitter eliminates diagonal stripe patterns
            float jitter = 0.5 + (sHash(gl_FragCoord.xy) - 0.5) * 0.72;

            float cosT = dot(dir, sunDir);
            float phase = 0.74 + min(mix(hgPhase(cosT, 0.72), hgPhase(cosT, -0.22), 0.30) * 4.2, 2.35);

            // Physically motivated warm sky/horizon bounce undersides (never bruised purple!)
            vec3 dayShadowV = mix(uMidColor * 0.56, uHorizonColor * 0.68, 0.42);
            vec3 dayMidV = mix(uMidColor * 0.88, vec3(0.95, 0.94, 0.91), 0.44);
            vec3 dayLitV = mix(vec3(1.0, 0.97, 0.91), uSunColor * 1.32, 0.48);
            vec3 nightShadowV = uZenithColor * 0.55;
            vec3 nightMidV = mix(uZenithColor * 0.85, uMidColor * 0.92, 0.55);
            vec3 nightLitV = mix(uMidColor * 1.15, uSunColor * 0.34, 0.42);
            vec3 shadowCol = mix(dayShadowV, nightShadowV, uIsNight);
            vec3 midAmbCol = mix(dayMidV, nightMidV, uIsNight);
            vec3 litCol = mix(dayLitV, nightLitV, uIsNight);
            float nightDim = mix(1.0, 0.24, uIsNight);
            float sunHorizonBoost = 0.28 + 0.72 * pow(sunAmt, 2.0);

            float transmittance = 1.0;
            vec3 scattered = vec3(0.0);

            for (int i = 0; i < 14; i++) {
              if (i >= steps || transmittance < 0.03) break;
              float frac = (float(i) + jitter) / float(steps);
              float cov = frac < 0.5 ? mix(cov0, covMid, frac * 2.0) : mix(covMid, cov1, (frac - 0.5) * 2.0);
              if (cov <= 0.003) continue;

              float t = tStart + (float(i) + jitter) * dt;
              vec3 pos = dir * t;

              float hNorm;
              float dens = cloudDensity(pos, cov, wind, detailW, isHigh, hNorm);
              float distFade = 1.0 - smoothstep(tStart + 5800.0, maxRange, t);
              dens *= distFade;
              if (dens > 0.003) {
                float sunOD = isHigh
                  ? cloudDensityFast(pos + sunDir * 115.0, cov, wind) * 0.92 +
                    cloudDensityFast(pos + sunDir * 290.0, cov, wind) * 1.18
                  : cloudDensityFast(pos + sunDir * 185.0, cov, wind) * 1.72;

                float beer = exp(-sunOD * 1.52);
                float multiScatter = exp(-sunOD * 0.28) * 0.45;
                float powder = 1.0 - 0.48 * exp(-dens * 6.5);
                float directLit = max(beer * powder, multiScatter * 0.74);

                vec3 ambientCol = mix(shadowCol, midAmbCol, smoothstep(0.0, 0.78, hNorm));
                vec3 underGlow = uHorizonColor * 0.22 * (1.0 - hNorm) * sunHorizonBoost * nightDim;
                vec3 cStep = ambientCol + underGlow + litCol * phase * directLit * 0.84 * nightDim;

                float stepAlpha = 1.0 - exp(-dens * dt * extK);
                scattered += transmittance * cStep * stepAlpha;
                transmittance *= (1.0 - stepAlpha);
              }
            }

            float coverage = 1.0 - transmittance;
            if (coverage > 0.001) {
              vec3 cloudCol = scattered / coverage;
              float aerial = 1.0 - exp(-tStart * 0.000048);
              cloudCol = mix(cloudCol, uHorizonColor, aerial * 0.52);
              float horizonFade = smoothstep(0.012, 0.095, dir.y);
              col = mix(col, cloudCol, coverage * horizonFade * 0.94);
            }
          }
        }
      #endif
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

const SOLAR_GLARE_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SOLAR_GLARE_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uGlareIntensity;
  uniform float uOcclusion;
  uniform float uTime;
  varying vec2 vUv;

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 0.98) discard;

    float ang = atan(p.y, p.x);

    // Layer 1: Tight incandescent HDR solar disc core & controlled inner bloom
    float core = exp(-r * 36.0) * 1.25 + exp(-r * 15.0) * 0.52;

    // Layer 2: Warm atmospheric Mie aureole & squint veiling glare
    float edgeMask = pow(max(0.0, 1.0 - r), 3.0);
    float veil = exp(-r * 4.0) * 0.34 + edgeMask * 0.12;

    // Layer 3: Subtle organic radial diffraction/crepuscular fan spokes (boosted on partial occlusion)
    float s1 = 0.5 + 0.5 * sin(ang * 6.0 + uTime * 0.08 + sin(ang * 3.0 - 0.7) * 0.45);
    float s2 = 0.5 + 0.5 * sin(ang * 11.0 - uTime * 0.05 + 1.4);
    float s3 = 0.5 + 0.5 * cos(ang * 17.0 + uTime * 0.03);
    float spokePattern = pow(s1 * 0.55 + s2 * 0.30 + s3 * 0.15, 2.2);
    float rayWindow = smoothstep(0.03, 0.13, r) * (1.0 - smoothstep(0.30, 0.90, r));
    float partialBoost = 1.0 + 0.85 * sin(clamp(uOcclusion, 0.0, 1.0) * 3.14159265);
    float rays = spokePattern * rayWindow * exp(-r * 2.5) * 0.24 * partialBoost;

    // Smooth outer taper guarantees zero visible quad boundary
    float outerFade = 1.0 - smoothstep(0.66, 0.97, r);
    vec3 coreCol = mix(uColor, vec3(1.0, 0.98, 0.93), 0.72);
    vec3 col = (coreCol * core + uColor * (veil + rays)) * outerFade * uGlareIntensity;
    float lum = max(col.r, max(col.g, col.b));
    if (lum < 0.001) discard;
    gl_FragColor = vec4(col, 1.0);
  }
`;

const SKY_VOLUMETRIC_DEFINES = { VOLUMETRIC_CLOUDS: 1 };

/**
 * High-contrast Mediterranean Aegean lighting:
 *   - Crisp blazing sun (3.3 daylight / 2.9 late afternoon) vs cool deep sky-blue shadows (hemi 0.32, env 0.40)
 *   - #17 PCSS SoftShadows on High only; native crisp 2048 PCFSoftShadowMap on Balanced
 *   - #28 Fast 2-octave volumetric 3D clouds (8 steps Balanced / 12 High / 2D cirrus Low)
 *   - #27 Visible sun disc emitter driving screen-space <GodRays>
 */
export const OCCLUDER_GROUP_NAMES = [
  'feature-agora',
  'feature-bouleuterion',
  'feature-mosaics-house',
  'feature-south-agora',
  'feature-theatre',
  'fortifications-and-harbours',
  'feature-housing-terraces',
  'feature-zeus-precinct',
  'terrain-peninsula-glo30',
  'terrain-distant-glo30',
] as const;

function isMaterialOpaque(mat: THREE.Material | THREE.Material[] | undefined): boolean {
  if (!mat) return false;
  if (Array.isArray(mat)) {
    return mat.some((m) => isMaterialOpaque(m));
  }
  if ('transparent' in mat && mat.transparent && 'opacity' in mat && typeof mat.opacity === 'number') {
    return mat.opacity >= 0.85;
  }
  return true;
}

export function SceneLighting({ lightingPreset, qualityPreset, onSunMeshReady }: SceneLightingProps) {
  const { gl, scene } = useThree();
  const godRaysParams = useIasosStore((s) => s.godRaysParams);
  const dofEnabled = useIasosStore((s) => s.dofEnabled);
  const cameraMode = useIasosStore((s) => s.cameraMode);
  const historicalLayer = useIasosStore((s) => s.historicalLayer);
  const evidenceOverlay = useIasosStore((s) => s.evidenceOverlay);
  const reducedMotion = useIasosStore((s) => s.settings.reducedMotion);
  const worldReady = useIasosStore((s) => s.worldReady);
  const godRaysCfg = useMemo(
    () => computeEffectiveGodRaysConfig(godRaysParams, qualityPreset, lightingPreset),
    [godRaysParams, qualityPreset, lightingPreset]
  );
  const presetCfg = getLightingPresetConfig(lightingPreset);
  const isAfternoon = lightingPreset === 'late_afternoon';
  const isNight = presetCfg.isNight;
  const sunPos: [number, number, number] = presetCfg.sunPos;
  const sunDir = useMemo(
    () => new THREE.Vector3(sunPos[0], sunPos[1], sunPos[2]).normalize(),
    [sunPos[0], sunPos[1], sunPos[2]]
  );
  const sunFarPos = useMemo(
    () => [sunDir.x * 3200, sunDir.y * 3200, sunDir.z * 3200] as [number, number, number],
    [sunDir]
  );

  // Bake static 2-bounce irradiance volumes + dynamic SH light probe per lighting/quality preset
  const giResult = useMemo(
    () => bakeGiVolumes(lightingPreset, qualityPreset),
    [lightingPreset, qualityPreset]
  );

  useEffect(() => {
    if (giResult.civic && giResult.villa) {
      giCivicUpTex.value = giResult.civic.upTex;
      giCivicSideTex.value = giResult.civic.sideTex;
      giVillaUpTex.value = giResult.villa.upTex;
      giVillaSideTex.value = giResult.villa.sideTex;
      giUseVolume.value = 1.0;
    } else {
      resetGiFallbackTextures();
      giUseVolume.value = 0.0;
    }
    giSunBounceCol.value.copy(giResult.sunBounceColor);
    giSkyBounceCol.value.copy(giResult.skyBounceColor);
    giSeaBounceCol.value.copy(giResult.seaBounceColor);
    return () => {
      resetGiFallbackTextures();
      giUseVolume.value = 0.0;
      giResult.dispose();
    };
  }, [giResult]);

  // Dynamic single-pass ACES & calibrated exposure sync (matches App.tsx useComposer rule)
  useEffect(() => {
    const rawGeo =
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('rawGeo') === '1';
    const useComposer =
      (qualityPreset === 'high' ||
        (qualityPreset === 'balanced' && dofEnabled && cameraMode === 'drone')) &&
      !rawGeo;
    gl.toneMapping = useComposer ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
    gl.toneMappingExposure = presetCfg.exposure;
  }, [gl, qualityPreset, dofEnabled, cameraMode, presetCfg.exposure]);

  const shadowMapSize = qualityPreset === 'high' ? 2048 : 1024;
  const skyMatRef = useRef<THREE.ShaderMaterial>(null);
  const dirLightRef = useRef<THREE.DirectionalLight>(null);
  const dirTargetRef = useRef<THREE.Object3D>(null);
  const lastShadowFocusRef = useRef<[number, number]>([NaN, NaN]);
  useEffect(() => { lastShadowFocusRef.current = [NaN, NaN]; }, [sunDir]);
  const lastShadowRadiusRef = useRef(120);
  const lastShadowEpochRef = useRef(shadowDirtyEpoch);
  const warmShadowFramesRef = useRef(3);

  // Dirty-flag shadow map updates on balanced/low so stationary/snapped frames skip depth pass
  useEffect(() => {
    const auto = qualityPreset === 'high';
    gl.shadowMap.autoUpdate = auto;
    gl.shadowMap.needsUpdate = true;
    warmShadowFramesRef.current = 3;
    return () => {
      gl.shadowMap.autoUpdate = true;
    };
  }, [gl, qualityPreset, lightingPreset, historicalLayer, evidenceOverlay, worldReady]);
  const sunMeshRef = useRef<THREE.Mesh>(null);
  const sunMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const glareMeshRef = useRef<THREE.Mesh>(null);
  const glareMatRef = useRef<THREE.ShaderMaterial>(null);

  useEffect(() => {
    if (dirLightRef.current && dirTargetRef.current) {
      dirLightRef.current.target = dirTargetRef.current;
    }
  }, []);
  const sunCoreColor = useMemo(
    () =>
      isNight
        ? new THREE.Color(0.95, 1.08, 1.32)
        : lightingPreset === 'sunrise'
          ? new THREE.Color(1.48, 1.12, 0.82)
          : isAfternoon
            ? new THREE.Color(1.45, 1.28, 0.98)
            : new THREE.Color(1.6, 1.55, 1.42),
    [isNight, isAfternoon, lightingPreset]
  );
  const scratchFwd = useMemo(() => new THREE.Vector3(), []);
  const scratchSunWorld = useMemo(() => new THREE.Vector3(), []);
  const scratchSunRight = useMemo(() => new THREE.Vector3(), []);
  const scratchSunUp = useMemo(() => new THREE.Vector3(), []);
  const scratchShadowTarget = useMemo(() => new THREE.Vector3(), []);
  const scratchRayDir = useMemo(() => new THREE.Vector3(), []);
  const scratchWorldUp = useMemo(() => new THREE.Vector3(0, 1, 0), []);
  const raycasterRef = useRef<THREE.Raycaster | null>(null);
  const occTargetRef = useRef(1);
  const occSmoothRef = useRef(1);
  const lastCamPosRef = useRef(new THREE.Vector3(Infinity, Infinity, Infinity));
  const lastRayCamRef = useRef(new THREE.Vector3(Infinity, Infinity, Infinity));
  const lastRaySunRef = useRef(new THREE.Vector3(Infinity, Infinity, Infinity));
  const rayAgeRef = useRef(1);

  const glareUniforms = useMemo(
    () => ({
      uColor: { value: new THREE.Color('#ffc478') },
      uGlareIntensity: { value: 0 },
      uOcclusion: { value: 1 },
      uTime: { value: 0 },
    }),
    []
  );
  const glareColor = useMemo(
    () =>
      lightingPreset === 'sunrise'
        ? '#ffae68'
        : isAfternoon
          ? '#ffc478'
          : '#fff1d4',
    [lightingPreset, isAfternoon]
  );

  useEffect(() => {
    onSunMeshReady?.(sunMeshRef.current);
    return () => onSunMeshReady?.(null);
  }, [onSunMeshReady]);

  const cloudNoiseTex = useMemo(() => createSeamlessCloudNoiseTexture(512), []);
  useEffect(() => () => cloudNoiseTex.dispose(), [cloudNoiseTex]);

  const skyUniforms = useMemo(
    () => ({
      uZenithColor: { value: new THREE.Color(presetCfg.skyZenith) },
      uMidColor: { value: new THREE.Color(presetCfg.skyMid) },
      uHorizonColor: { value: new THREE.Color(presetCfg.skyHorizon) },
      uSunDir: { value: new THREE.Vector3(...presetCfg.sunPos).normalize() },
      uSunColor: { value: new THREE.Color(presetCfg.sunColor) },
      uTime: { value: 0 },
      uQuality: { value: 1 },
      uIsNight: { value: isNight ? 1 : 0 },
      uCloudNoise: { value: cloudNoiseTex },
    }),
    [cloudNoiseTex]
  );

  useFrame(({ camera }, delta) => {
    houseInteriorGlow.value = presetCfg.interiorGlow;
    if (!reducedMotion) houseInteriorTime.value += Math.min(delta, 0.05);
    const m = skyMatRef.current;
    if (m) {
      m.uniforms.uTime.value += delta;
      enhSunDir.value.copy(sunDir);
      m.uniforms.uQuality.value =
        qualityPreset === 'high' ? 2 : qualityPreset === 'low' ? 0 : 1;
      m.uniforms.uIsNight.value = presetCfg.isNight ? 1.0 : 0.0;
      m.uniforms.uZenithColor.value.set(presetCfg.skyZenith);
      m.uniforms.uMidColor.value.set(presetCfg.skyMid);
      m.uniforms.uHorizonColor.value.set(presetCfg.skyHorizon);
      m.uniforms.uSunDir.value.copy(sunDir);
      m.uniforms.uSunColor.value.set(presetCfg.sunColor);
    }

    // Fade the additive HDR sun emitter smoothly as the sun approaches/exits the viewport
    // AND geometrically occlude it with a 5-ray sun-disc bundle whenever any opaque roof,
    // house, wall, or hillside sits along sunDir (even through instanced houses).
    camera.getWorldDirection(scratchFwd);
    // Altitude-scaled continuous directional shadow frustum: razor-sharp ±120 m in Walk mode,
    // unbroken full-peninsula fortification-wall shadows when zoomed out in Overview!
    const light = dirLightRef.current;
    const target = dirTargetRef.current;
    if (light && target) {
      const camAlt = Math.max(0, camera.position.y - 14);
      let radius = lastShadowRadiusRef.current;
      // Altitude hysteresis (±8 m) prevents sudden shadow-cascade jumps while cruising near boundaries
      if (radius < 240 && camAlt > 43) radius = 240;
      if (radius < 380 && camAlt > 118) radius = 380;
      if (radius < 520 && camAlt > 248) radius = 520;
      if (radius > 380 && camAlt < 232) radius = 380;
      if (radius > 240 && camAlt < 102) radius = 240;
      if (radius > 120 && camAlt < 27) radius = 120;

      let rawFx: number;
      let rawFz: number;
      if (camAlt < 35) {
        rawFx = camera.position.x + scratchFwd.x * 28;
        rawFz = camera.position.z + scratchFwd.z * 28;
      } else {
        const tHit = scratchFwd.y < -0.08 ? Math.min(550, (14 - camera.position.y) / scratchFwd.y) : 140;
        rawFx = camera.position.x + scratchFwd.x * tHit;
        rawFz = camera.position.z + scratchFwd.z * tHit;
      }

      // Snap frustum center in light-space texel increments so edges never crawl/ripple during pans
      scratchSunRight.crossVectors(scratchWorldUp, sunDir).normalize();
      scratchSunUp.crossVectors(sunDir, scratchSunRight).normalize();
      const texelSnap = ((2 * radius) / shadowMapSize) * 2;
      scratchShadowTarget.set(rawFx, 14, rawFz);
      const uSnap = Math.round(scratchShadowTarget.dot(scratchSunRight) / texelSnap) * texelSnap;
      const vSnap = Math.round(scratchShadowTarget.dot(scratchSunUp) / texelSnap) * texelSnap;
      const wProj = scratchShadowTarget.dot(sunDir);

      const radiusChanged = radius !== lastShadowRadiusRef.current;
      if (radiusChanged) {
        lastShadowRadiusRef.current = radius;
        light.shadow.camera.left = -radius;
        light.shadow.camera.right = radius;
        light.shadow.camera.top = radius;
        light.shadow.camera.bottom = -radius;
        light.shadow.camera.near = 20;
        light.shadow.camera.far = Math.max(460, radius * 3.1);
        light.shadow.camera.updateProjectionMatrix();
      }
      const focusUnset =
        !Number.isFinite(lastShadowFocusRef.current[0]) ||
        !Number.isFinite(lastShadowFocusRef.current[1]);
      let shadowChanged = false;
      if (
        focusUnset ||
        radiusChanged ||
        Math.abs(uSnap - lastShadowFocusRef.current[0]) > 0.01 ||
        Math.abs(vSnap - lastShadowFocusRef.current[1]) > 0.01
      ) {
        shadowChanged = true;
        lastShadowFocusRef.current[0] = uSnap;
        lastShadowFocusRef.current[1] = vSnap;
        scratchShadowTarget
          .set(0, 0, 0)
          .addScaledVector(scratchSunRight, uSnap)
          .addScaledVector(scratchSunUp, vSnap)
          .addScaledVector(sunDir, wProj);
        const lightDist = Math.max(210, radius * 1.45);
        target.position.copy(scratchShadowTarget);
        target.updateMatrixWorld();
        light.position.copy(scratchShadowTarget).addScaledVector(sunDir, lightDist);
      }
      if (qualityPreset !== 'high') {
        const epochChanged = shadowDirtyEpoch !== lastShadowEpochRef.current;
        if (epochChanged) lastShadowEpochRef.current = shadowDirtyEpoch;
        if (shadowChanged || epochChanged || warmShadowFramesRef.current > 0) {
          gl.shadowMap.needsUpdate = true;
          if (warmShadowFramesRef.current > 0) warmShadowFramesRef.current -= 1;
        }
      }
    }

    const sunMat = sunMatRef.current;
    if (sunMat) {
      // Anchor the emitter relative to the camera so it matches infinite sunDir (zero parallax vs. sky & raycaster!)
      scratchSunWorld.copy(camera.position).addScaledVector(sunDir, 3200);
      if (sunMeshRef.current) {
        sunMeshRef.current.position.copy(scratchSunWorld);
      }
      scratchSunWorld.project(camera);
      const fade = computeSunScreenFade(
        scratchFwd,
        sunDir,
        scratchSunWorld.x,
        scratchSunWorld.y,
        scratchSunWorld.z
      );

      const movedDistSq = camera.position.distanceToSquared(lastCamPosRef.current);
      const movedSinceRaySq = camera.position.distanceToSquared(lastRayCamRef.current);
      const sunChanged = sunDir.distanceToSquared(lastRaySunRef.current) > 1e-4;
      const isInitialFrame = !Number.isFinite(lastCamPosRef.current.x);
      rayAgeRef.current += delta;

      let raycastUpdated = false;
      if (!isNight && fade > 0.02 && godRaysCfg.enabled) {
        // Decoupled from EffectComposer so Balanced gets native throttled occlusion + glare
        const needsRay =
          !Number.isFinite(lastRayCamRef.current.x) ||
          movedDistSq > 1.0 ||
          (rayAgeRef.current >= 0.18 && (movedSinceRaySq > 0.25 || sunChanged)) ||
          rayAgeRef.current > 0.65;
        if (needsRay) {
          lastRayCamRef.current.copy(camera.position);
          lastRaySunRef.current.copy(sunDir);
          rayAgeRef.current = 0;
          raycastUpdated = true;

          if (!raycasterRef.current) {
            raycasterRef.current = new THREE.Raycaster();
            raycasterRef.current.near = 0.25;
            raycasterRef.current.far = 420;
          }
          const nearTheatre = Math.hypot(camera.position.x - 201, camera.position.z - 150) < 95;
          const occluders: THREE.Object3D[] = [];
          for (const name of OCCLUDER_GROUP_NAMES) {
            if (
              name === 'terrain-peninsula-glo30' ||
              name === 'terrain-distant-glo30' ||
              name === 'feature-housing-terraces'
            ) continue;
            if (name === 'feature-theatre' && !nearTheatre) continue;
            const obj = scene.getObjectByName(name);
            if (obj && obj.visible) occluders.push(obj);
          }

          scratchSunRight.crossVectors(sunDir, scratchWorldUp);
          if (scratchSunRight.lengthSq() < 1e-6) scratchSunRight.set(1, 0, 0);
          scratchSunRight.normalize();
          scratchSunUp.crossVectors(scratchSunRight, sunDir).normalize();

          const sampleIndices =
            qualityPreset === 'high'
              ? [0, 1, 2, 3, 4, 5, 6, 7, 8]
              : BALANCED_SUN_DISC_SAMPLE_INDICES;
          let unblockedCount = 0;
          for (let si = 0; si < sampleIndices.length; si++) {
            const [ox, oy] = SUN_DISC_SAMPLE_OFFSETS[sampleIndices[si]];
            scratchRayDir
              .copy(sunDir)
              .addScaledVector(scratchSunRight, ox)
              .addScaledVector(scratchSunUp, oy)
              .normalize();

            let blocked = isTerrainBlockingSun(camera.position, scratchRayDir);
            if (!blocked && occluders.length > 0) {
              raycasterRef.current.camera = camera;
              raycasterRef.current.set(camera.position, scratchRayDir);
              const hits = raycasterRef.current.intersectObjects(occluders, true);
              for (let i = 0; i < hits.length; i++) {
                const hObj = hits[i].object;
                if (!hObj.visible) continue;
                if (hObj instanceof THREE.Mesh && isMaterialOpaque(hObj.material)) {
                  blocked = true;
                  break;
                }
              }
            }
            if (!blocked) unblockedCount += 1;
          }
          occTargetRef.current = unblockedCount / sampleIndices.length;
        }
      } else {
        occTargetRef.current = 0;
      }

      const teleported = isInitialFrame || movedDistSq > 1.0 || (raycastUpdated && isInitialFrame);
      occSmoothRef.current = stepSunOcclusion(
        occSmoothRef.current,
        occTargetRef.current,
        delta,
        teleported
      );
      lastCamPosRef.current.copy(camera.position);

      const effectiveFade = !isNight && godRaysCfg.screenSpaceEnabled ? fade * occSmoothRef.current : 0;
      if (effectiveFade <= 0.015) {
        sunMat.color.setRGB(0, 0, 0);
        sunMat.opacity = 0;
        if (sunMeshRef.current) sunMeshRef.current.visible = false;
      } else {
        sunMat.color.copy(sunCoreColor).multiplyScalar(effectiveFade);
        sunMat.opacity = effectiveFade;
        if (sunMeshRef.current) sunMeshRef.current.visible = true;
      }

      // Balanced-native 1-quad linear-HDR solar glare & crepuscular fan billboard
      const glareMesh = glareMeshRef.current;
      const glareMat = glareMatRef.current;
      if (glareMesh && glareMat) {
        const composerActive =
          qualityPreset === 'high' ||
          (qualityPreset === 'balanced' && dofEnabled && cameraMode === 'drone');
        const presetWeight =
          lightingPreset === 'sunrise' ? 0.92 : isAfternoon ? 0.88 : 0.62;
        const viewSunDot = scratchFwd.dot(sunDir);
        const glareIntensity =
          godRaysCfg.enabled && !isNight
            ? computeSolarGlareIntensity(
                viewSunDot,
                occSmoothRef.current,
                isNight,
                presetWeight * (composerActive ? 0.55 : 1.0),
                godRaysParams.scatteringIntensity
              )
            : 0;
        if (glareIntensity <= 0.002) {
          glareMesh.visible = false;
        } else {
          glareMesh.visible = true;
          glareMesh.position.copy(camera.position).addScaledVector(sunDir, 240);
          glareMesh.quaternion.copy(camera.quaternion);
          glareMat.uniforms.uColor.value.set(glareColor);
          glareMat.uniforms.uGlareIntensity.value = glareIntensity;
          glareMat.uniforms.uOcclusion.value = occSmoothRef.current;
          if (!reducedMotion) glareMat.uniforms.uTime.value += delta;
        }
      }
    }
  });

  return (
    <>
      {/* #17 PCSS Soft Shadows on High only; native crisp 2048 PCFSoftShadowMap on Balanced */}
      {qualityPreset === 'high' && <SoftShadows size={12} samples={10} focus={0.18} />}

      <color attach="background" args={[presetCfg.bgColor]} />

      {/* Render sky dome last in the opaque pass so hardware Early-Z skips occluded pixels */}
      <mesh name="sky-dome" frustumCulled={false} renderOrder={500}>
        <sphereGeometry args={[4800, 40, 24]} />
        <shaderMaterial
          key={qualityPreset === 'high' ? 'sky-high' : 'sky-fast'}
          ref={skyMatRef}
          vertexShader={SKY_VERT}
          fragmentShader={SKY_FRAG}
          uniforms={skyUniforms}
          defines={qualityPreset === 'high' ? SKY_VOLUMETRIC_DEFINES : undefined}
          side={THREE.BackSide}
          depthWrite={false}
        />
      </mesh>

      {/* #27 Additive HDR Sun Core Emitter driving screen-space <GodRays> (never darkens sky dome!) */}
      <mesh ref={sunMeshRef} position={sunFarPos} name="godrays-sun-emitter">
        <sphereGeometry args={[28, 16, 16]} />
        <meshBasicMaterial
          ref={sunMatRef}
          color={sunCoreColor}
          blending={THREE.AdditiveBlending}
          transparent
          opacity={1}
          depthTest
          depthWrite={false}
          toneMapped={false}
          fog={false}
        />
      </mesh>

      {/* R10 Balanced-native 1-quad linear-HDR Solar Glare & Crepuscular Ray Billboard */}
      <mesh
        ref={glareMeshRef}
        name="solar-glare-billboard"
        scale={260}
        frustumCulled={false}
        renderOrder={650}
        visible={false}
      >
        <planeGeometry args={[2, 2]} />
        <shaderMaterial
          ref={glareMatRef}
          vertexShader={SOLAR_GLARE_VERT}
          fragmentShader={SOLAR_GLARE_FRAG}
          uniforms={glareUniforms}
          blending={THREE.AdditiveBlending}
          transparent
          depthTest={false}
          depthWrite={false}
          toneMapped={false}
          fog={false}
        />
      </mesh>

      <fog attach="fog" args={[presetCfg.fogColor, isNight ? 360 : 440, isNight ? 2100 : 2650]} />

      {/* Dynamic L2 SH light probe dialed down to avoid double-counting with IBL + GI volumes */}
      <lightProbe args={[giResult.probeSh, presetCfg.probeIntensity]} />

      {/* Scene-matched IBL rebalanced to preserve crisp Aegean light-vs-shadow contrast */}
      {isNight ? (
        <Environment resolution={qualityPreset === 'high' ? 256 : 128} frames={1} environmentIntensity={presetCfg.envIntensity}>
          <Lightformer form="ring" intensity={0.85} color="#0a1830" position={[0, 18, 0]} rotation={[Math.PI / 2, 0, 0]} scale={28} />
          <Lightformer form="ring" intensity={0.95} color="#1d3556" position={[0, 6, 0]} rotation={[Math.PI / 2, 0, 0]} scale={38} />
          <Lightformer form="circle" intensity={2.4} color="#a4c6f5" position={[sunDir.x * 24, sunDir.y * 24, sunDir.z * 24]} scale={6.5} />
          <Lightformer form="rect" intensity={0.65} color="#0c263d" position={[0, 0.2, -20]} scale={[48, 8, 1]} />
          <Lightformer form="rect" intensity={0.28} color="#1e2432" position={[0, -6, 0]} rotation={[-Math.PI / 2, 0, 0]} scale={[44, 44, 1]} />
        </Environment>
      ) : lightingPreset === 'sunrise' ? (
        <Environment resolution={qualityPreset === 'high' ? 256 : 128} frames={1} environmentIntensity={presetCfg.envIntensity}>
          <Lightformer form="ring" intensity={1.1} color="#2c446c" position={[0, 18, 0]} rotation={[Math.PI / 2, 0, 0]} scale={28} />
          <Lightformer form="ring" intensity={1.4} color="#c48a86" position={[0, 8, 0]} rotation={[Math.PI / 2, 0, 0]} scale={36} />
          <Lightformer form="ring" intensity={1.7} color="#f5b988" position={[0, 1.5, 0]} rotation={[Math.PI / 2, 0, 0]} scale={46} />
          <Lightformer form="circle" intensity={3.1} color="#ffd09a" position={[sunDir.x * 24, sunDir.y * 24, sunDir.z * 24]} scale={7.5} />
          <Lightformer form="rect" intensity={1.05} color="#1e4b66" position={[0, 0.2, -20]} scale={[48, 8, 1]} />
          <Lightformer form="rect" intensity={0.65} color="#7c5c4a" position={[0, -6, 0]} rotation={[-Math.PI / 2, 0, 0]} scale={[44, 44, 1]} />
        </Environment>
      ) : isAfternoon ? (
        <Environment resolution={qualityPreset === 'high' ? 256 : 128} frames={1} environmentIntensity={0.42}>
          <Lightformer
            form="ring"
            intensity={1.25}
            color="#233b69"
            position={[0, 18, 0]}
            rotation={[Math.PI / 2, 0, 0]}
            scale={28}
          />
          <Lightformer
            form="ring"
            intensity={1.45}
            color="#b8886e"
            position={[0, 8, 0]}
            rotation={[Math.PI / 2, 0, 0]}
            scale={36}
          />
          <Lightformer
            form="ring"
            intensity={1.65}
            color="#ebb17a"
            position={[0, 1.5, 0]}
            rotation={[Math.PI / 2, 0, 0]}
            scale={46}
          />
          <Lightformer
            form="circle"
            intensity={3.0}
            color="#ffd699"
            position={[sunDir.x * 24, sunDir.y * 24, sunDir.z * 24]}
            scale={7.5}
          />
          <Lightformer
            form="rect"
            intensity={1.15}
            color="#185068"
            position={[0, 0.2, -20]}
            scale={[48, 8, 1]}
          />
          <Lightformer
            form="rect"
            intensity={0.75}
            color="#8c7050"
            position={[0, -6, 0]}
            rotation={[-Math.PI / 2, 0, 0]}
            scale={[44, 44, 1]}
          />
        </Environment>
      ) : (
        <Environment
          files={`${import.meta.env.BASE_URL}textures/sky_kloofendal_1k.hdr`}
          environmentRotation={[0, 1.15, 0]}
          environmentIntensity={0.20}
        />
      )}

      {/* High-contrast Aegean lighting across sunrise, daylight, dusk, and full moon */}
      <hemisphereLight args={[presetCfg.hemiSky, presetCfg.hemiGround, presetCfg.hemiIntensity]} />
      <object3D ref={dirTargetRef} position={[0, 14, 0]} />
      <directionalLight
        ref={dirLightRef}
        position={[sunPos[0] + 18, sunPos[1], sunPos[2] - 18]}
        intensity={presetCfg.dirIntensity}
        color={presetCfg.dirColor}
        castShadow
        shadow-mapSize-width={shadowMapSize}
        shadow-mapSize-height={shadowMapSize}
        shadow-camera-left={-120}
        shadow-camera-right={120}
        shadow-camera-top={120}
        shadow-camera-bottom={-120}
        shadow-camera-near={20}
        shadow-camera-far={460}
        shadow-bias={-0.00035}
        shadow-normalBias={0.038}
      />
    </>
  );
}
