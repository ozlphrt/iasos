import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import {
  AGORA_METRICS,
  getAgoraBackWalls,
  getAgoraColumnPositions,
  getAgoraInnerNSColumns,
} from './agoraGeometry.ts';
import {
  createAmphoraGeometry,
  createAtticBaseGeometry,
  createCorinthianCapitalGeometry,
  createEntasisColumnShaftGeometry,
  createPedimentTriangleGeometry,
  createPitchedGableRoofGeometry,
  createShedRoofGeometry,
} from './architecturalGeometries.ts';
import type { MaterialKit } from './proceduralMaterials.ts';
import { pickConfidenceMaterial } from './proceduralMaterials.ts';
import type { Confidence } from '../data/schemas.ts';

interface AgoraProps {
  kit: MaterialKit;
  isRoman: boolean;
  isStrict: boolean;
  evidenceOverlay: 'off' | 'confidence' | 'strict';
  onSelect: (id?: string) => void;
}

function useInstanced(
  count: number,
  configure: (dummy: THREE.Object3D, i: number) => void
) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      configure(dummy, i);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [count, configure]);
  return ref;
}

/**
 * Evidence-Upgraded Roman Agora (AG-01..08, Sources A/B/C/F, E26):
 *   - Gray-veined Corinthian shafts + Corinthian bell-calathus capitals vs white Milas trim
 *   - Three-fascia stepped architrave, 1.30 m West back-wall marble dado (AG-08)
 *   - Double-aisled N/S porticoes with inner columns & double-pitched gable roofs (Pagello section)
 *   - Single-aisled E/W shed porticoes (W = 7.25 m, E = 7.40 m, E col 4.14 m, top 6.17 m)
 *   - East entrance vestibule irregular polychrome opus sectile inlay (Angiolillo 2022, E26)
 *   - Measured Central Agora Naiskos a Edicola (NK-01..07, Masturzo 1995, E24 — NO invented roof!)
 */
