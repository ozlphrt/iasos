import { useMemo } from 'react';
import * as THREE from 'three';
import type { BoxCollider } from '../navigation/collisionEngine.ts';
import type { HistoricalLayer, Confidence } from '../data/schemas.ts';
import type { MaterialKit } from './proceduralMaterials.ts';
import { pickConfidenceMaterial } from './proceduralMaterials.ts';
import { MOSAICS_BASE_Y } from './terrain.ts';

/**
 * Conditional 2nd c. CE House of the Mosaics (E12, D06):
 *   - 13 × 12 m peristyle courtyard centered at (34, 21.2, 160)
 *   - 2.0 m wide north entry doorway at (34, 149) for clean first-person walkthrough
 *   - Original procedurally synthesized geometric tesserae mosaic floor (NO copied photos)
 */
export const MOSAICS_HOUSE_METRICS = {
  cx: 34,
  cz: 160,
  baseY: MOSAICS_BASE_Y, // 21.2 m
  outerHalfX: 10.5, // 21 m wide
  outerHalfZ: 11.0, // 22 m deep (north wall at z = 149, south wall at z = 171)
  peristyleW: 13.0,
  peristyleD: 12.0,
  doorWidth: 2.0,
} as const;

export function getMosaicsHouseColliders(layer: HistoricalLayer): BoxCollider[] {
  const m = MOSAICS_HOUSE_METRICS;
  const maxH = layer === 'evidence_now' ? 1.4 : 4.2;
  const northZ = m.cz - m.outerHalfZ; // 149
  const southZ = m.cz + m.outerHalfZ; // 171
  const westX = m.cx - m.outerHalfX; // 23.5
  const eastX = m.cx + m.outerHalfX; // 44.5
  const halfDoor = m.doorWidth / 2; // 1.0

  return [
    // North outer wall split cleanly around the 2.0 m entry doorway at x = 34
    {
      id: 'mosaics-wall-nw',
      kind: 'box',
      minX: westX,
      maxX: m.cx - halfDoor,
      minY: m.baseY - 0.5,
      maxY: m.baseY + maxH,
      minZ: northZ - 0.35,
      maxZ: northZ + 0.35,
      blocksMovement: true,
      featureId: 'mosaics-house',
    },
    {
      id: 'mosaics-wall-ne',
      kind: 'box',
      minX: m.cx + halfDoor,
      maxX: eastX,
      minY: m.baseY - 0.5,
      maxY: m.baseY + maxH,
      minZ: northZ - 0.35,
      maxZ: northZ + 0.35,
      blocksMovement: true,
      featureId: 'mosaics-house',
    },
    // West, East, South outer walls
    {
      id: 'mosaics-wall-w',
      kind: 'box',
      minX: westX - 0.35,
      maxX: westX + 0.35,
      minY: m.baseY - 0.5,
      maxY: m.baseY + maxH,
      minZ: northZ,
      maxZ: southZ,
      blocksMovement: true,
      featureId: 'mosaics-house',
    },
    {
      id: 'mosaics-wall-e',
      kind: 'box',
      minX: eastX - 0.35,
      maxX: eastX + 0.35,
      minY: m.baseY - 0.5,
      maxY: m.baseY + maxH,
      minZ: northZ,
      maxZ: southZ,
      blocksMovement: true,
      featureId: 'mosaics-house',
    },
    {
      id: 'mosaics-wall-s',
      kind: 'box',
      minX: westX,
      maxX: eastX,
      minY: m.baseY - 0.5,
      maxY: m.baseY + maxH,
      minZ: southZ - 0.35,
      maxZ: southZ + 0.35,
      blocksMovement: true,
      featureId: 'mosaics-house',
    },
  ];
}

interface MosaicsHouseProps {
  kit: MaterialKit;
  isRoman: boolean;
  isStrict: boolean;
  evidenceOverlay: 'off' | 'confidence' | 'strict';
  onSelect: () => void;
}

