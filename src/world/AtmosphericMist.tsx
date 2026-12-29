import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useIasosStore } from '../state/useIasosStore.ts';
import {
  bindAtmosphereUniforms,
  GLSL_ATMO_UNIFORMS,
  syncAtmospherePreset,
} from './atmosphericFog.ts';

interface MistLayerSpec {
  id: string;
  x: number;
  y: number;
  z: number;
  w: number;
  d: number;
  speedX: number;
  speedZ: number;
  opacityScale: number;
  phase: number;
}

const MIST_LAYERS: ReadonlyArray<MistLayerSpec> = [
  // Coastal sea-mist over Western Harbour bay
  { id: 'mist-wh-low', x: -95, y: 3.2, z: 360, w: 260, d: 440, speedX: 0.011, speedZ: 0.006, opacityScale: 1.0, phase: 0.3 },
  // Coastal sea-mist over Eastern Harbour bay
  { id: 'mist-eh-low', x: 470, y: 7.4, z: 210, w: 260, d: 460, speedX: -0.009, speedZ: 0.007, opacityScale: 0.92, phase: 2.1 },
  // Wide southern Aegean outer horizon veil
  { id: 'mist-south-veil', x: 140, y: 4.6, z: 680, w: 560, d: 260, speedX: 0.014, speedZ: -0.005, opacityScale: 0.85, phase: 4.4 },
  // Subtle hillside & isthmus valley mist ribbon
  { id: 'mist-valley', x: 45, y: 14.5, z: 220, w: 380, d: 320, speedX: 0.008, speedZ: 0.009, opacityScale: 0.58, phase: 1.7 },
];

const MIST_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const MIST_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uOpacityScale;
  uniform vec2 uDriftDir;
  uniform float uPhase;
  ${GLSL_ATMO_UNIFORMS}
  varying vec2 vUv;
  varying vec3 vWorldPos;

  float mHash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  float mNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mHash(i + vec2(0.0, 0.0)), mHash(i + vec2(1.0, 0.0)), u.x),
      mix(mHash(i + vec2(0.0, 1.0)), mHash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }
  float mFbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 3; i++) {
      v += a * mNoise(p);
      p = rot * p * 2.03 + vec2(7.1, 3.3);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 toFrag = vWorldPos - cameraPosition;
    float camDist = length(toFrag);
    vec3 ray = toFrag / max(camDist, 1e-4);

    // Invisible radial perimeter fade
    float radial = smoothstep(0.50, 0.14, length(vUv - 0.5));
    // Smooth proximity fade so walking through never pops
    float nearFade = smoothstep(22.0, 72.0, camDist);
    // Viewing-angle fade: vanish at extreme grazing edges AND steep top-down views
    float absY = abs(ray.y);
    float angleFade = smoothstep(0.05, 0.28, absY) * (1.0 - smoothstep(0.62, 0.90, absY));

    vec2 baseUv = vWorldPos.xz * 0.0085 + uDriftDir * uTime + vec2(uPhase, -uPhase * 0.7);
    vec2 warp = vec2(mFbm(baseUv * 0.75 + vec2(3.1, 1.7)), mFbm(baseUv * 0.75 + vec2(-5.2, 4.9))) - 0.5;
    float wisp = mFbm(baseUv + warp * 0.85);
    float cloud = smoothstep(0.32, 0.78, wisp);

    float sunDot = max(dot(ray, normalize(uAtmoSunDir)), 0.0);
    vec3 tint = mix(uAtmoValleyColor, uAtmoFogSunColor, pow(sunDot, 3.0) * 0.72);

    float alpha = radial * nearFade * angleFade * cloud * min(0.24, 0.16 * uAtmoDensity) * uOpacityScale;
    if (alpha < 0.003) discard;
    gl_FragColor = vec4(tint, alpha);
  }
`;

/**
 * Lightweight drifting Aegean coastal & valley mist layers (4 draw calls total).
 * Also keeps shared `atmo*` uniforms live-synced with lightingPreset & atmosphericDensity.
 */
export function AtmosphericMist() {
  const lightingPreset = useIasosStore((s) => s.lightingPreset);
  const atmosphericDensity = useIasosStore((s) => s.godRaysParams.atmosphericDensity);
  const reducedMotion = useIasosStore((s) => s.settings.reducedMotion);
  const qualityPreset = useIasosStore((s) => s.qualityPreset);

  const timeRef = useRef(0);
  const geo = useMemo(() => new THREE.PlaneGeometry(1, 1, 1, 1), []);

  const materials = useMemo(() => {
    return MIST_LAYERS.map((spec) => {
      const mat = new THREE.ShaderMaterial({
        vertexShader: MIST_VERT,
        fragmentShader: MIST_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uOpacityScale: { value: spec.opacityScale },
          uDriftDir: { value: new THREE.Vector2(spec.speedX, spec.speedZ) },
          uPhase: { value: spec.phase },
        },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
      });
      bindAtmosphereUniforms(mat as unknown as THREE.WebGLProgramParametersWithUniforms);
      return mat;
    });
  }, []);

  useEffect(() => {
    syncAtmospherePreset(lightingPreset, atmosphericDensity);
  }, [lightingPreset, atmosphericDensity]);

  useEffect(() => {
    return () => {
      geo.dispose();
      materials.forEach((m) => m.dispose());
    };
  }, [geo, materials]);

  useFrame((_state, delta) => {
    syncAtmospherePreset(lightingPreset, atmosphericDensity);
    if (!reducedMotion) {
      timeRef.current += Math.min(delta, 0.1);
    }
    const t = timeRef.current;
    for (let i = 0; i < materials.length; i++) {
      materials[i].uniforms.uTime.value = t;
    }
  });

  if (qualityPreset === 'low') return null;

  const layers = qualityPreset === 'high' ? MIST_LAYERS : MIST_LAYERS.slice(0, 2);

  return (
    <group name="aegean-coastal-mist">
      {layers.map((spec, i) => (
        <mesh
          key={spec.id}
          name={spec.id}
          geometry={geo}
          material={materials[i]}
          position={[spec.x, spec.y, spec.z]}
          rotation={[-Math.PI / 2, 0, 0]}
          scale={[spec.w, spec.d, 1]}
          renderOrder={4}
        />
      ))}
    </group>
  );
}
