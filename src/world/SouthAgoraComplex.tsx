import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { BoxCollider } from '../navigation/collisionEngine.ts';
import type { HistoricalLayer, Confidence } from '../data/schemas.ts';
import type { MaterialKit } from './proceduralMaterials.ts';
import { pickConfidenceMaterial } from './proceduralMaterials.ts';
import {
  createClassicalFramedPedimentGeometry,
  createPitchedGableRoofGeometry,
  createShedRoofGeometry,
} from './architecturalGeometries.ts';
import { BeveledBox, getCachedBeveledBoxGeometry, mergeBeveledBoxes } from './BeveledBox.tsx';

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
  const templeRoofGeo = useMemo(() => createPitchedGableRoofGeometry(16.1, 8.2, 1.92, 0.25), []);
  // R6: Framed classical temple pediment proud of roof eaves so recessed tympanum & rosette show cleanly
  const templePedGeo = useMemo(() => createClassicalFramedPedimentGeometry(8.2, 1.92, 0.72, 0.26), []);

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

  // Batched static masonry & instanced portico columns (115+ draw calls -> ~14 draw calls)
  const colPlinthGeo = useMemo(() => getCachedBeveledBoxGeometry(0.68, 0.2, 0.68), []);
  const colShaftGeo = useMemo(() => new THREE.CylinderGeometry(0.21, 0.25, 3.4, 16), []);
  const colCapGeo = useMemo(() => getCachedBeveledBoxGeometry(0.64, 0.16, 0.64), []);
  const stylobateTrimGeo = useMemo(
    () =>
      mergeBeveledBoxes([
        { pos: [0, 0.24, -23.3], size: [22.2, 0.12, 3.6] },
        { pos: [0, 0.24, 23.3], size: [22.2, 0.12, 3.6] },
        { pos: [-9.3, 0.24, 0], size: [3.6, 0.12, 42.9] },
        { pos: [9.3, 0.24, 0], size: [3.6, 0.12, 42.9] },
      ]),
    []
  );
  // R8: Hollow perimeter stone architrave beams over the colonnade + outer cornice fascia (opens underside to timber ceiling!)
  const architraveTrimGeo = useMemo(
    () =>
      mergeBeveledBoxes([
        // Inner architrave beams directly over the columns (colonnade at z = ±22.2, x = ±8.2)
        { pos: [0, 4.24, -22.2], size: [17.0, 0.36, 0.62] },
        { pos: [0, 4.24, 22.2], size: [17.0, 0.36, 0.62] },
        { pos: [-8.2, 4.24, 0], size: [0.62, 0.36, 44.4] },
        { pos: [8.2, 4.24, 0], size: [0.62, 0.36, 44.4] },
        // Outer perimeter cornice fascia supporting shed roof backs
        { pos: [0, 4.24, -24.85], size: [22.2, 0.36, 0.52] },
        { pos: [0, 4.24, 24.85], size: [22.2, 0.36, 0.52] },
        { pos: [-10.85, 4.24, 0], size: [0.52, 0.36, 49.4] },
        { pos: [10.85, 4.24, 0], size: [0.52, 0.36, 49.4] },
        // Temple entablature
        { pos: [0, 4.34, 0], size: [8.2, 0.32, 16.8] },
      ]),
    []
  );
  // R8: Coffered Mediterranean cedar ceiling soffits tucked cleanly beneath all 4 portico shed roofs
  const porticoSoffitGeo = useMemo(
    () =>
      mergeBeveledBoxes([
        { pos: [0, 4.52, -23.5], size: [21.6, 0.08, 2.7] },
        { pos: [0, 4.52, 23.5], size: [21.6, 0.08, 2.7] },
        { pos: [-9.5, 4.52, 0], size: [2.7, 0.08, 44.4] },
        { pos: [9.5, 4.52, 0], size: [2.7, 0.08, 44.4] },
      ]),
    []
  );
  // R8: Batched transverse rafters/tie-beams & longitudinal purlins across all 4 portico bays (1 draw call, castShadow=false)
  const porticoTimberBeamsGeo = useMemo(() => {
    const parts: Array<{ pos: [number, number, number]; size: [number, number, number] }> = [];
    // N & S transverse tie-beams
    for (let x = -9.0; x <= 9.01; x += 3.0) {
      parts.push({ pos: [x, 4.38, -23.5], size: [0.18, 0.22, 2.85] });
      parts.push({ pos: [x, 4.38, 23.5], size: [0.18, 0.22, 2.85] });
    }
    // E & W transverse tie-beams
    for (let z = -21.0; z <= 21.01; z += 3.0) {
      parts.push({ pos: [-9.5, 4.38, z], size: [2.85, 0.22, 0.18] });
      parts.push({ pos: [9.5, 4.38, z], size: [2.85, 0.22, 0.18] });
    }
    // Longitudinal purlins
    parts.push({ pos: [0, 4.44, -23.0], size: [21.4, 0.12, 0.14] });
    parts.push({ pos: [0, 4.44, -24.1], size: [21.4, 0.12, 0.14] });
    parts.push({ pos: [0, 4.44, 23.0], size: [21.4, 0.12, 0.14] });
    parts.push({ pos: [0, 4.44, 24.1], size: [21.4, 0.12, 0.14] });
    parts.push({ pos: [-9.0, 4.44, 0], size: [0.14, 0.12, 44.2] });
    parts.push({ pos: [-10.1, 4.44, 0], size: [0.14, 0.12, 44.2] });
    parts.push({ pos: [9.0, 4.44, 0], size: [0.14, 0.12, 44.2] });
    parts.push({ pos: [10.1, 4.44, 0], size: [0.14, 0.12, 44.2] });
    return mergeBeveledBoxes(parts, 0.012);
  }, []);
  const cellaWallsGeo = useMemo(
    () =>
      mergeBeveledBoxes([
        { pos: [0, 2.72, 2.0], size: [7.2, 2.92, 11.4] },
        { pos: [-3.2, 2.72, -5.52], size: [0.8, 2.92, 3.56] },
        { pos: [3.2, 2.72, -5.52], size: [0.8, 2.92, 3.56] },
      ]),
    []
  );
  // R4: Segmented dressed-stone stair blocks replacing smooth monolithic woodgrain slabs (court +0.18 -> podium +1.26)
  const templeStairGeo = useMemo(() => {
    const blocks: Array<{ pos: [number, number, number]; size: [number, number, number] }> = [];
    const tiers: Array<[number, number, number, number, number]> = [
      [0.36, -9.45, 4.8, 0.36, 0.56],
      [0.54, -9.02, 4.6, 0.72, 0.52],
      [0.72, -8.62, 4.4, 1.08, 0.48],
    ];
    for (const [cy, cz, w, h, d] of tiers) {
      const n = 4;
      const bw = w / n;
      for (let i = 0; i < n; i++) {
        blocks.push({ pos: [-w * 0.5 + bw * (i + 0.5), cy, cz], size: [bw - 0.025, h, d] });
      }
    }
    return mergeBeveledBoxes(blocks);
  }, []);

  useEffect(() => {
    return () => {
      colShaftGeo.dispose();
      stylobateTrimGeo?.dispose();
      architraveTrimGeo?.dispose();
      porticoSoffitGeo?.dispose();
      porticoTimberBeamsGeo?.dispose();
      cellaWallsGeo?.dispose();
      templeStairGeo?.dispose();
    };
  }, [colShaftGeo, stylobateTrimGeo, architraveTrimGeo, porticoSoffitGeo, porticoTimberBeamsGeo, cellaWallsGeo, templeStairGeo]);

  const colPlinthRef = useRef<THREE.InstancedMesh>(null);
  const colShaftRef = useRef<THREE.InstancedMesh>(null);
  const colCapRef = useRef<THREE.InstancedMesh>(null);
  useEffect(() => {
    if (!isRoman) return;
    const dummy = new THREE.Object3D();
    const sets: Array<[THREE.InstancedMesh | null, number]> = [
      [colPlinthRef.current, 0.40],
      [colShaftRef.current, 2.20],
      [colCapRef.current, 3.98],
    ];
    for (const [mesh, y] of sets) {
      if (!mesh) continue;
      for (let i = 0; i < colPositions.length; i++) {
        dummy.position.set(colPositions[i][0], y, colPositions[i][1]);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
  }, [isRoman, colPositions]);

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

      {/* Stepped perimeter travertine stylobate curbs (batched into 1 draw call) */}
      {stylobateTrimGeo && (
        <mesh geometry={stylobateTrimGeo} receiveShadow material={mat(kit.limestoneTrim, 'C')} />
      )}

      {/* Colonnaded imperial peribolos porticoes (NO post-150 CE Commodus exedrae!) */}
      {isRoman && (
        <>
          <instancedMesh ref={colPlinthRef} args={[colPlinthGeo, undefined, colPositions.length]} castShadow material={mat(kit.columnMarbleTrim, 'C')} />
          <instancedMesh ref={colShaftRef} args={[colShaftGeo, undefined, colPositions.length]} castShadow receiveShadow material={mat(kit.agoraMarbleColumn, 'C')} />
          <instancedMesh ref={colCapRef} args={[colCapGeo, undefined, colPositions.length]} castShadow material={mat(kit.columnMarbleTrim, 'C')} />

          {/* Hollow perimeter architraves + temple entablature (batched into 1 draw call) */}
          {architraveTrimGeo && (
            <mesh geometry={architraveTrimGeo} castShadow material={mat(kit.limestoneTrim, 'C')} />
          )}
          {/* R8: Recessed coffered cedar ceiling soffits + batched rafters/tie-beams & purlins */}
          {porticoSoffitGeo && (
            <mesh geometry={porticoSoffitGeo} receiveShadow material={mat(kit.timberCeiling, 'D')} />
          )}
          {porticoTimberBeamsGeo && (
            <mesh geometry={porticoTimberBeamsGeo} receiveShadow material={mat(kit.timberDark, 'D')} />
          )}

          {/* True inward-sloping terracotta shed portico roofs (createShedRoofGeometry puts tall back at +Z!) */}
          <mesh position={[0, 4.42, -23.3]} rotation={[0, Math.PI, 0]} geometry={portNSGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')} />
          <mesh position={[0, 4.42, 23.3]} rotation={[0, 0, 0]} geometry={portNSGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')} />
          <mesh position={[-9.3, 4.42, 0]} rotation={[0, -Math.PI / 2, 0]} geometry={portEWGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')} />
          <mesh position={[9.3, 4.42, 0]} rotation={[0, Math.PI / 2, 0]} geometry={portEWGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')} />
        </>
      )}

      {/* Hecatomnid distyle-in-antis temple (Source B pp. 86-88: ca. 8 × 17 m!) */}
      <group>
        <mesh position={[0, 0.72, 0]} castShadow receiveShadow material={mat(kit.limestoneWall, 'B')}>
          <BeveledBox args={[8.0, 1.08, 17.0]} />
        </mesh>
        {templeStairGeo && (
          <mesh geometry={templeStairGeo} castShadow receiveShadow material={mat(kit.dressedPaleStone, 'B')} />
        )}

        {cellaWallsGeo && (
          <mesh geometry={cellaWallsGeo} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')} />
        )}
        <mesh position={[-1.25, 2.72, -6.9]} castShadow material={mat(kit.agoraMarbleColumn, 'C')}>
          <cylinderGeometry args={[0.26, 0.30, 2.92, 16]} />
        </mesh>
        <mesh position={[1.25, 2.72, -6.9]} castShadow material={mat(kit.agoraMarbleColumn, 'C')}>
          <cylinderGeometry args={[0.26, 0.30, 2.92, 16]} />
        </mesh>

        {!isRoman && (
          <mesh position={[0, 4.34, 0]} castShadow material={mat(kit.limestoneTrim, 'C')}>
            <BeveledBox args={[8.2, 0.32, 16.8]} />
          </mesh>
        )}

        {showD && (
          <group>
            <mesh position={[0, 4.5, -8.35]} rotation={[0, Math.PI, 0]} geometry={templePedGeo} castShadow receiveShadow material={mat(kit.dressedPaleStone, 'D')} />
            <mesh position={[0, 4.5, 8.35]} geometry={templePedGeo} castShadow receiveShadow material={mat(kit.dressedPaleStone, 'D')} />
            {/* Interpretive 3D carved stone patera/shield boss inside recessed tympanum */}
            <group position={[0, 5.24, -8.56]}>
              <mesh castShadow receiveShadow material={mat(kit.dressedPaleStone, 'D')}>
                <torusGeometry args={[0.28, 0.05, 10, 22]} />
              </mesh>
              <mesh scale={[1, 1, 0.35]} castShadow receiveShadow material={mat(kit.dressedPaleStone, 'D')}>
                <sphereGeometry args={[0.15, 12, 10]} />
              </mesh>
            </group>
            <mesh position={[0, 4.5, 0]} rotation={[0, Math.PI / 2, 0]} geometry={templeRoofGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'D')} />
          </group>
        )}
      </group>
    </group>
  );
}
