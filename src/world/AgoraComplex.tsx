import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { AGORA_METRICS, getAgoraBackWalls, getAgoraColumnPositions } from './agoraGeometry.ts';
import {
  createAmphoraGeometry,
  createAtticBaseGeometry,
  createClassicalCapitalGeometry,
  createEntasisColumnShaftGeometry,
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
 * Visual Overhaul Pass 1 — Sculpted Roman Agora (135–139 CE Imperial redevelopment):
 *   - 2-step marble krepis + perimeter stone rainwater gutter channel
 *   - Instanced sculpted Attic-Ionic bases, entasis fluted column shafts, curved echinus capitals & contact AO
 *   - True sloped shed terracotta portico roofs pitching into the sunlit courtyard
 *   - Recessed dark tabernae shop doorways & ashlar wall pilasters along rear stoa walls
 *   - Sculpted LatheGeometry terracotta amphorae at linen market stalls (hidden in Strict/Evidence modes)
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
  const roofEWGeo = useMemo(() => createShedRoofGeometry(34.2, 8.6, 1.35, 0.12), []);
  const amphoraGeo = useMemo(() => createAmphoraGeometry(), []);

  useEffect(() => {
    return () => {
      atticGeo.dispose();
      shaftGeo.dispose();
      capGeo.dispose();
      roofNSGeo.dispose();
      roofEWGeo.dispose();
      amphoraGeo.dispose();
    };
  }, [atticGeo, shaftGeo, capGeo, roofNSGeo, roofEWGeo, amphoraGeo]);

  const plinthRef = useInstanced(cols.length, (d, i) => {
    d.position.set(cols[i].x, baseY + 0.14, cols[i].z);
  });
  const atticRef = useInstanced(cols.length, (d, i) => {
    d.position.set(cols[i].x, baseY + 0.24, cols[i].z);
  });
  const shaftRef = useInstanced(cols.length, (d, i) => {
    d.position.set(cols[i].x, baseY + 0.50, cols[i].z);
  });
  const capRef = useInstanced(cols.length, (d, i) => {
    d.position.set(cols[i].x, baseY + 4.38, cols[i].z);
  });
  const abacusRef = useInstanced(cols.length, (d, i) => {
    d.position.set(cols[i].x, baseY + colH - 0.1, cols[i].z);
  });
  const aoRef = useInstanced(cols.length, (d, i) => {
    d.position.set(cols[i].x, baseY + 0.088, cols[i].z);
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
      {/* Main fBM veined marble civic plaza (B) */}
      <mesh position={[0, baseY - 0.15, 0]} receiveShadow material={mat(kit.agoraMarblePaving, 'B')}>
        <boxGeometry args={[48, 0.3, 48]} />
      </mesh>

      {/* Recessed perimeter stone rainwater gutter framing the plaza */}
      <mesh position={[0, baseY + 0.008, -15.2]} receiveShadow material={mat(kit.limestoneDark, 'B')}>
        <boxGeometry args={[31.2, 0.02, 0.42]} />
      </mesh>
      <mesh position={[0, baseY + 0.008, 15.2]} receiveShadow material={mat(kit.limestoneDark, 'B')}>
        <boxGeometry args={[31.2, 0.02, 0.42]} />
      </mesh>
      <mesh position={[-15.2, baseY + 0.008, 0]} receiveShadow material={mat(kit.limestoneDark, 'B')}>
        <boxGeometry args={[0.42, 0.02, 30.8]} />
      </mesh>
      <mesh position={[15.2, baseY + 0.008, 0]} receiveShadow material={mat(kit.limestoneDark, 'B')}>
        <boxGeometry args={[0.42, 0.02, 30.8]} />
      </mesh>

      {/* Raised marble stylobate curbs framing all four colonnade wings */}
      <mesh position={[0, baseY + 0.04, -20.2]} receiveShadow material={mat(kit.limestoneTrim, 'B')}>
        <boxGeometry args={[48, 0.08, 7.6]} />
      </mesh>
      <mesh position={[0, baseY + 0.04, 20.2]} receiveShadow material={mat(kit.limestoneTrim, 'B')}>
        <boxGeometry args={[48, 0.08, 7.6]} />
      </mesh>
      <mesh position={[-20.2, baseY + 0.04, 0]} receiveShadow material={mat(kit.limestoneTrim, 'B')}>
        <boxGeometry args={[7.6, 0.08, 32.8]} />
      </mesh>
      <mesh position={[20.2, baseY + 0.04, 0]} receiveShadow material={mat(kit.limestoneTrim, 'B')}>
        <boxGeometry args={[7.6, 0.08, 32.8]} />
      </mesh>

      {/* Polychrome central plaza inlay (marmor Iassense accent interpretation, C) */}
      <mesh position={[0, baseY + 0.015, 0]} receiveShadow material={mat(kit.polychromeAccentMarble, 'C')}>
        <boxGeometry args={[12.4, 0.03, 12.4]} />
      </mesh>
      <mesh position={[0, baseY + 0.02, 0]} receiveShadow material={mat(kit.limestoneTrim, 'C')}>
        <boxGeometry args={[9.2, 0.032, 9.2]} />
      </mesh>

      {/* North arrival stone causeway & threshold apron toward Bouleuterion */}
      <mesh position={[0, baseY - 0.06, -39]} receiveShadow material={mat(kit.stoneRoad, 'C')}>
        <boxGeometry args={[8.8, 0.28, 30]} />
      </mesh>
      <mesh position={[0, baseY + 0.04, 26.2]} receiveShadow material={mat(kit.agoraMarblePaving, 'B')}>
        <boxGeometry args={[29, 0.22, 5.2]} />
      </mesh>

      {isRoman && (
        <>
          {/* Sculpted classical columns (plinth -> Attic base -> entasis fluted shaft -> echinus -> abacus) */}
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

          {/* Ashlar rear stoa walls */}
          {walls.map((w) => (
            <mesh
              key={w.id}
              position={[w.cx, baseY + AGORA_METRICS.wallHeight / 2, w.cz]}
              castShadow
              receiveShadow
              material={mat(kit.limestoneWall, 'B')}
            >
              <boxGeometry args={[w.sizeX, AGORA_METRICS.wallHeight, w.sizeZ]} />
            </mesh>
          ))}

          {/* Recessed civic tabernae doorways along W & E rear stoa walls (depth shadow cue) */}
          {[-12, -7.2, 7.2, 12].map((dz) => (
            <group key={`tab-${dz}`}>
              {[-23.22, 23.22].map((wx, wi) => (
                <group key={wi} position={[wx, baseY + 1.45, dz]}>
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

          {/* Layered entablature (architrave + rose frieze + projecting cornice) */}
          {[
            { pos: [0, -20.2] as [number, number], size: [48.2, 7.6] as [number, number] },
            { pos: [0, 20.2] as [number, number], size: [48.2, 7.6] as [number, number] },
            { pos: [-20.2, 0] as [number, number], size: [7.6, 32.8] as [number, number] },
            { pos: [20.2, 0] as [number, number], size: [7.6, 32.8] as [number, number] },
          ].map((wing, idx) => (
            <group key={`wing-${idx}`}>
              <mesh position={[wing.pos[0], baseY + 5.02, wing.pos[1]]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')}>
                <boxGeometry args={[wing.size[0], 0.42, wing.size[1]]} />
              </mesh>
              <mesh position={[wing.pos[0], baseY + 5.38, wing.pos[1]]} castShadow receiveShadow material={mat(kit.polychromeAccentMarble, 'C')}>
                <boxGeometry args={[wing.size[0] + 0.16, 0.3, wing.size[1] + 0.16]} />
              </mesh>
              <mesh position={[wing.pos[0], baseY + 5.66, wing.pos[1]]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')}>
                <boxGeometry args={[wing.size[0] + 0.62, 0.24, wing.size[1] + 0.62]} />
              </mesh>
            </group>
          ))}

          {/* True sloped shed terracotta portico roofs pitching smoothly into the Agora square */}
          <mesh position={[0, baseY + 5.74, -20.2]} geometry={roofNSGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')} />
          <mesh position={[0, baseY + 5.74, 20.2]} rotation={[0, Math.PI, 0]} geometry={roofNSGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')} />
          <mesh position={[-20.2, baseY + 5.74, 0]} rotation={[0, Math.PI / 2, 0]} geometry={roofEWGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')} />
          <mesh position={[20.2, baseY + 5.74, 0]} rotation={[0, -Math.PI / 2, 0]} geometry={roofEWGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')} />

          {/* Exposed dark cedar portico ceiling rafters underneath */}
          {raftersNS.map((rx) => (
            <group key={`raf-ns-${rx}`}>
              <mesh position={[rx, baseY + 4.72, -20.2]} material={mat(kit.timberDark, 'C')}>
                <boxGeometry args={[0.2, 0.26, 7.2]} />
              </mesh>
              <mesh position={[rx, baseY + 4.72, 20.2]} material={mat(kit.timberDark, 'C')}>
                <boxGeometry args={[0.2, 0.26, 7.2]} />
              </mesh>
            </group>
          ))}
          {raftersEW.map((rz) => (
            <group key={`raf-ew-${rz}`}>
              <mesh position={[-20.2, baseY + 4.72, rz]} material={mat(kit.timberDark, 'C')}>
                <boxGeometry args={[7.2, 0.26, 0.2]} />
              </mesh>
              <mesh position={[20.2, baseY + 4.72, rz]} material={mat(kit.timberDark, 'C')}>
                <boxGeometry args={[7.2, 0.26, 0.2]} />
              </mesh>
            </group>
          ))}

          {/* Contextual period dressing (sculpted amphorae, linen stalls, stone benches, plinths) */}
          {showDressing && (
            <group name="agora-dressing">
              {[-10, 10].map((z) => (
                <group key={`bench-${z}`}>
                  <mesh position={[-22.3, baseY + 0.28, z]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')}>
                    <boxGeometry args={[0.72, 0.56, 3.2]} />
                  </mesh>
                  <mesh position={[22.3, baseY + 0.28, z]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')}>
                    <boxGeometry args={[0.72, 0.56, 3.2]} />
                  </mesh>
                </group>
              ))}

              {[{ x: -11.5, z: -11.8 }, { x: 11.5, z: 11.8 }].map((st, idx) => (
                <group key={`stall-${idx}`} position={[st.x, baseY, st.z]}>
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
                <group key={`plinth-${idx}`} position={[px, baseY, pz]}>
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