export function AgoraComplex({ kit, isRoman, isStrict, evidenceOverlay, onSelect }: AgoraProps) {
  const mat = (normal: THREE.Material, conf: Confidence) =>
    evidenceOverlay === 'confidence' ? pickConfidenceMaterial(kit, conf) : normal;

  const cols = useMemo(() => getAgoraColumnPositions(), []);
  const innerCols = useMemo(() => getAgoraInnerNSColumns(), []);
  const walls = useMemo(() => getAgoraBackWalls(), []);
  const baseY = AGORA_METRICS.baseY;
  const colH = AGORA_METRICS.colHeight; // 4.14 m (AG-01)

  const atticGeo = useMemo(() => createAtticBaseGeometry(), []);
  const shaftGeo = useMemo(() => createEntasisColumnShaftGeometry(3.26), []);
  const capGeo = useMemo(() => createCorinthianCapitalGeometry(0.42), []);
  const gableNSRoofGeo = useMemo(() => createPitchedGableRoofGeometry(48.8, 7.9, 1.35, 0.3), []);
  const shedERoofGeo = useMemo(() => createShedRoofGeometry(32.2, AGORA_METRICS.eastStoaDepth + 1.0, 1.35, 0.12), []);
  const shedWRoofGeo = useMemo(() => createShedRoofGeometry(32.2, AGORA_METRICS.westStoaDepth + 1.0, 1.35, 0.12), []);
  const amphoraGeo = useMemo(() => createAmphoraGeometry(), []);
  const propPedGeo = useMemo(() => createPedimentTriangleGeometry(12.2, 1.9, 0.6), []);
  const propRoofGeo = useMemo(() => createPitchedGableRoofGeometry(12.4, 4.6, 2.0, 0.35), []);

  useEffect(() => {
    return () => {
      atticGeo.dispose();
      shaftGeo.dispose();
      capGeo.dispose();
      gableNSRoofGeo.dispose();
      shedERoofGeo.dispose();
      shedWRoofGeo.dispose();
      amphoraGeo.dispose();
      propPedGeo.dispose();
      propRoofGeo.dispose();
    };
  }, [atticGeo, shaftGeo, capGeo, gableNSRoofGeo, shedERoofGeo, shedWRoofGeo, amphoraGeo, propPedGeo, propRoofGeo]);

  // Outer columns sit cleanly on raised stylobate top (baseY + 0.30); total column ≈ 4.14 m (AG-01)
  const plinthRef = useInstanced(cols.length, (d, i) => {
    d.position.set(cols[i].x, baseY + 0.40, cols[i].z);
  });
  const atticRef = useInstanced(cols.length, (d, i) => {
    d.position.set(cols[i].x, baseY + 0.50, cols[i].z);
  });
  const shaftRef = useInstanced(cols.length, (d, i) => {
    d.position.set(cols[i].x, baseY + 0.76, cols[i].z);
  });
  const capRef = useInstanced(cols.length, (d, i) => {
    d.position.set(cols[i].x, baseY + 4.02, cols[i].z);
  });
  const abacusRef = useInstanced(cols.length, (d, i) => {
    d.position.set(cols[i].x, baseY + 4.52, cols[i].z);
  });
  const aoRef = useInstanced(cols.length, (d, i) => {
    d.position.set(cols[i].x, baseY + 0.312, cols[i].z);
    d.rotation.set(-Math.PI / 2, 0, 0);
    d.scale.set(1.55, 1.55, 1);
  });

  // Inner double-aisle support row for N/S porticoes (Source B Pagello section)
  const innerShaftRef = useInstanced(innerCols.length, (d, i) => {
    d.position.set(innerCols[i].x, baseY + 0.76, innerCols[i].z);
  });
  const innerCapRef = useInstanced(innerCols.length, (d, i) => {
    d.position.set(innerCols[i].x, baseY + 4.02, innerCols[i].z);
  });

  const raftersNS = useMemo(() => {
    const out: number[] = [];
    for (let x = -22; x <= 22; x += 2.2) out.push(x);
    return out;
  }, []);
  const raftersEW = useMemo(() => {
    const out: number[] = [];
    for (let z = -15.4; z <= 15.4; z += 2.2) out.push(z);
    return out;
  }, []);

  const showDressing = isRoman && !isStrict;
  const nk = AGORA_METRICS;

  return (
    <group name="feature-agora" onClick={(e) => { e.stopPropagation(); onSelect('agora'); }}>
      {/* Main Proconnesos/veined marble civic plaza — top at baseY + 0.18 */}
      <mesh position={[0, baseY - 0.02, 0]} receiveShadow material={mat(kit.agoraMarblePaving, 'B')}>
        <boxGeometry args={[48.0, 0.4, 48.0]} />
      </mesh>

      {/* East Agora Entrance Vestibule irregular polychrome opus sectile ONLY (Angiolillo 2022, E26) */}
      <mesh
        position={[20.2, baseY + 0.315, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        receiveShadow
        material={mat(kit.opusSectileVestibule, 'B')}
      >
        <planeGeometry args={[5.8, 5.8]} />
      </mesh>

      {/* Recessed perimeter stone rainwater gutter */}
      <mesh position={[0, baseY + 0.195, -15.2]} receiveShadow material={mat(kit.limestoneDark, 'B')}>
        <boxGeometry args={[31.2, 0.03, 0.42]} />
      </mesh>
      <mesh position={[0, baseY + 0.195, 15.2]} receiveShadow material={mat(kit.limestoneDark, 'B')}>
        <boxGeometry args={[31.2, 0.03, 0.42]} />
      </mesh>
      <mesh position={[-15.2, baseY + 0.195, 0]} receiveShadow material={mat(kit.limestoneDark, 'B')}>
        <boxGeometry args={[0.42, 0.03, 30.0]} />
      </mesh>
      <mesh position={[15.2, baseY + 0.195, 0]} receiveShadow material={mat(kit.limestoneDark, 'B')}>
        <boxGeometry args={[0.42, 0.03, 30.0]} />
      </mesh>

      {/* Raised travertine stylobate curbs (proud outer edge ±24.12 — ZERO z-fighting!) */}
      <mesh position={[0, baseY + 0.24, -20.26]} receiveShadow material={mat(kit.limestoneTrim, 'B')}>
        <boxGeometry args={[48.24, 0.12, 7.72]} />
      </mesh>
      <mesh position={[0, baseY + 0.24, 20.26]} receiveShadow material={mat(kit.limestoneTrim, 'B')}>
        <boxGeometry args={[48.24, 0.12, 7.72]} />
      </mesh>
      <mesh position={[-20.26, baseY + 0.24, 0]} receiveShadow material={mat(kit.limestoneTrim, 'B')}>
        <boxGeometry args={[7.72, 0.12, 32.78]} />
      </mesh>
      <mesh position={[20.26, baseY + 0.24, 0]} receiveShadow material={mat(kit.limestoneTrim, 'B')}>
        <boxGeometry args={[7.72, 0.12, 32.78]} />
      </mesh>

      {/* Polychrome central plaza inlay */}
      <mesh position={[0, baseY + 0.198, 0]} receiveShadow material={mat(kit.polychromeAccentMarble, 'C')}>
        <boxGeometry args={[12.4, 0.035, 12.4]} />
      </mesh>
      <mesh position={[0, baseY + 0.23, 0]} receiveShadow material={mat(kit.limestoneTrim, 'C')}>
        <boxGeometry args={[9.2, 0.03, 9.2]} />
      </mesh>

      {/* North arrival Roman flagstone causeway & south Bouleuterion apron */}
      <mesh position={[0, baseY - 0.04, -39.2]} receiveShadow material={mat(kit.stoneRoad, 'C')}>
        <boxGeometry args={[8.8, 0.4, 29.6]} />
      </mesh>
      <mesh position={[0, baseY - 0.02, 26.0]} receiveShadow material={mat(kit.agoraMarblePaving, 'B')}>
        <boxGeometry args={[29, 0.36, 3.2]} />
      </mesh>

      {/* Measured Central Agora Naiskos a Edicola (NK-01..07, Masturzo 1995 E24 — NO invented roof!) */}
      <group
        name="feature-agora-naiskos"
        position={[nk.naiskosX, baseY + 0.18, nk.naiskosZ]}
        onClick={(e) => {
          e.stopPropagation();
          onSelect('agora-naiskos');
        }}
      >
        {/* Step 1 crepidoma meeting Roman walking level (NK-07: rise 0.196 m, tread 0.303 m) */}
        <mesh position={[0, nk.naiskosStepRise * 0.5, 0]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'A')}>
          <boxGeometry args={[nk.naiskosExtW + nk.naiskosStepTread * 2, nk.naiskosStepRise, nk.naiskosExtD + nk.naiskosStepTread * 2]} />
        </mesh>
        {/* Base moulding (NK-06: 0.145 m) */}
        <mesh position={[0, nk.naiskosStepRise + nk.naiskosBaseMouldH * 0.5, 0]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'A')}>
          <boxGeometry args={[nk.naiskosExtW + 0.16, nk.naiskosBaseMouldH, nk.naiskosExtD + 0.16]} />
        </mesh>
        {/* 4 orthostat wall courses (NK-01: 2.454 x 2.144 m; NK-02 inner; NK-04: 3.130 m) */}
        <mesh position={[0, nk.naiskosStepRise + nk.naiskosBaseMouldH + nk.naiskosOrthostatH * 0.5, -nk.naiskosExtD * 0.5 + 0.14]} castShadow receiveShadow material={mat(kit.limestoneWall, 'B')}>
          <boxGeometry args={[nk.naiskosExtW, nk.naiskosOrthostatH, 0.28]} />
        </mesh>
        <mesh position={[-nk.naiskosExtW * 0.5 + 0.14, nk.naiskosStepRise + nk.naiskosBaseMouldH + nk.naiskosOrthostatH * 0.5, 0]} castShadow receiveShadow material={mat(kit.limestoneWall, 'B')}>
          <boxGeometry args={[0.28, nk.naiskosOrthostatH, nk.naiskosExtD - 0.28]} />
        </mesh>
        <mesh position={[nk.naiskosExtW * 0.5 - 0.14, nk.naiskosStepRise + nk.naiskosBaseMouldH + nk.naiskosOrthostatH * 0.5, 0]} castShadow receiveShadow material={mat(kit.limestoneWall, 'B')}>
          <boxGeometry args={[0.28, nk.naiskosOrthostatH, nk.naiskosExtD - 0.28]} />
        </mesh>
        {/* Front distyle-in-antis hypothetical columns (NK-03: 0.510 m from anta face) */}
        {[-0.64, 0.64].map((cx, ci) => (
          <mesh key={`nkc-${ci}`} position={[cx, nk.naiskosStepRise + nk.naiskosBaseMouldH + nk.naiskosOrthostatH * 0.5, nk.naiskosExtD * 0.5 - 0.51]} castShadow material={mat(kit.agoraMarbleShaftGray, 'C')}>
            <cylinderGeometry args={[0.15, 0.18, nk.naiskosOrthostatH, 14]} />
          </mesh>
        ))}
        {/* Surviving architrave block (NK-05: 0.285 m) — upper entablature & roof explicitly omitted! */}
        <mesh position={[0, nk.naiskosStepRise + nk.naiskosBaseMouldH + nk.naiskosOrthostatH + nk.naiskosArchitraveH * 0.5, 0]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'B')}>
          <boxGeometry args={[nk.naiskosExtW + 0.24, nk.naiskosArchitraveH, nk.naiskosExtD + 0.24]} />
        </mesh>
      </group>

      {isRoman && (
        <>
          {/* Outer Corinthian colonnade: gray veined shafts vs white Milas bases & Corinthian capitals (Source A/C) */}
          <instancedMesh ref={plinthRef} args={[undefined, undefined, cols.length]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'B')}>
            <boxGeometry args={[0.98, 0.2, 0.98]} />
          </instancedMesh>
          <instancedMesh ref={atticRef} args={[atticGeo, undefined, cols.length]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'B')} />
          <instancedMesh ref={shaftRef} args={[shaftGeo, undefined, cols.length]} castShadow receiveShadow material={mat(kit.agoraMarbleShaftGray, 'B')} />
          <instancedMesh ref={capRef} args={[capGeo, undefined, cols.length]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')} />
          <instancedMesh ref={abacusRef} args={[undefined, undefined, cols.length]} castShadow receiveShadow material={mat(kit.polychromeAccentMarble, 'C')}>
            <boxGeometry args={[0.88, 0.14, 0.88]} />
          </instancedMesh>
          <instancedMesh ref={aoRef} args={[undefined, undefined, cols.length]} material={kit.contactAo}>
            <planeGeometry args={[1, 1]} />
          </instancedMesh>

          {/* Double-aisled N/S portico inner column rows (Source B Pagello section) */}
          <instancedMesh ref={innerShaftRef} args={[shaftGeo, undefined, innerCols.length]} castShadow receiveShadow material={mat(kit.agoraMarbleColumn, 'B')} />
          <instancedMesh ref={innerCapRef} args={[capGeo, undefined, innerCols.length]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')} />

          {/* Ashlar rear stoa walls strictly between stylobate (+0.30) and architrave underside (+4.60) */}
          {walls.map((w) => (
            <mesh
              key={w.id}
              position={[w.cx, baseY + 2.45, w.cz]}
              castShadow
              receiveShadow
              material={mat(kit.limestoneWall, 'B')}
            >
              <boxGeometry args={[w.sizeX, 4.30, w.sizeZ]} />
            </mesh>
          ))}

          {/* AG-08: 1.30 m marble wainscoting dado inferred from fasteners on West back wall */}
          {[-12, 12].map((dz) => (
            <mesh
              key={`w-dado-${dz}`}
              position={[-23.22, baseY + 0.30 + AGORA_METRICS.westMarbleDadoH * 0.5, dz]}
              receiveShadow
              material={mat(kit.limestoneTrim, 'B')}
            >
              <boxGeometry args={[0.08, AGORA_METRICS.westMarbleDadoH, 11.4]} />
            </mesh>
          ))}

          {/* Recessed civic tabernae doorways along W & E rear stoa walls */}
          {[-12, -7.2, 7.2, 12].map((dz) => (
            <group key={`tab-${dz}`}>
              {[-23.22, 23.22].map((wx, wi) => (
                <group key={wi} position={[wx, baseY + 1.65, dz]}>
                  <mesh material={kit.darkRecess}>
                    <boxGeometry args={[0.08, 2.7, 1.8]} />
                  </mesh>
                  <mesh position={[0, 1.46, 0]} castShadow material={mat(kit.limestoneTrim, 'C')}>
                    <boxGeometry args={[0.26, 0.28, 2.3]} />
                  </mesh>
                  <mesh position={[0, 0, -1.02]} material={mat(kit.limestoneTrim, 'C')}>
                    <boxGeometry args={[0.24, 2.75, 0.24]} />
                  </mesh>
                  <mesh position={[0, 0, 1.02]} material={mat(kit.limestoneTrim, 'C')}>
                    <boxGeometry args={[0.24, 2.75, 0.24]} />
                  </mesh>
                </group>
              ))}
            </group>
          ))}

          {/* Three-fascia white Milas stepped architrave, frieze & cornice reaching AG-02 ≈ 6.17 m! */}
          {[
            { pos: [0, -20.25] as [number, number], arch: [48.20, 7.70] as [number, number], frie: [48.38, 7.88] as [number, number], corn: [48.92, 8.40] as [number, number] },
            { pos: [0, 20.25] as [number, number], arch: [48.20, 7.70] as [number, number], frie: [48.38, 7.88] as [number, number], corn: [48.92, 8.40] as [number, number] },
            { pos: [-20.25, 0] as [number, number], arch: [7.70, 32.5] as [number, number], frie: [7.88, 32.3] as [number, number], corn: [8.40, 31.7] as [number, number] },
            { pos: [20.25, 0] as [number, number], arch: [7.70, 32.5] as [number, number], frie: [7.88, 32.3] as [number, number], corn: [8.40, 31.7] as [number, number] },
          ].map((wing, idx) => (
            <group key={`wing-${idx}`}>
              {/* 3 stepped fascias (y = 4.60 .. 5.20) */}
              <mesh position={[wing.pos[0], baseY + 4.70, wing.pos[1]]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')}>
                <boxGeometry args={[wing.arch[0] - 0.14, 0.20, wing.arch[1] - 0.14]} />
              </mesh>
              <mesh position={[wing.pos[0], baseY + 4.90, wing.pos[1]]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')}>
                <boxGeometry args={[wing.arch[0] - 0.06, 0.20, wing.arch[1] - 0.06]} />
              </mesh>
              <mesh position={[wing.pos[0], baseY + 5.10, wing.pos[1]]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')}>
                <boxGeometry args={[wing.arch[0], 0.20, wing.arch[1]]} />
              </mesh>
              {/* Frieze (y = 5.20 .. 5.75) */}
              <mesh position={[wing.pos[0], baseY + 5.475, wing.pos[1]]} castShadow receiveShadow material={mat(kit.polychromeAccentMarble, 'C')}>
                <boxGeometry args={[wing.frie[0], 0.55, wing.frie[1]]} />
              </mesh>
              {/* Cornice reaching AG-02 ≈ 6.17 m (y = 5.75 .. 6.17) */}
              <mesh position={[wing.pos[0], baseY + 5.96, wing.pos[1]]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')}>
                <boxGeometry args={[wing.corn[0], 0.42, wing.corn[1]]} />
              </mesh>
            </group>
          ))}

          {/* Coffered Mediterranean cedar ceiling soffit panels above portico rafters */}
          <mesh position={[0, baseY + 4.58, -20.0]} receiveShadow material={mat(kit.timberCeiling, 'C')}>
            <boxGeometry args={[46.8, 0.04, 6.8]} />
          </mesh>
          <mesh position={[0, baseY + 4.58, 20.0]} receiveShadow material={mat(kit.timberCeiling, 'C')}>
            <boxGeometry args={[46.8, 0.04, 6.8]} />
          </mesh>
          <mesh position={[-20.0, baseY + 4.58, 0]} receiveShadow material={mat(kit.timberCeiling, 'C')}>
            <boxGeometry args={[6.8, 0.04, 33.2]} />
          </mesh>
          <mesh position={[20.0, baseY + 4.58, 0]} receiveShadow material={mat(kit.timberCeiling, 'C')}>
            <boxGeometry args={[6.8, 0.04, 33.2]} />
          </mesh>

          {/* Source B (Pagello section): Double-pitched gable roofs on N/S, single-aisled shed roofs on E/W! */}
          <mesh position={[0, baseY + 6.17, -20.25]} geometry={gableNSRoofGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')} />
          <mesh position={[0, baseY + 6.17, 20.25]} geometry={gableNSRoofGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')} />
          <mesh position={[-20.25, baseY + 6.17, 0]} rotation={[0, Math.PI / 2, 0]} geometry={shedWRoofGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')} />
          <mesh position={[20.25, baseY + 6.17, 0]} rotation={[0, -Math.PI / 2, 0]} geometry={shedERoofGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')} />

          {/* Exposed dark cedar portico ceiling rafters */}
          {raftersNS.map((rx) => (
            <group key={`raf-ns-${rx}`}>
              <mesh position={[rx, baseY + 4.46, -20.0]} material={mat(kit.timberDark, 'C')}>
                <boxGeometry args={[0.22, 0.24, 6.8]} />
              </mesh>
              <mesh position={[rx, baseY + 4.46, 20.0]} material={mat(kit.timberDark, 'C')}>
                <boxGeometry args={[0.22, 0.24, 6.8]} />
              </mesh>
            </group>
          ))}
          {raftersEW.map((rz) => (
            <group key={`raf-ew-${rz}`}>
              <mesh position={[-20.0, baseY + 4.46, rz]} material={mat(kit.timberDark, 'C')}>
                <boxGeometry args={[6.8, 0.24, 0.22]} />
              </mesh>
              <mesh position={[20.0, baseY + 4.46, rz]} material={mat(kit.timberDark, 'C')}>
                <boxGeometry args={[6.8, 0.24, 0.22]} />
              </mesh>
            </group>
          ))}

          {/* Monumental North Propylon entrance portico framing arrival axis (8.4 m clear portal) */}
          <group name="agora-north-propylon" position={[0, baseY, -25.8]}>
            {[-5.6, -4.4, 4.4, 5.6].map((px, i) => (
              <group key={`prop-col-${i}`} position={[px, 0, -0.4]}>
                <mesh position={[0, 0.34, 0]} castShadow material={mat(kit.limestoneTrim, 'C')}>
                  <boxGeometry args={[0.96, 0.22, 0.96]} />
                </mesh>
                <mesh position={[0, 2.52, 0]} castShadow material={mat(kit.agoraMarbleShaftGray, 'C')}>
                  <cylinderGeometry args={[0.31, 0.36, colH, 16]} />
                </mesh>
                <mesh position={[0, 4.70, 0]} castShadow material={mat(kit.limestoneTrim, 'C')}>
                  <boxGeometry args={[0.9, 0.2, 0.9]} />
                </mesh>
              </group>
            ))}
            <mesh position={[0, 5.10, -0.2]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')}>
              <boxGeometry args={[12.4, 0.56, 3.6]} />
            </mesh>
            <mesh position={[0, 5.53, -0.2]} castShadow receiveShadow material={mat(kit.polychromeAccentMarble, 'C')}>
              <boxGeometry args={[12.6, 0.3, 3.8]} />
            </mesh>
            <mesh position={[0, 5.82, -0.2]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')}>
              <boxGeometry args={[13.0, 0.26, 4.1]} />
            </mesh>
            <mesh position={[0, 5.95, -1.9]} geometry={propPedGeo} castShadow material={mat(kit.limestoneTrim, 'C')} />
            <mesh position={[0, 5.95, -0.2]} geometry={propRoofGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')} />
          </group>

          {showDressing && (
            <group name="agora-dressing">
              {[-10, 10].map((z) => (
                <group key={`bench-${z}`}>
                  <mesh position={[-22.3, baseY + 0.58, z]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')}>
                    <boxGeometry args={[0.72, 0.56, 3.2]} />
                  </mesh>
                  <mesh position={[22.3, baseY + 0.58, z]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')}>
                    <boxGeometry args={[0.72, 0.56, 3.2]} />
                  </mesh>
                </group>
              ))}
              {[{ x: -11.5, z: -11.8 }, { x: 11.5, z: 11.8 }].map((st, idx) => (
                <group key={`stall-${idx}`} position={[st.x, baseY + 0.18, st.z]}>
                  {[[-1.4, -0.9], [1.4, -0.9], [-1.4, 0.9], [1.4, 0.9]].map(([px, pz], pi) => (
                    <mesh key={pi} position={[px, 1.25, pz]} castShadow material={kit.timberDark}>
                      <boxGeometry args={[0.1, 2.5, 0.1]} />
                    </mesh>
                  ))}
                  <mesh position={[0, 2.55, 0]} rotation={[0.08, 0, 0]} castShadow material={kit.linenCanopy}>
                    <boxGeometry args={[3.3, 0.05, 2.3]} />
                  </mesh>
                  <mesh position={[0, 0.45, 0]} castShadow receiveShadow material={kit.timberDark}>
                    <boxGeometry args={[2.6, 0.9, 1.0]} />
                  </mesh>
                  <mesh position={[-0.75, 0.9, 0.05]} geometry={amphoraGeo} castShadow material={kit.terracottaRoof} />
                  <mesh position={[0.55, 0.9, -0.1]} geometry={amphoraGeo} scale={[0.92, 0.92, 0.92]} castShadow material={kit.terracottaRoof} />
                  <mesh position={[-1.75, 0.0, 0.45]} geometry={amphoraGeo} scale={[1.1, 1.05, 1.1]} castShadow material={kit.terracottaRoof} />
                </group>
              ))}
              {[[-12.2, 12.2], [12.2, -12.2]].map(([px, pz], idx) => (
                <group key={`plinth-${idx}`} position={[px, baseY + 0.18, pz]}>
                  <mesh position={[0, 0.15, 0]} castShadow receiveShadow material={kit.limestoneDark}>
                    <boxGeometry args={[1.5, 0.3, 1.5]} />
                  </mesh>
                  <mesh position={[0, 0.85, 0]} castShadow receiveShadow material={kit.limestoneTrim}>
                    <boxGeometry args={[1.05, 1.1, 1.05]} />
                  </mesh>
                  <mesh position={[0, 1.48, 0]} castShadow material={kit.limestoneTrim}>
                    <boxGeometry args={[1.32, 0.18, 1.32]} />
                  </mesh>
                </group>
              ))}
            </group>
          )}
        </>
      )}

      {!isRoman &&
        walls.map((w) => (
          <mesh key={`ev-${w.id}`} position={[w.cx, baseY + 0.38, w.cz]} material={mat(kit.limestoneDark, 'B')}>
            <boxGeometry args={[w.sizeX, 0.76, w.sizeZ]} />
          </mesh>
        ))}
    </group>
  );
}
