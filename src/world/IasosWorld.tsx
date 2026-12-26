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
import { createDisplacedBoulderGeometry, createPitchedGableRoofGeometry } from './architecturalGeometries.ts';
import { createFractalCypressGeometry, createFractalOliveTreeGeometries } from './fractalTrees.ts';
import { useTriplanarTerrainMaterial } from './TerrainSurface.tsx';
import { SceneLighting } from './SceneLighting.tsx';
import { AtmosphericEffects } from './AtmosphericEffects.tsx';
import { AtmosphericParticles } from './AtmosphericParticles.tsx';
import { AgoraComplex } from './AgoraComplex.tsx';
import { BouleuterionComplex } from './BouleuterionComplex.tsx';
import { SouthAgoraComplex } from './SouthAgoraComplex.tsx';
import { TheatreComplex } from './TheatreComplex.tsx';
import { MosaicsHouseComplex } from './MosaicsHouseComplex.tsx';
import { FortificationsAndHarbours } from './FortificationsAndHarbours.tsx';
import { CityPathways } from './CityPathways.tsx';
import { AegeanSea } from './AegeanSea.tsx';
import {
  getSeededGroundClutter,
  getSeededHousePlacements,
  getSeededTreePlacements,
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

interface IasosWorldProps {
  onSunMeshReady?: (mesh: THREE.Mesh | null) => void;
}

export function IasosWorld({ onSunMeshReady }: IasosWorldProps) {
  const historicalLayer = useIasosStore((s) => s.historicalLayer);
  const evidenceOverlay = useIasosStore((s) => s.evidenceOverlay);
  const qualityPreset = useIasosStore((s) => s.qualityPreset);
  const lightingPreset = useIasosStore((s) => s.lightingPreset);
  const shorelineMode = useIasosStore((s) => s.shorelineMode);
  const showDevOverlay = useIasosStore((s) => s.showDevOverlay);
  const reducedMotion = useIasosStore((s) => s.settings.reducedMotion);
  const selectFeature = useIasosStore((s) => s.selectFeature);
  const setPerfStats = useIasosStore((s) => s.setPerfStats);
  const { gl } = useThree();

  const kit = useMemo(() => createMaterialKit(), []);
  useEffect(() => () => kit.dispose(), [kit]);

  const triplanarMat = useTriplanarTerrainMaterial();
  const houseRoofGeo = useMemo(() => createPitchedGableRoofGeometry(1, 1, 0.95, 0.08), []);
  // #2 + #4 + #31 Displaced subdivided limestone boulders & recursive fractal olive/cypress trees
  const displacedBoulderGeo = useMemo(() => createDisplacedBoulderGeometry(77), []);
  const fractalOlive = useMemo(() => createFractalOliveTreeGeometries(101), []);
  const fractalCypress = useMemo(() => createFractalCypressGeometry(202), []);
  useEffect(() => {
    return () => {
      houseRoofGeo.dispose();
      displacedBoulderGeo.dispose();
      fractalOlive.trunkGeo.dispose();
      fractalOlive.canopyGeo.dispose();
      fractalCypress.trunkGeo.dispose();
      fractalCypress.canopyGeo.dispose();
    };
  }, [houseRoofGeo, displacedBoulderGeo, fractalOlive, fractalCypress]);

  // High-resolution near peninsula mesh (210 × 255) for silky-smooth coastal curves
  const nearTerrainGeo = useMemo(() => buildPeninsulaTerrainGeometry(210, 255), []);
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
    if (st.cameraMode === 'walk') return;
    if (typeof e.delta === 'number' && e.delta > 4) return;
    selectFeature(id);
  };

  const selectFromChild = (id: string) => {
    const st = useIasosStore.getState();
    if (st.cameraMode === 'walk') return;
    selectFeature(id);
  };

  // Terraced Mediterranean hillside dwellings: stone retaining plinth + plaster house + cornice + pitched roof + annex
  const houses = useMemo(() => getSeededHousePlacements(1500), []);
  const warmHouses = useMemo(() => houses.filter((h) => h.paletteIndex === 0), [houses]);
  const ochreHouses = useMemo(() => houses.filter((h) => h.paletteIndex === 1), [houses]);
  const annexHouses = useMemo(() => houses.filter((h) => h.hasAnnex), [houses]);

  const terraceBaseRef = useInstancedLayout(houses.length, (d, i) => {
    const h = houses[i];
    const bottom = h.minCornerY - 2.2;
    const top = h.maxCornerY + 0.35;
    const height = Math.max(1.2, top - bottom);
    d.position.set(h.x, (bottom + top) * 0.5, h.z);
    d.rotation.set(0, h.rotationY, 0);
    d.scale.set(h.sizeX + 0.85, height, h.sizeZ + 0.85);
  });
  const warmWallRef = useInstancedLayout(warmHouses.length, (d, i) => {
    const h = warmHouses[i];
    const terraceTop = h.maxCornerY + 0.35;
    d.position.set(h.x, terraceTop + h.wallHeight * 0.5, h.z);
    d.rotation.set(0, h.rotationY, 0);
    d.scale.set(h.sizeX, h.wallHeight, h.sizeZ);
  });
  const ochreWallRef = useInstancedLayout(ochreHouses.length, (d, i) => {
    const h = ochreHouses[i];
    const terraceTop = h.maxCornerY + 0.35;
    d.position.set(h.x, terraceTop + h.wallHeight * 0.5, h.z);
    d.rotation.set(0, h.rotationY, 0);
    d.scale.set(h.sizeX, h.wallHeight, h.sizeZ);
  });
  const houseCorniceRef = useInstancedLayout(houses.length, (d, i) => {
    const h = houses[i];
    const terraceTop = h.maxCornerY + 0.35;
    d.position.set(h.x, terraceTop + h.wallHeight + 0.08, h.z);
    d.rotation.set(0, h.rotationY, 0);
    d.scale.set(h.sizeX + 0.24, 0.16, h.sizeZ + 0.24);
  });
  const houseRoofsRef = useInstancedLayout(houses.length, (d, i) => {
    const h = houses[i];
    const terraceTop = h.maxCornerY + 0.35;
    d.position.set(h.x, terraceTop + h.wallHeight + 0.16, h.z);
    d.rotation.set(0, h.rotationY + (h.ridgeTurn ? Math.PI * 0.5 : 0), 0);
    if (h.ridgeTurn) {
      d.scale.set(h.sizeZ + 0.2, h.roofHeight, h.sizeX + 0.2);
    } else {
      d.scale.set(h.sizeX + 0.2, h.roofHeight, h.sizeZ + 0.2);
    }
  });
  const annexWallRef = useInstancedLayout(annexHouses.length, (d, i) => {
    const h = annexHouses[i];
    const terraceTop = h.maxCornerY + 0.35;
    const aw = h.sizeX * 0.48;
    const ad = h.sizeZ * 0.42;
    const ah = h.wallHeight * 0.58;
    const offX = h.annexOffsetSign * (h.sizeX * 0.24);
    const offZ = h.sizeZ * 0.28;
    d.position.set(h.x + offX, terraceTop + ah * 0.5, h.z + offZ);
    d.rotation.set(0, h.rotationY, 0);
    d.scale.set(aw, ah, ad);
  });
  const annexRoofRef = useInstancedLayout(annexHouses.length, (d, i) => {
    const h = annexHouses[i];
    const terraceTop = h.maxCornerY + 0.35;
    const aw = h.sizeX * 0.52;
    const ad = h.sizeZ * 0.46;
    const ah = h.wallHeight * 0.58;
    const offX = h.annexOffsetSign * (h.sizeX * 0.24);
    const offZ = h.sizeZ * 0.28;
    d.position.set(h.x + offX, terraceTop + ah + 0.04, h.z + offZ);
    d.rotation.set(0, h.rotationY, 0);
    d.scale.set(aw, h.roofHeight * 0.55, ad);
  });

  // #31 Fractal olive groves & cypress spires (strictly clear of walls & houses!)
  const allTrees = useMemo(() => getSeededTreePlacements(2026), []);
  const olives = useMemo(() => allTrees.filter((t) => t.kind === 'olive'), [allTrees]);
  const cypresses = useMemo(() => allTrees.filter((t) => t.kind === 'cypress'), [allTrees]);
  const oliveCount = qualityPreset === 'low' ? Math.floor(olives.length * 0.45) : olives.length;
  const cypressCount = qualityPreset === 'low' ? Math.floor(cypresses.length * 0.45) : cypresses.length;

  const oliveTreeRef = useInstancedLayout(oliveCount, (d, i) => {
    const t = olives[i];
    d.position.set(t.x, t.y - 0.1, t.z);
    d.rotation.set(0, t.rotY, 0);
    d.scale.set(t.scale, t.scale, t.scale);
  });
  const cypressTreeRef = useInstancedLayout(cypressCount, (d, i) => {
    const t = cypresses[i];
    d.position.set(t.x, t.y - 0.1, t.z);
    d.rotation.set(0, t.rotY, 0);
    d.scale.set(t.scale, t.scale, t.scale);
  });

  // Ground clutter: weathered limestone boulders & low Mediterranean maquis scrub bushes
  const allClutter = useMemo(() => getSeededGroundClutter(3030), []);
  const boulders = useMemo(() => allClutter.filter((c) => c.kind === 'boulder'), [allClutter]);
  const scrubs = useMemo(() => allClutter.filter((c) => c.kind === 'scrub'), [allClutter]);
  const boulderCount = qualityPreset === 'low' ? Math.floor(boulders.length * 0.4) : boulders.length;
  const scrubCount = qualityPreset === 'low' ? Math.floor(scrubs.length * 0.4) : scrubs.length;

  const boulderRef = useInstancedLayout(boulderCount, (d, i) => {
    const c = boulders[i];
    d.position.set(c.x, c.y + c.scaleY * 0.25, c.z);
    d.rotation.set(c.rotY * 0.2, c.rotY, 0);
    d.scale.set(c.scaleX, c.scaleY, c.scaleZ);
  });
  const scrubRef = useInstancedLayout(scrubCount, (d, i) => {
    const c = scrubs[i];
    d.position.set(c.x, c.y + c.scaleY * 0.35, c.z);
    d.rotation.set(0, c.rotY, 0);
    d.scale.set(c.scaleX, c.scaleY, c.scaleZ);
  });

  const oliveCanopyRef = useInstancedLayout(oliveCount, (d, i) => {
    const t = olives[i];
    d.position.set(t.x, t.y - 0.1, t.z);
    d.rotation.set(0, t.rotY, 0);
    d.scale.set(t.scale, t.scale, t.scale);
  });
  const cypressCanopyRef = useInstancedLayout(cypressCount, (d, i) => {
    const t = cypresses[i];
    d.position.set(t.x, t.y - 0.1, t.z);
    d.rotation.set(0, t.rotY, 0);
    d.scale.set(t.scale, t.scale, t.scale);
  });

  const perfAccumRef = useRef({ frames: 0, time: 0 });
  useFrame((_state, delta) => {
    if (triplanarMat.userData.uTime) {
      triplanarMat.userData.uTime.value += delta;
    }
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
      <SceneLighting
        lightingPreset={lightingPreset}
        qualityPreset={qualityPreset}
        onSunMeshReady={onSunMeshReady}
      />

      <AtmosphericEffects lightingPreset={lightingPreset} qualityPreset={qualityPreset} />
      <AtmosphericParticles qualityPreset={qualityPreset} reducedMotion={reducedMotion} />

      <mesh
        geometry={nearTerrainGeo}
        receiveShadow
        material={triplanarMat}
        onClick={clickFeature('acropolis-ridge')}
        name="terrain-peninsula-glo30"
      />
      <mesh geometry={distantTerrainGeo} material={triplanarMat} name="terrain-distant-glo30" />

      <AegeanSea
        qualityPreset={qualityPreset}
        lightingPreset={lightingPreset}
        shorelineMode={shorelineMode}
      />

      <CityPathways kit={kit} />

      {showDevOverlay && (
        <gridHelper args={[160, 16, '#38bdf8', '#94a3b8']} position={[0, 4.54, 15]} />
      )}

      <AgoraComplex
        kit={kit}
        isRoman={isRoman}
        isStrict={isStrict}
        evidenceOverlay={evidenceOverlay}
        qualityPreset={qualityPreset}
        lightingPreset={lightingPreset}
        onSelect={(id) => selectFromChild(id ?? 'agora')}
      />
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
        qualityPreset={qualityPreset}
        onSelect={() => selectFromChild('mosaics-house')}
      />
      <FortificationsAndHarbours
        kit={kit}
        isRoman={isRoman}
        isStrict={isStrict}
        evidenceOverlay={evidenceOverlay}
        onSelectFeature={selectFromChild}
      />

      {/* Terraced hillside Mediterranean domestic dwellings (zero terrain clipping!) */}
      {showD && (
        <group name="feature-housing-terraces" onClick={clickFeature('housing-se')}>
          <instancedMesh ref={terraceBaseRef} args={[undefined, undefined, houses.length]} castShadow receiveShadow material={mat(kit.limestoneDark, 'D')}>
            <boxGeometry args={[1, 1, 1]} />
          </instancedMesh>
          <instancedMesh ref={warmWallRef} args={[undefined, undefined, warmHouses.length]} castShadow receiveShadow material={mat(kit.domesticFacadeWarm, 'D')}>
            <boxGeometry args={[1, 1, 1]} />
          </instancedMesh>
          <instancedMesh ref={ochreWallRef} args={[undefined, undefined, ochreHouses.length]} castShadow receiveShadow material={mat(kit.domesticFacadeOchre, 'D')}>
            <boxGeometry args={[1, 1, 1]} />
          </instancedMesh>
          <instancedMesh ref={houseCorniceRef} args={[undefined, undefined, houses.length]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'D')}>
            <boxGeometry args={[1, 1, 1]} />
          </instancedMesh>
          <instancedMesh ref={houseRoofsRef} args={[houseRoofGeo, undefined, houses.length]} castShadow receiveShadow material={mat(kit.terracottaRoof, 'D')} />
          <instancedMesh ref={annexWallRef} args={[undefined, undefined, annexHouses.length]} castShadow receiveShadow material={mat(kit.plasterWarm, 'D')}>
            <boxGeometry args={[1, 1, 1]} />
          </instancedMesh>
          <instancedMesh ref={annexRoofRef} args={[houseRoofGeo, undefined, annexHouses.length]} castShadow receiveShadow material={mat(kit.terracottaRoof, 'D')} />
        </group>
      )}

      {showD && (
        <>
          {/* Zeus Megistos Sanctuary: two distinct naiskoi ad ante (A & B, 7.05 × 4.83 m grid per Masturzo 2020 Fig. 16, E25) */}
          <group
            name="feature-zeus-precinct"
            position={[252, sampleTerrainHeight(252, 26), 26]}
            onClick={clickFeature('zeus-precinct')}
          >
            <mesh position={[0, 0.45, 0]} receiveShadow material={mat(kit.limestoneDark, 'C')}>
              <boxGeometry args={[18.5, 0.9, 13.0]} />
            </mesh>
            {[-4.2, 4.2].map((nx, ni) => (
              <group key={`zeus-nk-${ni}`} position={[nx, 0.9, 0]}>
                <mesh position={[0, 1.5, 0.4]} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')}>
                  <boxGeometry args={[4.83, 3.0, 5.6]} />
                </mesh>
                <mesh position={[-1.95, 1.5, -2.95]} castShadow material={mat(kit.limestoneWall, 'C')}>
                  <boxGeometry args={[0.9, 3.0, 1.2]} />
                </mesh>
                <mesh position={[1.95, 1.5, -2.95]} castShadow material={mat(kit.limestoneWall, 'C')}>
                  <boxGeometry args={[0.9, 3.0, 1.2]} />
                </mesh>
                <mesh position={[0, 3.12, -0.1]} castShadow material={mat(kit.limestoneTrim, 'D')}>
                  <boxGeometry args={[5.1, 0.24, 7.05]} />
                </mesh>
              </group>
            ))}
          </group>
          <mesh position={[165, sampleTerrainHeight(165, 576) + 0.8, 576]} onClick={clickFeature('demeter-kore')} material={mat(kit.limestoneWall, 'D')}>
            <boxGeometry args={[16, 1.8, 14]} />
          </mesh>
        </>
      )}

      {!isRoman && (
        <group name="feature-phase-late" onClick={clickFeature('phase-late')}>
          <mesh position={[27, 7.0, 614]} material={kit.evidenceWire}><boxGeometry args={[10, 14, 10]} /></mesh>
          <mesh position={[113, 55, 291]} material={kit.evidenceWire}><boxGeometry args={[42, 9, 52]} /></mesh>
          <mesh position={[-72, 6.2, -261]} material={kit.evidenceWire}><boxGeometry args={[28, 7, 15]} /></mesh>
        </group>
      )}

      {/* #31 Fractal olive groves & cypress spires, #2/#4/#9 displaced triplanar boulders & maquis scrub */}
      <group name="foliage-instanced">
        <instancedMesh ref={oliveTreeRef} args={[fractalOlive.trunkGeo, undefined, oliveCount]} castShadow={qualityPreset !== 'low'} material={kit.foliageTrunk} />
        <instancedMesh ref={oliveCanopyRef} args={[fractalOlive.canopyGeo, undefined, oliveCount]} castShadow={qualityPreset !== 'low'} material={kit.foliageOliveSprite} />
        <instancedMesh ref={cypressTreeRef} args={[fractalCypress.trunkGeo, undefined, cypressCount]} material={kit.foliageTrunk} />
        <instancedMesh ref={cypressCanopyRef} args={[fractalCypress.canopyGeo, undefined, cypressCount]} castShadow={qualityPreset !== 'low'} material={kit.foliageCypress} />
        <instancedMesh ref={boulderRef} args={[displacedBoulderGeo, undefined, boulderCount]} castShadow={qualityPreset === 'high'} receiveShadow material={kit.boulderRock} />
        <instancedMesh ref={scrubRef} args={[undefined, undefined, scrubCount]} receiveShadow material={kit.foliageScrub}>
          <icosahedronGeometry args={[1, 0]} />
        </instancedMesh>
      </group>
    </group>
  );
}
