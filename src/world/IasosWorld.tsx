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
import { createPitchedGableRoofGeometry } from './architecturalGeometries.ts';
import { useTriplanarTerrainMaterial } from './TerrainSurface.tsx';
import { SceneLighting } from './SceneLighting.tsx';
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

  const triplanarMat = useTriplanarTerrainMaterial();
  const houseRoofGeo = useMemo(() => createPitchedGableRoofGeometry(1, 1, 0.95, 0.08), []);
  useEffect(() => () => houseRoofGeo.dispose(), [houseRoofGeo]);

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

  const clickFeature = (id: string) => (e: { stopPropagation: () => void; delta?: number }) => {
    e.stopPropagation();
    const st = useIasosStore.getState();
    // Never hijack clicks/drags while looking around in Walk mode!
    if (st.cameraMode === 'walk') return;
    if (typeof e.delta === 'number' && e.delta > 4) return;
    selectFeature(id);
  };

  const selectFromChild = (id: string) => {
    const st = useIasosStore.getState();
    // Child monument components only open the Field Guide outside Walk mode
    // (Walk mode uses explicit 'E' hotkey or the 'Field Guide' HUD button).
    if (st.cameraMode === 'walk') return;
    selectFeature(id);
  };

  // Two-tone domestic houses with shuttered window facades & true pitched terracotta gables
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
    d.position.set(h.x, h.y + h.wallHeight - 0.04, h.z);
    d.rotation.set(0, h.rotationY, 0);
    d.scale.set(h.sizeX, h.roofHeight, h.sizeZ);
  });

  // Alpha-masked multi-card Mediterranean olive trees & layered cypress spires
  const allTrees = useMemo(() => getSeededTreePlacements(2026), []);
  const olives = useMemo(() => allTrees.filter((t) => t.kind === 'olive'), [allTrees]);
  const cypresses = useMemo(() => allTrees.filter((t) => t.kind === 'cypress'), [allTrees]);
  const oliveCount = qualityPreset === 'low' ? Math.floor(olives.length * 0.45) : olives.length;
  const cypressCount = qualityPreset === 'low' ? Math.floor(cypresses.length * 0.45) : cypresses.length;

  const oliveTrunkRef = useInstancedLayout(oliveCount, (d, i) => {
    const t = olives[i];
    d.position.set(t.x, t.y + 1.05 * t.scale, t.z);
    d.rotation.set(0, t.rotY, 0);
    d.scale.set(t.scale, t.scale, t.scale);
  });
  // 3 crossed alpha-masked sprig cards per olive canopy -> natural airy Mediterranean crown!
  const oliveCardRef = useInstancedLayout(oliveCount * 3, (d, idx) => {
    const ti = Math.floor(idx / 3);
    const ci = idx % 3;
    const t = olives[ti];
    d.position.set(t.x, t.y + (2.75 + ci * 0.22) * t.scale, t.z);
    d.rotation.set(ci === 2 ? -0.35 : 0.15, t.rotY + (ci * Math.PI) / 3, ci === 1 ? 0.22 : -0.1);
    d.scale.set(3.8 * t.scale, 3.2 * t.scale, 1);
  });
  // Layered cypress spire (lower + upper tapered cones)
  const cypressLowRef = useInstancedLayout(cypressCount, (d, i) => {
    const t = cypresses[i];
    d.position.set(t.x, t.y + 2.6 * t.scale, t.z);
    d.rotation.set(0, t.rotY, 0);
    d.scale.set(t.scale * 0.9, t.scale * 1.1, t.scale * 0.9);
  });
  const cypressHighRef = useInstancedLayout(cypressCount, (d, i) => {
    const t = cypresses[i];
    d.position.set(t.x, t.y + 4.8 * t.scale, t.z);
    d.rotation.set(0, t.rotY + 0.5, 0);
    d.scale.set(t.scale * 0.62, t.scale * 0.95, t.scale * 0.62);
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

  return (
    <group name="iasos-world">
      <SceneLighting lightingPreset={lightingPreset} qualityPreset={qualityPreset} />

      {/* Real Copernicus GLO-30 Near Peninsula Terrain with Triplanar Limestone & Biomes */}
      <mesh
        geometry={nearTerrainGeo}
        receiveShadow
        material={triplanarMat}
        onClick={clickFeature('acropolis-ridge')}
        name="terrain-peninsula-glo30"
      />

      {/* Surrounding Güllük Gulf & Grion / Paşalı Dağı Horizon Ring (same triplanar shader!) */}
      <mesh geometry={distantTerrainGeo} material={triplanarMat} name="terrain-distant-glo30" />

      {/* Depth-aware Aegean Sea shader sampling real GLO-30 heights */}
      <AegeanSea
        qualityPreset={qualityPreset}
        lightingPreset={lightingPreset}
        shorelineMode={shorelineMode}
      />

      {/* Connected evidenced & interpretive terrain-hugging city pathways */}
      <CityPathways kit={kit} />

      {showDevOverlay && (
        <gridHelper args={[160, 16, '#38bdf8', '#94a3b8']} position={[0, 4.54, 15]} />
      )}

      {/* P1 HERO: Sculpted Roman Agora */}
      <AgoraComplex
        kit={kit}
        isRoman={isRoman}
        isStrict={isStrict}
        evidenceOverlay={evidenceOverlay}
        onSelect={() => selectFromChild('agora')}
      />

      {/* P1 HERO: Sculpted Bouleuterion (exact E02 Table 1 anchor) */}
      <BouleuterionComplex
        kit={kit}
        isRoman={isRoman}
        isStrict={isStrict}
        evidenceOverlay={evidenceOverlay}
        showDevOverlay={showDevOverlay}
        onSelect={() => selectFromChild('bouleuterion')}
      />

      <SouthAgoraComplex
        kit={kit}
        isRoman={isRoman}
        isStrict={isStrict}
        evidenceOverlay={evidenceOverlay}
        onSelect={() => selectFromChild('south-agora')}
      />
      <TheatreComplex
        kit={kit}
        isRoman={isRoman}
        isStrict={isStrict}
        evidenceOverlay={evidenceOverlay}
        onSelect={() => selectFromChild('theatre')}
      />
      <MosaicsHouseComplex
        kit={kit}
        isRoman={isRoman}
        isStrict={isStrict}
        evidenceOverlay={evidenceOverlay}
        onSelect={() => selectFromChild('mosaics-house')}
      />
      <FortificationsAndHarbours
        kit={kit}
        isRoman={isRoman}
        isStrict={isStrict}
        evidenceOverlay={evidenceOverlay}
        onSelectFeature={selectFromChild}
      />

      {/* Two-tone domestic houses with shuttered window facades & true pitched terracotta gables */}
      {showD && (
        <group name="feature-housing-terraces" onClick={clickFeature('housing-se')}>
          <instancedMesh ref={warmWallRef} args={[undefined, undefined, warmHouses.length]} castShadow receiveShadow material={mat(kit.domesticFacadeWarm, 'D')}>
            <boxGeometry args={[1, 1, 1]} />
          </instancedMesh>
          <instancedMesh ref={ochreWallRef} args={[undefined, undefined, ochreHouses.length]} castShadow receiveShadow material={mat(kit.domesticFacadeOchre, 'D')}>
            <boxGeometry args={[1, 1, 1]} />
          </instancedMesh>
          <instancedMesh ref={houseRoofsRef} args={[houseRoofGeo, undefined, houses.length]} castShadow receiveShadow material={mat(kit.terracottaRoof, 'D')} />
        </group>
      )}

      {showD && (
        <>
          <mesh position={[92, sampleTerrainHeight(92, 34) + 0.9, 34]} onClick={clickFeature('zeus-precinct')} material={mat(kit.limestoneWall, 'D')}>
            <boxGeometry args={[16, 2.0, 12]} />
          </mesh>
          <mesh position={[62, sampleTerrainHeight(62, 540) + 0.8, 540]} onClick={clickFeature('demeter-kore')} material={mat(kit.limestoneWall, 'D')}>
            <boxGeometry args={[16, 1.8, 14]} />
          </mesh>
        </>
      )}

      {!isRoman && (
        <group name="feature-phase-late" onClick={clickFeature('phase-late')}>
          <mesh position={[-76, 7.0, 560]} material={kit.evidenceWire}><boxGeometry args={[10, 14, 10]} /></mesh>
          <mesh position={[48, 57, 342]} material={kit.evidenceWire}><boxGeometry args={[42, 9, 52]} /></mesh>
          <mesh position={[-22, 6.2, -180]} material={kit.evidenceWire}><boxGeometry args={[28, 7, 15]} /></mesh>
        </group>
      )}

      {/* Alpha-masked Olive sprig canopies & layered Mediterranean Cypress spires */}
      <group name="foliage-instanced">
        <instancedMesh ref={oliveTrunkRef} args={[undefined, undefined, oliveCount]} material={kit.foliageTrunk}>
          <cylinderGeometry args={[0.14, 0.28, 2.1, 6]} />
        </instancedMesh>
        <instancedMesh ref={oliveCardRef} args={[undefined, undefined, oliveCount * 3]} castShadow={qualityPreset !== 'low'} material={kit.foliageOliveSprite}>
          <planeGeometry args={[1, 1]} />
        </instancedMesh>
        <instancedMesh ref={cypressLowRef} args={[undefined, undefined, cypressCount]} castShadow={qualityPreset !== 'low'} material={kit.foliageCypress}>
          <coneGeometry args={[1.05, 4.6, 8]} />
        </instancedMesh>
        <instancedMesh ref={cypressHighRef} args={[undefined, undefined, cypressCount]} castShadow={qualityPreset !== 'low'} material={kit.foliageCypress}>
          <coneGeometry args={[0.85, 4.2, 8]} />
        </instancedMesh>
      </group>
    </group>
  );
}
