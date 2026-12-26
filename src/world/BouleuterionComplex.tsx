import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { Line } from '@react-three/drei';
import {
  BOULEUTERION_METRICS,
  getBouleuterionMeasurementEndpoints,
  getBouleuterionWallSpecs,
} from './bouleuterionGeometry.ts';
import {
  createPedimentTriangleGeometry,
  createPitchedGableRoofGeometry,
} from './architecturalGeometries.ts';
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
 * Visual Overhaul Pass 1 — Sculpted Iasos Bouleuterion (exact E02 Table 1 anchor):
 *   - k = 25.644 m facade baseline, a = 1.614 m walkable doorway, c = 1.516 m NE niche,
 *     e = 2.798 m orchestra curb, j = 11.051 m NW span, f = 0.295 m klimax step
 *   - Molded doorway architrave jambs, console-bracket lintel & bronze-studded cedar doors
 *   - True classical triangular pediments & pitched gable terracotta roof (D — hidden in Strict/Evidence)
 *   - Pilastered niche hood, recessed clerestory windows, lion's-paw seat ends (E10)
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

  // Sculpted gable roof & triangular pediments (ridge running along X axis over 25.644 m width)
  const roofGeo = useMemo(
    () => createPitchedGableRoofGeometry(m.facadeWidthK + 0.5, m.backZ - m.facadeZ + 0.4, 3.1, 0.55),
    [m]
  );
  const pedimentGeo = useMemo(
    () => createPedimentTriangleGeometry(m.facadeWidthK - 0.08, 3.0, 0.72),
    [m]
  );
  const nicheHoodGeo = useMemo(
    () => createPedimentTriangleGeometry(m.nicheWidthC + 0.72, 0.48, 0.34),
    [m]
  );

  useEffect(() => {
    return () => {
      roofGeo.dispose();
      pedimentGeo.dispose();
      nicheHoodGeo.dispose();
    };
  }, [roofGeo, pedimentGeo, nicheHoodGeo]);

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

  const trussZs = useMemo(() => [31.5, 34.8, 38.1, 41.4, 44.2], []);
  const roofBaseY = m.baseY + m.lowerWallHeight + m.upperWallHeight + 0.14;
  const midZ = (m.facadeZ + m.backZ) / 2;

  return (
    <group name="feature-bouleuterion" onClick={(e) => { e.stopPropagation(); onSelect(); }}>
      {/* Interior veined marble floor slab inset cleanly INSIDE perimeter walls */}
      <mesh position={[0, m.baseY - 0.04, midZ]} receiveShadow material={mat(kit.agoraMarblePaving, 'A')}>
        <boxGeometry args={[m.facadeWidthK - 1.4, 0.4, m.backZ - m.facadeZ - 1.4]} />
      </mesh>

      {/* Straight horseshoe orchestra curb marker e = 2.798 m (A) */}
      <mesh position={[0, m.baseY + 0.21, m.orchestraZ]} receiveShadow material={mat(kit.polychromeAccentMarble, 'A')}>
        <boxGeometry args={[m.orchestraFlatSpanE, 0.1, 0.5]} />
      </mesh>

      {/* Pilastered marble speaker's bema ledge (B) */}
      <mesh position={[0, m.baseY + 0.48, m.orchestraZ - 2.3]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'B')}>
        <boxGeometry args={[7.4, 0.64, 1.15]} />
      </mesh>
      <mesh position={[0, m.baseY + 0.82, m.orchestraZ - 2.3]} castShadow receiveShadow material={mat(kit.polychromeAccentMarble, 'B')}>
        <boxGeometry args={[7.7, 0.12, 1.32]} />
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

      {/* Sculpted NE facade niche c = 1.516 m (recessed shadow + flanking pilasters + pediment hood) */}
      <group position={[m.nicheCenterX, m.baseY + 1.25, m.facadeZ - 0.42]}>
        <mesh material={kit.darkRecess}>
          <boxGeometry args={[m.nicheWidthC, 1.68, 0.08]} />
        </mesh>
        <mesh position={[-(m.nicheWidthC / 2 + 0.12), 0, -0.06]} castShadow material={mat(kit.limestoneTrim, 'B')}>
          <boxGeometry args={[0.24, 1.88, 0.22]} />
        </mesh>
        <mesh position={[m.nicheWidthC / 2 + 0.12, 0, -0.06]} castShadow material={mat(kit.limestoneTrim, 'B')}>
          <boxGeometry args={[0.24, 1.88, 0.22]} />
        </mesh>
        <mesh position={[0, -0.92, -0.08]} castShadow material={mat(kit.limestoneTrim, 'B')}>
          <boxGeometry args={[m.nicheWidthC + 0.56, 0.18, 0.28]} />
        </mesh>
        <mesh position={[0, 0.94, -0.08]} geometry={nicheHoodGeo} castShadow material={mat(kit.limestoneTrim, 'C')} />
      </group>

      {/* Molded doorway 'a' (exact 1.614 m clear opening) */}
      <mesh position={[m.doorCenterX, m.baseY + 0.19, m.facadeZ]} receiveShadow material={mat(kit.limestoneTrim, 'A')}>
        <boxGeometry args={[m.doorWidthA + 0.36, 0.06, 1.1]} />
      </mesh>
      <mesh position={[m.doorCenterX - m.doorWidthA / 2 - 0.14, m.baseY + 1.26, m.facadeZ]} castShadow material={mat(kit.limestoneTrim, 'A')}>
        <boxGeometry args={[0.28, 2.52, 0.96]} />
      </mesh>
      <mesh position={[m.doorCenterX + m.doorWidthA / 2 + 0.14, m.baseY + 1.26, m.facadeZ]} castShadow material={mat(kit.limestoneTrim, 'A')}>
        <boxGeometry args={[0.28, 2.52, 0.96]} />
      </mesh>

      {/* Swung-open paneled cedar doors with bronze ring pulls */}
      {isRoman && (
        <>
          <group position={[m.doorCenterX - m.doorWidthA / 2 + 0.04, m.baseY + 1.18, m.facadeZ + 0.42]} rotation={[0, -1.25, 0]}>
            <mesh position={[0.38, 0, 0]} castShadow material={kit.timberDark}>
              <boxGeometry args={[0.76, 2.34, 0.08]} />
            </mesh>
            <mesh position={[0.62, 0.05, 0.06]} material={kit.bronzeHardware}>
              <torusGeometry args={[0.06, 0.014, 8, 16]} />
            </mesh>
          </group>
          <group position={[m.doorCenterX + m.doorWidthA / 2 - 0.04, m.baseY + 1.18, m.facadeZ + 0.42]} rotation={[0, 1.25, 0]}>
            <mesh position={[-0.38, 0, 0]} castShadow material={kit.timberDark}>
              <boxGeometry args={[0.76, 2.34, 0.08]} />
            </mesh>
            <mesh position={[-0.62, 0.05, 0.06]} material={kit.bronzeHardware}>
              <torusGeometry args={[0.06, 0.014, 8, 16]} />
            </mesh>
          </group>
        </>
      )}

      {/* Reconstructed upper walls (C) + decorative facade pilasters + clerestory window recesses */}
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

          {/* Projecting doorway cornice lintel & console brackets */}
          <mesh position={[m.doorCenterX, m.baseY + 2.54, m.facadeZ]} castShadow material={mat(kit.limestoneTrim, 'C')}>
            <boxGeometry args={[m.doorWidthA + 0.9, 0.34, 1.18]} />
          </mesh>
          <mesh position={[m.doorCenterX - m.doorWidthA / 2 - 0.25, m.baseY + 2.26, m.facadeZ - 0.52]} castShadow material={mat(kit.limestoneTrim, 'C')}>
            <boxGeometry args={[0.18, 0.4, 0.24]} />
          </mesh>
          <mesh position={[m.doorCenterX + m.doorWidthA / 2 + 0.25, m.baseY + 2.26, m.facadeZ - 0.52]} castShadow material={mat(kit.limestoneTrim, 'C')}>
            <boxGeometry args={[0.18, 0.4, 0.24]} />
          </mesh>
          <mesh position={[m.doorCenterX, m.baseY + 4.82, m.facadeZ]} castShadow material={mat(kit.limestoneWall, 'C')}>
            <boxGeometry args={[m.doorWidthA, 4.28, 0.76]} />
          </mesh>

          {/* Facade corner & bay pilasters pushed cleanly proud of front wall face */}
          {[-12.5, -3.5, 3.5, 12.5].map((px) => (
            <mesh key={`pil-${px}`} position={[px, m.baseY + 3.45, m.facadeZ - 0.50]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')}>
              <boxGeometry args={[0.62, 6.9, 0.22]} />
            </mesh>
          ))}

          {/* Recessed clerestory window bays on upper side walls */}
          {[32.0, 36.5, 41.0].map((wz) => (
            <group key={`win-${wz}`}>
              <mesh position={[-m.facadeWidthK / 2 - 0.02, m.baseY + 5.2, wz]} material={kit.darkRecess}>
                <boxGeometry args={[0.08, 1.45, 1.55]} />
              </mesh>
              <mesh position={[m.facadeWidthK / 2 + 0.02, m.baseY + 5.2, wz]} material={kit.darkRecess}>
                <boxGeometry args={[0.08, 1.45, 1.55]} />
              </mesh>
            </group>
          ))}

          {/* Wrapping stone entablature cornice band seated cleanly ON TOP of walls (zero z-fighting) */}
          <mesh position={[0, roofBaseY + 0.04, m.facadeZ]} castShadow material={mat(kit.limestoneTrim, 'C')}>
            <boxGeometry args={[m.facadeWidthK + 0.9, 0.36, 1.25]} />
          </mesh>
          <mesh position={[0, roofBaseY + 0.04, m.backZ - 0.4]} castShadow material={mat(kit.limestoneTrim, 'C')}>
            <boxGeometry args={[m.facadeWidthK + 0.9, 0.36, 1.25]} />
          </mesh>

          {/* Warm interior indirect bounce light */}
          <pointLight position={[0, m.baseY + 5.8, 35.8]} color="#ffe6bf" intensity={11} distance={26} decay={2} />
        </>
      )}

      {/* Curved ~3/4 Horseshoe Cavea Seating Tiers (B) with overhanging seat nosing */}
      {caveaTiers.map((tier, idx) => (
        <group key={`boul-tier-${idx}`}>
          <mesh
            position={[0, tier.y + 0.16, m.caveaCenterZ]}
            rotation={[0, Math.PI, 0]}
            castShadow
            receiveShadow
            material={mat(kit.theatreStone, 'B')}
          >
            <cylinderGeometry
              args={[tier.radius + 0.68, tier.radius + 0.68, 0.38, 32, 1, false, -Math.PI * 0.65, Math.PI * 1.3]}
            />
          </mesh>
          <mesh
            position={[0, tier.y + 0.35, m.caveaCenterZ]}
            rotation={[0, Math.PI, 0]}
            receiveShadow
            material={mat(kit.limestoneTrim, 'B')}
          >
            <cylinderGeometry
              args={[tier.radius + 0.72, tier.radius + 0.72, 0.06, 32, 1, false, -Math.PI * 0.65, Math.PI * 1.3]}
            />
          </mesh>
        </group>
      ))}

      {/* Lion's-paw seat-end cheek blocks (E10 p. 2) */}
      {[-3.25, 3.25].map((sx, idx) => (
        <mesh key={`paw-${idx}`} position={[sx, m.baseY + 0.71, m.caveaCenterZ - 1.5]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'B')}>
          <boxGeometry args={[0.46, 0.82, 1.1]} />
        </mesh>
      ))}

      {/* True classical triangular pediments & pitched gable terracotta roof (D - hidden in Strict/Evidence) */}
      {showD && (
        <group name="bouleuterion-roof-d">
          <mesh position={[0, roofBaseY + 0.22, m.facadeZ + 0.04]} geometry={pedimentGeo} castShadow receiveShadow material={mat(kit.limestoneWall, 'D')} />
          <mesh position={[0, roofBaseY + 0.22, m.backZ - 0.42]} geometry={pedimentGeo} castShadow receiveShadow material={mat(kit.limestoneWall, 'D')} />
          <mesh position={[0, roofBaseY + 0.22, midZ]} geometry={roofGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'D')} />

          {/* Corner acroteria finial plinths */}
          {[-m.facadeWidthK / 2 - 0.1, m.facadeWidthK / 2 + 0.1].map((ax, i) => (
            <mesh key={`acr-${i}`} position={[ax, roofBaseY + 0.58, m.facadeZ]} castShadow material={mat(kit.limestoneTrim, 'D')}>
              <boxGeometry args={[0.52, 0.65, 0.52]} />
            </mesh>
          ))}

          {/* Interior king-post timber trusses */}
          {trussZs.map((tz) => (
            <group key={`truss-${tz}`} position={[0, roofBaseY - 0.2, tz]}>
              <mesh material={mat(kit.timberDark, 'D')}>
                <boxGeometry args={[24.4, 0.28, 0.28]} />
              </mesh>
              <mesh position={[0, 1.1, 0]} material={mat(kit.timberDark, 'D')}>
                <boxGeometry args={[0.26, 2.2, 0.26]} />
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
