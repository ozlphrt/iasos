import { useEffect, useMemo, useRef, useState } from 'react';
import { buildRockLedges } from './rockLedges.ts';
import {
  buildKitCacheKey,
  getPrebuiltKit,
  getPrebuiltPropGeometries,
  getPrebuiltTerrainAssets,
  isPrebuiltKitInstance,
} from './startupPreloader.ts';
import { GroundScatter } from './GroundScatter.tsx';
import { roughenGround, terrainSurface } from './groundDetail.ts';
import { PlayerController } from '../navigation/PlayerController.tsx';
import { CameraRig } from '../navigation/CameraRig.tsx';
import { architecturalSolids, CameraClearance, landscapeColliders } from '../navigation/cameraClearance.ts';
import { buildSceneColliders, type StaticCollider } from '../navigation/collisionEngine.ts';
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
import { useDistantTerrainMaterial, useTriplanarTerrainMaterial } from './TerrainSurface.tsx';
import { HouseInstances } from './HouseInstances.tsx';
import { ProceduralHouses, ProceduralRocks } from './ProceduralGeometry.tsx';
import { TiledVegetation } from './TiledVegetation.tsx';
import { SmallFeatureCuller } from './SmallFeatureCuller.tsx';
import { SceneLighting, markShadowMapDirty } from './SceneLighting.tsx';
import { AtmosphericEffects } from './AtmosphericEffects.tsx';
import { AtmosphericParticles } from './AtmosphericParticles.tsx';
import { ActiveLandmarkSign3D } from './ActiveLandmarkSign3D.tsx';
import { FirelightManager } from './FirelightManager.tsx';
import { BatchedCivicBraziers } from './BatchedCivicBraziers.tsx';
import { BATCHED_CIVIC_BRAZIERS } from './brazierRegistry.ts';
import { HistoricalLightingFixtures } from './HistoricalLightingFixtures.tsx';
import {
  buildHistoricalLightingFixtures,
  fixturesToFirelightEmitters,
} from './lightingFixtureRegistry.ts';
import { LabelDecalMockupPreview } from './LabelDecalMockupPreview.tsx';
import { DroneSplineEditor3D } from './DroneSplineEditor3D.tsx';
import { AgoraComplex } from './AgoraComplex.tsx';
import { BakdakhinTombComplex } from './BakdakhinTombComplex.tsx';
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
  minDistanceToCityWalls,
  minDistanceToRoutes,
  PENINSULA_WALL_SEGMENTS,
  signedDistanceToMonuments,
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
  onFirstFrameReady?: () => void;
  onShaderProgress?: (percent: number, detail?: string) => void;
}

