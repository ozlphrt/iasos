import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { BoxCollider } from '../navigation/collisionEngine.ts';
import type { HistoricalLayer, Confidence } from '../data/schemas.ts';
import type { MaterialKit } from './proceduralMaterials.ts';
import { pickConfidenceMaterial } from './proceduralMaterials.ts';
import { createShedRoofGeometry } from './architecturalGeometries.ts';
import { MOSAICS_BASE_Y } from './terrain.ts';

/**
 * Conditional 2nd c. CE House of the Mosaics (E12, D06):
 *   - 13 × 12 m peristyle courtyard centered at (34, 21.2, 160)
 *   - 2.0 m wide north entry doorway at (34, 149) for clean first-person walkthrough
 *   - Original procedurally synthesized geometric tesserae mosaic floor (NO copied photos)
 *   - Visual Overhaul Pass 2: 4 true inward-sloping terracotta shed roofs draining into impluvium,
 *     column bases/capitals, strictly vertically stacked domestic facades (zero z-fighting).
 */
export const MOSAICS_HOUSE_METRICS = {
  cx: 207,
  cz: 517,
  baseY: MOSAICS_BASE_Y, // 23.5 m
  outerHalfX: 10.5, // 21 m wide
  outerHalfZ: 11.0, // 22 m deep
  peristyleW: 13.0,
  peristyleD: 12.0,
  doorWidth: 2.0,
} as const;

