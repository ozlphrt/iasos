import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useIasosStore } from '../state/useIasosStore.ts';
import {
  buildDistantTerrainGeometry,
  buildPeninsulaTerrainGeometry,
  sampleTerrainHeight,
} from './terrain.ts';
import { createMaterialKit, pickConfidenceMaterial } from './proceduralMaterials.ts';
import { AgoraComplex } from './AgoraComplex.tsx';
import { BouleuterionComplex } from './BouleuterionComplex.tsx';
import { AegeanSea } from './AegeanSea.tsx';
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
  const showDevOverlay = useIasosStore((s) => s.showDevOverlay);
  const selectFeature = useIasosStore((s) => s.selectFeature);
  const setPerfStats = useIasosStore((s) => s.setPerfStats);
  const { gl } = useThree();

  const kit = useMemo(() => createMaterialKit(), []);
  useEffect(() => () => kit.dispose(), [kit]);

  const nearTerrainGeo = useMemo(() => buildPeninsulaTerrainGeometry(140, 170), []);
  const distantTerrainGeo = useMemo(() => buildDistantTerrainGeometry(), []);
  useEffect(() => {
    return () => {
      nearTerrainGeo.dispose();
      distantTerrainGeo.dispose();
    };
  }, [nearTerrainGeo, distantTerrainGeo]);

  const mat = (normal: THREE.Material, conf: Confidence) =>
    evidenceOverlay === 'confidence' ? pickConfidenceMaterial(kit, conf) : normal;

  const isRoman = historicalLayer === 'roman_150ce';
  const isStrict = evidenceOverlay === 'strict';
  const showD = !isStrict && isRoman;

  const clickFeature = (id: string) => (e: { stopPropagation: () => void }) => {
    e.stopPropagation();
    selectFeature(id);
  };

  const houses = useMemo(() => getSeededHousePlacements(1500), []);
  const allTrees = useMemo(() => getSeededTreePlacements(2026), []);
  const olives = useMemo(() => allTrees.filter((t) => t.kind === 'olive'), [allTrees]);
  const cypresses = useMemo(() => allTrees.filter((t) => t.kind === 'cypress'), [allTrees]);

  const houseWallsRef = useInstancedLayout(houses.length, (d, i) => {
    const h = houses[i];
    d.position.set(h.x, h.y + h.wallHeight / 2 - 0.8, h.z);
    d.rotation.set(0, h.rotationY, 0);
    d.scale.set(h.sizeX, h.wallHeight + 1.6, h.sizeZ);
  });

  const houseRoofsRef = useInstancedLayout(houses.length, (d, i) => {
    const h = houses[i];
    d.position.set(h.x, h.y + h.wallHeight + h.roofHeight / 2 - 0.02, h.z);
    d.rotation.set(0, h.rotationY + Math.PI / 4, 0);
    d.scale.set(h.sizeX * 0.78, h.roofHeight, h.sizeZ * 0.78);
  });

  const oliveCount = qualityPreset === 'low' ? Math.floor(olives.length * 0.45) : olives.length;
  const cypressCount = qualityPreset === 'low' ? Math.floor(cypresses.length * 0.45) : cypresses.length;

  const oliveTrunkRef = useInstancedLayout(oliveCount, (d, i) => {
    const t = olives[i];
    d.position.set(t.x, t.y + 1.1 * t.scale, t.z);
    d.rotation.set(0, t.rotY, 0);
    d.scale.set(t.scale, t.scale, t.scale);
  });
  const oliveCanopyRef = useInstancedLayout(oliveCount, (d, i) => {
    const t = olives[i];
    d.position.set(t.x, t.y + 2.9 * t.scale, t.z);
    d.rotation.set(0, t.rotY, 0);
    d.scale.set(t.scale * 1.15, t.scale * 0.78, t.scale * 1.15);
  });
  const cypressRef = useInstancedLayout(cypressCount, (d, i) => {
    const t = cypresses[i];
    d.position.set(t.x, t.y + 3.4 * t.scale, t.z);
    d.rotation.set(0, t.rotY, 0);
    d.scale.set(t.scale * 0.75, t.scale * 1.2, t.scale * 0.75);
  });

  const perfAccumRef = useRef({ frames: 0, time: 0 });
  useFrame((_state, delta) => {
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

  const theatreTiers = useMemo(() => {
    const list: Array<{ radius: number; y: number; h: number }> = [];
    for (let i = 0; i < 12; i++) {
      list.push({ radius: 7.5 + i * 1.65, y: 1.0 + i * 0.95, h: 0.85 });
    }
    return list;
  }, []);

  const theatreBaseY = sampleTerrainHeight(175, 280);

  return (
    <group name="iasos-world">
      <color attach="background" args={['#b6d3e8']} />
      <fog attach="fog" args={['#c8dce9', 360, 2400]} />

      {/* Clear late-morning Mediterranean daylight + warm bounce */}
      <hemisphereLight args={['#dceeff', '#8f7d60', 0.85]} />
      <directionalLight
        position={[140, 165, -90]}
        intensity={2.45}
        color="#fff3da"
        castShadow
        shadow-mapSize-width={shadowMapSize}
        shadow-mapSize-height={shadowMapSize}
        shadow-camera-left={-110}
        shadow-camera-right={110}
        shadow-camera-top={110}
        shadow-camera-bottom={-110}
        shadow-camera-near={20}
        shadow-camera-far={440}
        shadow-bias={-0.0005}
      />
      <directionalLight position={[-110, 75, 130]} intensity={0.44} color="#b7d3ef" />

      {/* Real Copernicus GLO-30 Near Peninsula Terrain (E16, 30 m DSM fallback) */}
      <mesh
        geometry={nearTerrainGeo}
        receiveShadow
        material={kit.terrainDetail}
        onClick={clickFeature('acropolis-ridge')}
        name="terrain-peninsula-glo30"
      />

      {/* Surrounding Güllük Gulf & Grion / Paşalı Dağı Horizon Ring (E16) */}
      <mesh
        geometry={distantTerrainGeo}
        name="terrain-distant-glo30"
      >
        <meshStandardMaterial vertexColors roughness={0.96} metalness={0.0} />
      </mesh>

      {/* Animated Aegean Sea shader surface */}
      <AegeanSea />

      {/* Developer 10 m metric ground inspection grid */}
      {showDevOverlay && (
        <gridHelper args={[160, 16, '#38bdf8', '#94a3b8']} position={[0, 4.54, 15]} />
      )}

      {/* P1 HERO: Roman Agora */}
      <AgoraComplex
        kit={kit}
        isRoman={isRoman}
        isStrict={isStrict}
        evidenceOverlay={evidenceOverlay}
        onSelect={() => selectFeature('agora')}
      />

      {/* P1 HERO: Bouleuterion (exact E02 Table 1 anchor) */}
      <BouleuterionComplex
        kit={kit}
        isRoman={isRoman}
        isStrict={isStrict}
        evidenceOverlay={evidenceOverlay}
        showDevOverlay={showDevOverlay}
        onSelect={() => selectFeature('bouleuterion')}
      />

      {/* South Agora complex (neutral debated label, no Commodus exedrae) */}
      <group name="feature-south-agora" onClick={clickFeature('south-agora')}>
        <mesh position={[-6, 4.75, 66]} receiveShadow material={mat(kit.stoneRoad, 'C')}>
          <boxGeometry args={[30, 0.4, 26]} />
        </mesh>
        <mesh position={[-6, 5.65, 66]} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')}>
          <boxGeometry args={[8.4, 1.4, 11.2]} />
        </mesh>
        {showD && (
          <mesh position={[-6, 7.7, 66]} castShadow receiveShadow material={mat(kit.plasterWarm, 'D')}>
            <boxGeometry args={[7.2, 2.8, 9.6]} />
          </mesh>
        )}
      </group>

      {/* Theatre nested on the real eastern Acropolis hillside slope */}
      <group
        name="feature-theatre"
        position={[175, theatreBaseY - 1.5, 280]}
        rotation={[0, -Math.PI * 0.5, 0]}
        onClick={clickFeature('theatre')}
      >
        <mesh position={[0, 0.2, 0]} receiveShadow material={mat(kit.theatreStone, 'B')}>
          <cylinderGeometry args={[7.4, 7.4, 0.5, 24]} />
        </mesh>
        {theatreTiers.map((t, i) => (
          <mesh
            key={`th-tier-${i}`}
            position={[0, t.y, 0]}
            castShadow
            receiveShadow
            material={mat(kit.theatreStone, 'C')}
          >
            <cylinderGeometry
              args={[t.radius + 1.4, t.radius + 1.4, t.h, 28, 1, false, -Math.PI * 0.55, Math.PI * 1.1]}
            />
          </mesh>
        ))}
        {showD && (
          <mesh position={[0, 2.4, -10.5]} castShadow receiveShadow material={mat(kit.limestoneWall, 'D')}>
            <boxGeometry args={[20, 5.2, 2.4]} />
          </mesh>
        )}
      </group>

      {/* Peninsula City Walls & East Gate */}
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
                position={[mx, my + seg.height / 2 - 1.6, mz]}
                rotation={[0, angle, 0]}
                castShadow
                receiveShadow
                material={mat(kit.limestoneDark, 'C')}
              >
                <boxGeometry args={[1.8, seg.height + 3.2, len]} />
              </mesh>
            );
          })}
          <group onClick={clickFeature('east-gate')}>
            <mesh position={[205, sampleTerrainHeight(205, 26) + 2.4, 26]} castShadow material={mat(kit.limestoneWall, 'C')}>
              <boxGeometry args={[3.2, 5.8, 3.2]} />
            </mesh>
            <mesh position={[205, sampleTerrainHeight(205, 42) + 2.4, 42]} castShadow material={mat(kit.limestoneWall, 'C')}>
              <boxGeometry args={[3.2, 5.8, 3.2]} />
            </mesh>
          </group>
        </group>
      )}

      {/* House of the Mosaics (conditional 2nd c. CE, 13x12 m peristyle) */}
      {isRoman && (
        <group name="feature-mosaics-house" onClick={clickFeature('mosaics-house')}>
          <mesh position={[34, sampleTerrainHeight(34, 160) + 0.3, 160]} receiveShadow material={mat(kit.stoneRoad, 'C')}>
            <boxGeometry args={[20, 1.0, 20]} />
          </mesh>
          <mesh position={[34, sampleTerrainHeight(34, 160) + 0.85, 160]} receiveShadow material={mat(kit.polychromeAccentMarble, 'C')}>
            <boxGeometry args={[13, 0.2, 12]} />
          </mesh>
        </group>
      )}

      {/* Seeded Deterministic Domestic Terrace Infill (D) */}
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

      {/* Demeter & Kore + Zeus schematic enclosures */}
      {showD && (
        <>
          <mesh
            position={[92, sampleTerrainHeight(92, 34) + 0.9, 34]}
            onClick={clickFeature('zeus-precinct')}
            material={mat(kit.limestoneWall, 'D')}
          >
            <boxGeometry args={[16, 2.0, 12]} />
          </mesh>
          <mesh
            position={[62, sampleTerrainHeight(62, 540) + 0.8, 540]}
            onClick={clickFeature('demeter-kore')}
            material={mat(kit.limestoneWall, 'D')}
          >
            <boxGeometry args={[16, 1.8, 14]} />
          </mesh>
        </>
      )}

      {/* Western & Eastern Harbours (NO Byzantine Tower in 150 CE!) */}
      <group name="feature-harbour-west" onClick={clickFeature('harbour-west')}>
        <mesh position={[-52, 0.5, 560]} rotation={[0, -0.1, 0]} castShadow receiveShadow material={mat(kit.quayStone, 'B')}>
          <boxGeometry args={[55, 2.4, 6.4]} />
        </mesh>
        <mesh position={[-126, 1.4, 140]} receiveShadow material={mat(kit.quayStone, 'C')}>
          <boxGeometry args={[11, 2.6, 62]} />
        </mesh>
      </group>
      <group name="feature-harbour-east" onClick={clickFeature('harbour-east')}>
        <mesh position={[252, 1.2, 60]} receiveShadow material={mat(kit.quayStone, 'C')}>
          <boxGeometry args={[10, 2.4, 48]} />
        </mesh>
      </group>

      {/* Mainland Roman Mausoleum (funerary, conditional 2nd c. CE) & Aqueduct Fragment */}
      {isRoman && (
        <group name="feature-mausoleum" onClick={clickFeature('mausoleum-fish-market')}>
          <mesh position={[-60, 2.4, -180]} receiveShadow material={mat(kit.stoneRoad, 'C')}>
            <boxGeometry args={[40, 0.8, 48]} />
          </mesh>
          <mesh position={[-60, 4.7, -180]} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')}>
            <boxGeometry args={[10, 4.2, 7]} />
          </mesh>
          <mesh position={[-60, 7.7, -180]} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')}>
            <coneGeometry args={[7.4, 2.2, 4]} />
          </mesh>
        </group>
      )}
      {isRoman && (
        <group name="feature-aqueduct" onClick={clickFeature('aqueduct-north')}>
          {[0, 1, 2, 3, 4].map((i) => (
            <mesh
              key={`aq-${i}`}
              position={[-40, sampleTerrainHeight(-40, -230 - i * 8) + 4.0, -230 - i * 8]}
              castShadow
              material={mat(kit.limestoneWall, 'C')}
            >
              <boxGeometry args={[1.5, 8.8, 2.4]} />
            </mesh>
          ))}
          <mesh position={[-40, sampleTerrainHeight(-40, -246) + 8.4, -246]} material={mat(kit.limestoneWall, 'C')}>
            <boxGeometry args={[1.8, 1.5, 36]} />
          </mesh>
        </group>
      )}

      {/* Evidence-only post-150 CE wireframe outlines */}
      {!isRoman && (
        <group name="feature-phase-late" onClick={clickFeature('phase-late')}>
          <mesh position={[-76, 7.0, 560]} material={kit.evidenceWire}>
            <boxGeometry args={[10, 14, 10]} />
          </mesh>
          <mesh position={[48, 57, 342]} material={kit.evidenceWire}>
            <boxGeometry args={[42, 9, 52]} />
          </mesh>
          <mesh position={[-22, 6.2, -180]} material={kit.evidenceWire}>
            <boxGeometry args={[28, 7, 15]} />
          </mesh>
        </group>
      )}

      {/* Instanced Olive & Mediterranean Cypress trees */}
      <group name="foliage-instanced">
        <instancedMesh ref={oliveTrunkRef} args={[undefined, undefined, oliveCount]} material={kit.foliageTrunk}>
          <cylinderGeometry args={[0.16, 0.28, 2.2, 6]} />
        </instancedMesh>
        <instancedMesh ref={oliveCanopyRef} args={[undefined, undefined, oliveCount]} castShadow={qualityPreset !== 'low'} material={kit.foliageCanopy}>
          <dodecahedronGeometry args={[1.6, 0]} />
        </instancedMesh>
        <instancedMesh ref={cypressRef} args={[undefined, undefined, cypressCount]} castShadow={qualityPreset !== 'low'} material={kit.foliageCypress}>
          <coneGeometry args={[1.05, 6.8, 7]} />
        </instancedMesh>
      </group>
    </group>
  );
}
