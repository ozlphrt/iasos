import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { MeshReflectorMaterial } from '@react-three/drei';
import * as THREE from 'three';
import type { QualityPreset } from '../state/useIasosStore.ts';
import { enhanceAtmosphereOnly } from './proceduralMaterials.ts';

interface ProximityReflectorWaterProps {
  width: number;
  depth: number;
  position: [number, number, number];
  worldCenter: [number, number, number];
  qualityPreset: QualityPreset;
  color: string;
  threshold?: number;
}

/**
 * #18 Proximity-Culled Planar Reflector Water:
 * Only enables the expensive <MeshReflectorMaterial> offscreen render pass when
 * qualityPreset !== 'low' AND the camera is within `threshold` meters (with a 4 m
 * hysteresis band so walking near the edge never flickers). Outside that range,
 * renders a fast fogged IBL-reflective standard water plane at zero extra scene-pass cost!
 */
export function ProximityReflectorWater({
  width,
  depth,
  position,
  worldCenter,
  qualityPreset,
  color,
  threshold = 45,
}: ProximityReflectorWaterProps) {
  const [isNear, setIsNear] = useState(false);
  const nearRef = useRef(false);
  const centerVec = useRef(new THREE.Vector3(...worldCenter));

  const distantWaterMat = useMemo(
    () =>
      enhanceAtmosphereOnly(
        new THREE.MeshStandardMaterial({
          color,
          roughness: 0.08,
          metalness: 0.2,
          envMapIntensity: 1.6,
        })
      ),
    [color]
  );

  useEffect(() => {
    return () => {
      distantWaterMat.dispose();
    };
  }, [distantWaterMat]);

  useFrame(({ camera }) => {
    if (qualityPreset === 'low') {
      if (nearRef.current) {
        nearRef.current = false;
        setIsNear(false);
      }
      return;
    }
    const dist = camera.position.distanceTo(centerVec.current);
    const next = nearRef.current ? dist < threshold + 4.0 : dist < threshold;
    if (next !== nearRef.current) {
      nearRef.current = next;
      setIsNear(next);
    }
  });

  const useReflector = qualityPreset !== 'low' && isNear;

  if (!useReflector) {
    return (
      <mesh position={position} rotation={[-Math.PI / 2, 0, 0]} material={distantWaterMat}>
        <planeGeometry args={[width, depth]} />
      </mesh>
    );
  }

  return (
    <mesh position={position} rotation={[-Math.PI / 2, 0, 0]}>
      <planeGeometry args={[width, depth]} />
      <MeshReflectorMaterial
        resolution={qualityPreset === 'high' ? 256 : 192}
        blur={[120, 40]}
        mixBlur={0.28}
        mixStrength={1.5}
        mirror={0.78}
        roughness={0.08}
        metalness={0.04}
        color={color}
      />
    </mesh>
  );
}
