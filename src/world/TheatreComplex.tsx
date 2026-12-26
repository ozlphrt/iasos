import { useMemo } from 'react';
import * as THREE from 'three';
import type { BoxCollider } from '../navigation/collisionEngine.ts';
import type { HistoricalLayer, Confidence } from '../data/schemas.ts';
import type { MaterialKit } from './proceduralMaterials.ts';
import { pickConfidenceMaterial } from './proceduralMaterials.ts';
import { THEATRE_ORCHESTRA_Y } from './terrain.ts';

export const THEATRE_METRICS = {
  orchestraX: 192,
  orchestraZ: 280,
  orchestraY: THEATRE_ORCHESTRA_Y, // 23.0 m
  orchestraRadius: 8.2,
  caveaTiers: 14,
} as const;

export function getTheatreColliders(layer: HistoricalLayer): BoxCollider[] {
  const m = THEATRE_METRICS;
  const maxH = layer === 'evidence_now' ? 2.0 : 8.5;
  return [
    // North analemma retaining wall (leaves open walkable parodos & orchestra center)
    {
      id: 'theatre-analemma-n',
      kind: 'box',
      minX: m.orchestraX - 24,
      maxX: m.orchestraX - 1.5,
      minY: m.orchestraY - 2,
      maxY: m.orchestraY + maxH,
      minZ: m.orchestraZ - 26,
      maxZ: m.orchestraZ - 23.4,
      blocksMovement: true,
      featureId: 'theatre',
    },
    // South analemma retaining wall
    {
      id: 'theatre-analemma-s',
      kind: 'box',
      minX: m.orchestraX - 24,
      maxX: m.orchestraX - 1.5,
      minY: m.orchestraY - 2,
      maxY: m.orchestraY + maxH,
      minZ: m.orchestraZ + 23.4,
      maxZ: m.orchestraZ + 26,
      blocksMovement: true,
      featureId: 'theatre',
    },
  ];
}

interface TheatreProps {
  kit: MaterialKit;
  isRoman: boolean;
  isStrict: boolean;
  evidenceOverlay: 'off' | 'confidence' | 'strict';
  onSelect: () => void;
}

/**
 * Slope-integrated Hellenistic/Roman Theatre perched on the eastern Acropolis hillside.
 * Faces east (+X) across the Eastern Harbour bay; north/south parodoi & orchestra are walkable.
 */
export function TheatreComplex({
  kit,
  isRoman,
  isStrict,
  evidenceOverlay,
  onSelect,
}: TheatreProps) {
  const mat = (normal: THREE.Material, conf: Confidence) =>
    evidenceOverlay === 'confidence' ? pickConfidenceMaterial(kit, conf) : normal;

  const m = THEATRE_METRICS;
  const showD = !isStrict && isRoman;

  const tiers = useMemo(() => {
    const out: Array<{ r: number; y: number; h: number; conf: Confidence }> = [];
    for (let i = 0; i < m.caveaTiers; i++) {
      // Mid-level diazoma aisle break after tier 6
      const diazomaGap = i >= 7 ? 1.8 : 0;
      out.push({
        r: m.orchestraRadius + 1.0 + i * 1.45 + diazomaGap,
        y: 0.55 + i * 0.82,
        h: 0.78,
        conf: i < 7 ? 'B' : 'C',
      });
    }
    return out;
  }, [m]);

  return (
    <group
      name="feature-theatre"
      position={[m.orchestraX, m.orchestraY, m.orchestraZ]}
      rotation={[0, -Math.PI * 0.5, 0]}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
    >
      {/* Paved circular orchestra floor (B) & drainage curb */}
      <mesh position={[0, 0.04, 0]} receiveShadow material={mat(kit.theatreStone, 'B')}>
        <cylinderGeometry args={[m.orchestraRadius, m.orchestraRadius, 0.18, 28]} />
      </mesh>
      <mesh position={[0, 0.16, 0]} receiveShadow material={mat(kit.limestoneTrim, 'B')}>
        <cylinderGeometry args={[m.orchestraRadius + 0.3, m.orchestraRadius + 0.3, 0.12, 28, 1, true]} />
      </mesh>

      {/* Semicircular lower (B) and upper (C) cavea seating tiers */}
      {tiers.map((t, i) => (
        <mesh
          key={`th-tier-${i}`}
          position={[0, t.y, 0]}
          castShadow
          receiveShadow
          material={mat(kit.theatreStone, t.conf)}
        >
          <cylinderGeometry
            args={[t.r + 1.38, t.r + 1.38, t.h, 30, 1, false, -Math.PI * 0.52, Math.PI * 1.04]}
          />
        </mesh>
      ))}

      {/* Stepped ashlar north & south analemma retaining walls anchoring cavea into slope */}
      {[-1, 1].map((side) => (
        <mesh
          key={`analemma-${side}`}
          position={[side * 24.7, 3.8, -11.5]}
          castShadow
          receiveShadow
          material={mat(kit.limestoneDark, 'B')}
        >
          <boxGeometry args={[2.2, 10.5, 22.5]} />
        </mesh>
      ))}

      {/* Low schematic Roman proskenion / stage building (D - hidden in Strict & Evidence modes) */}
      {showD && (
        <group position={[0, 0, 11.2]}>
          {/* Stage platform */}
          <mesh position={[0, 0.65, 0]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'D')}>
            <boxGeometry args={[22, 1.3, 4.2]} />
          </mesh>
          {/* Scaenae frons wall with three open doorway bays */}
          <mesh position={[-7.5, 3.4, 2.2]} castShadow material={mat(kit.limestoneWall, 'D')}>
            <boxGeometry args={[6.8, 5.2, 1.6]} />
          </mesh>
          <mesh position={[0, 3.4, 2.2]} castShadow material={mat(kit.limestoneWall, 'D')}>
            <boxGeometry args={[4.4, 5.2, 1.6]} />
          </mesh>
          <mesh position={[7.5, 3.4, 2.2]} castShadow material={mat(kit.limestoneWall, 'D')}>
            <boxGeometry args={[6.8, 5.2, 1.6]} />
          </mesh>
          <mesh position={[0, 5.8, 2.2]} castShadow material={mat(kit.limestoneTrim, 'D')}>
            <boxGeometry args={[22, 1.2, 1.8]} />
          </mesh>
        </group>
      )}
    </group>
  );
}
