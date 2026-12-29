import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { BoxCollider } from '../navigation/collisionEngine.ts';
import type { HistoricalLayer, Confidence } from '../data/schemas.ts';
import type { MaterialKit } from './proceduralMaterials.ts';
import { pickConfidenceMaterial } from './proceduralMaterials.ts';
import {
  createPedimentTriangleGeometry,
  createPitchedGableRoofGeometry,
  createShedRoofGeometry,
} from './architecturalGeometries.ts';
import { BeveledBox } from './BeveledBox.tsx';

export const SOUTH_AGORA_METRICS = {
  cx: 27,
  cz: 64,
  baseY: 4.9,
  width: 22,
  depth: 50,
} as const;

export function getSouthAgoraColliders(layer: HistoricalLayer): BoxCollider[] {
  const m = SOUTH_AGORA_METRICS;
  const maxH = layer === 'evidence_now' ? 1.5 : 5.0;
  return [
    {
      id: 'south-agora-temple-podium',
      kind: 'box',
      minX: m.cx - 4.1,
      maxX: m.cx + 4.1,
      minY: m.baseY - 0.5,
      maxY: m.baseY + maxH,
      minZ: m.cz - 8.6,
      maxZ: m.cz + 8.6,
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
 * Visual Overhaul Pass 2: veined marble paving, sloped shed portico roofs, classical entablatures,
 * and pitched gable roof + triangular pediment on the Hecatomnid distyle-in-antis temple.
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

  const portNSGeo = useMemo(() => createShedRoofGeometry(22.0, 3.8, 0.85, 0.10), []);
  const portEWGeo = useMemo(() => createShedRoofGeometry(42.6, 3.8, 0.85, 0.10), []);
  const templeRoofGeo = useMemo(() => createPitchedGableRoofGeometry(16.8, 8.4, 2.0, 0.4), []);
  const templePedGeo = useMemo(() => createPedimentTriangleGeometry(8.0, 1.85, 0.5), []);

  useEffect(() => {
    return () => {
      portNSGeo.dispose();
      portEWGeo.dispose();
      templeRoofGeo.dispose();
      templePedGeo.dispose();
    };
  }, [portNSGeo, portEWGeo, templeRoofGeo, templePedGeo]);

  const colPositions = useMemo(() => {
    const out: Array<[number, number]> = [];
    for (let x = -7.2; x <= 7.21; x += 3.6) {
      if (Math.abs(x) < 2.2) continue;
      out.push([x, -22.2]);
      out.push([x, 22.2]);
    }
    for (let z = -18.0; z <= 18.01; z += 3.6) {
      out.push([-8.2, z]);
      out.push([8.2, z]);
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
      {/* Bright warm veined marble peribolos court floor — top at +0.18 */}
      <mesh position={[0, -0.02, 0]} receiveShadow material={mat(kit.agoraMarblePaving, 'C')}>
        <BeveledBox args={[m.width, 0.4, m.depth]} />
      </mesh>

      {/* Stepped perimeter travertine stylobate curbs (top +0.30, proud of floor) */}
      <mesh position={[0, 0.24, -23.3]} receiveShadow material={mat(kit.limestoneTrim, 'C')}>
        <BeveledBox args={[22.2, 0.12, 3.6]} />
      </mesh>
      <mesh position={[0, 0.24, 23.3]} receiveShadow material={mat(kit.limestoneTrim, 'C')}>
        <BeveledBox args={[22.2, 0.12, 3.6]} />
      </mesh>
      <mesh position={[-9.3, 0.24, 0]} receiveShadow material={mat(kit.limestoneTrim, 'C')}>
        <BeveledBox args={[3.6, 0.12, 42.9]} />
      </mesh>
      <mesh position={[9.3, 0.24, 0]} receiveShadow material={mat(kit.limestoneTrim, 'C')}>
        <BeveledBox args={[3.6, 0.12, 42.9]} />
      </mesh>

      {/* Colonnaded imperial peribolos porticoes (NO post-150 CE Commodus exedrae!) */}
      {isRoman && (
        <>
          {colPositions.map(([px, pz], idx) => (
            <group key={`sa-col-${idx}`} position={[px, 0.30, pz]}>
              <mesh position={[0, 0.1, 0]} castShadow material={mat(kit.columnMarbleTrim, 'C')}>
                <BeveledBox args={[0.68, 0.2, 0.68]} />
              </mesh>
              <mesh position={[0, 1.9, 0]} castShadow receiveShadow material={mat(kit.agoraMarbleColumn, 'C')}>
                <cylinderGeometry args={[0.21, 0.25, 3.4, 28]} />
              </mesh>
              <mesh position={[0, 3.68, 0]} castShadow material={mat(kit.columnMarbleTrim, 'C')}>
                <BeveledBox args={[0.64, 0.16, 0.64]} />
              </mesh>
            </group>
          ))}

          {/* Travertine architraves */}
          <mesh position={[0, 4.24, -23.3]} castShadow material={mat(kit.limestoneTrim, 'C')}>
            <BeveledBox args={[22.2, 0.36, 3.6]} />
          </mesh>
          <mesh position={[0, 4.24, 23.3]} castShadow material={mat(kit.limestoneTrim, 'C')}>
            <BeveledBox args={[22.2, 0.36, 3.6]} />
          </mesh>
          <mesh position={[-9.3, 4.24, 0]} castShadow material={mat(kit.limestoneTrim, 'C')}>
            <BeveledBox args={[3.6, 0.36, 42.9]} />
          </mesh>
          <mesh position={[9.3, 4.24, 0]} castShadow material={mat(kit.limestoneTrim, 'C')}>
            <BeveledBox args={[3.6, 0.36, 42.9]} />
          </mesh>

          {/* True inward-sloping terracotta shed portico roofs */}
          <mesh position={[0, 4.42, -23.3]} geometry={portNSGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')} />
          <mesh position={[0, 4.42, 23.3]} rotation={[0, Math.PI, 0]} geometry={portNSGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')} />
          <mesh position={[-9.3, 4.42, 0]} rotation={[0, Math.PI / 2, 0]} geometry={portEWGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')} />
          <mesh position={[9.3, 4.42, 0]} rotation={[0, -Math.PI / 2, 0]} geometry={portEWGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')} />
        </>
      )}

      {/* Hecatomnid distyle-in-antis temple (Source B pp. 86-88: ca. 8 × 17 m!) */}
      <group>
        <mesh position={[0, 0.72, 0]} castShadow receiveShadow material={mat(kit.limestoneDark, 'B')}>
          <BeveledBox args={[8.0, 1.08, 17.0]} />
        </mesh>
        <mesh position={[0, 0.42, -9.0]} receiveShadow material={mat(kit.limestoneTrim, 'B')}>
          <BeveledBox args={[4.4, 0.48, 1.2]} />
        </mesh>

        <mesh position={[0, 2.72, 2.0]} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')}>
          <BeveledBox args={[7.2, 2.92, 11.4]} />
        </mesh>
        <mesh position={[-3.2, 2.72, -5.52]} castShadow material={mat(kit.limestoneWall, 'C')}>
          <BeveledBox args={[0.8, 2.92, 3.56]} />
        </mesh>
        <mesh position={[3.2, 2.72, -5.52]} castShadow material={mat(kit.limestoneWall, 'C')}>
          <BeveledBox args={[0.8, 2.92, 3.56]} />
        </mesh>
        <mesh position={[-1.25, 2.72, -6.9]} castShadow material={mat(kit.agoraMarbleColumn, 'C')}>
          <cylinderGeometry args={[0.26, 0.30, 2.92, 28]} />
        </mesh>
        <mesh position={[1.25, 2.72, -6.9]} castShadow material={mat(kit.agoraMarbleColumn, 'C')}>
          <cylinderGeometry args={[0.26, 0.30, 2.92, 28]} />
        </mesh>

        <mesh position={[0, 4.34, 0]} castShadow material={mat(kit.limestoneTrim, 'C')}>
          <BeveledBox args={[8.2, 0.32, 16.8]} />
        </mesh>

        {showD && (
          <group>
            <mesh position={[0, 4.5, -8.1]} geometry={templePedGeo} castShadow material={mat(kit.limestoneTrim, 'D')} />
            <mesh position={[0, 4.5, 8.1]} geometry={templePedGeo} castShadow material={mat(kit.limestoneTrim, 'D')} />
            <mesh position={[0, 4.5, 0]} rotation={[0, Math.PI / 2, 0]} geometry={templeRoofGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'D')} />
          </group>
        )}
      </group>
    </group>
  );
}
