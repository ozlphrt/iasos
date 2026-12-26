import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Environment, Lightformer, SoftShadows } from '@react-three/drei';
import * as THREE from 'three';
import type { LightingPreset, QualityPreset } from '../state/useIasosStore.ts';

interface SceneLightingProps {
  lightingPreset: LightingPreset;
  qualityPreset: QualityPreset;
}

const SKY_VERT = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform vec3 uZenithColor;
  uniform vec3 uMidColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uTime;
  varying vec3 vWorldDir;

  float sHash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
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
  float sFbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * sNoise(p);
      p = p * 2.05 + vec2(4.3, 1.9);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float h = clamp(dir.y, 0.0, 1.0);

    // Rich Mediterranean atmospheric gradient (deep azure zenith -> cerulean -> sunlit horizon)
    vec3 col = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.28, h));
    col = mix(col, uZenithColor, smoothstep(0.22, 0.85, h));

    // Soft Mie solar glow & crisp solar disc
    float sunAmt = max(dot(dir, normalize(uSunDir)), 0.0);
    col += uSunColor * pow(sunAmt, 10.0) * 0.26;
    col += uSunColor * pow(sunAmt, 160.0) * 0.7;
    col += vec3(1.0, 0.99, 0.94) * smoothstep(0.9985, 0.9996, sunAmt) * 1.4;

    // Subtle high-altitude wispy Mediterranean cirrus clouds (dir.y > 0.06)
    if (dir.y > 0.06) {
      vec2 cuv = (dir.xz / max(dir.y + 0.14, 0.14)) * 1.15 + vec2(uTime * 0.004, -uTime * 0.002);
      float c = sFbm(cuv);
      float cMask = smoothstep(0.54, 0.82, c) * smoothstep(0.06, 0.26, dir.y) * (1.0 - smoothstep(0.75, 1.0, dir.y) * 0.35);
      col = mix(col, mix(vec3(0.97, 0.97, 0.98), uSunColor, 0.18), cMask * 0.42);
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

/**
 * Rich Mediterranean Atmospheric SkyDome, HDR Lightformer IBL environment,
 * tight hero shadow frustum, and optional PCSS soft shadows (High preset).
 */
export function SceneLighting({ lightingPreset, qualityPreset }: SceneLightingProps) {
  const isAfternoon = lightingPreset === 'late_afternoon';
  const sunPos: [number, number, number] = isAfternoon ? [-190, 62, 120] : [140, 145, -90];
  const shadowMapSize = qualityPreset === 'low' ? 1024 : 2048;
  const skyMatRef = useRef<THREE.ShaderMaterial>(null);

  const skyUniforms = useMemo(
    () => ({
      uZenithColor: { value: new THREE.Color('#215ea6') },
      uMidColor: { value: new THREE.Color('#5d9ed7') },
      uHorizonColor: { value: new THREE.Color('#cfe2f0') },
      uSunDir: { value: new THREE.Vector3(140, 145, -90).normalize() },
      uSunColor: { value: new THREE.Color('#fff2d2') },
      uTime: { value: 0 },
    }),
    []
  );

  useFrame((_state, delta) => {
    const m = skyMatRef.current;
    if (!m) return;
    m.uniforms.uTime.value += delta;
    if (isAfternoon) {
      m.uniforms.uZenithColor.value.set('#2a4470');
      m.uniforms.uMidColor.value.set('#8d7477');
      m.uniforms.uHorizonColor.value.set('#eab88a');
      m.uniforms.uSunDir.value.set(-190, 62, 120).normalize();
      m.uniforms.uSunColor.value.set('#ffd093');
    } else {
      m.uniforms.uZenithColor.value.set('#215ea6');
      m.uniforms.uMidColor.value.set('#5d9ed7');
      m.uniforms.uHorizonColor.value.set('#cfe2f0');
      m.uniforms.uSunDir.value.set(140, 145, -90).normalize();
      m.uniforms.uSunColor.value.set('#fff2d2');
    }
  });

  return (
    <>
      {qualityPreset === 'high' && <SoftShadows size={18} samples={10} focus={0.45} />}

      {/* Sunlit horizon clear color so sky never exposes pitch black at distance */}
      <color attach="background" args={[isAfternoon ? '#dfbe9e' : '#bdd4e5']} />

      {/* Custom Mediterranean Atmospheric SkyDome with Mie solar halo & wispy cirrus clouds */}
      <mesh name="sky-dome">
        <sphereGeometry args={[4800, 48, 28]} />
        <shaderMaterial
          ref={skyMatRef}
          vertexShader={SKY_VERT}
          fragmentShader={SKY_FRAG}
          uniforms={skyUniforms}
          side={THREE.BackSide}
          depthWrite={false}
        />
      </mesh>

      {/* Atmospheric distance fog synced to Aegean horizon */}
      <fog attach="fog" args={[isAfternoon ? '#dfbe9e' : '#bdd4e5', 420, 2600]} />

      {/* Procedural HDR Environment Map (IBL) for marble, bronze, stone & water realism */}
      <Environment resolution={256} frames={1} environmentIntensity={isAfternoon ? 0.65 : 0.72}>
        <Lightformer
          form="ring"
          intensity={1.45}
          color={isAfternoon ? '#ffdfb8' : '#7ab8ed'}
          position={[0, 12, 0]}
          rotation={[Math.PI / 2, 0, 0]}
          scale={24}
        />
        <Lightformer
          form="circle"
          intensity={3.5}
          color={isAfternoon ? '#ffbf7a' : '#fff5e0'}
          position={sunPos.map((v) => v * 0.1) as [number, number, number]}
          scale={6}
        />
        <Lightformer
          form="rect"
          intensity={0.85}
          color="#2c7796"
          position={[0, 0.5, -18]}
          scale={[40, 6, 1]}
        />
        <Lightformer
          form="rect"
          intensity={0.55}
          color="#9e8766"
          position={[0, -6, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          scale={[40, 40, 1]}
        />
      </Environment>

      {/* Direct sunlight with tight shadow frustum for crisp hero architectural shadows */}
      <hemisphereLight
        args={[isAfternoon ? '#ffe0c2' : '#cbe4ff', isAfternoon ? '#7b5f46' : '#7d6e52', isAfternoon ? 0.60 : 0.68]}
      />
      <directionalLight
        position={sunPos}
        intensity={isAfternoon ? 2.4 : 2.7}
        color={isAfternoon ? '#ffd29a' : '#fff4dd'}
        castShadow
        shadow-mapSize-width={shadowMapSize}
        shadow-mapSize-height={shadowMapSize}
        shadow-camera-left={-82}
        shadow-camera-right={82}
        shadow-camera-top={82}
        shadow-camera-bottom={-82}
        shadow-camera-near={40}
        shadow-camera-far={420}
        shadow-bias={-0.0005}
        shadow-normalBias={0.055}
      />
      {/* Gentle cool sky fill into shaded north porticoes & Bouleuterion doorway */}
      <directionalLight position={[-110, 75, 130]} intensity={0.42} color="#a4c8ec" />
    </>
  );
}
