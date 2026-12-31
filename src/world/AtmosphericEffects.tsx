import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { LightingPreset, QualityPreset } from '../state/useIasosStore.ts';
import { VolumetricLightShafts } from './VolumetricLightShafts.tsx';

interface AtmosphericEffectsProps {
  lightingPreset: LightingPreset;
  qualityPreset: QualityPreset;
}

const MIST_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWPos;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const MIST_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  uniform float uOpacity;
  varying vec2 vUv;
  varying vec3 vWPos;

  float mHash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }
  float mNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mHash(i), mHash(i + vec2(1.0, 0.0)), u.x),
      mix(mHash(i + vec2(0.0, 1.0)), mHash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }
  void main() {
    vec2 c = vUv - 0.5;
    // Soft squared radial edge falloff avoids any visible plane border
    float radial = 1.0 - smoothstep(0.14, 0.49, length(c));
    radial *= radial;
    float wisp = mNoise(vUv * 4.2 + vec2(uTime * 0.025, -uTime * 0.018)) * 0.65 + mNoise(vUv * 8.4 - uTime * 0.018) * 0.35;
    float camDist = length(cameraPosition - vWPos);
    float distFade = smoothstep(22.0, 75.0, camDist) * (1.0 - smoothstep(420.0, 1100.0, camDist));
    // Fade smoothly when viewed edge-on so horizontal mist planes never show as sharp lines
    vec3 V = normalize(cameraPosition - vWPos);
    float grazeFade = smoothstep(0.03, 0.22, abs(V.y));
    float alpha = radial * smoothstep(0.30, 0.84, wisp) * uOpacity * distFade * grazeFade;
    gl_FragColor = vec4(uColor, alpha);
  }
`;

/**
 * #25 Localized Coastal Mist + #26 Clipped Volumetric Light Shafts:
 *   - Soft animated coastal mist wisps hugging Western/Eastern Harbours & isthmus
 *   - Synchronized single-draw-call volumetric light shafts streaming through real architectural
 *     openings & olive canopies, strictly clipped to floors & walls (no opaque bleeding!)
 */
export function AtmosphericEffects({ lightingPreset, qualityPreset }: AtmosphericEffectsProps) {
  const isAfternoon = lightingPreset === 'late_afternoon';
  const mistMatRef = useRef<THREE.ShaderMaterial>(null);

  const mistUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uColor: { value: new THREE.Color('#dbe8f2') },
      uOpacity: { value: 0.18 },
    }),
    []
  );

  useFrame((_state, delta) => {
    if (mistMatRef.current) {
      mistMatRef.current.uniforms.uTime.value += delta;
      mistMatRef.current.uniforms.uColor.value.set(
        lightingPreset === 'full_moon'
          ? '#20385c'
          : lightingPreset === 'sunrise'
            ? '#ecc0a6'
            : isAfternoon
              ? '#f1cfb0'
              : '#dce8f1'
      );
      mistMatRef.current.uniforms.uOpacity.value =
        lightingPreset === 'full_moon' ? 0.14 : isAfternoon ? 0.21 : 0.16;
    }
  });

  const mistLayers: Array<[number, number, number, number, number]> = [
    [-118, 2.0, 215, 165, 130], // Western Harbour inner bay
    [-135, 2.6, 445, 180, 145], // Western Harbour outer mouth
    [440, 2.4, 75, 175, 140],   // Eastern Harbour bay
    [-52, 2.6, -155, 155, 115], // Northern coastal cove
    [225, 4.5, 640, 185, 140],  // Southern headland cove
  ];

  return (
    <group name="atmospheric-effects">
      {/* #25 Localized soft coastal mist (High only; Balanced already uses AtmosphericMist.tsx) */}
      {qualityPreset === 'high' &&
        mistLayers.map(([x, y, z, w, d], i) => (
          <mesh
            key={`mist-${i}`}
            position={[x, y, z]}
            rotation={[-Math.PI / 2, 0, i * 0.45]}
          >
            <planeGeometry args={[w, d]} />
            <shaderMaterial
              ref={i === 0 ? mistMatRef : undefined}
              vertexShader={MIST_VERT}
              fragmentShader={MIST_FRAG}
              uniforms={mistUniforms}
              transparent
              depthWrite={false}
            />
          </mesh>
        ))}

      {/* #26 Clipped volumetric sunlight shafts (honor user samplingQuality override even on Low) */}
      <VolumetricLightShafts lightingPreset={lightingPreset} qualityPreset={qualityPreset} />
    </group>
  );
}
