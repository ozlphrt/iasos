import { useMemo } from 'react';
import * as THREE from 'three';
import { Line } from '@react-three/drei';
import {
  BOULEUTERION_METRICS,
  getBouleuterionMeasurementEndpoints,
  getBouleuterionWallSpecs,
} from './bouleuterionGeometry.ts';
import type { MaterialKit } from './proceduralMaterials.ts';
import { pickConfidenceMaterial } from './proceduralMaterials.ts';
import type { Confidence } from '../data/schemas.ts';

interface BouleuterionProps {
  kit: MaterialKit;
  isRoman: boolean;
  isStrict: boolean;
  evidenceOverlay: 'off' | 'confidence' | 'strict';
  showDevOverlay: boolean;
  onSelect: () => void;
}

/**
 * M3 Art-Quality Iasos Bouleuterion anchored to E02 Table 1 / Fig. 4:
 *   - k = 25.644 m facade baseline (laser 25.662 m)
 *   - a = 1.614 m walkable doorway opening (swung-open paneled cedar doors + bronze studs)
 *   - c = 1.516 m NE facade wall niche
 *   - e = 2.798 m straight horseshoe orchestra curb
 *   - j = 11.051 m NW corner-to-jamb facade span
 *   - f = 0.295 m radial klimax step treads
 *   - Lion's-paw seat-end blocks referenced in E10 p. 2
 *   - Separate C upper walls & D timber-truss terracotta roof (hidden in Strict & Evidence modes)
 */