export function getMosaicsHouseColliders(layer: HistoricalLayer): BoxCollider[] {
  const m = MOSAICS_HOUSE_METRICS;
  const maxH = layer === 'evidence_now' ? 1.4 : 4.2;
  const northZ = m.cz - m.outerHalfZ;
  const southZ = m.cz + m.outerHalfZ;
  const westX = m.cx - m.outerHalfX;
  const eastX = m.cx + m.outerHalfX;
  const halfDoor = m.doorWidth / 2;

  return [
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

  const roofNSGeo = useMemo(() => createShedRoofGeometry(22.2, 6.2, 1.35, 0.12), []);
  const roofEWGeo = useMemo(() => createShedRoofGeometry(10.8, 5.8, 1.35, 0.12), []);
  useEffect(() => {
    return () => {
      roofNSGeo.dispose();
      roofEWGeo.dispose();
    };
  }, [roofNSGeo, roofEWGeo]);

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

      {/* 13 × 12 m peristyle original procedural geometric mosaic floor (+0.20) */}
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

      {/* Surviving lower wall plinths (y = +0.16 .. +1.56, W/E trimmed cleanly between N/S inner faces) */}
      <mesh position={[-5.75, 0.86, -m.outerHalfZ]} castShadow receiveShadow material={mat(kit.limestoneDark, 'C')}>
        <boxGeometry args={[9.5, 1.4, 0.65]} />
      </mesh>
      <mesh position={[5.75, 0.86, -m.outerHalfZ]} castShadow receiveShadow material={mat(kit.limestoneDark, 'C')}>
        <boxGeometry args={[9.5, 1.4, 0.65]} />
      </mesh>
      <mesh position={[-m.outerHalfX, 0.86, 0]} castShadow receiveShadow material={mat(kit.limestoneDark, 'C')}>
        <boxGeometry args={[0.65, 1.4, 21.35]} />
      </mesh>
      <mesh position={[m.outerHalfX, 0.86, 0]} castShadow receiveShadow material={mat(kit.limestoneDark, 'C')}>
        <boxGeometry args={[0.65, 1.4, 21.35]} />
      </mesh>
      <mesh position={[0, 0.86, m.outerHalfZ]} castShadow receiveShadow material={mat(kit.limestoneDark, 'C')}>
        <boxGeometry args={[21.65, 1.4, 0.65]} />
      </mesh>

      {/* Peristyle domestic columns with bases & capitals */}
      {isRoman &&
        periCols.map(([px, pz], idx) => (
          <group key={`mp-col-${idx}`} position={[px, 0.2, pz]}>
            <mesh position={[0, 0.09, 0]} castShadow material={mat(kit.limestoneTrim, 'C')}>
              <boxGeometry args={[0.58, 0.18, 0.58]} />
            </mesh>
            <mesh position={[0, 1.84, 0]} castShadow receiveShadow material={mat(kit.agoraMarbleColumn, 'C')}>
              <cylinderGeometry args={[0.18, 0.21, 3.3, 12]} />
            </mesh>
            <mesh position={[0, 3.57, 0]} castShadow material={mat(kit.limestoneTrim, 'C')}>
              <boxGeometry args={[0.56, 0.16, 0.56]} />
            </mesh>
          </group>
        ))}

      {/* Upper domestic facade walls (y = +1.56 .. +3.96) & 4 sloped shed terracotta roofs */}
      {showD && (
        <group>
          <mesh position={[-5.75, 2.76, -m.outerHalfZ]} castShadow material={mat(kit.domesticFacadeWarm, 'D')}>
            <boxGeometry args={[9.5, 2.4, 0.58]} />
          </mesh>
          <mesh position={[5.75, 2.76, -m.outerHalfZ]} castShadow material={mat(kit.domesticFacadeWarm, 'D')}>
            <boxGeometry args={[9.5, 2.4, 0.58]} />
          </mesh>
          {/* Molded entry lintel above 2.0 m north doorway */}
          <mesh position={[0, 3.22, -m.outerHalfZ]} castShadow material={mat(kit.limestoneTrim, 'D')}>
            <boxGeometry args={[2.5, 1.48, 0.68]} />
          </mesh>
          <mesh position={[-m.outerHalfX, 2.76, 0]} castShadow material={mat(kit.domesticFacadeOchre, 'D')}>
            <boxGeometry args={[0.58, 2.4, 21.35]} />
          </mesh>
          <mesh position={[m.outerHalfX, 2.76, 0]} castShadow material={mat(kit.domesticFacadeOchre, 'D')}>
            <boxGeometry args={[0.58, 2.4, 21.35]} />
          </mesh>
          <mesh position={[0, 2.76, m.outerHalfZ]} castShadow material={mat(kit.domesticFacadeWarm, 'D')}>
            <boxGeometry args={[21.65, 2.4, 0.58]} />
          </mesh>

          {/* 4 true inward-sloping terracotta shed roofs draining toward the impluvium */}
          <mesh position={[0, 3.98, -8.5]} geometry={roofNSGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'D')} />
          <mesh position={[0, 3.98, 8.5]} rotation={[0, Math.PI, 0]} geometry={roofNSGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'D')} />
          <mesh position={[-8.2, 3.98, 0]} rotation={[0, Math.PI / 2, 0]} geometry={roofEWGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'D')} />
          <mesh position={[8.2, 3.98, 0]} rotation={[0, -Math.PI / 2, 0]} geometry={roofEWGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'D')} />

          {/* Source B pp. 106-107 (Tomasello): Western upper-storey wing & three communicating north room bays */}
          <mesh position={[-8.6, 5.25, 0]} castShadow receiveShadow material={mat(kit.domesticFacadeOchre, 'D')}>
            <boxGeometry args={[3.8, 2.3, 18.0]} />
          </mesh>
          <mesh position={[-8.6, 6.52, 0]} castShadow material={mat(kit.terracottaRoof, 'D')}>
            <boxGeometry args={[4.2, 0.24, 18.6]} />
          </mesh>
          {/* Three north room dividers */}
          {[-3.4, 3.4].map((rx, ri) => (
            <mesh key={`mh-ndiv-${ri}`} position={[rx, 1.56, -8.4]} material={mat(kit.limestoneWall, 'C')}>
              <boxGeometry args={[0.35, 2.6, 4.4]} />
            </mesh>
          ))}
          {/* Courtyard cistern stone rim */}
          <mesh position={[3.8, 0.34, 3.2]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')}>
            <cylinderGeometry args={[0.62, 0.68, 0.36, 12]} />
          </mesh>
        </group>
      )}
    </group>
  );
}
