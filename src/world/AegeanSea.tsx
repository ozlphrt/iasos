import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import nearDemJson from '../../data/site/terrain-near.json';
import {
  sampleRawDemHeight,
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

interface DemRaw {
  cols: number;
  rows: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  heights: number[];
}

const DEM = nearDemJson as DemRaw;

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

  // 6 irrational-angle directional wave octaves with gentle domain warp (zero zebra stripes!)
  vec3 waveNormal(vec2 p, float t, float distFade) {
    vec2 pw = p + vec2(sin(p.y * 0.045), cos(p.x * 0.045)) * 1.4;
    vec2 grad = vec2(0.0);

    vec2 d0 = vec2(0.94, 0.34);
    float ph0 = dot(pw, d0) * 0.11 + t * 0.72;
    grad += d0 * cos(ph0) * 0.068;

    vec2 d1 = vec2(-0.42, 0.91);
    float ph1 = dot(pw, d1) * 0.19 - t * 0.94;
    grad += d1 * cos(ph1) * 0.056;

    vec2 d2 = vec2(0.28, -0.96);
    float ph2 = dot(pw, d2) * 0.31 + t * 1.18;
    grad += d2 * cos(ph2) * 0.046;

    vec2 d3 = vec2(-0.87, -0.49);
    float ph3 = dot(pw, d3) * 0.53 - t * 1.42;
    grad += d3 * cos(ph3) * 0.036;

    vec2 d4 = vec2(0.71, -0.70);
    float ph4 = dot(pw, d4) * 0.89 + t * 1.78;
    grad += d4 * cos(ph4) * 0.025;

    vec2 d5 = vec2(-0.63, 0.78);
    float ph5 = dot(pw, d5) * 1.47 - t * 2.15;
    grad += d5 * cos(ph5) * 0.017;

    grad *= distFade;
    return normalize(vec3(-grad.x, 1.0, -grad.y));
  }

  float sampleDepth(vec2 xz) {
    vec2 uv = (xz - uDemBounds.xz) / (uDemBounds.yw - uDemBounds.xz);
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
      return 12.0;
    }
    float enc = texture2D(uDemTex, uv).r;
    float terrH = enc * 68.0 - 8.0; // inverse of [-8, 60] encoding
    return uSeaY - terrH;
  }

  void main() {
    float depth = sampleDepth(vWorldPos.xz);
    float dist = length(cameraPosition - vWorldPos);
    float distFade = 1.0 - smoothstep(280.0, 1600.0, dist) * 0.65;

    vec3 N = waveNormal(vWorldPos.xz, uTime, distFade);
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

    // Crisp sunlight specular glint
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(N, H), 0.0), 220.0) * 1.25 * distFade;
    col += uSunColor * spec;

    // Subtle organic fBM-broken coastal sea-lap (NO thick cartoon white outline!)
    float waveLap = sin(vWorldPos.x * 0.19 - vWorldPos.z * 0.17 + uTime * 1.8) * 0.07;
    float surfNoise = wFbm(vWorldPos.xz * 0.32 + vec2(uTime * 0.15, -uTime * 0.12));
    float surfBreak = smoothstep(0.42, 0.78, surfNoise);
    float foamBand = (1.0 - smoothstep(0.02, 0.34, depth + waveLap)) * smoothstep(-0.02, 0.08, depth);
    float foam = foamBand * surfBreak;
    col = mix(col, vec3(0.90, 0.94, 0.96), foam * 0.42);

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

  // Bake real Copernicus GLO-30 near grid into a linear DataTexture for depth & foam!
  const demTexture = useMemo(() => {
    const data = new Uint8Array(DEM.cols * DEM.rows * 4);
    for (let i = 0; i < DEM.cols * DEM.rows; i++) {
      const h = DEM.heights[i];
      const enc = Math.max(0, Math.min(255, Math.round(((h + 8.0) / 68.0) * 255)));
      data[i * 4] = enc;
      data[i * 4 + 1] = enc;
      data[i * 4 + 2] = enc;
      data[i * 4 + 3] = 255;
    }
    const tex = new THREE.DataTexture(data, DEM.cols, DEM.rows, THREE.RGBAFormat);
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.flipY = false;
    tex.needsUpdate = true;
    return tex;
  }, []);

  useEffect(() => () => demTexture.dispose(), [demTexture]);

  const seaY = shorelineMode === 'minus_0_5m' ? SEA_LEVEL_Y - 0.5 : SEA_LEVEL_Y;

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uQuality: { value: 1 },
      uSeaY: { value: seaY },
      uDemTex: { value: demTexture },
      uDemBounds: { value: new THREE.Vector4(DEM.minX, DEM.maxX, DEM.minZ, DEM.maxZ) },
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
