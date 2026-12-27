import { useEffect, useMemo } from 'react';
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
import { PENINSULA_WALL_SEGMENTS } from './cityBlockouts.ts';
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

export function getEastGateColliders(layer: HistoricalLayer): BoxCollider[] {
  const baseY = sampleTerrainHeight(286, 20);
  const maxH = layer === 'evidence_now' ? 1.8 : 7.5;
  return [
    {
      id: 'east-gate-tower-n',
      kind: 'box',
      minX: 283.2,
      maxX: 288.8,
      minY: baseY - 2,
      maxY: baseY + maxH,
      minZ: 7.8,
      maxZ: 13.6,
      blocksMovement: true,
      featureId: 'east-gate',
    },
    {
      id: 'east-gate-tower-s',
      kind: 'box',
      minX: 283.2,
      maxX: 288.8,
      minY: baseY - 2,
      maxY: baseY + maxH,
      minZ: 26.4,
      maxZ: 32.2,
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

const BASTION_VERTICES: Array<[number, number]> = [
  [80, -100],
  [230, -90],
  [328, -55],
  [356, 80],
  [384, 180],
  [376, 300],
  [336, 410],
  [280, 520],
  [242, 625],
  [175, 650],
  [118, 605],
  [98, 520],
  [56, 440],
  [22, 360],
  [-12, 270],
  [-36, 180],
  [-42, 90],
  [-48, -50],
];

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
  const mat = (normal: THREE.Material, conf: Confidence) =>
    evidenceOverlay === 'confidence' ? pickConfidenceMaterial(kit, conf) : normal;
  const showD = !isStrict && isRoman;
  const select = (id: string) => (e: { stopPropagation: () => void }) => {
    e.stopPropagation();
    onSelectFeature(id);
  };

  // Terrain-conforming ashlar fortification wall ribbons (never sink below terrain, never float!)
  const wallGeos = useMemo(
    () =>
      PENINSULA_WALL_SEGMENTS.map((seg) => ({
        id: seg.id,
        geo: createTerrainConformingWallGeometry(
          seg.x1,
          seg.z1,
          seg.x2,
          seg.z2,
          seg.height,
          2.5,
          sampleTerrainHeight,
          6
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
      wallGeos.forEach((w) => w.geo.dispose());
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
    wallGeos,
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
      {/* Peninsula City Walls & 8 Pitched-Roof Bastion Towers (Roman/Hellenistic phase, no medieval kastron) */}
      {isRoman && (
        <group name="feature-walls" onClick={select('walls-peninsula')}>
          {wallGeos.map((w) => (
            <mesh
              key={w.id}
              geometry={w.geo}
              castShadow
              receiveShadow
              material={mat(kit.limestoneWall, 'C')}
            />
          ))}

          {/* Bastion towers at all 8 major wall vertices, anchored deeply into slope */}
          {BASTION_VERTICES.map(([tx, tz], idx) => {
            const ty = sampleTerrainHeight(tx, tz);
            const towerTop = ty + 6.4;
            const towerBot = ty - 4.5;
            const towerH = towerTop - towerBot;
            return (
              <group key={`bastion-${idx}`} position={[tx, 0, tz]}>
                <mesh
                  position={[0, (towerTop + towerBot) * 0.5, 0]}
                  castShadow
                  receiveShadow
                  material={mat(kit.limestoneWall, 'C')}
                >
                  <BeveledBox args={[5.4, towerH, 5.4]} />
                </mesh>
                {/* Mid-tower stone stringcourse & recessed arrow-slit embrasures on all 4 faces */}
                <mesh
                  position={[0, ty + 3.4, 0]}
                  castShadow
                  material={mat(kit.limestoneTrim, 'C')}
                >
                  <BeveledBox args={[5.68, 0.24, 5.68]} />
                </mesh>
                <mesh position={[0, ty + 4.8, 2.71]} material={kit.darkRecess}><boxGeometry args={[0.32, 1.15, 0.08]} /></mesh>
                <mesh position={[0, ty + 4.8, -2.71]} material={kit.darkRecess}><boxGeometry args={[0.32, 1.15, 0.08]} /></mesh>
                <mesh position={[2.71, ty + 4.8, 0]} material={kit.darkRecess}><boxGeometry args={[0.08, 1.15, 0.32]} /></mesh>
                <mesh position={[-2.71, ty + 4.8, 0]} material={kit.darkRecess}><boxGeometry args={[0.08, 1.15, 0.32]} /></mesh>
                <mesh
                  position={[0, towerTop + 0.14, 0]}
                  castShadow
                  receiveShadow
                  material={mat(kit.limestoneTrim, 'C')}
                >
                  <BeveledBox args={[5.9, 0.28, 5.9]} />
                </mesh>
                <mesh
                  position={[0, towerTop + 0.28, 0]}
                  geometry={bastionRoofGeo}
                  castShadow
                  receiveShadow
                  material={mat(kit.terracottaRoof, 'D')}
                />
              </group>
            );
          })}

          {/* East Gate flanking towers (clear 12 m wide Roman roadway at z=20) */}
          <group onClick={select('east-gate')}>
            {[10.7, 29.3].map((gz, gi) => {
              const ty = sampleTerrainHeight(286, gz);
              const top = ty + 7.0;
              const bot = ty - 4.5;
              return (
                <group key={`eg-${gi}`} position={[286, 0, gz]}>
                  <mesh
                    position={[0, (top + bot) * 0.5, 0]}
                    castShadow
                    receiveShadow
                    material={mat(kit.limestoneWall, 'C')}
                  >
                    <BeveledBox args={[5.6, top - bot, 5.6]} />
                  </mesh>
                  <mesh
                    position={[0, top + 0.16, 0]}
                    castShadow
                    material={mat(kit.limestoneTrim, 'C')}
                  >
                    <BeveledBox args={[6.1, 0.32, 6.1]} />
                  </mesh>
                  <mesh
                    position={[0, top + 0.32, 0]}
                    geometry={bastionRoofGeo}
                    castShadow
                    material={mat(kit.terracottaRoof, 'D')}
                  />
                </group>
              );
            })}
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
