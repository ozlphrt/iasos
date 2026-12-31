import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { MaterialKit } from './proceduralMaterials.ts';
import { computeBrazierFlicker } from './brazierRegistry.ts';
import { getBrazierDesignGeometries, type BrazierVariant } from './brazierDesigns.ts';
import { getLightingPresetConfig } from './sunDirection.ts';
import { useIasosStore } from '../state/useIasosStore.ts';

interface RomanBrazierProps {
  position: [number, number, number];
  scale?: number;
  variant?: BrazierVariant;
  kit: MaterialKit;
  brazierGeo?: THREE.BufferGeometry;
  coalBedGeo?: THREE.BufferGeometry;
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
    float halfW = mix(0.84, 0.08, pow(y, 0.72)) * (0.78 + n2 * 0.42);
    float body = 1.0 - smoothstep(halfW * 0.30, halfW, abs(xW));
    float baseFade = smoothstep(0.0, 0.12, y);
    float tipFade = 1.0 - smoothstep(0.56, 0.97, y - (n1 - 0.5) * 0.18);
    float edgeFadeX = 1.0 - smoothstep(0.74, 0.98, abs(x));
    float shape = clamp(body * baseFade * tipFade * edgeFadeX, 0.0, 1.0);

    if (shape < 0.02) discard;

    // High-HDR warm-white core -> glowing golden orange -> deep amber outer tip (drives EffectComposer Bloom)
    float core = smoothstep(0.38, 0.92, shape) * (1.0 - y * 0.72);
    vec3 outerCol = vec3(2.4, 0.48, 0.05);
    vec3 midCol = vec3(4.4, 1.65, 0.22);
    vec3 coreCol = vec3(7.2, 4.80, 2.00);
    vec3 col = mix(outerCol, midCol, smoothstep(0.10, 0.52, shape));
    col = mix(col, coreCol, core);

    float alpha = shape * (0.90 + 0.10 * n2);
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
  const g = ctx.createRadialGradient(64, 64, 1, 64, 64, 64);
  g.addColorStop(0.0, 'rgba(255, 228, 160, 1.0)');
  g.addColorStop(0.16, 'rgba(255, 174, 72, 0.80)');
  g.addColorStop(0.36, 'rgba(255, 112, 24, 0.40)');
  g.addColorStop(0.64, 'rgba(255, 68, 10, 0.14)');
  g.addColorStop(1.0, 'rgba(255, 42, 0, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  sharedGlowTex = t;
  return t;
}

// Shared contact + 3-leg radial tripod shadow texture (dark soft base shadow beneath basin)
let sharedContactShadowTex: THREE.CanvasTexture | null = null;
function getContactShadowTexture(): THREE.CanvasTexture {
  if (sharedContactShadowTex) return sharedContactShadowTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);

  // Soft circular bowl shadow directly beneath tripod
  const core = ctx.createRadialGradient(64, 64, 4, 64, 64, 44);
  core.addColorStop(0.0, 'rgba(10, 6, 3, 0.72)');
  core.addColorStop(0.45, 'rgba(14, 9, 4, 0.42)');
  core.addColorStop(0.78, 'rgba(16, 10, 5, 0.12)');
  core.addColorStop(1.0, 'rgba(16, 10, 5, 0.0)');
  ctx.fillStyle = core;
  ctx.fillRect(0, 0, 128, 128);

  // Three subtle radial bronze tripod leg shadows fanning outward
  ctx.save();
  ctx.translate(64, 64);
  for (let i = 0; i < 3; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI * 2) / 3 + 0.35);
    const legGrad = ctx.createLinearGradient(0, 0, 58, 0);
    legGrad.addColorStop(0.0, 'rgba(8, 5, 2, 0.58)');
    legGrad.addColorStop(0.55, 'rgba(12, 7, 3, 0.24)');
    legGrad.addColorStop(1.0, 'rgba(12, 7, 3, 0.0)');
    ctx.fillStyle = legGrad;
    ctx.beginPath();
    ctx.moveTo(10, -5);
    ctx.lineTo(58, -11);
    ctx.lineTo(58, 11);
    ctx.lineTo(10, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  sharedContactShadowTex = t;
  return t;
}

