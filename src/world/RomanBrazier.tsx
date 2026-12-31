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

    // HDR warm-white core -> glowing golden orange -> deep amber outer tip (drives EffectComposer Bloom)
    float core = smoothstep(0.42, 0.94, shape) * (1.0 - y * 0.78);
    vec3 outerCol = vec3(1.9, 0.36, 0.04);
    vec3 midCol = vec3(3.2, 1.22, 0.15);
    vec3 coreCol = vec3(5.0, 3.25, 1.30);
    vec3 col = mix(outerCol, midCol, smoothstep(0.12, 0.56, shape));
    col = mix(col, coreCol, core);

    float alpha = shape * (0.86 + 0.14 * n2);
    gl_FragColor = vec4(col, alpha);
  }
`;

// Shared soft radial additive bloom halo texture (created once, zero per-brazier allocations)
let sharedGlowTex: THREE.CanvasTexture | null = null;
function getGlowHaloTexture(): THREE.CanvasTexture {
  if (sharedGlowTex) return sharedGlowTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  g.addColorStop(0.0, 'rgba(255, 212, 128, 0.92)');
  g.addColorStop(0.24, 'rgba(255, 128, 32, 0.58)');
  g.addColorStop(0.55, 'rgba(255, 76, 12, 0.22)');
  g.addColorStop(1.0, 'rgba(255, 48, 0, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  sharedGlowTex = t;
  return t;
}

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
        toneMapped: false,
      }),
    [phase]
  );

  const glowMat = useMemo(
    () =>
      new THREE.SpriteMaterial({
        map: getGlowHaloTexture(),
        color: new THREE.Color(2.2, 0.88, 0.20),
        transparent: true,
        opacity: 0.44,
        depthTest: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    []
  );

  const emberDiscMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(3.6, 1.05, 0.14),
        transparent: true,
        opacity: 0.52,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    []
  );

  const lightRef = useRef<THREE.PointLight>(null);

  useEffect(() => {
    return () => {
      flameMat.dispose();
      glowMat.dispose();
      emberDiscMat.dispose();
    };
  }, [flameMat, glowMat, emberDiscMat]);

  useFrame((_state, delta) => {
    if (reducedMotion) {
      if (lightRef.current) lightRef.current.intensity = lightIntensity;
      glowMat.opacity = 0.44;
      return;
    }
    const dt = Math.min(delta, 0.05);
    flameMat.uniforms.uTime.value += dt;
    const t = flameMat.uniforms.uTime.value + phase;
    const flicker = 1.0 + Math.sin(t * 7.3) * 0.055 + Math.sin(t * 13.7) * 0.045;
    glowMat.opacity = 0.40 + (flicker - 0.90) * 0.60;
    emberDiscMat.opacity = 0.44 + (flicker - 0.90) * 0.55;
    if (lightRef.current) {
      lightRef.current.intensity = lightIntensity * flicker;
    }
  });

  return (
    <group position={position} scale={[scale, scale, scale]}>
      <mesh geometry={brazierGeo} castShadow material={kit.bronzeHardware} userData={{ noSmallCull: true }} />
      <mesh position={[0, 0.87, 0]} geometry={coalBedGeo} material={kit.brazierEmber} userData={{ noSmallCull: true }} />
      {/* Glowing ember-bed thermal cushion */}
      <mesh position={[0, 0.905, 0]} rotation={[-Math.PI / 2, 0, 0]} material={emberDiscMat} renderOrder={2} userData={{ noSmallCull: true }}>
        <circleGeometry args={[0.21, 14]} />
      </mesh>
      {FLAME_ANGLES.map((rotY, idx) => (
        <mesh
          key={idx}
          position={[0, 1.15, 0]}
          rotation={[0, rotY, 0]}
          material={flameMat}
          renderOrder={2}
          userData={{ noSmallCull: true }}
        >
          <planeGeometry args={[0.36, 0.44]} />
        </mesh>
      ))}
      {/* Soft radial optical bloom halo wrapped tightly around flame */}
      <sprite position={[0, 1.08, 0]} scale={[0.76, 0.76, 1]} material={glowMat} renderOrder={3} raycast={() => {}} userData={{ noSmallCull: true }} />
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
