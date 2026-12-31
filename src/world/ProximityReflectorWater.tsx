import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useIasosStore, type QualityPreset } from '../state/useIasosStore.ts';
import { getLightingPresetConfig } from './sunDirection.ts';
import {
  bindAtmosphereUniforms,
  buildAtmoFogFragmentChunk,
  GLSL_ATMO_UNIFORMS,
} from './atmosphericFog.ts';

interface ProximityReflectorWaterProps {
  width: number;
  depth: number;
  position: [number, number, number];
  worldCenter: [number, number, number];
  qualityPreset: QualityPreset;
  color: string;
  threshold?: number;
  hasSpout?: boolean;
}

const POOL_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const POOL_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uShallowColor;
  uniform vec3 uDeepColor;
  uniform vec3 uSkyColor;
  uniform vec3 uSunColor;
  uniform vec3 uSunDir;
  uniform float uHasSpout;
  uniform float uLightScale;
  uniform vec2 uPoolSize;
  varying vec2 vUv;
  varying vec3 vWorldPos;
  ${GLSL_ATMO_UNIFORMS}

  float pHash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float pNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = pHash(i);
    float b = pHash(i + vec2(1.0, 0.0));
    float c = pHash(i + vec2(0.0, 1.0));
    float d = pHash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float pFbm(vec2 p) {
    return pNoise(p) * 0.58 + pNoise(p * 2.13 + vec2(5.2, 1.3)) * 0.42;
  }

  float waveHeight(vec2 mPos, vec2 centered, float t) {
    float r = length(centered);
    float breeze =
      sin(mPos.x * 3.8 + t * 1.45) * 0.008 +
      sin(mPos.y * 4.9 - t * 1.25 + 1.1) * 0.007 +
      (pNoise(mPos * 2.4 + vec2(t * 0.35, -t * 0.28)) - 0.5) * 0.014;
    float spout = 0.0;
    if (uHasSpout > 0.5) {
      float falloff = exp(-r * 1.25);
      spout = sin(r * 21.0 - t * 5.2) * 0.022 * falloff;
    }
    return breeze + spout;
  }

  void main() {
    vec2 mPos = (vUv - 0.5) * uPoolSize;
    float eps = 0.06;
    float hC = waveHeight(mPos, mPos, uTime);
    float hX = waveHeight(mPos + vec2(eps, 0.0), mPos + vec2(eps, 0.0), uTime);
    float hZ = waveHeight(mPos + vec2(0.0, eps), mPos + vec2(0.0, eps), uTime);
    vec3 N = normalize(vec3((hC - hX) / eps * 0.9, 1.0, (hC - hZ) / eps * 0.9));

    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uSunDir);

    // Subtle parallax refraction onto submerged wet Roman marble basin floor (0.48 m deep)
    float poolDepth = 0.48;
    vec2 refrOff = (-V.xz / max(0.32, V.y)) * poolDepth * 0.28 + N.xz * 0.14;
    vec2 floorP = mPos + refrOff;
    vec2 tileUv = floorP / 0.55;
    vec2 cell = floor(tileUv);
    vec2 f = fract(tileUv);
    float grout = smoothstep(0.0, 0.06, min(f.x, 1.0 - f.x)) * smoothstep(0.0, 0.06, min(f.y, 1.0 - f.y));
    float tone = 0.88 + pHash(cell) * 0.18;
    vec3 marbleTile = mix(vec3(0.14, 0.13, 0.11), vec3(0.26, 0.25, 0.22) * tone, grout);

    // Deep ambient occlusion along all 4 recessed inner basin walls gives unmistakable 3D depth
    vec2 edgeDist = min(vUv, 1.0 - vUv) * uPoolSize;
    float wallDist = min(edgeDist.x, edgeDist.y);
    float wallAo = smoothstep(0.0, 0.55, wallDist);
    marbleTile *= mix(0.24, 0.90, wallAo);

    // Restrained underwater caustics dancing on submerged marble tiles
    float c1 = pFbm(floorP * 2.1 + vec2(uTime * 0.42, -uTime * 0.31));
    float c2 = pFbm(floorP * 2.6 - vec2(uTime * 0.29, uTime * 0.38));
    float caust = pow(clamp(1.0 - abs(c1 - c2) * 3.8, 0.0, 1.0), 2.8);
    marbleTile += vec3(0.08, 0.13, 0.11) * caust * (0.45 + 0.55 * wallAo);

    // Muted mineral Aegean pool tint matched to surrounding stone luminance
    vec3 tintedFloor = mix(uDeepColor, uShallowColor * 0.50 + marbleTile * 0.78, 0.56 + 0.24 * wallAo);
    tintedFloor = mix(tintedFloor, uShallowColor, 0.18) * uLightScale;

    // Schlick Fresnel sky reflection + restrained sunlit ripple sparkle
    float fresnel = 0.03 + 0.76 * pow(1.0 - max(dot(N, V), 0.0), 4.0);
    vec3 col = mix(tintedFloor, uSkyColor * uLightScale, clamp(fresnel * 0.50, 0.0, 0.52));

    vec3 H = normalize(L + V);
    float ndh = max(dot(N, H), 0.0);
    float spec = pow(ndh, 280.0) * 0.48 + pow(ndh, 36.0) * 0.06;
    col += uSunColor * spec * uLightScale;

    // Subtle warm-toned meniscus edge + aerated splash foam ring around central fountain spout
    float edgeMeniscus = (1.0 - smoothstep(0.01, 0.10, wallDist)) * 0.18;
    float spoutFoam = 0.0;
    if (uHasSpout > 0.5) {
      float r = length(mPos);
      float ringNoise = pNoise(mPos * 9.0 + vec2(uTime * 1.8, -uTime * 1.4));
      spoutFoam = (1.0 - smoothstep(0.22, 0.56, r)) * (0.40 + 0.60 * ringNoise);
    }
    col = mix(col, vec3(0.46, 0.44, 0.40) * uLightScale, clamp(edgeMeniscus + spoutFoam * 0.48, 0.0, 0.44));

    gl_FragColor = vec4(col, mix(0.88, 0.96, clamp(fresnel * 0.4 + spoutFoam * 0.35, 0.0, 1.0)));
    ${buildAtmoFogFragmentChunk('vWorldPos')}
  }
