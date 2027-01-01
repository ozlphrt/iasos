import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useIasosStore, type LightingPreset } from '../state/useIasosStore.ts';
import type { MaterialKit } from './proceduralMaterials.ts';
import { getLightingPresetConfig } from './sunDirection.ts';
import {
  getHistoricalFixtureGeometry,
  type HistoricalFixtureFamily,
} from './lightingFixtureDesigns.ts';
import type { HistoricalFixtureSpec } from './lightingFixtureRegistry.ts';

interface Props {
  fixtures: ReadonlyArray<HistoricalFixtureSpec>;
  kit: MaterialKit;
  lightingPreset: LightingPreset;
  isRoman: boolean;
  isStrict: boolean;
}

type MaterialPart = 'stone' | 'clay' | 'bronze' | 'iron' | 'wood';

const FAMILIES: ReadonlyArray<HistoricalFixtureFamily> = [
  'terracotta_lamp',
  'hanging_bronze_lamp',
  'candelabrum_stand',
  'wall_torch',
];

function createInstancedFlameMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uFireScale: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      attribute float aPhase;
      attribute float aFlameScale;
      attribute float aIsTorch;
      uniform float uTime;
      varying vec2 vUv;
      varying float vIsTorch;
      varying float vFlicker;
      void main() {
        vUv = uv;
        vIsTorch = aIsTorch;
        float t = uTime + aPhase;
        float flick = 0.90 + 0.06 * sin(t * 6.3) + 0.04 * sin(t * 13.7 + 1.1);
        vFlicker = flick;
        float sway = (0.025 + 0.045 * aIsTorch) * sin(t * 5.2 + 0.4) * uv.y;
        float w = (aIsTorch > 0.5 ? 0.22 : 0.10) * aFlameScale;
        float h = (aIsTorch > 0.5 ? 0.36 : 0.19) * aFlameScale * (0.94 + 0.10 * flick);
        vec3 center = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 up = vec3(0.0, 1.0, 0.0);
        vec3 worldPos = center + right * ((uv.x - 0.5) * w + sway) + up * (uv.y * h - h * 0.12);
        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uFireScale;
      varying vec2 vUv;
      varying float vIsTorch;
      varying float vFlicker;
      void main() {
        // Teardrop flame mask anchored near base (uv.y=0.1) tapering to point at top (uv.y=1.0)
        float x = (vUv.x - 0.5) * 2.0;
        float y = clamp(vUv.y, 0.0, 1.0);
        float width = sin(pow(y, 0.62) * 3.14159265) * mix(1.0, 0.42, y);
        float body = 1.0 - smoothstep(width * 0.45, max(0.02, width), abs(x));
        float softHalo = exp(-dot(vec2(x * 1.35, (y - 0.34) * 1.75), vec2(x * 1.35, (y - 0.34) * 1.75)) * 2.8);
        float mask = max(body, softHalo * 0.42);
        if (mask < 0.02) discard;
        vec3 outerCol = mix(vec3(1.0, 0.36, 0.05), vec3(1.0, 0.50, 0.10), vIsTorch * 0.35);
        vec3 coreCol = vec3(1.28, 0.96, 0.52);
        float core = smoothstep(0.45, 0.96, body * (1.0 - y * 0.55));
        float dayBoost = mix(0.42, 1.22, clamp(uFireScale / 1.85, 0.0, 1.0));
        vec3 col = mix(outerCol, coreCol, core) * mask * vFlicker * dayBoost;
        gl_FragColor = vec4(col, mask);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

function createInstancedSpillMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uFireScale: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      attribute float aPhase;
      attribute float aWeight;
      varying vec2 vUv;
      varying float vPhase;
      varying float vWeight;
      void main() {
        vUv = uv;
        vPhase = aPhase;
        vWeight = aWeight;
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uFireScale;
      varying vec2 vUv;
      varying float vPhase;
      varying float vWeight;
      void main() {
        // Strictly off in bright daylight; rich warm localized pools at dusk/dawn/full_moon
        float nightFactor = smoothstep(0.55, 1.45, uFireScale);
        if (nightFactor <= 0.01) discard;
        vec2 p = (vUv - 0.5) * 2.0;
        float d = length(p);
        if (d > 1.0) discard;
        float falloff = pow(1.0 - d, 1.85);
        float flick = 0.92 + 0.05 * sin((uTime + vPhase) * 4.7) + 0.03 * sin((uTime + vPhase) * 10.3 + 0.8);
        float alpha = falloff * nightFactor * 0.54 * vWeight * flick;
        vec3 col = mix(vec3(0.92, 0.36, 0.07), vec3(1.12, 0.68, 0.24), pow(1.0 - d, 2.0));
        gl_FragColor = vec4(col * alpha, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
}

function InstancedStaticBucket({
  geometry,
  material,
  items,
}: {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  items: ReadonlyArray<HistoricalFixtureSpec>;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useEffect(() => {
    const mesh = ref.current;
    if (!mesh || items.length === 0) return;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < items.length; i++) {
      const f = items[i];
      dummy.position.set(f.x, f.y, f.z);
      dummy.rotation.set(0, f.rotY, 0);
      dummy.scale.setScalar(f.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [items]);
  if (items.length === 0) return null;
  return (
    <instancedMesh
      ref={ref}
      args={[geometry, material, items.length]}
      castShadow={false}
      receiveShadow={false}
      frustumCulled={false}
    />
  );
}

/**
 * Batched GPU renderer for all 4 approved historical lighting fixture families (R9):
 *   - ~10–12 static hardware draw calls across all ~175 fixtures
 *   - 1 instanced teardrop flame shader draw call (~240 flames)
 *   - 1 instanced occlusion-oriented wall/floor spill shader draw call (FrontSide along normal)
 *   - Zero per-instance CPU loops in useFrame (only updates uTime & uFireScale)
 */
export function HistoricalLightingFixtures({
  fixtures,
  kit,
  lightingPreset,
  isRoman,
  isStrict,
}: Props) {
  const reducedMotion = useIasosStore((s) => s.settings.reducedMotion);
  const presetCfg = getLightingPresetConfig(lightingPreset);
  const timeRef = useRef(0);

  const visibleFixtures = useMemo(
    () => (isRoman ? fixtures.filter((f) => !(isStrict && f.isConjectural)) : []),
    [fixtures, isRoman, isStrict]
  );

  // Dedicated matte Roman red-slip clay for mould-made terracotta oil lamps (Q1)
  // Gently warms under its own wick flame at dusk/night while staying matte terracotta by day
  const clayMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#c97448',
        roughness: 0.68,
        metalness: 0.0,
        envMapIntensity: 0.52,
        emissive: new THREE.Color('#6b2e10'),
        emissiveIntensity: 0.0,
      }),
    []
  );
  // Dark forged iron material for wall torch brackets & openwork baskets (Q4)
  const ironMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#2c2927',
        roughness: 0.72,
        metalness: 0.65,
        envMapIntensity: 0.65,
      }),
    []
  );
  const flameMat = useMemo(() => createInstancedFlameMaterial(), []);
  const spillMat = useMemo(() => createInstancedSpillMaterial(), []);
  const flameQuadGeo = useMemo(() => new THREE.PlaneGeometry(1, 1), []);
  const spillQuadGeo = useMemo(() => new THREE.PlaneGeometry(1, 1), []);

  useEffect(
    () => () => {
      clayMat.dispose();
      ironMat.dispose();
      flameMat.dispose();
      spillMat.dispose();
      flameQuadGeo.dispose();
      spillQuadGeo.dispose();
    },
    [clayMat, ironMat, flameMat, spillMat, flameQuadGeo, spillQuadGeo]
  );

  // Group fixtures by family for batched instanced hardware meshes
  const buckets = useMemo(() => {
    const out: Array<{
      key: string;
      geometry: THREE.BufferGeometry;
      material: THREE.Material;
      items: HistoricalFixtureSpec[];
    }> = [];
    for (const family of FAMILIES) {
      const items = visibleFixtures.filter((f) => f.family === family);
      if (items.length === 0) continue;
      const g = getHistoricalFixtureGeometry(family);
      const parts: Array<[MaterialPart, THREE.BufferGeometry | null, THREE.Material]> = [
        ['stone', g.stoneGeo, kit.limestoneTrim],
        ['clay', g.clayGeo, clayMat],
        ['bronze', g.bronzeGeo, kit.bronzeHardware],
        ['iron', g.ironGeo, ironMat],
        ['wood', g.woodGeo, kit.timberDark],
      ];
      for (const [part, geo, mat] of parts) {
        if (geo) out.push({ key: `${family}-${part}`, geometry: geo, material: mat, items });
      }
    }
    return out;
  }, [visibleFixtures, kit, clayMat, ironMat]);

  const flameRef = useRef<THREE.InstancedMesh>(null);
  const spillRef = useRef<THREE.InstancedMesh>(null);

  const flameData = useMemo(() => {
    const entries: Array<{ pos: [number, number, number]; phase: number; scale: number; isTorch: number }> = [];
    for (const f of visibleFixtures) {
      const g = getHistoricalFixtureGeometry(f.family);
      for (let i = 0; i < f.flameWorldPositions.length; i++) {
        entries.push({
          pos: f.flameWorldPositions[i],
          phase: f.phase + i * 1.37,
          scale: g.flameScale * f.scale,
          isTorch: g.isTorch ? 1.0 : 0.0,
        });
      }
    }
    return entries;
  }, [visibleFixtures]);

  useEffect(() => {
    const mesh = flameRef.current;
    if (!mesh || flameData.length === 0) return;
    const dummy = new THREE.Object3D();
    const phases = new Float32Array(flameData.length);
    const scales = new Float32Array(flameData.length);
    const torches = new Float32Array(flameData.length);
    for (let i = 0; i < flameData.length; i++) {
      const e = flameData[i];
      dummy.position.set(e.pos[0], e.pos[1], e.pos[2]);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      phases[i] = e.phase;
      scales[i] = e.scale;
      torches[i] = e.isTorch;
    }
    mesh.instanceMatrix.needsUpdate = true;
    flameQuadGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
    flameQuadGeo.setAttribute('aFlameScale', new THREE.InstancedBufferAttribute(scales, 1));
    flameQuadGeo.setAttribute('aIsTorch', new THREE.InstancedBufferAttribute(torches, 1));
    mesh.computeBoundingSphere();
  }, [flameData, flameQuadGeo]);

  useEffect(() => {
    const mesh = spillRef.current;
    if (!mesh || visibleFixtures.length === 0) return;
    const dummy = new THREE.Object3D();
    const q = new THREE.Quaternion();
    const zAxis = new THREE.Vector3(0, 0, 1);
    const nVec = new THREE.Vector3();
    const phases = new Float32Array(visibleFixtures.length);
    const weights = new Float32Array(visibleFixtures.length);
    for (let i = 0; i < visibleFixtures.length; i++) {
      const f = visibleFixtures[i];
      nVec.set(f.spillNormal[0], f.spillNormal[1], f.spillNormal[2]).normalize();
      q.setFromUnitVectors(zAxis, nVec);
      dummy.position.set(f.spillPos[0], f.spillPos[1], f.spillPos[2]);
      dummy.quaternion.copy(q);
      dummy.scale.set(f.spillRadius, f.spillRadius, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      phases[i] = f.phase;
      weights[i] = f.firelightWeight;
    }
    mesh.instanceMatrix.needsUpdate = true;
    spillQuadGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
    spillQuadGeo.setAttribute('aWeight', new THREE.InstancedBufferAttribute(weights, 1));
    mesh.computeBoundingSphere();
  }, [visibleFixtures, spillQuadGeo]);

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    if (!reducedMotion) timeRef.current += dt;
    const nightBoost = Math.max(0, Math.min(1, (presetCfg.fireScale - 0.5) / 1.1));
    clayMat.emissiveIntensity = nightBoost * 0.65;
    flameMat.uniforms.uTime.value = timeRef.current;
    flameMat.uniforms.uFireScale.value = presetCfg.fireScale;
    spillMat.uniforms.uTime.value = timeRef.current;
    spillMat.uniforms.uFireScale.value = presetCfg.fireScale;
  });

  if (visibleFixtures.length === 0) return null;

  return (
    <group name="historical-lighting-fixtures">
      {buckets.map((b) => (
        <InstancedStaticBucket
          key={b.key}
          geometry={b.geometry}
          material={b.material}
          items={b.items}
        />
      ))}
      {flameData.length > 0 && (
        <instancedMesh
          ref={flameRef}
          args={[flameQuadGeo, flameMat, flameData.length]}
          frustumCulled={false}
          renderOrder={12}
        />
      )}
      <instancedMesh
        ref={spillRef}
        args={[spillQuadGeo, spillMat, visibleFixtures.length]}
        frustumCulled={false}
        renderOrder={11}
      />
    </group>
  );
}
