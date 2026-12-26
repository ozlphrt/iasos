import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useIasosStore } from '../state/useIasosStore.ts';
import {
  buildPeninsulaTerrainGeometry,
  sampleTerrainHeight,
  SEA_LEVEL_Y,
} from './terrain.ts';
import { createMaterialKit, pickConfidenceMaterial } from './proceduralMaterials.ts';
import { AGORA_METRICS, getAgoraBackWalls, getAgoraColumnPositions } from './agoraGeometry.ts';
import {
  BOULEUTERION_METRICS,
  getBouleuterionWallSpecs,
} from './bouleuterionGeometry.ts';
import {
  getSeededHousePlacements,
  getSeededTreePlacements,
  PENINSULA_WALL_SEGMENTS,
} from './cityBlockouts.ts';
import type { Confidence } from '../data/schemas.ts';

function useInstancedLayout(
  count: number,
  configure: (dummy: THREE.Object3D, index: number) => void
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

export function IasosWorld() {
  const historicalLayer = useIasosStore((s) => s.historicalLayer);
  const evidenceOverlay = useIasosStore((s) => s.evidenceOverlay);
  const qualityPreset = useIasosStore((s) => s.qualityPreset);
  const selectFeature = useIasosStore((s) => s.selectFeature);
  const setPerfStats = useIasosStore((s) => s.setPerfStats);
  const { gl } = useThree();

  const kit = useMemo(() => createMaterialKit(), []);
  useEffect(() => () => kit.dispose(), [kit]);

  const terrainGeo = useMemo(() => buildPeninsulaTerrainGeometry(156, 166), []);
  useEffect(() => () => terrainGeo.dispose(), [terrainGeo]);

  const mat = (normal: THREE.Material, conf: Confidence) =>
    evidenceOverlay === 'confidence' ? pickConfidenceMaterial(kit, conf) : normal;

  const isRoman = historicalLayer === 'roman_150ce';
  const isStrict = evidenceOverlay === 'strict';
  const showC = true; // Strict mode hides D & null; keeps A, B, C
  const showD = !isStrict && isRoman;

  const clickFeature = (id: string) => (e: { stopPropagation: () => void }) => {
    e.stopPropagation();
    selectFeature(id);
  };

  // Precomputed layouts
  const agoraCols = useMemo(() => getAgoraColumnPositions(), []);
  const agoraWalls = useMemo(() => getAgoraBackWalls(), []);
  const boulWalls = useMemo(() => getBouleuterionWallSpecs(), []);
  const houses = useMemo(() => getSeededHousePlacements(1500), []);
  const trees = useMemo(() => getSeededTreePlacements(2026), []);

  // Instanced Agora columns
  const colMeshRef = useInstancedLayout(agoraCols.length, (d, i) => {
    const c = agoraCols[i];
    d.position.set(c.x, AGORA_METRICS.baseY + AGORA_METRICS.colHeight / 2, c.z);
    d.rotation.set(0, 0, 0);
    d.scale.set(1, 1, 1);
  });

  // Instanced Agora capitals
  const capMeshRef = useInstancedLayout(agoraCols.length, (d, i) => {
    const c = agoraCols[i];
    d.position.set(c.x, AGORA_METRICS.baseY + AGORA_METRICS.colHeight + 0.16, c.z);
    d.rotation.set(0, 0, 0);
    d.scale.set(1, 1, 1);
  });

  // Instanced domestic house walls
  const houseWallsRef = useInstancedLayout(houses.length, (d, i) => {
    const h = houses[i];
    d.position.set(h.x, h.y + h.wallHeight / 2 - 0.5, h.z);
    d.rotation.set(0, h.rotationY, 0);
    d.scale.set(h.sizeX, h.wallHeight + 1.0, h.sizeZ);
  });

  // Instanced domestic terracotta hipped roofs
  const houseRoofsRef = useInstancedLayout(houses.length, (d, i) => {
    const h = houses[i];
    d.position.set(h.x, h.y + h.wallHeight + h.roofHeight / 2 - 0.02, h.z);
    d.rotation.set(0, h.rotationY + Math.PI / 4, 0);
    d.scale.set(h.sizeX * 0.78, h.roofHeight, h.sizeZ * 0.78);
  });

  // Instanced foliage (reduced on low preset)
  const visibleTreeCount = qualityPreset === 'low' ? Math.floor(trees.length * 0.45) : trees.length;
  const trunkRef = useInstancedLayout(visibleTreeCount, (d, i) => {
    const t = trees[i];
    d.position.set(t.x, t.y + 1.1 * t.scale, t.z);
    d.rotation.set(0, t.rotY, 0);
    d.scale.set(t.scale, t.scale, t.scale);
  });
  const canopyRef = useInstancedLayout(visibleTreeCount, (d, i) => {
    const t = trees[i];
    d.position.set(t.x, t.y + 3.0 * t.scale, t.z);
    d.rotation.set(0, t.rotY, 0);
    d.scale.set(t.scale, t.scale * 0.82, t.scale);
  });

  // Subtle Aegean sea ripple animation
  const seaMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const perfAccumRef = useRef({ frames: 0, time: 0 });

  useFrame((state, delta) => {
    // Gentle non-intrusive sea shimmer
    if (seaMatRef.current) {
      const t = state.clock.elapsedTime;
      seaMatRef.current.roughness = 0.24 + Math.sin(t * 0.6) * 0.03;
    }

    // Update perf stats once per second (zero per-frame React re-renders)
    const acc = perfAccumRef.current;
    acc.frames += 1;
    acc.time += delta;
    if (acc.time >= 1.0) {
      const fps = Math.round(acc.frames / acc.time);
      const frameMs = Number(((acc.time / acc.frames) * 1000).toFixed(1));
      setPerfStats({
        fps,
        frameMs,
        drawCalls: gl.info.render.calls,
        triangles: gl.info.render.triangles,
      });
      acc.frames = 0;
      acc.time = 0;
    }
  });

  const shadowMapSize = qualityPreset === 'low' ? 1024 : 2048;

  // Theatre hillside tiers
  const theatreTiers = useMemo(() => {
    const list: Array<{ radius: number; y: number; h: number }> = [];
    for (let i = 0; i < 10; i++) {
      list.push({
        radius: 6.5 + i * 1.45,
        y: 8.6 + i * 0.82,
        h: 0.72,
      });
    }
    return list;
  }, []);

  // Bouleuterion cavea horseshoe tiers (inside exact E02 rectangle)
  const boulCaveaTiers = useMemo(() => {
    const tiers: Array<{ radius: number; y: number }> = [];
    for (let i = 0; i < BOULEUTERION_METRICS.caveaTiers; i++) {
      tiers.push({
        radius: BOULEUTERION_METRICS.caveaRadiusInner + i * 0.72,
        y: BOULEUTERION_METRICS.baseY + 0.35 + i * 0.42,
      });
    }
    return tiers;
  }, []);

  return (
    <group name="iasos-world">
      {/* Sky dome gradient backdrop + gentle Aegean horizon mist */}
      <color attach="background" args={['#b8d3e8']} />
      <fog attach="fog" args={['#cadce9', 190, 560]} />

      {/* Clear late-morning Mediterranean daylight + warm bounce */}
      <hemisphereLight args={['#d8ebff', '#8f7d60', 0.85]} />
      <directionalLight
        position={[115, 145, -80]}
        intensity={2.4}
        color="#fff4de"
        castShadow
        shadow-mapSize-width={shadowMapSize}
        shadow-mapSize-height={shadowMapSize}
        shadow-camera-left={-110}
        shadow-camera-right={110}
        shadow-camera-top={110}
        shadow-camera-bottom={-110}
        shadow-camera-near={20}
        shadow-camera-far={380}
        shadow-bias={-0.0005}
      />
      {/* Gentle cool skylight bounce into shaded north/interior porticoes */}
      <directionalLight position={[-90, 60, 120]} intensity={0.42} color="#b7d3ef" />

      {/* Provisional Iasos Peninsula Terrain (shared heightfield with collision & map) */}
      <mesh
        geometry={terrainGeo}
        receiveShadow
        onClick={clickFeature('acropolis-ridge')}
        name="terrain-peninsula"
      >
        <meshStandardMaterial
          vertexColors
          roughness={0.94}
          metalness={0.0}
          wireframe={false}
        />
      </mesh>

      {/* Aegean Sea Surface (provisional level y = 0.0) */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, SEA_LEVEL_Y, 0]}
        receiveShadow
        name="aegean-sea"
      >
        <planeGeometry args={[1400, 1400, 1, 1]} />
        <meshStandardMaterial
          ref={seaMatRef}
          color="#1e6b7c"
          roughness={0.24}
          metalness={0.12}
          transparent
          opacity={0.88}
        />
      </mesh>

      {/* Shallow turquoise coastal skirt around peninsula (visual cue, not surveyed bathymetry) */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, SEA_LEVEL_Y + 0.015, 10]} name="sea-uncertainty-band">
        <ringGeometry args={[102, 118, 48]} />
        <meshBasicMaterial color="#3c9aa8" transparent opacity={0.14} depthWrite={false} />
      </mesh>

      {/* ================== AGORA (P1) ================== */}
      <group name="feature-agora" onClick={clickFeature('agora')}>
        {/* Paved civic plaza floor (B) */}
        <mesh
          position={[0, AGORA_METRICS.baseY - 0.15, 0]}
          receiveShadow
          castShadow={false}
          material={mat(kit.agoraMarblePaving, 'B')}
        >
          <boxGeometry args={[48, 0.3, 48]} />
        </mesh>

        {/* Subtle polychrome central paving inlay (C - E04 pending full text) */}
        <mesh
          position={[0, AGORA_METRICS.baseY + 0.015, 0]}
          receiveShadow
          material={mat(kit.polychromeAccentMarble, 'C')}
        >
          <boxGeometry args={[12, 0.03, 12]} />
        </mesh>

        {/* North arrival stone causeway connecting isthmus -> Agora */}
        <mesh
          position={[0, 2.94, -38]}
          receiveShadow
          material={mat(kit.stoneRoad, 'C')}
        >
          <boxGeometry args={[8.4, 0.25, 28]} />
        </mesh>

        {/* Approach paving between Agora south portal and Bouleuterion facade */}
        <mesh
          position={[0, 3.06, 26]}
          receiveShadow
          material={mat(kit.agoraMarblePaving, 'B')}
        >
          <boxGeometry args={[28, 0.18, 5]} />
        </mesh>

        {/* Instanced Colonnade Columns (Roman mode) or low bases (Evidence mode) */}
        {isRoman && (
          <>
            <instancedMesh
              ref={colMeshRef}
              args={[undefined, undefined, agoraCols.length]}
              castShadow
              receiveShadow
              material={mat(kit.agoraMarbleColumn, 'B')}
            >
              <cylinderGeometry args={[0.31, 0.36, AGORA_METRICS.colHeight, 14]} />
            </instancedMesh>
            <instancedMesh
              ref={capMeshRef}
              args={[undefined, undefined, agoraCols.length]}
              castShadow
              receiveShadow
              material={mat(kit.polychromeAccentMarble, 'C')}
            >
              <boxGeometry args={[0.88, 0.32, 0.88]} />
            </instancedMesh>

            {/* Stoa back walls */}
            {agoraWalls.map((w) => (
              <mesh
                key={w.id}
                position={[w.cx, AGORA_METRICS.baseY + AGORA_METRICS.wallHeight / 2, w.cz]}
                castShadow
                receiveShadow
                material={mat(kit.limestoneWall, 'B')}
              >
                <boxGeometry args={[w.sizeX, AGORA_METRICS.wallHeight, w.sizeZ]} />
              </mesh>
            ))}

            {/* Entablature + terracotta stoa roofs (C - plausible comparison) */}
            {showC && (
              <group>
                {/* North */}
                <mesh
                  position={[0, AGORA_METRICS.baseY + 5.15, -20.2]}
                  castShadow
                  receiveShadow
                  material={mat(kit.limestoneWall, 'C')}
                >
                  <boxGeometry args={[48, 0.72, 7.6]} />
                </mesh>
                <mesh
                  position={[0, AGORA_METRICS.baseY + 6.05, -20.2]}
                  castShadow
                  receiveShadow
                  material={mat(kit.terracottaRoof, 'C')}
                >
                  <boxGeometry args={[48.8, 0.65, 8.6]} />
                </mesh>
                {/* South */}
                <mesh
                  position={[0, AGORA_METRICS.baseY + 5.15, 20.2]}
                  castShadow
                  receiveShadow
                  material={mat(kit.limestoneWall, 'C')}
                >
                  <boxGeometry args={[48, 0.72, 7.6]} />
                </mesh>
                <mesh
                  position={[0, AGORA_METRICS.baseY + 6.05, 20.2]}
                  castShadow
                  receiveShadow
                  material={mat(kit.terracottaRoof, 'C')}
                >
                  <boxGeometry args={[48.8, 0.65, 8.6]} />
                </mesh>
                {/* West */}
                <mesh
                  position={[-20.2, AGORA_METRICS.baseY + 5.15, 0]}
                  castShadow
                  receiveShadow
                  material={mat(kit.limestoneWall, 'C')}
                >
                  <boxGeometry args={[7.6, 0.72, 33.4]} />
                </mesh>
                <mesh
                  position={[-20.2, AGORA_METRICS.baseY + 6.05, 0]}
                  castShadow
                  receiveShadow
                  material={mat(kit.terracottaRoof, 'C')}
                >
                  <boxGeometry args={[8.6, 0.65, 34.4]} />
                </mesh>
                {/* East */}
                <mesh
                  position={[20.2, AGORA_METRICS.baseY + 5.15, 0]}
                  castShadow
                  receiveShadow
                  material={mat(kit.limestoneWall, 'C')}
                >
                  <boxGeometry args={[7.6, 0.72, 33.4]} />
                </mesh>
                <mesh
                  position={[20.2, AGORA_METRICS.baseY + 6.05, 0]}
                  castShadow
                  receiveShadow
                  material={mat(kit.terracottaRoof, 'C')}
                >
                  <boxGeometry args={[8.6, 0.65, 34.4]} />
                </mesh>
              </group>
            )}
          </>
        )}

        {/* Evidence Mode surviving curb outlines */}
        {!isRoman &&
          agoraWalls.map((w) => (
            <mesh
              key={`ev-${w.id}`}
              position={[w.cx, AGORA_METRICS.baseY + 0.35, w.cz]}
              material={mat(kit.limestoneDark, 'B')}
            >
              <boxGeometry args={[w.sizeX, 0.7, w.sizeZ]} />
            </mesh>
          ))}
      </group>

      {/* ================== BOULEUTERION (P1 — E02 Anchor) ================== */}
      <group name="feature-bouleuterion" onClick={clickFeature('bouleuterion')}>
        {/* Interior floor slab (exact 25.644 m facade width k) */}
        <mesh
          position={[
            0,
            BOULEUTERION_METRICS.baseY - 0.12,
            (BOULEUTERION_METRICS.facadeZ + BOULEUTERION_METRICS.backZ) / 2,
          ]}
          receiveShadow
          material={mat(kit.agoraMarblePaving, 'A')}
        >
          <boxGeometry
            args={[
              BOULEUTERION_METRICS.facadeWidthK,
              0.24,
              BOULEUTERION_METRICS.backZ - BOULEUTERION_METRICS.facadeZ,
            ]}
          />
        </mesh>

        {/* Orchestra flat marble marker e = 2.798 m */}
        <mesh
          position={[0, BOULEUTERION_METRICS.baseY + 0.025, BOULEUTERION_METRICS.orchestraZ]}
          receiveShadow
          material={mat(kit.polychromeAccentMarble, 'A')}
        >
          <boxGeometry args={[BOULEUTERION_METRICS.orchestraFlatSpanE, 0.05, 0.45]} />
        </mesh>

        {/* Surviving lower walls (A - exact E02 facade k & doorway opening a = 1.614 m) */}
        {boulWalls.map((w) => (
          <mesh
            key={`low-${w.id}`}
            position={[w.cx, BOULEUTERION_METRICS.baseY + w.lowerHeight / 2, w.cz]}
            castShadow
            receiveShadow
            material={mat(kit.limestoneDark, 'A')}
          >
            <boxGeometry args={[w.sizeX, w.lowerHeight, w.sizeZ]} />
          </mesh>
        ))}

        {/* Reconstructed upper walls (C - hidden in Evidence Mode) */}
        {isRoman &&
          boulWalls.map((w) => (
            <mesh
              key={`up-${w.id}`}
              position={[
                w.cx,
                BOULEUTERION_METRICS.baseY + w.lowerHeight + w.upperHeight / 2,
                w.cz,
              ]}
              castShadow
              receiveShadow
              material={mat(kit.limestoneWall, 'C')}
            >
              <boxGeometry args={[w.sizeX, w.upperHeight, w.sizeZ]} />
            </mesh>
          ))}

        {/* Lintel beam above doorway 'a' (1.614 m wide opening preserved below) */}
        {isRoman && (
          <mesh
            position={[
              BOULEUTERION_METRICS.doorCenterX,
              BOULEUTERION_METRICS.baseY + 4.45,
              BOULEUTERION_METRICS.facadeZ,
            ]}
            castShadow
            receiveShadow
            material={mat(kit.limestoneWall, 'C')}
          >
            <boxGeometry args={[BOULEUTERION_METRICS.doorWidthA + 0.3, 4.95, 0.82]} />
          </mesh>
        )}

        {/* Curved ~3/4 Horseshoe Cavea Seating Tiers (B) */}
        {boulCaveaTiers.map((tier, idx) => (
          <mesh
            key={`boul-tier-${idx}`}
            position={[0, tier.y, BOULEUTERION_METRICS.caveaCenterZ]}
            rotation={[0, Math.PI, 0]}
            castShadow
            receiveShadow
            material={mat(kit.theatreStone, 'B')}
          >
            <cylinderGeometry
              args={[tier.radius + 0.68, tier.radius + 0.68, 0.42, 24, 1, false, -Math.PI * 0.65, Math.PI * 1.3]}
            />
          </mesh>
        ))}

        {/* Conjectural Timber-Truss Terracotta Roof (D - hidden in Strict & Evidence modes!) */}
        {showD && (
          <group>
            <mesh
              position={[0, BOULEUTERION_METRICS.baseY + 7.25, 32.6]}
              rotation={[0.24, 0, 0]}
              castShadow
              receiveShadow
              material={mat(kit.terracottaRoof, 'D')}
            >
              <boxGeometry args={[26.4, 0.35, 10.6]} />
            </mesh>
            <mesh
              position={[0, BOULEUTERION_METRICS.baseY + 7.25, 42.1]}
              rotation={[-0.24, 0, 0]}
              castShadow
              receiveShadow
              material={mat(kit.terracottaRoof, 'D')}
            >
              <boxGeometry args={[26.4, 0.35, 10.6]} />
            </mesh>
            {/* Dark exposed ridge beam */}
            <mesh
              position={[0, BOULEUTERION_METRICS.baseY + 8.45, 37.35]}
              material={mat(kit.timberDark, 'D')}
            >
              <boxGeometry args={[26.6, 0.36, 0.4]} />
            </mesh>
          </group>
        )}
      </group>

      {/* ================== SOUTH AGORA (Debated ID, no Commodus exedrae) ================== */}
      <group name="feature-south-agora" onClick={clickFeature('south-agora')}>
        <mesh
          position={[-6, 3.25, 66]}
          receiveShadow
          material={mat(kit.stoneRoad, 'C')}
        >
          <boxGeometry args={[30, 0.4, 26]} />
        </mesh>
        {/* Small Hecatomnid distyle-in-antis temple base placeholder */}
        <mesh
          position={[-6, 4.15, 66]}
          castShadow
          receiveShadow
          material={mat(kit.limestoneWall, 'C')}
        >
          <boxGeometry args={[8.4, 1.4, 11.2]} />
        </mesh>
        {showD && (
          <mesh
            position={[-6, 6.2, 66]}
            castShadow
            receiveShadow
            material={mat(kit.plasterWarm, 'D')}
          >
            <boxGeometry args={[7.2, 2.8, 9.6]} />
          </mesh>
        )}
      </group>

      {/* ================== THEATRE (Eastern hillside slope) ================== */}
      <group name="feature-theatre" position={[48, 0, 68]} rotation={[0, Math.PI * 0.52, 0]} onClick={clickFeature('theatre')}>
        {/* Orchestra floor */}
        <mesh position={[0, 8.2, 0]} receiveShadow material={mat(kit.theatreStone, 'B')}>
          <cylinderGeometry args={[6.4, 6.4, 0.4, 24]} />
        </mesh>
        {/* Curved cavea seating rising into central ridge */}
        {theatreTiers.map((t, i) => (
          <mesh
            key={`th-tier-${i}`}
            position={[0, t.y, 0]}
            castShadow
            receiveShadow
            material={mat(kit.theatreStone, 'C')}
          >
            <cylinderGeometry
              args={[t.radius + 1.25, t.radius + 1.25, t.h, 28, 1, false, -Math.PI * 0.55, Math.PI * 1.1]}
            />
          </mesh>
        ))}
        {/* Low schematic Roman stage wall (D) */}
        {showD && (
          <mesh position={[0, 10.6, -9.2]} castShadow receiveShadow material={mat(kit.limestoneWall, 'D')}>
            <boxGeometry args={[18, 4.8, 2.2]} />
          </mesh>
        )}
      </group>

      {/* ================== PENINSULA WALLS & EAST GATE ================== */}
      {isRoman && (
        <group name="feature-walls" onClick={clickFeature('walls-peninsula')}>
          {PENINSULA_WALL_SEGMENTS.map((seg) => {
            const dx = seg.x2 - seg.x1;
            const dz = seg.z2 - seg.z1;
            const len = Math.hypot(dx, dz);
            const mx = (seg.x1 + seg.x2) / 2;
            const mz = (seg.z1 + seg.z2) / 2;
            const my = sampleTerrainHeight(mx, mz);
            const angle = Math.atan2(dx, dz);
            return (
              <mesh
                key={seg.id}
                position={[mx, my + seg.height / 2 - 1.2, mz]}
                rotation={[0, angle, 0]}
                castShadow
                receiveShadow
                material={mat(kit.limestoneDark, 'C')}
              >
                <boxGeometry args={[1.6, seg.height + 2.4, len]} />
              </mesh>
            );
          })}
          {/* East Gate piers (no medieval arch) */}
          <group onClick={clickFeature('east-gate')}>
            <mesh position={[65, sampleTerrainHeight(65, 22) + 2.2, 22]} castShadow material={mat(kit.limestoneWall, 'C')}>
              <boxGeometry args={[2.6, 5.2, 2.6]} />
            </mesh>
            <mesh position={[65, sampleTerrainHeight(65, 32) + 2.2, 32]} castShadow material={mat(kit.limestoneWall, 'C')}>
              <boxGeometry args={[2.6, 5.2, 2.6]} />
            </mesh>
          </group>
        </group>
      )}

      {/* ================== HOUSE OF THE MOSAICS (Conditional 2nd c. CE) ================== */}
      {isRoman && (
        <group name="feature-mosaics-house" onClick={clickFeature('mosaics-house')}>
          {/* 13 x 12 m peristyle footprint courtyard */}
          <mesh position={[-12, sampleTerrainHeight(-12, 134) + 0.25, 134]} receiveShadow material={mat(kit.stoneRoad, 'C')}>
            <boxGeometry args={[20, 0.8, 20]} />
          </mesh>
          <mesh position={[-12, sampleTerrainHeight(-12, 134) + 0.7, 134]} receiveShadow material={mat(kit.polychromeAccentMarble, 'C')}>
            <boxGeometry args={[13, 0.2, 12]} />
          </mesh>
        </group>
      )}

      {/* ================== DETERMINISTIC DOMESTIC TERRACE INFILL (D) ================== */}
      {showD && (
        <group name="feature-housing-terraces" onClick={clickFeature('housing-se')}>
          <instancedMesh
            ref={houseWallsRef}
            args={[undefined, undefined, houses.length]}
            castShadow
            receiveShadow
            material={mat(kit.plasterWarm, 'D')}
          >
            <boxGeometry args={[1, 1, 1]} />
          </instancedMesh>
          <instancedMesh
            ref={houseRoofsRef}
            args={[undefined, undefined, houses.length]}
            castShadow
            receiveShadow
            material={mat(kit.terracottaRoof, 'D')}
          >
            <coneGeometry args={[1, 1, 4]} />
          </instancedMesh>
        </group>
      )}

      {/* ================== ZEUS & DEMETER SCHEMATIC ENCLOSURES ================== */}
      {showD && (
        <>
          <mesh
            position={[54, sampleTerrainHeight(54, 36) + 0.8, 36]}
            onClick={clickFeature('zeus-precinct')}
            material={mat(kit.limestoneWall, 'D')}
          >
            <boxGeometry args={[16, 1.8, 12]} />
          </mesh>
          <mesh
            position={[8, sampleTerrainHeight(8, 182) + 0.7, 182]}
            onClick={clickFeature('demeter-kore')}
            material={mat(kit.limestoneWall, 'D')}
          >
            <boxGeometry args={[14, 1.6, 12]} />
          </mesh>
        </>
      )}

      {/* ================== HARBOURS (NO Byzantine Tower in 150 CE!) ================== */}
      <group name="feature-harbour-west" onClick={clickFeature('harbour-west')}>
        {/* Eastern early-phase breakwater mole (~55 m above-water length per E11 p. 161) */}
        <mesh
          position={[-82, 0.35, 134]}
          rotation={[0, -0.18, 0]}
          castShadow
          receiveShadow
          material={mat(kit.quayStone, 'B')}
        >
          <boxGeometry args={[55, 2.2, 6.2]} />
        </mesh>
        {/* Western quay edge apron */}
        <mesh
          position={[-52, 0.9, 28]}
          receiveShadow
          material={mat(kit.quayStone, 'C')}
        >
          <boxGeometry args={[9.5, 2.2, 58]} />
        </mesh>
      </group>

      <group name="feature-harbour-east" onClick={clickFeature('harbour-east')}>
        <mesh
          position={[61, 0.8, -8]}
          receiveShadow
          material={mat(kit.quayStone, 'C')}
        >
          <boxGeometry args={[8.5, 2.0, 44]} />
        </mesh>
      </group>

      {/* ================== MAINLAND MAUSOLEUM & AQUEDUCT FRAGMENT ================== */}
      {isRoman && (
        <group name="feature-mausoleum" onClick={clickFeature('mausoleum-fish-market')}>
          {/* ~40 x 48 m porticoed enclosure (E10) */}
          <mesh position={[-38, 4.1, -162]} receiveShadow material={mat(kit.stoneRoad, 'C')}>
            <boxGeometry args={[40, 0.6, 48]} />
          </mesh>
          {/* Temple-form funerary podium ~10 x 7 m (NOT a fish market!) */}
          <mesh position={[-38, 6.2, -162]} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')}>
            <boxGeometry args={[10, 4.2, 7]} />
          </mesh>
          <mesh position={[-38, 9.2, -162]} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')}>
            <coneGeometry args={[7.4, 2.2, 4]} />
          </mesh>
        </group>
      )}

      {isRoman && (
        <group name="feature-aqueduct" onClick={clickFeature('aqueduct-north')}>
          {[0, 1, 2, 3, 4].map((i) => (
            <mesh
              key={`aq-${i}`}
              position={[-14, sampleTerrainHeight(-14, -184 - i * 8) + 4.2, -184 - i * 8]}
              castShadow
              material={mat(kit.limestoneWall, 'C')}
            >
              <boxGeometry args={[1.4, 8.8, 2.4]} />
            </mesh>
          ))}
          <mesh position={[-14, sampleTerrainHeight(-14, -200) + 8.6, -200]} material={mat(kit.limestoneWall, 'C')}>
            <boxGeometry args={[1.8, 1.5, 36]} />
          </mesh>
        </group>
      )}

      {/* ================== EVIDENCE-ONLY POST-150 CE OUTLINES ================== */}
      {!isRoman && (
        <group name="feature-phase-late" onClick={clickFeature('phase-late')}>
          {/* 12th–13th c. Byzantine Western Harbour Tower (outline only) */}
          <mesh position={[-106, 6.5, 138]} material={kit.evidenceWire}>
            <boxGeometry args={[9.5, 13, 9.5]} />
          </mesh>
          {/* Medieval Acropolis Kastron (outline only) */}
          <mesh position={[16, 51, 110]} material={kit.evidenceWire}>
            <boxGeometry args={[34, 8, 42]} />
          </mesh>
          {/* Christian Basilica fronting Roman Mausoleum (#4 in E03 Fig. 1) */}
          <mesh position={[-8, 7.5, -160]} material={kit.evidenceWire}>
            <boxGeometry args={[26, 7, 14]} />
          </mesh>
        </group>
      )}

      {/* ================== INSTANCED MEDITERRANEAN FOLIAGE ================== */}
      <group name="foliage-instanced">
        <instancedMesh
          ref={trunkRef}
          args={[undefined, undefined, visibleTreeCount]}
          material={kit.foliageTrunk}
        >
          <cylinderGeometry args={[0.16, 0.28, 2.2, 6]} />
        </instancedMesh>
        <instancedMesh
          ref={canopyRef}
          args={[undefined, undefined, visibleTreeCount]}
          castShadow={qualityPreset !== 'low'}
          material={kit.foliageCanopy}
        >
          <dodecahedronGeometry args={[1.65, 0]} />
        </instancedMesh>
      </group>
    </group>
  );
}
