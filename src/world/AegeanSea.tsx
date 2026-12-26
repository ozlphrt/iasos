import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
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
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uDeepColor;
  uniform vec3 uShallowColor;
  uniform vec3 uSkyColor;
  uniform vec3 uFogColor;
  varying vec3 vWorldPos;

  vec3 waveNormal(vec2 p, float t) {
    float h1 = sin(p.x * 0.17 + t * 0.85) * cos(p.y * 0.14 - t * 0.65);
    float dx = cos(p.x * 0.17 + t * 0.85) * 0.17 * cos(p.y * 0.14 - t * 0.65)
             + cos(p.x * 0.41 - p.y * 0.29 + t * 1.25) * 0.41 * 0.45
             - sin(p.x * 0.09 + p.y * 0.37 - t * 0.55) * 0.09 * 0.65;
    float dz = -sin(p.x * 0.17 + t * 0.85) * sin(p.y * 0.14 - t * 0.65) * 0.14
             - cos(p.x * 0.41 - p.y * 0.29 + t * 1.25) * 0.29 * 0.45
             - sin(p.x * 0.09 + p.y * 0.37 - t * 0.55) * 0.37 * 0.65;
    float unused = h1 * 0.0;
    return normalize(vec3(-dx * 0.6 + unused, 1.0, -dz * 0.6));
  }

  void main() {
    vec3 N = waveNormal(vWorldPos.xz, uTime);
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uSunDir);

    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 4.0);
    float bayDist = length((vWorldPos.xz - vec2(10.0, 220.0)) / vec2(260.0, 380.0));
    float shallow = smoothstep(1.35, 0.55, bayDist);
    vec3 waterBase = mix(uDeepColor, uShallowColor, shallow * 0.58);

    // Subtle animated shallow-bay caustic shimmer on Balanced / High presets
    if (uQuality >= 0.5) {
      float caust = sin(vWorldPos.x * 0.55 + uTime * 0.9) * sin(vWorldPos.z * 0.48 - uTime * 0.7);
      waterBase += vec3(0.08, 0.16, 0.15) * max(caust, 0.0) * shallow * 0.38;
    }

    vec3 col = mix(waterBase, uSkyColor, clamp(fresnel * 0.82 + 0.08, 0.0, 0.86));

    // Crisp sun glint tinted by current lighting preset
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(N, H), 0.0), 140.0) * 1.18;
    col += uSunColor * spec;

    float dist = length(cameraPosition - vWorldPos);
    float fogFactor = smoothstep(260.0, 1600.0, dist);
    col = mix(col, uFogColor, fogFactor);

    gl_FragColor = vec4(col, 0.90);
  }
`;

export function AegeanSea({ qualityPreset, lightingPreset, shorelineMode }: AegeanSeaProps) {
  const matRef = useRef<THREE.ShaderMaterial>(null);

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uQuality: { value: 1 },
      uSunDir: { value: new THREE.Vector3(140, 165, -90).normalize() },
      uSunColor: { value: new THREE.Color('#fff5dc') },
      uDeepColor: { value: new THREE.Color('#134c62') },
      uShallowColor: { value: new THREE.Color('#288894') },
      uSkyColor: { value: new THREE.Color('#b6d6ee') },
      uFogColor: { value: new THREE.Color('#c8dce9') },
    }),
    []
  );

  // Build shoreline uncertainty ribbon mesh derived directly from GLO-30 coastline (±0.6 m)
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
    m.uniforms.uQuality.value =
      qualityPreset === 'low' ? 0 : qualityPreset === 'balanced' ? 1 : 2;
    if (lightingPreset === 'late_afternoon') {
      m.uniforms.uSunDir.value.set(-180, 58, 120).normalize();
      m.uniforms.uSunColor.value.set('#ffd29a');
      m.uniforms.uSkyColor.value.set('#e6be9a');
      m.uniforms.uFogColor.value.set('#e3c7ad');
    } else {
      m.uniforms.uSunDir.value.set(140, 165, -90).normalize();
      m.uniforms.uSunColor.value.set('#fff5dc');
      m.uniforms.uSkyColor.value.set('#b6d6ee');
      m.uniforms.uFogColor.value.set('#c8dce9');
    }
  });

  const seaY = shorelineMode === 'minus_0_5m' ? SEA_LEVEL_Y - 0.5 : SEA_LEVEL_Y;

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
          <meshBasicMaterial
            color="#f59e0b"
            transparent
            opacity={0.42}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>
      )}
    </group>
  );
}
