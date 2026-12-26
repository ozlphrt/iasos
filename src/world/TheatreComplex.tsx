import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { BoxCollider } from '../navigation/collisionEngine.ts';
import type { HistoricalLayer, Confidence } from '../data/schemas.ts';
import type { MaterialKit } from './proceduralMaterials.ts';
import { pickConfidenceMaterial } from './proceduralMaterials.ts';
import { createPitchedGableRoofGeometry } from './architecturalGeometries.ts';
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
  // Flanking retaining boxes on SW uphill cavea sides, leaving orchestra (201,150) & NE approach (214,138) clear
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

/**
 * Visual Overhaul Pass 2 — Rebuilt Slope-Integrated Hellenistic/Roman Theatre:
 *   - Correct orientation: group rotation [0, -PI/2, 0] => local +Z = world -X (uphill cavea),
 *     local -Z = world +X (downhill stage overlooking the Eastern Harbour bay!)
 *   - 14 tiered cavea rows with recessed dark shadow risers + overhanging travertine bench treads
 *   - Mid-level diazoma walkway & parapet curb between tiers 6 and 7
 *   - 5 radial stepped stone klimax stairways & curving outer ashlar peribolos retaining wall
 *   - 4-step ascending light-limestone analemma retaining walls on both flanks (no dark floating sticks!)
 *   - Paved marble orchestra + euripos curb & two-story colonnaded Roman scaenae frons (D)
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
  useEffect(() => () => stageRoofGeo.dispose(), [stageRoofGeo]);

  const tiers = useMemo(() => {
    const out: Array<{ r: number; y: number; conf: Confidence }> = [];
    for (let i = 0; i < m.caveaTiers; i++) {
      const diazomaGap = i >= 7 ? 2.0 : 0;
      out.push({
        r: m.orchestraRadius + 1.0 + i * 1.45 + diazomaGap,
        y: 0.35 + i * 0.80,
        conf: i < 7 ? 'B' : 'C',
      });
    }
    return out;
  }, [m]);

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
        <cylinderGeometry args={[m.orchestraRadius, m.orchestraRadius, 0.22, 32]} />
      </mesh>
      <mesh position={[0, 0.22, 0]} receiveShadow material={mat(kit.limestoneTrim, 'B')}>
        <cylinderGeometry args={[m.orchestraRadius + 0.34, m.orchestraRadius + 0.34, 0.16, 32, 1, true]} />
      </mesh>

      {/* Deep semicircular stone base apron grounding the entire cavea into the slope */}
      <mesh position={[0, -1.8, 0]} receiveShadow material={mat(kit.limestoneDark, 'B')}>
        <cylinderGeometry args={[31.8, 32.8, 3.8, 36, 1, false, -Math.PI * 0.52, Math.PI * 1.04]} />
      </mesh>

      {/* 14 concentric cavea seating tiers: recessed dark riser + overhanging travertine bench tread */}
      {tiers.map((t, i) => (
        <group key={`th-tier-${i}`}>
          <mesh
            position={[0, t.y + 0.28, 0]}
            castShadow
            receiveShadow
            material={mat(kit.limestoneDark, t.conf)}
          >
            <cylinderGeometry
              args={[t.r + 1.32, t.r + 1.32, 0.56, 36, 1, false, -Math.PI * 0.52, Math.PI * 1.04]}
            />
          </mesh>
          <mesh
            position={[0, t.y + 0.68, 0]}
            castShadow
            receiveShadow
            material={mat(kit.limestoneTrim, t.conf)}
          >
            <cylinderGeometry
              args={[t.r + 1.44, t.r + 1.44, 0.24, 36, 1, false, -Math.PI * 0.52, Math.PI * 1.04]}
            />
          </mesh>
        </group>
      ))}

      {/* Mid-level diazoma promenade walkway & stone parapet curb between tiers 6 and 7 */}
      <mesh position={[0, 5.9, 0]} receiveShadow material={mat(kit.stoneRoad, 'B')}>
        <cylinderGeometry args={[20.2, 20.2, 0.28, 36, 1, false, -Math.PI * 0.52, Math.PI * 1.04]} />
      </mesh>
      <mesh position={[0, 6.26, 0]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'B')}>
        <cylinderGeometry args={[20.28, 20.28, 0.55, 36, 1, true, -Math.PI * 0.52, Math.PI * 1.04]} />
      </mesh>

      {/* 5 radial stepped stone klimax stairways cutting crisply up the cavea */}
      {klimaxAnglesDeg.map((deg) => {
        const rad = (deg * Math.PI) / 180;
        return (
          <group key={`klimax-${deg}`} rotation={[0, rad, 0]}>
            {tiers.map((t, ti) => (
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

      {/* Curving outer ashlar peribolos retaining wall behind tier 14, anchored deeply into slope */}
      <mesh position={[0, 6.4, 0]} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')}>
        <cylinderGeometry args={[32.2, 32.6, 13.8, 36, 1, true, -Math.PI * 0.52, Math.PI * 1.04]} />
      </mesh>
      <mesh position={[0, 13.4, 0]} receiveShadow material={mat(kit.limestoneTrim, 'C')}>
        <cylinderGeometry args={[32.45, 32.45, 0.35, 36, 1, true, -Math.PI * 0.52, Math.PI * 1.04]} />
      </mesh>

      {/* 4 ascending stepped light-limestone analemma retaining walls on BOTH uphill flanks (local +Z) */}
      {[-1, 1].map((side) => (
        <group key={`analemma-${side}`} position={[side * 24.8, 0, 0]}>
          {[
            { cz: 4.5, h: 4.4, len: 7.4 },
            { cz: 11.8, h: 7.2, len: 7.6 },
            { cz: 19.3, h: 10.0, len: 7.8 },
            { cz: 27.0, h: 13.0, len: 8.2 },
          ].map((st, si) => (
            <group key={`an-step-${si}`}>
              <mesh
                position={[0, st.h * 0.5 - 1.5, st.cz]}
                castShadow
                receiveShadow
                material={mat(kit.limestoneWall, 'B')}
              >
                <boxGeometry args={[2.4, st.h + 1.5, st.len]} />
              </mesh>
              <mesh
                position={[0, st.h + 0.14, st.cz]}
                castShadow
                receiveShadow
                material={mat(kit.limestoneTrim, 'B')}
              >
                <boxGeometry args={[2.7, 0.28, st.len + 0.2]} />
              </mesh>
            </group>
          ))}
        </group>
      ))}

      {/* Two-story colonnaded Roman scaenae frons & logeion stage at local -Z (facing audience!) */}
      {showD && (
        <group name="theatre-scaenae-frons" position={[0, 0, -10.8]}>
          {/* Raised stone logeion stage platform */}
          <mesh position={[0, 0.65, 0]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'D')}>
            <boxGeometry args={[24.0, 1.35, 4.2]} />
          </mesh>
          <mesh position={[0, -1.2, 0]} receiveShadow material={mat(kit.limestoneDark, 'D')}>
            <boxGeometry args={[24.2, 2.4, 4.4]} />
          </mesh>

          {/* Back scaenae frons ashlar wall with 3 recessed doorways (valvae regiae + 2 hospitales) */}
          <mesh position={[-8.2, 4.9, -2.2]} castShadow receiveShadow material={mat(kit.limestoneWall, 'D')}>
            <boxGeometry args={[7.4, 7.6, 1.6]} />
          </mesh>
          <mesh position={[-2.9, 4.9, -2.2]} castShadow receiveShadow material={mat(kit.limestoneWall, 'D')}>
            <boxGeometry args={[2.0, 7.6, 1.6]} />
          </mesh>
          <mesh position={[2.9, 4.9, -2.2]} castShadow receiveShadow material={mat(kit.limestoneWall, 'D')}>
            <boxGeometry args={[2.0, 7.6, 1.6]} />
          </mesh>
          <mesh position={[8.2, 4.9, -2.2]} castShadow receiveShadow material={mat(kit.limestoneWall, 'D')}>
            <boxGeometry args={[7.4, 7.6, 1.6]} />
          </mesh>
          {/* Doorway lintels filling upper bays cleanly above open portals */}
          <mesh position={[0, 7.0, -2.2]} castShadow material={mat(kit.limestoneWall, 'D')}>
            <boxGeometry args={[3.8, 3.4, 1.6]} />
          </mesh>
          <mesh position={[-5.2, 7.2, -2.2]} castShadow material={mat(kit.limestoneWall, 'D')}>
            <boxGeometry args={[2.6, 3.0, 1.6]} />
          </mesh>
          <mesh position={[5.2, 7.2, -2.2]} castShadow material={mat(kit.limestoneWall, 'D')}>
            <boxGeometry args={[2.6, 3.0, 1.6]} />
          </mesh>

          {/* Dark shadow recesses inside the 3 stage portals */}
          {[-5.2, 0, 5.2].map((dx) => (
            <mesh key={`tdoor-${dx}`} position={[dx, 3.1, -2.95]} material={kit.darkRecess}>
              <boxGeometry args={[dx === 0 ? 3.2 : 2.1, dx === 0 ? 3.8 : 3.2, 0.1]} />
            </mesh>
          ))}

          {/* First-order fluted marble columns */}
          {[-9.6, -6.8, -3.4, 3.4, 6.8, 9.6].map((cx) => (
            <mesh key={`tc1-${cx}`} position={[cx, 3.15, -1.0]} castShadow material={mat(kit.agoraMarbleColumn, 'D')}>
              <cylinderGeometry args={[0.24, 0.28, 3.6, 14]} />
            </mesh>
          ))}
          {/* Mid entablature & polychrome frieze */}
          <mesh position={[0, 5.15, -1.6]} castShadow material={mat(kit.limestoneTrim, 'D')}>
            <boxGeometry args={[24.4, 0.42, 2.8]} />
          </mesh>
          <mesh position={[0, 5.48, -1.6]} castShadow material={mat(kit.polychromeAccentMarble, 'D')}>
            <boxGeometry args={[24.5, 0.28, 2.9]} />
          </mesh>

          {/* Second-order fluted marble columns */}
          {[-9.6, -6.8, -3.4, 3.4, 6.8, 9.6].map((cx) => (
            <mesh key={`tc2-${cx}`} position={[cx, 7.1, -1.0]} castShadow material={mat(kit.agoraMarbleColumn, 'D')}>
              <cylinderGeometry args={[0.20, 0.23, 2.9, 14]} />
            </mesh>
          ))}

          {/* Upper cornice & pitched terracotta stage roof */}
          <mesh position={[0, 8.85, -1.8]} castShadow material={mat(kit.limestoneTrim, 'D')}>
            <boxGeometry args={[24.8, 0.36, 3.6]} />
          </mesh>
          <mesh position={[0, 9.03, -1.8]} geometry={stageRoofGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'D')} />
        </group>
      )}
    </group>
  );
}
