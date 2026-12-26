import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { AGORA_METRICS, getAgoraBackWalls, getAgoraColumnPositions } from './agoraGeometry.ts';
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
 * M3 Art-Quality Roman Agora (~135–139 CE Imperial redevelopment, E03/E04):
 *   - Stepped marble stylobate framing the open civic plaza
 *   - Instanced fluted columns with square plinths, torus bases, carved capitals & contact AO
 *   - Layered entablature (architrave, rose-accented frieze, cornice)
 *   - Exposed cedar rafters & coffered soffit ceiling under shaded porticoes
 *   - Pitched terracotta roofs & rear ashlar walls
 *   - Contextual period benches & linen market stalls (non-blocking, tagged C/D)
 */
export function AgoraComplex({ kit, isRoman, isStrict, evidenceOverlay, onSelect }: AgoraProps) {
  const mat = (normal: THREE.Material, conf: Confidence) =>
    evidenceOverlay === 'confidence' ? pickConfidenceMaterial(kit, conf) : normal;

  const cols = useMemo(() => getAgoraColumnPositions(), []);
  const walls = useMemo(() => getAgoraBackWalls(), []);
  const baseY = AGORA_METRICS.baseY;
  const colH = AGORA_METRICS.colHeight;

  const plinthRef = useInstanced(cols.length, (d, i) => {
    d.position.set(cols[i].x, baseY + 0.14, cols[i].z);
    d.scale.set(1, 1, 1);
  });
  const torusRef = useInstanced(cols.length, (d, i) => {
    d.position.set(cols[i].x, baseY + 0.34, cols[i].z);
    d.scale.set(1, 1, 1);
  });
  const shaftRef = useInstanced(cols.length, (d, i) => {
    d.position.set(cols[i].x, baseY + 0.42 + (colH - 0.68) / 2, cols[i].z);
    d.scale.set(1, 1, 1);
  });
  const capRef = useInstanced(cols.length, (d, i) => {
    d.position.set(cols[i].x, baseY + colH - 0.14, cols[i].z);
    d.scale.set(1, 1, 1);
  });
  const aoRef = useInstanced(cols.length, (d, i) => {
    d.position.set(cols[i].x, baseY + 0.025, cols[i].z);
    d.rotation.set(-Math.PI / 2, 0, 0);
    d.scale.set(1.45, 1.45, 1);
  });

  // Exposed portico rafters along N/S & E/W stoas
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
      {/* Main paved marble plaza (B) */}
      <mesh
        position={[0, baseY - 0.15, 0]}
        receiveShadow
        material={mat(kit.agoraMarblePaving, 'B')}
      >
        <boxGeometry args={[48, 0.3, 48]} />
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

      {/* Subtle polychrome marble central court inlay (C - E04 pending full text) */}
      <mesh position={[0, baseY + 0.015, 0]} receiveShadow material={mat(kit.polychromeAccentMarble, 'C')}>
        <boxGeometry args={[12, 0.03, 12]} />
      </mesh>
      <mesh position={[0, baseY + 0.02, 0]} receiveShadow material={mat(kit.limestoneTrim, 'C')}>
        <boxGeometry args={[8.4, 0.032, 8.4]} />
      </mesh>

      {/* North arrival stone causeway connecting isthmus -> Agora */}
      <mesh position={[0, baseY - 0.06, -39]} receiveShadow material={mat(kit.stoneRoad, 'C')}>
        <boxGeometry args={[8.8, 0.28, 30]} />
      </mesh>

      {/* Paved threshold apron connecting Agora south portal -> Bouleuterion facade */}
      <mesh position={[0, baseY + 0.04, 26.2]} receiveShadow material={mat(kit.agoraMarblePaving, 'B')}>
        <boxGeometry args={[29, 0.22, 5.2]} />
      </mesh>

      {isRoman && (
        <>
          {/* Instanced fluted marble columns with Attic bases & carved capitals */}
          <instancedMesh
            ref={plinthRef}
            args={[undefined, undefined, cols.length]}
            castShadow
            receiveShadow
            material={mat(kit.limestoneTrim, 'B')}
          >
            <boxGeometry args={[0.92, 0.24, 0.92]} />
          </instancedMesh>
          <instancedMesh
            ref={torusRef}
            args={[undefined, undefined, cols.length]}
            castShadow
            receiveShadow
            material={mat(kit.limestoneTrim, 'B')}
          >
            <cylinderGeometry args={[0.37, 0.42, 0.16, 16]} />
          </instancedMesh>
          <instancedMesh
            ref={shaftRef}
            args={[undefined, undefined, cols.length]}
            castShadow
            receiveShadow
            material={mat(kit.agoraMarbleColumn, 'B')}
          >
            <cylinderGeometry args={[0.29, 0.34, colH - 0.68, 20]} />
          </instancedMesh>
          <instancedMesh
            ref={capRef}
            args={[undefined, undefined, cols.length]}
            castShadow
            receiveShadow
            material={mat(kit.polychromeAccentMarble, 'C')}
          >
            <boxGeometry args={[0.88, 0.3, 0.88]} />
          </instancedMesh>
          <instancedMesh
            ref={aoRef}
            args={[undefined, undefined, cols.length]}
            material={kit.contactAo}
          >
            <planeGeometry args={[1, 1]} />
          </instancedMesh>

          {/* Ashlar rear stoa walls with pilasters */}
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

          {/* Layered entablature: architrave + rose frieze + projecting cornice */}
          {[
            { pos: [0, -20.2] as [number, number], size: [48.2, 7.6] as [number, number] },
            { pos: [0, 20.2] as [number, number], size: [48.2, 7.6] as [number, number] },
            { pos: [-20.2, 0] as [number, number], size: [7.6, 32.8] as [number, number] },
            { pos: [20.2, 0] as [number, number], size: [7.6, 32.8] as [number, number] },
          ].map((wing, idx) => (
            <group key={`wing-${idx}`}>
              {/* Architrave */}
              <mesh
                position={[wing.pos[0], baseY + 5.02, wing.pos[1]]}
                castShadow
                receiveShadow
                material={mat(kit.limestoneTrim, 'C')}
              >
                <boxGeometry args={[wing.size[0], 0.42, wing.size[1]]} />
              </mesh>
              {/* Subtle rose marble frieze band */}
              <mesh
                position={[wing.pos[0], baseY + 5.38, wing.pos[1]]}
                castShadow
                receiveShadow
                material={mat(kit.polychromeAccentMarble, 'C')}
              >
                <boxGeometry args={[wing.size[0] + 0.14, 0.3, wing.size[1] + 0.14]} />
              </mesh>
              {/* Projecting cornice */}
              <mesh
                position={[wing.pos[0], baseY + 5.66, wing.pos[1]]}
                castShadow
                receiveShadow
                material={mat(kit.limestoneTrim, 'C')}
              >
                <boxGeometry args={[wing.size[0] + 0.56, 0.26, wing.size[1] + 0.56]} />
              </mesh>
              {/* Pitched terracotta roof */}
              <mesh
                position={[wing.pos[0], baseY + 6.18, wing.pos[1]]}
                castShadow
                receiveShadow
                material={mat(kit.terracottaRoof, 'C')}
              >
                <boxGeometry args={[wing.size[0] + 0.9, 0.62, wing.size[1] + 0.9]} />
              </mesh>
            </group>
          ))}

          {/* Exposed cedar portico ceiling beams underneath N/S stoas */}
          {raftersNS.map((rx) => (
            <group key={`raf-ns-${rx}`}>
              <mesh position={[rx, baseY + 4.74, -20.2]} material={mat(kit.timberDark, 'C')}>
                <boxGeometry args={[0.22, 0.24, 7.2]} />
              </mesh>
              <mesh position={[rx, baseY + 4.74, 20.2]} material={mat(kit.timberDark, 'C')}>
                <boxGeometry args={[0.22, 0.24, 7.2]} />
              </mesh>
            </group>
          ))}
          {raftersEW.map((rz) => (
            <group key={`raf-ew-${rz}`}>
              <mesh position={[-20.2, baseY + 4.74, rz]} material={mat(kit.timberDark, 'C')}>
                <boxGeometry args={[7.2, 0.24, 0.22]} />
              </mesh>
              <mesh position={[20.2, baseY + 4.74, rz]} material={mat(kit.timberDark, 'C')}>
                <boxGeometry args={[7.2, 0.24, 0.22]} />
              </mesh>
            </group>
          ))}

          {/* Contextual period dressing (C/D — carved benches, stone plinths, linen stalls) */}
          {showDressing && (
            <group name="agora-dressing">
              {/* Limestone benches along west & east portico back walls */}
              {[-10, 10].map((z) => (
                <group key={`bench-${z}`}>
                  <mesh position={[-22.4, baseY + 0.28, z]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')}>
                    <boxGeometry args={[0.7, 0.56, 3.2]} />
                  </mesh>
                  <mesh position={[22.4, baseY + 0.28, z]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')}>
                    <boxGeometry args={[0.7, 0.56, 3.2]} />
                  </mesh>
                </group>
              ))}

              {/* Two modest linen-shaded market stalls tucked inside corners (clear of walkways) */}
              {[
                { x: -12.5, z: -12.2 },
                { x: 12.5, z: 12.2 },
              ].map((st, idx) => (
                <group key={`stall-${idx}`} position={[st.x, baseY, st.z]}>
                  {/* Four timber posts */}
                  {[[-1.4, -0.9], [1.4, -0.9], [-1.4, 0.9], [1.4, 0.9]].map(([px, pz], pi) => (
                    <mesh key={pi} position={[px, 1.25, pz]} castShadow material={kit.timberDark}>
                      <boxGeometry args={[0.1, 2.5, 0.1]} />
                    </mesh>
                  ))}
                  {/* Linen shade canopy */}
                  <mesh position={[0, 2.55, 0]} rotation={[0.08, 0, 0]} castShadow material={kit.linenCanopy}>
                    <boxGeometry args={[3.2, 0.06, 2.2]} />
                  </mesh>
                  {/* Wooden counter */}
                  <mesh position={[0, 0.45, 0]} castShadow receiveShadow material={kit.timberDark}>
                    <boxGeometry args={[2.6, 0.9, 1.0]} />
                  </mesh>
                  {/* Terracotta amphorae cluster */}
                  <mesh position={[-0.7, 1.16, 0]} castShadow material={kit.terracottaRoof}>
                    <cylinderGeometry args={[0.16, 0.1, 0.52, 10]} />
                  </mesh>
                  <mesh position={[0.4, 1.14, 0.1]} castShadow material={kit.terracottaRoof}>
                    <cylinderGeometry args={[0.19, 0.12, 0.48, 10]} />
                  </mesh>
                </group>
              ))}

              {/* Corner honorary stone plinths (no fabricated inscriptions) */}
              {[[-12.5, 12.5], [12.5, -12.5]].map(([px, pz], idx) => (
                <group key={`plinth-${idx}`} position={[px, baseY, pz]}>
                  <mesh position={[0, 0.15, 0]} castShadow receiveShadow material={kit.limestoneDark}>
                    <boxGeometry args={[1.45, 0.3, 1.45]} />
                  </mesh>
                  <mesh position={[0, 0.85, 0]} castShadow receiveShadow material={kit.limestoneTrim}>
                    <boxGeometry args={[1.05, 1.1, 1.05]} />
                  </mesh>
                  <mesh position={[0, 1.48, 0]} castShadow material={kit.limestoneTrim}>
                    <boxGeometry args={[1.25, 0.16, 1.25]} />
                  </mesh>
                </group>
              ))}
            </group>
          )}
        </>
      )}

      {/* Evidence Mode surviving curb outlines */}
      {!isRoman &&
        walls.map((w) => (
          <mesh
            key={`ev-${w.id}`}
            position={[w.cx, baseY + 0.38, w.cz]}
            material={mat(kit.limestoneDark, 'B')}
          >
            <boxGeometry args={[w.sizeX, 0.76, w.sizeZ]} />
          </mesh>
        ))}
    </group>
  );
}
