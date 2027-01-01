import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { MaterialKit } from './proceduralMaterials.ts';
import { getBrazierDesignGeometries } from './brazierDesigns.ts';
import type { WorldBrazierSpec } from './brazierRegistry.ts';
import { getLightingPresetConfig } from './sunDirection.ts';
import { useIasosStore } from '../state/useIasosStore.ts';

const INST_FLAME_VERT = /* glsl */ `
  attribute float aPhase;
  uniform float uTime;
  varying vec2 vUv;
  varying float vPhase;
  void main() {
    vUv = uv;
    vPhase = aPhase;
    // Rotate flame plane cleanly around local Y while keeping upright in world space
    vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const INST_FLAME_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uVisualBoost;
  varying vec2 vUv;
  varying float vPhase;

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
    float t = uTime * 2.8 + vPhase;
    float x = (vUv.x - 0.5) * 2.0;
    float y = clamp(vUv.y, 0.0, 1.0);
    float n1 = fbm2(vec2(x * 1.9 + 2.4, y * 2.6 - t * 1.15));
    float n2 = fbm2(vec2(x * 3.1 - 1.3, y * 4.0 - t * 1.75));
    float sway = (n1 - 0.5) * 0.58 * y;
    float xW = x + sway;
    float halfW = mix(0.84, 0.08, pow(y, 0.72)) * (0.78 + n2 * 0.42);
    float body = 1.0 - smoothstep(halfW * 0.30, halfW, abs(xW));
    float baseFade = smoothstep(0.0, 0.12, y);
    float tipFade = 1.0 - smoothstep(0.56, 0.97, y - (n1 - 0.5) * 0.18);
    float edgeFadeX = 1.0 - smoothstep(0.74, 0.98, abs(x));
    float shape = clamp(body * baseFade * tipFade * edgeFadeX, 0.0, 1.0);
    if (shape < 0.02) discard;

    float core = smoothstep(0.38, 0.92, shape) * (1.0 - y * 0.72);
    vec3 outerCol = vec3(2.4, 0.48, 0.05);
    vec3 midCol = vec3(4.4, 1.65, 0.22);
    vec3 coreCol = vec3(7.2, 4.80, 2.00);
    vec3 col = mix(outerCol, midCol, smoothstep(0.10, 0.52, shape));
    col = mix(col, coreCol, core);
    float alpha = shape * (0.90 + 0.10 * n2) * min(1.25, uVisualBoost);
    gl_FragColor = vec4(col, alpha);
  }
`;

const GLOW_VERT = /* glsl */ `
  attribute float aPhase;
  attribute float aRadius;
  varying vec2 vUv;
  varying float vPhase;
  void main() {
    vUv = uv;
    vPhase = aPhase;
    vec3 center = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vec3 wp = center + right * ((uv.x - 0.5) * aRadius * 2.0) + up * ((uv.y - 0.5) * aRadius * 2.0);
    gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  }
`;

const GLOW_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uVisualBoost;
  varying vec2 vUv;
  varying float vPhase;
  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float d = length(p);
    if (d > 1.0) discard;
    float flick = 0.92 + 0.05 * sin((uTime + vPhase) * 5.1) + 0.03 * sin((uTime + vPhase) * 9.7 + 1.3);
    float core = exp(-d * d * 8.5) * 0.62;
    float corona = exp(-d * d * 2.8) * 0.28;
    float a = (core + corona) * uVisualBoost * flick;
    vec3 col = mix(vec3(2.4, 0.78, 0.14), vec3(3.6, 1.85, 0.55), clamp(core * 1.4, 0.0, 1.0));
    gl_FragColor = vec4(col * a, a);
  }
