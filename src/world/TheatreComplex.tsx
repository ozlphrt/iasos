import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { BoxCollider } from '../navigation/collisionEngine.ts';
import type { HistoricalLayer, Confidence } from '../data/schemas.ts';
import type { MaterialKit } from './proceduralMaterials.ts';
import { pickConfidenceMaterial } from './proceduralMaterials.ts';
import { createPitchedGableRoofGeometry, createRadialArcTileCoursesGeometry } from './architecturalGeometries.ts';
import { buildTheatreStoneMeshes, THEATRE_ARCH_CONSTANTS } from './theatreArchitecture.ts';
import { BeveledBox } from './BeveledBox.tsx';
import { RomanBrazier } from './RomanBrazier.tsx';
import { THEATRE_LOCAL_BRAZIERS } from './brazierRegistry.ts';
import { useIasosStore } from '../state/useIasosStore.ts';
import { THEATRE_ORCHESTRA_Y } from './terrain.ts';

export const THEATRE_METRICS = {
  orchestraX: 201,
  orchestraZ: 150,
  orchestraY: THEATRE_ORCHESTRA_Y, // 27.0 m
  orchestraRadius: 8.2,
  caveaTiers: THEATRE_ARCH_CONSTANTS.imaRows + THEATRE_ARCH_CONSTANTS.summaRows, // 25 human-scale rows
} as const;

/**
 * Module-based published survey metrics from Berti, Masturzo & Vittori (2015),
 * MDIA 17 Figs. 8–10 (2010 CAD semi-elliptical plan facing NE, E22).
 */
export const THEATRE_SURVEY_METRICS = {
  caveaMaxWidth: 65.375, // TH-01 (125 cubits × 0.523)
  centrelineDepth: 39.225, // TH-02 (75 cubits × 0.523)
  ellipseRatioZ: 1.20, // 39.225 / (65.375 / 2)
  rearEntranceWidth: 5.230, // TH-03 (10 cubits)
  orchestraDiameter: 8.154, // TH-04 (27 local feet × 0.302)
  analemmaOffset: 2.718, // TH-05 (9 feet)
  pulpitumThickness: 0.906, // TH-06 (3 feet)
  stageDepth: 3.624, // TH-07 (12 feet)
  skeneWallThickness: 1.812, // TH-08 (6 feet)
  skeneBuildingDepth: 5.436, // TH-09 (18 feet)
  skeneDoorwayWidth: 1.208, // TH-10 (4 feet each)
  skeneDoorwaySpacing: 5.436, // TH-11 (18 feet)
} as const;

export function getTheatreColliders(layer: HistoricalLayer): BoxCollider[] {
  const m = THEATRE_METRICS;
  const maxH = layer === 'evidence_now' ? 2.0 : 14.0;
  return [
    {
      id: 'theatre-analemma-nw',
      kind: 'box',
      minX: m.orchestraX - 30.0,
      maxX: m.orchestraX - 18.0,
      minY: m.orchestraY - 2,
      maxY: m.orchestraY + maxH,
      minZ: m.orchestraZ - 20.0,
      maxZ: m.orchestraZ - 8.0,
      blocksMovement: true,
      featureId: 'theatre',
    },
    {
      id: 'theatre-analemma-se',
      kind: 'box',
      minX: m.orchestraX + 4.0,
      maxX: m.orchestraX + 16.0,
      minY: m.orchestraY - 2,
      maxY: m.orchestraY + maxH,
      minZ: m.orchestraZ + 18.0,
      maxZ: m.orchestraZ + 30.0,
      blocksMovement: true,
      featureId: 'theatre',
    },
  ];
}

interface TheatreProps {
  kit: MaterialKit;
  isRoman: boolean;
  isStrict: boolean;
  evidenceOverlay: 'off' | 'confidence' | 'strict';
  colorSeed?: number;
  onSelect: () => void;
}

/**
 * Authentic Stone Semi-Elliptical Hellenistic/Roman Theatre (TH-01..11, E22 Fig. 8,
 * cross-checked with Texier Plates 143–144):
 *   - Built from individual beveled dressed Carian limestone seat blocks (undercut heel space,
 *     concave cavetto, bullnose fascia, footrest trough, running-bond staggered joints)
 *   - 6 seating wedges (kerkides), 5 internal + 2 flank integrated radial klimakes (2 steps/row)
 *   - Mid-level diazoma paved in radial stone slabs with coursed podium wall & 5-step openings
 *   - Stepped coursed-ashlar analemma walls enclosing both radial flanks cleanly
 *   - Coping-capped outer peribolos wall split around 5.230 m rear entrance (TH-03)
 *   - Supports `?theatreWedge=only` for Gate-1 single representative wedge validation
 */
