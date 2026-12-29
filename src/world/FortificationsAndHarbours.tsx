import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { BoxCollider } from '../navigation/collisionEngine.ts';
import type { HistoricalLayer, Confidence } from '../data/schemas.ts';
import type { MaterialKit } from './proceduralMaterials.ts';
import { pickConfidenceMaterial } from './proceduralMaterials.ts';
import {
  createAmphoraGeometry,
  createAtticBaseGeometry,
  createBillowingSailGeometry,
  createBrazierCoalBedGeometry,
  createBronzeBrazierGeometry,
  createCorinthianCapitalGeometry,
  createDisplacedBoulderGeometry,
  createEntasisColumnShaftGeometry,
  createPedimentTriangleGeometry,
  createPitchedGableRoofGeometry,
  createRomanArchBayGeometry,
  createRomanFishingBoatGeometry,
  createRomanShipHullGeometry,
  createSlopedTiledRoofSlabGeometry,
  createTerrainConformingWallGeometry,
  createTrapezoidalMoleGeometry,
  createWeatheredGableRoofGeometry,
  weatherGeometryVertices,
} from './architecturalGeometries.ts';
import { RomanBrazier } from './RomanBrazier.tsx';
import { BeveledBox } from './BeveledBox.tsx';
import { PENINSULA_WALL_SEGMENTS, distancePointToSegment } from './cityBlockouts.ts';
import { MeshBuilder, rngFrom, tint, type V3 } from './proceduralKit.ts';
import { getAshlarWallGeometry, type WallPart } from './proceduralWall.ts';
import { sampleTerrainHeight } from './terrain.ts';
import { useIasosStore, type LightingPreset, type QualityPreset } from '../state/useIasosStore.ts';

/**
 * Western Harbour published mole dimensions from Baldıran & Görgülü 2023 (Höyük 12,
 * E11 / docs/IASOS_HARBOUR_SOURCE_2023.pdf Figs. 7 & 9, HB-01..11) aligned to
 * OSM way 361079721 (East Mole tower center x ≈ 29.7, z ≈ 579.3).
 */
export const HARBOUR_MOLE_METRICS = {
  eastMoleStartX: 85,
  eastMoleTipX: 30, // length = 55 m preserved above sea (HB-05)
  eastMoleLengthAboveWater: 55, // HB-05
  eastMoleSeabedLength: 65, // HB-06
  westMoleStartX: -137,
  westMoleStartZ: 558, // angled NW→SE per E11 p. 162, Figs. 7 & 9
  westMoleTipX: -24,
  westMoleTipZ: 580, // Math.hypot(113, 22) ≈ 115.1 m (HB-09)
  westMoleLength: 115, // HB-09
  moleBaseWidth: 20, // HB-07 & HB-10
  eastMoleTopWidth: 5, // HB-08
  entranceWidth: 54, // HB-04 (30 - (-24) = 54 m!)
  moleZ: 580,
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
  [392, 152],
  [254, 608],
  [194, 650],
  [118, 602],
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
 * Option B — Conjectural (Confidence D) Hellenistic/Roman Carian dressed ashlar
 * harbour-gate watch & signal tower crowning each molehead (limen kleistos hypothesis).
 * Distinct from the later medieval Byzantine buttressed rubble tower shown in Evidence Mode.
 */
function AncientHarbourMoleTower({
  position,
  rotationY = 0,
  mat,
  kit,
  brazierGeo,
  coalBedGeo,
  withLight,
  reducedMotion,
}: {
  position: [number, number, number];
  rotationY?: number;
  mat: (normal: THREE.Material, conf: Confidence) => THREE.Material;
  kit: MaterialKit;
  brazierGeo: THREE.BufferGeometry;
  coalBedGeo: THREE.BufferGeometry;
  withLight: boolean;
  reducedMotion: boolean;
}) {
  // Local +X faces INTO the mole, local -X faces the 54 m entrance channel!
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      {/* Battered dressed ashlar plinth (7.6 × 1.4 × 7.6 m) */}
      <mesh position={[0, 0.7, 0]} castShadow receiveShadow material={mat(kit.limestoneDark, 'D')}>
        <BeveledBox args={[7.6, 1.4, 7.6]} />
      </mesh>
      {/* Main square dressed ashlar tower shaft (6.8 × 6.0 × 6.8 m) */}
      <mesh position={[0, 4.4, 0]} castShadow receiveShadow material={mat(kit.limestoneWall, 'D')}>
        <BeveledBox args={[6.8, 6.0, 6.8]} />
      </mesh>
      {/* Mid-height stringcourse molding */}
      <mesh position={[0, 4.5, 0]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'D')}>
        <BeveledBox args={[7.15, 0.24, 7.15]} />
      </mesh>
      {/* Top molded cornice */}
      <mesh position={[0, 7.42, 0]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'D')}>
        <BeveledBox args={[7.45, 0.36, 7.45]} />
      </mesh>
      {/* Watch deck floor */}
      <mesh position={[0, 7.66, 0]} receiveShadow material={mat(kit.quayStone, 'D')}>
        <BeveledBox args={[6.6, 0.14, 6.6]} />
      </mesh>
      {/* Parapet walls around watch deck (4 sides + corner merlons) */}
      <mesh position={[0, 8.15, -3.12]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'D')}>
        <BeveledBox args={[7.0, 0.96, 0.52]} />
      </mesh>
      <mesh position={[0, 8.15, 3.12]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'D')}>
        <BeveledBox args={[7.0, 0.96, 0.52]} />
      </mesh>
      <mesh position={[-3.12, 8.15, 0]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'D')}>
        <BeveledBox args={[0.52, 0.96, 5.76]} />
      </mesh>
      <mesh position={[3.12, 8.15, 0]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'D')}>
        <BeveledBox args={[0.52, 0.96, 5.76]} />
      </mesh>
      {[
        [-3.12, -3.12],
        [3.12, -3.12],
        [-3.12, 3.12],
        [3.12, 3.12],
      ].map(([mx, mz], mi) => (
        <mesh key={`mt-merl-${mi}`} position={[mx, 8.82, mz]} castShadow material={mat(kit.limestoneTrim, 'D')}>
          <BeveledBox args={[0.78, 0.42, 0.78]} />
        </mesh>
      ))}
      {/* Channel-facing (local -X) narrow watch/signal embrasures */}
      {[-1.55, 1.55].map((ez, ei) => (
        <group key={`mt-emb-c-${ei}`} position={[-3.42, 5.9, ez]}>
          <mesh material={kit.darkRecess}>
            <boxGeometry args={[0.14, 1.25, 0.48]} />
          </mesh>
          <mesh position={[-0.04, 0.7, 0]} material={mat(kit.limestoneTrim, 'D')}>
            <BeveledBox args={[0.24, 0.18, 0.72]} />
          </mesh>
          <mesh position={[-0.04, -0.7, 0]} material={mat(kit.limestoneTrim, 'D')}>
            <BeveledBox args={[0.24, 0.18, 0.72]} />
          </mesh>
        </group>
      ))}
      {/* Seaward-facing (local +Z) signal embrasure */}
      <group position={[0, 5.9, 3.42]}>
        <mesh material={kit.darkRecess}>
          <boxGeometry args={[0.56, 1.35, 0.14]} />
        </mesh>
        <mesh position={[0, 0.74, 0.04]} material={mat(kit.limestoneTrim, 'D')}>
          <BeveledBox args={[0.82, 0.18, 0.24]} />
        </mesh>
      </group>
      {/* Harbour-side / mole-facing entrance doorway (local +X) */}
      <group position={[3.42, 2.55, 0]}>
        <mesh material={kit.darkRecess}>
          <boxGeometry args={[0.16, 2.3, 1.35]} />
        </mesh>
        <mesh position={[0.06, 0, -0.78]} castShadow material={mat(kit.limestoneTrim, 'D')}>
          <BeveledBox args={[0.26, 2.45, 0.24]} />
        </mesh>
        <mesh position={[0.06, 0, 0.78]} castShadow material={mat(kit.limestoneTrim, 'D')}>
          <BeveledBox args={[0.26, 2.45, 0.24]} />
        </mesh>
        <mesh position={[0.08, 1.28, 0]} castShadow material={mat(kit.limestoneTrim, 'D')}>
          <BeveledBox args={[0.3, 0.26, 1.88]} />
        </mesh>
      </group>
      {/* Low channel-facing cast-bronze chain-boom anchor ring & corbel (limen kleistos) */}
      <group position={[-3.82, 1.15, 0]}>
        <mesh castShadow material={mat(kit.limestoneTrim, 'D')}>
          <BeveledBox args={[0.42, 0.65, 0.85]} />
        </mesh>
        <mesh position={[-0.24, -0.04, 0]} rotation={[0, Math.PI / 2, 0]} castShadow material={kit.bronzeHardware}>
          <torusGeometry args={[0.34, 0.085, 12, 28]} />
        </mesh>
      </group>
      {/* Stone beacon plinth + Roman navigation brazier crowning the watch deck */}
      <mesh position={[-0.6, 8.0, 0.6]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'D')}>
        <BeveledBox args={[1.55, 0.56, 1.55]} />
      </mesh>
      <RomanBrazier
        position={[-0.6, 8.28, 0.6]}
        scale={1.35}
        kit={kit}
        brazierGeo={brazierGeo}
        coalBedGeo={coalBedGeo}
        withLight={withLight}
        lightIntensity={3.8}
        lightDistance={14}
        reducedMotion={reducedMotion}
      />
    </group>
  );
}

