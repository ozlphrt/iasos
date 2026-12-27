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
  varying vec3 vWorldPos;

  float wHash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float wNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(wHash(i + vec2(0.0, 0.0)), wHash(i + vec2(1.0, 0.0)), u.x),
      mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float wFbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 3; i++) {
      v += a * wNoise(p);
      p = p * 2.07 + vec2(13.1, 7.7);
      a *= 0.5;
    }
    return v;
  }

  // 6 domain-warped irrational-angle Aegean ripple octaves (zero horizontal stripe banding!)
  vec3 waveNormal(vec2 p, float t, float distFade) {
    vec2 warp = vec2(
      wFbm(p * 0.042 + vec2(0.0, t * 0.03)) - 0.5,
      wFbm(p * 0.042 + vec2(9.2, 4.7 - t * 0.025)) - 0.5
    ) * 4.8;
    vec2 pw = p + warp;
    vec2 grad = vec2(0.0);

    vec2 d0 = vec2(0.91, 0.41);
    grad += d0 * cos(dot(pw, d0) * 0.29 + t * 0.85) * 0.020;

    vec2 d1 = vec2(-0.54, 0.84);
    grad += d1 * cos(dot(pw, d1) * 0.47 - t * 1.08) * 0.019;

    vec2 d2 = vec2(0.37, -0.93);
    grad += d2 * cos(dot(pw, d2) * 0.83 + t * 1.32) * 0.018;

    vec2 d3 = vec2(-0.88, -0.47);
    grad += d3 * cos(dot(pw, d3) * 1.41 - t * 1.56) * 0.016;

    vec2 d4 = vec2(0.66, -0.75);
    grad += d4 * cos(dot(pw, d4) * 2.37 + t * 1.92) * 0.013;

    vec2 d5 = vec2(-0.73, 0.68);
    grad += d5 * cos(dot(pw, d5) * 3.91 - t * 2.24) * 0.010;

    grad *= distFade;
    return normalize(vec3(-grad.x, 1.0, -grad.y));
  }

  float sampleDepth(vec2 xz) {
    vec2 uv = (xz - uDemBounds.xz) / (uDemBounds.yw - uDemBounds.xz);
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
      return 12.0;
    }
    float terrH = texture2D(uDemTex, uv).r; // exact HalfFloat elevation matching 320x380 mesh
    return uSeaY - terrH;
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

  void main() {
    float depth = sampleDepth(vWorldPos.xz);
    float dist = length(cameraPosition - vWorldPos);
    float distFade = 1.0 - smoothstep(110.0, 620.0, dist) * 0.82;

    // #23 Dual-phase flow-map advection bending wave ripples & surf smoothly around headlands!
    vec2 flowDir = sampleFlow(vWorldPos.xz);
    float fPhase0 = fract(uTime * 0.16);
    float fPhase1 = fract(uTime * 0.16 + 0.5);
    float fBlend = abs(2.0 * fPhase0 - 1.0);
    vec2 p0 = vWorldPos.xz - flowDir * (fPhase0 - 0.5) * 9.5;
    vec2 p1 = vWorldPos.xz - flowDir * (fPhase1 - 0.5) * 9.5;
    vec3 N0 = waveNormal(p0, uTime * 0.95, distFade);
    vec3 N1 = waveNormal(p1, uTime * 0.95 + 1.7, distFade);
    vec3 N = normalize(mix(N0, N1, fBlend));
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uSunDir);

    // Rich depth-aware Aegean color ramp
    float tMid = smoothstep(0.0, 2.8, depth);
    float tDeep = smoothstep(2.0, 7.2, depth);
    vec3 waterBase = mix(uShallowColor, uMidColor, tMid);
    waterBase = mix(waterBase, uDeepColor, tDeep);

    // Animated shallow-seabed caustics fading smoothly with depth (Balanced/High)
    if (uQuality >= 0.5 && depth > 0.05 && depth < 3.4) {
      float c1 = wFbm(vWorldPos.xz * 0.36 + vec2(uTime * 0.18, -uTime * 0.14));
      float c2 = wFbm(vWorldPos.xz * 0.48 - vec2(uTime * 0.12, uTime * 0.16));
      float caust = pow(clamp(1.0 - abs(c1 - c2) * 3.8, 0.0, 1.0), 3.0);
      float fade = (1.0 - smoothstep(0.6, 3.3, depth)) * smoothstep(0.05, 0.35, depth);
      waterBase += vec3(0.16, 0.30, 0.28) * caust * fade * distFade;
    }

    // Grazing Schlick Fresnel reflection of sky
    float fresnel = 0.03 + 0.88 * pow(1.0 - max(dot(N, V), 0.0), 4.5);
    vec3 col = mix(waterBase, uSkyColor, clamp(fresnel * 0.72, 0.0, 0.78));

    // Refined sunlight sparkle (no chunky rectangular blotches)
    vec3 H = normalize(L + V);
    float ndh = max(dot(N, H), 0.0);
    float spec = (pow(ndh, 360.0) * 0.90 + pow(ndh, 42.0) * 0.12) * distFade;
    col += uSunColor * spec;

    // Organic two-scale fBM-broken coastal sea-lap hugging rocky coves all 360° around the peninsula
    float waveLap = sin(vWorldPos.x * 0.19 - vWorldPos.z * 0.17 + uTime * 1.8) * 0.06;
    float surfNoise0 = wFbm(p0 * 0.34);
    float surfNoise1 = wFbm(p1 * 0.34);
    float surfNoiseMacro = wFbm(vWorldPos.xz * 0.08 + vec2(3.7, -1.9));
    float surfNoise = mix(surfNoise0, surfNoise1, fBlend) * 0.72 + surfNoiseMacro * 0.28;
    float surfBreak = smoothstep(0.38, 0.76, surfNoise);
    float foamBand = (1.0 - smoothstep(0.02, 0.42, depth + waveLap)) * smoothstep(-0.04, 0.06, depth);
    float foam = foamBand * surfBreak;
    col = mix(col, vec3(0.90, 0.94, 0.96), foam * 0.48);

    // Distance atmospheric horizon blend
    float fogFactor = smoothstep(420.0, 2600.0, dist);
    col = mix(col, uFogColor, fogFactor);

    // Soft feathered shoreline transparency onto wet coastal rock
    float shoreFade = smoothstep(-0.04, 0.45, depth);
    float alpha = shoreFade * mix(0.58, 0.96, smoothstep(0.0, 4.5, depth));
    alpha = max(alpha, foam * 0.65 * shoreFade);
    gl_FragColor = vec4(col, alpha);
  }
