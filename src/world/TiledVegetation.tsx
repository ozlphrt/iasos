import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { ClutterPlacement, TreePlacement } from './cityBlockouts.ts';
import {
  createCypressLodGeometries,
  createOliveLodGeometries,
  createScrubLodGeometry,
  type FractalTreeGeometries,
} from './fractalTrees.ts';
import type { MaterialKit } from './proceduralMaterials.ts';
import type { QualityPreset } from '../state/useIasosStore.ts';
import { useIasosStore } from '../state/useIasosStore.ts';
import {
  computeClusterThresholdStagger,
  groupInstancesIntoSpatialTiles,
  resolveClusterLodWithHysteresis,
  VEG_CLUSTER_TILE_SIZE,
  VEG_TILE_SIZE,
} from './vegetationTiles.ts';
import { twoScaleNoise2D } from './seededNoise.ts';
import { markShadowMapDirty } from './SceneLighting.tsx';

export interface GrassTuftPlacement {
  x: number;
  y: number;
  z: number;
  s: number;
  rot: number;
}

interface TiledVegetationProps {
  olives: TreePlacement[];
  cypresses: TreePlacement[];
  scrubs: ClutterPlacement[];
  grassTufts: GrassTuftPlacement[];
  fractalOlive: FractalTreeGeometries;
  fractalCypress: FractalTreeGeometries;
  maquisGeo: THREE.BufferGeometry;
  grassTuftGeo: THREE.BufferGeometry;
  kit: MaterialKit;
  qualityPreset: QualityPreset;
  noiseSeed: number;
}

const GRASS_CULL_DIST_SQ = 115 * 115;
// Shadow-casting range strictly capped to near viewer (~45 m, max ~2 active tiles on balanced)
const TREE_SHADOW_DIST_SQ = 45 * 45;
const SCRUB_SHADOW_DIST_SQ = 32 * 32;
// 4-tier screen-space projected pixel-height LOD thresholds (±18% symmetric hysteresis + ±14% per-cluster stagger)
const TREE_LOD0_PX = 140;
const TREE_LOD1_PX = 32;
const SCRUB_LOD0_PX = 38;
const SCRUB_CULL_PX = 5.5;

const SCRUB_PALETTE: ReadonlyArray<[number, number, number]> = [
  [0.78, 0.84, 0.70], // silvery olive-sage
  [0.72, 0.78, 0.68], // dusty rosemary grey-green
  [0.66, 0.74, 0.60], // Mediterranean kermes oak
  [0.82, 0.80, 0.66], // warm sunlit phrygana
  [0.76, 0.72, 0.58], // tawny dry thyme
  [0.70, 0.76, 0.64], // lentisk sage
];

const OLIVE_PALETTE: ReadonlyArray<[number, number, number]> = [
  [0.86, 0.90, 0.82], // cool silvery olive leaf
  [0.80, 0.84, 0.76], // weathered ash-sage canopy
  [0.92, 0.94, 0.84], // sunlit dusty silver-green
  [0.82, 0.86, 0.78], // Mediterranean grey-green
];

interface SingleTileGroupProps<T extends { x: number; y: number; z: number }> {
  items: T[];
  bounds: THREE.Box3;
  center: THREE.Vector3;
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  customDepthMaterial?: THREE.Material;
  castShadow?: boolean;
  receiveShadow?: boolean;
  noiseSeed: number;
  tintBase: [number, number, number];
  tintSpread: number;
  palette?: ReadonlyArray<[number, number, number]>;
  configure: (dummy: THREE.Object3D, item: T, index: number) => void;
  register: (group: THREE.Group | null) => void;
}

