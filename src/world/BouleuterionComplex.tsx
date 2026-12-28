import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { Line } from '@react-three/drei';
import {
  BOULEUTERION_METRICS,
  getBouleuterionMeasurementEndpoints,
  getBouleuterionWallSpecs,
} from './bouleuterionGeometry.ts';
import {
  createAtticBaseGeometry,
  createBeveledBoxGeometry,
  createBrazierCoalBedGeometry,
  createBronzeBrazierGeometry,
  createCaveaTierArcGeometry,
  createClassicalCapitalGeometry,
  createPedimentTriangleGeometry,
  createShedRoofGeometry,
} from './architecturalGeometries.ts';
import { RomanBrazier } from './RomanBrazier.tsx';
import { BeveledBox } from './BeveledBox.tsx';
import type { MaterialKit } from './proceduralMaterials.ts';
import { pickConfidenceMaterial } from './proceduralMaterials.ts';
import type { Confidence } from '../data/schemas.ts';
import { useIasosStore, type LightingPreset, type QualityPreset } from '../state/useIasosStore.ts';

interface BouleuterionProps {
  kit: MaterialKit;
  isRoman: boolean;
  isStrict: boolean;
  evidenceOverlay: 'off' | 'confidence' | 'strict';
  qualityPreset: QualityPreset;
  lightingPreset: LightingPreset;
  showDevOverlay: boolean;
  onSelect: () => void;
}

const CAVEA_CENTER_Z = 35.8;
const CAVEA_TIER_COUNT = 10;
const CAVEA_INNER_R = 2.6;
const CAVEA_STEP_W = 0.73;
const CAVEA_STEP_RISE = 0.42;
const THETA_START = -Math.PI * 0.56;
const THETA_LENGTH = Math.PI * 1.12;

/**
 * Rebuilt Open-Sky Horseshoe Bouleuterion (Council Hall, exact E02 Table 1 anchor):
 *   - True hollow-ring annular seating tiers via createCaveaTierArcGeometry (ZERO solid pie occlusion!)
 *   - Facing NORTH (-Z) toward the speaker's bema & E02 doorway 'a' (1.614 m), curving around SOUTH (+Z)
 *   - 10 recessed shadow-riser + overhanging travertine bench tiers, 3 radial klimax stairways,
 *     carved lion's-paw seat-end cheek blocks (E10 p. 2), and semicircular inner masonry drum wall
 *   - Open-sky perimeter gallery cornice & inward-sloping terracotta perimeter eaves (D) so the iconic
 *     gleaming marble horseshoe amphitheater is unmistakably visible from BOTH aerial & eye-level views!
 */