`;

export function AegeanSea({ qualityPreset, lightingPreset, shorelineMode }: AegeanSeaProps) {
  const matRef = useRef<THREE.ShaderMaterial>(null);

  // Bake exact 320x380 HalfFloat terrain heights matching the rendered peninsula mesh (zero 8-bit quantization!)
  const demTexture = useMemo(() => {
    const cols = 320;
    const rows = 380;
    const data = new Uint16Array(cols * rows * 4);
    const spanX = TERRAIN_MAX_X - TERRAIN_MIN_X;
    const spanZ = TERRAIN_MAX_Z - TERRAIN_MIN_Z;
    for (let r = 0; r < rows; r++) {
      const z = TERRAIN_MIN_Z + (r / (rows - 1)) * spanZ;
      for (let c = 0; c < cols; c++) {
        const x = TERRAIN_MIN_X + (c / (cols - 1)) * spanX;
        const hf = THREE.DataUtils.toHalfFloat(sampleTerrainHeight(x, z));
        const idx = (r * cols + c) * 4;
        data[idx] = hf;
        data[idx + 1] = hf;
        data[idx + 2] = hf;
        data[idx + 3] = THREE.DataUtils.toHalfFloat(1.0);
      }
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

  // #23 Bake 160x190 2D coastal flow map from exact sampleTerrainHeight gradient around all coves
  const flowTexture = useMemo(() => {
    const cols = 160;
    const rows = 190;
    const spanX = TERRAIN_MAX_X - TERRAIN_MIN_X;
    const spanZ = TERRAIN_MAX_Z - TERRAIN_MIN_Z;
    const heights = new Float32Array(cols * rows);
    for (let r = 0; r < rows; r++) {
      const z = TERRAIN_MIN_Z + (r / (rows - 1)) * spanZ;
      for (let c = 0; c < cols; c++) {
        const x = TERRAIN_MIN_X + (c / (cols - 1)) * spanX;
        heights[r * cols + c] = sampleTerrainHeight(x, z);
      }
    }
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
      uDemBounds: { value: new THREE.Vector4(TERRAIN_MIN_X, TERRAIN_MAX_X, TERRAIN_MIN_Z, TERRAIN_MAX_Z) },
      uSunDir: { value: new THREE.Vector3(140, 145, -90).normalize() },
      uSunColor: { value: new THREE.Color('#fff5dc') },
      uDeepColor: { value: new THREE.Color('#09344e') },
      uMidColor: { value: new THREE.Color('#115d79') },
      uShallowColor: { value: new THREE.Color('#288d8f') },
      uSkyColor: { value: new THREE.Color('#6fa9db') },
      uFogColor: { value: new THREE.Color('#bdd4e5') },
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
    if (lightingPreset === 'late_afternoon') {
      m.uniforms.uSunDir.value.set(-190, 62, 120).normalize();
      m.uniforms.uSunColor.value.set('#ffd093');
      m.uniforms.uSkyColor.value.set('#d9aa84');
      m.uniforms.uFogColor.value.set('#dfbe9e');
    } else {
      m.uniforms.uSunDir.value.set(140, 145, -90).normalize();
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