`;

let sharedBounceTex: THREE.CanvasTexture | null = null;
function getBounceTex(): THREE.CanvasTexture {
  if (sharedBounceTex) return sharedBounceTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  g.addColorStop(0.0, 'rgba(0,0,0,0.0)');
  g.addColorStop(0.14, 'rgba(80,32,6,0.08)');
  g.addColorStop(0.32, 'rgba(255,146,52,0.62)');
  g.addColorStop(0.58, 'rgba(255,110,26,0.24)');
  g.addColorStop(0.84, 'rgba(205,68,12,0.06)');
  g.addColorStop(1.0, 'rgba(160,42,4,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  sharedBounceTex = t;
  return t;
}

let sharedShadowTex: THREE.CanvasTexture | null = null;
function getShadowTex(): THREE.CanvasTexture {
  if (sharedShadowTex) return sharedShadowTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 52);
  g.addColorStop(0.0, 'rgba(10,6,3,0.74)');
  g.addColorStop(0.45, 'rgba(14,9,4,0.42)');
  g.addColorStop(0.80, 'rgba(16,10,5,0.12)');
  g.addColorStop(1.0, 'rgba(16,10,5,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  sharedShadowTex = t;
  return t;
}

const FLAME_ANGLES = [0, Math.PI / 2];

interface BatchedCivicBraziersProps {
  braziers: ReadonlyArray<WorldBrazierSpec>;
  kit: MaterialKit;
}

/**
 * Instanced renderer for all approved square stone-pedestal `civic` braziers added in QA Round 2
 * (Balık Pazarı ×4, Roman Agora porticos ×8, South Agora ×4, Bouleuterion interior ×2, Demeter ×2,
 * breakwater path braziers ×9). Renders ALL instances in just 6 shared draw calls with zero
 * `<pointLight>`s in Balanced mode.
 */
export function BatchedCivicBraziers({ braziers, kit }: BatchedCivicBraziersProps) {
  const lightingPreset = useIasosStore((s) => s.lightingPreset);
  const reducedMotion = useIasosStore((s) => s.settings.reducedMotion);
  const fireScale = getLightingPresetConfig(lightingPreset).fireScale;
  const design = useMemo(() => getBrazierDesignGeometries('civic'), []);
  const meta = design.meta;

  const stoneRef = useRef<THREE.InstancedMesh>(null);
  const metalRef = useRef<THREE.InstancedMesh>(null);
  const coalRef = useRef<THREE.InstancedMesh>(null);
  const flameRef = useRef<THREE.InstancedMesh>(null);
  const glowRef = useRef<THREE.InstancedMesh>(null);
  const shadowRef = useRef<THREE.InstancedMesh>(null);
  const bounceRef = useRef<THREE.InstancedMesh>(null);
  const simTimeRef = useRef(0);

  const flameQuadGeo = useMemo(() => new THREE.PlaneGeometry(meta.flameWidth, meta.flameHeight), [meta]);
  const glowQuadGeo = useMemo(() => new THREE.PlaneGeometry(1, 1), []);
  const discGeo = useMemo(() => new THREE.PlaneGeometry(1, 1), []);
  const coalDomeGeo = useMemo(() => {
    const g = new THREE.SphereGeometry(0.34, 8, 4, 0, Math.PI * 2, 0, Math.PI * 0.52);
    g.scale(1, 0.42, 1);
    return g;
  }, []);

  const flameMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: INST_FLAME_VERT,
        fragmentShader: INST_FLAME_FRAG,
        uniforms: { uTime: { value: 0 }, uVisualBoost: { value: 1 } },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    []
  );

  const glowMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: GLOW_VERT,
        fragmentShader: GLOW_FRAG,
        uniforms: { uTime: { value: 0 }, uVisualBoost: { value: 1 } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    []
  );

  const shadowMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: getShadowTex(),
        transparent: true,
        opacity: 0.66,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    []
  );

  const bounceMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: getBounceTex(),
        color: new THREE.Color(1.25, 0.72, 0.34),
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      }),
    []
  );

  useEffect(
    () => () => {
      flameQuadGeo.dispose();
      glowQuadGeo.dispose();
      discGeo.dispose();
      coalDomeGeo.dispose();
      flameMat.dispose();
      glowMat.dispose();
      shadowMat.dispose();
      bounceMat.dispose();
    },
    [flameQuadGeo, glowQuadGeo, discGeo, coalDomeGeo, flameMat, glowMat, shadowMat, bounceMat]
  );

  const count = braziers.length;
  const flameCount = count * FLAME_ANGLES.length;

  useEffect(() => {
    if (count === 0) return;
    const dummy = new THREE.Object3D();
    const glowPhases = new Float32Array(count);
    const glowRadii = new Float32Array(count);
    const flamePhases = new Float32Array(flameCount);

    for (let i = 0; i < count; i++) {
      const b = braziers[i];
      const sc = b.scale;

      // Pedestal stone + metal bowl
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, (i * 0.5) % (Math.PI * 2) < 0 ? 0 : 0, 0);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      stoneRef.current?.setMatrixAt(i, dummy.matrix);
      metalRef.current?.setMatrixAt(i, dummy.matrix);

      // Coal bed
      dummy.position.set(b.x, b.y + meta.coalOffsetY * sc, b.z);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      coalRef.current?.setMatrixAt(i, dummy.matrix);

      // Contact shadow disc
      dummy.position.set(b.x, b.y + 0.015, b.z);
      dummy.rotation.set(-Math.PI / 2, 0, 0);
      dummy.scale.set(meta.shadowRadius * 2 * sc, meta.shadowRadius * 2 * sc, 1);
      dummy.updateMatrix();
      shadowRef.current?.setMatrixAt(i, dummy.matrix);

      // Floor warm bounce disc
      dummy.position.set(b.x, b.y + 0.018, b.z);
      dummy.rotation.set(-Math.PI / 2, 0, 0);
      dummy.scale.set(meta.bounceRadius * 2 * sc, meta.bounceRadius * 2 * sc, 1);
      dummy.updateMatrix();
      bounceRef.current?.setMatrixAt(i, dummy.matrix);

      // Optical glow billboard
      dummy.position.set(b.x, b.y + (meta.flameOffsetY - 0.06) * sc, b.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      glowRef.current?.setMatrixAt(i, dummy.matrix);
      glowPhases[i] = b.phase;
      glowRadii[i] = 1.45 * sc;

      // 3 crossed shader flame tongues per brazier
      for (let k = 0; k < FLAME_ANGLES.length; k++) {
        const fi = i * FLAME_ANGLES.length + k;
        dummy.position.set(b.x, b.y + meta.flameOffsetY * sc, b.z);
        dummy.rotation.set(0, FLAME_ANGLES[k], 0);
        dummy.scale.setScalar(sc);
        dummy.updateMatrix();
        flameRef.current?.setMatrixAt(fi, dummy.matrix);
        flamePhases[fi] = b.phase + k * 0.43;
      }
    }

    for (const ref of [stoneRef, metalRef, coalRef, shadowRef, bounceRef, glowRef, flameRef]) {
      if (ref.current) {
        ref.current.instanceMatrix.needsUpdate = true;
        ref.current.computeBoundingSphere();
      }
    }
    flameQuadGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(flamePhases, 1));
    glowQuadGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(glowPhases, 1));
    glowQuadGeo.setAttribute('aRadius', new THREE.InstancedBufferAttribute(glowRadii, 1));
  }, [braziers, count, flameCount, meta, flameQuadGeo, glowQuadGeo]);

  useFrame((_state, delta) => {
    const dt = Math.min(delta, 0.05);
    if (!reducedMotion) simTimeRef.current += dt;
    const visualFireBoost = Math.max(0.65, Math.min(1.45, 0.52 + fireScale * 0.48));
    flameMat.uniforms.uTime.value = simTimeRef.current;
    flameMat.uniforms.uVisualBoost.value = visualFireBoost;
    glowMat.uniforms.uTime.value = simTimeRef.current;
    glowMat.uniforms.uVisualBoost.value = visualFireBoost * 0.92;
    bounceMat.opacity = Math.min(0.62, 0.16 * fireScale);
    shadowMat.opacity = lightingPreset === 'full_moon' ? 0.82 : 0.62;
  });

  if (count === 0) return null;

  return (
    <group name="batched-civic-braziers">
      {design.stoneGeo && (
        <instancedMesh
          ref={stoneRef}
          args={[design.stoneGeo, kit.dressedPaleStone, count]}
          receiveShadow
          frustumCulled
        />
      )}
      <instancedMesh
        ref={metalRef}
        args={[design.metalGeo, kit.bronzeHardware, count]}
        receiveShadow
        frustumCulled
      />
      <instancedMesh
        ref={coalRef}
        args={[coalDomeGeo, kit.brazierEmber, count]}
        frustumCulled
      />
      <instancedMesh
        ref={shadowRef}
        args={[discGeo, shadowMat, count]}
        renderOrder={1}
        raycast={() => {}}
        frustumCulled
      />
      <instancedMesh
        ref={bounceRef}
        args={[discGeo, bounceMat, count]}
        visible={fireScale > 0.35}
        renderOrder={1}
        raycast={() => {}}
        frustumCulled
      />
      <instancedMesh
        ref={flameRef}
        args={[flameQuadGeo, flameMat, flameCount]}
        renderOrder={2}
        raycast={() => {}}
        frustumCulled
      />
      <instancedMesh
        ref={glowRef}
        args={[glowQuadGeo, glowMat, count]}
        renderOrder={3}
        raycast={() => {}}
        frustumCulled
      />
    </group>
  );
}