export function TheatreComplex({
  kit,
  isRoman,
  isStrict,
  evidenceOverlay,
  colorSeed = 1500,
  onSelect,
}: TheatreProps) {
  const mat = (normal: THREE.Material, conf: Confidence) =>
    evidenceOverlay === 'confidence' ? pickConfidenceMaterial(kit, conf) : normal;

  const isWedgeOnly =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('theatreWedge') === 'only';

  const m = THEATRE_METRICS;
  const sm = THEATRE_SURVEY_METRICS;
  const showD = !isStrict && isRoman && !isWedgeOnly;
  const reducedMotion = useIasosStore((s) => s.settings.reducedMotion);

  const stoneMeshes = useMemo(
    () => buildTheatreStoneMeshes({ mode: isWedgeOnly ? 'wedge' : 'full', colorSeed }),
    [isWedgeOnly, colorSeed]
  );

  const stageRoofGeo = useMemo(
    () => createPitchedGableRoofGeometry(24.6, sm.skeneBuildingDepth, 1.6, 0.35),
    [sm.skeneBuildingDepth]
  );

  const orchArcGeo = useMemo(
    () =>
      createRadialArcTileCoursesGeometry({
        centerDiscR: 1.25,
        scaleZ: THEATRE_ARCH_CONSTANTS.ellipseRatioZ,
        courses: [
          { innerR: 1.27, outerR: 2.4, count: 14, angleOffset: 0 },
          { innerR: 2.42, outerR: 3.55, count: 20, angleOffset: Math.PI / 20 },
          { innerR: 3.57, outerR: 4.7, count: 26, angleOffset: 0 },
          { innerR: 4.72, outerR: 5.85, count: 32, angleOffset: Math.PI / 32 },
          { innerR: 5.87, outerR: 6.95, count: 38, angleOffset: 0 },
          { innerR: 6.97, outerR: 8.04, count: 44, angleOffset: Math.PI / 44 },
        ],
        height: 0.032,
        gap: 0.018,
        arcSubdivs: 3,
      }),
    []
  );

  useEffect(() => {
    return () => {
      stoneMeshes.dispose();
      stageRoofGeo.dispose();
      orchArcGeo.dispose();
    };
  }, [stoneMeshes, stageRoofGeo, orchArcGeo]);

  const dSpace = sm.skeneDoorwaySpacing; // 5.436 m (TH-11)
  const dW = sm.skeneDoorwayWidth; // 1.208 m (TH-10)

  return (
    <group
      name="feature-theatre"
      position={[m.orchestraX, m.orchestraY, m.orchestraZ]}
      rotation={[0, -Math.PI * 0.25, 0]}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
    >
      {/* Individual beveled dressed Carian limestone seats, radial stairs, diazoma, orchestra & coping */}
      <mesh
        name="theatre-dressed-stone"
        geometry={stoneMeshes.seatGeo}
        castShadow
        receiveShadow
        material={mat(kit.theatreSeatStone, 'B')}
      />

      {/* Coursed ashlar bedding, podium courses & euripos gutter */}
      <mesh
        name="theatre-ashlar-structure"
        geometry={stoneMeshes.ashlarGeo}
        castShadow
        receiveShadow
        material={mat(kit.theatreAshlarStone, 'B')}
      />

      {/* Stepped analemma retaining walls using the same Demeter rock-tile wall texture as the skene */}
      {stoneMeshes.analemmaGeo.getIndex() && stoneMeshes.analemmaGeo.getIndex()!.count > 0 && (
        <mesh
          name="theatre-analemma-walls"
          geometry={stoneMeshes.analemmaGeo}
          castShadow
          receiveShadow
          material={mat(kit.limestoneWall, 'B')}
        />
      )}

      {/* Elliptical orchestra stage floor: recessed dark mortar base + concentric arc-cut marble courses */}
      <mesh
        name="theatre-orchestra-floor"
        geometry={stoneMeshes.orchestraGeo}
        receiveShadow
        material={mat(kit.limestoneDark, 'B')}
      />
      <mesh
        name="theatre-orchestra-arc-tiles"
        position={[0, 0.195, 0]}
        geometry={orchArcGeo}
        receiveShadow
        material={mat(kit.agoraArcMarble, 'B')}
      />

      {/* Curved outer peribolos retaining wall — seamless arc-length horizontal procedural ashlar */}
      <mesh
        name="theatre-peribolos-wall"
        geometry={stoneMeshes.peribolosGeo}
        castShadow
        receiveShadow
        material={mat(kit.theatreCurvedWall, 'C')}
      />

      {/* Module-exact Roman logeion stage & skene building (TH-06..11, upper elevation D) */}
      {showD && (
        <group name="theatre-scaenae-frons" position={[0, 0, -10.8]}>
          {/* Stage platform depth TH-07 = 3.624 m & pulpitum wall TH-06 = 0.906 m */}
          <mesh position={[0, 0.65, 0]} castShadow receiveShadow material={mat(kit.theatreStone, 'D')}>
            <BeveledBox args={[24.0, 1.35, sm.stageDepth]} />
          </mesh>
          <mesh position={[0, 0.65, sm.stageDepth * 0.5 + sm.pulpitumThickness * 0.5]} castShadow material={mat(kit.limestoneWall, 'B')}>
            <BeveledBox args={[24.0, 1.35, sm.pulpitumThickness]} />
          </mesh>
          <mesh position={[0, -3.4, -0.8]} receiveShadow material={mat(kit.limestoneWall, 'D')}>
            <BeveledBox args={[24.4, 6.8, sm.skeneBuildingDepth + 1.4]} />
          </mesh>

          {/* 4 lower skene wall piers (TH-08 = 1.812 m) leaving 3 exact TH-10 (1.208 m) doorways spaced TH-11 (5.436 m) */}
          <mesh position={[-9.0, 3.21, -2.2]} castShadow receiveShadow material={mat(kit.limestoneWall, 'D')}>
            <BeveledBox args={[5.92, 3.78, sm.skeneWallThickness]} />
          </mesh>
          <mesh position={[-dSpace * 0.5, 3.21, -2.2]} castShadow receiveShadow material={mat(kit.limestoneWall, 'D')}>
            <BeveledBox args={[dSpace - dW, 3.78, sm.skeneWallThickness]} />
          </mesh>
          <mesh position={[dSpace * 0.5, 3.21, -2.2]} castShadow receiveShadow material={mat(kit.limestoneWall, 'D')}>
            <BeveledBox args={[dSpace - dW, 3.78, sm.skeneWallThickness]} />
          </mesh>
          <mesh position={[9.0, 3.21, -2.2]} castShadow receiveShadow material={mat(kit.limestoneWall, 'D')}>
            <BeveledBox args={[5.92, 3.78, sm.skeneWallThickness]} />
          </mesh>
          {/* Single continuous upper wall band above portals */}
          <mesh position={[0, 6.89, -2.2]} castShadow receiveShadow material={mat(kit.limestoneWall, 'D')}>
            <BeveledBox args={[23.8, 3.58, sm.skeneWallThickness]} />
          </mesh>

          {/* 3 recessed double-leaf coffered cedar doors (valvae regiae & hospitalia) visible from both stage & rear */}
          {[-dSpace, 0, dSpace].map((dx) => (
            <group key={`tdoor-${dx}`} position={[dx, 3.12, -2.2]}>
              {/* Left & right thick beveled cedar door leaves (visible from both stage and exterior hillside) */}
              {[-1, 1].map((side) => {
                const leafW = dW * 0.485;
                const leafX = side * (leafW * 0.5 + 0.008);
                return (
                  <group key={`leaf-${side}`} position={[leafX, -0.02, -0.18]}>
                    <mesh castShadow receiveShadow material={mat(kit.timberDark, 'D')}>
                      <BeveledBox args={[leafW, 3.50, 0.24]} bevel={0.016} />
                    </mesh>
                    {/* Molded upper, middle & lower horizontal cedar rails (front & rear faces) */}
                    {[1.25, -0.10, -1.32].map((ry, ri) => (
                      <group key={`rail-${ri}`}>
                        <mesh position={[0, ry, 0.125]} castShadow receiveShadow material={mat(kit.timberDark, 'D')}>
                          <BeveledBox args={[leafW * 0.92, 0.14, 0.04]} bevel={0.008} />
                        </mesh>
                        <mesh position={[0, ry, -0.125]} castShadow receiveShadow material={mat(kit.timberDark, 'D')}>
                          <BeveledBox args={[leafW * 0.92, 0.14, 0.04]} bevel={0.008} />
                        </mesh>
                      </group>
                    ))}
                    {/* Bronze backplate & cast ring pull on stage-facing side */}
                    <mesh position={[-side * leafW * 0.30, -0.35, 0.132]} rotation={[Math.PI / 2, 0, 0]} material={kit.bronzeHardware}>
                      <cylinderGeometry args={[0.055, 0.055, 0.018, 16]} />
                    </mesh>
                    <mesh position={[-side * leafW * 0.30, -0.39, 0.15]} material={kit.bronzeHardware}>
                      <torusGeometry args={[0.065, 0.014, 10, 24]} />
                    </mesh>
                  </group>
                );
              })}
              {/* Dressed stone threshold sill */}
              <mesh position={[0, -1.78, 0]} castShadow receiveShadow material={mat(kit.theatreStone, 'D')}>
                <BeveledBox args={[dW + 0.12, 0.10, sm.skeneWallThickness + 0.24]} />
              </mesh>
              <mesh position={[-(dW * 0.5 + 0.115), -0.01, 0]} castShadow material={mat(kit.theatreStone, 'D')}>
                <BeveledBox args={[0.28, 3.58, sm.skeneWallThickness + 0.24]} />
              </mesh>
              <mesh position={[dW * 0.5 + 0.115, -0.01, 0]} castShadow material={mat(kit.theatreStone, 'D')}>
                <BeveledBox args={[0.28, 3.58, sm.skeneWallThickness + 0.24]} />
              </mesh>
              <mesh position={[0, 1.94, 0]} castShadow material={mat(kit.theatreStone, 'D')}>
                <BeveledBox args={[dW + 0.64, 0.30, sm.skeneWallThickness + 0.28]} />
              </mesh>
            </group>
          ))}

          {/* Two-order colonnaded Roman scaenae frons (D) */}
          {[-9.6, -6.8, -3.4, 3.4, 6.8, 9.6].map((cx) => (
            <mesh key={`tc1-${cx}`} position={[cx, 3.15, -0.9]} castShadow material={mat(kit.agoraMarbleColumn, 'D')}>
              <cylinderGeometry args={[0.24, 0.28, 3.6, 28]} />
            </mesh>
          ))}
          <mesh position={[0, 5.15, -1.6]} castShadow material={mat(kit.theatreStone, 'D')}>
            <BeveledBox args={[24.4, 0.42, 2.8]} />
          </mesh>
          <mesh position={[0, 5.48, -1.6]} castShadow material={mat(kit.polychromeAccentMarble, 'D')}>
            <BeveledBox args={[24.5, 0.28, 2.9]} />
          </mesh>
          {[-9.6, -6.8, -3.4, 3.4, 6.8, 9.6].map((cx) => (
            <mesh key={`tc2-${cx}`} position={[cx, 7.1, -0.9]} castShadow material={mat(kit.agoraMarbleColumn, 'D')}>
              <cylinderGeometry args={[0.20, 0.23, 2.9, 28]} />
            </mesh>
          ))}
          <mesh position={[0, 8.85, -1.8]} castShadow material={mat(kit.theatreStone, 'D')}>
            <BeveledBox args={[24.8, 0.36, 3.6]} />
          </mesh>
          <mesh position={[0, 9.03, -2.2]} geometry={stageRoofGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'D')} />
        </group>
      )}

      {/* Ceremonial parodos tripods rendered individually; 8 civic Theatre braziers batched in BatchedCivicBraziers */}
      {isRoman && !isWedgeOnly && (
        <group name="theatre-braziers">
          {THEATRE_LOCAL_BRAZIERS.filter((b) => b.variant !== 'civic').map((b) => (
            <RomanBrazier
              key={b.id}
              position={[b.lx, b.ly, b.lz]}
              scale={b.scale}
              variant={b.variant}
              kit={kit}
              withLight={false}
              reducedMotion={reducedMotion}
            />
          ))}
        </group>
      )}
    </group>
  );
}