export function MosaicsHouseComplex({
  kit,
  isRoman,
  isStrict,
  evidenceOverlay,
  onSelect,
}: MosaicsHouseProps) {
  const mat = (normal: THREE.Material, conf: Confidence) =>
    evidenceOverlay === 'confidence' ? pickConfidenceMaterial(kit, conf) : normal;

  const m = MOSAICS_HOUSE_METRICS;
  const showD = !isStrict && isRoman;

  const periCols = useMemo(() => {
    const out: Array<[number, number]> = [];
    const hx = m.peristyleW / 2 - 1.2;
    const hz = m.peristyleD / 2 - 1.2;
    for (const x of [-hx, -hx * 0.35, hx * 0.35, hx]) {
      out.push([x, -hz]);
      out.push([x, hz]);
    }
    for (const z of [-hz * 0.35, hz * 0.35]) {
      out.push([-hx, z]);
      out.push([hx, z]);
    }
    return out;
  }, [m]);

  return (
    <group
      name="feature-mosaics-house"
      position={[m.cx, m.baseY, m.cz]}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
    >
      {/* Heavy ashlar downhill terrace retaining base (top -0.08, well under floor slab) */}
      <mesh position={[0, -2.18, 0]} castShadow receiveShadow material={mat(kit.limestoneDark, 'C')}>
        <boxGeometry args={[21.8, 4.2, 22.8]} />
      </mesh>

      {/* Main peristyle & room floor slab (top +0.16) */}
      <mesh position={[0, 0.04, 0]} receiveShadow material={mat(kit.stoneRoad, 'C')}>
        <boxGeometry args={[21.0, 0.24, 22.0]} />
      </mesh>

      {/* 13 × 12 m peristyle original procedural geometric mosaic floor (4 cm clear above floor) */}
      <mesh
        position={[0, 0.2, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        receiveShadow
        material={mat(kit.mosaicFloor, 'C')}
      >
        <planeGeometry args={[m.peristyleW, m.peristyleD]} />
      </mesh>

      {/* Low central stone impluvium curb */}
      <mesh position={[0, 0.28, 0]} receiveShadow material={mat(kit.limestoneTrim, 'C')}>
        <boxGeometry args={[3.4, 0.16, 2.8]} />
      </mesh>
      <mesh position={[0, 0.38, 0]}>
        <boxGeometry args={[2.8, 0.04, 2.2]} />
        <meshStandardMaterial color="#2a6e7c" roughness={0.18} metalness={0.08} />
      </mesh>

      {/* Surviving lower wall plinths (W/E trimmed cleanly between N/S inner faces) */}
      <mesh position={[-5.75, 0.86, -m.outerHalfZ]} castShadow receiveShadow material={mat(kit.limestoneDark, 'C')}>
        <boxGeometry args={[9.5, 1.4, 0.65]} />
      </mesh>
      <mesh position={[5.75, 0.86, -m.outerHalfZ]} castShadow receiveShadow material={mat(kit.limestoneDark, 'C')}>
        <boxGeometry args={[9.5, 1.4, 0.65]} />
      </mesh>
      <mesh position={[-m.outerHalfX, 0.86, 0]} castShadow receiveShadow material={mat(kit.limestoneDark, 'C')}>
        <boxGeometry args={[0.65, 1.4, 20.7]} />
      </mesh>
      <mesh position={[m.outerHalfX, 0.86, 0]} castShadow receiveShadow material={mat(kit.limestoneDark, 'C')}>
        <boxGeometry args={[0.65, 1.4, 20.7]} />
      </mesh>
      <mesh position={[0, 0.86, m.outerHalfZ]} castShadow receiveShadow material={mat(kit.limestoneDark, 'C')}>
        <boxGeometry args={[21, 1.4, 0.65]} />
      </mesh>

      {/* Peristyle domestic columns */}
      {isRoman &&
        periCols.map(([px, pz], idx) => (
          <mesh
            key={`mp-col-${idx}`}
            position={[px, 1.85, pz]}
            castShadow
            receiveShadow
            material={mat(kit.limestoneTrim, 'C')}
          >
            <cylinderGeometry args={[0.19, 0.22, 3.4, 12]} />
          </mesh>
        ))}

      {/* Upper plastered walls & inward-sloping terracotta roofs (D - hidden in Strict & Evidence modes) */}
      {showD && (
        <group>
          <mesh position={[-5.75, 2.6, -m.outerHalfZ]} castShadow material={mat(kit.plasterWarm, 'D')}>
            <boxGeometry args={[9.5, 2.4, 0.58]} />
          </mesh>
          <mesh position={[5.75, 2.6, -m.outerHalfZ]} castShadow material={mat(kit.plasterWarm, 'D')}>
            <boxGeometry args={[9.5, 2.4, 0.58]} />
          </mesh>
          {/* Molded entry lintel above 2.0 m north doorway */}
          <mesh position={[0, 2.95, -m.outerHalfZ]} castShadow material={mat(kit.limestoneTrim, 'D')}>
            <boxGeometry args={[2.5, 1.7, 0.68]} />
          </mesh>
          <mesh position={[-m.outerHalfX, 2.76, 0]} castShadow material={mat(kit.plasterOchre, 'D')}>
            <boxGeometry args={[0.58, 2.4, 20.7]} />
          </mesh>
          <mesh position={[m.outerHalfX, 2.76, 0]} castShadow material={mat(kit.plasterOchre, 'D')}>
            <boxGeometry args={[0.58, 2.4, 20.7]} />
          </mesh>
          <mesh position={[0, 2.76, m.outerHalfZ]} castShadow material={mat(kit.plasterWarm, 'D')}>
            <boxGeometry args={[21, 2.4, 0.58]} />
          </mesh>

          {/* Inward-sloping courtyard portico eaves (W/E trimmed between N/S) */}
          <mesh position={[0, 4.0, -8.5]} castShadow material={mat(kit.terracottaRoof, 'D')}>
            <boxGeometry args={[21.8, 0.35, 5.8]} />
          </mesh>
          <mesh position={[0, 4.0, 8.5]} castShadow material={mat(kit.terracottaRoof, 'D')}>
            <boxGeometry args={[21.8, 0.35, 5.8]} />
          </mesh>
          <mesh position={[-8.2, 4.0, 0]} castShadow material={mat(kit.terracottaRoof, 'D')}>
            <boxGeometry args={[5.4, 0.35, 11.2]} />
          </mesh>
          <mesh position={[8.2, 4.0, 0]} castShadow material={mat(kit.terracottaRoof, 'D')}>
            <boxGeometry args={[5.4, 0.35, 11.2]} />
          </mesh>
        </group>
      )}
    </group>
  );
}
