import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { BoxCollider } from '../navigation/collisionEngine.ts';
import type { HistoricalLayer, Confidence } from '../data/schemas.ts';
import type { MaterialKit } from './proceduralMaterials.ts';
import { pickConfidenceMaterial } from './proceduralMaterials.ts';
import {
  createBeveledBoxGeometry,
  createCaveaTierArcGeometry,
  createPitchedGableRoofGeometry,
} from './architecturalGeometries.ts';
import { BeveledBox } from './BeveledBox.tsx';
import { THEATRE_ORCHESTRA_Y } from './terrain.ts';

export const THEATRE_METRICS = {
  orchestraX: 201,
  orchestraZ: 150,
  orchestraY: THEATRE_ORCHESTRA_Y, // 30.0 m
  orchestraRadius: 8.2,
  caveaTiers: 14,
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
  const maxH = layer === 'evidence_now' ? 2.0 : 11.5;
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
  onSelect: () => void;
}

const TH_START = -Math.PI * 0.52;
const TH_LEN = Math.PI * 1.04;
const ERZ = THEATRE_SURVEY_METRICS.ellipseRatioZ; // 1.20 semi-ellipse (TH-01 / TH-02)

/**
 * Survey-Upgraded Semi-Elliptical Hellenistic/Roman Theatre (TH-01..11, E22 Fig. 8):
 *   - 65.375 m wide × 39.225 m deep semi-elliptical cavea facing NE over Eastern Harbour
 *   - True hollow-ring annular seating tiers, mid-level diazoma, 5 radial klimax stairways
 *   - 5.230 m rear uphill entrance opening (TH-03) in outer peribolos wall
 *   - Module-exact pulpitum (0.906 m), stage depth (3.624 m), skene wall (1.812 m),
 *     skene building (5.436 m) & 3 doorways (1.208 m wide spaced 5.436 m apart)
 */
