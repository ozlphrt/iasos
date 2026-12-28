import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useIasosStore } from '../state/useIasosStore.ts';
import { CIVIC_PIVOT_X, CIVIC_PIVOT_Z, CIVIC_ROT_Y } from './civicTransform.ts';
import {
  buildDistantTerrainGeometry,
  buildPeninsulaTerrainGeometry,
  sampleTerrainHeight,
  SEA_LEVEL_Y,
} from './terrain.ts';
import { createSeededRandom } from './coordinates.ts';
import {
  createMaterialKit,
  enhContrast,
  enhDetailBlend,
  enhDetailScale,
  enhNoiseAmp,
  enhNoiseFreq,
  enhNoiseOctaves,
  enhNoisePersist,
  enhNoiseSeed,
  enhNoiseVar,
  enhNoiseWarp,
  enhNormalIntensity,
  enhPatternScale,
  enhPatternVariation,
  enhSurfaceDetail,
  enhWeathering,
  giEnabled as giEnabledUniform,
  giIntensity as giIntensityUniform,
  normalizeTextureParams,
  pickConfidenceMaterial,
} from './proceduralMaterials.ts';
import {
  createBeveledBoxGeometry,
  createCrossGrassTuftGeometry,
  createDisplacedBoulderGeometry,
  createGenericRomanHouseKit,
} from './architecturalGeometries.ts';
import { BeveledBox } from './BeveledBox.tsx';
import { createFractalCypressGeometry, createFractalOliveTreeGeometries, createMaquisBushGeometry } from './fractalTrees.ts';
import { useTriplanarTerrainMaterial } from './TerrainSurface.tsx';
import { HouseInstances } from './HouseInstances.tsx';
import { ProceduralHouses, ProceduralRocks } from './ProceduralGeometry.tsx';
import { TiledVegetation } from './TiledVegetation.tsx';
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
  EXCLUSION_ZONES,
  getSeededGroundClutter,
  getSeededHousePlacements,
  getSeededTreePlacements,
  minDistanceToCityWalls,
  overlapsRect,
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
  const proceduralRules = useIasosStore((s) => s.proceduralRules);
  const textureParams = useIasosStore((s) => s.textureParams);
  const geoParams = useIasosStore((s) => s.geoParams);
  const procGeometry = useIasosStore((s) => s.procGeometry);
  const giEnabled = useIasosStore((s) => s.giEnabled);
  const giIntensity = useIasosStore((s) => s.giIntensity);
  const normalParams = useIasosStore((s) => s.normalParams);
  const noiseParams = useIasosStore((s) => s.noiseParams);
  const selectFeature = useIasosStore((s) => s.selectFeature);
  const setPerfStats = useIasosStore((s) => s.setPerfStats);
  const { gl } = useThree();

  useEffect(() => {
    giEnabledUniform.value = giEnabled ? 1.0 : 0.0;
    giIntensityUniform.value = giIntensity;
  }, [giEnabled, giIntensity]);

  // Sync shared multilayer procedural shader uniforms without rebuilding shaders per frame
  useEffect(() => {
    const p = normalizeTextureParams(textureParams);
    enhPatternScale.value = p.patternScale;
    enhPatternVariation.value = p.variation;
    enhContrast.value = p.contrast;
    enhSurfaceDetail.value = p.surfaceDetail;
    enhWeathering.value = p.weathering;
  }, [
    textureParams.patternScale,
    textureParams.variation,
    textureParams.contrast,
    textureParams.surfaceDetail,
    textureParams.weathering,
  ]);

  // Sync all 7 live 3-scale layered procedural noise uniforms without rebuilding shaders
  useEffect(() => {
    enhNoiseSeed.value = noiseParams.seed;
    enhNoiseFreq.value = noiseParams.frequency;
    enhNoiseAmp.value = noiseParams.amplitude;
    enhNoiseOctaves.value = noiseParams.octaves;
    enhNoisePersist.value = noiseParams.persistence;
    enhNoiseWarp.value = noiseParams.domainWarp;
    enhNoiseVar.value = noiseParams.variationIntensity;
  }, [
    noiseParams.seed,
    noiseParams.frequency,
    noiseParams.amplitude,
    noiseParams.octaves,
    noiseParams.persistence,
    noiseParams.domainWarp,
    noiseParams.variationIntensity,
  ]);

  const kit = useMemo(
    () =>
      createMaterialKit(
        normalizeTextureParams(textureParams),
        qualityPreset
      ),
    [
      textureParams.patternScale,
      textureParams.patternDensity,
      textureParams.contrast,
      textureParams.variation,
      textureParams.surfaceDetail,
      textureParams.weathering,
      textureParams.seed,
      qualityPreset,
    ]
  );
  useEffect(() => () => kit.dispose(), [kit]);

  // Sync live normal-mapping intensity, detail scale, and RNM blend without rebuilding shaders
  useEffect(() => {
    enhNormalIntensity.value = normalParams.normalIntensity;
    enhDetailScale.value = normalParams.detailScale;
    enhDetailBlend.value = normalParams.detailBlend;
    kit.setNormalIntensity(normalParams.normalIntensity);
  }, [kit, normalParams.normalIntensity, normalParams.detailScale, normalParams.detailBlend]);

  const triplanarMat = useTriplanarTerrainMaterial(qualityPreset);
  const houseKit1 = useMemo(() => createGenericRomanHouseKit(1), []);
  const houseKit2 = useMemo(() => createGenericRomanHouseKit(2), []);
  const terraceBaseGeo = useMemo(() => createBeveledBoxGeometry(1, 1, 1, 0.035, 1), []);
  const displacedBoulderGeo = useMemo(() => createDisplacedBoulderGeometry(77), []);
  const grassTuftGeo = useMemo(() => createCrossGrassTuftGeometry(), []);
  const maquisGeo = useMemo(() => createMaquisBushGeometry(303), []);
  const fractalOlive = useMemo(() => createFractalOliveTreeGeometries(101), []);
  const fractalCypress = useMemo(() => createFractalCypressGeometry(202), []);

  useEffect(() => {
    return () => {
      houseKit1.dispose();
      houseKit2.dispose();
      terraceBaseGeo.dispose();
      displacedBoulderGeo.dispose();
      grassTuftGeo.dispose();
      maquisGeo.dispose();
      fractalOlive.trunkGeo.dispose();
      fractalOlive.canopyGeo.dispose();
      fractalCypress.trunkGeo.dispose();
      fractalCypress.canopyGeo.dispose();
    };
  }, [houseKit1, houseKit2, terraceBaseGeo, displacedBoulderGeo, grassTuftGeo, maquisGeo, fractalOlive, fractalCypress]);

  const nearTerrainGeo = useMemo(() => buildPeninsulaTerrainGeometry(224, 264), []);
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

  // Generic, unattested courtyard houses (confidence D): rebuilt only when proceduralRules change
  const houses = useMemo(() => getSeededHousePlacements(proceduralRules), [proceduralRules]);
  const oneStoreyHouses = useMemo(() => houses.filter((h) => !h.twoStorey), [houses]);
  const twoStoreyHouses = useMemo(() => houses.filter((h) => h.twoStorey), [houses]);

  const terraceBaseRef = useInstancedLayout(houses.length, (d, i) => {
    const h = houses[i];
    const bottom = h.minCornerY - 2.2;
    const top = h.maxCornerY + 0.35;
    const height = Math.max(1.2, top - bottom);
    d.position.set(h.x, (bottom + top) * 0.5, h.z);
    d.rotation.set(0, h.rotationY, 0);
    d.scale.set(h.sizeX + 0.85, height, h.sizeZ + 0.85);
  });

  // #31 Fractal olive groves & cypress spires grouped into frustum-culled spatial tiles
  const allTrees = useMemo(() => getSeededTreePlacements(proceduralRules), [proceduralRules]);
  const olivesAll = useMemo(() => allTrees.filter((t) => t.kind === 'olive'), [allTrees]);
  const cypressesAll = useMemo(() => allTrees.filter((t) => t.kind === 'cypress'), [allTrees]);
  const olives = useMemo(
    () => (qualityPreset === 'low' ? olivesAll.slice(0, Math.floor(olivesAll.length * 0.45)) : olivesAll),
    [olivesAll, qualityPreset]
  );
  const cypresses = useMemo(
    () => (qualityPreset === 'low' ? cypressesAll.slice(0, Math.floor(cypressesAll.length * 0.45)) : cypressesAll),
    [cypressesAll, qualityPreset]
  );

  // Ground clutter: weathered displaced triplanar limestone boulders & low scrub bushes
  const allClutter = useMemo(() => getSeededGroundClutter(proceduralRules), [proceduralRules]);
  const boulders = useMemo(() => allClutter.filter((c) => c.kind === 'boulder'), [allClutter]);
  const scrubsAll = useMemo(() => allClutter.filter((c) => c.kind === 'scrub'), [allClutter]);
  const boulderCount = qualityPreset === 'low' ? Math.floor(boulders.length * 0.4) : boulders.length;
  const scrubs = useMemo(
    () => (qualityPreset === 'low' ? scrubsAll.slice(0, Math.floor(scrubsAll.length * 0.4)) : scrubsAll),
    [scrubsAll, qualityPreset]
  );

  const boulderRef = useInstancedLayout(boulderCount, (d, i) => {
    const c = boulders[i];
    d.position.set(c.x, c.y + c.scaleY * 0.25, c.z);
    d.rotation.set(c.rotY * 0.2, c.rotY, 0);
    d.scale.set(c.scaleX, c.scaleY, c.scaleZ);
  });

  // Instanced Mediterranean dry-grass & phrygana tufts (rebuilt only when proceduralRules change)
  const grassTuftsAll = useMemo(() => {
    const rand = createSeededRandom(proceduralRules.seed + 2544);
    const maxGrass = Math.max(180, Math.round(1400 * proceduralRules.vegetationDensity));
    const attempts = Math.round(2400 * Math.max(1, proceduralRules.vegetationDensity));
    const out: Array<{ x: number; y: number; z: number; s: number; rot: number }> = [];
    for (let i = 0; i < attempts; i++) {
      const x = -280 + rand() * 680;
      const z = -220 + rand() * 880;
      const y = sampleTerrainHeight(x, z);
      if (y < SEA_LEVEL_Y + 1.2 || y > 52) continue;
      if (EXCLUSION_ZONES.some((ex) => overlapsRect(x - 1.5, x + 1.5, z - 1.5, z + 1.5, ex))) continue;
      if (minDistanceToCityWalls(x, z) < 3.0) continue;
      out.push({ x, y, z, s: 0.9 + rand() * 1.15, rot: rand() * Math.PI * 2 });
      if (out.length >= maxGrass) break;
    }
    return out;
  }, [proceduralRules]);
  const grassTufts = useMemo(() => {
    const cap = qualityPreset === 'low' ? 120 : qualityPreset === 'balanced' ? 320 : 600;
    return grassTuftsAll.slice(0, cap);
  }, [grassTuftsAll, qualityPreset]);

  const perfAccumRef = useRef({ frames: 0, time: 0 });
  // Post-processing renders several passes per frame; accumulate render info across them
  // so the HUD reports real draw calls / triangles instead of just the final composite pass.
  useEffect(() => {
    gl.info.autoReset = false;
    return () => {
      gl.info.autoReset = true;
    };
  }, [gl]);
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
        drawCalls: Math.round(gl.info.render.calls / acc.frames),
        triangles: Math.round(gl.info.render.triangles / acc.frames),
      });
      gl.info.reset();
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
        <gridHelper args={[160, 16, '#38bdf8', '#94a3b8']} position={[18, 4.54, -26]} />
      )}

      {/* Map-registered 28.9° CW Civic Core (Agora, North Propylon, Tripartite Building, Bouleuterion & elongated South Agora) */}
      <group
        name="civic-core-rotated"
        position={[CIVIC_PIVOT_X, 0, CIVIC_PIVOT_Z]}
        rotation={[0, CIVIC_ROT_Y, 0]}
      >
        <group position={[-CIVIC_PIVOT_X, 0, -CIVIC_PIVOT_Z]}>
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
            qualityPreset={qualityPreset}
            lightingPreset={lightingPreset}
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
        </group>
      </group>
      <TheatreComplex
        kit={kit}
        isRoman={isRoman}
        isStrict={isStrict}
        evidenceOverlay={evidenceOverlay}
        colorSeed={textureParams.seed}
        onSelect={() => selectFromChild('theatre')}
      />
      <MosaicsHouseComplex
        kit={kit}
        isRoman={isRoman}
        isStrict={isStrict}
        evidenceOverlay={evidenceOverlay}
        qualityPreset={qualityPreset}
        lightingPreset={lightingPreset}
        onSelect={() => selectFromChild('mosaics-house')}
      />
      <FortificationsAndHarbours
        kit={kit}
        isRoman={isRoman}
        isStrict={isStrict}
        evidenceOverlay={evidenceOverlay}
        qualityPreset={qualityPreset}
        lightingPreset={lightingPreset}
        onSelectFeature={selectFromChild}
      />

      {/* Generic unattested courtyard houses (confidence D, hidden in Strict Evidence mode) */}
      {showD && (
        <group name="feature-housing-terraces" onClick={clickFeature('housing-se')}>
          {procGeometry ? (
            <ProceduralHouses
              kit={kit}
              overlay={evidenceOverlay}
              houses={houses}
              seed={proceduralRules.seed}
              geo={geoParams}
            />
          ) : (
            <>
              <instancedMesh ref={terraceBaseRef} args={[terraceBaseGeo, undefined, houses.length]} castShadow receiveShadow material={mat(kit.limestoneDark, 'D')} />
              <HouseInstances houses={oneStoreyHouses} geo={houseKit1} kit={kit} mat={mat} noiseSeed={proceduralRules.seed} />
              <HouseInstances houses={twoStoreyHouses} geo={houseKit2} kit={kit} mat={mat} noiseSeed={proceduralRules.seed} />
            </>
          )}
        </group>
      )}

      {showD && (
        <>
          <group
            name="feature-zeus-precinct"
            position={[276, sampleTerrainHeight(276, 18), 18]}
            onClick={clickFeature('zeus-precinct')}
          >
            <mesh position={[0, 0.45, 0]} receiveShadow material={mat(kit.limestoneDark, 'C')}>
              <BeveledBox args={[18.5, 0.9, 13.0]} />
            </mesh>
            {[-4.2, 4.2].map((nx, ni) => (
              <group key={`zeus-nk-${ni}`} position={[nx, 0.9, 0]}>
                <mesh position={[0, 1.5, 0.4]} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')}>
                  <BeveledBox args={[4.83, 3.0, 5.6]} />
                </mesh>
                <mesh position={[-1.95, 1.5, -2.95]} castShadow material={mat(kit.limestoneWall, 'C')}>
                  <BeveledBox args={[0.9, 3.0, 1.2]} />
                </mesh>
                <mesh position={[1.95, 1.5, -2.95]} castShadow material={mat(kit.limestoneWall, 'C')}>
                  <BeveledBox args={[0.9, 3.0, 1.2]} />
                </mesh>
                <mesh position={[0, 3.12, -0.1]} castShadow material={mat(kit.limestoneTrim, 'D')}>
                  <BeveledBox args={[5.1, 0.24, 7.05]} />
                </mesh>
              </group>
            ))}
          </group>
          <mesh position={[165, sampleTerrainHeight(165, 576) + 0.8, 576]} onClick={clickFeature('demeter-kore')} material={mat(kit.limestoneWall, 'D')}>
            <BeveledBox args={[16, 1.8, 14]} />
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

      {/* #29/#31 Spatially tiled, frustum-culled fractal trees & foliage + displaced triplanar boulders */}
      <group name="foliage-instanced">
        <TiledVegetation
          olives={olives}
          cypresses={cypresses}
          scrubs={scrubs}
          grassTufts={grassTufts}
          fractalOlive={fractalOlive}
          fractalCypress={fractalCypress}
          maquisGeo={maquisGeo}
          grassTuftGeo={grassTuftGeo}
          kit={kit}
          qualityPreset={qualityPreset}
          noiseSeed={proceduralRules.seed}
        />
        {procGeometry ? (
          <ProceduralRocks
            kit={kit}
            boulders={boulders.slice(0, boulderCount)}
            seed={proceduralRules.seed}
            geo={geoParams}
            castShadow={qualityPreset === 'high'}
          />
        ) : (
          <instancedMesh ref={boulderRef} args={[displacedBoulderGeo, undefined, boulderCount]} castShadow={qualityPreset === 'high'} receiveShadow material={kit.boulderRock} />
        )}
      </group>
    </group>
  );
}
