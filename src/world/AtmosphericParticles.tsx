import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useIasosStore, type QualityPreset } from '../state/useIasosStore.ts';
import { createSeededRandom } from './coordinates.ts';
import {
  emitBrazierFlare,
  emitFootstepDust,
  emitLandingSettle,
  emitWaveSprayBurst,
  emitWindGust,
  TransientParticlePool,
} from './particlePool.ts';
import { AGORA_BRAZIER_WORLD_POSITIONS } from './AgoraComplex.tsx';
import { SEA_LEVEL_Y } from './terrain.ts';
import { civicLocalToWorld, rotatePointAround, VILLA_ROT_Y } from './civicTransform.ts';

interface AtmosphericParticlesProps {
  qualityPreset: QualityPreset;
  reducedMotion: boolean;
}

const PARTICLE_VERT = /* glsl */ `
  attribute float aSize;
  attribute vec3 aColor;
  attribute float aAlpha;
  uniform float uPixelRatio;
  uniform float uMaxPointPx;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vColor = aColor;
    vAlpha = aAlpha;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    float dist = max(1.0, -mvPos.z);
    float rawSize = aSize * (340.0 * uPixelRatio) / dist;
    gl_PointSize = clamp(rawSize, 0.0, uMaxPointPx);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const PARTICLE_FRAG = /* glsl */ `
  uniform float uSoftness;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;
    float edge = 1.0 - smoothstep(uSoftness, 0.5, d);
    float a = edge * vAlpha;
    if (a < 0.004) discard;
    gl_FragColor = vec4(vColor, a);
  }
