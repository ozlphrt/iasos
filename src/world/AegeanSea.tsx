import { DAYLIGHT_SUN, getLightingPresetConfig } from './sunDirection.ts';
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  sampleRawDemHeight,
  sampleTerrainHeight,
  SEA_LEVEL_Y,
  TERRAIN_MAX_X,
  TERRAIN_MAX_Z,
  TERRAIN_MIN_X,
  TERRAIN_MIN_Z,
} from './terrain.ts';
import type { LightingPreset, QualityPreset, ShorelineMode } from '../state/useIasosStore.ts';

const SEA_MIN_X = -850;
const SEA_MAX_X = 900;
const SEA_MIN_Z = -1250;
const SEA_MAX_Z = 950;

const EDT_INF = 1e12;

function edt1d(
  f: Float64Array,
  n: number,
  spacingSq: number,
  d: Float64Array,
  v: Int32Array,
  z: Float64Array
) {
  let k = -1;
  for (let q = 0; q < n; q++) {
    if (f[q] >= EDT_INF * 0.5) continue;
    if (k < 0) {
      k = 0;
      v[0] = q;
      z[0] = -Infinity;
      z[1] = Infinity;
      continue;
    }
    let s = 0;
    while (k >= 0) {
      const r = v[k];
      s =
        (f[q] + q * q * spacingSq - (f[r] + r * r * spacingSq)) /
        (2 * (q - r) * spacingSq);
      if (s <= z[k]) {
        k--;
      } else {
        break;
      }
    }
    k++;
    v[k] = q;
    z[k] = k === 0 ? -Infinity : s;
    z[k + 1] = Infinity;
  }
  if (k < 0) {
    for (let q = 0; q < n; q++) d[q] = EDT_INF;
    return;
  }
  let idx = 0;
  for (let q = 0; q < n; q++) {
    while (z[idx + 1] < q) idx++;
    const r = v[idx];
    const diff = q - r;
    d[q] = diff * diff * spacingSq + f[r];
  }
}

function smooth01(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/**
 * Replaces inconsistent near/distant DEM seabed depths with a continuous,
 * isotropic Euclidean distance-to-shore bathymetry profile (Felzenszwalb-Huttenlocher 2-pass EDT).
 * Land cells (rawH >= 0) are preserved verbatim to keep the exact coastline contour.
 */
export function computeSeamlessBathymetry(
  rawHeights: Float32Array,
  cols: number,
  rows: number,
  stepX: number,
  stepZ: number
): Float32Array {
  const count = cols * rows;
  const distSq = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    distSq[i] = rawHeights[i] >= 0 ? 0 : EDT_INF;
  }

  const maxN = Math.max(cols, rows);
  const f = new Float64Array(maxN);
  const d = new Float64Array(maxN);
  const v = new Int32Array(maxN);
  const z = new Float64Array(maxN + 1);

  // Pass 1: horizontal (X) with stepX^2
  const stepXSq = stepX * stepX;
  for (let r = 0; r < rows; r++) {
    const off = r * cols;
    for (let c = 0; c < cols; c++) f[c] = distSq[off + c];
    edt1d(f, cols, stepXSq, d, v, z);
    for (let c = 0; c < cols; c++) distSq[off + c] = d[c];
  }

  // Pass 2: vertical (Z) with stepZ^2
  const stepZSq = stepZ * stepZ;
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) f[r] = distSq[r * cols + c];
    edt1d(f, rows, stepZSq, d, v, z);
    for (let r = 0; r < rows; r++) distSq[r * cols + c] = d[r];
  }

  const out = new Float32Array(count);
  const shoreBlendDist = Math.max(stepX, stepZ) * 1.4;
  for (let r = 0; r < rows; r++) {
    const wz = r * stepZ;
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      const rawH = rawHeights[idx];
      if (rawH >= 0) {
        out[idx] = rawH;
        continue;
      }
      const rawDistSq = distSq[idx];
      const distM = rawDistSq >= EDT_INF * 0.5 ? 200 : Math.sqrt(rawDistSq);
      let depth: number;
      if (distM <= 32) {
        depth = 3.0 * smooth01(0, 32, distM);
      } else if (distM <= 95) {
        depth = 3.0 + 3.8 * smooth01(32, 95, distM);
      } else {
        depth = Math.min(11.5, 6.8 + (distM - 95) * 0.025);
      }
      // Subtle deterministic shoal variation away from the immediate shoreline
      const wx = c * stepX;
      const shoalNoise =
        Math.sin(wx * 0.043 + wz * 0.031) * 0.55 +
        Math.cos(wx * 0.079 - wz * 0.067 + 1.4) * 0.45;
      depth += shoalNoise * 0.32 * smooth01(6, 28, distM);
      // Silky sub-pixel transition right along the coastline
      if (distM < shoreBlendDist) {
        const w = smooth01(0, shoreBlendDist, distM);
        const clampedRawDepth = Math.min(1.5, Math.max(0.02, -rawH));
        depth = clampedRawDepth * (1 - w) + depth * w;
      }
      out[idx] = -Math.max(0.02, depth);
    }
  }
  return out;
}

