import * as THREE from 'three';
import type { BoxCollider } from '../navigation/collisionEngine.ts';
import type { HistoricalLayer, Confidence } from '../data/schemas.ts';
import type { MaterialKit } from './proceduralMaterials.ts';
import { pickConfidenceMaterial } from './proceduralMaterials.ts';
import { PENINSULA_WALL_SEGMENTS } from './cityBlockouts.ts';
import { sampleTerrainHeight } from './terrain.ts';

export function getEastGateColliders(layer: HistoricalLayer): BoxCollider[] {
  const baseY = sampleTerrainHeight(205, 34);
  const maxH = layer === 'evidence_now' ? 1.8 : 7.5;
  return [
    // Flanking East Gate towers leaving clear 12 m wide roadway through z = 34
    {
      id: 'east-gate-tower-n',
      kind: 'box',
      minX: 202.2,
      maxX: 207.8,
      minY: baseY - 2,
      maxY: baseY + maxH,
      minZ: 21.8,
      maxZ: 27.6,
      blocksMovement: true,
      featureId: 'east-gate',
    },
    {
      id: 'east-gate-tower-s',
      kind: 'box',
      minX: 202.2,
      maxX: 207.8,
      minY: baseY - 2,
      maxY: baseY + maxH,
      minZ: 40.4,
      maxZ: 46.2,
      blocksMovement: true,
      featureId: 'east-gate',
    },
  ];
}

interface Props {
  kit: MaterialKit;
  isRoman: boolean;
  isStrict: boolean;
  evidenceOverlay: 'off' | 'confidence' | 'strict';
  onSelectFeature: (id: string) => void;
}

/**
 * Peninsula city walls (no medieval kastron), East Gate flanking towers,
 * Western/Eastern harbours (NO 12th–13th c. Byzantine tower in 150 CE),
 * Mainland Roman Mausoleum (funerary, conditional 2nd c. CE), and northern aqueduct fragment.
 */