function TileInstancedLayer<T extends { x: number; y: number; z: number }>({
  items,
  geometry,
  material,
  customDepthMaterial,
  castShadow = false,
  receiveShadow = false,
  noiseSeed,
  tintBase,
  tintSpread,
  palette,
  configure,
  register,
}: SingleTileGroupProps<T>) {
  const groupRef = useRef<THREE.Group>(null);
  const meshRef = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    register(groupRef.current);
    return () => register(null);
  }, [register]);

  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh || items.length === 0) return;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      configure(dummy, it, i);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);

      // Camera-invariant two-scale seeded color variation + optional species palette
      const n = twoScaleNoise2D(it.x, it.z, noiseSeed, 0.032, 0.21, 0.38);
      const shift = (n - 0.5) * 2 * tintSpread;
      let br = tintBase[0];
      let bg = tintBase[1];
      let bb = tintBase[2];
      if (palette && palette.length > 0) {
        const pn = twoScaleNoise2D(it.x + 37, it.z - 23, noiseSeed + 71, 0.048, 0.37, 0.52);
        const pick = palette[Math.min(palette.length - 1, Math.floor(pn * palette.length))];
        br = pick[0];
        bg = pick[1];
        bb = pick[2];
      }
      color.setRGB(
        Math.max(0.48, Math.min(1.25, br + shift)),
        Math.max(0.48, Math.min(1.25, bg + shift * 0.92)),
        Math.max(0.48, Math.min(1.25, bb + shift * 0.72))
      );
      mesh.setColorAt(i, color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [items, configure, noiseSeed, tintBase, tintSpread, palette]);

  if (items.length === 0) return null;

  return (
    <group ref={groupRef}>
      <instancedMesh
        ref={meshRef}
        args={[geometry, undefined, items.length]}
        material={material}
        customDepthMaterial={customDepthMaterial}
        castShadow={castShadow}
        receiveShadow={receiveShadow}
        frustumCulled={false}
      />
    </group>
  );
}

/**
 * Spatial-tiled instanced vegetation with varied scale/lean/rotation,
 * world-space two-scale seeded tint breakup, alpha-matched shadow depth materials,
 * and zero-allocation per-frame frustum culling (plus distance culling for grass).
 */
