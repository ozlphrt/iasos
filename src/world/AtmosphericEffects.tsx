import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { LightingPreset, QualityPreset } from '../state/useIasosStore.ts';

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
    float radial = 1.0 - smoothstep(0.18, 0.50, length(c));
    float wisp = mNoise(vUv * 4.5 + vec2(uTime * 0.03, -uTime * 0.02)) * 0.65 + mNoise(vUv * 9.0 - uTime * 0.02) * 0.35;
    float distFade = smoothstep(14.0, 48.0, length(cameraPosition - vWPos));
    float alpha = radial * smoothstep(0.32, 0.85, wisp) * uOpacity * distFade;
    gl_FragColor = vec4(uColor, alpha);
  }
`;

const SHAFT_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWPos;
  varying vec3 vWNorm;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWPos = wp.xyz;
    vWNorm = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SHAFT_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  uniform float uIntensity;
  varying vec2 vUv;
  varying vec3 vWPos;
  varying vec3 vWNorm;

  void main() {
    vec3 V = normalize(cameraPosition - vWPos);
    // Soft Fresnel cylinder edge falloff so beams never show hard polygon edges
    float edgeFade = pow(abs(dot(normalize(vWNorm), V)), 1.65);
    float lenFade = smoothstep(0.0, 0.22, vUv.y) * (1.0 - smoothstep(0.58, 1.0, vUv.y));
    float shimmer = 0.84 + 0.16 * sin(vUv.x * 18.8 + uTime * 0.6 + vWPos.y * 0.2);
    float nearFade = smoothstep(2.0, 7.5, length(cameraPosition - vWPos));
    float alpha = edgeFade * lenFade * shimmer * nearFade * uIntensity;
    gl_FragColor = vec4(uColor, alpha);
  }
`;

/**
 * #25 Localized Mist + #26 Volumetric Fog & Light Shafts:
 *   - Soft animated coastal mist wisps hugging Western/Eastern Harbours & isthmus
 *   - Slanted volumetric sunlight beams streaming through Agora Propylon, East/West Stoas & Bouleuterion
 *   - Disabled on Low preset (falls back cleanly to simple atmospheric distance fog)
 */
export function AtmosphericEffects({ lightingPreset, qualityPreset }: AtmosphericEffectsProps) {
  const isAfternoon = lightingPreset === 'late_afternoon';
  const mistMatRef = useRef<THREE.ShaderMaterial>(null);
  const shaftMatRef = useRef<THREE.ShaderMaterial>(null);

  const mistUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uColor: { value: new THREE.Color('#dbe8f2') },
      uOpacity: { value: 0.18 },
    }),
    []
  );

  const shaftUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uColor: { value: new THREE.Color('#fff1c7') },
      uIntensity: { value: 0.13 },
    }),
    []
  );

  const shaftGeo = useMemo(() => new THREE.CylinderGeometry(1.15, 2.75, 19.0, 14, 1, true), []);
  useEffect(() => () => shaftGeo.dispose(), [shaftGeo]);

  useFrame((_state, delta) => {
    if (mistMatRef.current) {
      mistMatRef.current.uniforms.uTime.value += delta;
      mistMatRef.current.uniforms.uColor.value.set(isAfternoon ? '#f1cfb0' : '#dce8f1');
      mistMatRef.current.uniforms.uOpacity.value = isAfternoon ? 0.21 : 0.16;
    }
    if (shaftMatRef.current) {
      shaftMatRef.current.uniforms.uTime.value += delta;
      shaftMatRef.current.uniforms.uColor.value.set(isAfternoon ? '#ffd28e' : '#fff2cf');
      shaftMatRef.current.uniforms.uIntensity.value = isAfternoon ? 0.18 : 0.11;
    }
  });

  // Mist layers and light shafts are overdraw-heavy: High preset only
  if (qualityPreset !== 'high') return null;

  const mistLayers: Array<[number, number, number, number, number]> = [
    [-115, 2.2, 220, 210, 160],
    [-145, 3.8, 410, 240, 190],
    [435, 2.8, 85, 220, 170],
    [410, 4.2, 290, 190, 160],
    [-38, 3.0, -145, 190, 130],
    [95, 7.5, -165, 220, 140],
    [220, 12.0, 620, 260, 190],
    [-210, 6.5, 580, 250, 200],
  ];

  // Orient sunlight beams precisely along the directional light vector
  const sunQuat = isAfternoon
    ? new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        new THREE.Vector3(-190, 62, 120).normalize()
      )
    : new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        new THREE.Vector3(140, 145, -90).normalize()
      );

  const shafts: Array<[number, number, number]> = [
    [18.0, 11.2, -74.0], // North Propylon entrance
    [-14.5, 10.6, -34.0], // West Stoa colonnade bay
    [-14.5, 10.6, -18.0],
    [50.2, 10.6, -26.0], // East Vestibule opus sectile
    [0.0, 12.0, 35.8], // Open-sky Bouleuterion horseshoe cavea
    [18.0, 11.2, 20.0], // South Stoa colonnade bay
  ];

  return (
    <group name="atmospheric-effects">
      {/* #25 Localized soft layered mist */}
      {mistLayers.map(([x, y, z, w, d], i) => (
        <mesh
          key={`mist-${i}`}
          position={[x, y, z]}
          rotation={[-Math.PI / 2, 0, i * 0.6]}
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

      {/* #26 Volumetric sunlight shafts streaming through portals & colonnades */}
      {shafts.map(([x, y, z], i) => (
        <mesh
          key={`shaft-${i}`}
          position={[x, y, z]}
          quaternion={sunQuat}
          geometry={shaftGeo}
        >
          <shaderMaterial
            ref={i === 0 ? shaftMatRef : undefined}
            vertexShader={SHAFT_VERT}
            fragmentShader={SHAFT_FRAG}
            uniforms={shaftUniforms}
            transparent
            depthWrite={false}
            blending={THREE.AdditiveBlending}
            side={THREE.DoubleSide}
          />
        </mesh>
      ))}
    </group>
  );
}