export function FortificationsAndHarbours({
  kit,
  isRoman,
  isStrict,
  evidenceOverlay,
  onSelectFeature,
}: Props) {
  const mat = (normal: THREE.Material, conf: Confidence) =>
    evidenceOverlay === 'confidence' ? pickConfidenceMaterial(kit, conf) : normal;
  const showD = !isStrict && isRoman;
  const select = (id: string) => (e: { stopPropagation: () => void }) => {
    e.stopPropagation();
    onSelectFeature(id);
  };

  return (
    <group name="fortifications-and-harbours">
      {/* Peninsula City Walls & Bastion Towers (Roman/Hellenistic phase, no medieval castle) */}
      {isRoman && (
        <group name="feature-walls" onClick={select('walls-peninsula')}>
          {PENINSULA_WALL_SEGMENTS.map((seg) => {
            const dx = seg.x2 - seg.x1;
            const dz = seg.z2 - seg.z1;
            const len = Math.hypot(dx, dz);
            const mx = (seg.x1 + seg.x2) / 2;
            const mz = (seg.z1 + seg.z2) / 2;
            const my = sampleTerrainHeight(mx, mz);
            const angle = Math.atan2(dx, dz);
            return (
              <mesh
                key={seg.id}
                position={[mx, my + seg.height / 2 - 1.6, mz]}
                rotation={[0, angle, 0]}
                castShadow
                receiveShadow
                material={mat(kit.limestoneDark, 'C')}
              >
                <boxGeometry args={[1.9, seg.height + 3.2, len]} />
              </mesh>
            );
          })}

          {/* Representative corner bastion towers */}
          {[
            [148, -8],
            [235, 165],
            [220, 330],
            [-102, 170],
            [-76, 22],
          ].map(([tx, tz], idx) => (
            <mesh
              key={`bastion-${idx}`}
              position={[tx, sampleTerrainHeight(tx, tz) + 2.2, tz]}
              castShadow
              receiveShadow
              material={mat(kit.limestoneDark, 'C')}
            >
              <boxGeometry args={[5.2, 6.2, 5.2]} />
            </mesh>
          ))}

          {/* East Gate flanking towers (clear 12 m wide Roman roadway between them) */}
          <group onClick={select('east-gate')}>
            <mesh
              position={[205, sampleTerrainHeight(205, 24.7) + 2.8, 24.7]}
              castShadow
              receiveShadow
              material={mat(kit.limestoneWall, 'C')}
            >
              <boxGeometry args={[5.4, 7.2, 5.4]} />
            </mesh>
            <mesh
              position={[205, sampleTerrainHeight(205, 43.3) + 2.8, 43.3]}
              castShadow
              receiveShadow
              material={mat(kit.limestoneWall, 'C')}
            >
              <boxGeometry args={[5.4, 7.2, 5.4]} />
            </mesh>
          </group>
        </group>
      )}

      {/* Western Harbour: 55 m early-phase breakwater (E11), quay, bollards & analogical boats (NO Byzantine tower!) */}
      <group name="feature-harbour-west" onClick={select('harbour-west')}>
        <mesh position={[-52, 0.5, 560]} rotation={[0, -0.1, 0]} castShadow receiveShadow material={mat(kit.quayStone, 'B')}>
          <boxGeometry args={[55, 2.4, 6.4]} />
        </mesh>
        <mesh position={[-126, 1.35, 140]} receiveShadow material={mat(kit.quayStone, 'C')}>
          <boxGeometry args={[12, 2.8, 66]} />
        </mesh>
        {/* Stone mooring bollards along quay */}
        {isRoman &&
          [-24, -12, 0, 12, 24].map((dz) => (
            <mesh key={`bol-${dz}`} position={[-131, 2.95, 140 + dz]} material={kit.limestoneDark}>
              <cylinderGeometry args={[0.25, 0.3, 0.7, 8]} />
            </mesh>
          ))}
        {/* Modest Roman coastal merchant vessels (D - analogical, hidden in Strict & Evidence modes) */}
        {showD &&
          [
            { x: -158, z: 195, rot: 0.35 },
            { x: -172, z: 265, rot: -0.2 },
          ].map((b, i) => (
            <group key={`boat-${i}`} position={[b.x, 0.35, b.z]} rotation={[0, b.rot, 0]}>
              <mesh castShadow material={kit.timberDark}>
                <boxGeometry args={[4.2, 1.1, 11.5]} />
              </mesh>
              <mesh position={[0, 3.2, 0]} material={kit.timberDark}>
                <cylinderGeometry args={[0.12, 0.16, 6.2, 8]} />
              </mesh>
              <mesh position={[0, 3.8, 0.4]} rotation={[0, Math.PI / 2, 0]} material={kit.linenCanopy}>
                <boxGeometry args={[0.1, 2.8, 4.4]} />
              </mesh>
            </group>
          ))}
      </group>

      {/* Eastern Harbour: natural anchorage landing apron (no fabricated breakwaters per E11) */}
      <group name="feature-harbour-east" onClick={select('harbour-east')}>
        <mesh position={[252, 1.2, 60]} receiveShadow material={mat(kit.quayStone, 'C')}>
          <boxGeometry args={[11, 2.4, 52]} />
        </mesh>
      </group>

      {/* Mainland Roman Mausoleum (~40 × 48 m court + ~10 × 7 m funerary temple podium, conditional 2nd c. CE) */}
      {isRoman && (
        <group name="feature-mausoleum" position={[-60, 2.4, -180]} onClick={select('mausoleum-fish-market')}>
          <mesh position={[0, 0.05, 0]} receiveShadow material={mat(kit.stoneRoad, 'C')}>
            <boxGeometry args={[40, 0.8, 48]} />
          </mesh>
          {/* Low court enclosure wall */}
          <mesh position={[0, 1.1, -23.6]} material={mat(kit.limestoneDark, 'C')}>
            <boxGeometry args={[40, 1.8, 0.8]} />
          </mesh>
          <mesh position={[-19.6, 1.1, 0.4]} material={mat(kit.limestoneDark, 'C')}>
            <boxGeometry args={[0.8, 1.8, 46.4]} />
          </mesh>
          <mesh position={[19.6, 1.1, 0.4]} material={mat(kit.limestoneDark, 'C')}>
            <boxGeometry args={[0.8, 1.8, 46.4]} />
          </mesh>
          {/* Funerary temple-form tomb podium (NOT a fish market!) */}
          <mesh position={[0, 2.2, 0]} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')}>
            <boxGeometry args={[10, 4.4, 7]} />
          </mesh>
          {[-3.2, -1.1, 1.1, 3.2].map((cx, i) => (
            <mesh key={`mt-${i}`} position={[cx, 5.4, 2.6]} castShadow material={mat(kit.agoraMarbleColumn, 'C')}>
              <cylinderGeometry args={[0.24, 0.28, 2.4, 12]} />
            </mesh>
          ))}
          <mesh position={[0, 7.2, 0]} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')}>
            <coneGeometry args={[7.4, 2.2, 4]} />
          </mesh>
        </group>
      )}

      {/* Observed Northern Aqueduct Fragment (unextended per E15) */}
      {isRoman && (
        <group name="feature-aqueduct" onClick={select('aqueduct-north')}>
          {[0, 1, 2, 3, 4].map((i) => {
            const az = -230 - i * 9;
            return (
              <mesh
                key={`aq-${i}`}
                position={[-40, sampleTerrainHeight(-40, az) + 4.1, az]}
                castShadow
                receiveShadow
                material={mat(kit.limestoneWall, 'C')}
              >
                <boxGeometry args={[1.6, 8.8, 2.4]} />
              </mesh>
            );
          })}
          <mesh
            position={[-40, sampleTerrainHeight(-40, -248) + 8.5, -248]}
            castShadow
            material={mat(kit.limestoneWall, 'C')}
          >
            <boxGeometry args={[1.9, 1.5, 42]} />
          </mesh>
        </group>
      )}
    </group>
  );
}
