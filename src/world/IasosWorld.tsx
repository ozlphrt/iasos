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
import { SouthAgoraComplex } from './SouthAgoraComplex.tsx';
import { TheatreComplex } from './TheatreComplex.tsx';
import { MosaicsHouseComplex } from './MosaicsHouseComplex.tsx';
import { FortificationsAndHarbours } from './FortificationsAndHarbours.tsx';
import { CityPathways } from './CityPathways.tsx';
import { AegeanSea } from './AegeanSea.tsx';
import { getSeededHousePlacements, getSeededTreePlacements } from './cityBlockouts.ts';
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
  const lightingPreset = useIasosStore((s) => s.lightingPreset);
  const shorelineMode = useIasosStore((s) => s.shorelineMode);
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

  // Two-tone deterministic domestic terrace houses (never overlapping monuments/routes/water)
  const houses = useMemo(() => getSeededHousePlacements(1500), []);
  const warmHouses = useMemo(() => houses.filter((h) => h.paletteIndex === 0), [houses]);
  const ochreHouses = useMemo(() => houses.filter((h) => h.paletteIndex === 1), [houses]);

  const warmWallRef = useInstancedLayout(warmHouses.length, (d, i) => {
    const h = warmHouses[i];
    d.position.set(h.x, h.y + h.wallHeight / 2 - 1.2, h.z);
    d.rotation.set(0, h.rotationY, 0);
    d.scale.set(h.sizeX, h.wallHeight + 2.4, h.sizeZ);
  });
  const ochreWallRef = useInstancedLayout(ochreHouses.length, (d, i) => {
    const h = ochreHouses[i];
    d.position.set(h.x, h.y + h.wallHeight / 2 - 1.2, h.z);
    d.rotation.set(0, h.rotationY, 0);
    d.scale.set(h.sizeX, h.wallHeight + 2.4, h.sizeZ);
  });
  const houseRoofsRef = useInstancedLayout(houses.length, (d, i) => {
    const h = houses[i];
    d.position.set(h.x, h.y + h.wallHeight + h.roofHeight / 2 - 0.02, h.z);
    d.rotation.set(0, h.rotationY + Math.PI / 4, 0);
    d.scale.set(h.sizeX * 0.8, h.roofHeight, h.sizeZ * 0.8);
  });

  // Instanced Mediterranean olive & cypress foliage
  const allTrees = useMemo(() => getSeededTreePlacements(2026), []);
  const olives = useMemo(() => allTrees.filter((t) => t.kind === 'olive'), [allTrees]);
  const cypresses = useMemo(() => allTrees.filter((t) => t.kind === 'cypress'), [allTrees]);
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
  const isAfternoon = lightingPreset === 'late_afternoon';

  return (
    <group name="iasos-world">
      <color attach="background" args={[isAfternoon ? '#e5c6a8' : '#b6d3e8']} />
      <fog attach="fog" args={[isAfternoon ? '#e3c7ad' : '#c8dce9', 360, 2400]} />

      <hemisphereLight
        args={[isAfternoon ? '#ffe0c2' : '#dceeff', isAfternoon ? '#7b5f46' : '#8f7d60', isAfternoon ? 0.72 : 0.85]}
      />
      <directionalLight
        position={isAfternoon ? [-180, 58, 120] : [140, 165, -90]}
        intensity={isAfternoon ? 2.15 : 2.45}
        color={isAfternoon ? '#ffd29a' : '#fff3da'}
        castShadow
        shadow-mapSize-width={shadowMapSize}
        shadow-mapSize-height={shadowMapSize}
        shadow-camera-left={-120}
        shadow-camera-right={120}
        shadow-camera-top={120}
        shadow-camera-bottom={-120}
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
      <mesh geometry={distantTerrainGeo} name="terrain-distant-glo30">
        <meshStandardMaterial vertexColors roughness={0.96} metalness={0.0} />
      </mesh>

      {/* Animated Aegean Sea shader surface */}
      <AegeanSea
        qualityPreset={qualityPreset}
        lightingPreset={lightingPreset}
        shorelineMode={shorelineMode}
      />

      {/* Connected evidenced & interpretive terrain-hugging city pathways */}
      <CityPathways kit={kit} />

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

      {/* P2 M4: South Agora Complex (debated ID, Commodus exedrae excluded) */}
      <SouthAgoraComplex
        kit={kit}
        isRoman={isRoman}
        isStrict={isStrict}
        evidenceOverlay={evidenceOverlay}
        onSelect={() => selectFeature('south-agora')}
      />

      {/* P2 M4: Slope-integrated Theatre */}
      <TheatreComplex
        kit={kit}
        isRoman={isRoman}
        isStrict={isStrict}
        evidenceOverlay={evidenceOverlay}
        onSelect={() => selectFeature('theatre')}
      />

      {/* P2 M4: Conditional 2nd c. CE House of the Mosaics (walkable 13 × 12 m peristyle) */}
      <MosaicsHouseComplex
        kit={kit}
        isRoman={isRoman}
        isStrict={isStrict}
        evidenceOverlay={evidenceOverlay}
        onSelect={() => selectFeature('mosaics-house')}
      />

      {/* P2 M4: Walls, East Gate, Harbours, Mausoleum & Aqueduct */}
      <FortificationsAndHarbours
        kit={kit}
        isRoman={isRoman}
        isStrict={isStrict}
        evidenceOverlay={evidenceOverlay}
        onSelectFeature={selectFeature}
      />

      {/* Seeded Two-Tone Domestic Terrace Houses (D - hidden in Strict & Evidence modes) */}
      {showD && (
        <group name="feature-housing-terraces" onClick={clickFeature('housing-se')}>
          <instancedMesh
            ref={warmWallRef}
            args={[undefined, undefined, warmHouses.length]}
            castShadow
            receiveShadow
            material={mat(kit.plasterWarm, 'D')}
          >
            <boxGeometry args={[1, 1, 1]} />
          </instancedMesh>
          <instancedMesh
            ref={ochreWallRef}
            args={[undefined, undefined, ochreHouses.length]}
            castShadow
            receiveShadow
            material={mat(kit.plasterOchre, 'D')}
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

      {/* Zeus Megistos & Demeter/Kore schematic precinct outlines */}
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