`;

function createPoolGeometry(pool: TransientParticlePool): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(pool.positions, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  const sizeAttr = new THREE.BufferAttribute(pool.sizes, 1);
  sizeAttr.setUsage(THREE.DynamicDrawUsage);
  const colAttr = new THREE.BufferAttribute(pool.colors, 3);
  colAttr.setUsage(THREE.DynamicDrawUsage);
  const alphaAttr = new THREE.BufferAttribute(pool.alphas, 1);
  alphaAttr.setUsage(THREE.DynamicDrawUsage);

  geo.setAttribute('position', posAttr);
  geo.setAttribute('aSize', sizeAttr);
  geo.setAttribute('aColor', colAttr);
  geo.setAttribute('aAlpha', alphaAttr);
  geo.setDrawRange(0, 0);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(100, 15, 220), 1200);
  return geo;
}

function syncPoolGeometry(geo: THREE.BufferGeometry, pool: TransientParticlePool): void {
  geo.setDrawRange(0, pool.activeCount);
  if (pool.activeCount > 0) {
    (geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (geo.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
    (geo.attributes.aColor as THREE.BufferAttribute).needsUpdate = true;
    (geo.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
  }
}

const BOUL_BRAZIER_WORLD: Array<[number, number, number]> = [
  [-7.6, 5.78, 26.8],
  [-4.4, 5.78, 26.8],
  [3.8, 5.81, 33.4],
  [-3.8, 5.81, 33.4],
].map(([x, y, z]) => {
  const w = civicLocalToWorld(x, z);
  return [w.x, y, w.z];
});

const VILLA_BRAZIER_WORLD: [number, number, number] = (() => {
  const w = rotatePointAround(207.0, 520.0, 207.0, 517.0, VILLA_ROT_Y);
  return [w.x, 24.73, w.z];
})();

const BRAZIER_SOURCES: Array<[number, number, number]> = [
  ...AGORA_BRAZIER_WORLD_POSITIONS.map(([x, y, z]) => [x, y + 0.98, z] as [number, number, number]),
  ...BOUL_BRAZIER_WORLD,
  VILLA_BRAZIER_WORLD,
  [31.0, 2.43, 615.0],
];

const SPRAY_SOURCES: Array<{ x: number; z: number; inwardX: number; inwardZ: number; phase: number }> = [
  { x: -78.2, z: 86, inwardX: 1, inwardZ: 0, phase: 0.0 },
  { x: -78.2, z: 112, inwardX: 1, inwardZ: 0, phase: 1.4 },
  { x: -78.2, z: 136, inwardX: 1, inwardZ: 0, phase: 2.8 },
  { x: 34, z: 618, inwardX: 0, inwardZ: -1, phase: 0.7 },
  { x: 56, z: 618, inwardX: 0, inwardZ: -1, phase: 2.1 },
  { x: 74, z: 618, inwardX: 0, inwardZ: -1, phase: 3.5 },
];

/**
 * #24 Event-Driven, Pooled & Capped Transient Particle System:
 *   - Reuses fixed-capacity typed-array pools (zero per-frame allocations)
 *   - Hard-caps active count per quality preset & clamps screen-space sprite size to limit overdraw
 *   - Uses soft circular radial-gradient sprites (eliminating harsh square pixel quads)
 *   - Only shades live particles via geometry.setDrawRange(0, pool.activeCount)
 *   - Emission is tied directly to in-world events: footsteps/sprints, wave-crest spray,
 *     brazier flares, intermittent Aegean wind gusts, and waypoint/layer transitions
 */
export function AtmosphericParticles({ qualityPreset, reducedMotion }: AtmosphericParticlesProps) {
  const { gl } = useThree();
  const normalCap = qualityPreset === 'low' ? 96 : qualityPreset === 'balanced' ? 220 : 360;
  const emberCap = qualityPreset === 'low' ? 32 : qualityPreset === 'balanced' ? 72 : 120;

  const { normalPool, emberPool, normalGeo, emberGeo, normalMat, emberMat } = useMemo(() => {
    const nPool = new TransientParticlePool(normalCap);
    const ePool = new TransientParticlePool(emberCap);
    const nGeo = createPoolGeometry(nPool);
    const eGeo = createPoolGeometry(ePool);

    const nMat = new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VERT,
      fragmentShader: PARTICLE_FRAG,
      uniforms: {
        uPixelRatio: { value: 1 },
        uMaxPointPx: { value: 22.0 },
        uSoftness: { value: 0.08 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });

    const eMat = new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VERT,
      fragmentShader: PARTICLE_FRAG,
      uniforms: {
        uPixelRatio: { value: 1 },
        uMaxPointPx: { value: 7.5 },
        uSoftness: { value: 0.04 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });

    return {
      normalPool: nPool,
      emberPool: ePool,
      normalGeo: nGeo,
      emberGeo: eGeo,
      normalMat: nMat,
      emberMat: eMat,
    };
  }, [normalCap, emberCap]);

  useEffect(() => {
    return () => {
      normalGeo.dispose();
      emberGeo.dispose();
      normalMat.dispose();
      emberMat.dispose();
    };
  }, [normalGeo, emberGeo, normalMat, emberMat]);

  const randRef = useRef<() => number>(createSeededRandom(202607));
  const simRef = useRef({
    initialized: false,
    lastPoseVersion: 0,
    lastLayer: 'roman_150ce',
    lastX: 0,
    lastZ: 0,
    strideAccum: 0,
    gustTimer: 5.5,
    lastWaveVals: SPRAY_SOURCES.map(() => 0),
    brazierTimers: BRAZIER_SOURCES.map((_, i) => 0.45 + (i % 5) * 0.28),
  });

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    if (reducedMotion) {
      if (normalPool.activeCount > 0 || emberPool.activeCount > 0) {
        normalPool.clear();
        emberPool.clear();
        syncPoolGeometry(normalGeo, normalPool);
        syncPoolGeometry(emberGeo, emberPool);
      }
      return;
    }

    const pr = Math.min(gl.getPixelRatio(), 2);
    normalMat.uniforms.uPixelRatio.value = pr;
    emberMat.uniforms.uPixelRatio.value = pr;

    const store = useIasosStore.getState();
    const sim = simRef.current;
    const rand = randRef.current;
    const pose = store.playerPose;
    const camPos = state.camera.position;

    if (!sim.initialized) {
      sim.initialized = true;
      sim.lastPoseVersion = store.poseVersion;
      sim.lastLayer = store.historicalLayer;
      sim.lastX = pose.x;
      sim.lastZ = pose.z;
    }

    // Event 1: Waypoint arrival or historical layer swap settling puff
    if (store.poseVersion !== sim.lastPoseVersion || store.historicalLayer !== sim.lastLayer) {
      sim.lastPoseVersion = store.poseVersion;
      sim.lastLayer = store.historicalLayer;
      sim.lastX = pose.x;
      sim.lastZ = pose.z;
      sim.strideAccum = 0;
      emitLandingSettle(normalPool, pose.x, pose.y, pose.z, rand);
    }

    // Event 2: Grounded player footstep / sprint dust puffs in Walk mode
    if (store.cameraMode === 'walk' && store.started) {
      const dx = pose.x - sim.lastX;
      const dz = pose.z - sim.lastZ;
      const stepDist = Math.hypot(dx, dz);
      sim.lastX = pose.x;
      sim.lastZ = pose.z;

      if (stepDist > 0.001 && stepDist < 4.0) {
        sim.strideAccum += stepDist;
        const speed = stepDist / Math.max(dt, 0.016);
        const sprinting = speed > 11.0;
        const strideLen = sprinting ? 1.05 : 1.35;
        if (sim.strideAccum >= strideLen) {
          sim.strideAccum -= strideLen;
          emitFootstepDust(
            normalPool,
            pose.x,
            pose.y,
            pose.z,
            dx / stepDist,
            dz / stepDist,
            sprinting,
            rand
          );
        }
      }
    } else {
      sim.lastX = pose.x;
      sim.lastZ = pose.z;
      sim.strideAccum = 0;
    }

    // Event 3: Harbour wave-crest splash/spray bursts synced to AegeanSea wave cadence
    const t = state.clock.elapsedTime;
    for (let i = 0; i < SPRAY_SOURCES.length; i++) {
      const s = SPRAY_SOURCES[i];
      const waveVal = Math.sin(t * 1.8 + s.phase);
      const prev = sim.lastWaveVals[i];
      sim.lastWaveVals[i] = waveVal;
      if (prev <= 0.95 && waveVal > 0.95) {
        const dSq = (camPos.x - s.x) ** 2 + (camPos.z - s.z) ** 2;
        if (dSq < 180 * 180) {
          emitWaveSprayBurst(normalPool, s.x, SEA_LEVEL_Y, s.z, s.inwardX, s.inwardZ, rand);
        }
      }
    }

    // Event 4: Stochastic bronze brazier ember flare & smoke wisps (150 CE mode, proximity-culled)
    if (store.historicalLayer === 'roman_150ce') {
      for (let i = 0; i < BRAZIER_SOURCES.length; i++) {
        sim.brazierTimers[i] -= dt;
        if (sim.brazierTimers[i] <= 0) {
          sim.brazierTimers[i] = 0.7 + rand() * 1.35;
          const b = BRAZIER_SOURCES[i];
          const dSq = (camPos.x - b[0]) ** 2 + (camPos.y - b[1]) ** 2 + (camPos.z - b[2]) ** 2;
          if (dSq < 95 * 95) {
            emitBrazierFlare(emberPool, normalPool, b[0], b[1], b[2], rand);
          }
        }
      }
    }

    // Event 5: Intermittent localized Aegean wind gust (olive leaf flecks or Agora dust motes)
    sim.gustTimer -= dt;
    if (sim.gustTimer <= 0) {
      sim.gustTimer = 6.0 + rand() * 4.5;
      const inAgora = camPos.x > -24 && camPos.x < 60 && camPos.z > -86 && camPos.z < 24;
      emitWindGust(normalPool, camPos.x, Math.max(pose.y, 1.5), camPos.z, inAgora, rand);
    }

    normalPool.step(dt);
    emberPool.step(dt);
    syncPoolGeometry(normalGeo, normalPool);
    syncPoolGeometry(emberGeo, emberPool);
  });

  return (
    <group name="atmospheric-particles">
      <points geometry={normalGeo} material={normalMat} frustumCulled={false} />
      <points geometry={emberGeo} material={emberMat} frustumCulled={false} />
    </group>
  );
}
