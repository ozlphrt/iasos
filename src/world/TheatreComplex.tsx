import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { BoxCollider } from '../navigation/collisionEngine.ts';
import type { HistoricalLayer, Confidence } from '../data/schemas.ts';
import type { MaterialKit } from './proceduralMaterials.ts';
import { pickConfidenceMaterial } from './proceduralMaterials.ts';
import {
  createCaveaTierArcGeometry,
  createPitchedGableRoofGeometry,
} from './architecturalGeometries.ts';
import { THEATRE_ORCHESTRA_Y } from './terrain.ts';

export const THEATRE_METRICS = {
  orchestraX: 201,
  orchestraZ: 150,
  orchestraY: THEATRE_ORCHESTRA_Y, // 30.0 m
  orchestraRadius: 8.2,
  caveaTiers: 14,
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

/**
 * Slope-Integrated Hellenistic/Roman Theatre with TRUE hollow-ring annular seating tiers:
 *   - ZERO solid pie-disc occlusion: all 14 concentric marble tiers & circular orchestra remain 100% open!
 *   - Mid-level hollow diazoma promenade ring + parapet curb between tiers 6 and 7
 *   - 5 radial stepped stone klimax stairways & curving outer ashlar peribolos retaining wall
 *   - 4-step ascending light-limestone analemma walls & two-story colonnaded Roman scaenae frons (D)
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
  const showD = !isStrict && isRoman;

  const stageRoofGeo = useMemo(() => createPitchedGableRoofGeometry(24.6, 4.4, 1.55, 0.35), []);

  const baseApronGeo = useMemo(
    () => createCaveaTierArcGeometry(m.orchestraRadius, 32.8, 7.5, TH_START, TH_LEN, 40),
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
        riser: createCaveaTierArcGeometry(r + 0.10, r + 1.45, 0.56, TH_START, TH_LEN, 38),
        tread: createCaveaTierArcGeometry(r, r + 1.48, 0.24, TH_START, TH_LEN, 38),
      });
    }
    return out;
  }, [m]);

  const diazomaGeo = useMemo(
    () => createCaveaTierArcGeometry(18.4, 20.4, 0.28, TH_START, TH_LEN, 38),
    []
  );
  const diazomaCurbGeo = useMemo(
    () => createCaveaTierArcGeometry(20.1, 20.45, 0.55, TH_START, TH_LEN, 38),
    []
  );

  useEffect(() => {
    return () => {
      stageRoofGeo.dispose();
      baseApronGeo.dispose();
      tierGeos.forEach((t) => {
        t.riser.dispose();
        t.tread.dispose();
      });
      diazomaGeo.dispose();
      diazomaCurbGeo.dispose();
    };
  }, [stageRoofGeo, baseApronGeo, tierGeos, diazomaGeo, diazomaCurbGeo]);

  const klimaxAnglesDeg = [-64, -32, 0, 32, 64];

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
      {/* Paved veined marble circular orchestra (B) & carved euripos drainage curb */}
      <mesh position={[0, 0.06, 0]} receiveShadow material={mat(kit.agoraMarblePaving, 'B')}>
        <cylinderGeometry args={[m.orchestraRadius, m.orchestraRadius, 0.22, 36]} />
      </mesh>
      <mesh position={[0, 0.22, 0]} receiveShadow material={mat(kit.limestoneTrim, 'B')}>
        <cylinderGeometry args={[m.orchestraRadius + 0.34, m.orchestraRadius + 0.34, 0.16, 36, 1, true]} />
      </mesh>

      {/* Deep semicircular hollow stone base apron anchoring cavea deeply into slope */}
      <mesh position={[0, -7.2, 0]} geometry={baseApronGeo} receiveShadow material={mat(kit.limestoneDark, 'B')} />

      {/* 14 true hollow-ring concentric cavea seating tiers */}
      {tierGeos.map((t, i) => (
        <group key={`th-tier-${i}`}>
          <mesh position={[0, t.y, 0]} geometry={t.riser} castShadow receiveShadow material={mat(kit.limestoneDark, t.conf)} />
          <mesh position={[0, t.y + 0.56, 0]} geometry={t.tread} castShadow receiveShadow material={mat(kit.limestoneTrim, t.conf)} />
        </group>
      ))}

      {/* Hollow mid-level diazoma promenade ring & parapet curb between tiers 6 and 7 */}
      <mesh position={[0, 5.76, 0]} geometry={diazomaGeo} receiveShadow material={mat(kit.stoneRoad, 'B')} />
      <mesh position={[0, 6.04, 0]} geometry={diazomaCurbGeo} castShadow receiveShadow material={mat(kit.limestoneTrim, 'B')} />

      {/* 5 radial stepped stone klimax stairways cutting crisply up the cavea */}
      {klimaxAnglesDeg.map((deg) => {
        const rad = (deg * Math.PI) / 180;
        return (
          <group key={`klimax-${deg}`} rotation={[0, rad, 0]}>
            {tierGeos.map((t, ti) => (
              <mesh
                key={`ks-${deg}-${ti}`}
                position={[0, t.y + 0.82, t.r + 0.72]}
                castShadow
                receiveShadow
                material={mat(kit.limestoneDark, t.conf)}
              >
                <boxGeometry args={[1.35, 0.28, 1.55]} />
              </mesh>
            ))}
          </group>
        );
      })}

      {/* Curving outer ashlar peribolos retaining wall behind tier 14 anchored deeply into slope */}
      <mesh position={[0, 4.75, 0]} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')}>
        <cylinderGeometry args={[32.2, 32.6, 17.5, 40, 1, true, TH_START, TH_LEN]} />
      </mesh>
      <mesh position={[0, 13.68, 0]} receiveShadow material={mat(kit.limestoneTrim, 'C')}>
        <cylinderGeometry args={[32.45, 32.45, 0.35, 40, 1, true, TH_START, TH_LEN]} />
      </mesh>

      {/* 4 ascending stepped light-limestone analemma retaining walls on BOTH uphill flanks */}
      {[-1, 1].map((side) => (
        <group key={`analemma-${side}`} position={[side * 24.8, 0, 0]}>
          {[
            { cz: 4.5, h: 4.4, len: 7.4 },
            { cz: 11.8, h: 7.2, len: 7.6 },
            { cz: 19.3, h: 10.0, len: 7.8 },
            { cz: 27.0, h: 13.0, len: 8.2 },
          ].map((st, si) => (
            <group key={`an-step-${si}`}>
              <mesh position={[0, st.h * 0.5 - 1.5, st.cz]} castShadow receiveShadow material={mat(kit.limestoneWall, 'B')}>
                <boxGeometry args={[2.4, st.h + 1.5, st.len]} />
              </mesh>
              <mesh position={[0, st.h + 0.14, st.cz]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'B')}>
                <boxGeometry args={[2.7, 0.28, st.len + 0.2]} />
              </mesh>
            </group>
          ))}
        </group>
      ))}

      {/* Two-story colonnaded Roman scaenae frons & logeion stage at local -Z (facing audience!) */}
      {showD && (
        <group name="theatre-scaenae-frons" position={[0, 0, -10.8]}>
          <mesh position={[0, 0.65, 0]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'D')}>
            <boxGeometry args={[24.0, 1.35, 4.2]} />
          </mesh>
          <mesh position={[0, -1.2, 0]} receiveShadow material={mat(kit.limestoneDark, 'D')}>
            <boxGeometry args={[24.2, 2.4, 4.4]} />
          </mesh>

          {/* 4 lower ashlar piers (y = 1.32 .. 5.10) leaving 3 clean doorway openings at x=-5.2, 0, +5.2 */}
          <mesh position={[-9.075, 3.21, -2.2]} castShadow receiveShadow material={mat(kit.limestoneWall, 'D')}>
            <boxGeometry args={[5.65, 3.78, 1.6]} />
          </mesh>
          <mesh position={[-2.875, 3.21, -2.2]} castShadow receiveShadow material={mat(kit.limestoneWall, 'D')}>
            <boxGeometry args={[2.55, 3.78, 1.6]} />
          </mesh>
          <mesh position={[2.875, 3.21, -2.2]} castShadow receiveShadow material={mat(kit.limestoneWall, 'D')}>
            <boxGeometry args={[2.55, 3.78, 1.6]} />
          </mesh>
          <mesh position={[9.075, 3.21, -2.2]} castShadow receiveShadow material={mat(kit.limestoneWall, 'D')}>
            <boxGeometry args={[5.65, 3.78, 1.6]} />
          </mesh>
          {/* Single continuous upper wall band above portals (y = 5.10 .. 8.68, zero overlap!) */}
          <mesh position={[0, 6.89, -2.2]} castShadow receiveShadow material={mat(kit.limestoneWall, 'D')}>
            <boxGeometry args={[23.8, 3.58, 1.6]} />
          </mesh>

          {/* 3 recessed dark portal backdrops centered INSIDE wall thickness (zero back-face z-fighting!) */}
          {[-5.2, 0, 5.2].map((dx) => (
            <mesh key={`tdoor-${dx}`} position={[dx, 3.12, -2.3]} material={kit.darkRecess}>
              <boxGeometry args={[dx === 0 ? 3.2 : 2.1, 3.6, 0.08]} />
            </mesh>
          ))}

          {[-9.6, -6.8, -3.4, 3.4, 6.8, 9.6].map((cx) => (
            <mesh key={`tc1-${cx}`} position={[cx, 3.15, -1.0]} castShadow material={mat(kit.agoraMarbleColumn, 'D')}>
              <cylinderGeometry args={[0.24, 0.28, 3.6, 14]} />
            </mesh>
          ))}
          <mesh position={[0, 5.15, -1.6]} castShadow material={mat(kit.limestoneTrim, 'D')}>
            <boxGeometry args={[24.4, 0.42, 2.8]} />
          </mesh>
          <mesh position={[0, 5.48, -1.6]} castShadow material={mat(kit.polychromeAccentMarble, 'D')}>
            <boxGeometry args={[24.5, 0.28, 2.9]} />
          </mesh>
          {[-9.6, -6.8, -3.4, 3.4, 6.8, 9.6].map((cx) => (
            <mesh key={`tc2-${cx}`} position={[cx, 7.1, -1.0]} castShadow material={mat(kit.agoraMarbleColumn, 'D')}>
              <cylinderGeometry args={[0.20, 0.23, 2.9, 14]} />
            </mesh>
          ))}
          <mesh position={[0, 8.85, -1.8]} castShadow material={mat(kit.limestoneTrim, 'D')}>
            <boxGeometry args={[24.8, 0.36, 3.6]} />
          </mesh>
          <mesh position={[0, 9.03, -1.8]} geometry={stageRoofGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'D')} />
        </group>
      )}
    </group>
  );
}
