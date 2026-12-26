import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { AGORA_METRICS, getAgoraBackWalls, getAgoraColumnPositions } from './agoraGeometry.ts';
import {
  createAmphoraGeometry,
  createAtticBaseGeometry,
  createClassicalCapitalGeometry,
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
  onSelect: () => void;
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
 * Visual Overhaul Pass 2 — Sculpted Roman Agora (135–139 CE Imperial redevelopment):
 *   - Strict vertical stacking + stepped horizontal projections (ZERO coplanar wall/stylobate/architrave z-fighting!)
 *   - Coffered Mediterranean cedar timber ceiling soffits above exposed rafters
 *   - Monumental North Propylon entrance portico framing the mainland arrival causeway
 *   - Sculpted Attic-Ionic bases, entasis fluted columns, echinus capitals, contact AO & amphorae
 */
export function AgoraComplex({ kit, isRoman, isStrict, evidenceOverlay, onSelect }: AgoraProps) {
  const mat = (normal: THREE.Material, conf: Confidence) =>
    evidenceOverlay === 'confidence' ? pickConfidenceMaterial(kit, conf) : normal;

  const cols = useMemo(() => getAgoraColumnPositions(), []);
  const walls = useMemo(() => getAgoraBackWalls(), []);
  const baseY = AGORA_METRICS.baseY;
  const colH = AGORA_METRICS.colHeight;

  const atticGeo = useMemo(() => createAtticBaseGeometry(), []);
  const shaftGeo = useMemo(() => createEntasisColumnShaftGeometry(3.88), []);
  const capGeo = useMemo(() => createClassicalCapitalGeometry(), []);
  const roofNSGeo = useMemo(() => createShedRoofGeometry(49.2, 8.6, 1.35, 0.12), []);
  const roofEWGeo = useMemo(() => createShedRoofGeometry(32.4, 8.6, 1.35, 0.12), []);
  const amphoraGeo = useMemo(() => createAmphoraGeometry(), []);
  const propPedGeo = useMemo(() => createPedimentTriangleGeometry(12.2, 1.9, 0.6), []);
  const propRoofGeo = useMemo(() => createPitchedGableRoofGeometry(12.4, 4.6, 2.0, 0.35), []);

  useEffect(() => {
    return () => {
      atticGeo.dispose();
      shaftGeo.dispose();
      capGeo.dispose();
      roofNSGeo.dispose();
      roofEWGeo.dispose();
      amphoraGeo.dispose();
      propPedGeo.dispose();
      propRoofGeo.dispose();
    };
  }, [atticGeo, shaftGeo, capGeo, roofNSGeo, roofEWGeo, amphoraGeo, propPedGeo, propRoofGeo]);

  // Columns sit cleanly on raised stylobate top (baseY + 0.30)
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
    d.position.set(cols[i].x, baseY + 4.64, cols[i].z);
  });
  const abacusRef = useInstanced(cols.length, (d, i) => {
    d.position.set(cols[i].x, baseY + colH + 0.16, cols[i].z);
  });
  const aoRef = useInstanced(cols.length, (d, i) => {
    d.position.set(cols[i].x, baseY + 0.312, cols[i].z);
    d.rotation.set(-Math.PI / 2, 0, 0);
    d.scale.set(1.55, 1.55, 1);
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

  return (
    <group name="feature-agora" onClick={(e) => { e.stopPropagation(); onSelect(); }}>
      {/* Main veined marble civic plaza — top at baseY + 0.18 (outer face ±24.0) */}
      <mesh position={[0, baseY - 0.02, 0]} receiveShadow material={mat(kit.agoraMarblePaving, 'B')}>
        <boxGeometry args={[48.0, 0.4, 48.0]} />
      </mesh>

      {/* Recessed perimeter stone rainwater gutter (top baseY + 0.21) */}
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

      {/* Raised travertine stylobate curbs — project proudly to ±24.12 (ZERO coplanar seam with walls or plaza!) */}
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

      {/* Polychrome central plaza inlay (3 cm clean vertical separation) */}
      <mesh position={[0, baseY + 0.198, 0]} receiveShadow material={mat(kit.polychromeAccentMarble, 'C')}>
        <boxGeometry args={[12.4, 0.035, 12.4]} />
      </mesh>
      <mesh position={[0, baseY + 0.23, 0]} receiveShadow material={mat(kit.limestoneTrim, 'C')}>
        <boxGeometry args={[9.2, 0.03, 9.2]} />
      </mesh>

      {/* North arrival Roman flagstone causeway & south Bouleuterion threshold apron */}
      <mesh position={[0, baseY - 0.04, -39.2]} receiveShadow material={mat(kit.stoneRoad, 'C')}>
        <boxGeometry args={[8.8, 0.4, 29.6]} />
      </mesh>
      <mesh position={[0, baseY - 0.02, 26.0]} receiveShadow material={mat(kit.agoraMarblePaving, 'B')}>
        <boxGeometry args={[29, 0.36, 3.2]} />
      </mesh>

      {isRoman && (
        <>
          {/* Sculpted classical columns */}
          <instancedMesh ref={plinthRef} args={[undefined, undefined, cols.length]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'B')}>
            <boxGeometry args={[0.98, 0.2, 0.98]} />
          </instancedMesh>
          <instancedMesh ref={atticRef} args={[atticGeo, undefined, cols.length]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'B')} />
          <instancedMesh ref={shaftRef} args={[shaftGeo, undefined, cols.length]} castShadow receiveShadow material={mat(kit.agoraMarbleColumn, 'B')} />
          <instancedMesh ref={capRef} args={[capGeo, undefined, cols.length]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')} />
          <instancedMesh ref={abacusRef} args={[undefined, undefined, cols.length]} castShadow receiveShadow material={mat(kit.polychromeAccentMarble, 'C')}>
            <boxGeometry args={[0.88, 0.16, 0.88]} />
          </instancedMesh>
          <instancedMesh ref={aoRef} args={[undefined, undefined, cols.length]} material={kit.contactAo}>
            <planeGeometry args={[1, 1]} />
          </instancedMesh>

          {/* Ashlar rear stoa walls strictly between stylobate top (+0.30) and architrave underside (+5.07)! */}
          {walls.map((w) => (
            <mesh
              key={w.id}
              position={[w.cx, baseY + 2.685, w.cz]}
              castShadow
              receiveShadow
              material={mat(kit.limestoneWall, 'B')}
            >
              <boxGeometry args={[w.sizeX, 4.77, w.sizeZ]} />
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

          {/* Stepped layered entablature (architrave +0.30..5.07 gap -> ZERO z-fighting!) */}
          {[
            { pos: [0, -20.25] as [number, number], arch: [48.20, 7.70] as [number, number], frie: [48.36, 7.86] as [number, number], corn: [48.88, 8.36] as [number, number] },
            { pos: [0, 20.25] as [number, number], arch: [48.20, 7.70] as [number, number], frie: [48.36, 7.86] as [number, number], corn: [48.88, 8.36] as [number, number] },
            { pos: [-20.25, 0] as [number, number], arch: [7.70, 32.5] as [number, number], frie: [7.86, 32.3] as [number, number], corn: [8.36, 31.7] as [number, number] },
            { pos: [20.25, 0] as [number, number], arch: [7.70, 32.5] as [number, number], frie: [7.86, 32.3] as [number, number], corn: [8.36, 31.7] as [number, number] },
          ].map((wing, idx) => (
            <group key={`wing-${idx}`}>
              {/* Architrave: y = baseY + 5.07 .. 5.49 */}
              <mesh position={[wing.pos[0], baseY + 5.28, wing.pos[1]]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')}>
                <boxGeometry args={[wing.arch[0], 0.42, wing.arch[1]]} />
              </mesh>
              {/* Polychrome frieze: y = baseY + 5.49 .. 5.79 */}
              <mesh position={[wing.pos[0], baseY + 5.64, wing.pos[1]]} castShadow receiveShadow material={mat(kit.polychromeAccentMarble, 'C')}>
                <boxGeometry args={[wing.frie[0], 0.30, wing.frie[1]]} />
              </mesh>
              {/* Cornice: y = baseY + 5.79 .. 6.03 */}
              <mesh position={[wing.pos[0], baseY + 5.91, wing.pos[1]]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')}>
                <boxGeometry args={[wing.corn[0], 0.24, wing.corn[1]]} />
              </mesh>
            </group>
          ))}

          {/* Coffered Mediterranean cedar ceiling soffit panels above portico rafters */}
          <mesh position={[0, baseY + 5.05, -20.0]} receiveShadow material={mat(kit.timberCeiling, 'C')}>
            <boxGeometry args={[46.8, 0.04, 6.8]} />
          </mesh>
          <mesh position={[0, baseY + 5.05, 20.0]} receiveShadow material={mat(kit.timberCeiling, 'C')}>
            <boxGeometry args={[46.8, 0.04, 6.8]} />
          </mesh>
          <mesh position={[-20.0, baseY + 5.05, 0]} receiveShadow material={mat(kit.timberCeiling, 'C')}>
            <boxGeometry args={[6.8, 0.04, 33.2]} />
          </mesh>
          <mesh position={[20.0, baseY + 5.05, 0]} receiveShadow material={mat(kit.timberCeiling, 'C')}>
            <boxGeometry args={[6.8, 0.04, 33.2]} />
          </mesh>

          {/* True sloped shed terracotta portico roofs pitching smoothly into the Agora square */}
          <mesh position={[0, baseY + 6.03, -20.25]} geometry={roofNSGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')} />
          <mesh position={[0, baseY + 6.03, 20.25]} rotation={[0, Math.PI, 0]} geometry={roofNSGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')} />
          <mesh position={[-20.25, baseY + 6.03, 0]} rotation={[0, Math.PI / 2, 0]} geometry={roofEWGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')} />
          <mesh position={[20.25, baseY + 6.03, 0]} rotation={[0, -Math.PI / 2, 0]} geometry={roofEWGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')} />

          {/* Exposed dark cedar portico ceiling rafters */}
          {raftersNS.map((rx) => (
            <group key={`raf-ns-${rx}`}>
              <mesh position={[rx, baseY + 4.92, -20.0]} material={mat(kit.timberDark, 'C')}>
                <boxGeometry args={[0.22, 0.24, 6.8]} />
              </mesh>
              <mesh position={[rx, baseY + 4.92, 20.0]} material={mat(kit.timberDark, 'C')}>
                <boxGeometry args={[0.22, 0.24, 6.8]} />
              </mesh>
            </group>
          ))}
          {raftersEW.map((rz) => (
            <group key={`raf-ew-${rz}`}>
              <mesh position={[-20.0, baseY + 4.92, rz]} material={mat(kit.timberDark, 'C')}>
                <boxGeometry args={[6.8, 0.24, 0.22]} />
              </mesh>
              <mesh position={[20.0, baseY + 4.92, rz]} material={mat(kit.timberDark, 'C')}>
                <boxGeometry args={[6.8, 0.24, 0.22]} />
              </mesh>
            </group>
          ))}

          {/* Monumental North Propylon entrance portico framing the arrival axis (8.4 m clear portal!) */}
          <group name="agora-north-propylon" position={[0, baseY, -25.8]}>
            {[-5.6, -4.4, 4.4, 5.6].map((px, i) => (
              <group key={`prop-col-${i}`} position={[px, 0, -0.4]}>
                <mesh position={[0, 0.34, 0]} castShadow material={mat(kit.limestoneTrim, 'C')}>
                  <boxGeometry args={[0.96, 0.22, 0.96]} />
                </mesh>
                <mesh position={[0, 2.75, 0]} castShadow material={mat(kit.agoraMarbleColumn, 'C')}>
                  <cylinderGeometry args={[0.31, 0.36, 4.6, 16]} />
                </mesh>
                <mesh position={[0, 5.14, 0]} castShadow material={mat(kit.limestoneTrim, 'C')}>
                  <boxGeometry args={[0.9, 0.2, 0.9]} />
                </mesh>
              </group>
            ))}
            <mesh position={[0, 5.52, -0.2]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')}>
              <boxGeometry args={[12.4, 0.56, 3.6]} />
            </mesh>
            <mesh position={[0, 5.95, -0.2]} castShadow receiveShadow material={mat(kit.polychromeAccentMarble, 'C')}>
              <boxGeometry args={[12.6, 0.3, 3.8]} />
            </mesh>
            <mesh position={[0, 6.24, -0.2]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')}>
              <boxGeometry args={[13.0, 0.26, 4.1]} />
            </mesh>
            <mesh position={[0, 6.37, -1.9]} geometry={propPedGeo} castShadow material={mat(kit.limestoneTrim, 'C')} />
            <mesh position={[0, 6.37, -0.2]} geometry={propRoofGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')} />
          </group>

          {/* Contextual period dressing resting cleanly on raised plaza (baseY + 0.18) */}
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
