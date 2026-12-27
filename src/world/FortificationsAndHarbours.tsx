import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { BoxCollider } from '../navigation/collisionEngine.ts';
import type { HistoricalLayer, Confidence } from '../data/schemas.ts';
import type { MaterialKit } from './proceduralMaterials.ts';
import { pickConfidenceMaterial } from './proceduralMaterials.ts';
import {
  createAmphoraGeometry,
  createBillowingSailGeometry,
  createBrazierCoalBedGeometry,
  createBronzeBrazierGeometry,
  createPedimentTriangleGeometry,
  createPitchedGableRoofGeometry,
  createRomanArchBayGeometry,
  createRomanShipHullGeometry,
  createTerrainConformingWallGeometry,
  createTrapezoidalMoleGeometry,
} from './architecturalGeometries.ts';
import { RomanBrazier } from './RomanBrazier.tsx';
import { BeveledBox } from './BeveledBox.tsx';
import { PENINSULA_WALL_SEGMENTS, distancePointToSegment } from './cityBlockouts.ts';
import { getAshlarWallGeometry, type WallPart } from './proceduralWall.ts';
import { sampleTerrainHeight } from './terrain.ts';
import { useIasosStore, type LightingPreset, type QualityPreset } from '../state/useIasosStore.ts';

/**
 * Western Harbour published mole dimensions from Baldıran & Görgülü 2023 (Höyük 12,
 * E11 / docs/IASOS_HARBOUR_SOURCE_2023.pdf Figs. 7 & 9, HB-01..11).
 */
export const HARBOUR_MOLE_METRICS = {
  eastMoleStartX: 84,
  eastMoleTipX: 29, // length = 55 m preserved above sea (HB-05)
  eastMoleLengthAboveWater: 55, // HB-05
  eastMoleSeabedLength: 65, // HB-06
  westMoleStartX: -140,
  westMoleTipX: -25, // length = 115 m submerged mole (HB-09)
  westMoleLength: 115, // HB-09
  moleBaseWidth: 20, // HB-07 & HB-10
  eastMoleTopWidth: 5, // HB-08
  entranceWidth: 54, // HB-04 (29 - (-25) = 54 m!)
  moleZ: 615,
} as const;

export const FORTIFICATION_METRICS = {
  curtainThickness: 2.0, // WAL-01 (Berti 2012/2024, E35)
  curtainSurvivingH: 2.80, // WAL-01 east preserved 4 courses (NOT full original height)
  eastGateOpeningW: 2.23, // WAL-02 original East Gate aperture
  t01Size: 6.4, // WAL-03 (6-7 m)
  t02Width: 6.6, // WAL-03
  t02Depth: 6.8, // WAL-03
  t02BaseH: 3.50, // WAL-04 solid base
  t02UpperSurvivingH: 1.50, // WAL-04 upper remains (~5.0 m total)
  t03OuterSize: 7.0, // WAL-05 (distinct from 5.05×4.75 m chamber!)
  t03BaseH: 1.50, // WAL-05 exposed base height
  t03WallT: 1.30, // WAL-06 (1.23-1.40 m)
  isthmusCourtSize: 22.0, // WAL-08 (22×22 m inner court)
  isthmusWallT: 3.0, // WAL-08
  isthmusWallLen: 21.5, // WAL-08 (21-22 m)
} as const;

export function getEastGateColliders(layer: HistoricalLayer): BoxCollider[] {
  const baseY = sampleTerrainHeight(286, 20);
  const maxH = layer === 'evidence_now' ? 1.8 : 7.0;
  return [
    // T.01 North East-Gate Tower (6.4×6.4 m) + curtain jamb to 2.23 m opening (z=18.885)
    {
      id: 'east-gate-tower-t01',
      kind: 'box',
      minX: 282.8,
      maxX: 289.2,
      minY: baseY - 2,
      maxY: baseY + maxH,
      minZ: 10.6,
      maxZ: 17.0,
      blocksMovement: true,
      featureId: 'east-gate',
    },
    {
      id: 'east-gate-jamb-n',
      kind: 'box',
      minX: 285.0,
      maxX: 287.0,
      minY: baseY - 2,
      maxY: baseY + Math.min(maxH, 3.6),
      minZ: 17.0,
      maxZ: 18.885,
      blocksMovement: true,
      featureId: 'east-gate',
    },
    // T.02 South East-Gate Tower (6.6×6.8 m) + curtain jamb from 2.23 m opening (z=21.115)
    {
      id: 'east-gate-jamb-s',
      kind: 'box',
      minX: 285.0,
      maxX: 287.0,
      minY: baseY - 2,
      maxY: baseY + Math.min(maxH, 3.6),
      minZ: 21.115,
      maxZ: 23.1,
      blocksMovement: true,
      featureId: 'east-gate',
    },
    {
      id: 'east-gate-tower-t02',
      kind: 'box',
      minX: 282.7,
      maxX: 289.3,
      minY: baseY - 2,
      maxY: baseY + Math.min(maxH, 5.0),
      minZ: 23.1,
      maxZ: 29.9,
      blocksMovement: true,
      featureId: 'east-gate',
    },
  ];
}