export interface MooredShipSpec {
  id: string;
  kind: 'oneraria' | 'lembos';
  x: number;
  z: number;
  rotY: number;
  furled?: boolean;
}

export interface SailingRouteSpec {
  id: string;
  kind: 'oneraria' | 'lembos';
  periodSec: number;
  phaseOffset: number;
  points: ReadonlyArray<readonly [number, number]>;
}

/** Moored vessels in verified deep water, kept clear of the incoming Western Harbour boat tour lane. */
export const MOORED_SHIPS: ReadonlyArray<MooredShipSpec> = [
  { id: 'wh-oneraria-1', kind: 'oneraria', x: -112, z: 195, rotY: 0.28, furled: true },
  { id: 'wh-oneraria-2', kind: 'oneraria', x: -124, z: 305, rotY: -0.22, furled: true },
  { id: 'eh-oneraria-1', kind: 'oneraria', x: 428, z: 48, rotY: -0.45, furled: true },
  { id: 'wh-lembos-1', kind: 'lembos', x: -132, z: 260, rotY: 0.55, furled: true },
  { id: 'wh-lembos-2', kind: 'lembos', x: -145, z: 420, rotY: 1.05, furled: false },
  { id: 'eh-lembos-1', kind: 'lembos', x: 435, z: 120, rotY: -0.78, furled: false },
];

/** Five closed deep-water sailing loops (all points verified clear of shore & moles). */
export const SAILING_SHIP_ROUTES: ReadonlyArray<SailingRouteSpec> = [
  {
    id: 'sail-south-oneraria',
    kind: 'oneraria',
    periodSec: 165,
    phaseOffset: 0.12,
    points: [
      [20, 690],
      [200, 820],
      [420, 760],
      [510, 580],
      [340, 710],
      [120, 735],
    ],
  },
  {
    id: 'sail-east-bay-oneraria',
    kind: 'oneraria',
    periodSec: 150,
    phaseOffset: 0.35,
    points: [
      [465, -40],
      [530, 140],
      [535, 360],
      [485, 470],
      [450, 260],
      [445, 70],
    ],
  },
  {
    id: 'sail-east-gulf-oneraria',
    kind: 'oneraria',
    periodSec: 190,
    phaseOffset: 0.68,
    points: [
      [520, -70],
      [610, 150],
      [600, 420],
      [520, 610],
      [470, 380],
      [480, 100],
    ],
  },
  {
    id: 'sail-west-bay-lembos',
    kind: 'lembos',
    periodSec: 95,
    phaseOffset: 0.22,
    points: [
      [-118, 225],
      [-108, 340],
      [-108, 455],
      [-142, 460],
      [-152, 345],
      [-140, 230],
    ],
  },
  {
    id: 'sail-south-bay-lembos',
    kind: 'lembos',
    periodSec: 120,
    phaseOffset: 0.52,
    points: [
      [10, 650],
      [125, 760],
      [275, 755],
      [190, 845],
      [35, 815],
      [-45, 720],
    ],
  },
];

function RomanOneraria({
  kit,
  hullGeo,
  sailGeo,
  amphoraGeo,
  wakeMat,
  furled = false,
  moving = false,
}: {
  kit: MaterialKit;
  hullGeo: THREE.BufferGeometry;
  sailGeo: THREE.BufferGeometry;
  amphoraGeo: THREE.BufferGeometry;
  wakeMat?: THREE.Material;
  furled?: boolean;
  moving?: boolean;
}) {
  return (
    <group>
      {/* Solid watertight hull with upward-facing deck & proud 1.65 m freeboard */}
      <mesh geometry={hullGeo} castShadow receiveShadow material={kit.timberDark} />
      {/* Aft deckhouse / captain's cabin (tugurium) */}
      <mesh position={[0, 1.92, -3.55]} castShadow receiveShadow material={kit.timberCeiling}>
        <BeveledBox args={[2.35, 1.15, 2.55]} bevel={0.05} />
      </mesh>
      <mesh position={[0, 2.56, -3.55]} castShadow material={kit.terracottaRoof}>
        <BeveledBox args={[2.62, 0.14, 2.82]} bevel={0.03} />
      </mesh>
      {/* Central cargo hatch coaming + deck amphora cluster */}
      <mesh position={[0, 1.44, 1.55]} castShadow receiveShadow material={kit.timberCeiling}>
        <BeveledBox args={[1.95, 0.38, 2.45]} bevel={0.04} />
      </mesh>
      {[-0.45, 0.0, 0.45].map((ax, ai) => (
        <mesh key={`s-amp-${ai}`} position={[ax, 1.28, 3.25 + (ai === 1 ? 0.35 : 0)]} scale={[0.78, 0.78, 0.78]} geometry={amphoraGeo} castShadow material={kit.terracottaRoof} />
      ))}
      {/* Twin steering oars (gubernacula) mounted snugly on port & starboard stern quarters */}
      {([-1, 1] as const).map((side) => (
        <group key={`oar-${side}`} position={[side * 1.48, 1.05, -4.55]} rotation={[0.52, 0, side * -0.18]}>
          <mesh castShadow material={kit.timberDark}>
            <cylinderGeometry args={[0.065, 0.05, 3.3, 8]} />
          </mesh>
          <mesh position={[0, -1.6, 0]} material={kit.timberCeiling}>
            <BeveledBox args={[0.10, 1.15, 0.42]} bevel={0.02} />
          </mesh>
        </group>
      ))}
      {/* Deck-stepped mast, yardarm & rigging stays */}
      <mesh position={[0, 4.75, 0.15]} castShadow material={kit.timberDark}>
        <cylinderGeometry args={[0.12, 0.19, 7.3, 10]} />
      </mesh>
      <mesh position={[0, 6.9, 0.25]} rotation={[0, 0, Math.PI / 2]} castShadow material={kit.timberDark}>
        <cylinderGeometry args={[0.075, 0.085, 6.6, 8]} />
      </mesh>
      {/* Forestay & backstay ropes anchored from masthead (0, 7.85, 0.15) to bow stemhead & stern post */}
      <mesh position={[0, 4.875, 3.20]} rotation={[-0.798, 0, 0]} material={kit.linenCanopy}>
        <cylinderGeometry args={[0.048, 0.048, 8.52, 8]} />
      </mesh>
      <mesh position={[0, 4.925, -2.85]} rotation={[0.798, 0, 0]} material={kit.linenCanopy}>
        <cylinderGeometry args={[0.048, 0.048, 8.38, 8]} />
      </mesh>
      {furled ? (
        <mesh position={[0, 6.72, 0.34]} rotation={[0, 0, Math.PI / 2]} castShadow material={kit.linenCanopy}>
          <cylinderGeometry args={[0.20, 0.22, 6.1, 10]} />
        </mesh>
      ) : (
        <mesh position={[0, 5.0, 0.38]} geometry={sailGeo} castShadow material={kit.linenCanopy} />
      )}
      {/* Trailing V-wake on moving ships */}
      {moving && wakeMat && (
        <mesh position={[0, 0.06, -9.8]} rotation={[-Math.PI / 2, 0, 0]} material={wakeMat}>
          <planeGeometry args={[5.8, 12.5]} />
        </mesh>
      )}
    </group>
  );
}

function RomanLembos({
  kit,
  hullGeo,
  sailGeo,
  wakeMat,
  furled = false,
  moving = false,
}: {
  kit: MaterialKit;
  hullGeo: THREE.BufferGeometry;
  sailGeo: THREE.BufferGeometry;
  wakeMat?: THREE.Material;
  furled?: boolean;
  moving?: boolean;
}) {
  return (
    <group>
      <mesh geometry={hullGeo} castShadow receiveShadow material={kit.timberDark} />
      {/* Transverse rowing thwarts / bench */}
      <mesh position={[0, 0.68, -0.7]} receiveShadow material={kit.timberCeiling}>
        <BeveledBox args={[1.65, 0.08, 0.42]} bevel={0.018} />
      </mesh>
      <mesh position={[0, 0.68, 1.05]} receiveShadow material={kit.timberCeiling}>
        <BeveledBox args={[1.42, 0.08, 0.40]} bevel={0.018} />
      </mesh>
      {/* Stern steering oar mounted snugly on starboard quarter */}
      <mesh position={[0.72, 0.56, -2.25]} rotation={[0.56, 0, -0.22]} castShadow material={kit.timberDark}>
        <cylinderGeometry args={[0.04, 0.032, 2.0, 6]} />
      </mesh>
      {/* Short coastal mast + spritsail/square sail */}
      <mesh position={[0, 2.45, 0.15]} castShadow material={kit.timberDark}>
        <cylinderGeometry args={[0.065, 0.095, 3.9, 8]} />
      </mesh>
      <mesh position={[0, 3.65, 0.22]} rotation={[0, 0, Math.PI / 2]} castShadow material={kit.timberDark}>
        <cylinderGeometry args={[0.042, 0.048, 3.2, 6]} />
      </mesh>
      {furled ? (
        <mesh position={[0, 3.55, 0.26]} rotation={[0, 0, Math.PI / 2]} castShadow material={kit.linenCanopy}>
          <cylinderGeometry args={[0.11, 0.12, 2.9, 8]} />
        </mesh>
      ) : (
        <mesh position={[0, 2.65, 0.30]} scale={[0.52, 0.52, 0.52]} geometry={sailGeo} castShadow material={kit.linenCanopy} />
      )}
      {moving && wakeMat && (
        <mesh position={[0, 0.05, -5.6]} rotation={[-Math.PI / 2, 0, 0]} material={wakeMat}>
          <planeGeometry args={[2.8, 6.8]} />
        </mesh>
      )}
    </group>
  );
}

function createWakeTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const W = 128;
  const H = 256;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, W, H);
  // Subtle V-wake fanning backward from bow/stern (+Y top of canvas sits closest to stern)
  const gradL = ctx.createLinearGradient(0, 0, 0, H);
  gradL.addColorStop(0, 'rgba(235, 244, 248, 0.52)');
  gradL.addColorStop(0.55, 'rgba(220, 236, 244, 0.18)');
  gradL.addColorStop(1, 'rgba(220, 236, 244, 0.0)');
  ctx.strokeStyle = gradL;
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(W * 0.42, 6);
  ctx.quadraticCurveTo(W * 0.24, H * 0.48, W * 0.08, H - 8);
  ctx.moveTo(W * 0.58, 6);
  ctx.quadraticCurveTo(W * 0.76, H * 0.48, W * 0.92, H - 8);
  ctx.stroke();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function MaritimeFleet({
  kit,
  shipHullGeo,
  fishingHullGeo,
  sailGeo,
  amphoraGeo,
  reducedMotion,
}: {
  kit: MaterialKit;
  shipHullGeo: THREE.BufferGeometry;
  fishingHullGeo: THREE.BufferGeometry;
  sailGeo: THREE.BufferGeometry;
  amphoraGeo: THREE.BufferGeometry;
  reducedMotion: boolean;
}) {
  const mooredRefs = useRef<Array<THREE.Group | null>>([]);
  const sailingRefs = useRef<Array<THREE.Group | null>>([]);

  const routes = useMemo(
    () =>
      SAILING_SHIP_ROUTES.map((r) => ({
        ...r,
        curve: new THREE.CatmullRomCurve3(
          r.points.map(([x, z]) => new THREE.Vector3(x, 0.0, z)),
          true,
          'centripetal'
        ),
      })),
    []
  );

  const wakeTex = useMemo(() => createWakeTexture(), []);
  const wakeMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: wakeTex ?? undefined,
        color: '#eef6f8',
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    [wakeTex]
  );

  useEffect(() => {
    return () => {
      wakeTex?.dispose();
      wakeMat.dispose();
    };
  }, [wakeTex, wakeMat]);

  const scratchPos = useMemo(() => new THREE.Vector3(), []);
  const scratchTan = useMemo(() => new THREE.Vector3(), []);
  const simTimeRef = useRef(0);

  useFrame((_state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.1);
    if (!reducedMotion) simTimeRef.current += dt;
    const t = simTimeRef.current;

    for (let i = 0; i < MOORED_SHIPS.length; i++) {
      const g = mooredRefs.current[i];
      if (!g) continue;
      const spec = MOORED_SHIPS[i];
      const ph = i * 1.73;
      g.position.set(spec.x, 0.06 + Math.sin(t * 1.15 + ph) * 0.07, spec.z);
      g.rotation.set(
        Math.sin(t * 0.92 + ph) * 0.018,
        spec.rotY,
        Math.cos(t * 1.05 + ph) * 0.028
      );
    }

    for (let i = 0; i < routes.length; i++) {
      const g = sailingRefs.current[i];
      if (!g) continue;
      const r = routes[i];
      const u = (r.phaseOffset + t / r.periodSec) % 1;
      r.curve.getPointAt(u, scratchPos);
      r.curve.getTangentAt(u, scratchTan);
      const ph = i * 2.17;
      g.position.set(scratchPos.x, 0.08 + Math.sin(t * 1.3 + ph) * 0.10, scratchPos.z);
      // Orient ship strictly bow-first along travel tangent (+Z is bow in hull geometry)
      g.rotation.set(
        Math.sin(t * 1.1 + ph) * 0.022,
        Math.atan2(scratchTan.x, scratchTan.z),
        Math.cos(t * 1.2 + ph) * 0.032
      );
    }
  });

  return (
    <group name="iasos-maritime-fleet">
      {MOORED_SHIPS.map((spec, i) => (
        <group
          key={spec.id}
          ref={(el) => {
            mooredRefs.current[i] = el;
          }}
          position={[spec.x, 0.06, spec.z]}
          rotation={[0, spec.rotY, 0]}
        >
          {spec.kind === 'oneraria' ? (
            <RomanOneraria
              kit={kit}
              hullGeo={shipHullGeo}
              sailGeo={sailGeo}
              amphoraGeo={amphoraGeo}
              furled={spec.furled}
            />
          ) : (
            <RomanLembos
              kit={kit}
              hullGeo={fishingHullGeo}
              sailGeo={sailGeo}
              furled={spec.furled}
            />
          )}
        </group>
      ))}
      {routes.map((r, i) => (
        <group
          key={r.id}
          ref={(el) => {
            sailingRefs.current[i] = el;
          }}
        >
          {r.kind === 'oneraria' ? (
            <RomanOneraria
              kit={kit}
              hullGeo={shipHullGeo}
              sailGeo={sailGeo}
              amphoraGeo={amphoraGeo}
              wakeMat={wakeMat}
              moving
            />
          ) : (
            <RomanLembos
              kit={kit}
              hullGeo={fishingHullGeo}
              sailGeo={sailGeo}
              wakeMat={wakeMat}
              moving
            />
          )}
        </group>
      ))}
    </group>
  );
}

/**
 * Eroded ancient limestone rubble-masonry ruins for the mainland Isthmus Gate (WAL-08):
 * 22×22 m inner court, 3.0 m × 21.5 m walls, stepped hand-hewn courses with zero
 * overlapping sharp box corners, plus instanced fallen talus boulders along the footings.
 */
