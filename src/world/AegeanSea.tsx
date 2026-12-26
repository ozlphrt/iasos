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

  vec3 waveNormal(vec2 p, float t) {
    float dx = cos(p.x * 0.16 + t * 0.85) * 0.16 * cos(p.y * 0.13 - t * 0.65)
             + cos(p.x * 0.39 - p.y * 0.27 + t * 1.25) * 0.39 * 0.48
             - sin(p.x * 0.09 + p.y * 0.34 - t * 0.55) * 0.09 * 0.62
             + cos(p.x * 0.92 + p.y * 0.61 + t * 1.9) * 0.14;
    float dz = -sin(p.x * 0.16 + t * 0.85) * sin(p.y * 0.13 - t * 0.65) * 0.13
             - cos(p.x * 0.39 - p.y * 0.27 + t * 1.25) * 0.27 * 0.48
             - sin(p.x * 0.09 + p.y * 0.34 - t * 0.55) * 0.34 * 0.62
             + cos(p.x * 0.68 - p.y * 0.87 - t * 1.7) * 0.14;
    return normalize(vec3(-dx * 0.55, 1.0, -dz * 0.55));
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
    vec3 N = waveNormal(vWorldPos.xz, uTime);
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uSunDir);

    // Rich depth-aware Aegean color ramp
    float tMid = smoothstep(0.0, 3.2, depth);
    float tDeep = smoothstep(2.4, 8.0, depth);
    vec3 waterBase = mix(uShallowColor, uMidColor, tMid);
    waterBase = mix(waterBase, uDeepColor, tDeep);

    // Animated shallow-seabed caustics fading smoothly with depth (Balanced/High)
    if (uQuality >= 0.5 && depth > 0.0 && depth < 3.6) {
      float c1 = sin(vWorldPos.x * 0.72 + uTime * 1.05) * sin(vWorldPos.z * 0.64 - uTime * 0.82);
      float c2 = cos((vWorldPos.x + vWorldPos.z) * 0.58 - uTime * 0.9);
      float caust = pow(max(c1 * 0.6 + c2 * 0.4, 0.0), 2.0);
      float fade = (1.0 - smoothstep(0.5, 3.5, depth)) * smoothstep(0.0, 0.25, depth);
      waterBase += vec3(0.20, 0.34, 0.30) * caust * fade;
    }

    // Grazing Schlick Fresnel reflection of sky
    float fresnel = 0.04 + 0.92 * pow(1.0 - max(dot(N, V), 0.0), 4.2);
    vec3 col = mix(waterBase, uSkyColor, clamp(fresnel * 0.78, 0.0, 0.84));

    // Crisp sunlight specular glint
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(N, H), 0.0), 180.0) * 1.35;
    col += uSunColor * spec;

    // Animated organic shoreline foam hugging real GLO-30 coastline!
    float wavePulse = sin(vWorldPos.x * 0.25 + vWorldPos.z * 0.21 + uTime * 2.1) * 0.14;
    float foam = (1.0 - smoothstep(0.02, 0.58, depth + wavePulse)) * smoothstep(-0.45, 0.08, depth);
    col = mix(col, vec3(0.93, 0.96, 0.97), foam * 0.68);

    // Distance atmospheric horizon blend
    float dist = length(cameraPosition - vWorldPos);
    float fogFactor = smoothstep(320.0, 2200.0, dist);
    col = mix(col, uFogColor, fogFactor);

    // Crystal transparency near shore grading to opaque deep sea
    float alpha = mix(0.68, 0.96, smoothstep(0.0, 4.0, depth));
    alpha = max(alpha, foam * 0.9);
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
      uDeepColor: { value: new THREE.Color('#0c3b52') },
      uMidColor: { value: new THREE.Color('#146a7d') },
      uShallowColor: { value: new THREE.Color('#34a39d') },
      uSkyColor: { value: new THREE.Color('#a8cdec') },
      uFogColor: { value: new THREE.Color('#c8dce9') },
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
      m.uniforms.uSkyColor.value.set('#dfb793');
      m.uniforms.uFogColor.value.set('#e2c3a4');
    } else {
      m.uniforms.uSunDir.value.set(140, 145, -90).normalize();
      m.uniforms.uSunColor.value.set('#fff5dc');
      m.uniforms.uSkyColor.value.set('#a8cdec');
      m.uniforms.uFogColor.value.set('#c8dce9');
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