export function getWestHarbourColliders(layer: HistoricalLayer): BoxCollider[] {
  if (layer !== 'roman_150ce') return [];
  return [
    {
      id: 'west-harbour-warehouse',
      kind: 'box',
      minX: -54.5,
      maxX: -45.5,
      minY: 0,
      maxY: 6.0,
      minZ: 125.2,
      maxZ: 146.8,
      blocksMovement: true,
      featureId: 'harbour-west',
    },
  ];
}

interface Props {
  kit: MaterialKit;
  isRoman: boolean;
  isStrict: boolean;
  evidenceOverlay: 'off' | 'confidence' | 'strict';
  qualityPreset: QualityPreset;
  lightingPreset: LightingPreset;
  onSelectFeature: (id: string) => void;
}

// WAL-10 (Berti 2012/2024, Curti 2013): historic "18 towers" belongs to mainland circuit, NOT evenly spaced
// peninsula bastions. Keep only 4 historically noted, phase-uncertain headland watchtowers (D-mode only).
const UNCERTAIN_HEADLAND_WATCHTOWERS: Array<[number, number]> = [
  [384, 180],
  [242, 625],
  [118, 605],
  [-36, 180],
];

/**
 * One wall segment/part with distance LOD: the cheap terrain-conforming ribbon at range, the full
 * rule-based ashlar masonry (real blocks, stepped courses, merlons) within `nearDist`. The ashlar
 * geometry is generated lazily on first approach and cached per parameter set.
 */
function AshlarWallLod({
  index,
  part,
  ribbon,
  farMaterial,
  nearMaterial,
  nearDist,
}: {
  index: number;
  part: WallPart;
  ribbon: THREE.BufferGeometry;
  farMaterial: THREE.Material;
  nearMaterial: THREE.Material;
  nearDist: number;
}) {
  const geoParams = useIasosStore((s) => s.geoParams);
  const procGeometry = useIasosStore((s) => s.procGeometry);
  const seed = useIasosStore((s) => s.proceduralRules.seed);
  const seg = PENINSULA_WALL_SEGMENTS[index];
  const farRef = useRef<THREE.Mesh>(null);
  const nearRef = useRef<THREE.Mesh>(null);
  const nearOn = useRef(false);
  const [nearGeo, setNearGeo] = useState<THREE.BufferGeometry | null>(null);

  useEffect(() => {
    setNearGeo(null);
    nearOn.current = false;
  }, [geoParams, seed, procGeometry]);

  useFrame(({ camera }) => {
    let on = false;
    if (procGeometry) {
      const dxz = distancePointToSegment(camera.position.x, camera.position.z, seg.x1, seg.z1, seg.x2, seg.z2);
      // include camera altitude so aerial views fall back to the cheap ribbon
      const d = Math.hypot(dxz, Math.max(0, camera.position.y - 14));
      on = d < (nearOn.current ? nearDist * 1.1 : nearDist);
    }
    nearOn.current = on;
    if (on && !nearGeo) setNearGeo(getAshlarWallGeometry(index, part, geoParams, seed));
    const ready = on && nearGeo !== null;
    if (nearRef.current) nearRef.current.visible = ready;
    if (farRef.current) farRef.current.visible = !ready;
  });

  return (
    <>
      <mesh ref={farRef} geometry={ribbon} castShadow receiveShadow material={farMaterial} />
      {nearGeo && <mesh ref={nearRef} geometry={nearGeo} castShadow receiveShadow material={nearMaterial} visible={false} />}
    </>
  );
}

/**
 * Terrain-conforming pale Carian limestone city walls with parapet & 8 pitched-roof bastion towers,
 * East Gate flanking towers, waterfront harbour quays seated directly on the smoothed 0.0 m waterline,
 * sculpted Roman oneraria merchant ships, pitched-roof Mainland Mausoleum, and northern aqueduct fragment.
 */