function IsthmusGateRuins({
  kit,
  mat,
  qualityPreset,
}: {
  kit: MaterialKit;
  mat: (base: THREE.Material, conf: Confidence) => THREE.Material;
  qualityPreset: QualityPreset;
}) {
  const gx = 18;
  const gz = -142;
  const gy = sampleTerrainHeight(gx, gz);
  const c = FORTIFICATION_METRICS.isthmusCourtSize; // 22.0 m inner court
  const wt = FORTIFICATION_METRICS.isthmusWallT; // 3.0 m thick
  const wl = FORTIFICATION_METRICS.isthmusWallLen; // 21.5 m side wall length

  const { wallsGeo, rubbleGeo, rubbleItems } = useMemo(() => {
    const b = new MeshBuilder();
    const rng = rngFrom(88421);
    const UP: V3 = [0, 1, 0];

    const addRuinedWall = (
      x0: number,
      z0: number,
      x1: number,
      z1: number,
      thickness: number,
      baseTopH: number,
      taperStart: boolean,
      taperEnd: boolean
    ) => {
      const dx = x1 - x0;
      const dz = z1 - z0;
      const L = Math.hypot(dx, dz);
      const t: V3 = [dx / L, 0, dz / L];
      const n: V3 = [-dz / L, 0, dx / L];
      const courseH = 0.44;
      const yMin = -1.6;
      const maxK = Math.ceil((baseTopH + 0.5) / courseH);
      for (let k = Math.floor(yMin / courseH); k < maxK; k++) {
        const yb = k * courseH;
        const yt = yb + courseH;
        let s = 0;
        while (s < L - 0.15) {
          const bLen = Math.min(L - s, 1.05 + rng() * 0.95);
          const sMid = s + bLen * 0.5;
          const distEdge = Math.min(
            taperStart ? sMid : 99,
            taperEnd ? L - sMid : 99
          );
          const ruinDrop =
            (Math.sin(sMid * 0.47 + x0 * 0.13) * 0.36 +
              Math.cos(sMid * 0.91 - z0 * 0.19) * 0.22) *
            (yb > 1.4 ? 1 : 0);
          const edgeDrop = distEdge < 3.6 ? (1 - distEdge / 3.6) * 0.85 : 0;
          const localTop = baseTopH + ruinDrop - edgeDrop;
          if (yb > localTop) {
            s += bLen;
            continue;
          }
          if (yb > localTop - courseH && rng() < 0.28) {
            s += bLen;
            continue;
          }
          const damp = Math.max(0, 1 - Math.max(0, yb + 0.15) / 1.55);
          const isCap = yt > localTop - 0.18;
          const baseCol: V3 =
            rng() < 0.26
              ? [0.74, 0.72, 0.67]
              : rng() > 0.82
                ? [0.68, 0.62, 0.53]
                : [0.82, 0.78, 0.70];
          const col = tint(baseCol, rng, 0.18, 0.08);
          const kDark = (1 - damp * 0.36) * (isCap ? 0.90 : 1.0);
          b.setColor(col[0] * kDark, col[1] * kDark * (isCap ? 0.99 : 1), col[2] * kDark * (0.96 - damp * 0.05));
          const cx = x0 + t[0] * sMid + n[0] * ((rng() - 0.5) * 0.05);
          const cz = z0 + t[2] * sMid + n[2] * ((rng() - 0.5) * 0.05);
          b.obox(
            [cx, yb + courseH * 0.5, cz],
            t,
            UP,
            n,
            bLen * 0.5 + 0.01,
            courseH * 0.5 + 0.01,
            thickness * 0.5 + (rng() - 0.5) * 0.06,
            { rng, jitter: isCap ? 0.058 : 0.032 }
          );
          s += bLen;
        }
      }
    };

    const sideX = c / 2 + wt / 2; // ±12.5 m
    // Flanking west & east walls (exact outer-to-outer length wl = 21.5 m)
    addRuinedWall(-sideX, -wl * 0.5, -sideX, wl * 0.5, wt, 2.95, true, true);
    addRuinedWall(sideX, -wl * 0.5, sideX, wl * 0.5, wt, 3.05, true, true);
    // Front & rear wings trimmed strictly inside flanking walls (zero overlapping corners!)
    const wingOuter = c / 2; // 11.0 m inner face
    const wingInner = 3.4; // wide central arrival passage (6.8 m clear)
    addRuinedWall(-wingOuter, -c / 2, -wingInner, -c / 2, wt, 2.7, false, true);
    addRuinedWall(wingInner, -c / 2, wingOuter, -c / 2, wt, 2.65, true, false);
    addRuinedWall(-wingOuter, c / 2, -wingInner, c / 2, wt, 2.8, false, true);
    addRuinedWall(wingInner, c / 2, wingOuter, c / 2, wt, 2.6, true, false);

    // Tumbled talus rubble & fallen limestone blocks nestled along wall footings and broken ends
    const talus: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; rx: number; ry: number; rz: number; tone: [number, number, number] }> = [];
    const wallRuns: Array<[number, number, number, number]> = [
      [-sideX, -wl * 0.5, -sideX, wl * 0.5],
      [sideX, -wl * 0.5, sideX, wl * 0.5],
      [-wingOuter, -c / 2, -wingInner, -c / 2],
      [wingInner, -c / 2, wingOuter, -c / 2],
      [-wingOuter, c / 2, -wingInner, c / 2],
      [wingInner, c / 2, wingOuter, c / 2],
    ];
    for (let i = 0; i < 92; i++) {
      const run = wallRuns[i % wallRuns.length];
      const u = rng();
      const side = rng() < 0.5 ? -1 : 1;
      const dx = run[2] - run[0];
      const dz = run[3] - run[1];
      const L = Math.hypot(dx, dz) || 1;
      const nx = -dz / L;
      const nz = dx / L;
      const off = side * (wt * 0.52 + 0.15 + rng() * 1.45);
      const sx = 0.28 + rng() * 0.62;
      const sy = 0.18 + rng() * 0.34;
      const sz = 0.26 + rng() * 0.56;
      const shade = 0.68 + rng() * 0.26;
      talus.push({
        x: run[0] + dx * u + nx * off,
        y: -0.04 + sy * 0.25 + rng() * 0.12,
        z: run[1] + dz * u + nz * off,
        sx,
        sy,
        sz,
        rx: (rng() - 0.5) * 0.5,
        ry: rng() * Math.PI * 2,
        rz: (rng() - 0.5) * 0.5,
        tone: [shade * 1.02, shade * 0.98, shade * 0.89],
      });
    }

    return {
      wallsGeo: b.build(),
      rubbleGeo: createDisplacedBoulderGeometry(211),
      rubbleItems: talus,
    };
  }, [c, wt, wl]);

  useEffect(() => {
    return () => {
      wallsGeo.dispose();
      rubbleGeo.dispose();
    };
  }, [wallsGeo, rubbleGeo]);

  const rubbleRef = useRef<THREE.InstancedMesh>(null);
  useEffect(() => {
    const mesh = rubbleRef.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    for (let i = 0; i < rubbleItems.length; i++) {
      const it = rubbleItems[i];
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(it.rx, it.ry, it.rz);
      dummy.scale.set(it.sx, it.sy, it.sz);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      color.setRGB(it.tone[0], it.tone[1], it.tone[2]);
      mesh.setColorAt(i, color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [rubbleItems]);

  return (
    <group name="isthmus-gate-wal08" position={[gx, gy, gz]} rotation={[0, -Math.PI * 0.22, 0]}>
      <mesh
        geometry={wallsGeo}
        castShadow
        receiveShadow
        material={mat(kit.masonryLimestone, 'B')}
      />
      <instancedMesh
        ref={rubbleRef}
        args={[rubbleGeo, undefined, rubbleItems.length]}
        castShadow={qualityPreset === 'high'}
        receiveShadow
        material={kit.boulderRock}
      />
    </group>
  );
}

/**
 * 2-draw-call organic rubble-mound breakwater armour boulders + weathered cyclopean causeway
 * stones wrapping both Western Harbour moles and molehead tower foundations.
 */
function BreakwaterRubbleMound({
  kit,
  qualityPreset,
  isRoman,
}: {
  kit: MaterialKit;
  qualityPreset: QualityPreset;
  isRoman: boolean;
}) {
  const { boulderGeo, stoneGeo, boulders, causeway } = useMemo(() => {
    const rng = rngFrom(51427);
    const armours: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; rx: number; ry: number; rz: number; tone: [number, number, number] }> = [];
    const slabs: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; rx: number; ry: number; rz: number; tone: [number, number, number] }> = [];

    const populateMole = (
      x0: number,
      z0: number,
      x1: number,
      z1: number,
      stepArmour: number,
      stepSlab: number
    ) => {
      const dx = x1 - x0;
      const dz = z1 - z0;
      const L = Math.hypot(dx, dz);
      const ux = dx / L;
      const uz = dz / L;
      const nx = -uz;
      const nz = ux;
      const yaw = Math.atan2(ux, uz);
      const topShift = isRoman ? 0 : -0.82;

      const count = Math.floor(L / stepArmour);
      for (let i = 0; i <= count; i++) {
        const s = (i / Math.max(1, count)) * L;
        const bx = x0 + ux * s;
        const bz = z0 + uz * s;
        for (const side of [-1, 1]) {
          // Tier 1: wet waterline armour boulder skirt (darker wet coastal limestone)
          const off1 = side * (2.85 + rng() * 2.35);
          const sc1 = 0.95 + rng() * 1.25;
          const wet = 0.44 + rng() * 0.16;
          armours.push({
            x: bx + nx * off1 + (rng() - 0.5) * 0.85,
            y: -0.32 + rng() * 0.58 + topShift * 0.45,
            z: bz + nz * off1 + (rng() - 0.5) * 0.85,
            sx: sc1 * (0.9 + rng() * 0.45),
            sy: sc1 * (0.55 + rng() * 0.35),
            sz: sc1 * (0.85 + rng() * 0.45),
            rx: (rng() - 0.5) * 0.5,
            ry: rng() * Math.PI * 2,
            rz: (rng() - 0.5) * 0.5,
            tone: [wet * 0.92, wet * 0.95, wet * 0.98],
          });

          // Tier 2: mid-slope coastal armour rock
          if (rng() < 0.82) {
            const off2 = side * (1.85 + rng() * 1.75);
            const sc2 = 0.72 + rng() * 0.92;
            const mid = 0.62 + rng() * 0.22;
            armours.push({
              x: bx + nx * off2 + (rng() - 0.5) * 0.65,
              y: 0.16 + rng() * 0.72 + topShift * 0.7,
              z: bz + nz * off2 + (rng() - 0.5) * 0.65,
              sx: sc2 * (0.88 + rng() * 0.4),
              sy: sc2 * (0.52 + rng() * 0.32),
              sz: sc2 * (0.88 + rng() * 0.4),
              rx: (rng() - 0.5) * 0.45,
              ry: rng() * Math.PI * 2,
              rz: (rng() - 0.5) * 0.45,
              tone: [mid * 1.02, mid * 0.98, mid * 0.90],
            });
          }

          // Tier 3: upper irregular shoulder rock framing the ancient causeway
          if (isRoman && rng() < 0.55) {
            const off3 = side * (1.32 + rng() * 1.08);
            const sc3 = 0.52 + rng() * 0.62;
            const hi = 0.76 + rng() * 0.20;
            armours.push({
              x: bx + nx * off3 + (rng() - 0.5) * 0.45,
              y: 0.62 + rng() * 0.62,
              z: bz + nz * off3 + (rng() - 0.5) * 0.45,
              sx: sc3 * (0.9 + rng() * 0.35),
              sy: sc3 * (0.48 + rng() * 0.28),
              sz: sc3 * (0.9 + rng() * 0.35),
              rx: (rng() - 0.5) * 0.35,
              ry: rng() * Math.PI * 2,
              rz: (rng() - 0.5) * 0.35,
              tone: [hi * 1.04, hi * 0.99, hi * 0.89],
            });
          }
        }
      }

      if (isRoman) {
        const sCount = Math.floor(L / stepSlab);
        for (let i = 0; i < sCount; i++) {
          const s = (i + 0.5) * stepSlab + (rng() - 0.5) * 0.35;
          const off = (rng() - 0.5) * 0.55;
          const st = 0.72 + rng() * 0.24;
          slabs.push({
            x: x0 + ux * s + nx * off,
            y: 1.02 + rng() * 0.24,
            z: z0 + uz * s + nz * off,
            sx: 1.9 + rng() * 1.15,
            sy: 0.36 + rng() * 0.22,
            sz: 1.45 + rng() * 0.9,
            rx: (rng() - 0.5) * 0.14,
            ry: yaw + (rng() - 0.5) * 0.16,
            rz: (rng() - 0.5) * 0.14,
            tone: [st * 1.03, st * 0.98, st * 0.88],
          });
        }
      }
    };

    populateMole(33, 580, 104, 580, 2.75, 1.85);
    populateMole(-158, 554, -27, 580, 3.15, 2.05);

    // Riprap boulder rings protecting both molehead watchtower piers
    for (const [px, pz] of [
      [31.5, 580],
      [-25.5, 580],
    ]) {
      for (let i = 0; i < 24; i++) {
        const ang = (i / 24) * Math.PI * 2 + (rng() - 0.5) * 0.22;
        const rad = 5.1 + rng() * 2.9;
        const sc = 0.85 + rng() * 1.15;
        const wet = i % 2 === 0 ? 0.48 + rng() * 0.16 : 0.68 + rng() * 0.18;
        armours.push({
          x: px + Math.cos(ang) * rad,
          y: (i % 2 === 0 ? -0.25 : 0.28) + rng() * 0.42,
          z: pz + Math.sin(ang) * rad,
          sx: sc * (0.9 + rng() * 0.4),
          sy: sc * (0.55 + rng() * 0.3),
          sz: sc * (0.9 + rng() * 0.4),
          rx: (rng() - 0.5) * 0.45,
          ry: rng() * Math.PI * 2,
          rz: (rng() - 0.5) * 0.45,
          tone: [wet * 0.96, wet * 0.96, wet * 0.94],
        });
      }
    }

    const slabGeo = new THREE.BoxGeometry(1, 1, 1, 2, 1, 2);
    const sp = slabGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < sp.count; i++) {
      const vx = sp.getX(i);
      const vy = sp.getY(i);
      const vz = sp.getZ(i);
      const h = Math.sin(vx * 7.3 + vz * 5.1 + vy * 3.7) * 0.06;
      sp.setXYZ(i, vx * (1 + h * 0.8), vy * (1 + h * 0.5), vz * (1 + h * 0.8));
    }
    slabGeo.computeVertexNormals();

    return {
      boulderGeo: createDisplacedBoulderGeometry(191),
      stoneGeo: slabGeo,
      boulders: armours,
      causeway: slabs,
    };
  }, [isRoman]);

  useEffect(() => {
    return () => {
      boulderGeo.dispose();
      stoneGeo.dispose();
    };
  }, [boulderGeo, stoneGeo]);

  const armourRef = useRef<THREE.InstancedMesh>(null);
  const causewayRef = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    if (armourRef.current) {
      for (let i = 0; i < boulders.length; i++) {
        const it = boulders[i];
        dummy.position.set(it.x, it.y, it.z);
        dummy.rotation.set(it.rx, it.ry, it.rz);
        dummy.scale.set(it.sx, it.sy, it.sz);
        dummy.updateMatrix();
        armourRef.current.setMatrixAt(i, dummy.matrix);
        color.setRGB(it.tone[0], it.tone[1], it.tone[2]);
        armourRef.current.setColorAt(i, color);
      }
      armourRef.current.instanceMatrix.needsUpdate = true;
      if (armourRef.current.instanceColor) armourRef.current.instanceColor.needsUpdate = true;
    }
    if (causewayRef.current) {
      for (let i = 0; i < causeway.length; i++) {
        const it = causeway[i];
        dummy.position.set(it.x, it.y, it.z);
        dummy.rotation.set(it.rx, it.ry, it.rz);
        dummy.scale.set(it.sx, it.sy, it.sz);
        dummy.updateMatrix();
        causewayRef.current.setMatrixAt(i, dummy.matrix);
        color.setRGB(it.tone[0], it.tone[1], it.tone[2]);
        causewayRef.current.setColorAt(i, color);
      }
      causewayRef.current.instanceMatrix.needsUpdate = true;
      if (causewayRef.current.instanceColor) causewayRef.current.instanceColor.needsUpdate = true;
    }
  }, [boulders, causeway]);

  return (
    <group name="harbour-rubble-breakwaters">
      <instancedMesh
        ref={armourRef}
        args={[boulderGeo, undefined, boulders.length]}
        castShadow={qualityPreset === 'high'}
        receiveShadow
        material={kit.boulderRock}
      />
      {isRoman && causeway.length > 0 && (
        <instancedMesh
          ref={causewayRef}
          args={[stoneGeo, undefined, causeway.length]}
          receiveShadow
          material={kit.limestoneDark}
        />
      )}
    </group>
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
  const fishingHullGeo = useMemo(() => createRomanFishingBoatGeometry(), []);
  const sailGeo = useMemo(() => createBillowingSailGeometry(5.4, 3.5), []);
  const amphoraGeo = useMemo(() => createAmphoraGeometry(), []);
  const brazierGeo = useMemo(() => createBronzeBrazierGeometry(), []);
  const coalBedGeo = useMemo(() => createBrazierCoalBedGeometry(), []);
  const mausRoofGeo = useMemo(() => createWeatheredGableRoofGeometry(8.0, 10.8, 2.0, 0.42, 517), []);
  const mausPedGeo = useMemo(
    () => weatherGeometryVertices(createPedimentTriangleGeometry(7.7, 1.9, 0.48), 0.018, 0.018, 521),
    []
  );
  const mausColBaseGeo = useMemo(() => createAtticBaseGeometry(), []);
  const mausColShaftGeo = useMemo(() => createEntasisColumnShaftGeometry(3.4), []);
  const mausColCapGeo = useMemo(() => createCorinthianCapitalGeometry(0.46), []);
  const mausPorticoRoofNS = useMemo(
    () => createSlopedTiledRoofSlabGeometry(40.4, 4.6, 1.05, 0.35, 0.24, 24, 6, 541),
    []
  );
  const mausPorticoRoofEW = useMemo(
    () => createSlopedTiledRoofSlabGeometry(40.0, 4.6, 1.05, 0.35, 0.24, 24, 6, 577),
    []
  );
  const aqArchGeo = useMemo(() => createRomanArchBayGeometry(9.0, 2.0, 7.4, 9.2, 1.6), []);
  const mausArchGeo = useMemo(
    () => weatherGeometryVertices(createRomanArchBayGeometry(4.0, 0.85, 2.85, 3.55, 0.72), 0.018, 0.018, 593),
    []
  );
  const mausImbrexGeo = useMemo(() => new THREE.CylinderGeometry(0.11, 0.125, 0.72, 6, 1, false, 0, Math.PI), []);
  const mausTalusGeo = useMemo(() => createDisplacedBoulderGeometry(257), []);

  // Instanced 4-sided inner courtyard arches (35 bays, 1 draw call), 6 Corinthian columns,
  // weathered ridge/eave imbrex cover tiles & grounded talus stones
  const mausArchRef = useRef<THREE.InstancedMesh>(null);
  const mausBaseRef = useRef<THREE.InstancedMesh>(null);
  const mausShaftRef = useRef<THREE.InstancedMesh>(null);
  const mausCapRef = useRef<THREE.InstancedMesh>(null);
  const mausRoofTileRef = useRef<THREE.InstancedMesh>(null);
  const mausTalusRef = useRef<THREE.InstancedMesh>(null);

  const mausRoofTileItems = useMemo(() => {
    const rng = rngFrom(61877);
    const items: Array<{ x: number; y: number; z: number; rx: number; ry: number; rz: number; sx: number; sy: number; sz: number; tone: [number, number, number] }> = [];
    const pushTile = (x: number, y: number, z: number, ry: number, tilt: number) => {
      const shade = 0.68 + rng() * 0.34;
      items.push({
        x: x + (rng() - 0.5) * 0.06,
        y: y + (rng() - 0.5) * 0.035,
        z: z + (rng() - 0.5) * 0.06,
        rx: tilt + (rng() - 0.5) * 0.08,
        ry: ry + (rng() - 0.5) * 0.09,
        rz: (rng() - 0.5) * 0.09,
        sx: 0.92 + rng() * 0.24,
        sy: 0.85 + rng() * 0.32,
        sz: 0.9 + rng() * 0.22,
        tone: [shade * 1.06, shade * 0.94, shade * 0.84],
      });
    };
    // Eave cover tiles along N, S, W, E portico roofs
    for (let i = -18; i <= 18; i++) {
      pushTile(i * 1.05, 4.38, -19.55, Math.PI, Math.PI / 2 - 0.14);
      pushTile(i * 1.05, 4.38, 19.55, 0, Math.PI / 2 - 0.14);
      pushTile(-15.55, 4.38, i * 1.02, -Math.PI / 2, Math.PI / 2 - 0.14);
      pushTile(15.55, 4.38, i * 1.02, Math.PI / 2, Math.PI / 2 - 0.14);
    }
    // Uneven ridge cap tiles along temple roof
    for (let i = -5; i <= 5; i++) {
      pushTile(i * 0.98, 9.08, 0, Math.PI / 2, Math.PI / 2);
    }
    return items;
  }, []);

  const mausTalusItems = useMemo(() => {
    const rng = rngFrom(64123);
    const out: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; rx: number; ry: number; rz: number; tone: number }> = [];
    for (let i = 0; i < 36; i++) {
      const side = i % 4;
      const along = (rng() - 0.5) * 38;
      const x = side === 0 ? -20.5 - rng() * 1.2 : side === 1 ? 20.5 + rng() * 1.2 : along;
      const z = side === 2 ? -24.5 - rng() * 1.2 : side === 3 ? 24.5 + rng() * 1.2 : along * 1.15;
      if (side === 1 && Math.abs(z) < 4.5) continue;
      const sc = 0.30 + rng() * 0.54;
      out.push({
        x,
        y: 0.04 + sc * 0.18 + rng() * 0.08,
        z,
        sx: sc * (0.88 + rng() * 0.48),
        sy: sc * (0.44 + rng() * 0.32),
        sz: sc * (0.82 + rng() * 0.44),
        rx: (rng() - 0.5) * 0.45,
        ry: rng() * Math.PI * 2,
        rz: (rng() - 0.5) * 0.45,
        tone: 0.64 + rng() * 0.28,
      });
    }
    return out;
  }, []);

  const mausArchTransforms = useMemo(() => {
    const list: Array<{ x: number; z: number; rotY: number }> = [];
    for (let i = 0; i < 9; i++) list.push({ x: -16 + i * 4, z: -19.4, rotY: 0 });
    for (let i = 0; i < 9; i++) list.push({ x: -16 + i * 4, z: 19.4, rotY: 0 });
    for (let i = 0; i < 9; i++) list.push({ x: -15.4, z: -16 + i * 4, rotY: Math.PI / 2 });
    for (const bz of [-16, -12, -8, -4, 4, 8, 12, 16]) {
      list.push({ x: 15.4, z: bz, rotY: Math.PI / 2 });
    }
    return list;
  }, []);

  const mausColPositions = useMemo(
    () => [
      { x: 4.4, z: -2.7 },
      { x: 4.4, z: -0.9 },
      { x: 4.4, z: 0.9 },
      { x: 4.4, z: 2.7 },
      { x: 2.4, z: -2.7 },
      { x: 2.4, z: 2.7 },
    ],
    []
  );

  useEffect(() => {
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    const rng = rngFrom(71231);
    if (mausArchRef.current) {
      mausArchTransforms.forEach((t, i) => {
        dummy.position.set(t.x, 0.16 + (rng() - 0.5) * 0.036, t.z);
        dummy.rotation.set((rng() - 0.5) * 0.016, t.rotY + (rng() - 0.5) * 0.014, (rng() - 0.5) * 0.016);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        mausArchRef.current!.setMatrixAt(i, dummy.matrix);
        const shade = 0.80 + rng() * 0.24;
        color.setRGB(shade * 1.02, shade * 0.99, shade * 0.93);
        mausArchRef.current!.setColorAt(i, color);
      });
      mausArchRef.current.instanceMatrix.needsUpdate = true;
      if (mausArchRef.current.instanceColor) mausArchRef.current.instanceColor.needsUpdate = true;
      mausArchRef.current.computeBoundingSphere();
    }
    const baseM = mausBaseRef.current;
    const shaftM = mausShaftRef.current;
    const capM = mausCapRef.current;
    mausColPositions.forEach((c, i) => {
      const ySettle = (rng() - 0.5) * 0.024;
      const tiltX = (rng() - 0.5) * 0.012;
      const tiltZ = (rng() - 0.5) * 0.012;
      const shade = 0.84 + rng() * 0.20;
      color.setRGB(shade * 1.01, shade * 0.99, shade * 0.95);
      if (baseM) {
        dummy.position.set(c.x, 2.16 + ySettle, c.z);
        dummy.rotation.set(tiltX, 0, tiltZ);
        dummy.scale.set(0.86, 1, 0.86);
        dummy.updateMatrix();
        baseM.setMatrixAt(i, dummy.matrix);
        baseM.setColorAt(i, color);
      }
      if (shaftM) {
        dummy.position.set(c.x, 2.46 + ySettle, c.z);
        dummy.rotation.set(tiltX, 0, tiltZ);
        dummy.scale.set(0.86, 1, 0.86);
        dummy.updateMatrix();
        shaftM.setMatrixAt(i, dummy.matrix);
        shaftM.setColorAt(i, color);
      }
      if (capM) {
        dummy.position.set(c.x, 5.86 + ySettle, c.z);
        dummy.rotation.set(tiltX, 0, tiltZ);
        dummy.scale.set(0.88, 1, 0.88);
        dummy.updateMatrix();
        capM.setMatrixAt(i, dummy.matrix);
        capM.setColorAt(i, color);
      }
    });
    for (const m of [baseM, shaftM, capM]) {
      if (m) {
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
        m.computeBoundingSphere();
      }
    }
    if (mausRoofTileRef.current) {
      mausRoofTileItems.forEach((it, i) => {
        dummy.position.set(it.x, it.y, it.z);
        dummy.rotation.set(it.rx, it.ry, it.rz);
        dummy.scale.set(it.sx, it.sy, it.sz);
        dummy.updateMatrix();
        mausRoofTileRef.current!.setMatrixAt(i, dummy.matrix);
        color.setRGB(it.tone[0], it.tone[1], it.tone[2]);
        mausRoofTileRef.current!.setColorAt(i, color);
      });
      mausRoofTileRef.current.instanceMatrix.needsUpdate = true;
      if (mausRoofTileRef.current.instanceColor) mausRoofTileRef.current.instanceColor.needsUpdate = true;
      mausRoofTileRef.current.computeBoundingSphere();
    }
    if (mausTalusRef.current) {
      mausTalusItems.forEach((it, i) => {
        dummy.position.set(it.x, it.y, it.z);
        dummy.rotation.set(it.rx, it.ry, it.rz);
        dummy.scale.set(it.sx, it.sy, it.sz);
        dummy.updateMatrix();
        mausTalusRef.current!.setMatrixAt(i, dummy.matrix);
        color.setRGB(it.tone * 1.02, it.tone * 0.98, it.tone * 0.90);
        mausTalusRef.current!.setColorAt(i, color);
      });
      mausTalusRef.current.instanceMatrix.needsUpdate = true;
      if (mausTalusRef.current.instanceColor) mausTalusRef.current.instanceColor.needsUpdate = true;
      mausTalusRef.current.computeBoundingSphere();
    }
  }, [mausArchTransforms, mausColPositions, mausRoofTileItems, mausTalusItems, isRoman]);
  const eastMoleGeo = useMemo(
    () =>
      createTrapezoidalMoleGeometry(
        HARBOUR_MOLE_METRICS.eastMoleLengthAboveWater,
        HARBOUR_MOLE_METRICS.moleBaseWidth,
        HARBOUR_MOLE_METRICS.eastMoleTopWidth,
        4.65
      ),
    []
  );
  const eastMoleAbutGeo = useMemo(
    () => createTrapezoidalMoleGeometry(24, HARBOUR_MOLE_METRICS.moleBaseWidth, HARBOUR_MOLE_METRICS.eastMoleTopWidth, 4.65),
    []
  );
  const westMoleMarineLen = useMemo(
    () =>
      Math.hypot(
        HARBOUR_MOLE_METRICS.westMoleTipX - HARBOUR_MOLE_METRICS.westMoleStartX,
        HARBOUR_MOLE_METRICS.westMoleTipZ - HARBOUR_MOLE_METRICS.westMoleStartZ
      ),
    []
  );
  const westMoleAngleY = useMemo(
    () =>
      -Math.atan2(
        HARBOUR_MOLE_METRICS.westMoleTipZ - HARBOUR_MOLE_METRICS.westMoleStartZ,
        HARBOUR_MOLE_METRICS.westMoleTipX - HARBOUR_MOLE_METRICS.westMoleStartX
      ),
    []
  );
  const westMoleGeo = useMemo(
    () =>
      createTrapezoidalMoleGeometry(
        westMoleMarineLen,
        HARBOUR_MOLE_METRICS.moleBaseWidth,
        6.0,
        4.65
      ),
    [westMoleMarineLen]
  );
  const westMoleAbutGeo = useMemo(
    () => createTrapezoidalMoleGeometry(32, HARBOUR_MOLE_METRICS.moleBaseWidth, 6.0, 4.65),
    []
  );

  useEffect(() => {
    return () => {
      wallLowerGeos.forEach((w) => w.geo.dispose());
      wallUpperGeos.forEach((w) => w.geo.dispose());
      bastionRoofGeo.dispose();
      warehouseRoofGeo.dispose();
      shipHullGeo.dispose();
      fishingHullGeo.dispose();
      sailGeo.dispose();
      amphoraGeo.dispose();
      brazierGeo.dispose();
      coalBedGeo.dispose();
      mausRoofGeo.dispose();
      mausPedGeo.dispose();
      mausColBaseGeo.dispose();
      mausColShaftGeo.dispose();
      mausColCapGeo.dispose();
      mausPorticoRoofNS.dispose();
      mausPorticoRoofEW.dispose();
      aqArchGeo.dispose();
      mausArchGeo.dispose();
      mausImbrexGeo.dispose();
      mausTalusGeo.dispose();
      eastMoleGeo.dispose();
      eastMoleAbutGeo.dispose();
      westMoleGeo.dispose();
      westMoleAbutGeo.dispose();
    };
  }, [
    wallLowerGeos,
    wallUpperGeos,
    bastionRoofGeo,
    warehouseRoofGeo,
    shipHullGeo,
    fishingHullGeo,
    sailGeo,
    amphoraGeo,
    brazierGeo,
    coalBedGeo,
    mausRoofGeo,
    mausPedGeo,
    mausColBaseGeo,
    mausColShaftGeo,
    mausColCapGeo,
    mausPorticoRoofNS,
    mausPorticoRoofEW,
    aqArchGeo,
    mausArchGeo,
    mausImbrexGeo,
    mausTalusGeo,
    eastMoleGeo,
    eastMoleAbutGeo,
    westMoleGeo,
    westMoleAbutGeo,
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

          {/* Documented Mainland Isthmus Gate (WAL-08, SW–NE oriented): weathered ruined ashlar court with tumbled talus */}
          <IsthmusGateRuins kit={kit} mat={mat} qualityPreset={qualityPreset} />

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
        {(() => {
          const eastY = isRoman ? -3.42 : -4.1; // Core tucked beneath organic boulder mound & causeway
          const westY = isRoman ? -3.42 : -4.9;
          const moleTopY = 1.45;
          const dxW = HARBOUR_MOLE_METRICS.westMoleTipX - HARBOUR_MOLE_METRICS.westMoleStartX;
          const dzW = HARBOUR_MOLE_METRICS.westMoleTipZ - HARBOUR_MOLE_METRICS.westMoleStartZ;
          const uxW = dxW / westMoleMarineLen;
          const uzW = dzW / westMoleMarineLen;
          const westMidX = (HARBOUR_MOLE_METRICS.westMoleStartX + HARBOUR_MOLE_METRICS.westMoleTipX) * 0.5;
          const westMidZ = (HARBOUR_MOLE_METRICS.westMoleStartZ + HARBOUR_MOLE_METRICS.westMoleTipZ) * 0.5;
          // Landward abutment extends back 32 m along exact NW vector (3 m overlap at start)
          const westAbutX = HARBOUR_MOLE_METRICS.westMoleStartX - uxW * 13;
          const westAbutZ = HARBOUR_MOLE_METRICS.westMoleStartZ - uzW * 13;
          const towerLight = lightingPreset === 'late_afternoon' && qualityPreset !== 'low';
          return (
            <>
              {/* Eastern mole: 55 m marine E–W (20 m base tapering to 5 m top) + seamless beach abutment */}
              <mesh
                position={[(HARBOUR_MOLE_METRICS.eastMoleStartX + HARBOUR_MOLE_METRICS.eastMoleTipX) * 0.5, eastY, HARBOUR_MOLE_METRICS.moleZ]}
                geometry={eastMoleGeo}
                castShadow
                receiveShadow
                material={mat(kit.quayStone, 'B')}
              />
              <mesh
                position={[94, eastY, HARBOUR_MOLE_METRICS.moleZ]}
                geometry={eastMoleAbutGeo}
                castShadow
                receiveShadow
                material={mat(kit.quayStone, 'B')}
              />
              {/* Western mole: 115 m angled NW→SE (E11 p. 162, Figs. 7 & 9) + seamless mainland headland abutment */}
              <mesh
                position={[westMidX, westY, westMidZ]}
                rotation={[0, westMoleAngleY, 0]}
                geometry={westMoleGeo}
                castShadow={isRoman}
                receiveShadow
                material={mat(isRoman ? kit.quayStone : kit.limestoneDark, 'B')}
              />
              <mesh
                position={[westAbutX, westY, westAbutZ]}
                rotation={[0, westMoleAngleY, 0]}
                geometry={westMoleAbutGeo}
                castShadow={isRoman}
                receiveShadow
                material={mat(isRoman ? kit.quayStone : kit.limestoneDark, 'B')}
              />

              {/* Organic rubble-mound coastal boulder breakwaters & uneven cyclopean causeway stones */}
              <BreakwaterRubbleMound kit={kit} qualityPreset={qualityPreset} isRoman={isRoman} />

              {/* Flared molehead pier platforms seating twin towers */}
              {isRoman && (
                <>
                  {/* Flared East & West ashlar molehead pier blocks seating towers cleanly */}
                  <mesh position={[31.5, moleTopY - 2.325, HARBOUR_MOLE_METRICS.moleZ]} castShadow receiveShadow material={mat(kit.quayStone, 'C')}>
                    <BeveledBox args={[9.6, 4.65, 9.6]} />
                  </mesh>
                  <mesh position={[-25.5, moleTopY - 2.325, HARBOUR_MOLE_METRICS.moleZ]} castShadow receiveShadow material={mat(kit.quayStone, 'C')}>
                    <BeveledBox args={[9.6, 4.65, 9.6]} />
                  </mesh>
                </>
              )}

              {/* Option B: Paired conjectural ancient Carian ashlar molehead towers (Confidence D, hidden in Strict Mode) */}
              {showD && (
                <group name="harbour-west-gate-towers">
                  <AncientHarbourMoleTower
                    position={[31.5, moleTopY, HARBOUR_MOLE_METRICS.moleZ]}
                    rotationY={0}
                    mat={mat}
                    kit={kit}
                    brazierGeo={brazierGeo}
                    coalBedGeo={coalBedGeo}
                    withLight={towerLight}
                    reducedMotion={reducedMotion}
                  />
                  <AncientHarbourMoleTower
                    position={[-25.5, moleTopY, HARBOUR_MOLE_METRICS.moleZ]}
                    rotationY={Math.PI}
                    mat={mat}
                    kit={kit}
                    brazierGeo={brazierGeo}
                    coalBedGeo={coalBedGeo}
                    withLight={towerLight}
                    reducedMotion={reducedMotion}
                  />
                </group>
              )}

              {/* Strict Evidence Mode fallback: lone low navigation beacon on East Mole tip */}
              {isRoman && isStrict && (
                <RomanBrazier
                  position={[31.5, moleTopY, HARBOUR_MOLE_METRICS.moleZ]}
                  scale={1.25}
                  kit={kit}
                  brazierGeo={brazierGeo}
                  coalBedGeo={coalBedGeo}
                  withLight={towerLight}
                  lightIntensity={2.8}
                  lightDistance={9}
                  reducedMotion={reducedMotion}
                />
              )}
            </>
          );
        })()}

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
        {/* Molehead navigation braziers now crown the twin ancient towers (or east tip in Strict Mode) */}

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

        {/* Watertight moored & actively sailing Roman merchantmen and fishing skiffs */}
        {showD && (
          <MaritimeFleet
            kit={kit}
            shipHullGeo={shipHullGeo}
            fishingHullGeo={fishingHullGeo}
            sailGeo={sailGeo}
            amphoraGeo={amphoraGeo}
            reducedMotion={reducedMotion}
          />
        )}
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
          </group>
        )}
      </group>

      {/* Mainland Roman Mausoleum / Balık Pazarı (OSM way 1165379133: -112, -261) — East-facing Corinthian temple-tomb inside 4-sided arcaded portico courtyard */}
      {isRoman && (
        <group name="feature-mausoleum" position={[-112, 2.8, -261]} onClick={select('mausoleum-fish-market')}>
          {/* Stepped Roman Agora-matched Proconnesos marble flagstone courtyard + weathered perimeter curb */}
          <mesh position={[0, -0.04, 0]} receiveShadow material={mat(kit.agoraMarblePaving, 'C')}>
            <BeveledBox args={[40.4, 0.4, 48.4]} bevel={0.11} />
          </mesh>
          <mesh position={[0, 0.14, 0]} receiveShadow material={mat(kit.agoraMarblePaving, 'C')}>
            <BeveledBox args={[31.4, 0.12, 39.4]} bevel={0.04} />
          </mesh>
          <mesh position={[0, 0.21, -19.65]} receiveShadow material={mat(kit.limestoneTrim, 'C')}>
            <BeveledBox args={[31.8, 0.08, 0.36]} bevel={0.03} />
          </mesh>
          <mesh position={[0, 0.21, 19.65]} receiveShadow material={mat(kit.limestoneTrim, 'C')}>
            <BeveledBox args={[31.8, 0.08, 0.36]} bevel={0.03} />
          </mesh>
          <mesh position={[-15.65, 0.21, 0]} receiveShadow material={mat(kit.limestoneTrim, 'C')}>
            <BeveledBox args={[0.36, 0.08, 39.4]} bevel={0.03} />
          </mesh>
          <mesh position={[15.65, 0.21, 0]} receiveShadow material={mat(kit.limestoneTrim, 'C')}>
            <BeveledBox args={[0.36, 0.08, 39.4]} bevel={0.03} />
          </mesh>

          {/* 4-sided outer ashlar enclosure walls (3.9 m high, softly worn rounded corners) */}
          <mesh position={[0, 2.1, -23.8]} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')}>
            <BeveledBox args={[40.4, 3.9, 0.78]} bevel={0.13} />
          </mesh>
          <mesh position={[0, 2.1, 23.8]} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')}>
            <BeveledBox args={[40.4, 3.9, 0.78]} bevel={0.13} />
          </mesh>
          <mesh position={[-19.8, 2.1, 0]} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')}>
            <BeveledBox args={[0.78, 3.9, 48.0]} bevel={0.13} />
          </mesh>
          <mesh position={[19.8, 2.1, -13.2]} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')}>
            <BeveledBox args={[0.78, 3.9, 21.6]} bevel={0.13} />
          </mesh>
          <mesh position={[19.8, 2.1, 13.2]} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')}>
            <BeveledBox args={[0.78, 3.9, 21.6]} bevel={0.13} />
          </mesh>

          {/* Instanced weathered limestone talus fragments grounding outer walls */}
          <instancedMesh
            ref={mausTalusRef}
            args={[mausTalusGeo, undefined, mausTalusItems.length]}
            receiveShadow
            material={kit.boulderRock}
          />

          {/* Instanced 4-sided inner courtyard arches (35 bays, 1 draw call) */}
          <instancedMesh
            ref={mausArchRef}
            args={[mausArchGeo, undefined, mausArchTransforms.length]}
            castShadow
            receiveShadow
            material={mat(kit.limestoneWall, 'C')}
          />

          {/* Entablature / cornice beams crowning inner courtyard arcades */}
          <mesh position={[0, 3.84, -19.4]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')}>
            <BeveledBox args={[36.4, 0.28, 1.0]} bevel={0.07} />
          </mesh>
          <mesh position={[0, 3.84, 19.4]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')}>
            <BeveledBox args={[36.4, 0.28, 1.0]} bevel={0.07} />
          </mesh>
          <mesh position={[-15.4, 3.84, 0]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')}>
            <BeveledBox args={[1.0, 0.28, 39.2]} bevel={0.07} />
          </mesh>
          <mesh position={[15.4, 3.84, -11.0]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')}>
            <BeveledBox args={[1.0, 0.28, 17.6]} bevel={0.07} />
          </mesh>
          <mesh position={[15.4, 3.84, 11.0]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')}>
            <BeveledBox args={[1.0, 0.28, 17.6]} bevel={0.07} />
          </mesh>

          {/* 4 undulating weathered terracotta portico roofs + hand-laid 3D imbrex eave & ridge tiles */}
          <mesh position={[0, 3.92, -21.7]} rotation={[0, Math.PI, 0]} geometry={mausPorticoRoofNS} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')} />
          <mesh position={[0, 3.92, 21.7]} geometry={mausPorticoRoofNS} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')} />
          <mesh position={[-17.7, 3.92, 0]} rotation={[0, -Math.PI / 2, 0]} geometry={mausPorticoRoofEW} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')} />
          <mesh position={[17.7, 3.92, 0]} rotation={[0, Math.PI / 2, 0]} geometry={mausPorticoRoofEW} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')} />
          <instancedMesh
            ref={mausRoofTileRef}
            args={[mausImbrexGeo, undefined, mausRoofTileItems.length]}
            receiveShadow
            material={mat(kit.terracottaRoof, 'C')}
          />

          {/* Monumental Eastern Entry Portal (stepped threshold, twin piers, pedimented crown) */}
          <group name="mausoleum-east-portal" position={[19.8, 0.16, 0]}>
            <mesh position={[0.45, 0.12, 0]} receiveShadow material={mat(kit.limestoneTrim, 'C')}>
              <BeveledBox args={[2.6, 0.24, 6.8]} bevel={0.06} />
            </mesh>
            {[-2.35, 2.35].map((pz, i) => (
              <group key={`mp-pier-${i}`} position={[0, 0, pz]}>
                <mesh position={[0, 2.15, 0]} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')}>
                  <BeveledBox args={[1.55, 4.3, 1.35]} bevel={0.12} />
                </mesh>
                <mesh position={[0, 4.42, 0]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')}>
                  <BeveledBox args={[1.82, 0.28, 1.62]} bevel={0.07} />
                </mesh>
              </group>
            ))}
            <mesh position={[0, 4.68, 0]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')}>
              <BeveledBox args={[1.9, 0.42, 6.9]} bevel={0.09} />
            </mesh>
            <mesh position={[0, 4.89, 0]} rotation={[0, Math.PI / 2, 0]} geometry={mausPedGeo} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')} />
          </group>

          {/* Flanking funerary altars along eastern processional axis */}
          {[-4.2, 4.2].map((az, i) => (
            <group key={`maus-altar-${i}`} position={[10.8, 0.2, az]}>
              <mesh position={[0, 0.18, 0]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')}>
                <BeveledBox args={[1.35, 0.36, 1.35]} bevel={0.08} />
              </mesh>
              <mesh position={[0, 0.68, 0]} castShadow receiveShadow material={mat(kit.agoraMarbleColumn, 'C')}>
                <BeveledBox args={[0.96, 0.72, 0.96]} bevel={0.09} />
              </mesh>
              <mesh position={[0, 1.14, 0]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')}>
                <BeveledBox args={[1.28, 0.24, 1.28]} bevel={0.06} />
              </mesh>
            </group>
          ))}

          {/* High moulded Roman Podium (y = 0.16..2.16) */}
          <mesh position={[0, 0.38, 0]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')}>
            <BeveledBox args={[12.2, 0.44, 8.6]} bevel={0.10} />
          </mesh>
          <mesh position={[0, 1.22, 0]} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')}>
            <BeveledBox args={[11.4, 1.3, 7.8]} bevel={0.12} />
          </mesh>
          <mesh position={[0, 2.02, 0]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')}>
            <BeveledBox args={[12.0, 0.28, 8.4]} bevel={0.07} />
          </mesh>

          {/* West rear hypogeum crypt doorway */}
          <group position={[-5.75, 0.2, 0]}>
            <mesh position={[0, 0.95, 0]} castShadow material={mat(kit.limestoneTrim, 'C')}>
              <BeveledBox args={[0.38, 1.9, 2.05]} />
            </mesh>
            <mesh position={[-0.08, 0.85, 0]} castShadow receiveShadow material={mat(kit.timberDark, 'C')}>
              <BeveledBox args={[0.18, 1.54, 1.32]} />
            </mesh>
            <mesh position={[-0.18, 0.85, 0]} castShadow material={kit.bronzeHardware}>
              <BeveledBox args={[0.04, 0.09, 1.18]} />
            </mesh>
          </group>

          {/* Grand 8-step Eastern staircase with moulded parotid cheek walls */}
          <group name="mausoleum-east-stairs">
            {Array.from({ length: 8 }, (_, i) => {
              const stepY = 0.26 + i * 0.24;
              const stepX = 8.45 - i * 0.38;
              return (
                <mesh key={`ms-step-${i}`} position={[stepX, stepY, 0]} castShadow receiveShadow material={mat(kit.agoraMarblePaving, 'C')}>
                  <BeveledBox args={[0.42, 0.24, 6.8]} bevel={0.055} />
                </mesh>
              );
            })}
            {[-3.8, 3.8].map((cz, i) => (
              <mesh key={`ms-cheek-${i}`} position={[7.1, 1.12, cz]} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')}>
                <BeveledBox args={[3.1, 1.92, 0.72]} bevel={0.11} />
              </mesh>
            ))}
          </group>

          {/* East-facing Temple-Form Cella (x in [-5.0, +1.0], z in [-3.1, +3.1], y = 2.16..6.16) */}
          <mesh position={[-2.0, 4.16, 0]} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')}>
            <BeveledBox args={[6.0, 4.0, 6.2]} bevel={0.14} />
          </mesh>
          {/* 4 corner pilasters */}
          {[-4.95, 0.95].map((px) =>
            [-3.05, 3.05].map((pz) => (
              <mesh key={`mc-pil-${px}-${pz}`} position={[px, 4.16, pz]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')}>
                <BeveledBox args={[0.52, 4.02, 0.52]} bevel={0.08} />
              </mesh>
            ))
          )}
          {/* Moulded East cella doorway + dark interior recess */}
          <mesh position={[1.05, 3.65, 0]} castShadow material={mat(kit.limestoneTrim, 'C')}>
            <BeveledBox args={[0.38, 3.0, 2.55]} />
          </mesh>
          <mesh position={[1.06, 5.24, 0]} castShadow material={mat(kit.limestoneTrim, 'C')}>
            <BeveledBox args={[0.52, 0.34, 3.0]} />
          </mesh>
          {/* Paneled double Roman timber doors with bronze strap hardware */}
          <mesh position={[1.14, 3.55, -0.47]} castShadow receiveShadow material={mat(kit.timberDark, 'C')}>
            <BeveledBox args={[0.16, 2.74, 0.88]} />
          </mesh>
          <mesh position={[1.14, 3.55, 0.47]} castShadow receiveShadow material={mat(kit.timberDark, 'C')}>
            <BeveledBox args={[0.16, 2.74, 0.88]} />
          </mesh>
          <mesh position={[1.22, 3.55, 0]} material={kit.darkRecess}>
            <boxGeometry args={[0.04, 2.74, 0.04]} />
          </mesh>
          {[2.95, 3.65, 4.35].map((by) => (
            <mesh key={`md-bar-${by}`} position={[1.23, by, 0]} castShadow material={kit.bronzeHardware}>
              <BeveledBox args={[0.04, 0.08, 1.72]} />
            </mesh>
          ))}

          {/* Instanced 6 Corinthian temple columns (4 front tetrastyle + 2 pronaos returns) */}
          <instancedMesh ref={mausBaseRef} args={[mausColBaseGeo, undefined, mausColPositions.length]} castShadow material={mat(kit.agoraMarbleColumn, 'C')} />
          <instancedMesh ref={mausShaftRef} args={[mausColShaftGeo, undefined, mausColPositions.length]} castShadow receiveShadow material={mat(kit.agoraMarbleColumn, 'C')} />
          <instancedMesh ref={mausCapRef} args={[mausColCapGeo, undefined, mausColPositions.length]} castShadow material={mat(kit.agoraMarbleColumn, 'C')} />

          {/* Full entablature (architrave + frieze + projecting cornice) */}
          <mesh position={[0, 6.40, 0]} castShadow material={mat(kit.limestoneTrim, 'C')}>
            <BeveledBox args={[10.4, 0.32, 6.9]} />
          </mesh>
          <mesh position={[0, 6.66, 0]} castShadow material={mat(kit.limestoneWall, 'C')}>
            <BeveledBox args={[10.2, 0.24, 6.7]} />
          </mesh>
          <mesh position={[0, 6.86, 0]} castShadow material={mat(kit.limestoneTrim, 'C')}>
            <BeveledBox args={[10.9, 0.22, 7.6]} />
          </mesh>

          {/* East & West triangular pediments, pitched terracotta roof & 3 acroteria */}
          <mesh position={[5.05, 6.97, 0]} rotation={[0, Math.PI / 2, 0]} geometry={mausPedGeo} castShadow material={mat(kit.limestoneTrim, 'C')} />
          <mesh position={[-5.05, 6.97, 0]} rotation={[0, Math.PI / 2, 0]} geometry={mausPedGeo} castShadow material={mat(kit.limestoneTrim, 'C')} />
          <mesh position={[0, 6.97, 0]} rotation={[0, Math.PI / 2, 0]} geometry={mausRoofGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')} />
          <mesh position={[5.15, 9.05, 0]} castShadow material={mat(kit.agoraMarbleColumn, 'C')}>
            <BeveledBox args={[0.38, 0.56, 0.44]} />
          </mesh>
          <mesh position={[5.15, 7.22, -3.72]} castShadow material={mat(kit.agoraMarbleColumn, 'C')}>
            <BeveledBox args={[0.34, 0.46, 0.34]} />
          </mesh>
          <mesh position={[5.15, 7.22, 3.72]} castShadow material={mat(kit.agoraMarbleColumn, 'C')}>
            <BeveledBox args={[0.34, 0.46, 0.34]} />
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