export function BouleuterionComplex({
  kit,
  isRoman,
  isStrict,
  evidenceOverlay,
  qualityPreset,
  lightingPreset,
  showDevOverlay,
  onSelect,
}: BouleuterionProps) {
  const reducedMotion = useIasosStore((s) => s.settings.reducedMotion);
  const glassMat = qualityPreset === 'high' ? kit.romanGlassTransmissive : kit.romanGlass;
  const mat = (normal: THREE.Material, conf: Confidence) =>
    evidenceOverlay === 'confidence' ? pickConfidenceMaterial(kit, conf) : normal;

  const m = BOULEUTERION_METRICS;
  const walls = useMemo(() => getBouleuterionWallSpecs(), []);
  const measurePairs = useMemo(() => getBouleuterionMeasurementEndpoints(), []);
  const showD = !isStrict && isRoman;

  // Build 10 true hollow-ring horseshoe marble seating tiers with inner diazoma break between tiers 5 & 6 (Source B)
  const tierGeos = useMemo(() => {
    const out: Array<{
      riser: THREE.BufferGeometry;
      tread: THREE.BufferGeometry;
      y: number;
      innerR: number;
      outerR: number;
    }> = [];
    for (let i = 0; i < CAVEA_TIER_COUNT; i++) {
      const diazomaGap = i >= 5 ? 0.55 : 0;
      const innerR = CAVEA_INNER_R + i * 0.68 + diazomaGap;
      const outerR = innerR + 0.68;
      out.push({
        riser: createCaveaTierArcGeometry(innerR + 0.08, outerR, 0.30, THETA_START, THETA_LENGTH, 52),
        tread: createCaveaTierArcGeometry(innerR, outerR + 0.04, 0.12, THETA_START, THETA_LENGTH, 52),
        y: m.baseY + 0.20 + i * CAVEA_STEP_RISE,
        innerR,
        outerR,
      });
    }
    return out;
  }, [m.baseY]);

  const innerDiazomaGeo = useMemo(
    () => createCaveaTierArcGeometry(CAVEA_INNER_R + 5 * 0.68, CAVEA_INNER_R + 5 * 0.68 + 0.55, 0.18, THETA_START, THETA_LENGTH, 52),
    []
  );

  // Curved inner auditorium masonry drum wall wrapping behind tier 10
  const outerDrumGeo = useMemo(
    () =>
      createCaveaTierArcGeometry(
        CAVEA_INNER_R + CAVEA_TIER_COUNT * CAVEA_STEP_W + 0.05,
        CAVEA_INNER_R + CAVEA_TIER_COUNT * CAVEA_STEP_W + 0.75,
        5.0,
        THETA_START,
        THETA_LENGTH,
        56
      ),
    []
  );

  // Refined open-sky perimeter terracotta eaves framing the sunlit amphitheater
  const eaveNSGeo = useMemo(() => createShedRoofGeometry(m.facadeWidthK + 1.2, 2.4, 0.62, 0.08), [m.facadeWidthK]);
  const eaveEWGeo = useMemo(() => createShedRoofGeometry(m.backZ - m.facadeZ - 4.56, 2.4, 0.62, 0.08), [m.backZ, m.facadeZ]);
  const nicheHoodGeo = useMemo(
    () => createPedimentTriangleGeometry(m.nicheWidthC + 0.72, 0.48, 0.34),
    [m.nicheWidthC]
  );
  const bemaBlockGeo = useMemo(() => createBeveledBoxGeometry(7.4, 0.64, 1.15, 0.04), []);
  const doorLintelGeo = useMemo(() => createBeveledBoxGeometry(m.doorWidthA + 0.9, 0.34, 1.18, 0.035), [m.doorWidthA]);
  const pilasterBaseGeo = useMemo(() => createBeveledBoxGeometry(0.84, 0.40, 0.36, 0.045), []);
  const pilasterShaftGeo = useMemo(() => createBeveledBoxGeometry(0.62, 4.35, 0.22, 0.04), []);
  const pilasterCapGeo = useMemo(() => createBeveledBoxGeometry(0.86, 0.32, 0.38, 0.045), []);
  const stringcourseGeo = useMemo(() => createBeveledBoxGeometry(m.facadeWidthK + 0.35, 0.22, 0.28, 0.035), [m.facadeWidthK]);
  const brazierGeo = useMemo(() => createBronzeBrazierGeometry(), []);
  const coalBedGeo = useMemo(() => createBrazierCoalBedGeometry(), []);
  const bemaAtticGeo = useMemo(() => createAtticBaseGeometry(), []);
  const bemaCapGeo = useMemo(() => createClassicalCapitalGeometry(), []);
  const bemaPedGeo = useMemo(() => createPedimentTriangleGeometry(2.65, 0.54, 0.44), []);

  useEffect(() => {
    return () => {
      tierGeos.forEach((t) => {
        t.riser.dispose();
        t.tread.dispose();
      });
      innerDiazomaGeo.dispose();
      outerDrumGeo.dispose();
      eaveNSGeo.dispose();
      eaveEWGeo.dispose();
      nicheHoodGeo.dispose();
      bemaBlockGeo.dispose();
      doorLintelGeo.dispose();
      pilasterBaseGeo.dispose();
      pilasterShaftGeo.dispose();
      pilasterCapGeo.dispose();
      stringcourseGeo.dispose();
      brazierGeo.dispose();
      coalBedGeo.dispose();
      bemaAtticGeo.dispose();
      bemaCapGeo.dispose();
      bemaPedGeo.dispose();
    };
  }, [tierGeos, innerDiazomaGeo, outerDrumGeo, eaveNSGeo, eaveEWGeo, nicheHoodGeo, bemaBlockGeo, doorLintelGeo, pilasterBaseGeo, pilasterShaftGeo, pilasterCapGeo, stringcourseGeo, brazierGeo, coalBedGeo, bemaAtticGeo, bemaCapGeo, bemaPedGeo]);

  // Moderate upper wall height (3.6 m) so daylight floods into the marble horseshoe seating
  const upperH = 3.6;
  const wallTopY = m.baseY + m.lowerWallHeight + upperH; // baseY + 5.15
  const midZ = (m.facadeZ + m.backZ) / 2;
  const klimaxAnglesDeg = [-32, 32]; // 2 radial stairways dividing 3 seating wedges (kerkides) per Source B (Parapetti)

  return (
    <group name="feature-bouleuterion" onClick={(e) => { e.stopPropagation(); onSelect(); }}>
      {/* Interior veined marble floor slab inset cleanly INSIDE perimeter walls */}
      <mesh position={[0, m.baseY - 0.04, midZ]} receiveShadow material={mat(kit.agoraMarblePaving, 'A')}>
        <boxGeometry args={[m.facadeWidthK - 1.4, 0.4, m.backZ - m.facadeZ - 1.4]} />
      </mesh>

      {/* Straight horseshoe orchestra curb marker e = 2.798 m (A — matte dressed pale limestone) */}
      <mesh position={[0, m.baseY + 0.21, m.orchestraZ]} receiveShadow material={mat(kit.dressedPaleStone, 'A')}>
        <BeveledBox args={[m.orchestraFlatSpanE, 0.1, 0.5]} />
      </mesh>

      {/* Weathered red-and-white marble orchestra inlay (documented in Source B Parapetti pp. 75–77) */}
      <mesh position={[0, m.baseY + 0.18, CAVEA_CENTER_Z]} receiveShadow material={mat(kit.polychromeAccentMarble, 'B')}>
        <cylinderGeometry args={[2.5, 2.5, 0.04, 56]} />
      </mesh>
      <mesh position={[0, m.baseY + 0.205, CAVEA_CENTER_Z]} receiveShadow material={mat(kit.dressedPaleStone, 'B')}>
        <cylinderGeometry args={[1.65, 1.65, 0.02, 48]} />
      </mesh>

      {/* #1 Beveled speaker's bema body (B — matte block-jointed pale dressed limestone) + #14 flanking emissive bronze braziers */}
      <mesh position={[0, m.baseY + 0.48, m.orchestraZ - 2.3]} geometry={bemaBlockGeo} castShadow receiveShadow material={mat(kit.dressedPaleStone, 'B')} />
      {isRoman &&
        [
          [-7.6, 4.80, 26.8],
          [-4.4, 4.80, 26.8],
          [-3.8, m.baseY + 0.18, 33.4],
          [3.8, m.baseY + 0.18, 33.4],
        ].map(([bx, by, bz], bi) => (
          <RomanBrazier
            key={`boul-br-${bi}`}
            position={[bx, by, bz]}
            kit={kit}
            brazierGeo={brazierGeo}
            coalBedGeo={coalBedGeo}
            withLight={lightingPreset === 'late_afternoon' && qualityPreset !== 'low' && bi === 2}
            lightIntensity={2.6}
            lightDistance={9}
            reducedMotion={reducedMotion}
          />
        ))}
      {showD && (
        <group name="bouleuterion-decree-stele" position={[-4.6, m.baseY + 0.18, 33.0]}>
          <mesh position={[0, 0.14, 0]} castShadow receiveShadow material={mat(kit.limestoneDark, 'D')}>
            <BeveledBox args={[0.88, 0.28, 0.56]} />
          </mesh>
          <mesh position={[0, 0.88, 0]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'D')}>
            <BeveledBox args={[0.62, 1.24, 0.22]} />
          </mesh>
        </group>
      )}
      <mesh position={[0, m.baseY + 0.82, m.orchestraZ - 2.3]} castShadow receiveShadow material={mat(kit.dressedPaleStone, 'B')}>
        <BeveledBox args={[7.7, 0.12, 1.32]} />
      </mesh>
      {/* Cohesive two-order Roman aedicula colonnade screen seated on rear of bema */}
      {isRoman && (
        <group name="bouleuterion-bema-aedicula" position={[0, m.baseY + 0.88, m.orchestraZ - 2.62]}>
          {/* Lower Order (confidence C) */}
          {[-2.8, -0.95, 0.95, 2.8].map((bx, bi) => (
            <group key={`bema-low-${bi}`} position={[bx, 0, 0]}>
              <mesh position={[0, 0.05, 0]} castShadow receiveShadow material={mat(kit.columnMarbleTrim, 'C')}>
                <BeveledBox args={[0.42, 0.10, 0.42]} />
              </mesh>
              <mesh position={[0, 0.10, 0]} geometry={bemaAtticGeo} scale={[0.42, 0.45, 0.42]} castShadow material={mat(kit.columnMarbleTrim, 'C')} />
              <mesh position={[0, 0.97, 0]} castShadow receiveShadow material={mat(kit.agoraMarbleColumn, 'C')}>
                <cylinderGeometry args={[0.13, 0.155, 1.50, 32]} />
              </mesh>
              <mesh position={[0, 1.72, 0]} geometry={bemaCapGeo} scale={[0.42, 0.48, 0.42]} castShadow material={mat(kit.columnMarbleTrim, 'C')} />
              <mesh position={[0, 1.88, 0]} castShadow receiveShadow material={mat(kit.columnMarbleTrim, 'C')}>
                <BeveledBox args={[0.40, 0.08, 0.40]} />
              </mesh>
            </group>
          ))}
          {/* Continuous Lower Entablature */}
          <mesh position={[0, 2.01, 0]} castShadow receiveShadow material={mat(kit.dressedPaleStone, 'C')}>
            <BeveledBox args={[6.35, 0.18, 0.42]} />
          </mesh>
          <mesh position={[0, 2.18, 0]} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')}>
            <BeveledBox args={[6.42, 0.16, 0.45]} />
          </mesh>
          <mesh position={[0, 2.31, 0]} castShadow receiveShadow material={mat(kit.dressedPaleStone, 'C')}>
            <BeveledBox args={[6.64, 0.10, 0.56]} />
          </mesh>

          {/* Upper Order (confidence D — hidden in Strict Evidence mode) */}
          {showD && (
            <>
              {[-2.8, -0.95, 0.95, 2.8].map((bx, bi) => (
                <group key={`bema-up-${bi}`} position={[bx, 0, 0]}>
                  <mesh position={[0, 2.40, 0]} castShadow receiveShadow material={mat(kit.columnMarbleTrim, 'D')}>
                    <BeveledBox args={[0.34, 0.08, 0.34]} />
                  </mesh>
                  <mesh position={[0, 2.44, 0]} geometry={bemaAtticGeo} scale={[0.34, 0.36, 0.34]} castShadow material={mat(kit.columnMarbleTrim, 'D')} />
                  <mesh position={[0, 3.15, 0]} castShadow receiveShadow material={mat(kit.agoraMarbleColumn, 'D')}>
                    <cylinderGeometry args={[0.105, 0.125, 1.24, 32]} />
                  </mesh>
                  <mesh position={[0, 3.77, 0]} geometry={bemaCapGeo} scale={[0.34, 0.40, 0.34]} castShadow material={mat(kit.columnMarbleTrim, 'D')} />
                  <mesh position={[0, 3.90, 0]} castShadow receiveShadow material={mat(kit.columnMarbleTrim, 'D')}>
                    <BeveledBox args={[0.34, 0.07, 0.34]} />
                  </mesh>
                </group>
              ))}
              {/* Continuous Upper Entablature & Central Triangular Pediment */}
              <mesh position={[0, 4.02, 0]} castShadow receiveShadow material={mat(kit.dressedPaleStone, 'D')}>
                <BeveledBox args={[6.38, 0.18, 0.40]} />
              </mesh>
              <mesh position={[0, 4.16, 0]} castShadow receiveShadow material={mat(kit.dressedPaleStone, 'D')}>
                <BeveledBox args={[6.62, 0.10, 0.52]} />
              </mesh>
              <mesh position={[0, 4.21, 0]} geometry={bemaPedGeo} castShadow receiveShadow material={mat(kit.dressedPaleStone, 'D')} />
            </>
          )}
        </group>
      )}

      {/* Surviving lower walls (A - exact E02 k & doorway a = 1.614 m; unified pale ashlar in 150 CE Natural mode) */}
      {walls.map((w) => (
        <mesh
          key={`low-${w.id}`}
          position={[w.cx, m.baseY + w.lowerHeight / 2, w.cz]}
          castShadow
          receiveShadow
          material={mat(isRoman ? kit.limestoneWall : kit.limestoneDark, 'A')}
        >
          <BeveledBox args={[w.sizeX, w.lowerHeight, w.sizeZ]} />
        </mesh>
      ))}

      {/* Sculpted NE facade niche c = 1.516 m */}
      <group position={[m.nicheCenterX, m.baseY + 1.25, m.facadeZ - 0.42]}>
        <mesh material={kit.darkRecess}>
          <boxGeometry args={[m.nicheWidthC, 1.68, 0.08]} />
        </mesh>
        <mesh position={[-(m.nicheWidthC / 2 + 0.12), 0, -0.06]} castShadow material={mat(kit.limestoneTrim, 'B')}>
          <BeveledBox args={[0.24, 1.88, 0.22]} />
        </mesh>
        <mesh position={[m.nicheWidthC / 2 + 0.12, 0, -0.06]} castShadow material={mat(kit.limestoneTrim, 'B')}>
          <BeveledBox args={[0.24, 1.88, 0.22]} />
        </mesh>
        <mesh position={[0, -0.92, -0.08]} castShadow material={mat(kit.limestoneTrim, 'B')}>
          <BeveledBox args={[m.nicheWidthC + 0.56, 0.18, 0.28]} />
        </mesh>
        <mesh position={[0, 0.94, -0.08]} geometry={nicheHoodGeo} castShadow material={mat(kit.limestoneTrim, 'C')} />
      </group>

      {/* Molded doorway 'a' (exact 1.614 m clear opening; jambs sit 2.5 cm proud inside wall cut faces — ZERO z-fighting!) */}
      <mesh position={[m.doorCenterX, m.baseY + 0.19, m.facadeZ]} receiveShadow material={mat(kit.dressedPaleStone, 'A')}>
        <BeveledBox args={[m.doorWidthA + 0.36, 0.06, 1.1]} />
      </mesh>
      <mesh position={[m.doorCenterX - m.doorWidthA / 2 - 0.115, m.baseY + 1.26, m.facadeZ]} castShadow material={mat(kit.dressedPaleStone, 'A')}>
        <BeveledBox args={[0.28, 2.52, 0.96]} />
      </mesh>
      <mesh position={[m.doorCenterX + m.doorWidthA / 2 + 0.115, m.baseY + 1.26, m.facadeZ]} castShadow material={mat(kit.dressedPaleStone, 'A')}>
        <BeveledBox args={[0.28, 2.52, 0.96]} />
      </mesh>

      {/* Swung-open paneled cedar doors with bronze ring pulls */}
      {isRoman && (
        <>
          <group position={[m.doorCenterX - m.doorWidthA / 2 + 0.04, m.baseY + 1.18, m.facadeZ + 0.42]} rotation={[0, -1.25, 0]}>
            <mesh position={[0.38, 0, 0]} castShadow material={kit.timberDark}>
              <BeveledBox args={[0.76, 2.34, 0.08]} bevel={0.016} />
            </mesh>
            <mesh position={[0.62, 0.05, 0.06]} material={kit.bronzeHardware}>
              <torusGeometry args={[0.06, 0.014, 12, 28]} />
            </mesh>
          </group>
          <group position={[m.doorCenterX + m.doorWidthA / 2 - 0.04, m.baseY + 1.18, m.facadeZ + 0.42]} rotation={[0, 1.25, 0]}>
            <mesh position={[-0.38, 0, 0]} castShadow material={kit.timberDark}>
              <BeveledBox args={[0.76, 2.34, 0.08]} bevel={0.016} />
            </mesh>
            <mesh position={[-0.62, 0.05, 0.06]} material={kit.bronzeHardware}>
              <torusGeometry args={[0.06, 0.014, 12, 28]} />
            </mesh>
          </group>
        </>
      )}

      {/* Reconstructed perimeter upper walls (C, moderate height so amphitheater gleams in daylight!) */}
      {isRoman && (
        <>
          {walls.map((w) => (
            <mesh
              key={`up-${w.id}`}
              position={[w.cx, m.baseY + w.lowerHeight + upperH / 2, w.cz]}
              castShadow
              receiveShadow
              material={mat(kit.limestoneWall, 'C')}
            >
              <BeveledBox args={[w.sizeX, upperH, w.sizeZ]} />
            </mesh>
          ))}

          {/* #1 Beveled doorway cornice lintel & console brackets */}
          <mesh position={[m.doorCenterX, m.baseY + 2.54, m.facadeZ]} geometry={doorLintelGeo} castShadow material={mat(kit.limestoneTrim, 'C')} />
          <mesh position={[m.doorCenterX - m.doorWidthA / 2 - 0.25, m.baseY + 2.26, m.facadeZ - 0.52]} castShadow material={mat(kit.limestoneTrim, 'C')}>
            <BeveledBox args={[0.18, 0.4, 0.24]} />
          </mesh>
          <mesh position={[m.doorCenterX + m.doorWidthA / 2 + 0.25, m.baseY + 2.26, m.facadeZ - 0.52]} castShadow material={mat(kit.limestoneTrim, 'C')}>
            <BeveledBox args={[0.18, 0.4, 0.24]} />
          </mesh>
          <mesh position={[m.doorCenterX, m.baseY + 3.935, m.facadeZ]} castShadow material={mat(kit.limestoneWall, 'C')}>
            <BeveledBox args={[m.doorWidthA - 0.02, 2.43, 0.74]} />
          </mesh>

          {/* Beveled dressed pale limestone stringcourse & pilasters */}
          <mesh position={[0, m.baseY + 2.85, m.facadeZ - 0.44]} geometry={stringcourseGeo} castShadow receiveShadow material={mat(kit.dressedPaleStone, 'C')} />
          {[-12.5, -3.5, 3.5, 12.5].map((px) => (
            <group key={`pil-${px}`} position={[px, m.baseY, m.facadeZ - 0.50]}>
              <mesh position={[0, 0.20, 0]} geometry={pilasterBaseGeo} castShadow material={mat(kit.dressedPaleStone, 'C')} />
              <mesh position={[0, 2.57, 0]} geometry={pilasterShaftGeo} castShadow receiveShadow material={mat(kit.dressedPaleStone, 'C')} />
              <mesh position={[0, 4.95, 0]} geometry={pilasterCapGeo} castShadow material={mat(kit.dressedPaleStone, 'C')} />
            </group>
          ))}

          {/* #11 Smart Roman blown-glass gallery windows + #13 alpha-masked bronze grilles */}
          {[32.0, 36.5, 41.0].map((wz) => (
            <group key={`win-${wz}`}>
              <mesh position={[-m.facadeWidthK / 2 - 0.02, m.baseY + 3.75, wz]} rotation={[0, Math.PI / 2, 0]} material={glassMat}>
                <planeGeometry args={[1.55, 1.35]} />
              </mesh>
              <mesh position={[-m.facadeWidthK / 2 - 0.07, m.baseY + 3.75, wz]} rotation={[0, Math.PI / 2, 0]} castShadow material={kit.bronzeGrille} customDepthMaterial={kit.bronzeGrilleDepthMat}>
                <planeGeometry args={[1.55, 1.35]} />
              </mesh>
              <mesh position={[m.facadeWidthK / 2 + 0.02, m.baseY + 3.75, wz]} rotation={[0, Math.PI / 2, 0]} material={glassMat}>
                <planeGeometry args={[1.55, 1.35]} />
              </mesh>
              <mesh position={[m.facadeWidthK / 2 + 0.07, m.baseY + 3.75, wz]} rotation={[0, Math.PI / 2, 0]} castShadow material={kit.bronzeGrille} customDepthMaterial={kit.bronzeGrilleDepthMat}>
                <planeGeometry args={[1.55, 1.35]} />
              </mesh>
            </group>
          ))}

          {/* Wrapping perimeter stone cornice cap seated cleanly ON TOP of walls (trimmed at corners — ZERO z-fighting!) */}
          <mesh position={[0, wallTopY + 0.16, m.facadeZ]} castShadow material={mat(kit.limestoneTrim, 'C')}>
            <BeveledBox args={[m.facadeWidthK + 0.9, 0.32, 1.25]} />
          </mesh>
          <mesh position={[0, wallTopY + 0.16, m.backZ - 0.4]} castShadow material={mat(kit.limestoneTrim, 'C')}>
            <BeveledBox args={[m.facadeWidthK + 0.9, 0.32, 1.25]} />
          </mesh>
          <mesh position={[-m.facadeWidthK / 2 + 0.4, wallTopY + 0.16, 37.05]} castShadow material={mat(kit.limestoneTrim, 'C')}>
            <BeveledBox args={[1.25, 0.32, m.backZ - m.facadeZ - 1.72]} />
          </mesh>
          <mesh position={[m.facadeWidthK / 2 - 0.4, wallTopY + 0.16, 37.05]} castShadow material={mat(kit.limestoneTrim, 'C')}>
            <BeveledBox args={[1.25, 0.32, m.backZ - m.facadeZ - 1.72]} />
          </mesh>
        </>
      )}

      {/* Iconic 10-tier hollow-ring horseshoe marble amphitheater (ZERO solid pie occlusion, faces NORTH!) */}
      <group name="bouleuterion-horseshoe-cavea" position={[0, 0, CAVEA_CENTER_Z]}>
        {tierGeos.map((t, idx) => (
          <group key={`boul-tier-${idx}`}>
            <mesh
              position={[0, t.y, 0]}
              geometry={t.riser}
              castShadow
              receiveShadow
              material={mat(kit.limestoneDark, 'B')}
            />
            <mesh
              position={[0, t.y + 0.30, 0]}
              geometry={t.tread}
              castShadow
              receiveShadow
              material={mat(kit.limestoneTrim, 'B')}
            />
          </group>
        ))}

        {/* Inner diazoma walkway between tier 5 and tier 6 (Source B Parapetti) */}
        <mesh
          position={[0, m.baseY + 0.20 + 5 * CAVEA_STEP_RISE, 0]}
          geometry={innerDiazomaGeo}
          receiveShadow
          material={mat(kit.stoneRoad, 'B')}
        />

        {/* 2 radial stepped stone klimax stairways dividing 3 seating wedges (kerkides) */}
        {klimaxAnglesDeg.map((deg) => {
          const rad = (deg * Math.PI) / 180;
          return (
            <group key={`boul-klimax-${deg}`} rotation={[0, rad, 0]}>
              {tierGeos.map((t, ti) => (
                <mesh
                  key={`bks-${deg}-${ti}`}
                  position={[0, t.y + 0.38, t.innerR + CAVEA_STEP_W * 0.5]}
                  castShadow
                  receiveShadow
                  material={mat(kit.limestoneDark, 'B')}
                >
                  <BeveledBox args={[0.78, 0.16, CAVEA_STEP_W + 0.08]} />
                </mesh>
              ))}
            </group>
          );
        })}

        {/* Semicircular curved inner auditorium masonry drum wall behind tier 10 */}
        <mesh
          position={[0, m.baseY + 0.16, 0]}
          geometry={outerDrumGeo}
          castShadow
          receiveShadow
          material={mat(kit.limestoneWall, 'B')}
        />
      </group>

      {/* Lion's-paw seat-end cheek blocks (E10 p. 2) framing inner front arms */}
      {[-2.85, 2.85].map((sx, idx) => (
        <mesh key={`paw-${idx}`} position={[sx, m.baseY + 0.58, CAVEA_CENTER_Z - 0.9]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'B')}>
          <BeveledBox args={[0.48, 0.78, 1.05]} />
        </mesh>
      ))}

      {/* Open-sky perimeter terracotta gallery eaves (D — frames sunlit marble cavea, never hides it!) */}
      {showD && (
        <group name="bouleuterion-perimeter-eaves-d">
          <mesh position={[0, wallTopY + 0.32, m.facadeZ + 0.85]} geometry={eaveNSGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'D')} />
          <mesh position={[0, wallTopY + 0.32, m.backZ - 1.15]} rotation={[0, Math.PI, 0]} geometry={eaveNSGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'D')} />
          <mesh position={[-m.facadeWidthK / 2 + 1.15, wallTopY + 0.32, 37.10]} rotation={[0, Math.PI / 2, 0]} geometry={eaveEWGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'D')} />
          <mesh position={[m.facadeWidthK / 2 - 1.15, wallTopY + 0.32, 37.10]} rotation={[0, -Math.PI / 2, 0]} geometry={eaveEWGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'D')} />

          {/* Corner acroteria finial plinths */}
          {[[-12.6, m.facadeZ], [12.6, m.facadeZ], [-12.6, m.backZ - 0.4], [12.6, m.backZ - 0.4]].map(([ax, az], i) => (
            <mesh key={`acr-${i}`} position={[ax, wallTopY + 0.52, az]} castShadow material={mat(kit.limestoneTrim, 'D')}>
              <BeveledBox args={[0.56, 0.62, 0.56]} />
            </mesh>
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