export function FortificationsAndHarbours({
  kit,
  isRoman,
  isStrict,
  evidenceOverlay,
  qualityPreset,
  lightingPreset,
  onSelectFeature,
}: Props) {
  const reducedMotion = useIasosStore((s) => s.settings.reducedMotion);
  const geoLodScale = useIasosStore((s) => s.geoParams.lodScale);
  const mat = (normal: THREE.Material, conf: Confidence) =>
    evidenceOverlay === 'confidence' ? pickConfidenceMaterial(kit, conf) : normal;
  const showD = !isStrict && isRoman;
  const select = (id: string) => (e: { stopPropagation: () => void }) => {
    e.stopPropagation();
    onSelectFeature(id);
  };

  // Terrain-conforming ashlar fortification wall ribbons: 2.0 m wide (WAL-01) separating
  // flat-topped 2.80 m measured lower courses (B) from upper parapet courses stacked cleanly ABOVE 2.76 m (D).
  const wallLowerGeos = useMemo(
    () =>
      PENINSULA_WALL_SEGMENTS.map((seg) => ({
        id: `${seg.id}-low`,
        geo: createTerrainConformingWallGeometry(
          seg.x1,
          seg.z1,
          seg.x2,
          seg.z2,
          FORTIFICATION_METRICS.curtainSurvivingH,
          FORTIFICATION_METRICS.curtainThickness,
          sampleTerrainHeight,
          6,
          { hasParapet: false, outwardSign: -1 }
        ),
      })),
    []
  );
  const wallUpperGeos = useMemo(
    () =>
      PENINSULA_WALL_SEGMENTS.map((seg) => ({
        id: `${seg.id}-up`,
        geo: createTerrainConformingWallGeometry(
          seg.x1,
          seg.z1,
          seg.x2,
          seg.z2,
          seg.height,
          FORTIFICATION_METRICS.curtainThickness - 0.08,
          sampleTerrainHeight,
          6,
          { baseOffsetY: FORTIFICATION_METRICS.curtainSurvivingH - 0.04, hasParapet: true, outwardSign: -1 }
        ),
      })),
    []
  );

  const bastionRoofGeo = useMemo(() => createPitchedGableRoofGeometry(5.6, 5.6, 1.5, 0.35), []);
  const warehouseRoofGeo = useMemo(() => createPitchedGableRoofGeometry(9.2, 22.0, 2.1, 0.45), []);
  const shipHullGeo = useMemo(() => createRomanShipHullGeometry(), []);
  const sailGeo = useMemo(() => createBillowingSailGeometry(5.4, 3.5), []);
  const amphoraGeo = useMemo(() => createAmphoraGeometry(), []);
  const brazierGeo = useMemo(() => createBronzeBrazierGeometry(), []);
  const coalBedGeo = useMemo(() => createBrazierCoalBedGeometry(), []);
  const mausRoofGeo = useMemo(() => createPitchedGableRoofGeometry(10.6, 7.6, 2.2, 0.4), []);
  const mausPedGeo = useMemo(() => createPedimentTriangleGeometry(10.2, 2.1, 0.5), []);
  const aqArchGeo = useMemo(() => createRomanArchBayGeometry(9.0, 2.0, 7.4, 9.2, 1.6), []);
  const mausArchGeo = useMemo(() => createRomanArchBayGeometry(4.0, 0.85, 2.85, 3.55, 0.72), []);
  const eastMoleGeo = useMemo(
    () =>
      createTrapezoidalMoleGeometry(
        HARBOUR_MOLE_METRICS.eastMoleLengthAboveWater,
        HARBOUR_MOLE_METRICS.moleBaseWidth,
        HARBOUR_MOLE_METRICS.eastMoleTopWidth,
        4.6
      ),
    []
  );
  const westMoleGeo = useMemo(
    () =>
      createTrapezoidalMoleGeometry(
        HARBOUR_MOLE_METRICS.westMoleLength,
        HARBOUR_MOLE_METRICS.moleBaseWidth,
        6.0,
        3.2
      ),
    []
  );

  useEffect(() => {
    return () => {
      wallLowerGeos.forEach((w) => w.geo.dispose());
      wallUpperGeos.forEach((w) => w.geo.dispose());
      bastionRoofGeo.dispose();
      warehouseRoofGeo.dispose();
      shipHullGeo.dispose();
      sailGeo.dispose();
      amphoraGeo.dispose();
      brazierGeo.dispose();
      coalBedGeo.dispose();
      mausRoofGeo.dispose();
      mausPedGeo.dispose();
      aqArchGeo.dispose();
      mausArchGeo.dispose();
      eastMoleGeo.dispose();
      westMoleGeo.dispose();
    };
  }, [
    wallLowerGeos,
    wallUpperGeos,
    bastionRoofGeo,
    warehouseRoofGeo,
    shipHullGeo,
    sailGeo,
    amphoraGeo,
    brazierGeo,
    coalBedGeo,
    mausRoofGeo,
    mausPedGeo,
    aqArchGeo,
    mausArchGeo,
    eastMoleGeo,
    westMoleGeo,
  ]);

  return (
    <group name="fortifications-and-harbours">
      {/* Peninsula City Walls (WAL-01..10, E35): 2.0 m wide curtains, piece-specific East Gate / T.01 / T.02 / T.03 & Isthmus Gate */}
      {isRoman && (
        <group name="feature-walls" onClick={select('walls-peninsula')}>
          {/* Lower surviving 2.80 m masonry courses (B): ribbon at range, rule-based ashlar within 150 m */}
          {wallLowerGeos.map((w, i) => (
            <AshlarWallLod
              key={w.id}
              index={i}
              part="lower"
              ribbon={w.geo}
              farMaterial={mat(kit.limestoneWall, 'B')}
              nearMaterial={mat(kit.masonryLimestone, 'B')}
              nearDist={150 * geoLodScale}
            />
          ))}
          {/* Conjectural upper parapet courses above 2.80 m (D — hidden in Strict Evidence mode!) */}
          {showD &&
            wallUpperGeos.map((w, i) => (
              <AshlarWallLod
                key={w.id}
                index={i}
                part="upper"
                ribbon={w.geo}
                farMaterial={mat(kit.limestoneWall, 'D')}
                nearMaterial={mat(kit.masonryLimestone, 'D')}
                nearDist={150 * geoLodScale}
              />
            ))}

          {/* Only 4 historically recorded, phase-uncertain headland watchtowers (D-mode only; WAL-10) */}
          {showD &&
            UNCERTAIN_HEADLAND_WATCHTOWERS.map(([tx, tz], idx) => {
              const ty = sampleTerrainHeight(tx, tz);
              const towerTop = ty + 4.8;
              const towerBot = ty - 4.5;
              const towerH = towerTop - towerBot;
              return (
                <group key={`watch-${idx}`} position={[tx, 0, tz]}>
                  <mesh
                    position={[0, (towerTop + towerBot) * 0.5, 0]}
                    castShadow
                    receiveShadow
                    material={mat(kit.limestoneWall, 'D')}
                  >
                    <BeveledBox args={[5.4, towerH, 5.4]} />
                  </mesh>
                  <mesh
                    position={[0, towerTop + 0.14, 0]}
                    castShadow
                    receiveShadow
                    material={mat(kit.limestoneTrim, 'D')}
                  >
                    <BeveledBox args={[5.8, 0.28, 5.8]} />
                  </mesh>
                </group>
              );
            })}

          {/* Piece-specific Tower T.03 west of Bouleuterion (WAL-05/06): 7.0×7.0 m outer base, 1.50 m exposed, 1.30 m walls enclosing ~5.05×4.75 m chamber */}
          {(() => {
            const tx = -26;
            const tz = 46;
            const ty = sampleTerrainHeight(tx, tz);
            const wt = FORTIFICATION_METRICS.t03WallT;
            const out = FORTIFICATION_METRICS.t03OuterSize;
            const h = FORTIFICATION_METRICS.t03BaseH + 1.2;
            const yMid = ty + FORTIFICATION_METRICS.t03BaseH - h * 0.5;
            return (
              <group name="tower-t03-bouleuterion-west" position={[tx, 0, tz]}>
                <mesh position={[0, yMid, -out / 2 + wt / 2]} castShadow receiveShadow material={mat(kit.limestoneDark, 'B')}>
                  <BeveledBox args={[out, h, wt]} />
                </mesh>
                <mesh position={[0, yMid, out / 2 - wt / 2]} castShadow receiveShadow material={mat(kit.limestoneDark, 'B')}>
                  <BeveledBox args={[out, h, wt]} />
                </mesh>
                <mesh position={[-out / 2 + wt / 2, yMid, 0]} castShadow receiveShadow material={mat(kit.limestoneDark, 'B')}>
                  <BeveledBox args={[wt, h, out - wt * 2]} />
                </mesh>
                <mesh position={[out / 2 - wt / 2, yMid, 0]} castShadow receiveShadow material={mat(kit.limestoneDark, 'B')}>
                  <BeveledBox args={[wt, h, out - wt * 2]} />
                </mesh>
              </group>
            );
          })()}

          {/* Documented Mainland Isthmus Gate (WAL-08, SW–NE oriented): 22×22 m inner court, 3.0 m × 21.5 m walls, open roadway */}
          {(() => {
            const gx = 18;
            const gz = -142;
            const gy = sampleTerrainHeight(gx, gz);
            const c = FORTIFICATION_METRICS.isthmusCourtSize;
            const wt = FORTIFICATION_METRICS.isthmusWallT;
            const wl = FORTIFICATION_METRICS.isthmusWallLen;
            const wh = 3.2;
            return (
              <group name="isthmus-gate-wal08" position={[gx, gy, gz]} rotation={[0, -Math.PI * 0.22, 0]}>
                <mesh position={[-(c / 2 + wt / 2), wh * 0.5 - 1.0, 0]} castShadow receiveShadow material={mat(kit.limestoneWall, 'B')}>
                  <BeveledBox args={[wt, wh + 2.0, wl]} />
                </mesh>
                <mesh position={[c / 2 + wt / 2, wh * 0.5 - 1.0, 0]} castShadow receiveShadow material={mat(kit.limestoneWall, 'B')}>
                  <BeveledBox args={[wt, wh + 2.0, wl]} />
                </mesh>
                {/* Front & rear court wings leaving wide central arrival passage clear */}
                <mesh position={[-7.2, wh * 0.5 - 1.0, -c / 2]} castShadow receiveShadow material={mat(kit.limestoneWall, 'B')}>
                  <BeveledBox args={[7.6, wh + 2.0, wt]} />
                </mesh>
                <mesh position={[7.2, wh * 0.5 - 1.0, -c / 2]} castShadow receiveShadow material={mat(kit.limestoneWall, 'B')}>
                  <BeveledBox args={[7.6, wh + 2.0, wt]} />
                </mesh>
                <mesh position={[-7.2, wh * 0.5 - 1.0, c / 2]} castShadow receiveShadow material={mat(kit.limestoneWall, 'B')}>
                  <BeveledBox args={[7.6, wh + 2.0, wt]} />
                </mesh>
                <mesh position={[7.2, wh * 0.5 - 1.0, c / 2]} castShadow receiveShadow material={mat(kit.limestoneWall, 'B')}>
                  <BeveledBox args={[7.6, wh + 2.0, wt]} />
                </mesh>
              </group>
            );
          })()}

          {/* Piece-specific East Gate (WAL-02..04): exact 2.23 m clear opening, T.01 (N) & battered T.02 (S, 3.5+1.5 m = 5.0 m surviving) */}
          <group name="feature-east-gate" onClick={select('east-gate')}>
            {(() => {
              const tyN = sampleTerrainHeight(286, 13.8);
              const tyS = sampleTerrainHeight(286, 26.5);
              const tyG = sampleTerrainHeight(286, 20.0);
              const openHalf = FORTIFICATION_METRICS.eastGateOpeningW * 0.5; // 1.115 m
              return (
                <>
                  {/* Dressed 2.0 m thick gate jamb curtains framing EXACT 2.23 m opening */}
                  <mesh position={[286, tyG + 1.4 - 1.0, 17.0 + (18.885 - 17.0) * 0.5]} castShadow receiveShadow material={mat(kit.limestoneWall, 'B')}>
                    <BeveledBox args={[FORTIFICATION_METRICS.curtainThickness, 4.8, 1.885]} />
                  </mesh>
                  <mesh position={[286, tyG + 1.4 - 1.0, 21.115 + (23.1 - 21.115) * 0.5]} castShadow receiveShadow material={mat(kit.limestoneWall, 'B')}>
                    <BeveledBox args={[FORTIFICATION_METRICS.curtainThickness, 4.8, 1.985]} />
                  </mesh>
                  <mesh position={[286, tyG + 0.08, 20.0]} receiveShadow material={mat(kit.dressedPaleStone, 'B')}>
                    <BeveledBox args={[FORTIFICATION_METRICS.curtainThickness + 0.3, 0.16, openHalf * 2 + 0.1]} />
                  </mesh>

                  {/* Tower T.01 (North, 6.4 × 6.4 m) */}
                  <group position={[286, 0, 13.8]}>
                    <mesh position={[0, tyN + 1.75 - 2.0, 0]} castShadow receiveShadow material={mat(kit.limestoneWall, 'B')}>
                      <BeveledBox args={[FORTIFICATION_METRICS.t01Size, 7.5, FORTIFICATION_METRICS.t01Size]} />
                    </mesh>
                    {showD && (
                      <>
                        <mesh position={[0, tyN + 4.6, 0]} castShadow receiveShadow material={mat(kit.limestoneWall, 'D')}>
                          <BeveledBox args={[FORTIFICATION_METRICS.t01Size - 0.12, 2.2, FORTIFICATION_METRICS.t01Size - 0.12]} />
                        </mesh>
                        <mesh position={[0, tyN + 5.84, 0]} castShadow material={mat(kit.limestoneTrim, 'D')}>
                          <BeveledBox args={[FORTIFICATION_METRICS.t01Size + 0.3, 0.28, FORTIFICATION_METRICS.t01Size + 0.3]} />
                        </mesh>
                      </>
                    )}
                  </group>

                  {/* Tower T.02 (South, 6.6 × 6.8 m): 3.50 m battered solid base (B) + 1.50 m surviving upper (C) = ~5.0 m total */}
                  <group position={[286, 0, 26.5]}>
                    <mesh position={[0, tyS + 1.75 - 2.0, 0]} castShadow receiveShadow material={mat(kit.limestoneDark, 'B')}>
                      <BeveledBox args={[FORTIFICATION_METRICS.t02Width, 7.5, FORTIFICATION_METRICS.t02Depth]} />
                    </mesh>
                    <mesh position={[0, tyS + 3.50 + 0.75, 0]} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')}>
                      <BeveledBox args={[FORTIFICATION_METRICS.t02Width - 0.42, FORTIFICATION_METRICS.t02UpperSurvivingH, FORTIFICATION_METRICS.t02Depth - 0.42]} />
                    </mesh>
                    <mesh position={[0, tyS + 5.0 + 0.12, 0]} castShadow material={mat(kit.limestoneTrim, 'C')}>
                      <BeveledBox args={[FORTIFICATION_METRICS.t02Width - 0.22, 0.24, FORTIFICATION_METRICS.t02Depth - 0.22]} />
                    </mesh>
                  </group>
                </>
              );
            })()}
          </group>
        </group>
      )}

      {/* Western Harbour: dual trapezoidal rubble-core moles framing EXACT 54 m entrance (HB-04..10, E11 Fig. 7 & Fig. 9) */}
      <group name="feature-harbour-west" onClick={select('harbour-west')}>
        {/* Eastern mole: 55 m preserved above water, 20 m base tapering to 5 m top (NO Byzantine tower in 150 CE!) */}
        <mesh
          position={[(HARBOUR_MOLE_METRICS.eastMoleStartX + HARBOUR_MOLE_METRICS.eastMoleTipX) * 0.5, -3.2, HARBOUR_MOLE_METRICS.moleZ]}
          geometry={eastMoleGeo}
          castShadow
          receiveShadow
          material={mat(kit.quayStone, 'B')}
        />
        {/* Western submerged mole: 115 m long × 20 m base projecting toward tip x=-25 */}
        <mesh
          position={[(HARBOUR_MOLE_METRICS.westMoleStartX + HARBOUR_MOLE_METRICS.westMoleTipX) * 0.5, -3.45, HARBOUR_MOLE_METRICS.moleZ]}
          geometry={westMoleGeo}
          receiveShadow
          material={mat(kit.limestoneDark, 'B')}
        />

        {/* Waterfront quay seated on exact OSM 0.0 m shoreline (x=-67 -> quay spans [-78, -64], top +1.35 m) */}
        <mesh position={[-71, -0.925, 110]} castShadow receiveShadow material={mat(kit.quayStone, 'C')}>
          <BeveledBox args={[14, 4.55, 68]} />
        </mesh>
        <mesh position={[-77.8, 1.46, 110]} receiveShadow material={mat(kit.limestoneTrim, 'C')}>
          <BeveledBox args={[0.7, 0.22, 68.2]} />
        </mesh>
        {[0, 1, 2].map((s) => (
          <mesh key={`wstep-${s}`} position={[-78.5 - s * 0.65, 0.85 - s * 0.42, 98]} receiveShadow material={mat(kit.limestoneTrim, 'C')}>
            <BeveledBox args={[0.75, 0.36, 5.2]} />
          </mesh>
        ))}

        {isRoman &&
          [-26, -13, 0, 13, 26].map((dz) => (
            <mesh key={`bol-${dz}`} position={[-76.8, 1.72, 110 + dz]} castShadow material={kit.limestoneDark}>
              <cylinderGeometry args={[0.26, 0.32, 0.72, 20]} />
            </mesh>
          ))}
        {/* Oxidized Roman harbour navigation beacon brazier on eastern mole tip (NO Byzantine tower!) */}
        {isRoman && (
          <RomanBrazier
            position={[31.0, 1.4, HARBOUR_MOLE_METRICS.moleZ]}
            scale={1.25}
            kit={kit}
            brazierGeo={brazierGeo}
            coalBedGeo={coalBedGeo}
            withLight={lightingPreset === 'late_afternoon' && qualityPreset !== 'low'}
            lightIntensity={2.8}
            lightDistance={9}
            reducedMotion={reducedMotion}
          />
        )}

        {/* #30 World Dressing: timber cargo crates, coiled mooring ropes & amphora clusters on W. Harbour quay */}
        {showD && (
          <group name="west-harbour-dressing">
            {[
              [-67.5, 1.35, 91],
              [-67.2, 1.35, 91.6],
              [-68.0, 1.35, 91.5],
              [-67.8, 1.35, 126],
              [-67.2, 1.35, 126.7],
            ].map(([ax, ay, az], i) => (
              <mesh key={`wamp-${i}`} position={[ax, ay, az]} geometry={amphoraGeo} castShadow material={kit.terracottaRoof} />
            ))}
            {[
              [-71.5, 1.85, 88],
              [-72.8, 1.85, 89.1],
              [-71.2, 1.85, 130],
            ].map(([cx, cy, cz], ci) => (
              <mesh key={`wcrate-${ci}`} position={[cx, cy, cz]} rotation={[0, ci * 0.4, 0]} castShadow receiveShadow material={kit.timberDark}>
                <BeveledBox args={[1.15, 0.96, 1.15]} />
              </mesh>
            ))}
            {[-26, 0, 26].map((dz) => (
              <mesh key={`wrope-${dz}`} position={[-76.8, 1.42, 110 + dz]} rotation={[Math.PI / 2, 0, 0]} material={kit.linenCanopy}>
                <torusGeometry args={[0.42, 0.08, 12, 28]} />
              </mesh>
            ))}
            {/* Relocated inland/south clear of wp-harbour-west (-52, 110) with deep foundation & framed doors */}
            <group position={[-50, 1.18, 136]}>
              <mesh position={[0, 0.7, 0]} castShadow receiveShadow material={mat(kit.limestoneWall, 'D')}>
                <BeveledBox args={[8.8, 6.2, 21.4]} />
              </mesh>
              <mesh position={[0, 3.82, 0]} geometry={warehouseRoofGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'D')} />
              {[-6, 0, 6].map((dz) => (
                <group key={`whd-${dz}`} position={[-4.42, 1.15, dz]}>
                  <mesh material={kit.darkRecess}>
                    <boxGeometry args={[0.08, 2.3, 2.4]} />
                  </mesh>
                  <mesh position={[-0.08, 0, -1.28]} castShadow material={mat(kit.limestoneTrim, 'D')}>
                    <BeveledBox args={[0.24, 2.45, 0.24]} />
                  </mesh>
                  <mesh position={[-0.08, 0, 1.28]} castShadow material={mat(kit.limestoneTrim, 'D')}>
                    <BeveledBox args={[0.24, 2.45, 0.24]} />
                  </mesh>
                  <mesh position={[-0.08, 1.32, 0]} castShadow material={mat(kit.limestoneTrim, 'D')}>
                    <BeveledBox args={[0.28, 0.28, 2.86]} />
                  </mesh>
                </group>
              ))}
            </group>
          </group>
        )}

        {/* Sculpted Roman oneraria merchant vessels floating cleanly in deep mid-bay water */}
        {showD &&
          [
            { x: -105, z: 195, rot: 0.32 },
            { x: -118, z: 305, rot: -0.24 },
          ].map((b, i) => (
            <group key={`ship-${i}`} position={[b.x, 0.08, b.z]} rotation={[0, b.rot, 0]}>
              <mesh geometry={shipHullGeo} castShadow receiveShadow material={kit.timberDark} />
              <mesh position={[0, 3.8, 0.2]} castShadow material={kit.timberDark}>
                <cylinderGeometry args={[0.12, 0.17, 6.8, 10]} />
              </mesh>
              <mesh position={[0, 6.0, 0.2]} rotation={[0, 0, Math.PI / 2]} castShadow material={kit.timberDark}>
                <cylinderGeometry args={[0.07, 0.08, 6.0, 8]} />
              </mesh>
              <mesh position={[0, 4.25, 0.35]} geometry={sailGeo} castShadow material={kit.linenCanopy} />
              <mesh position={[1.4, 0.6, -5.2]} rotation={[0.45, 0, -0.2]} material={kit.timberDark}>
                <BeveledBox args={[0.14, 2.6, 0.45]} bevel={0.022} />
              </mesh>
            </group>
          ))}
      </group>

      {/* Eastern Harbour: waterline quay seated at x=+385, z=25 (zero z-fighting; no breakwaters per E11) */}
      <group name="feature-harbour-east" onClick={select('harbour-east')}>
        <mesh position={[385, -0.925, 25]} castShadow receiveShadow material={mat(kit.quayStone, 'C')}>
          <BeveledBox args={[14, 4.55, 56]} />
        </mesh>
        <mesh position={[391.8, 1.46, 25]} receiveShadow material={mat(kit.limestoneTrim, 'C')}>
          <BeveledBox args={[0.7, 0.22, 56.2]} />
        </mesh>
        {isRoman &&
          [-20, -10, 0, 10, 20].map((dz) => (
            <mesh key={`ebol-${dz}`} position={[390.6, 1.72, 25 + dz]} castShadow material={kit.limestoneDark}>
              <cylinderGeometry args={[0.25, 0.3, 0.7, 20]} />
            </mesh>
          ))}
        {/* Restrained Eastern Harbour quay dressing reusing existing maritime assets + moored merchantman */}
        {showD && (
          <group name="east-harbour-dressing">
            {[
              [381.4, 1.35, 12],
              [381.9, 1.35, 12.6],
              [382.2, 1.35, 38],
            ].map(([ax, ay, az], ai) => (
              <mesh key={`eamp-${ai}`} position={[ax, ay, az]} geometry={amphoraGeo} castShadow material={kit.terracottaRoof} />
            ))}
            {[
              [382.0, 1.83, 18],
              [383.2, 1.83, 19.1],
            ].map(([cx, cy, cz], ci) => (
              <mesh key={`ecrate-${ci}`} position={[cx, cy, cz]} rotation={[0, ci * 0.35, 0]} castShadow receiveShadow material={kit.timberDark}>
                <BeveledBox args={[1.1, 0.96, 1.1]} />
              </mesh>
            ))}
            {[-10, 10].map((dz) => (
              <mesh key={`erope-${dz}`} position={[390.6, 1.42, 25 + dz]} rotation={[Math.PI / 2, 0, 0]} material={kit.linenCanopy}>
                <torusGeometry args={[0.42, 0.08, 12, 28]} />
              </mesh>
            ))}
            <group position={[428, 0.08, 48]} rotation={[0, -0.45, 0]}>
              <mesh geometry={shipHullGeo} castShadow receiveShadow material={kit.timberDark} />
              <mesh position={[0, 3.8, 0.2]} castShadow material={kit.timberDark}>
                <cylinderGeometry args={[0.12, 0.17, 6.8, 10]} />
              </mesh>
              <mesh position={[0, 6.0, 0.2]} rotation={[0, 0, Math.PI / 2]} castShadow material={kit.timberDark}>
                <cylinderGeometry args={[0.07, 0.08, 6.0, 8]} />
              </mesh>
              <mesh position={[0, 4.25, 0.35]} geometry={sailGeo} castShadow material={kit.linenCanopy} />
              <mesh position={[1.4, 0.6, -5.2]} rotation={[0.45, 0, -0.2]} material={kit.timberDark}>
                <BeveledBox args={[0.14, 2.6, 0.45]} bevel={0.022} />
              </mesh>
            </group>
          </group>
        )}
      </group>

      {/* Mainland Roman Mausoleum (OSM way 1165379133: -112, -261) */}
      {isRoman && (
        <group name="feature-mausoleum" position={[-112, 2.8, -261]} onClick={select('mausoleum-fish-market')}>
          <mesh position={[0, -0.04, 0]} receiveShadow material={mat(kit.agoraMarblePaving, 'C')}>
            <BeveledBox args={[40, 0.4, 48]} />
          </mesh>
          {/* Documented arcaded courtyard enclosure (E15, Parapetti p. 121): semicircular Roman stone arches */}
          <group name="mausoleum-arcade-north" position={[0, 0.16, -23.6]}>
            {Array.from({ length: 10 }, (_, i) => -18 + i * 4).map((bx, i) => (
              <mesh key={`man-${i}`} position={[bx, 0, 0]} geometry={mausArchGeo} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')} />
            ))}
            <mesh position={[0, 3.68, 0]} castShadow material={mat(kit.limestoneTrim, 'C')}>
              <BeveledBox args={[40.4, 0.26, 0.96]} />
            </mesh>
          </group>
          <group name="mausoleum-arcade-west" position={[-19.6, 0.16, 0]}>
            {Array.from({ length: 11 }, (_, i) => -20 + i * 4).map((bz, i) => (
              <mesh key={`maw-${i}`} position={[0, 0, bz]} rotation={[0, Math.PI / 2, 0]} geometry={mausArchGeo} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')} />
            ))}
            <mesh position={[0, 3.68, 0]} castShadow material={mat(kit.limestoneTrim, 'C')}>
              <BeveledBox args={[0.96, 0.26, 44.4]} />
            </mesh>
          </group>
          <group name="mausoleum-arcade-east" position={[19.6, 0.16, 0]}>
            {[-18, -14, -10, -6, 6, 10, 14, 18].map((bz, i) => (
              <mesh key={`mae-${i}`} position={[0, 0, bz]} rotation={[0, Math.PI / 2, 0]} geometry={mausArchGeo} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')} />
            ))}
            <mesh position={[0, 3.68, -12]} castShadow material={mat(kit.limestoneTrim, 'C')}>
              <BeveledBox args={[0.96, 0.26, 16.4]} />
            </mesh>
            <mesh position={[0, 3.68, 12]} castShadow material={mat(kit.limestoneTrim, 'C')}>
              <BeveledBox args={[0.96, 0.26, 16.4]} />
            </mesh>
          </group>
          <mesh position={[0, 2.36, 0]} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')}>
            <BeveledBox args={[10, 4.4, 7]} />
          </mesh>
          <mesh position={[0, 4.66, 0]} castShadow material={mat(kit.limestoneTrim, 'C')}>
            <BeveledBox args={[10.5, 0.24, 7.5]} />
          </mesh>
          {[-3.2, -1.1, 1.1, 3.2].map((cx, i) => (
            <mesh key={`mt-${i}`} position={[cx, 3.3, 3.7]} castShadow material={mat(kit.agoraMarbleColumn, 'C')}>
              <cylinderGeometry args={[0.24, 0.28, 2.6, 24]} />
            </mesh>
          ))}
          <mesh position={[0, 4.78, 3.5]} geometry={mausPedGeo} castShadow material={mat(kit.limestoneTrim, 'C')} />
          <mesh position={[0, 4.78, -3.5]} geometry={mausPedGeo} castShadow material={mat(kit.limestoneTrim, 'C')} />
          <mesh position={[0, 4.78, 0]} geometry={mausRoofGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')} />

          {/* Source B pp. 122-123: Western barrel-vaulted superstructure chamber & Eastern monumental entry portal */}
          <mesh
            position={[-7.8, 2.2, 0]}
            rotation={[0, 0, Math.PI / 2]}
            castShadow
            receiveShadow
            material={mat(kit.limestoneWall, 'C')}
          >
            <cylinderGeometry args={[2.6, 2.6, 5.2, 32, 1, false, 0, Math.PI]} />
          </mesh>
          <mesh position={[19.6, 2.2, 0]} castShadow material={mat(kit.limestoneTrim, 'C')}>
            <BeveledBox args={[1.4, 4.4, 5.8]} />
          </mesh>
          <mesh position={[19.6, 1.5, 0]} material={kit.darkRecess}>
            <boxGeometry args={[1.5, 3.0, 2.6]} />
          </mesh>
        </group>
      )}

      {/* Observed Northern Aqueduct Fragment (unextended per E15) — true semicircular Roman stone arches */}
      {isRoman && (
        <group name="feature-aqueduct" onClick={select('aqueduct-north')}>
          {[-284.5, -293.5, -302.5, -311.5].map((az, i) => {
            const baseY = sampleTerrainHeight(-78, az) - 1.8;
            return (
              <mesh
                key={`aq-arch-${i}`}
                position={[-78, baseY, az]}
                rotation={[0, Math.PI / 2, 0]}
                geometry={aqArchGeo}
                castShadow
                receiveShadow
                material={mat(kit.limestoneWall, 'C')}
              />
            );
          })}
          <mesh
            position={[-78, sampleTerrainHeight(-78, -298) + 7.9, -298]}
            castShadow
            receiveShadow
            material={mat(kit.limestoneTrim, 'C')}
          >
            <BeveledBox args={[1.95, 1.0, 38.0]} />
          </mesh>
        </group>
      )}
    </group>
  );
}