interface AegeanSeaProps {
  qualityPreset: QualityPreset;
  lightingPreset: LightingPreset;
  shorelineMode: ShorelineMode;
}

const VERT = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uQuality;
  uniform float uSeaY;
  uniform sampler2D uDemTex;
  uniform sampler2D uFlowTex; // #23 Coastal flow map (R=fx, G=fz, B=speed)
  uniform vec4 uDemBounds; // minX, maxX, minZ, maxZ
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uDeepColor;
  uniform vec3 uMidColor;
  uniform vec3 uShallowColor;
  uniform vec3 uSkyColor;
  uniform vec3 uFogColor;
  uniform float uFireScale;
  varying vec3 vWorldPos;

  // Sin-free Dave Hoskins hash — eliminates diagonal periodic interference across the Aegean
  float wHash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  vec3 wNoiseDeriv(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
    float a = wHash(i);
    float b = wHash(i + vec2(1.0, 0.0));
    float c = wHash(i + vec2(0.0, 1.0));
    float d = wHash(i + vec2(1.0, 1.0));
    float k1 = b - a;
    float k2 = c - a;
    float k3 = a - b - c + d;
    return vec3(a + k1 * u.x + k2 * u.y + k3 * u.x * u.y, du * vec2(k1 + k3 * u.y, k2 + k3 * u.x));
  }

  float wNoise(vec2 p) {
    return wNoiseDeriv(p).x;
  }

  float wFbm(vec2 p) {
    mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 3; i++) {
      v += a * wNoise(p);
      p = rot * p * 2.07 + vec2(13.1, 7.7);
      a *= 0.5;
    }
    return v;
  }

  // 5 aperiodic rotated C2 analytical-gradient wave octaves + wind-gust cat's-paws & Nyquist fade
  vec3 waveNormal(vec2 p, float t, float dist) {
    float gust = 0.52 + 0.78 * smoothstep(0.28, 0.78, wFbm(p * 0.0085 + vec2(t * 0.012, -t * 0.008)));
    vec2 grad = vec2(0.0);

    // Octave 0: macro swell (anisotropic wind stretch)
    float w0 = gust * (1.0 - smoothstep(450.0, 2200.0, dist) * 0.70);
    vec2 s0 = vec2(1.0, 1.55) * 0.032;
    vec3 n0 = wNoiseDeriv(p * s0 + vec2(t * 0.14, -t * 0.09));
    grad += n0.yz * s0 * (0.048 / 0.032) * w0;

    // Octave 1: medium swell (rotated 37 deg)
    float w1 = gust * (1.0 - smoothstep(180.0, 850.0, dist));
    if (w1 > 0.002) {
      mat2 r1 = mat2(0.7986, 0.6018, -0.6018, 0.7986);
      mat2 r1T = mat2(0.7986, -0.6018, 0.6018, 0.7986);
      vec3 n1 = wNoiseDeriv(r1 * p * 0.085 + vec2(-t * 0.24, t * 0.16) + vec2(17.3, -9.1));
      grad += (r1T * n1.yz) * 0.056 * w1;
    }

    // Octave 2: wind chop (rotated 79 deg)
    float w2 = gust * (1.0 - smoothstep(85.0, 360.0, dist));
    if (w2 > 0.002) {
      mat2 r2 = mat2(0.1908, 0.9816, -0.9816, 0.1908);
      mat2 r2T = mat2(0.1908, -0.9816, 0.9816, 0.1908);
      vec3 n2 = wNoiseDeriv(r2 * p * 0.21 + vec2(t * 0.38, t * 0.22) + vec2(-5.4, 23.8));
      grad += (r2T * n2.yz) * 0.054 * w2;
    }

    // Octave 3: fine ripples (rotated 127 deg; Balanced/High only)
    if (uQuality >= 0.5 && dist < 130.0) {
      float w3 = gust * (1.0 - smoothstep(24.0, 125.0, dist));
      mat2 r3 = mat2(-0.6018, 0.7986, -0.7986, -0.6018);
      mat2 r3T = mat2(-0.6018, -0.7986, 0.7986, -0.6018);
      vec3 n3 = wNoiseDeriv(r3 * p * 0.52 + vec2(-t * 0.52, -t * 0.35) + vec2(11.7, 31.2));
      grad += (r3T * n3.yz) * 0.044 * w3;
    }

    // Octave 4: capillary glints (rotated 163 deg; High only)
    if (uQuality > 1.5 && dist < 65.0) {
      float w4 = gust * (1.0 - smoothstep(10.0, 62.0, dist));
      mat2 r4 = mat2(-0.9563, 0.2924, -0.2924, -0.9563);
      mat2 r4T = mat2(-0.9563, -0.2924, 0.2924, -0.9563);
      vec3 n4 = wNoiseDeriv(r4 * p * 1.28 + vec2(t * 0.68, -t * 0.49) + vec2(-29.1, 6.4));
      grad += (r4T * n4.yz) * 0.024 * w4;
    }

    return normalize(vec3(-grad.x, 1.0, -grad.y));
  }

  float sampleDepth(vec2 xz) {
    vec2 uv = (xz - uDemBounds.xz) / (uDemBounds.yw - uDemBounds.xz);
    if (uv.x <= 0.0 || uv.x >= 1.0 || uv.y <= 0.0 || uv.y >= 1.0) {
      return 11.5;
    }
    float edge = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
    float edgeW = smoothstep(0.0, 0.04, edge);
    float terrH = texture2D(uDemTex, uv).r; // seamless EDT bathymetry covering peninsula & northern shore
    return mix(11.5, uSeaY - terrH, edgeW);
  }

  vec2 sampleFlow(vec2 xz) {
    vec2 uv = (xz - uDemBounds.xz) / (uDemBounds.yw - uDemBounds.xz);
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
      return vec2(0.18, 0.12);
    }
    vec3 f = texture2D(uFlowTex, uv).rgb;
    vec2 dir = f.rg * 2.0 - 1.0;
    return dir * (0.25 + f.b * 0.95);
  }

  float segDist2D(vec2 p, vec2 a, vec2 b) {
    vec2 pa = p - a, ba = b - a;
    float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-4), 0.0, 1.0);
    return length(pa - ba * h);
  }

  void main() {
    float depth = sampleDepth(vWorldPos.xz);
    float rubbleWarp = (wFbm(vWorldPos.xz * 0.22) - 0.5) * 2.4 + (wFbm(vWorldPos.xz * 0.58 + vec2(7.1, -4.3)) - 0.5) * 0.9;
    float moleD = min(
      segDist2D(vWorldPos.xz, vec2(31.5, 580.0), vec2(106.0, 580.0)),
      segDist2D(vWorldPos.xz, vec2(-162.0, 553.0), vec2(-25.5, 580.0))
    ) + rubbleWarp;
    float pierD = min(
      length(vWorldPos.xz - vec2(31.5, 580.0)),
      length(vWorldPos.xz - vec2(-25.5, 580.0))
    ) + rubbleWarp * 0.85;
    float moleDepth = mix(-0.18, 4.2, smoothstep(2.6, 12.2, moleD));
    float pierDepth = mix(-0.22, 4.2, smoothstep(5.4, 14.5, pierD));
    depth = min(depth, min(moleDepth, pierDepth));
    float dist = length(cameraPosition - vWorldPos);
    float specFade = 1.0 - smoothstep(220.0, 1800.0, dist) * 0.55;
    float distFade = 1.0 - smoothstep(110.0, 620.0, dist) * 0.82;

    // Dual-phase coastal flow-map advection near shore; single aperiodic sample in deep open sea
    vec2 p0 = vWorldPos.xz;
    vec2 p1 = vWorldPos.xz;
    float fBlend = 0.0;
    vec3 N = waveNormal(vWorldPos.xz, uTime, dist);
    if (depth < 5.5) {
      vec2 flowDir = sampleFlow(vWorldPos.xz);
      float fPhase0 = fract(uTime * 0.16);
      float fPhase1 = fract(uTime * 0.16 + 0.5);
      fBlend = abs(2.0 * fPhase0 - 1.0);
      p0 = vWorldPos.xz - flowDir * (fPhase0 - 0.5) * 9.5;
      p1 = vWorldPos.xz - flowDir * (fPhase1 - 0.5) * 9.5;
      float flowWeight = 1.0 - smoothstep(2.5, 5.5, depth);
      vec3 N0 = waveNormal(p0, uTime * 0.95, dist);
      vec3 N1 = waveNormal(p1, uTime * 0.95 + 1.7, dist);
      N = normalize(mix(N, normalize(mix(N0, N1, fBlend)), flowWeight));
    }
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uSunDir);

    // Balanced depth-aware Aegean color ramp (rich blue-teal mid-tone)
    float tMid = smoothstep(0.0, 3.6, depth);
    float tDeep = smoothstep(2.4, 8.8, depth);
    vec3 waterBase = mix(uShallowColor, uMidColor, tMid);
    waterBase = mix(waterBase, uDeepColor, tDeep);

    // Subtle sunlit wave-crest teal subsurface scatter across open water
    float sss =
      pow(max(dot(V, -L + N * 0.45), 0.0), 3.0) *
      smoothstep(0.4, 5.5, depth) *
      (0.35 + 0.65 * clamp(1.0 - N.y, 0.0, 1.0) * 12.0);
    waterBase += vec3(0.05, 0.17, 0.18) * clamp(sss, 0.0, 0.45) * specFade;

    // Restrained shallow-seabed caustics fading smoothly with depth (Balanced/High)
    if (uQuality >= 0.5 && depth > 0.08 && depth < 3.8) {
      float c1 = wFbm(vWorldPos.xz * 0.36 + vec2(uTime * 0.18, -uTime * 0.14));
      float c2 = wFbm(vWorldPos.xz * 0.48 - vec2(uTime * 0.12, uTime * 0.16));
      float caust = pow(clamp(1.0 - abs(c1 - c2) * 3.5, 0.0, 1.0), 2.6);
      float fade = (1.0 - smoothstep(0.8, 3.7, depth)) * smoothstep(0.08, 0.45, depth);
      waterBase += vec3(0.075, 0.155, 0.145) * caust * fade * distFade;
    }

    // Grazing Schlick Fresnel reflection of sky (balanced so Aegean blue-teal stays rich)
    float fresnel = 0.03 + 0.88 * pow(1.0 - max(dot(N, V), 0.0), 4.5);
    vec3 col = mix(waterBase, uSkyColor, clamp(fresnel * 0.62, 0.0, 0.68));

    // Refined sunlight sparkle (no chunky rectangular blotches)
    vec3 H = normalize(L + V);
    float ndh = max(dot(N, H), 0.0);
    float spec = (pow(ndh, 360.0) * 0.90 + pow(ndh, 42.0) * 0.12) * specFade;
    col += uSunColor * spec;

    // R3: Two cheap analytic warm specular beacon water glints for paired Western Harbour molehead towers (night/dusk only)
    if (uFireScale > 0.45 && dist < 950.0 && abs(vWorldPos.z - 580.0) < 185.0 && abs(vWorldPos.x - 3.0) < 215.0) {
      vec3 b1 = vec3(30.9, 12.4, 580.6);
      vec3 b2 = vec3(-24.9, 12.4, 579.4);
      vec3 d1 = b1 - vWorldPos;
      float r1 = length(d1);
      if (r1 < 180.0) {
        vec3 hb1 = normalize(d1 / max(r1, 0.001) + V);
        float s1 = pow(max(dot(N, hb1), 0.0), 42.0) * 0.85 + pow(max(dot(N, hb1), 0.0), 10.0) * 0.18;
        col += vec3(1.0, 0.54, 0.16) * s1 * (1.0 - smoothstep(12.0, 180.0, r1)) * uFireScale * 0.72;
      }
      vec3 d2 = b2 - vWorldPos;
      float r2 = length(d2);
      if (r2 < 180.0) {
        vec3 hb2 = normalize(d2 / max(r2, 0.001) + V);
        float s2 = pow(max(dot(N, hb2), 0.0), 42.0) * 0.85 + pow(max(dot(N, hb2), 0.0), 10.0) * 0.18;
        col += vec3(1.0, 0.54, 0.16) * s2 * (1.0 - smoothstep(12.0, 180.0, r2)) * uFireScale * 0.72;
      }
    }

    // Organic two-scale fBM-broken coastal sea-lap + gentle swash ribbon softening steeper beaches
    float waveLap = sin(vWorldPos.x * 0.19 - vWorldPos.z * 0.17 + uTime * 1.8) * 0.08;
    float surfNoise0 = wFbm(p0 * 0.34);
    float surfNoise1 = wFbm(p1 * 0.34);
    float surfNoiseMacro = wFbm(vWorldPos.xz * 0.08 + vec2(3.7, -1.9));
    float surfNoise = mix(surfNoise0, surfNoise1, fBlend) * 0.72 + surfNoiseMacro * 0.28;
    float surfBreak = smoothstep(0.34, 0.74, surfNoise);
    float foamEdge = (1.0 - smoothstep(0.04, 0.92, depth + waveLap)) * smoothstep(-0.03, 0.14, depth);
    float swashWave = pow(max(0.0, sin(depth * 7.5 - uTime * 2.1 + surfNoise * 4.2)), 4.0)
                    * (1.0 - smoothstep(0.20, 1.35, depth)) * smoothstep(0.06, 0.28, depth);
    float foam = clamp(foamEdge * surfBreak + swashWave * surfBreak * 0.55, 0.0, 1.0);
    col = mix(col, vec3(0.90, 0.94, 0.96), foam * 0.54);

    // Distance atmospheric horizon blend
    float fogFactor = smoothstep(420.0, 2600.0, dist);
    col = mix(col, uFogColor, fogFactor);

    // Soft feathered shoreline transparency onto wet coastal rock/sand
    float shoreFade = smoothstep(-0.06, 0.90, depth);
    float alpha = shoreFade * mix(0.50, 0.96, smoothstep(0.0, 4.5, depth));
    alpha = max(alpha, foam * 0.68 * smoothstep(-0.04, 0.18, depth));
    gl_FragColor = vec4(col, alpha);
  }
