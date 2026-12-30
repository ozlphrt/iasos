import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { ClutterPlacement, TreePlacement } from './cityBlockouts.ts';
import {
  createCypressLodGeometries,
  createOakLodGeometries,
  createOliveLodGeometries,
  createPineLodGeometries,
  createScrubLodGeometry,
  type FractalTreeGeometries,
} from './fractalTrees.ts';
import type { MaterialKit } from './proceduralMaterials.ts';
import type { QualityPreset } from '../state/useIasosStore.ts';
import { useIasosStore } from '../state/useIasosStore.ts';
import { groupInstancesIntoSpatialTiles, VEG_TILE_SIZE } from './vegetationTiles.ts';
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
  pines?: TreePlacement[];
  oaks?: TreePlacement[];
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

const GRASS_CULL_DIST_SQ = 75 * 75;
// Shadow-casting range strictly capped to near viewer (~45 m, max ~2 active tiles on balanced)
const TREE_SHADOW_DIST_SQ = 45 * 45;
const SCRUB_SHADOW_DIST_SQ = 32 * 32;
// 4-tier screen-space projected pixel-height LOD thresholds (±15% hysteresis prevents popping)
const TREE_LOD0_PX = 180;
const TREE_LOD1_PX = 40;
const SCRUB_LOD0_PX = 38;
const SCRUB_CULL_PX = 10;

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
  pines = [],
  oaks = [],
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
  const pineLod = useMemo(() => createPineLodGeometries(404), []);
  const oakLod = useMemo(() => createOakLodGeometries(505), []);
  const scrubLodGeo = useMemo(() => createScrubLodGeometry(303), []);
  useEffect(() => () => {
    oliveLod.dispose();
    cypressLod.dispose();
    pineLod.dispose();
    oakLod.dispose();
    scrubLodGeo.dispose();
  }, [oliveLod, cypressLod, pineLod, oakLod, scrubLodGeo]);

  const oliveTiles = useMemo(
    () => groupInstancesIntoSpatialTiles(olives, VEG_TILE_SIZE, 10, 12),
    [olives]
  );
  const cypressTiles = useMemo(
    () => groupInstancesIntoSpatialTiles(cypresses, VEG_TILE_SIZE, 10, 14),
    [cypresses]
  );
  const pineTiles = useMemo(
    () => groupInstancesIntoSpatialTiles(pines, VEG_TILE_SIZE, 10, 14),
    [pines]
  );
  const oakTiles = useMemo(
    () => groupInstancesIntoSpatialTiles(oaks, VEG_TILE_SIZE, 10, 12),
    [oaks]
  );
  const scrubTiles = useMemo(
    () => groupInstancesIntoSpatialTiles(scrubs, VEG_TILE_SIZE, 8, 6),
    [scrubs]
  );
  const grassTiles = useMemo(
    () => groupInstancesIntoSpatialTiles(grassTufts, VEG_TILE_SIZE, 6, 4),
    [grassTufts]
  );

  // Track refs for zero-allocation frustum culling & projected-size LOD in useFrame
  const entriesRef = useRef<
    Map<
      string,
      {
        group: THREE.Group;
        bounds: THREE.Box3;
        center: THREE.Vector3;
        cullDistSq: number;
        shadowDistSq: number;
        isScrub: boolean;
        lodGroup?: boolean;
        lodLevel?: 0 | 1 | 2;
        nominalH?: number;
        tileHash?: number;
      }
    >
  >(new Map());

  const makeRegister =
    (
      key: string,
      bounds: THREE.Box3,
      center: THREE.Vector3,
      cullDistSq = 0,
      shadowDistSq = 0,
      isScrub = false,
      lodLevel?: 0 | 1 | 2,
      nominalH = 0,
      tileHash = 0
    ) =>
    (group: THREE.Group | null) => {
      if (group) {
        entriesRef.current.set(key, {
          group,
          bounds,
          center,
          cullDistSq,
          shadowDistSq,
          isScrub,
          lodGroup: lodLevel !== undefined,
          lodLevel,
          nominalH,
          tileHash,
        });
      } else {
        entriesRef.current.delete(key);
      }
    };

  const tileLodStateRef = useRef<Map<string, 0 | 1 | 2>>(new Map());
  const scrubLodStateRef = useRef<Map<string, 0 | 1 | 2>>(new Map());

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

    const tileLodMap = tileLodStateRef.current;
    const scrubLodMap = scrubLodStateRef.current;

    for (const [key, entry] of entriesRef.current) {
      const dx = entry.center.x - camPos.x;
      const dy = entry.center.y - camPos.y;
      const dz = entry.center.z - camPos.z;
      const distSq = dx * dx + dy * dy + dz * dz;

      if (entry.cullDistSq > 0 && distSq > entry.cullDistSq * cullScale) {
        entry.group.visible = false;
        continue;
      }
      if (!frustum.intersectsBox(entry.bounds)) {
        entry.group.visible = false;
        continue;
      }

      if (entry.isScrub && entry.lodGroup && entry.lodLevel !== undefined) {
        // Key format: "sc0-<tileKey>" / "sc1-<tileKey>" -> share hysteresis per "<tileKey>"
        const baseKey = key.slice(4);
        const boxDist = Math.max(1, entry.bounds.distanceToPoint(camPos));
        const projPx = (1.35 / boxDist) * focalPx;
        const prev = scrubLodMap.get(baseKey);
        const t0 = prev === 0 ? SCRUB_LOD0_PX * 0.85 : SCRUB_LOD0_PX * 1.15;
        const t1 = prev === 1 ? SCRUB_CULL_PX * 0.85 : SCRUB_CULL_PX * 1.15;
        const desired: 0 | 1 | 2 = projPx > t0 ? 0 : projPx > t1 ? 1 : 2;
        scrubLodMap.set(baseKey, desired);

        const vis = entry.lodLevel === desired;
        entry.group.visible = vis;
        if (vis && entry.shadowDistSq > 0 && entry.lodLevel === 0) {
          const mesh = entry.group.children[0] as THREE.Mesh | undefined;
          if (mesh) {
            const lim = entry.shadowDistSq * shadowScale;
            const want = scrubShadowsAllowed && distSq < (mesh.castShadow ? lim * 1.1 : lim * 0.9);
            if (mesh.castShadow !== want) {
              mesh.castShadow = want;
              markShadowMapDirty();
            }
          }
        }
        continue;
      }

      if (entry.lodGroup && entry.lodLevel !== undefined && entry.nominalH) {
        // Key format: "<species><part><lod>-<tileKey>" -> share hysteresis per "<species>-<tileKey>"
        const baseKey = key.slice(0, 1) + key.slice(3);
        const boxDist = Math.max(1, entry.bounds.distanceToPoint(camPos));
        const projPx = (entry.nominalH / boxDist) * focalPx;
        const prev = tileLodMap.get(baseKey);
        let desired: 0 | 1 | 2;
        if (qualityPreset === 'high') {
          desired = projPx > 95 ? 0 : projPx > 24 ? 1 : 2;
        } else {
          // ±15% hysteresis around TREE_LOD0_PX (135) and TREE_LOD1_PX (16)
          const t0 = prev === 0 ? TREE_LOD0_PX * 0.85 : TREE_LOD0_PX * 1.15;
          const t1 = prev === 1 ? TREE_LOD1_PX * 0.85 : TREE_LOD1_PX * 1.15;
          desired = projPx > t0 ? 0 : projPx > t1 ? 1 : 2;
        }
        // Pines ('p') & oaks ('k') share sculpted multi-lobe LOD1 for close views (never vanish at >180 px!)
        if (desired === 0 && (key.startsWith('pm') || key.startsWith('pf') || key.startsWith('km') || key.startsWith('kf'))) {
          desired = 1;
        }
        tileLodMap.set(baseKey, desired);

        // Preserve 100% of original hillside vegetation density (no horizon tile thinning!)
        const vis = entry.lodLevel === desired;
        entry.group.visible = vis;
        if (vis && entry.shadowDistSq > 0 && entry.lodLevel === 0) {
          const mesh = entry.group.children[0] as THREE.Mesh | undefined;
          if (mesh) {
            const lim = entry.shadowDistSq * shadowScale;
            const want = treeShadowsAllowed && distSq < (mesh.castShadow ? lim * 1.1 : lim * 0.9);
            if (mesh.castShadow !== want) {
              mesh.castShadow = want;
              markShadowMapDirty();
            }
          }
        }
        continue;
      }

      if (entry.shadowDistSq > 0) {
        const mesh = entry.group.children[0] as THREE.Mesh | undefined;
        if (mesh) {
          const allowed = entry.isScrub ? scrubShadowsAllowed : treeShadowsAllowed;
          const want = allowed && distSq < entry.shadowDistSq * shadowScale;
          if (mesh.castShadow !== want) {
            mesh.castShadow = want;
            markShadowMapDirty();
          }
        }
      }
      entry.group.visible = true;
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
        return (
          <group key={`olive-tile-${tile.key}`}>
            {/* LOD0 Hero (>135 px, detailed trunk/branches/sprigs + dynamic shadow) */}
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
              register={makeRegister(`ot0-${tile.key}`, tile.bounds, tile.center, 0, TREE_SHADOW_DIST_SQ, false, 0, 5.5, th)}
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
              register={makeRegister(`oc0-${tile.key}`, tile.bounds, tile.center, 0, TREE_SHADOW_DIST_SQ, false, 0, 5.5, th)}
            />
            {/* LOD1 Nearby hills (16–135 px, 1 draw call, organic multi-lobe opaque Lambert + dappled map, NO shadows) */}
            <TileInstancedLayer
              items={tile.items}
              bounds={tile.bounds}
              center={tile.center}
              geometry={oliveLod.midGeos[vi]}
              material={kit.foliageHillCrown}
              castShadow={false}
              noiseSeed={noiseSeed + 11}
              tintBase={baseTint}
              tintSpread={0.12}
              palette={OLIVE_PALETTE}
              configure={configOlive}
              register={makeRegister(`om1-${tile.key}`, tile.bounds, tile.center, 0, 0, false, 1, 5.5, th)}
            />
            {/* LOD2 Distant hills (<16 px, 1 draw call, ultra-low-poly asymmetric opaque Lambert) */}
            <TileInstancedLayer
              items={tile.items}
              bounds={tile.bounds}
              center={tile.center}
              geometry={oliveLod.farGeos[vi]}
              material={kit.foliageDistantCrown}
              castShadow={false}
              noiseSeed={noiseSeed + 11}
              tintBase={baseTint}
              tintSpread={0.12}
              palette={OLIVE_PALETTE}
              configure={configOlive}
              register={makeRegister(`of2-${tile.key}`, tile.bounds, tile.center, 0, 0, false, 2, 5.5, th)}
            />
          </group>
        );
      })}

      {cypressTiles.map((tile) => {
        const th = Math.abs(tile.tileX + tile.tileZ);
        const vi = th & 1;
        return (
          <group key={`cypress-tile-${tile.key}`}>
            {/* LOD0 Hero (>135 px) */}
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
              register={makeRegister(`ct0-${tile.key}`, tile.bounds, tile.center, 0, TREE_SHADOW_DIST_SQ, false, 0, 8.0, th)}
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
              register={makeRegister(`cc0-${tile.key}`, tile.bounds, tile.center, 0, TREE_SHADOW_DIST_SQ, false, 0, 8.0, th)}
            />
            {/* LOD1 Nearby hills (16–135 px, 1 draw call, organic tufted flame spire opaque Lambert) */}
            <TileInstancedLayer
              items={tile.items}
              bounds={tile.bounds}
              center={tile.center}
              geometry={cypressLod.midGeos[vi]}
              material={kit.foliageHillCrown}
              castShadow={false}
              noiseSeed={noiseSeed + 17}
              tintBase={baseTint}
              tintSpread={0.14}
              configure={configCypress}
              register={makeRegister(`cm1-${tile.key}`, tile.bounds, tile.center, 0, 0, false, 1, 8.0, th)}
            />
            {/* LOD2 Distant hills (<16 px, 1 draw call, ultra-low-poly asymmetric spire opaque Lambert) */}
            <TileInstancedLayer
              items={tile.items}
              bounds={tile.bounds}
              center={tile.center}
              geometry={cypressLod.farGeos[vi]}
              material={kit.foliageDistantCrown}
              castShadow={false}
              noiseSeed={noiseSeed + 17}
              tintBase={baseTint}
              tintSpread={0.14}
              configure={configCypress}
              register={makeRegister(`cf2-${tile.key}`, tile.bounds, tile.center, 0, 0, false, 2, 8.0, th)}
            />
          </group>
        );
      })}

      {scrubTiles.map((tile) => (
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
            register={makeRegister(`sc0-${tile.key}`, tile.bounds, tile.center, 0, SCRUB_SHADOW_DIST_SQ, true, 0, 1.35)}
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
            tintSpread={0.14}
            palette={SCRUB_PALETTE}
            configure={configScrub}
            register={makeRegister(`sc1-${tile.key}`, tile.bounds, tile.center, 0, 0, true, 1, 1.35)}
          />
        </group>
      ))}

      {pineTiles.map((tile) => {
        const th = Math.abs(tile.tileX + tile.tileZ);
        const vi = th & 1;
        return (
          <group key={`pine-tile-${tile.key}`}>
            <TileInstancedLayer
              items={tile.items}
              bounds={tile.bounds}
              center={tile.center}
              geometry={pineLod.midGeos[vi]}
              material={kit.foliageHillCrown}
              castShadow={false}
              noiseSeed={noiseSeed + 53}
              tintBase={baseTint}
              tintSpread={0.10}
              configure={configCypress}
              register={makeRegister(`pm1-${tile.key}`, tile.bounds, tile.center, 0, 0, false, 1, 7.2, th)}
            />
            <TileInstancedLayer
              items={tile.items}
              bounds={tile.bounds}
              center={tile.center}
              geometry={pineLod.farGeos[vi]}
              material={kit.foliageDistantCrown}
              castShadow={false}
              noiseSeed={noiseSeed + 53}
              tintBase={baseTint}
              tintSpread={0.10}
              configure={configCypress}
              register={makeRegister(`pf2-${tile.key}`, tile.bounds, tile.center, 0, 0, false, 2, 7.2, th)}
            />
          </group>
        );
      })}

      {oakTiles.map((tile) => {
        const th = Math.abs(tile.tileX + tile.tileZ);
        const vi = th & 1;
        return (
          <group key={`oak-tile-${tile.key}`}>
            <TileInstancedLayer
              items={tile.items}
              bounds={tile.bounds}
              center={tile.center}
              geometry={oakLod.midGeos[vi]}
              material={kit.foliageHillCrown}
              castShadow={false}
              noiseSeed={noiseSeed + 61}
              tintBase={baseTint}
              tintSpread={0.12}
              configure={configOlive}
              register={makeRegister(`km1-${tile.key}`, tile.bounds, tile.center, 0, 0, false, 1, 5.2, th)}
            />
            <TileInstancedLayer
              items={tile.items}
              bounds={tile.bounds}
              center={tile.center}
              geometry={oakLod.farGeos[vi]}
              material={kit.foliageDistantCrown}
              castShadow={false}
              noiseSeed={noiseSeed + 61}
              tintBase={baseTint}
              tintSpread={0.12}
              configure={configOlive}
              register={makeRegister(`kf2-${tile.key}`, tile.bounds, tile.center, 0, 0, false, 2, 5.2, th)}
            />
          </group>
        );
      })}

      {grassTiles.map((tile) => (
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
          register={makeRegister(`gr-${tile.key}`, tile.bounds, tile.center, GRASS_CULL_DIST_SQ)}
        />
      ))}
    </group>
  );
}