export function BouleuterionComplex({
  kit,
  isRoman,
  isStrict,
  evidenceOverlay,
  showDevOverlay,
  onSelect,
}: BouleuterionProps) {
  const mat = (normal: THREE.Material, conf: Confidence) =>
    evidenceOverlay === 'confidence' ? pickConfidenceMaterial(kit, conf) : normal;

  const m = BOULEUTERION_METRICS;
  const walls = useMemo(() => getBouleuterionWallSpecs(), []);
  const measurePairs = useMemo(() => getBouleuterionMeasurementEndpoints(), []);
  const showD = !isStrict && isRoman;

  const caveaTiers = useMemo(() => {
    const out: Array<{ radius: number; y: number }> = [];
    for (let i = 0; i < m.caveaTiers; i++) {
      out.push({
        radius: m.caveaRadiusInner + i * 0.72,
        y: m.baseY + 0.35 + i * 0.42,
      });
    }
    return out;
  }, [m]);

  // Timber king-post roof trusses running across interior width
  const trussZs = useMemo(() => [31.5, 34.8, 38.1, 41.4, 44.2], []);

  return (
    <group name="feature-bouleuterion" onClick={(e) => { e.stopPropagation(); onSelect(); }}>
      {/* Interior paved marble floor slab (exact width k = 25.644 m) */}
      <mesh
        position={[0, m.baseY - 0.12, (m.facadeZ + m.backZ) / 2]}
        receiveShadow
        material={mat(kit.agoraMarblePaving, 'A')}
      >
        <boxGeometry args={[m.facadeWidthK, 0.24, m.backZ - m.facadeZ]} />
      </mesh>

      {/* Straight horseshoe orchestra curb marker e = 2.798 m (A) */}
      <mesh
        position={[0, m.baseY + 0.03, m.orchestraZ]}
        receiveShadow
        material={mat(kit.polychromeAccentMarble, 'A')}
      >
        <boxGeometry args={[m.orchestraFlatSpanE, 0.06, 0.48]} />
      </mesh>

      {/* Low proskenion / speaker's bema ledge (B) */}
      <mesh
        position={[0, m.baseY + 0.32, m.orchestraZ - 2.3]}
        castShadow
        receiveShadow
        material={mat(kit.limestoneTrim, 'B')}
      >
        <boxGeometry args={[7.2, 0.64, 1.1]} />
      </mesh>

      {/* Surviving lower walls (A - exact E02 k & doorway a = 1.614 m) */}
      {walls.map((w) => (
        <mesh
          key={`low-${w.id}`}
          position={[w.cx, m.baseY + w.lowerHeight / 2, w.cz]}
          castShadow
          receiveShadow
          material={mat(kit.limestoneDark, 'A')}
        >
          <boxGeometry args={[w.sizeX, w.lowerHeight, w.sizeZ]} />
        </mesh>
      ))}

      {/* Framed NE facade niche c = 1.516 m (A/B) */}
      <mesh
        position={[m.nicheCenterX, m.baseY + 1.15, m.facadeZ - 0.41]}
        receiveShadow
        material={mat(kit.limestoneTrim, 'B')}
      >
        <boxGeometry args={[m.nicheWidthC + 0.26, 1.9, 0.08]} />
      </mesh>
      <mesh
        position={[m.nicheCenterX, m.baseY + 1.15, m.facadeZ - 0.44]}
        material={mat(kit.polychromeAccentMarble, 'C')}
      >
        <boxGeometry args={[m.nicheWidthC, 1.6, 0.05]} />
      </mesh>

      {/* Doorway 'a' beveled stone jambs, threshold slab & swung-open cedar doors */}
      <mesh
        position={[m.doorCenterX, m.baseY + 0.02, m.facadeZ]}
        receiveShadow
        material={mat(kit.limestoneTrim, 'A')}
      >
        <boxGeometry args={[m.doorWidthA + 0.3, 0.05, 1.05]} />
      </mesh>
      <mesh
        position={[m.doorCenterX - m.doorWidthA / 2 - 0.11, m.baseY + 1.25, m.facadeZ]}
        castShadow
        material={mat(kit.limestoneTrim, 'A')}
      >
        <boxGeometry args={[0.22, 2.5, 0.92]} />
      </mesh>
      <mesh
        position={[m.doorCenterX + m.doorWidthA / 2 + 0.11, m.baseY + 1.25, m.facadeZ]}
        castShadow
        material={mat(kit.limestoneTrim, 'A')}
      >
        <boxGeometry args={[0.22, 2.5, 0.92]} />
      </mesh>

      {/* Open paneled cedar double doors swung inside (walk-through clear) */}
      {isRoman && (
        <>
          <group position={[m.doorCenterX - m.doorWidthA / 2 + 0.04, m.baseY + 1.18, m.facadeZ + 0.42]} rotation={[0, -1.25, 0]}>
            <mesh position={[0.38, 0, 0]} castShadow material={kit.timberDark}>
              <boxGeometry args={[0.76, 2.34, 0.08]} />
            </mesh>
            <mesh position={[0.62, 0.1, 0.05]} material={kit.bronzeHardware}>
              <sphereGeometry args={[0.045, 8, 8]} />
            </mesh>
          </group>
          <group position={[m.doorCenterX + m.doorWidthA / 2 - 0.04, m.baseY + 1.18, m.facadeZ + 0.42]} rotation={[0, 1.25, 0]}>
            <mesh position={[-0.38, 0, 0]} castShadow material={kit.timberDark}>
              <boxGeometry args={[0.76, 2.34, 0.08]} />
            </mesh>
            <mesh position={[-0.62, 0.1, 0.05]} material={kit.bronzeHardware}>
              <sphereGeometry args={[0.045, 8, 8]} />
            </mesh>
          </group>
        </>
      )}

      {/* Reconstructed upper walls (C - hidden in Evidence Mode) */}
      {isRoman && (
        <>
          {walls.map((w) => (
            <mesh
              key={`up-${w.id}`}
              position={[w.cx, m.baseY + w.lowerHeight + w.upperHeight / 2, w.cz]}
              castShadow
              receiveShadow
              material={mat(kit.limestoneWall, 'C')}
            >
              <boxGeometry args={[w.sizeX, w.upperHeight, w.sizeZ]} />
            </mesh>
          ))}

          {/* Molded lintel & upper wall over doorway 'a' */}
          <mesh
            position={[m.doorCenterX, m.baseY + 2.52, m.facadeZ]}
            castShadow
            material={mat(kit.limestoneTrim, 'C')}
          >
            <boxGeometry args={[m.doorWidthA + 0.68, 0.34, 0.98]} />
          </mesh>
          <mesh
            position={[m.doorCenterX, m.baseY + 4.82, m.facadeZ]}
            castShadow
            material={mat(kit.limestoneWall, 'C')}
          >
            <boxGeometry args={[m.doorWidthA + 0.28, 4.28, 0.8]} />
          </mesh>

          {/* Subtle exterior string-course cornice wrapping the facade */}
          <mesh
            position={[0, m.baseY + m.lowerWallHeight + m.upperWallHeight, m.facadeZ]}
            castShadow
            material={mat(kit.limestoneTrim, 'C')}
          >
            <boxGeometry args={[m.facadeWidthK + 0.7, 0.32, 1.15]} />
          </mesh>

          {/* Gentle warm interior ambient bounce light so seating reads clearly */}
          <pointLight
            position={[0, m.baseY + 5.8, 35.5]}
            color="#ffe8c4"
            intensity={8}
            distance={24}
            decay={2}
          />
        </>
      )}

      {/* Curved ~3/4 Horseshoe Cavea Seating Tiers (B) */}
      {caveaTiers.map((tier, idx) => (
        <mesh
          key={`boul-tier-${idx}`}
          position={[0, tier.y, m.caveaCenterZ]}
          rotation={[0, Math.PI, 0]}
          castShadow
          receiveShadow
          material={mat(kit.theatreStone, 'B')}
        >
          <cylinderGeometry
            args={[
              tier.radius + 0.68,
              tier.radius + 0.68,
              0.42,
              28,
              1,
              false,
              -Math.PI * 0.65,
              Math.PI * 1.3,
            ]}
          />
        </mesh>
      ))}

      {/* Lion's-paw seat-end cheek blocks flanking cavea (E10 p. 2) */}
      {[-3.25, 3.25].map((sx, idx) => (
        <mesh
          key={`paw-${idx}`}
          position={[sx, m.baseY + 0.55, m.caveaCenterZ - 1.5]}
          castShadow
          receiveShadow
          material={mat(kit.limestoneTrim, 'B')}
        >
          <boxGeometry args={[0.42, 0.78, 1.05]} />
        </mesh>
      ))}

      {/* Conjectural Timber-Truss Terracotta Roof (D - hidden in Strict & Evidence modes) */}
      {showD && (
        <group name="bouleuterion-roof-d">
          {/* Pitched roof slopes */}
          <mesh
            position={[0, m.baseY + 7.45, 32.5]}
            rotation={[0.24, 0, 0]}
            castShadow
            receiveShadow
            material={mat(kit.terracottaRoof, 'D')}
          >
            <boxGeometry args={[26.5, 0.34, 10.6]} />
          </mesh>
          <mesh
            position={[0, m.baseY + 7.45, 42.0]}
            rotation={[-0.24, 0, 0]}
            castShadow
            receiveShadow
            material={mat(kit.terracottaRoof, 'D')}
          >
            <boxGeometry args={[26.5, 0.34, 10.6]} />
          </mesh>

          {/* Exposed ridge beam */}
          <mesh position={[0, m.baseY + 8.65, 37.25]} material={mat(kit.timberDark, 'D')}>
            <boxGeometry args={[26.6, 0.36, 0.4]} />
          </mesh>

          {/* Interior king-post trusses */}
          {trussZs.map((tz) => (
            <group key={`truss-${tz}`} position={[0, m.baseY + 6.75, tz]}>
              <mesh material={mat(kit.timberDark, 'D')}>
                <boxGeometry args={[24.4, 0.28, 0.28]} />
              </mesh>
              <mesh position={[0, 0.9, 0]} material={mat(kit.timberDark, 'D')}>
                <boxGeometry args={[0.26, 1.8, 0.26]} />
              </mesh>
            </group>
          ))}
        </group>
      )}

      {/* Developer 3D E02 measurement overlay lines */}
      {showDevOverlay && (
        <group name="dev-e02-rulers">
          {measurePairs.map((pair) => (
            <Line
              key={`ruler-${pair.marker}`}
              points={[
                [pair.start.x, pair.start.y + 0.35, pair.start.z - 0.55],
                [pair.end.x, pair.end.y + 0.35, pair.end.z - 0.55],
              ]}
              color="#38bdf8"
              lineWidth={3}
            />
          ))}
        </group>
      )}
    </group>
  );
}