export function IasosWorld({ onSunMeshReady, onFirstFrameReady, onShaderProgress }: IasosWorldProps) {
  const historicalLayer = useIasosStore((s) => s.historicalLayer);
  const evidenceOverlay = useIasosStore((s) => s.evidenceOverlay);
  const qualityPreset = useIasosStore((s) => s.qualityPreset);
  const lightingPreset = useIasosStore((s) => s.lightingPreset);
  const shorelineMode = useIasosStore((s) => s.shorelineMode);
  const showDevOverlay = useIasosStore((s) => s.showDevOverlay);
  const showVegetation = useIasosStore((s) => s.showVegetation);
  const showTerrainRocks = useIasosStore((s) => s.showTerrainRocks);
  const reducedMotion = useIasosStore((s) => s.settings.reducedMotion);
  const worldReady = useIasosStore((s) => s.worldReady);
  const proceduralRules = useIasosStore((s) => s.proceduralRules);
  const textureParams = useIasosStore((s) => s.textureParams);
  const geoParams = useIasosStore((s) => s.geoParams);
  const procGeometry = useIasosStore((s) => s.procGeometry);
  const giEnabled = useIasosStore((s) => s.giEnabled);
  const giIntensity = useIasosStore((s) => s.giIntensity);
  const normalParams = useIasosStore((s) => s.normalParams);
  const noiseParams = useIasosStore((s) => s.noiseParams);
  const setPerfStats = useIasosStore((s) => s.setPerfStats);
  const { gl, scene, camera } = useThree();
  const ptrRef = useRef({ downX: 0, downY: 0, upX: 0, upY: 0, dragDist: 0 });

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      ptrRef.current.downX = e.clientX;
      ptrRef.current.downY = e.clientY;
      ptrRef.current.dragDist = 0;
    };
    const onUp = (e: PointerEvent) => {
      ptrRef.current.upX = e.clientX;
      ptrRef.current.upY = e.clientY;
      ptrRef.current.dragDist = Math.hypot(
        e.clientX - ptrRef.current.downX,
        e.clientY - ptrRef.current.downY
      );
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('pointerup', onUp, true);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('pointerup', onUp, true);
    };
  }, []);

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

  const kit = useMemo(() => {
    const norm = normalizeTextureParams(textureParams);
    const key = buildKitCacheKey(qualityPreset, norm);
    return getPrebuiltKit(key) ?? createMaterialKit(norm, qualityPreset);
  }, [
    textureParams.patternScale,
    textureParams.patternDensity,
    textureParams.contrast,
    textureParams.variation,
    textureParams.surfaceDetail,
    textureParams.weathering,
    textureParams.seed,
    qualityPreset,
  ]);
  useEffect(() => () => {
    if (!isPrebuiltKitInstance(kit)) kit.dispose();
  }, [kit]);

  // Sync live normal-mapping intensity, detail scale, and RNM blend without rebuilding shaders
  useEffect(() => {
    enhNormalIntensity.value = normalParams.normalIntensity;
    enhDetailScale.value = normalParams.detailScale;
    enhDetailBlend.value = normalParams.detailBlend;
    kit.setNormalIntensity(normalParams.normalIntensity);
  }, [kit, normalParams.normalIntensity, normalParams.detailScale, normalParams.detailBlend]);

  useEffect(() => {
    markShadowMapDirty();
  }, [showVegetation, showTerrainRocks]);

  const triplanarMat = useTriplanarTerrainMaterial(qualityPreset, showVegetation);
  const distantTerrainMat = useDistantTerrainMaterial(qualityPreset, showVegetation);
  const prebuiltProps = useMemo(() => getPrebuiltPropGeometries(), []);
  const houseKit1 = useMemo(() => prebuiltProps?.houseKit1 ?? createGenericRomanHouseKit(1), [prebuiltProps]);
  const houseKit2 = useMemo(() => prebuiltProps?.houseKit2 ?? createGenericRomanHouseKit(2), [prebuiltProps]);
  const terraceBaseGeo = useMemo(() => prebuiltProps?.terraceBaseGeo ?? createBeveledBoxGeometry(1, 1, 1, 0.035, 1), [prebuiltProps]);
  const displacedBoulderGeo = useMemo(() => prebuiltProps?.displacedBoulderGeo ?? createDisplacedBoulderGeometry(77), [prebuiltProps]);
  const grassTuftGeo = useMemo(() => prebuiltProps?.grassTuftGeo ?? createCrossGrassTuftGeometry(), [prebuiltProps]);
  const maquisGeo = useMemo(() => prebuiltProps?.maquisGeo ?? createMaquisBushGeometry(303), [prebuiltProps]);
  const fractalOlive = useMemo(() => prebuiltProps?.fractalOlive ?? createFractalOliveTreeGeometries(101), [prebuiltProps]);
  const fractalCypress = useMemo(() => prebuiltProps?.fractalCypress ?? createFractalCypressGeometry(202), [prebuiltProps]);

  useEffect(() => {
    if (prebuiltProps) return;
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
  }, [prebuiltProps, houseKit1, houseKit2, terraceBaseGeo, displacedBoulderGeo, grassTuftGeo, maquisGeo, fractalOlive, fractalCypress]);

  const prebuiltTerrain = useMemo(() => getPrebuiltTerrainAssets(), []);
  const nearTerrainGeo = useMemo(() => {
    if (prebuiltTerrain) return prebuiltTerrain.nearTerrainGeo;
    const terrain = buildPeninsulaTerrainGeometry(224, 264);
    roughenGround(terrain);
    return terrain;
  }, [prebuiltTerrain]);
  const surface = useMemo(
    () => prebuiltTerrain?.surface ?? terrainSurface(nearTerrainGeo, 224, 264),
    [prebuiltTerrain, nearTerrainGeo]
  );
  const ledges = useMemo(
    () => prebuiltTerrain?.ledges ?? buildRockLedges(nearTerrainGeo),
    [prebuiltTerrain, nearTerrainGeo]
  );
  const distantTerrainGeo = useMemo(
    () => prebuiltTerrain?.distantTerrainGeo ?? buildDistantTerrainGeometry(),
    [prebuiltTerrain]
  );
  useEffect(() => {
    if (prebuiltTerrain) return;
    return () => {
      nearTerrainGeo.dispose();
      ledges.geometry.dispose();
      distantTerrainGeo.dispose();
    };
  }, [prebuiltTerrain, nearTerrainGeo, distantTerrainGeo, ledges]);

  const mat = (normal: THREE.Material, conf: Confidence) =>
    evidenceOverlay === 'confidence' ? pickConfidenceMaterial(kit, conf) : normal;

  const isRoman = historicalLayer === 'roman_150ce';
  const isStrict = evidenceOverlay === 'strict';
  const showD = !isStrict && isRoman;
  const activeBatchedBraziers = useMemo(
    () => (isStrict ? BATCHED_CIVIC_BRAZIERS.filter((b) => !b.isConjectural) : BATCHED_CIVIC_BRAZIERS),
    [isStrict]
  );

  const handleBuildingTap = (id: string, delta?: number) => {
    const st = useIasosStore.getState();
    if (st.pointerLocked) return;
    if (typeof delta === 'number' && delta > 5) return;
    if (ptrRef.current.dragDist > 6) return;
    if (st.selectedFeatureId !== null) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - st.lastDismissedUiAt < 280 && (!st.lastDismissedTooltipId || st.lastDismissedTooltipId === id)) {
      return;
    }
    st.showFeatureTooltip(id, ptrRef.current.upX, ptrRef.current.upY);
  };

  const clickFeature = (id: string) => (e: { stopPropagation: () => void; delta?: number }) => {
    e.stopPropagation();
    handleBuildingTap(id, e.delta);
  };

  const selectFromChild = (id: string) => {
    handleBuildingTap(id);
  };

  // Generic, unattested courtyard houses (confidence D): rebuilt only when proceduralRules change
  const houses = useMemo(() => getSeededHousePlacements(proceduralRules), [proceduralRules]);
  const historicalFixtures = useMemo(() => buildHistoricalLightingFixtures(houses), [houses]);
  const extraFirelightEmitters = useMemo(
    () => fixturesToFirelightEmitters(historicalFixtures),
    [historicalFixtures]
  );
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

  const [structures, setStructures] = useState<StaticCollider[]>([]);
  const [precompileDone, setPrecompileDone] = useState(false);
  useEffect(() => {
    if (!worldReady || !worldRootRef.current) return;
    const timer = window.setTimeout(() => {
      if (worldRootRef.current) {
        setStructures(architecturalSolids(worldRootRef.current));
      }
    }, 120);
    return () => window.clearTimeout(timer);
  }, [worldReady, historicalLayer, isStrict, procGeometry]);
  const colliders = useMemo(() => [
    ...buildSceneColliders(historicalLayer), ...ledges.colliders,
    ...landscapeColliders(showVegetation ? [...olives, ...cypresses] : [], showD ? houses : [], showD),
    ...structures,
  ],[historicalLayer,ledges,olives,cypresses,houses,showD,structures,showVegetation]);
  const clearance = useMemo(() => new CameraClearance(surface,colliders),[surface,colliders]);

  // Ground clutter: weathered displaced triplanar limestone boulders & low scrub bushes
  const allClutter = useMemo(() => getSeededGroundClutter(proceduralRules), [proceduralRules]);
  const boulders = useMemo(() => allClutter.filter((c) => c.kind === 'boulder'), [allClutter]);
  const scrubsAll = useMemo(() => allClutter.filter((c) => c.kind === 'scrub'), [allClutter]);
  const boulderCount = qualityPreset === 'low' ? Math.floor(boulders.length * 0.4) : boulders.length;
  const scrubs = useMemo(
    () => (qualityPreset === 'low' ? scrubsAll.slice(0, Math.floor(scrubsAll.length * 0.4)) : scrubsAll),
    [scrubsAll, qualityPreset]
  );

  const boulderRef = useInstancedLayout(showTerrainRocks ? boulderCount : 0, (d, i) => {
    const c = boulders[i];
    d.position.set(c.x, c.y + c.scaleY * 0.25, c.z);
    d.rotation.set(c.rotY * 0.2, c.rotY, 0);
    d.scale.set(c.scaleX, c.scaleY, c.scaleZ);
  });

  // R11: Single InstancedMesh pool (~380 small flattened limestone pebbles, castShadow=false) tucked along exterior wall footings
  const footingPebbles = useMemo(() => {
    const rand = createSeededRandom(proceduralRules.seed + 8821);
    const out: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number }> = [];
    const pushPeb = (x: number, z: number) => {
      if (out.length >= 380) return;
      const y = sampleTerrainHeight(x, z);
      if (y < SEA_LEVEL_Y + 0.65 || y > 56) return;
      if (minDistanceToRoutes(x, z) < 0.65) return;
      const s = 0.14 + rand() * 0.22;
      out.push({ x, y: y + s * 0.10, z, sx: s * (0.9 + rand() * 0.5), sy: s * (0.28 + rand() * 0.22), sz: s * (0.8 + rand() * 0.5), ry: rand() * Math.PI * 2 });
    };
    for (const seg of PENINSULA_WALL_SEGMENTS) {
      const dx = seg.x2 - seg.x1, dz = seg.z2 - seg.z1;
      const len = Math.hypot(dx, dz);
      if (len < 2) continue;
      const nx = -dz / len, nz = dx / len;
      const steps = Math.max(1, Math.floor(len / 8.5));
      for (let i = 0; i <= steps; i++) {
        const t = (i + rand() * 0.5) / steps;
        if (t < 0.04 || t > 0.96) continue;
        const side = rand() < 0.5 ? -1 : 1;
        pushPeb(seg.x1 + dx * t + nx * side * (1.08 + rand() * 0.75), seg.z1 + dz * t + nz * side * (1.08 + rand() * 0.75));
      }
    }
    for (const [x0, x1, z0, z1] of [[-134, -90, -286, -236], [-55, -45, 124, 148], [158, 172, 569, 583], [196, 216, 505, 533]] as Array<[number, number, number, number]>) {
      for (let x = x0; x <= x1; x += 5.5) {
        if (rand() < 0.6) pushPeb(x + (rand() - 0.5) * 1.4, z0 - 0.35 - rand() * 0.75);
        if (rand() < 0.6) pushPeb(x + (rand() - 0.5) * 1.4, z1 + 0.35 + rand() * 0.75);
      }
    }
    for (const h of houses) {
      if (out.length >= 380) break;
      const a = rand() * Math.PI * 2;
      const r = Math.hypot(h.sizeX, h.sizeZ) * 0.48 + 0.42 + rand() * 0.45;
      pushPeb(h.x + Math.cos(a) * r, h.z + Math.sin(a) * r);
    }
    return out;
  }, [proceduralRules.seed, houses]);

  const footingPebbleRef = useInstancedLayout(showTerrainRocks ? footingPebbles.length : 0, (d, i) => {
    const p = footingPebbles[i];
    d.position.set(p.x, p.y, p.z);
    d.rotation.set(0, p.ry, 0);
    d.scale.set(p.sx, p.sy, p.sz);
  });

  // Instanced Mediterranean dry-grass & phrygana tufts (wall/monument/house-base fringe prioritized first)
  const grassTuftsAll = useMemo(() => {
    const rand = createSeededRandom(proceduralRules.seed + 2544);
    const out: Array<{ x: number; y: number; z: number; s: number; rot: number }> = [];
    const pushIfValid = (x: number, z: number, minScale: number, maxScale: number, allowCloseWall = false) => {
      const y = sampleTerrainHeight(x, z);
      if (y < SEA_LEVEL_Y + 0.70 || y > 56) return;
      if (minDistanceToRoutes(x, z) < 0.75) return;
      if (!allowCloseWall && minDistanceToCityWalls(x, z) < 1.05) return;
      out.push({ x, y, z, s: minScale + rand() * (maxScale - minScale), rot: rand() * Math.PI * 2 });
    };

    // 1. Deterministic undisturbed clumps hugging both sides of every city wall segment
    for (const seg of PENINSULA_WALL_SEGMENTS) {
      const dx = seg.x2 - seg.x1;
      const dz = seg.z2 - seg.z1;
      const len = Math.hypot(dx, dz);
      if (len < 1) continue;
      const nx = -dz / len;
      const nz = dx / len;
      const steps = Math.max(2, Math.floor(len / 5.2));
      for (let i = 0; i <= steps; i++) {
        const t = (i + rand() * 0.65 - 0.15) / steps;
        if (t < 0.03 || t > 0.97) continue;
        const bx = seg.x1 + dx * t;
        const bz = seg.z1 + dz * t;
        for (const side of [-1, 1]) {
          if (rand() < 0.28) continue;
          const off = 1.08 + rand() * 1.15;
          pushIfValid(bx + nx * side * off, bz + nz * side * off, 0.72, 1.55, true);
        }
      }
    }

    // 2. Deterministic clumps hugging exterior bases of major monuments (world-space boxes/rings, R11 expanded)
    const monBoxes: Array<[number, number, number, number]> = [
      [-134, -90, -286, -236], // Balik Pazari
      [-84, -72, -315, -281],  // Roman Aqueduct Fragment
      [-55, -45, 124, 148],    // Harbour Warehouse
      [158, 172, 569, 583],    // Demeter & Kore
      [266, 286, 11, 25],      // Zeus Megistos precinct exterior
      [196, 216, 505, 533],    // Villa I exterior
    ];
    for (const [x0, x1, z0, z1] of monBoxes) {
      for (let x = x0; x <= x1; x += 6.0) {
        if (rand() < 0.72) pushIfValid(x + (rand() - 0.5) * 2.0, z0 - 0.45 - rand() * 1.1, 0.68, 1.4, true);
        if (rand() < 0.72) pushIfValid(x + (rand() - 0.5) * 2.0, z1 + 0.45 + rand() * 1.1, 0.68, 1.4, true);
      }
      for (let z = z0; z <= z1; z += 6.0) {
        if (rand() < 0.72) pushIfValid(x0 - 0.45 - rand() * 1.1, z + (rand() - 0.5) * 2.0, 0.68, 1.4, true);
        if (rand() < 0.72) pushIfValid(x1 + 0.45 + rand() * 1.1, z + (rand() - 0.5) * 2.0, 0.68, 1.4, true);
      }
    }

    // 3. Exterior walls of seeded residential terrace houses
    for (let hi = 0; hi < houses.length; hi++) {
      if (rand() < 0.25) continue;
      const h = houses[hi];
      const ang = rand() * Math.PI * 2;
      const r = Math.hypot(h.sizeX, h.sizeZ) * 0.48 + 0.55;
      pushIfValid(h.x + Math.cos(ang) * r, h.z + Math.sin(ang) * r, 0.62, 1.25, true);
    }

    // 4. Open meadow & hillside tufts filling out the remaining budget
    const maxGrass = Math.max(420, Math.round(1800 * proceduralRules.vegetationDensity));
    const attempts = Math.round(2400 * Math.max(1, proceduralRules.vegetationDensity));
    for (let i = 0; i < attempts; i++) {
      const x = -360 + rand() * 820;
      const z = -320 + rand() * 1000;
      const y = sampleTerrainHeight(x, z);
      if (y < SEA_LEVEL_Y + 0.75 || y > 52) continue;
      const monDist = signedDistanceToMonuments(x, z);
      if (monDist < 0.35) continue;
      if (monDist < 14.0) {
        const t = (monDist - 0.35) / (14.0 - 0.35);
        const s = t * t * (3 - 2 * t);
        if (rand() >= 0.42 + 0.58 * s) continue;
      }
      if (minDistanceToCityWalls(x, z) < 1.05) continue;
      if (minDistanceToRoutes(x, z) < 0.8) continue;
      out.push({ x, y, z, s: 0.85 + rand() * 1.15, rot: rand() * Math.PI * 2 });
      if (out.length >= maxGrass) break;
    }
    return out;
  }, [proceduralRules, houses]);
  const grassTufts = useMemo(() => {
    const cap = qualityPreset === 'low' ? 260 : qualityPreset === 'balanced' ? 900 : 1600;
    return grassTuftsAll.slice(0, cap);
  }, [grassTuftsAll, qualityPreset]);

  const perfAccumRef = useRef({ frames: 0, time: 0 });
  const precompiledRef = useRef(false);
  const firstFrameCountRef = useRef(0);
  const firstFrameFiredRef = useRef(false);
  const worldRootRef = useRef<THREE.Group>(null);
  // Hide world on Frame 1 so R3F never triggers synchronous serialized GetProgramiv stalls,
  // then compile unique active shader programs in small sliced KHR_parallel_shader_compile batches
  // so the progress bar ticks cleanly from 54% -> 98% with zero main-thread freeze.
  useEffect(() => {
    let cancelled = false;
    firstFrameFiredRef.current = false;
    firstFrameCountRef.current = 0;
    const waitRaf = () => new Promise<void>((r) => window.requestAnimationFrame(() => r()));

    const run = async () => {
      await waitRaf();
      if (cancelled) return;
      const world = worldRootRef.current;
      if (!world) {
        precompiledRef.current = true;
        setPrecompileDone(true);
        return;
      }

      const origVis = new Map<THREE.Object3D, boolean>();
      world.traverse((obj) => {
        if (obj.name !== 'godrays-sun-emitter') {
          origVis.set(obj, obj.visible);
        }
      });
      const restoreAll = () => {
        origVis.forEach((v, obj) => {
          obj.visible = v;
        });
      };

      const isEffectivelyVisible = (obj: THREE.Object3D, stopAt: THREE.Object3D): boolean => {
        let cur: THREE.Object3D | null = obj;
        while (cur && cur !== stopAt) {
          if (cur.name === 'godrays-sun-emitter' || origVis.get(cur) === false) {
            return false;
          }
          cur = cur.parent;
        }
        return true;
      };

      const seenKeys = new Set<string>();
      const heavyMeshes: THREE.Object3D[] = [];
      const standardMeshes: THREE.Object3D[] = [];

      const collectMesh = (obj: THREE.Object3D, stopAt: THREE.Object3D) => {
        if (!isEffectivelyVisible(obj, stopAt)) return;
        const mesh = obj as THREE.Mesh & { isInstancedMesh?: boolean };
        if (!mesh.isMesh) return;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const hasVertColor = Boolean(mesh.geometry?.attributes?.color);
        const meshFlags = `${mesh.isInstancedMesh ? 'I' : 'M'}|${mesh.castShadow ? 'S' : 'N'}|${mesh.receiveShadow ? 'R' : 'N'}|${hasVertColor ? 'C' : 'N'}`;
        let added = false;
        let isHeavy =
          obj.name === 'terrain-peninsula-glo30' ||
          obj.name === 'peninsula-rock-ledges' ||
          obj.name === 'terrain-distant-glo30' ||
          obj.name === 'sky-dome';
        for (const mat of mats) {
          if (!mat) continue;
          const std = mat as THREE.MeshStandardMaterial;
          const cacheKey =
            typeof mat.customProgramCacheKey === 'function' ? mat.customProgramCacheKey() : '';
          if (
            mat.type === 'ShaderMaterial' ||
            /terrain|triplanar|sea|water|mist|shaft/i.test(cacheKey)
          ) {
            isHeavy = true;
          }
          const sig = `${mat.type}|${cacheKey}|${std.map ? 1 : 0}|${std.normalMap ? 1 : 0}|${std.roughnessMap ? 1 : 0}|${std.bumpMap ? 1 : 0}|${std.aoMap ? 1 : 0}|${std.emissiveMap ? 1 : 0}|${mat.side}|${std.flatShading ? 1 : 0}|${std.fog ? 1 : 0}|${std.vertexColors ? 1 : 0}|${mat.transparent ? 1 : 0}|${mat.alphaTest > 0 ? 1 : 0}|${meshFlags}`;
          if (!seenKeys.has(sig)) {
            seenKeys.add(sig);
            added = true;
          }
        }
        if (added) {
          if (isHeavy) heavyMeshes.push(mesh);
          else standardMeshes.push(mesh);
        }
      };

      // Prioritize heavy custom shaders first so longest compiles (e.g. terrain-peninsula-glo30) start at t=0
      world.traverse((obj) => collectMesh(obj, world));
      scene.traverse((obj) => {
        if (obj === world) return;
        let cur: THREE.Object3D | null = obj.parent;
        while (cur) {
          if (cur === world) return;
          cur = cur.parent;
        }
        collectMesh(obj, scene);
      });
      // Put terrain-peninsula-glo30 at the very front
      heavyMeshes.sort((a, b) => {
        const rank = (o: THREE.Object3D) =>
          o.name === 'terrain-peninsula-glo30' ? 0 : o.name === 'peninsula-rock-ledges' ? 1 : o.name === 'sky-dome' ? 2 : 3;
        return rank(a) - rank(b);
      });
      const uniqueMeshes = [...heavyMeshes, ...standardMeshes];
      const total = uniqueMeshes.length;

      const rendererAny = gl as THREE.WebGLRenderer & {
        compileAsync?: (o: THREE.Object3D, c: THREE.Camera, targetScene?: THREE.Scene) => Promise<void>;
      };

      try {
        // Ensure shadowMap.type matches Three.js r187 runtime value so compileAsync programs are 100% reused on Frame 1
        gl.shadowMap.type = THREE.PCFShadowMap;
        onShaderProgress?.(54, `Compiling GPU shaders (0/${total})...`);
        await waitRaf();

        const WAVE_SIZE = 4;
        const allPromises: Promise<void>[] = [];
        let completed = 0;

        for (let i = 0; i < total; i += WAVE_SIZE) {
          if (cancelled) break;
          const wave = uniqueMeshes.slice(i, i + WAVE_SIZE);
          // Temporarily make world visible ONLY during synchronous compileAsync dispatch so
          // targetScene.traverseVisible gathers all active lights inside <SceneLighting />.
          world.visible = true;
          for (const mesh of wave) {
            const p = (
              typeof rendererAny.compileAsync === 'function'
                ? rendererAny.compileAsync(mesh, camera, scene)
                : Promise.resolve(gl.compile(mesh, camera, scene))
            ).then(
              () => {
                if (cancelled) return;
                completed += 1;
                const pct = Math.round(54 + (completed / Math.max(1, total)) * 43);
                onShaderProgress?.(pct, `Compiling GPU shaders (${completed}/${total})...`);
              },
              () => {
                if (cancelled) return;
                completed += 1;
              }
            );
            allPromises.push(p);
          }
          // Re-hide world immediately before awaiting rAF so R3F never renders half-compiled frames
          world.visible = false;
          await waitRaf();
        }

        await Promise.all(allPromises);
      } catch {
        // Keep startup resilient if a driver rejects compileAsync
      } finally {
        restoreAll();
        if (!cancelled) {
          onShaderProgress?.(98, 'Presenting the opening view...');
          world.visible = true;
          precompiledRef.current = true;
          setPrecompileDone(true);
        }
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [gl, scene, camera, onShaderProgress]);
  useEffect(() => {
    if (!precompileDone || worldReady) return;
    const timer = window.setTimeout(() => {
      if (!firstFrameFiredRef.current) {
        firstFrameFiredRef.current = true;
        onFirstFrameReady?.();
      }
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [precompileDone, worldReady, onFirstFrameReady]);
  // Post-processing renders several passes per frame; accumulate render info across them
  // so the HUD reports real draw calls / triangles instead of just the final composite pass.
  useEffect(() => {
    gl.info.autoReset = false;
    return () => {
      gl.info.autoReset = true;
    };
  }, [gl]);
  // Lightweight QA inspection handle strictly gated on ?qa=1 (zero production overhead when unused)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (new URLSearchParams(window.location.search).get('qa') !== '1') return;
    const win = window as Window & { __IASOS_QA__?: unknown };
    win.__IASOS_QA__ = {
      store: useIasosStore,
      getRendererInfo: () => ({
        calls: gl.info.render.calls,
        triangles: gl.info.render.triangles,
        geometries: gl.info.memory.geometries,
        textures: gl.info.memory.textures,
        programs: gl.info.programs?.length ?? 0,
      }),
      getScene: () => scene,
      getCamera: () => camera,
    };
    return () => {
      delete win.__IASOS_QA__;
    };
  }, [gl, scene, camera]);
  useFrame((_state, delta) => {
    if (!firstFrameFiredRef.current && precompiledRef.current) {
      firstFrameCountRef.current += 1;
      if (firstFrameCountRef.current >= 1) {
        firstFrameFiredRef.current = true;
        onFirstFrameReady?.();
      }
    }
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
    <group name="iasos-world" ref={worldRootRef} visible={precompileDone}>
      <PlayerController colliders={colliders} surface={surface} />
      <CameraRig clearance={clearance} />
      {worldReady && <SmallFeatureCuller root={worldRootRef} />}
      <SceneLighting
        lightingPreset={lightingPreset}
        qualityPreset={qualityPreset}
        onSunMeshReady={onSunMeshReady}
      />
      <FirelightManager
        lightingPreset={lightingPreset}
        qualityPreset={qualityPreset}
        isRoman={isRoman}
        isStrict={isStrict}
        extraEmitters={extraFirelightEmitters}
      />
      {isRoman && (
        <BatchedCivicBraziers
          key={activeBatchedBraziers.length}
          braziers={activeBatchedBraziers}
          kit={kit}
        />
      )}
      <HistoricalLightingFixtures
        fixtures={historicalFixtures}
        kit={kit}
        lightingPreset={lightingPreset}
        isRoman={isRoman}
        isStrict={isStrict}
      />

      <AtmosphericEffects lightingPreset={lightingPreset} qualityPreset={qualityPreset} />
      <AtmosphericParticles qualityPreset={qualityPreset} reducedMotion={reducedMotion} />
      <ActiveLandmarkSign3D />
      <LabelDecalMockupPreview />
      <DroneSplineEditor3D colliders={colliders} surface={surface} />

      <mesh
        geometry={nearTerrainGeo}
        receiveShadow
        material={triplanarMat}
        onClick={clickFeature('acropolis-ridge')}
        name="terrain-peninsula-glo30"
        renderOrder={50}
      />
      <mesh geometry={distantTerrainGeo} receiveShadow material={distantTerrainMat} name="terrain-distant-glo30" renderOrder={50} />
      <mesh geometry={ledges.geometry} material={kit.ledgeRock} name="peninsula-rock-ledges" receiveShadow castShadow renderOrder={50} />

      <AegeanSea
        qualityPreset={qualityPreset}
        lightingPreset={lightingPreset}
        shorelineMode={shorelineMode}
      />

      <CityPathways kit={kit} />

      {showDevOverlay && (
        <gridHelper name="dev-grid-overlay" args={[160, 16, '#38bdf8', '#94a3b8']} position={[18, 4.54, -26]} />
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
      <BakdakhinTombComplex
        kit={kit}
        isRoman={isRoman}
        isStrict={isStrict}
        evidenceOverlay={evidenceOverlay}
        qualityPreset={qualityPreset}
        seed={proceduralRules.seed}
        onSelect={() => selectFromChild('baldachin-tomb')}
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
              qualityPreset={qualityPreset}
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
                {/* R4: Segmented dressed stone roof/cap blocks replacing monolithic woodgrain slab */}
                {[-1.7, 0, 1.7].map((bx, bi) => (
                  <mesh key={`zeus-cap-${ni}-${bi}`} position={[bx, 3.12, -0.1]} castShadow receiveShadow material={mat(kit.dressedPaleStone, 'D')}>
                    <BeveledBox args={[1.66, 0.24, 7.05]} bevel={0.04} />
                  </mesh>
                ))}
              </group>
            ))}
          </group>
          {(() => {
            const cx = 165;
            const cz = 576;
            let minH = Infinity;
            let maxH = -Infinity;
            for (const dx of [-9.5, 0, 9.5]) {
              for (const dz of [-8.0, 0, 8.0]) {
                const h = sampleTerrainHeight(cx + dx, cz + dz);
                if (h < minH) minH = h;
                if (h > maxH) maxH = h;
              }
            }
            const groupY = maxH - 0.15;
            const plinthTopLocal = 0.56;
            const plinthBottomWorld = minH - 1.8;
            const plinthH = Math.max(1.8, groupY + plinthTopLocal - plinthBottomWorld);
            return (
              <group
                name="feature-demeter-kore"
                position={[cx, groupY, cz]}
                onClick={clickFeature('demeter-kore')}
              >
                {/* Grounded stepped weathered limestone retaining plinth (sits deep below minH, top clears maxH!) */}
                <mesh position={[0, plinthTopLocal - plinthH * 0.5, 0]} castShadow receiveShadow material={mat(kit.limestoneWall, 'D')}>
                  <BeveledBox args={[18.0, plinthH, 15.0]} bevel={0.14} />
                </mesh>
                <mesh position={[0, 0.56, 0]} receiveShadow material={mat(kit.quayStone, 'D')}>
                  <BeveledBox args={[16.8, 0.16, 13.8]} bevel={0.08} />
                </mesh>
                {/* Low perimeter temenos enclosure walls (open 3.2 m south entrance toward sea) */}
                <mesh position={[0, 1.32, -6.58]} castShadow receiveShadow material={mat(kit.limestoneWall, 'D')}>
                  <BeveledBox args={[16.8, 1.45, 0.65]} bevel={0.08} />
                </mesh>
                <mesh position={[-8.08, 1.26, 0]} castShadow receiveShadow material={mat(kit.limestoneWall, 'D')}>
                  <BeveledBox args={[0.65, 1.35, 12.6]} bevel={0.08} />
                </mesh>
                <mesh position={[8.08, 1.26, 0]} castShadow receiveShadow material={mat(kit.limestoneWall, 'D')}>
                  <BeveledBox args={[0.65, 1.35, 12.6]} bevel={0.08} />
                </mesh>
                <mesh position={[-5.0, 1.22, 6.58]} castShadow receiveShadow material={mat(kit.limestoneWall, 'D')}>
                  <BeveledBox args={[6.8, 1.25, 0.65]} bevel={0.08} />
                </mesh>
                <mesh position={[5.0, 1.22, 6.58]} castShadow receiveShadow material={mat(kit.limestoneWall, 'D')}>
                  <BeveledBox args={[6.8, 1.25, 0.65]} bevel={0.08} />
                </mesh>
                {/* Conservative open-front votive naiskos / shrine (5.4 × 2.8 × 4.6 m) */}
                <group position={[0, 0.64, -2.5]}>
                  <mesh position={[0, 1.4, -1.9]} castShadow receiveShadow material={mat(kit.limestoneWall, 'D')}>
                    <BeveledBox args={[5.4, 2.8, 0.55]} bevel={0.08} />
                  </mesh>
                  <mesh position={[-2.42, 1.4, 0.1]} castShadow receiveShadow material={mat(kit.limestoneWall, 'D')}>
                    <BeveledBox args={[0.55, 2.8, 3.8]} bevel={0.08} />
                  </mesh>
                  <mesh position={[2.42, 1.4, 0.1]} castShadow receiveShadow material={mat(kit.limestoneWall, 'D')}>
                    <BeveledBox args={[0.55, 2.8, 3.8]} bevel={0.08} />
                  </mesh>
                  {/* R4: Segmented dressed stone roof/cap blocks */}
                  {[-1.92, 0, 1.92].map((bx, bi) => (
                    <mesh key={`dem-cap-${bi}`} position={[bx, 2.94, 0.1]} castShadow receiveShadow material={mat(kit.dressedPaleStone, 'D')}>
                      <BeveledBox args={[1.88, 0.30, 4.9]} bevel={0.05} />
                    </mesh>
                  ))}
                </group>
                {/* Exterior carved limestone votive altar */}
                <group position={[0, 0.64, 2.4]}>
                  <mesh position={[0, 0.14, 0]} receiveShadow material={mat(kit.limestoneDark, 'D')}>
                    <BeveledBox args={[2.1, 0.28, 1.55]} bevel={0.07} />
                  </mesh>
                  <mesh position={[0, 0.68, 0]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'D')}>
                    <BeveledBox args={[1.65, 0.80, 1.15]} bevel={0.08} />
                  </mesh>
                </group>
              </group>
            );
          })()}
        </>
      )}

      {!isRoman && (
        <group name="feature-phase-late" onClick={clickFeature('phase-late')}>
          {/* Measured Byzantine East Mole Tower (OSM way 361079721; E11 pp. 162-163, Figs. 11-16) */}
          <group name="byzantine-harbour-tower-measured" position={[29.7, 0, 579.3]}>
            {/* Rectangular two-storey core: 10.5 m (E-W) x 6.6 m surviving height x 9.5 m (N-S) */}
            <mesh position={[0, 3.3, 0]} material={kit.evidenceWire}>
              <boxGeometry args={[10.5, 6.6, 9.5]} />
            </mesh>
            {/* 4 north-face buttresses (0.75 m projection, 4.60 m high) */}
            {[-3.7, -1.23, 1.23, 3.7].map((bx, i) => (
              <mesh key={`bt-n-${i}`} position={[bx, 2.3, -5.125]} material={kit.evidenceWire}>
                <boxGeometry args={[0.82, 4.6, 0.75]} />
              </mesh>
            ))}
            {/* 3 west-face buttresses (0.75 m projection, 4.60 m high) */}
            {[-2.4, 0, 2.4].map((bz, i) => (
              <mesh key={`bt-w-${i}`} position={[-5.625, 2.3, bz]} material={kit.evidenceWire}>
                <boxGeometry args={[0.75, 4.6, 0.82]} />
              </mesh>
            ))}
            {/* 5 square bridge piers P1-P5 (1.0 x 1.0 m) east toward shore (E11 p. 162) */}
            {[6.5, 13.1, 14.4, 18.3, 22.2].map((px, i) => (
              <mesh key={`bt-pier-${i}`} position={[px, 1.15, 0]} material={kit.evidenceWire}>
                <boxGeometry args={[1.0, 2.3, 1.0]} />
              </mesh>
            ))}
          </group>
          <mesh position={[113, 55, 291]} material={kit.evidenceWire}><boxGeometry args={[42, 9, 52]} /></mesh>
          <mesh position={[-72, 6.2, -261]} material={kit.evidenceWire}><boxGeometry args={[28, 7, 15]} /></mesh>
        </group>
      )}

      {/* #29/#31 Spatially tiled, frustum-culled fractal trees & foliage + displaced triplanar boulders */}
      <group name="foliage-instanced">
        {(showVegetation || showTerrainRocks) && (
          <GroundScatter
            surface={surface}
            seed={proceduralRules.seed}
            kit={kit}
            scrub={maquisGeo}
            showVegetation={showVegetation}
            showTerrainRocks={showTerrainRocks}
            density={proceduralRules.vegetationDensity * (qualityPreset === 'low' ? 0.42 : 1)}
            rockDensity={proceduralRules.rockDensity * (qualityPreset === 'low' ? 0.42 : 1)}
          />
        )}
        {showVegetation && (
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
        )}
        {showTerrainRocks && footingPebbles.length > 0 && (
          <instancedMesh
            ref={footingPebbleRef}
            args={[displacedBoulderGeo, kit.boulderRock, footingPebbles.length]}
            receiveShadow
          />
        )}
        {showTerrainRocks && (
          procGeometry ? (
            <ProceduralRocks
              kit={kit}
              boulders={boulders.slice(0, boulderCount)}
              seed={proceduralRules.seed}
              geo={geoParams}
              castShadow={qualityPreset === 'high'}
              qualityPreset={qualityPreset}
            />
          ) : (
            <instancedMesh ref={boulderRef} args={[displacedBoulderGeo, undefined, boulderCount]} castShadow={qualityPreset === 'high'} receiveShadow material={kit.boulderRock} />
          )
        )}
      </group>
    </group>
  );
}