export function TiledVegetation({
  olives,
  cypresses,
  scrubs,
  grassTufts,
  fractalOlive,
  fractalCypress,
  maquisGeo,
  grassTuftGeo,
  kit,
  qualityPreset,
  noiseSeed,
}: TiledVegetationProps) {
  const castTreeShadows = qualityPreset !== 'low';

  // Cached organic multi-lobe LOD1 (nearby hills, opaque Lambert) & LOD2/3 (distant hills, opaque Lambert)
  const oliveLod = useMemo(() => createOliveLodGeometries(101), []);
  const cypressLod = useMemo(() => createCypressLodGeometries(202), []);
  const scrubLodGeo = useMemo(() => createScrubLodGeometry(303), []);
  useEffect(() => () => {
    oliveLod.dispose();
    cypressLod.dispose();
    scrubLodGeo.dispose();
  }, [oliveLod, cypressLod, scrubLodGeo]);

  const oliveTiles = useMemo(
    () => groupInstancesIntoSpatialTiles(olives, VEG_CLUSTER_TILE_SIZE, 10, 12),
    [olives]
  );
  const cypressTiles = useMemo(
    () => groupInstancesIntoSpatialTiles(cypresses, VEG_CLUSTER_TILE_SIZE, 10, 14),
    [cypresses]
  );
  const scrubTiles = useMemo(
    () => groupInstancesIntoSpatialTiles(scrubs, VEG_CLUSTER_TILE_SIZE, 8, 6),
    [scrubs]
  );
  const grassTiles = useMemo(
    () => groupInstancesIntoSpatialTiles(grassTufts, VEG_TILE_SIZE, 6, 4),
    [grassTufts]
  );

  // Single logical ClusterEntry per tile (atomic LOD0/LOD1/LOD2 switching + zero hysteresis race bugs)
  interface ClusterEntry {
    bounds: THREE.Box3;
    center: THREE.Vector3;
    radius: number;
    kind: 'olive' | 'cypress' | 'scrub' | 'grass';
    nominalH: number;
    stagger: number;
    cullDistSq: number;
    shadowDistSq: number;
    lod0: Array<THREE.Group | null>;
    lod1: Array<THREE.Group | null>;
    lod2: Array<THREE.Group | null>;
    currentLod: 0 | 1 | 2 | undefined;
  }

  const clustersRef = useRef<Map<string, ClusterEntry>>(new Map());

  const makeSlotRegister =
    (
      clusterKey: string,
      meta: {
        bounds: THREE.Box3;
        center: THREE.Vector3;
        radius: number;
        kind: ClusterEntry['kind'];
        nominalH: number;
        stagger: number;
        cullDistSq?: number;
        shadowDistSq?: number;
      },
      lod: 0 | 1 | 2,
      slotIdx: number
    ) =>
    (group: THREE.Group | null) => {
      const map = clustersRef.current;
      let entry = map.get(clusterKey);
      if (group) {
        if (!entry) {
          entry = {
            bounds: meta.bounds,
            center: meta.center,
            radius: meta.radius,
            kind: meta.kind,
            nominalH: meta.nominalH,
            stagger: meta.stagger,
            cullDistSq: meta.cullDistSq ?? 0,
            shadowDistSq: meta.shadowDistSq ?? 0,
            lod0: [],
            lod1: [],
            lod2: [],
            currentLod: undefined,
          };
          map.set(clusterKey, entry);
        }
        const arr = lod === 0 ? entry.lod0 : lod === 1 ? entry.lod1 : entry.lod2;
        arr[slotIdx] = group;
      } else if (entry) {
        const arr = lod === 0 ? entry.lod0 : lod === 1 ? entry.lod1 : entry.lod2;
        arr[slotIdx] = null;
        const anyAlive =
          entry.lod0.some(Boolean) || entry.lod1.some(Boolean) || entry.lod2.some(Boolean);
        if (!anyAlive) map.delete(clusterKey);
      }
    };

  // Reused scratch math objects (zero per-frame allocations)
  const frustum = useMemo(() => new THREE.Frustum(), []);
  const projScreenMatrix = useMemo(() => new THREE.Matrix4(), []);

  useFrame(({ camera, size }) => {
    projScreenMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(projScreenMatrix);
    const camPos = camera.position;
    const st = useIasosStore.getState();
    const treeShadowsAllowed = castTreeShadows;
    const scrubShadowsAllowed =
      castTreeShadows && qualityPreset === 'high' && st.cameraMode === 'walk' && st.perfLevel === 0;
    const highDensity = olives.length > 1500 || scrubs.length > 6000;
    const cullScale = st.perfLevel >= 2 ? 0.55 : st.perfLevel >= 1 || highDensity ? 0.72 : 1.0;
    const baseShadowScale = qualityPreset === 'high' ? 1.0 : 0.46;
    const shadowScale = (st.perfLevel >= 1 ? 0.72 : 1.0) * baseShadowScale;
    const fovRad = ((camera as THREE.PerspectiveCamera).fov || 62) * (Math.PI / 180);
    const focalPx = (Math.max(1, size.height) * 0.5) / Math.tan(fovRad * 0.5);

    const hideAll = (arr: Array<THREE.Group | null>) => {
      for (let i = 0; i < arr.length; i++) {
        const g = arr[i];
        if (g) g.visible = false;
      }
    };
    const setGroupVis = (arr: Array<THREE.Group | null>, vis: boolean) => {
      for (let i = 0; i < arr.length; i++) {
        const g = arr[i];
        if (g) g.visible = vis;
      }
    };

    for (const cluster of clustersRef.current.values()) {
      const dx = cluster.center.x - camPos.x;
      const dy = cluster.center.y - camPos.y;
      const dz = cluster.center.z - camPos.z;
      const distSq = dx * dx + dy * dy + dz * dz;

      if (
        (cluster.cullDistSq > 0 && distSq > cluster.cullDistSq * cullScale) ||
        !frustum.intersectsBox(cluster.bounds)
      ) {
        hideAll(cluster.lod0);
        hideAll(cluster.lod1);
        hideAll(cluster.lod2);
        continue;
      }

      if (cluster.kind === 'grass') {
        setGroupVis(cluster.lod0, true);
        continue;
      }

      // Smooth Euclidean distance relative to cluster core (eliminates sharp AABB-corner LOD jumps)
      const dist = Math.max(1, Math.sqrt(distSq) - cluster.radius * 0.40);
      const projPx = (cluster.nominalH / dist) * focalPx;

      let desired: 0 | 1 | 2;
      if (cluster.kind === 'scrub') {
        desired = resolveClusterLodWithHysteresis(
          projPx,
          cluster.currentLod,
          SCRUB_LOD0_PX,
          SCRUB_CULL_PX,
          cluster.stagger,
          0.18
        );
      } else if (qualityPreset === 'high') {
        desired = resolveClusterLodWithHysteresis(
          projPx,
          cluster.currentLod,
          95,
          24,
          cluster.stagger,
          0.14
        );
      } else {
        desired = resolveClusterLodWithHysteresis(
          projPx,
          cluster.currentLod,
          TREE_LOD0_PX,
          TREE_LOD1_PX,
          cluster.stagger,
          0.18
        );
      }
      cluster.currentLod = desired;

      // Atomic visibility update across trunk + canopy inside this cluster
      setGroupVis(cluster.lod0, desired === 0);
      setGroupVis(cluster.lod1, desired === 1);
      setGroupVis(cluster.lod2, desired === 2);

      if (desired === 0 && cluster.shadowDistSq > 0) {
        const allowed = cluster.kind === 'scrub' ? scrubShadowsAllowed : treeShadowsAllowed;
        const lim = cluster.shadowDistSq * shadowScale;
        for (let i = 0; i < cluster.lod0.length; i++) {
          const g = cluster.lod0[i];
          const mesh = g?.children[0] as THREE.Mesh | undefined;
          if (mesh) {
            const want = allowed && distSq < (mesh.castShadow ? lim * 1.1 : lim * 0.9);
            if (mesh.castShadow !== want) {
              mesh.castShadow = want;
              markShadowMapDirty();
            }
          }
        }
      }
    }
  });

  const configOlive = useMemo(
    () => (d: THREE.Object3D, t: TreePlacement) => {
      const lean = (twoScaleNoise2D(t.x + 11, t.z - 7, noiseSeed + 19, 0.08, 0.4, 0.5) - 0.5) * 0.11;
      const stretch = 0.9 + twoScaleNoise2D(t.x - 5, t.z + 13, noiseSeed + 23, 0.06, 0.3, 0.4) * 0.2;
      d.position.set(t.x, t.y - 0.1, t.z);
      d.rotation.set(lean, t.rotY, lean * 0.6);
      d.scale.set(t.scale * (2 - stretch), t.scale * stretch, t.scale * (2 - stretch));
    },
    [noiseSeed]
  );

  const configCypress = useMemo(
    () => (d: THREE.Object3D, t: TreePlacement) => {
      const lean = (twoScaleNoise2D(t.x + 3, t.z + 9, noiseSeed + 31, 0.08, 0.4, 0.5) - 0.5) * 0.07;
      const tall = 0.92 + twoScaleNoise2D(t.x - 17, t.z + 5, noiseSeed + 37, 0.07, 0.3, 0.4) * 0.22;
      d.position.set(t.x, t.y - 0.1, t.z);
      d.rotation.set(lean, t.rotY, lean * -0.5);
      d.scale.set(t.scale * 0.96, t.scale * tall, t.scale * 0.96);
    },
    [noiseSeed]
  );

  const configScrub = useMemo(
    () => (d: THREE.Object3D, c: ClutterPlacement) => {
      const lean = (twoScaleNoise2D(c.x, c.z, noiseSeed + 41, 0.09, 0.35, 0.5) - 0.5) * 0.08;
      d.position.set(c.x, c.y - 0.05, c.z);
      d.rotation.set(lean, c.rotY, -lean * 0.6);
      d.scale.set(c.scaleX * 0.8, c.scaleY * 0.8 + 0.2, c.scaleZ * 0.8);
    },
    [noiseSeed]
  );

  const configGrass = useMemo(
    () => (d: THREE.Object3D, g: GrassTuftPlacement) => {
      d.position.set(g.x, g.y - 0.05, g.z);
      d.rotation.set(0, g.rot, 0);
      d.scale.set(g.s * 0.96, g.s, g.s * 1.04);
    },
    []
  );

  const baseTint = useMemo<[number, number, number]>(() => [1.0, 1.0, 1.0], []);

  return (
    <group name="tiled-vegetation">
      {oliveTiles.map((tile) => {
        const th = Math.abs(tile.tileX + tile.tileZ);
        const vi = th & 1;
        const meta = {
          bounds: tile.bounds,
          center: tile.center,
          radius: tile.radius,
          kind: 'olive' as const,
          nominalH: 5.5,
          stagger: computeClusterThresholdStagger(tile.tileX, tile.tileZ),
          shadowDistSq: TREE_SHADOW_DIST_SQ,
        };
        const ck = `olive-${tile.key}`;
        return (
          <group key={`olive-tile-${tile.key}`}>
            {/* LOD0 Hero (>140 px, detailed trunk/branches/sprigs + dynamic shadow) */}
            <TileInstancedLayer
              items={tile.items}
              bounds={tile.bounds}
              center={tile.center}
              geometry={fractalOlive.trunkGeo}
              material={kit.foliageTrunk}
              castShadow={castTreeShadows}
              noiseSeed={noiseSeed + 5}
              tintBase={baseTint}
              tintSpread={0.07}
              configure={configOlive}
              register={makeSlotRegister(ck, meta, 0, 0)}
            />
            <TileInstancedLayer
              items={tile.items}
              bounds={tile.bounds}
              center={tile.center}
              geometry={fractalOlive.canopyGeo}
              material={kit.foliageOliveSprite}
              customDepthMaterial={kit.oliveDepthMat}
              castShadow={castTreeShadows}
              noiseSeed={noiseSeed + 11}
              tintBase={baseTint}
              tintSpread={0.10}
              palette={OLIVE_PALETTE}
              configure={configOlive}
              register={makeSlotRegister(ck, meta, 0, 1)}
            />
            {/* LOD1 Nearby hills (32–140 px, feathery cupped olive-sprig cards on un-emissive Lambert, NO shadows) */}
            <TileInstancedLayer
              items={tile.items}
              bounds={tile.bounds}
              center={tile.center}
              geometry={oliveLod.midTrunkGeos![vi]}
              material={kit.foliageTrunk}
              castShadow={false}
              noiseSeed={noiseSeed + 5}
              tintBase={baseTint}
              tintSpread={0.07}
              configure={configOlive}
              register={makeSlotRegister(ck, meta, 1, 0)}
            />
            <TileInstancedLayer
              items={tile.items}
              bounds={tile.bounds}
              center={tile.center}
              geometry={oliveLod.midCanopyGeos![vi]}
              material={kit.foliageOliveMid}
              castShadow={false}
              noiseSeed={noiseSeed + 11}
              tintBase={baseTint}
              tintSpread={0.10}
              palette={OLIVE_PALETTE}
              configure={configOlive}
              register={makeSlotRegister(ck, meta, 1, 1)}
            />
            {/* LOD2 Distant hills (<32 px, 1 draw call, rounded-vase olive silhouette matched to LOD0) */}
            <TileInstancedLayer
              items={tile.items}
              bounds={tile.bounds}
              center={tile.center}
              geometry={oliveLod.farGeos[vi]}
              material={kit.foliageDistantCrown}
              castShadow={false}
              noiseSeed={noiseSeed + 11}
              tintBase={baseTint}
              tintSpread={0.10}
              palette={OLIVE_PALETTE}
              configure={configOlive}
              register={makeSlotRegister(ck, meta, 2, 0)}
            />
          </group>
        );
      })}

      {cypressTiles.map((tile) => {
        const th = Math.abs(tile.tileX + tile.tileZ);
        const vi = th & 1;
        const meta = {
          bounds: tile.bounds,
          center: tile.center,
          radius: tile.radius,
          kind: 'cypress' as const,
          nominalH: 8.0,
          stagger: computeClusterThresholdStagger(tile.tileX + 57, tile.tileZ - 31),
          shadowDistSq: TREE_SHADOW_DIST_SQ,
        };
        const ck = `cypress-${tile.key}`;
        return (
          <group key={`cypress-tile-${tile.key}`}>
            {/* LOD0 Hero (>140 px) */}
            <TileInstancedLayer
              items={tile.items}
              bounds={tile.bounds}
              center={tile.center}
              geometry={fractalCypress.trunkGeo}
              material={kit.foliageTrunk}
              castShadow={castTreeShadows}
              noiseSeed={noiseSeed + 13}
              tintBase={baseTint}
              tintSpread={0.06}
              configure={configCypress}
              register={makeSlotRegister(ck, meta, 0, 0)}
            />
            <TileInstancedLayer
              items={tile.items}
              bounds={tile.bounds}
              center={tile.center}
              geometry={fractalCypress.canopyGeo}
              material={kit.foliageCypress}
              customDepthMaterial={kit.cypressDepthMat}
              castShadow={castTreeShadows}
              noiseSeed={noiseSeed + 17}
              tintBase={baseTint}
              tintSpread={0.12}
              configure={configCypress}
              register={makeSlotRegister(ck, meta, 0, 1)}
            />
            {/* LOD1 Nearby hills (32–140 px, feathery crossed cypress cards on un-emissive Lambert, NO shadows) */}
            <TileInstancedLayer
              items={tile.items}
              bounds={tile.bounds}
              center={tile.center}
              geometry={cypressLod.midTrunkGeos![vi]}
              material={kit.foliageTrunk}
              castShadow={false}
              noiseSeed={noiseSeed + 13}
              tintBase={baseTint}
              tintSpread={0.06}
              configure={configCypress}
              register={makeSlotRegister(ck, meta, 1, 0)}
            />
            <TileInstancedLayer
              items={tile.items}
              bounds={tile.bounds}
              center={tile.center}
              geometry={cypressLod.midCanopyGeos![vi]}
              material={kit.foliageCypressMid}
              castShadow={false}
              noiseSeed={noiseSeed + 17}
              tintBase={baseTint}
              tintSpread={0.12}
              configure={configCypress}
              register={makeSlotRegister(ck, meta, 1, 1)}
            />
            {/* LOD2 Distant hills (<32 px, 1 draw call, cypress spire silhouette matched to LOD0) */}
            <TileInstancedLayer
              items={tile.items}
              bounds={tile.bounds}
              center={tile.center}
              geometry={cypressLod.farGeos[vi]}
              material={kit.foliageDistantCrown}
              castShadow={false}
              noiseSeed={noiseSeed + 17}
              tintBase={baseTint}
              tintSpread={0.12}
              configure={configCypress}
              register={makeSlotRegister(ck, meta, 2, 0)}
            />
          </group>
        );
      })}

      {scrubTiles.map((tile) => {
        const meta = {
          bounds: tile.bounds,
          center: tile.center,
          radius: tile.radius,
          kind: 'scrub' as const,
          nominalH: 1.35,
          stagger: computeClusterThresholdStagger(tile.tileX - 19, tile.tileZ + 43),
          shadowDistSq: SCRUB_SHADOW_DIST_SQ,
        };
        const ck = `scrub-${tile.key}`;
        return (
          <group key={`scrub-tile-${tile.key}`}>
            <TileInstancedLayer
              items={tile.items}
              bounds={tile.bounds}
              center={tile.center}
              geometry={maquisGeo}
              material={kit.foliageScrub}
              customDepthMaterial={kit.scrubDepthMat}
              castShadow={castTreeShadows}
              receiveShadow
              noiseSeed={noiseSeed + 29}
              tintBase={baseTint}
              tintSpread={0.12}
              palette={SCRUB_PALETTE}
              configure={configScrub}
              register={makeSlotRegister(ck, meta, 0, 0)}
            />
            <TileInstancedLayer
              items={tile.items}
              bounds={tile.bounds}
              center={tile.center}
              geometry={scrubLodGeo}
              material={kit.foliageHillCrown}
              castShadow={false}
              receiveShadow={false}
              noiseSeed={noiseSeed + 29}
              tintBase={baseTint}
              tintSpread={0.12}
              palette={SCRUB_PALETTE}
              configure={configScrub}
              register={makeSlotRegister(ck, meta, 1, 0)}
            />
          </group>
        );
      })}

      {grassTiles.map((tile) => {
        const meta = {
          bounds: tile.bounds,
          center: tile.center,
          radius: tile.radius,
          kind: 'grass' as const,
          nominalH: 0.4,
          stagger: 1.0,
          cullDistSq: GRASS_CULL_DIST_SQ,
        };
        return (
          <TileInstancedLayer
            key={`grass-tile-${tile.key}`}
            items={tile.items}
            bounds={tile.bounds}
            center={tile.center}
            geometry={grassTuftGeo}
            material={kit.grassTuft}
            noiseSeed={noiseSeed + 43}
            tintBase={baseTint}
            tintSpread={0.13}
            configure={configGrass}
            register={makeSlotRegister(`grass-${tile.key}`, meta, 0, 0)}
          />
        );
      })}
    </group>
  );
}