export function TheatreComplex({
  kit,
  isRoman,
  isStrict,
  evidenceOverlay,
  onSelect,
}: TheatreProps) {
  const mat = (normal: THREE.Material, conf: Confidence) =>
    evidenceOverlay === 'confidence' ? pickConfidenceMaterial(kit, conf) : normal;

  const m = THEATRE_METRICS;
  const sm = THEATRE_SURVEY_METRICS;
  const showD = !isStrict && isRoman;

  const stageRoofGeo = useMemo(
    () => createPitchedGableRoofGeometry(24.6, sm.skeneBuildingDepth, 1.6, 0.35),
    [sm.skeneBuildingDepth]
  );

  const baseApronGeo = useMemo(
    () => createCaveaTierArcGeometry(m.orchestraRadius, 32.7, 7.5, TH_START, TH_LEN, 60, ERZ),
    [m.orchestraRadius]
  );

  const tierGeos = useMemo(() => {
    const out: Array<{
      r: number;
      y: number;
      conf: Confidence;
      riser: THREE.BufferGeometry;
      tread: THREE.BufferGeometry;
    }> = [];
    for (let i = 0; i < m.caveaTiers; i++) {
      const diazomaGap = i >= 7 ? 2.0 : 0;
      const r = m.orchestraRadius + 1.0 + i * 1.45 + diazomaGap;
      out.push({
        r,
        y: 0.35 + i * 0.80,
        conf: i < 7 ? 'B' : 'C',
        // Deep riser anchors 1.4 m into excavated hillside bowl so zero wing gaps appear!
        riser: createCaveaTierArcGeometry(r + 0.10, r + 1.45, 1.96, TH_START, TH_LEN, 60, ERZ),
        tread: createCaveaTierArcGeometry(r, r + 1.48, 0.24, TH_START, TH_LEN, 60, ERZ),
      });
    }
    return out;
  }, [m]);

  const diazomaGeo = useMemo(
    () => createCaveaTierArcGeometry(18.4, 20.4, 0.28, TH_START, TH_LEN, 60, ERZ),
    []
  );
  const diazomaCurbGeo = useMemo(
    () => createCaveaTierArcGeometry(20.1, 20.45, 0.55, TH_START, TH_LEN, 60, ERZ),
    []
  );
  // Outer peribolos retaining wall split around 5.230 m rear uphill entry (TH-03)
  const rearGapRad = sm.rearEntranceWidth / (32.4 * ERZ);
  const klimaxGeo = useMemo(() => createBeveledBoxGeometry(1, 1, 1, 0.04, 1), []);
  const periLeftGeo = useMemo(
    () => createCaveaTierArcGeometry(32.0, 32.7, 17.5, TH_START, Math.abs(TH_START) - rearGapRad * 0.5, 36, ERZ),
    [rearGapRad]
  );
  const periRightGeo = useMemo(
    () => createCaveaTierArcGeometry(32.0, 32.7, 17.5, rearGapRad * 0.5, Math.abs(TH_START) - rearGapRad * 0.5, 36, ERZ),
    [rearGapRad]
  );

  useEffect(() => {
    return () => {
      klimaxGeo.dispose();
      stageRoofGeo.dispose();
      baseApronGeo.dispose();
      tierGeos.forEach((t) => {
        t.riser.dispose();
        t.tread.dispose();
      });
      diazomaGeo.dispose();
      diazomaCurbGeo.dispose();
      periLeftGeo.dispose();
      periRightGeo.dispose();
    };
  }, [klimaxGeo, stageRoofGeo, baseApronGeo, tierGeos, diazomaGeo, diazomaCurbGeo, periLeftGeo, periRightGeo]);

  const klimaxAnglesDeg = [-64, -32, 0, 32, 64];
  const dSpace = sm.skeneDoorwaySpacing; // 5.436 m (TH-11)
  const dW = sm.skeneDoorwayWidth; // 1.208 m (TH-10)

  // Batch all 70 radial klimax step blocks into ONE InstancedMesh
  const klimaxRef = useRef<THREE.InstancedMesh>(null);
  const klimaxCount = klimaxAnglesDeg.length * tierGeos.length;
  useEffect(() => {
    const mesh = klimaxRef.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    let idx = 0;
    for (const deg of klimaxAnglesDeg) {
      const rad = (deg * Math.PI) / 180;
      for (const t of tierGeos) {
        const rMid = t.r + 0.72;
        dummy.position.set(rMid * Math.sin(rad), t.y + 0.82, rMid * Math.cos(rad) * ERZ);
        dummy.rotation.set(0, rad, 0);
        dummy.scale.set(1.35, 0.28, 1.65);
        dummy.updateMatrix();
        mesh.setMatrixAt(idx++, dummy.matrix);
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [tierGeos]);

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
      {/* Inner 8.154 m orchestra honed travertine disc (TH-04) with subtle dark stone ring */}
      <mesh position={[0, 0.06, 0]} receiveShadow material={mat(kit.agoraMarblePaving, 'B')}>
        <cylinderGeometry args={[m.orchestraRadius, m.orchestraRadius, 0.22, 64]} />
      </mesh>
      <mesh position={[0, 0.185, 0]} receiveShadow material={mat(kit.limestoneDark, 'B')}>
        <cylinderGeometry args={[sm.orchestraDiameter * 0.5 + 0.22, sm.orchestraDiameter * 0.5 + 0.22, 0.03, 56]} />
      </mesh>
      <mesh position={[0, 0.20, 0]} receiveShadow material={mat(kit.limestoneTrim, 'B')}>
        <cylinderGeometry args={[sm.orchestraDiameter * 0.5, sm.orchestraDiameter * 0.5, 0.03, 56]} />
      </mesh>
      <mesh position={[0, 0.22, 0]} receiveShadow material={mat(kit.limestoneTrim, 'B')}>
        <cylinderGeometry args={[m.orchestraRadius + 0.34, m.orchestraRadius + 0.34, 0.16, 64, 1, true]} />
      </mesh>

      {/* Deep semicircular hollow stone base apron anchoring semi-elliptical cavea into slope */}
      <mesh position={[0, -7.2, 0]} geometry={baseApronGeo} receiveShadow material={mat(kit.limestoneDark, 'B')} />

      {/* 14 true hollow-ring semi-elliptical cavea seating tiers anchored deeply into bowl */}
      {tierGeos.map((t, i) => (
        <group key={`th-tier-${i}`}>
          <mesh position={[0, t.y - 1.40, 0]} geometry={t.riser} castShadow receiveShadow material={mat(kit.limestoneDark, t.conf)} />
          <mesh position={[0, t.y + 0.56, 0]} geometry={t.tread} castShadow receiveShadow material={mat(kit.limestoneTrim, t.conf)} />
        </group>
      ))}

      {/* Hollow mid-level diazoma promenade ring & parapet curb */}
      <mesh position={[0, 5.76, 0]} geometry={diazomaGeo} receiveShadow material={mat(kit.stoneRoad, 'B')} />
      <mesh position={[0, 6.04, 0]} geometry={diazomaCurbGeo} castShadow receiveShadow material={mat(kit.limestoneTrim, 'B')} />

      {/* 5 radial stepped stone klimax stairways batched into a single InstancedMesh */}
      <instancedMesh ref={klimaxRef} args={[klimaxGeo, undefined, klimaxCount]} castShadow receiveShadow material={mat(kit.limestoneDark, 'B')} />

      {/* Outer ashlar peribolos retaining wall split around 5.230 m rear entrance (TH-03) — seamless arc-length procedural masonry */}
      <mesh position={[0, -4.0, 0]} geometry={periLeftGeo} castShadow receiveShadow material={mat(kit.theatreCurvedWall, 'C')} />
      <mesh position={[0, -4.0, 0]} geometry={periRightGeo} castShadow receiveShadow material={mat(kit.theatreCurvedWall, 'C')} />

      {/* 4 ascending stepped light-limestone analemma retaining walls on BOTH uphill flanks */}
      {[-1, 1].map((side) => (
        <group key={`analemma-${side}`} position={[side * 25.0, 0, 0]}>
          {[
            { cz: 5.2, h: 4.4, len: 8.6 },
            { cz: 13.8, h: 7.2, len: 8.8 },
            { cz: 22.6, h: 10.0, len: 9.0 },
            { cz: 31.8, h: 13.0, len: 9.6 },
          ].map((st, si) => (
            <group key={`an-step-${si}`}>
              <mesh position={[0, st.h * 0.5 - 1.5, st.cz]} castShadow receiveShadow material={mat(kit.limestoneWall, 'B')}>
                <BeveledBox args={[2.4, st.h + 1.5, st.len]} />
              </mesh>
              <mesh position={[0, st.h + 0.14, st.cz]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'B')}>
                <BeveledBox args={[2.7, 0.28, st.len + 0.2]} />
              </mesh>
            </group>
          ))}
        </group>
      ))}

      {/* Module-exact Roman logeion stage & skene building (TH-06..11, upper elevation D) */}
      {showD && (
        <group name="theatre-scaenae-frons" position={[0, 0, -10.8]}>
          {/* Stage platform depth TH-07 = 3.624 m & pulpitum wall TH-06 = 0.906 m */}
          <mesh position={[0, 0.65, 0]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'D')}>
            <BeveledBox args={[24.0, 1.35, sm.stageDepth]} />
          </mesh>
          <mesh position={[0, 0.65, sm.stageDepth * 0.5 + sm.pulpitumThickness * 0.5]} castShadow material={mat(kit.limestoneDark, 'B')}>
            <BeveledBox args={[24.0, 1.35, sm.pulpitumThickness]} />
          </mesh>
          <mesh position={[0, -3.4, -0.8]} receiveShadow material={mat(kit.limestoneDark, 'D')}>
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
          {/* Single continuous upper wall band above portals (zero overlap!) */}
          <mesh position={[0, 6.89, -2.2]} castShadow receiveShadow material={mat(kit.limestoneWall, 'D')}>
            <BeveledBox args={[23.8, 3.58, sm.skeneWallThickness]} />
          </mesh>

          {/* 3 recessed dark portal openings framed with stone jambs & lintels on BOTH faces */}
          {[-dSpace, 0, dSpace].map((dx) => (
            <group key={`tdoor-${dx}`} position={[dx, 3.12, -2.2]}>
              <mesh material={kit.darkRecess}>
                <boxGeometry args={[dW, 3.6, 0.08]} />
              </mesh>
              <mesh position={[-(dW * 0.5 + 0.115), -0.01, 0]} castShadow material={mat(kit.limestoneTrim, 'D')}>
                <BeveledBox args={[0.28, 3.58, sm.skeneWallThickness + 0.24]} />
              </mesh>
              <mesh position={[dW * 0.5 + 0.115, -0.01, 0]} castShadow material={mat(kit.limestoneTrim, 'D')}>
                <BeveledBox args={[0.28, 3.58, sm.skeneWallThickness + 0.24]} />
              </mesh>
              <mesh position={[0, 1.94, 0]} castShadow material={mat(kit.limestoneTrim, 'D')}>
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
          <mesh position={[0, 5.15, -1.6]} castShadow material={mat(kit.limestoneTrim, 'D')}>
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
          <mesh position={[0, 8.85, -1.8]} castShadow material={mat(kit.limestoneTrim, 'D')}>
            <BeveledBox args={[24.8, 0.36, 3.6]} />
          </mesh>
          <mesh position={[0, 9.03, -2.2]} geometry={stageRoofGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'D')} />
        </group>
      )}
    </group>
  );
}