`;

/**
 * Lightweight animated Roman pool/fountain water shader (~0.05 ms GPU cost, zero extra scene passes).
 * Renders parallax-refracted submerged marble tiles, wall AO depth, animated caustics, concentric
 * fountain ripples, Fresnel sky reflection, sunlit glints, and aerial perspective fog on all presets.
 */
export function ProximityReflectorWater({
  width,
  depth,
  position,
  color,
  hasSpout = false,
}: ProximityReflectorWaterProps) {
  const lightingPreset = useIasosStore((s) => s.lightingPreset);
  const reducedMotion = useIasosStore((s) => s.settings.reducedMotion);
  const timeRef = useRef(0);

  const geo = useMemo(() => new THREE.PlaneGeometry(width, depth, 1, 1), [width, depth]);

  const material = useMemo(() => {
    const shallow = new THREE.Color(color).lerp(new THREE.Color('#1c4c54'), 0.58);
    const deep = new THREE.Color(color).lerp(new THREE.Color('#071a22'), 0.72);
    const mat = new THREE.ShaderMaterial({
      vertexShader: POOL_VERT,
      fragmentShader: POOL_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uShallowColor: { value: shallow },
        uDeepColor: { value: deep },
        uSkyColor: { value: new THREE.Color('#765a44') },
        uSunColor: { value: new THREE.Color('#ffd394') },
        uSunDir: { value: new THREE.Vector3(-190, 62, 120).normalize() },
        uHasSpout: { value: hasSpout ? 1.0 : 0.0 },
        uLightScale: { value: 0.56 },
        uPoolSize: { value: new THREE.Vector2(width, depth) },
      },
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    bindAtmosphereUniforms(mat as unknown as THREE.WebGLProgramParametersWithUniforms);
    return mat;
  }, [color, hasSpout, width, depth]);

  useEffect(() => {
    return () => {
      geo.dispose();
      material.dispose();
    };
  }, [geo, material]);

  useFrame((_state, delta) => {
    if (!reducedMotion) {
      timeRef.current += Math.min(delta, 0.1);
    }
    material.uniforms.uTime.value = timeRef.current;
    const cfg = getLightingPresetConfig(lightingPreset);
    material.uniforms.uSunDir.value.set(cfg.sunPos[0], cfg.sunPos[1], cfg.sunPos[2]).normalize();
    if (lightingPreset === 'late_afternoon') {
      material.uniforms.uSkyColor.value.set('#765a44');
      material.uniforms.uSunColor.value.set('#ffd394');
      material.uniforms.uLightScale.value = 0.56;
    } else if (lightingPreset === 'sunrise') {
      material.uniforms.uSkyColor.value.set('#7e5b5c');
      material.uniforms.uSunColor.value.set('#ffc48e');
      material.uniforms.uLightScale.value = 0.58;
    } else if (lightingPreset === 'full_moon') {
      material.uniforms.uSkyColor.value.set('#14253f');
      material.uniforms.uSunColor.value.set('#9ec0ee');
      material.uniforms.uLightScale.value = 0.42;
    } else {
      material.uniforms.uSkyColor.value.set('#4d7998');
      material.uniforms.uSunColor.value.set('#fff3db');
      material.uniforms.uLightScale.value = 0.88;
    }
  });

  return (
    <mesh
      position={position}
      rotation={[-Math.PI / 2, 0, 0]}
      geometry={geo}
      material={material}
      renderOrder={2}
    />
  );
}
