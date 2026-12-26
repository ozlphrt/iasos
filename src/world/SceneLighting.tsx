import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Environment, Lightformer, SoftShadows } from '@react-three/drei';
import * as THREE from 'three';
import type { LightingPreset, QualityPreset } from '../state/useIasosStore.ts';

interface SceneLightingProps {
  lightingPreset: LightingPreset;
  qualityPreset: QualityPreset;
  onSunMeshReady?: (mesh: THREE.Mesh | null) => void;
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
  uniform float uQuality; // 0 = low (2D cirrus), 1 = balanced (16-step vol), 2 = high (22-step vol)
  varying vec3 vWorldDir;

  float sHash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }
  float sHash3(vec3 p) {
    return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453123);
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

  // #28 3D Volumetric cumulus density field inside altitude layer y ∈ [520, 960]
  float cloudDensity(vec3 p) {
    float hNorm = clamp((p.y - 520.0) / 440.0, 0.0, 1.0);
    float verticalProfile = smoothstep(0.0, 0.24, hNorm) * (1.0 - smoothstep(0.62, 1.0, hNorm));
    if (verticalProfile < 0.01) return 0.0;
    vec3 q = p * 0.0014 + vec3(uTime * 0.011, 0.0, -uTime * 0.006);
    float n = sNoise3(q) * 0.62 + sNoise3(q * 2.18 + vec3(3.1, 1.7, 5.2)) * 0.26 + sNoise3(q * 4.45) * 0.12;
    return max(0.0, (n * verticalProfile - 0.34) * 2.1);
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    vec3 sunDir = normalize(uSunDir);
    float h = clamp(dir.y, 0.0, 1.0);

    vec3 col = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.28, h));
    col = mix(col, uZenithColor, smoothstep(0.22, 0.85, h));

    float sunAmt = max(dot(dir, sunDir), 0.0);
    col += uSunColor * pow(sunAmt, 10.0) * 0.26;
    col += uSunColor * pow(sunAmt, 160.0) * 0.68;
    col += vec3(1.0, 0.99, 0.94) * smoothstep(0.9985, 0.9996, sunAmt) * 1.45;

    // #28 Volumetric ray-marched clouds (Balanced/High) with 2D cirrus fallback on Low
    if (dir.y > 0.05) {
      if (uQuality < 0.5) {
        vec2 cuv = (dir.xz / max(dir.y + 0.14, 0.14)) * 1.15 + vec2(uTime * 0.004, -uTime * 0.002);
        float c = sFbm(cuv);
        float cMask = smoothstep(0.54, 0.82, c) * smoothstep(0.06, 0.26, dir.y);
        col = mix(col, mix(vec3(0.97, 0.97, 0.98), uSunColor, 0.18), cMask * 0.42);
      } else {
        float tMin = 520.0 / max(dir.y, 0.05);
        float tMax = 960.0 / max(dir.y, 0.05);
        float maxRange = min(tMax, 3800.0);
        int steps = uQuality > 1.5 ? 20 : 14;
        float dt = (maxRange - tMin) / float(steps);
        if (dt > 0.0) {
          float transmittance = 1.0;
          vec3 scattered = vec3(0.0);
          // Henyey-Greenstein forward scattering silver-lining phase
          float g = 0.62;
          float cosT = dot(dir, sunDir);
          float hg = (1.0 - g * g) / pow(max(0.05, 1.0 + g * g - 2.0 * g * cosT), 1.5);
          float phase = 0.52 + min(hg * 0.16, 0.95);
          vec3 shadowCol = mix(uMidColor * 0.65, vec3(0.62, 0.69, 0.78), 0.55);
          vec3 litCol = mix(vec3(0.98, 0.97, 0.95), uSunColor, 0.28);

          for (int i = 0; i < 20; i++) {
            if (i >= steps || transmittance < 0.06) break;
            float t = tMin + (float(i) + 0.5) * dt;
            vec3 pos = dir * t;
            float dens = cloudDensity(pos);
            if (dens > 0.005) {
              // 2-step solar self-shadowing toward sunDir
              float sunOcc = cloudDensity(pos + sunDir * 110.0) * 0.7 + cloudDensity(pos + sunDir * 240.0) * 0.45;
              float sunTrans = exp(-sunOcc * 1.15);
              vec3 cStep = mix(shadowCol, litCol * phase, sunTrans);
              float stepAlpha = 1.0 - exp(-dens * dt * 0.0036);
              scattered += transmittance * cStep * stepAlpha;
              transmittance *= (1.0 - stepAlpha);
            }
          }
          float horizonFade = smoothstep(0.05, 0.20, dir.y);
          col = mix(col, col * transmittance + scattered, horizonFade * 0.92);
        }
      }
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

/**
 * Rich Mediterranean Atmospheric SkyDome with:
 *   - #28 Ray-marched Volumetric Clouds (Balanced/High) + 2D cirrus fallback (Low)
 *   - #17 PCSS Soft Shadows (Balanced & High) + PCF fallback (Low)
 *   - #27 Visible Sun Emitter Mesh driving screen-space <GodRays>
 *   - HDR Lightformer IBL environment for stone, marble, bronze & glass
 */
export function SceneLighting({ lightingPreset, qualityPreset, onSunMeshReady }: SceneLightingProps) {
  const isAfternoon = lightingPreset === 'late_afternoon';
  const sunPos: [number, number, number] = isAfternoon ? [-190, 62, 120] : [140, 145, -90];
  const sunDir = useMemo(() => new THREE.Vector3(...sunPos).normalize(), [isAfternoon]);
  const sunFarPos = useMemo(
    () => [sunDir.x * 3200, sunDir.y * 3200, sunDir.z * 3200] as [number, number, number],
    [sunDir]
  );

  const shadowMapSize = qualityPreset === 'low' ? 1024 : 2048;
  const skyMatRef = useRef<THREE.ShaderMaterial>(null);
  const sunMeshRef = useRef<THREE.Mesh>(null);

  useEffect(() => {
    onSunMeshReady?.(sunMeshRef.current);
    return () => onSunMeshReady?.(null);
  }, [onSunMeshReady]);

  const skyUniforms = useMemo(
    () => ({
      uZenithColor: { value: new THREE.Color('#215ea6') },
      uMidColor: { value: new THREE.Color('#5d9ed7') },
      uHorizonColor: { value: new THREE.Color('#cfe2f0') },
      uSunDir: { value: new THREE.Vector3(140, 145, -90).normalize() },
      uSunColor: { value: new THREE.Color('#fff2d2') },
      uTime: { value: 0 },
      uQuality: { value: 1 },
    }),
    []
  );

  useFrame((_state, delta) => {
    const m = skyMatRef.current;
    if (!m) return;
    m.uniforms.uTime.value += delta;
    m.uniforms.uQuality.value =
      qualityPreset === 'low' ? 0 : qualityPreset === 'balanced' ? 1 : 2;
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
      {/* #17 PCSS Soft Shadows active on Balanced & High; cheap PCF fallback on Low */}
      {qualityPreset === 'balanced' && <SoftShadows size={14} samples={8} focus={0.45} />}
      {qualityPreset === 'high' && <SoftShadows size={20} samples={14} focus={0.45} />}

      <color attach="background" args={[isAfternoon ? '#dfbe9e' : '#bdd4e5']} />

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

      {/* #27 Visible Sun Disc Emitter driving screen-space <GodRays> */}
      <mesh
        ref={sunMeshRef}
        position={sunFarPos}
        name="godrays-sun-emitter"
      >
        <sphereGeometry args={[52, 16, 16]} />
        <meshBasicMaterial
          color={isAfternoon ? '#ffd28e' : '#fff8e1'}
          toneMapped={false}
          fog={false}
        />
      </mesh>

      <fog attach="fog" args={[isAfternoon ? '#dfbe9e' : '#bdd4e5', 420, 2600]} />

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

      <hemisphereLight
        args={[isAfternoon ? '#ffe0c2' : '#cbe4ff', isAfternoon ? '#7b5f46' : '#7d6e52', isAfternoon ? 0.60 : 0.68]}
      />
      <directionalLight
        position={[sunPos[0] + 18, sunPos[1], sunPos[2] - 18]}
        intensity={isAfternoon ? 2.4 : 2.7}
        color={isAfternoon ? '#ffd29a' : '#fff4dd'}
        castShadow
        shadow-mapSize-width={shadowMapSize}
        shadow-mapSize-height={shadowMapSize}
        shadow-camera-left={-105}
        shadow-camera-right={105}
        shadow-camera-top={105}
        shadow-camera-bottom={-105}
        shadow-camera-near={35}
        shadow-camera-far={440}
        shadow-bias={-0.0005}
        shadow-normalBias={0.055}
      />
      <directionalLight position={[-110, 75, 130]} intensity={0.42} color="#a4c8ec" />
    </>
  );
}
