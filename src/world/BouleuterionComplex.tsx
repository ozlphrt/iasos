import { buildCouncilSeating } from './theatreArchitecture.ts';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { Line } from '@react-three/drei';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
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
  createRadialArcTileCoursesGeometry,
  createShedRoofGeometry,
} from './architecturalGeometries.ts';
import { BeveledBox, mergeBeveledBoxes } from './BeveledBox.tsx';
import type { MaterialKit } from './proceduralMaterials.ts';
import { pickConfidenceMaterial } from './proceduralMaterials.ts';
import type { Confidence } from '../data/schemas.ts';
import { type LightingPreset, type QualityPreset } from '../state/useIasosStore.ts';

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

const CAVEA_CENTER_Z = BOULEUTERION_METRICS.caveaCenterZ;
const CAVEA_OUTER_R = BOULEUTERION_METRICS.caveaRadiusOuter;
const THETA_START = -BOULEUTERION_METRICS.halfSpan;
const THETA_LENGTH = 2 * BOULEUTERION_METRICS.halfSpan;

/**
 * Rebuilt Open-Sky Horseshoe Bouleuterion (Council Hall, exact E02 Table 1 anchor):
 *   - Ten rows of individual profiled seat blocks facing the speaker's bema to the north,
 *     two radial stairways, a central cross aisle,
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
  lightingPreset: _lightingPreset,
  showDevOverlay,
  onSelect,
}: BouleuterionProps) {
  const glassMat = qualityPreset === 'high' ? kit.romanGlassTransmissive : kit.romanGlass;
  const mat = (normal: THREE.Material, conf: Confidence) =>
    evidenceOverlay === 'confidence' ? pickConfidenceMaterial(kit, conf) : normal;

  const m = BOULEUTERION_METRICS;
  const walls = useMemo(() => getBouleuterionWallSpecs(), []);
  const measurePairs = useMemo(() => getBouleuterionMeasurementEndpoints(), []);
  const showD = !isStrict && isRoman;

  const seating = useMemo(() => buildCouncilSeating(), []);
  const walkwayR = m.caveaRadiusInner + m.walkwayAfter * m.rowRun;

  const innerDiazomaGeo = useMemo(
    () => createCaveaTierArcGeometry(walkwayR, walkwayR + m.walkwayWidth, 0.18, THETA_START, THETA_LENGTH, 52),
    [walkwayR, m.walkwayWidth]
  );

  // Curved inner auditorium masonry drum wall wrapping behind tier 10
  const outerDrumGeo = useMemo(
    () =>
      createCaveaTierArcGeometry(
        CAVEA_OUTER_R + 0.09,
        CAVEA_OUTER_R + 0.75,
        5.0,
        THETA_START,
        THETA_LENGTH,
        56
      ),
    []
  );

  // Solid stepped masonry substructure sealing the under-seat & under-diazoma cavity (1 draw call)
  const caveaSubstructureGeo = useMemo(() => {
    const parts: THREE.BufferGeometry[] = [];
    const subThetaStart = THETA_START + 0.004;
    const subThetaLen = THETA_LENGTH - 0.008;
    for (let row = 0; row < m.caveaTiers; row++) {
      const r0 = m.caveaRadiusInner + row * m.rowRun + (row >= m.walkwayAfter ? m.walkwayWidth : 0);
      const rInner = row === 0 ? r0 + 0.02 : r0 + 0.015;
      const rOuter = row === m.caveaTiers - 1 ? CAVEA_OUTER_R + 0.14 : r0 + m.rowRun + 0.03;
      const h = row === 0 ? 0.06 : 0.04 + row * m.rowRise + 0.02;
      parts.push(createCaveaTierArcGeometry(rInner, rOuter, h, subThetaStart, subThetaLen, 52));
    }
    const diazomaH = 0.04 + m.walkwayAfter * m.rowRise - 0.16;
    parts.push(
      createCaveaTierArcGeometry(
        walkwayR + 0.015,
        walkwayR + m.walkwayWidth + 0.03,
        diazomaH,
        subThetaStart,
        subThetaLen,
        52
      )
    );
    const merged = mergeGeometries(parts, false);
    for (const p of parts) p.dispose();
    if (merged) {
      merged.computeBoundingBox();
      merged.computeBoundingSphere();
    }
    return merged;
  }, [m.caveaTiers, m.caveaRadiusInner, m.rowRun, m.rowRise, m.walkwayAfter, m.walkwayWidth, walkwayR]);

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
  const geoDetail: 'balanced' | 'high' = qualityPreset === 'high' ? 'high' : 'balanced';
  const bemaAtticGeo = useMemo(() => createAtticBaseGeometry(geoDetail), [geoDetail]);
  const bemaCapGeo = useMemo(() => createClassicalCapitalGeometry(geoDetail), [geoDetail]);
  const bemaPedGeo = useMemo(() => createPedimentTriangleGeometry(2.65, 0.54, 0.44), []);

  useEffect(() => {
    return () => {
      bemaAtticGeo.dispose();
      bemaCapGeo.dispose();
    };
  }, [bemaAtticGeo, bemaCapGeo]);

  // Moderate upper wall height (3.6 m) so daylight floods into the marble horseshoe seating
  const upperH = 3.6;
  const wallTopY = m.baseY + m.lowerWallHeight + upperH; // baseY + 5.15
  const midZ = (m.facadeZ + m.backZ) / 2;

  // Batched static masonry geometries (reduces ~36 BeveledBox draws -> ~6 draws while keeping confidence materials exact)
  const lowerWallsGeo = useMemo(
    () =>
      mergeBeveledBoxes(
        walls.map((w) => ({
          pos: [w.cx, m.baseY + w.lowerHeight / 2, w.cz] as [number, number, number],
          size: [w.sizeX, w.lowerHeight, w.sizeZ] as [number, number, number],
        }))
      ),
    [walls, m.baseY]
  );
  // R10: Segment upper E/W side walls cleanly around the 6 gallery windows (z = 32.0, 36.5, 41.0; w = 1.55, y = baseY+3.07..4.43)
  const upperWallsGeo = useMemo(() => {
    const boxes: Array<{ pos: [number, number, number]; size: [number, number, number] }> = [];
    const winZs = [32.0, 36.5, 41.0];
    const winHW = 0.775;
    const winY0 = m.baseY + 3.075;
    const winY1 = m.baseY + 4.425;
    const wallY0 = m.baseY + m.lowerWallHeight;
    const wallY1 = wallY0 + upperH;
    for (const w of walls) {
      if (w.id === 'boul-west-wall' || w.id === 'boul-east-wall') {
        const zMin = w.cz - w.sizeZ * 0.5;
        const zMax = w.cz + w.sizeZ * 0.5;
        // Solid wall below windows & above windows
        boxes.push({ pos: [w.cx, (wallY0 + winY0) * 0.5, w.cz], size: [w.sizeX, winY0 - wallY0, w.sizeZ] });
        boxes.push({ pos: [w.cx, (winY1 + wallY1) * 0.5, w.cz], size: [w.sizeX, wallY1 - winY1, w.sizeZ] });
        // Vertical masonry piers between window openings
        let cur = zMin;
        for (const wz of winZs) {
          const pEnd = wz - winHW;
          if (pEnd > cur + 0.05) {
            boxes.push({ pos: [w.cx, (winY0 + winY1) * 0.5, (cur + pEnd) * 0.5], size: [w.sizeX, winY1 - winY0, pEnd - cur] });
          }
          cur = wz + winHW;
        }
        if (zMax > cur + 0.05) {
          boxes.push({ pos: [w.cx, (winY0 + winY1) * 0.5, (cur + zMax) * 0.5], size: [w.sizeX, winY1 - winY0, zMax - cur] });
        }
      } else {
        boxes.push({ pos: [w.cx, m.baseY + w.lowerHeight + upperH / 2, w.cz], size: [w.sizeX, upperH, w.sizeZ] });
      }
    }
    boxes.push({ pos: [m.doorCenterX, m.baseY + 3.935, m.facadeZ], size: [m.doorWidthA - 0.02, 2.43, 0.74] });
    return mergeBeveledBoxes(boxes);
  }, [walls, m.baseY, m.lowerWallHeight, m.doorCenterX, m.doorWidthA, m.facadeZ, upperH]);
  const upperCorniceTrimGeo = useMemo(
    () =>
      mergeBeveledBoxes([
        { pos: [m.doorCenterX - m.doorWidthA / 2 - 0.25, m.baseY + 2.26, m.facadeZ - 0.52], size: [0.18, 0.4, 0.24] },
        { pos: [m.doorCenterX + m.doorWidthA / 2 + 0.25, m.baseY + 2.26, m.facadeZ - 0.52], size: [0.18, 0.4, 0.24] },
        { pos: [0, wallTopY + 0.16, m.facadeZ], size: [m.facadeWidthK + 0.9, 0.32, 1.25] },
        { pos: [0, wallTopY + 0.16, m.backZ - 0.4], size: [m.facadeWidthK + 0.9, 0.32, 1.25] },
        { pos: [-m.facadeWidthK / 2 + 0.4, wallTopY + 0.16, 37.05], size: [1.25, 0.32, m.backZ - m.facadeZ - 1.72] },
        { pos: [m.facadeWidthK / 2 - 0.4, wallTopY + 0.16, 37.05], size: [1.25, 0.32, m.backZ - m.facadeZ - 1.72] },
      ]),
    [m.doorCenterX, m.doorWidthA, m.baseY, m.facadeZ, m.backZ, m.facadeWidthK, wallTopY]
  );
  const bemaStairsGeo = useMemo(
    () =>
      mergeBeveledBoxes(
        [-1, 1].flatMap((side) =>
          [0, 1, 2].map((si) => {
            const sx = side * (4.12 + (2 - si) * 0.34);
            const sh = 0.22 + si * 0.21;
            return {
              pos: [sx, m.baseY + 0.18 + sh * 0.5, m.orchestraZ - 2.3] as [number, number, number],
              size: [0.36, sh, 1.18] as [number, number, number],
              bevel: 0.025,
            };
          })
        )
      ),
    [m.baseY, m.orchestraZ]
  );
  const nicheTrimGeo = useMemo(
    () =>
      mergeBeveledBoxes([
        { pos: [-(m.nicheWidthC / 2 + 0.12), 0, -0.06], size: [0.24, 1.88, 0.22] },
        { pos: [m.nicheWidthC / 2 + 0.12, 0, -0.06], size: [0.24, 1.88, 0.22] },
        { pos: [0, -0.92, -0.08], size: [m.nicheWidthC + 0.56, 0.18, 0.28] },
      ]),
    [m.nicheWidthC]
  );
  const acroteriaGeo = useMemo(
    () =>
      mergeBeveledBoxes([
        { pos: [-12.6, wallTopY + 0.52, m.facadeZ], size: [0.56, 0.62, 0.56] },
        { pos: [12.6, wallTopY + 0.52, m.facadeZ], size: [0.56, 0.62, 0.56] },
        { pos: [-12.6, wallTopY + 0.52, m.backZ - 0.4], size: [0.56, 0.62, 0.56] },
        { pos: [12.6, wallTopY + 0.52, m.backZ - 0.4], size: [0.56, 0.62, 0.56] },
      ]),
    [wallTopY, m.facadeZ, m.backZ]
  );

  const orchRedRingGeo = useMemo(
    () =>
      createRadialArcTileCoursesGeometry({
        courses: [
          { innerR: 1.66, outerR: 2.07, count: 18, angleOffset: 0 },
          { innerR: 2.085, outerR: 2.5, count: 22, angleOffset: Math.PI / 22 },
        ],
        height: 0.036,
        gap: 0.014,
        arcSubdivs: 4,
      }),
    []
  );
  const orchInnerStageGeo = useMemo(
    () =>
      createRadialArcTileCoursesGeometry({
        centerDiscR: 0.42,
        courses: [
          { innerR: 0.435, outerR: 0.84, count: 10, angleOffset: 0 },
          { innerR: 0.855, outerR: 1.25, count: 14, angleOffset: Math.PI / 14 },
          { innerR: 1.265, outerR: 1.65, count: 18, angleOffset: 0 },
        ],
        height: 0.028,
        gap: 0.014,
        arcSubdivs: 4,
      }),
    []
  );

  useEffect(() => {
    return () => {
      seating.dispose();
      innerDiazomaGeo.dispose();
      outerDrumGeo.dispose();
      caveaSubstructureGeo?.dispose();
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
      bemaPedGeo.dispose();
      lowerWallsGeo?.dispose();
      upperWallsGeo?.dispose();
      upperCorniceTrimGeo?.dispose();
      bemaStairsGeo?.dispose();
      nicheTrimGeo?.dispose();
      acroteriaGeo?.dispose();
      orchRedRingGeo.dispose();
      orchInnerStageGeo.dispose();
    };
  }, [seating, innerDiazomaGeo, outerDrumGeo, caveaSubstructureGeo, eaveNSGeo, eaveEWGeo, nicheHoodGeo, bemaBlockGeo, doorLintelGeo, pilasterBaseGeo, pilasterShaftGeo, pilasterCapGeo, stringcourseGeo, brazierGeo, coalBedGeo, bemaPedGeo, lowerWallsGeo, upperWallsGeo, upperCorniceTrimGeo, bemaStairsGeo, nicheTrimGeo, acroteriaGeo, orchRedRingGeo, orchInnerStageGeo]);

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

      {/* Weathered red-and-white marble orchestra inlay cut as staggered concentric curved arcs (Source B Parapetti pp. 75–77) */}
      <mesh position={[0, m.baseY + 0.172, CAVEA_CENTER_Z]} receiveShadow material={mat(kit.limestoneDark, 'B')}>
        <cylinderGeometry args={[2.51, 2.51, 0.024, 56]} />
      </mesh>
      <mesh position={[0, m.baseY + 0.174, CAVEA_CENTER_Z]} geometry={orchRedRingGeo} receiveShadow material={mat(kit.polychromeArcMarble, 'B')} />
      <mesh position={[0, m.baseY + 0.194, CAVEA_CENTER_Z]} geometry={orchInnerStageGeo} receiveShadow material={mat(kit.agoraArcMarble, 'B')} />

      {/* #1 Beveled speaker's bema body (B — matte block-jointed pale dressed limestone); 6 civic braziers rendered via BatchedCivicBraziers */}
      <mesh position={[0, m.baseY + 0.48, m.orchestraZ - 2.3]} geometry={bemaBlockGeo} castShadow receiveShadow material={mat(kit.dressedPaleStone, 'B')} />
      {showD && (
        <group name="bouleuterion-decree-stele" position={[-4.6, m.baseY + 0.18, 33.0]}>
          <mesh position={[0, 0.14, 0]} castShadow receiveShadow material={mat(kit.limestoneDark, 'D')}>
            <BeveledBox args={[0.88, 0.28, 0.56]} />
          </mesh>
          <mesh position={[0, 0.88, 0]} castShadow receiveShadow material={mat(kit.dressedPaleStone, 'D')}>
            <BeveledBox args={[0.62, 1.24, 0.22]} />
          </mesh>
          {/* R7: Interpretive carved classical pedimented cap on decree stele */}
          <mesh position={[0, 1.56, 0]} castShadow receiveShadow material={mat(kit.carvedReliefStone, 'D')}>
            <BeveledBox args={[0.72, 0.14, 0.28]} />
          </mesh>
          <mesh position={[0, 1.66, 0]} castShadow material={mat(kit.dressedPaleStone, 'D')}>
            <BeveledBox args={[0.42, 0.08, 0.24]} />
          </mesh>
        </group>
      )}
      <mesh position={[0, m.baseY + 0.82, m.orchestraZ - 2.3]} castShadow receiveShadow material={mat(kit.dressedPaleStone, 'B')}>
        <BeveledBox args={[7.7, 0.12, 1.32]} />
      </mesh>
      {/* Flanking 3-step marble access stairs onto both ends of the speaker's bema (batched 1 draw call) */}
      {bemaStairsGeo && (
        <mesh geometry={bemaStairsGeo} castShadow receiveShadow material={mat(kit.dressedPaleStone, 'B')} />
      )}
      {/* Central carved marble speaker's rostrum / lectern facing the semicircle */}
      <group name="bouleuterion-bema-rostrum" position={[0, m.baseY + 0.88, m.orchestraZ - 1.95]}>
        <mesh position={[0, 0.06, 0]} castShadow receiveShadow material={mat(kit.columnMarbleTrim, 'B')}>
          <BeveledBox args={[0.92, 0.12, 0.56]} bevel={0.02} />
        </mesh>
        <mesh position={[0, 0.40, 0]} castShadow receiveShadow material={mat(kit.dressedPaleStone, 'B')}>
          <BeveledBox args={[0.68, 0.58, 0.42]} bevel={0.024} />
        </mesh>
        <mesh position={[0, 0.72, 0.03]} rotation={[0.16, 0, 0]} castShadow receiveShadow material={mat(kit.columnMarbleTrim, 'B')}>
          <BeveledBox args={[0.88, 0.10, 0.54]} bevel={0.02} />
        </mesh>
      </group>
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

      {/* Surviving lower walls (batched into 1 draw call) */}
      {lowerWallsGeo && (
        <mesh geometry={lowerWallsGeo} castShadow receiveShadow material={mat(isRoman ? kit.limestoneWall : kit.limestoneDark, 'A')} />
      )}

      {/* R10: Sculpted NE facade niche c = 1.516 m as real 3D recessed stone alcove (no black sticker) */}
      <group position={[m.nicheCenterX, m.baseY + 1.25, m.facadeZ - 0.42]}>
        <mesh position={[0, 0, 0.14]} receiveShadow material={mat(kit.limestoneWallShaded, 'B')}>
          <boxGeometry args={[m.nicheWidthC, 1.68, 0.08]} />
        </mesh>
        <mesh position={[-m.nicheWidthC * 0.5 + 0.04, 0, 0.02]} receiveShadow material={mat(kit.limestoneWallShaded, 'B')}>
          <boxGeometry args={[0.08, 1.68, 0.30]} />
        </mesh>
        <mesh position={[m.nicheWidthC * 0.5 - 0.04, 0, 0.02]} receiveShadow material={mat(kit.limestoneWallShaded, 'B')}>
          <boxGeometry args={[0.08, 1.68, 0.30]} />
        </mesh>
        <mesh position={[0, -0.82, 0.02]} receiveShadow material={mat(kit.dressedPaleStone, 'B')}>
          <boxGeometry args={[m.nicheWidthC + 0.08, 0.08, 0.36]} />
        </mesh>
        {nicheTrimGeo && <mesh geometry={nicheTrimGeo} castShadow material={mat(kit.limestoneTrim, 'B')} />}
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

      {/* Reconstructed perimeter upper walls (C, batched) */}
      {isRoman && (
        <>
          {upperWallsGeo && (
            <mesh geometry={upperWallsGeo} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')} />
          )}

          {/* #1 Beveled doorway cornice lintel, console brackets & perimeter cornice caps (batched) */}
          <mesh position={[m.doorCenterX, m.baseY + 2.54, m.facadeZ]} geometry={doorLintelGeo} castShadow material={mat(kit.limestoneTrim, 'C')} />
          {upperCorniceTrimGeo && (
            <mesh geometry={upperCorniceTrimGeo} castShadow material={mat(kit.limestoneTrim, 'C')} />
          )}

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
        </>
      )}

      {/* Iconic 10-tier hollow-ring horseshoe marble amphitheater (ZERO solid pie occlusion, faces NORTH!) */}
      <group name="bouleuterion-horseshoe-cavea" position={[0, 0, CAVEA_CENTER_Z]}>
        <mesh geometry={seating} position={[0, m.baseY + 0.20, 0]} castShadow receiveShadow
          material={mat(kit.theatreSeatStone, 'B')} />

        {/* Solid stepped ashlar masonry substructure closing hollows beneath seating tiers & diazoma */}
        {caveaSubstructureGeo && (
          <mesh
            position={[0, m.baseY + 0.16, 0]}
            geometry={caveaSubstructureGeo}
            castShadow
            receiveShadow
            material={mat(kit.limestoneWall, 'B')}
          />
        )}

        {/* Inner diazoma walkway between tier 5 and tier 6 (Source B Parapetti) */}
        <mesh
          position={[0, m.baseY + 0.20 + m.walkwayAfter * m.rowRise - 0.18, 0]}
          geometry={innerDiazomaGeo}
          receiveShadow
          material={mat(kit.stoneRoad, 'B')}
        />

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

          {/* Corner acroteria finial plinths (batched) */}
          {acroteriaGeo && (
            <mesh geometry={acroteriaGeo} castShadow material={mat(kit.limestoneTrim, 'D')} />
          )}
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
