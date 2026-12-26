import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { SEA_LEVEL_Y } from './terrain.ts';

/**
 * Lightweight custom Aegean Sea ShaderMaterial (Selective technique):
 *   - Multi-directional animated wave normals with subtle specular sun glints
 *   - Natural grazing Fresnel sky reflection blending deep Aegean teal -> bright horizon sky
 *   - Zero extra render passes (safe for Balanced & Low/Mobile presets)
 */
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
  uniform vec3 uSunDir;
  uniform vec3 uDeepColor;
  uniform vec3 uShallowColor;
  uniform vec3 uSkyColor;
  uniform vec3 uFogColor;
  varying vec3 vWorldPos;

  vec3 waveNormal(vec2 p, float t) {
    float h1 = sin(p.x * 0.17 + t * 0.85) * cos(p.y * 0.14 - t * 0.65);
    float h2 = sin(p.x * 0.41 - p.y * 0.29 + t * 1.25) * 0.45;
    float h3 = cos(p.x * 0.09 + p.y * 0.37 - t * 0.55) * 0.65;
    float dx = cos(p.x * 0.17 + t * 0.85) * 0.17 * cos(p.y * 0.14 - t * 0.65)
             + cos(p.x * 0.41 - p.y * 0.29 + t * 1.25) * 0.41 * 0.45
             - sin(p.x * 0.09 + p.y * 0.37 - t * 0.55) * 0.09 * 0.65;
    float dz = -sin(p.x * 0.17 + t * 0.85) * sin(p.y * 0.14 - t * 0.65) * 0.14
             - cos(p.x * 0.41 - p.y * 0.29 + t * 1.25) * 0.29 * 0.45
             - sin(p.x * 0.09 + p.y * 0.37 - t * 0.55) * 0.37 * 0.65;
    return normalize(vec3(-dx * 0.6, 1.0, -dz * 0.6));
  }

  void main() {
    vec3 N = waveNormal(vWorldPos.xz, uTime);
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uSunDir);

    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 4.0);
    // Gentle distance from peninsula center to give pale turquoise bay tint near shore
    float bayDist = length((vWorldPos.xz - vec2(10.0, 220.0)) / vec2(260.0, 380.0));
    float shallow = smoothstep(1.35, 0.55, bayDist);
    vec3 waterBase = mix(uDeepColor, uShallowColor, shallow * 0.58);

    vec3 col = mix(waterBase, uSkyColor, clamp(fresnel * 0.82 + 0.08, 0.0, 0.86));

    // Crisp sun glint
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(N, H), 0.0), 140.0) * 1.15;
    col += vec3(1.0, 0.96, 0.86) * spec;

    // Horizon distance fog blend
    float dist = length(cameraPosition - vWorldPos);
    float fogFactor = smoothstep(260.0, 1600.0, dist);
    col = mix(col, uFogColor, fogFactor);

    gl_FragColor = vec4(col, 0.90);
  }
`;

export function AegeanSea() {
  const matRef = useRef<THREE.ShaderMaterial>(null);

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(140, 165, -90).normalize() },
      uDeepColor: { value: new THREE.Color('#134c62') },
      uShallowColor: { value: new THREE.Color('#288894') },
      uSkyColor: { value: new THREE.Color('#b6d6ee') },
      uFogColor: { value: new THREE.Color('#c8dce9') },
    }),
    []
  );

  useFrame((_state, delta) => {
    if (matRef.current) {
      matRef.current.uniforms.uTime.value += delta;
    }
  });

  return (
    <mesh
      rotation={[-Math.PI / 2, 0, 0]}
      position={[0, SEA_LEVEL_Y, 0]}
      name="aegean-sea"
    >
      <planeGeometry args={[7600, 7600, 1, 1]} />
      <shaderMaterial
        ref={matRef}
        vertexShader={VERT}
        fragmentShader={FRAG}
        uniforms={uniforms}
        transparent
      />
    </mesh>
  );
}
