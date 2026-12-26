import { useMemo } from 'react';
import * as THREE from 'three';
import type { BoxCollider } from '../navigation/collisionEngine.ts';
import type { HistoricalLayer, Confidence } from '../data/schemas.ts';
import type { MaterialKit } from './proceduralMaterials.ts';
import { pickConfidenceMaterial } from './proceduralMaterials.ts';

export const SOUTH_AGORA_METRICS = {
  cx: -6,
  cz: 66,
  baseY: 4.9,
  width: 30,
  depth: 26,
} as const;

export function getSouthAgoraColliders(layer: HistoricalLayer): BoxCollider[] {
  const m = SOUTH_AGORA_METRICS;
  const maxH = layer === 'evidence_now' ? 1.5 : 5.0;
  return [
    // Central Hecatomnid temple podium (walkable all around the courtyard)
    {
      id: 'south-agora-temple-podium',
      kind: 'box',
      minX: m.cx - 4.3,
      maxX: m.cx + 4.3,
      minY: m.baseY - 0.5,
      maxY: m.baseY + maxH,
      minZ: m.cz - 5.8,
      maxZ: m.cz + 5.8,
      blocksMovement: true,
      featureId: 'south-agora',
    },
  ];
}

interface SouthAgoraProps {
  kit: MaterialKit;
  isRoman: boolean;
  isStrict: boolean;
  evidenceOverlay: 'off' | 'confidence' | 'strict';
  onSelect: () => void;
}

/**
 * South Agora sacred/civic complex (identification debated per E03 p. 370).
 * NOTE: The three southern exedrae dedicated to Artemis Astias & Commodus
 * (I.Iasos 251, 177–192 CE) are deliberately EXCLUDED from the 150 CE reconstruction.
 */
export function SouthAgoraComplex({
  kit,
  isRoman,
  isStrict,
  evidenceOverlay,
  onSelect,
}: SouthAgoraProps) {
  const mat = (normal: THREE.Material, conf: Confidence) =>
    evidenceOverlay === 'confidence' ? pickConfidenceMaterial(kit, conf) : normal;

  const m = SOUTH_AGORA_METRICS;
  const showD = !isStrict && isRoman;

  const colPositions = useMemo(() => {
    const out: Array<[number, number]> = [];
    for (let x = -11; x <= 11; x += 3.6) {
      if (Math.abs(x) < 2.2) continue; // open north/south approach
      out.push([x, -10]);
      out.push([x, 10]);
    }
    for (let z = -6.4; z <= 6.4; z += 3.6) {
      out.push([-12, z]);
      out.push([12, z]);
    }
    return out;
  }, []);

  return (
    <group
      name="feature-south-agora"
      position={[m.cx, m.baseY, m.cz]}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
    >
      {/* Paved peribolos court floor (C) */}
      <mesh position={[0, -0.1, 0]} receiveShadow material={mat(kit.stoneRoad, 'C')}>
        <boxGeometry args={[m.width, 0.35, m.depth]} />
      </mesh>

      {/* Low perimeter stylobate curb */}
      <mesh position={[0, 0.12, -11.5]} receiveShadow material={mat(kit.limestoneTrim, 'C')}>
        <boxGeometry args={[m.width, 0.18, 2.2]} />
      </mesh>
      <mesh position={[0, 0.12, 11.5]} receiveShadow material={mat(kit.limestoneTrim, 'C')}>
        <boxGeometry args={[m.width, 0.18, 2.2]} />
      </mesh>

      {/* Colonnaded imperial peribolos porticoes (no Commodus exedrae!) */}
      {isRoman && (
        <>
          {colPositions.map(([px, pz], idx) => (
            <mesh
              key={`sa-col-${idx}`}
              position={[px, 2.0, pz]}
              castShadow
              receiveShadow
              material={mat(kit.agoraMarbleColumn, 'C')}
            >
              <cylinderGeometry args={[0.22, 0.26, 3.8, 12]} />
            </mesh>
          ))}
          {/* Subtle colonnade eaves */}
          <mesh position={[0, 4.05, -10.8]} castShadow material={mat(kit.terracottaRoof, 'C')}>
            <boxGeometry args={[28, 0.35, 3.4]} />
          </mesh>
          <mesh position={[0, 4.05, 10.8]} castShadow material={mat(kit.terracottaRoof, 'C')}>
            <boxGeometry args={[28, 0.35, 3.4]} />
          </mesh>
        </>
      )}

      {/* Small Hecatomnid distyle-in-antis temple */}
      <group>
        {/* Stepped stone podium (B) */}
        <mesh position={[0, 0.55, 0]} castShadow receiveShadow material={mat(kit.limestoneDark, 'B')}>
          <boxGeometry args={[8.4, 1.1, 11.2]} />
        </mesh>
        <mesh position={[0, 0.25, -6.1]} receiveShadow material={mat(kit.limestoneTrim, 'B')}>
          <boxGeometry args={[4.4, 0.5, 1.2]} />
        </mesh>

        {/* Distyle-in-antis cella walls & two front columns (C) */}
        <mesh position={[0, 2.55, 1.4]} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')}>
          <boxGeometry args={[7.2, 2.9, 6.8]} />
        </mesh>
        <mesh position={[-3.2, 2.55, -3.5]} castShadow material={mat(kit.limestoneWall, 'C')}>
          <boxGeometry args={[0.8, 2.9, 3.0]} />
        </mesh>
        <mesh position={[3.2, 2.55, -3.5]} castShadow material={mat(kit.limestoneWall, 'C')}>
          <boxGeometry args={[0.8, 2.9, 3.0]} />
        </mesh>
        <mesh position={[-1.25, 2.55, -4.4]} castShadow material={mat(kit.agoraMarbleColumn, 'C')}>
          <cylinderGeometry args={[0.28, 0.32, 2.9, 14]} />
        </mesh>
        <mesh position={[1.25, 2.55, -4.4]} castShadow material={mat(kit.agoraMarbleColumn, 'C')}>
          <cylinderGeometry args={[0.28, 0.32, 2.9, 14]} />
        </mesh>

        {/* Conjectural pitched terracotta temple roof (D - hidden in Strict & Evidence modes) */}
        {showD && (
          <group>
            <mesh position={[-1.95, 4.45, -0.1]} rotation={[0, 0, 0.3]} castShadow material={mat(kit.terracottaRoof, 'D')}>
              <boxGeometry args={[4.6, 0.28, 10.6]} />
            </mesh>
            <mesh position={[1.95, 4.45, -0.1]} rotation={[0, 0, -0.3]} castShadow material={mat(kit.terracottaRoof, 'D')}>
              <boxGeometry args={[4.6, 0.28, 10.6]} />
            </mesh>
          </group>
        )}
      </group>
    </group>
  );
}