`;

export function AegeanSea({ qualityPreset, lightingPreset, shorelineMode }: AegeanSeaProps) {
  const matRef = useRef<THREE.ShaderMaterial>(null);

  // Bake 480x560 seamless EDT bathymetry HalfFloat texture covering peninsula AND northern shore
  const demTexture = useMemo(() => {
    const cols = 480;
    const rows = 560;
    const spanX = SEA_MAX_X - SEA_MIN_X;
    const spanZ = SEA_MAX_Z - SEA_MIN_Z;
    const stepX = spanX / (cols - 1);
    const stepZ = spanZ / (rows - 1);
    const raw = new Float32Array(cols * rows);
    for (let r = 0; r < rows; r++) {
      const z = SEA_MIN_Z + r * stepZ;
      for (let c = 0; c < cols; c++) {
        const x = SEA_MIN_X + c * stepX;
        raw[r * cols + c] = sampleTerrainHeight(x, z);
      }
    }
    const smoothHeights = computeSeamlessBathymetry(raw, cols, rows, stepX, stepZ);
    const data = new Uint16Array(cols * rows * 4);
    for (let i = 0; i < cols * rows; i++) {
      const hf = THREE.DataUtils.toHalfFloat(smoothHeights[i]);
      const idx = i * 4;
      data[idx] = hf;
      data[idx + 1] = hf;
      data[idx + 2] = hf;
      data[idx + 3] = THREE.DataUtils.toHalfFloat(1.0);
    }
    const tex = new THREE.DataTexture(data, cols, rows, THREE.RGBAFormat, THREE.HalfFloatType);
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.flipY = false;
    tex.needsUpdate = true;
    return tex;
  }, []);

  // #23 Bake 240x280 2D coastal flow map from seamless bathymetry gradient around all coves
  const flowTexture = useMemo(() => {
    const cols = 240;
    const rows = 280;
    const spanX = SEA_MAX_X - SEA_MIN_X;
    const spanZ = SEA_MAX_Z - SEA_MIN_Z;
    const stepX = spanX / (cols - 1);
    const stepZ = spanZ / (rows - 1);
    const raw = new Float32Array(cols * rows);
    for (let r = 0; r < rows; r++) {
      const z = SEA_MIN_Z + r * stepZ;
      for (let c = 0; c < cols; c++) {
        const x = SEA_MIN_X + c * stepX;
        raw[r * cols + c] = sampleTerrainHeight(x, z);
      }
    }
    const heights = computeSeamlessBathymetry(raw, cols, rows, stepX, stepZ);
    const data = new Uint8Array(cols * rows * 4);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cL = Math.max(0, c - 1);
        const cR = Math.min(cols - 1, c + 1);
        const rU = Math.max(0, r - 1);
        const rD = Math.min(rows - 1, r + 1);
        const gx = heights[r * cols + cR] - heights[r * cols + cL];
        const gz = heights[rD * cols + c] - heights[rU * cols + c];
        // Tangent vector perpendicular to coastal slope gradient + gentle NW Aegean drift
        let fx = -gz + 0.14;
        let fz = gx + 0.10;
        const mag = Math.hypot(fx, fz);
        if (mag > 1e-4) {
          fx /= mag;
          fz /= mag;
        }
        const h = heights[r * cols + c];
        const shoreSpeed = Math.max(0.15, Math.min(1.0, 1.0 - Math.abs(h + 1.0) / 10.0));
        const idx = (r * cols + c) * 4;
        data[idx] = Math.max(0, Math.min(255, Math.round((fx * 0.5 + 0.5) * 255)));
        data[idx + 1] = Math.max(0, Math.min(255, Math.round((fz * 0.5 + 0.5) * 255)));
        data[idx + 2] = Math.round(shoreSpeed * 255);
        data[idx + 3] = 255;
      }
    }
    const tex = new THREE.DataTexture(data, cols, rows, THREE.RGBAFormat);
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.flipY = false;
    tex.needsUpdate = true;
    return tex;
  }, []);

  useEffect(() => () => {
    demTexture.dispose();
    flowTexture.dispose();
  }, [demTexture, flowTexture]);

  const seaY = shorelineMode === 'minus_0_5m' ? SEA_LEVEL_Y - 0.5 : SEA_LEVEL_Y;

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uQuality: { value: 1 },
      uSeaY: { value: seaY },
      uDemTex: { value: demTexture },
      uFlowTex: { value: flowTexture },
      uDemBounds: { value: new THREE.Vector4(SEA_MIN_X, SEA_MAX_X, SEA_MIN_Z, SEA_MAX_Z) },
      uSunDir: { value: new THREE.Vector3(...DAYLIGHT_SUN).normalize() },
      uSunColor: { value: new THREE.Color('#fff5dc') },
      uDeepColor: { value: new THREE.Color('#0f4762') },
      uMidColor: { value: new THREE.Color('#186982') },
      uShallowColor: { value: new THREE.Color('#2c9492') },
      uSkyColor: { value: new THREE.Color('#6fa9db') },
      uFogColor: { value: new THREE.Color('#bdd4e5') },
      uFireScale: { value: 0.2 },
    }),
    [demTexture]
  );

  // Shoreline uncertainty contour mesh (±0.75 m band around 0 m)
  const uncertaintyGeo = useMemo(() => {
    const positions: number[] = [];
    const step = 12;
    for (let z = TERRAIN_MIN_Z; z < TERRAIN_MAX_Z; z += step) {
      for (let x = TERRAIN_MIN_X; x < TERRAIN_MAX_X; x += step) {
        const h = sampleRawDemHeight(x, z);
        if (Math.abs(h) <= 0.75) {
          const y = h + 0.22;
          positions.push(
            x - step * 0.5, y, z - step * 0.5,
            x + step * 0.5, y, z - step * 0.5,
            x - step * 0.5, y, z + step * 0.5,
            x - step * 0.5, y, z + step * 0.5,
            x + step * 0.5, y, z - step * 0.5,
            x + step * 0.5, y, z + step * 0.5
          );
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.computeVertexNormals();
    return geo;
  }, []);

  useEffect(() => () => uncertaintyGeo.dispose(), [uncertaintyGeo]);

  useFrame((_state, delta) => {
    const m = matRef.current;
    if (!m) return;
    m.uniforms.uTime.value += delta;
    m.uniforms.uSeaY.value = seaY;
    m.uniforms.uQuality.value =
      qualityPreset === 'low' ? 0 : qualityPreset === 'balanced' ? 1 : 2;
    const cfg = getLightingPresetConfig(lightingPreset);
    m.uniforms.uSunDir.value.set(cfg.sunPos[0], cfg.sunPos[1], cfg.sunPos[2]).normalize();
    m.uniforms.uFireScale.value = cfg.fireScale;
    if (lightingPreset === 'late_afternoon') {
      m.uniforms.uSunColor.value.set('#ffd093');
      m.uniforms.uSkyColor.value.set('#b89b8a');
      m.uniforms.uFogColor.value.set('#dfbe9e');
    } else if (lightingPreset === 'sunrise') {
      m.uniforms.uSunColor.value.set('#ffc08c');
      m.uniforms.uSkyColor.value.set('#c49894');
      m.uniforms.uFogColor.value.set('#e2b18d');
    } else if (lightingPreset === 'full_moon') {
      m.uniforms.uSunColor.value.set('#a8caf5');
      m.uniforms.uSkyColor.value.set('#142744');
      m.uniforms.uFogColor.value.set('#162844');
    } else {
      m.uniforms.uSunColor.value.set('#fff5dc');
      m.uniforms.uSkyColor.value.set('#6fa9db');
      m.uniforms.uFogColor.value.set('#bdd4e5');
    }
  });

  return (
    <group name="aegean-sea-group">
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, seaY, 0]} name="aegean-sea">
        <planeGeometry args={[7600, 7600, 1, 1]} />
        <shaderMaterial
          ref={matRef}
          vertexShader={VERT}
          fragmentShader={FRAG}
          uniforms={uniforms}
          transparent
        />
      </mesh>
      {shorelineMode === 'uncertainty_band' && (
        <mesh geometry={uncertaintyGeo} name="shoreline-uncertainty-band">
          <meshBasicMaterial color="#f59e0b" transparent opacity={0.42} side={THREE.DoubleSide} depthWrite={false} />
        </mesh>
      )}
    </group>
  );
}