// Shared warm floor bounce ring (darkened cavity beneath bowl -> warm amber bounce ring outside)
let sharedFloorBounceTex: THREE.CanvasTexture | null = null;
function getFloorBounceTexture(): THREE.CanvasTexture {
  if (sharedFloorBounceTex) return sharedFloorBounceTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  g.addColorStop(0.0, 'rgba(0, 0, 0, 0.0)');
  g.addColorStop(0.14, 'rgba(80, 32, 6, 0.08)');
  g.addColorStop(0.32, 'rgba(255, 146, 52, 0.62)');
  g.addColorStop(0.58, 'rgba(255, 110, 26, 0.24)');
  g.addColorStop(0.84, 'rgba(205, 68, 12, 0.06)');
  g.addColorStop(1.0, 'rgba(160, 42, 4, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  sharedFloorBounceTex = t;
  return t;
}

const FLAME_ANGLES = [0, Math.PI / 3, (2 * Math.PI) / 3];

/**
 * Reusable oxidized Roman bronze tripod brazier with low-profile lumpy charred coals,
 * 3 crossed animated shader flame tongues, tripod contact shadow disc, and warm
 * bowl-shadowed floor bounce ring flickering in lockstep with FirelightManager.
 */
export function RomanBrazier({
  position,
  scale = 1,
  variant = 'ceremonial',
  kit,
  brazierGeo: _brazierGeo,
  coalBedGeo: _coalBedGeo,
  withLight = false,
  lightIntensity = 2.6,
  lightDistance = 8,
  reducedMotion = false,
  phaseOffset,
}: RomanBrazierProps) {
  const design = useMemo(() => getBrazierDesignGeometries(variant), [variant]);
  const meta = design.meta;
  const lightingPreset = useIasosStore((s) => s.lightingPreset);
  const fireScale = getLightingPresetConfig(lightingPreset).fireScale;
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

  const glowCoreMat = useMemo(
    () =>
      new THREE.SpriteMaterial({
        map: getGlowHaloTexture(),
        color: new THREE.Color(3.4, 1.55, 0.36),
        transparent: true,
        opacity: 0.68,
        depthTest: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    []
  );

  const glowCoronaMat = useMemo(
    () =>
      new THREE.SpriteMaterial({
        map: getGlowHaloTexture(),
        color: new THREE.Color(2.4, 0.78, 0.14),
        transparent: true,
        opacity: 0.34,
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
        color: new THREE.Color(5.5, 1.65, 0.22),
        transparent: true,
        opacity: 0.74,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    []
  );

  const contactShadowMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: getContactShadowTexture(),
        transparent: true,
        opacity: 0.66,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    []
  );

  const floorBounceMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: getFloorBounceTexture(),
        color: new THREE.Color(1.25, 0.72, 0.34),
        transparent: true,
        opacity: 0.36,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      }),
    []
  );

  const lightRef = useRef<THREE.PointLight>(null);
  const shadowDiscRef = useRef<THREE.Mesh>(null);
  const bounceDiscRef = useRef<THREE.Mesh>(null);
  const simTimeRef = useRef(0);

  useEffect(() => {
    return () => {
      flameMat.dispose();
      glowCoreMat.dispose();
      glowCoronaMat.dispose();
      emberDiscMat.dispose();
      contactShadowMat.dispose();
      floorBounceMat.dispose();
    };
  }, [flameMat, glowCoreMat, glowCoronaMat, emberDiscMat, contactShadowMat, floorBounceMat]);

  useFrame((_state, delta) => {
    const dt = Math.min(delta, 0.05);
    if (!reducedMotion) {
      simTimeRef.current += dt;
      flameMat.uniforms.uTime.value = simTimeRef.current;
    }
    const fl = computeBrazierFlicker(simTimeRef.current, phase, reducedMotion);
    const flicker = fl.intensity;
    const visualFireBoost = Math.max(0.65, Math.min(1.45, 0.52 + fireScale * 0.48));
    glowCoreMat.opacity = (0.58 + (flicker - 0.87) * 0.75) * visualFireBoost;
    glowCoronaMat.opacity = (0.28 + (flicker - 0.87) * 0.50) * visualFireBoost;
    emberDiscMat.opacity = (0.66 + (flicker - 0.87) * 0.55) * Math.min(1.25, visualFireBoost);
    floorBounceMat.opacity = Math.min(0.62, 0.16 * fireScale * flicker);
    contactShadowMat.opacity = lightingPreset === 'full_moon' ? 0.82 : 0.62;
    if (shadowDiscRef.current) {
      shadowDiscRef.current.rotation.z = fl.rotJitter;
    }
    if (bounceDiscRef.current) {
      const s = 1.0 + (flicker - 1.0) * 0.22;
      bounceDiscRef.current.scale.set(s, s, 1);
    }
    if (lightRef.current) {
      lightRef.current.intensity = lightIntensity * fireScale * flicker;
    }
  });

  return (
    <group position={position} scale={[scale, scale, scale]}>
      {/* Grounded contact + 3-leg radial tripod shadow disc */}
      <mesh
        ref={shadowDiscRef}
        position={[0, 0.015, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        material={contactShadowMat}
        renderOrder={1}
        raycast={() => {}}
        userData={{ noSmallCull: true }}
      >
        <planeGeometry args={[meta.shadowRadius * 2, meta.shadowRadius * 2]} />
      </mesh>
      {/* Bowl-shadowed warm amber floor bounce halo (works on distant braziers with 0 point lights!) */}
      <mesh
        ref={bounceDiscRef}
        position={[0, 0.018, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        material={floorBounceMat}
        renderOrder={1}
        raycast={() => {}}
        userData={{ noSmallCull: true }}
      >
        <planeGeometry args={[meta.bounceRadius * 2, meta.bounceRadius * 2]} />
      </mesh>
      {design.stoneGeo && (
        <mesh
          geometry={design.stoneGeo}
          castShadow
          receiveShadow
          material={variant === 'harbour' ? kit.limestoneDark : kit.dressedPaleStone}
          userData={{ noSmallCull: true }}
        />
      )}
      <mesh
        geometry={design.metalGeo}
        castShadow
        receiveShadow
        material={kit.bronzeHardware}
        userData={{ noSmallCull: true }}
      />
      <mesh
        position={[0, meta.coalOffsetY, 0]}
        geometry={design.coalBedGeo}
        material={kit.brazierEmber}
        userData={{ noSmallCull: true }}
      />
      {/* Glowing ember-bed thermal cushion */}
      <mesh
        position={[0, meta.coalOffsetY + 0.04, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        material={emberDiscMat}
        renderOrder={2}
        userData={{ noSmallCull: true }}
      >
        <circleGeometry args={[meta.emberRadius, 16]} />
      </mesh>
      {FLAME_ANGLES.map((rotY, idx) => (
        <mesh
          key={idx}
          position={[0, meta.flameOffsetY, 0]}
          rotation={[0, rotY, 0]}
          material={flameMat}
          renderOrder={2}
          userData={{ noSmallCull: true }}
        >
          <planeGeometry args={[meta.flameWidth, meta.flameHeight]} />
        </mesh>
      ))}
      {/* 2-layer concentric additive optical bloom stack (works identically in Balanced & High!) */}
      <sprite
        position={[0, meta.flameOffsetY - 0.10, 0]}
        scale={[meta.glowCoreScale[0], meta.glowCoreScale[1], 1]}
        material={glowCoreMat}
        renderOrder={3}
        raycast={() => {}}
        userData={{ noSmallCull: true }}
      />
      <sprite
        position={[0, meta.flameOffsetY - 0.04, 0]}
        scale={[meta.glowCoronaScale[0], meta.glowCoronaScale[1], 1]}
        material={glowCoronaMat}
        renderOrder={3}
        raycast={() => {}}
        userData={{ noSmallCull: true }}
      />
      {withLight && (
        <pointLight
          ref={lightRef}
          position={[0, meta.flameOffsetY + 0.18, 0]}
          color="#ff8e36"
          intensity={lightIntensity}
          distance={lightDistance}
          decay={2}
        />
      )}
    </group>
  );
}
