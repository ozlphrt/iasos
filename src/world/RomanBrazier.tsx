import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { MaterialKit } from './proceduralMaterials.ts';

interface RomanBrazierProps {
  position: [number, number, number];
  scale?: number;
  kit: MaterialKit;
  brazierGeo: THREE.BufferGeometry;
  coalBedGeo: THREE.BufferGeometry;
  withLight?: boolean;
  lightIntensity?: number;
  lightDistance?: number;
  reducedMotion?: boolean;
  phaseOffset?: number;
}

const FLAME_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FLAME_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uPhase;
  varying vec2 vUv;

  float fHash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }
  float fNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(fHash(i), fHash(i + vec2(1.0, 0.0)), u.x),
      mix(fHash(i + vec2(0.0, 1.0)), fHash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }
  float fbm2(vec2 p) {
    return fNoise(p) * 0.65 + fNoise(p * 2.13 + vec2(3.7, 1.9)) * 0.35;
  }

  void main() {
    float t = uTime * 2.8 + uPhase;
    // Center X in [-1, 1], Y from 0 (coal bed) to 1 (tip)
    float x = (vUv.x - 0.5) * 2.0;
    float y = clamp(vUv.y, 0.0, 1.0);

    // Upward-scrolling 2-octave noise warps a tapered teardrop silhouette
    float n1 = fbm2(vec2(x * 1.9 + 2.4, y * 2.6 - t * 1.15));
    float n2 = fbm2(vec2(x * 3.1 - 1.3, y * 4.0 - t * 1.75));
    float sway = (n1 - 0.5) * 0.58 * y;
    float xW = x + sway;

    // Taper from rounded base into wispy flickering tongue; fade completely before quad edges
    float halfW = mix(0.68, 0.04, pow(y, 0.78)) * (0.78 + n2 * 0.42);
    float body = 1.0 - smoothstep(halfW * 0.32, halfW, abs(xW));
    float baseFade = smoothstep(0.0, 0.14, y);
    float tipFade = 1.0 - smoothstep(0.50, 0.96, y - (n1 - 0.5) * 0.18);
    float edgeFadeX = 1.0 - smoothstep(0.70, 0.98, abs(x));
    float shape = clamp(body * baseFade * tipFade * edgeFadeX, 0.0, 1.0);

    if (shape < 0.02) discard;

    // Warm gold core -> rich orange mid -> deep amber/red outer tip
    float core = smoothstep(0.45, 0.95, shape) * (1.0 - y * 0.82);
    vec3 outerCol = vec3(0.86, 0.24, 0.03);
    vec3 midCol = vec3(1.0, 0.52, 0.09);
    vec3 coreCol = vec3(1.0, 0.86, 0.42);
    vec3 col = mix(outerCol, midCol, smoothstep(0.12, 0.58, shape));
    col = mix(col, coreCol, core);

    float alpha = shape * (0.78 + 0.18 * n2);
    gl_FragColor = vec4(col, alpha);
  }
`;

const FLAME_ANGLES = [0, Math.PI / 3, (2 * Math.PI) / 3];

/**
 * Reusable oxidized Roman bronze tripod brazier with low-profile lumpy charred coals
 * nestled inside the basin and 3 crossed animated shader flame tongues.
 */
export function RomanBrazier({
  position,
  scale = 1,
  kit,
  brazierGeo,
  coalBedGeo,
  withLight = false,
  lightIntensity = 2.6,
  lightDistance = 8,
  reducedMotion = false,
  phaseOffset,
}: RomanBrazierProps) {
  const phase = useMemo(
    () => phaseOffset ?? (position[0] * 0.37 + position[2] * 0.53),
    [phaseOffset, position]
  );

  const flameMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: FLAME_VERT,
        fragmentShader: FLAME_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uPhase: { value: phase },
        },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    [phase]
  );

  const lightRef = useRef<THREE.PointLight>(null);

  useEffect(() => {
    return () => {
      flameMat.dispose();
    };
  }, [flameMat]);

  useFrame((_state, delta) => {
    if (reducedMotion) {
      if (lightRef.current) lightRef.current.intensity = lightIntensity;
      return;
    }
    const dt = Math.min(delta, 0.05);
    flameMat.uniforms.uTime.value += dt;
    if (lightRef.current) {
      const t = flameMat.uniforms.uTime.value + phase;
      const flicker = 1.0 + Math.sin(t * 7.3) * 0.055 + Math.sin(t * 13.7) * 0.045;
      lightRef.current.intensity = lightIntensity * flicker;
    }
  });

  return (
    <group position={position} scale={[scale, scale, scale]}>
      <mesh geometry={brazierGeo} castShadow material={kit.bronzeHardware} />
      <mesh position={[0, 0.87, 0]} geometry={coalBedGeo} material={kit.brazierEmber} />
      {FLAME_ANGLES.map((rotY, idx) => (
        <mesh
          key={idx}
          position={[0, 1.15, 0]}
          rotation={[0, rotY, 0]}
          material={flameMat}
          renderOrder={2}
        >
          <planeGeometry args={[0.36, 0.44]} />
        </mesh>
      ))}
      {withLight && (
        <pointLight
          ref={lightRef}
          position={[0, 1.38, 0]}
          color="#ff8e36"
          intensity={lightIntensity}
          distance={lightDistance}
          decay={2}
        />
      )}
    </group>
  );
}
