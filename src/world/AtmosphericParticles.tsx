import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { createSeededRandom } from './coordinates.ts';
import type { QualityPreset } from '../state/useIasosStore.ts';

interface AtmosphericParticlesProps {
  qualityPreset: QualityPreset;
  reducedMotion: boolean;
}

/**
 * #24 Particle Systems — Pooled, capped GPU particle system combining:
 *   - Golden sunlit dust motes drifting inside Agora stoas & Bouleuterion
 *   - Rising glowing fire embers above bronze tripod sanctuary/beacon braziers
 *   - Soft coastal sea-spray droplets near Western Harbour mole & quay
 */
export function AtmosphericParticles({ qualityPreset, reducedMotion }: AtmosphericParticlesProps) {
  const dustRef = useRef<THREE.Points>(null);
  const emberRef = useRef<THREE.Points>(null);
  const sprayRef = useRef<THREE.Points>(null);

  const dustCount = qualityPreset === 'low' ? 90 : qualityPreset === 'balanced' ? 220 : 340;
  const emberCount = qualityPreset === 'low' ? 40 : qualityPreset === 'balanced' ? 96 : 160;
  const sprayCount = qualityPreset === 'low' ? 50 : qualityPreset === 'balanced' ? 110 : 180;

  const dustGeo = useMemo(() => {
    const rand = createSeededRandom(701);
    const pos = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      // Cluster inside 62 × 82 m Agora plaza & SW Bouleuterion
      pos[i * 3] = -20 + rand() * 78;
      pos[i * 3 + 1] = 5.0 + rand() * 5.8;
      pos[i * 3 + 2] = -78 + rand() * 124;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return g;
  }, [dustCount]);

  // Known brazier world coordinates matching AgoraComplex, BouleuterionComplex, Villa I & Harbour beacon
  const brazierSources = useMemo<Array<[number, number, number]>>(
    () => [
      [13.4, 5.7, -80.0],
      [22.6, 5.7, -80.0],
      [2.2, 5.9, -34.0],
      [5.8, 5.9, -34.0],
      [61.2, 5.7, 13.0],
      [61.2, 5.7, 17.0],
      [-7.4, 5.8, 27.1],
      [-4.6, 5.8, 27.1],
      [3.8, 6.2, 33.4],
      [-3.8, 6.2, 33.4],
      [207.0, 24.8, 520.0],
      [31.0, 2.5, 615.0], // Western Harbour eastern mole beacon
    ],
    []
  );

  const emberState = useMemo(() => {
    const rand = createSeededRandom(702);
    const pos = new Float32Array(emberCount * 3);
    const phases = new Float32Array(emberCount);
    const srcIdx = new Uint8Array(emberCount);
    for (let i = 0; i < emberCount; i++) {
      const si = i % brazierSources.length;
      srcIdx[i] = si;
      phases[i] = rand();
      const s = brazierSources[si];
      pos[i * 3] = s[0] + (rand() - 0.5) * 0.45;
      pos[i * 3 + 1] = s[1] + phases[i] * 2.4;
      pos[i * 3 + 2] = s[2] + (rand() - 0.5) * 0.45;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return { geo: g, phases, srcIdx };
  }, [emberCount, brazierSources]);

  const sprayGeo = useMemo(() => {
    const rand = createSeededRandom(703);
    const pos = new Float32Array(sprayCount * 3);
    for (let i = 0; i < sprayCount; i++) {
      const onMole = i % 2 === 0;
      if (onMole) {
        pos[i * 3] = -10 + rand() * 88;
        pos[i * 3 + 1] = 0.25 + rand() * 2.1;
        pos[i * 3 + 2] = 602 + rand() * 26;
      } else {
        pos[i * 3] = -84 + rand() * 14;
        pos[i * 3 + 1] = 0.2 + rand() * 1.9;
        pos[i * 3 + 2] = 74 + rand() * 72;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return g;
  }, [sprayCount]);

  useEffect(() => {
    return () => {
      dustGeo.dispose();
      emberState.geo.dispose();
      sprayGeo.dispose();
    };
  }, [dustGeo, emberState, sprayGeo]);

  useFrame((state, delta) => {
    if (reducedMotion) return;
    const t = state.clock.elapsedTime;

    if (dustRef.current) {
      dustRef.current.position.x = Math.sin(t * 0.14) * 0.85;
      dustRef.current.position.y = Math.cos(t * 0.21) * 0.35;
    }
    if (sprayRef.current) {
      sprayRef.current.position.y = Math.sin(t * 0.65) * 0.28;
      sprayRef.current.position.x = Math.cos(t * 0.32) * 0.65;
    }
    if (emberRef.current) {
      const attr = emberState.geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < emberCount; i++) {
        emberState.phases[i] = (emberState.phases[i] + delta * (0.42 + (i % 5) * 0.08)) % 1.0;
        const p = emberState.phases[i];
        const s = brazierSources[emberState.srcIdx[i]];
        const sway = Math.sin(t * 3.1 + i * 1.7) * (0.14 + p * 0.32);
        attr.setXYZ(i, s[0] + sway, s[1] + p * 2.4, s[2] + Math.cos(t * 2.6 + i) * (0.12 + p * 0.25));
      }
      attr.needsUpdate = true;
    }
  });

  return (
    <group name="atmospheric-particles">
      {/* Golden sunlit dust motes */}
      <points ref={dustRef} geometry={dustGeo}>
        <pointsMaterial
          color="#fff1cc"
          size={0.14}
          transparent
          opacity={0.52}
          depthWrite={false}
          sizeAttenuation
        />
      </points>

      {/* Rising glowing brazier embers */}
      <points ref={emberRef} geometry={emberState.geo}>
        <pointsMaterial
          color="#ff8c28"
          size={0.19}
          transparent
          opacity={0.92}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
          sizeAttenuation
        />
      </points>

      {/* Coastal Aegean sea-spray droplets */}
      <points ref={sprayRef} geometry={sprayGeo}>
        <pointsMaterial
          color="#e8f3f7"
          size={0.28}
          transparent
          opacity={0.42}
          depthWrite={false}
          sizeAttenuation
        />
      </points>
    </group>
  );
}
