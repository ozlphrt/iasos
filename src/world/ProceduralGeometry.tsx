import { useMemo } from 'react';
import * as THREE from 'three';
import type { Confidence } from '../data/schemas.ts';
import type { MaterialKit } from './proceduralMaterials.ts';
import { pickConfidenceMaterial } from './proceduralMaterials.ts';
import type { ClutterPlacement, HousePlacement } from './cityBlockouts.ts';
import { sampleTerrainHeight } from './terrain.ts';
import { LodInstances, type LodItem, type LodVariant } from './LodInstances.tsx';
import {
  HOUSE_DIMS,
  PLINTH_DIMS,
  getHouseGeometrySet,
  getPlinthGeometrySet,
  isHouseOccupied,
  pickHouseVariant,
  plinthBucketFor,
} from './proceduralHouse.ts';
import { buildRockItems, getRockGeometrySet } from './proceduralRock.ts';
import type { GeoParams } from './geoParams.ts';

type OverlayMode = 'off' | 'confidence' | 'strict';

function useMat(kit: MaterialKit, overlay: OverlayMode) {
  return useMemo(
    () => (normal: THREE.Material, conf: Confidence): THREE.Material =>
      overlay === 'confidence' ? pickConfidenceMaterial(kit, conf) : normal,
    [kit, overlay]
  );
}

interface HousesProps {
  kit: MaterialKit;
  overlay: OverlayMode;
  houses: HousePlacement[];
  seed: number;
  geo: GeoParams;
  qualityPreset?: 'low' | 'balanced' | 'high';
}

/**
 * Generic (confidence D) courtyard houses with real tiled roofs, door/window reveals, rubble courtyards,
 * annex / portico variants and flagstone-paved retaining plinths. LOD instanced (7 variants, near+far).
 */
export function ProceduralHouses({ kit, overlay, houses, seed, geo, qualityPreset = 'balanced' }: HousesProps) {
  const mat = useMat(kit, overlay);
  const set = useMemo(() => getHouseGeometrySet(seed, geo), [seed, geo]);
  const plinths = useMemo(() => getPlinthGeometrySet(seed, geo), [seed, geo]);

  const unlitVariants = useMemo<LodVariant[]>(
    () =>
      set.map((v) => ({
        near: [
          { geometry: v.near.stone, material: mat(kit.masonryLimestone, 'D') },
          { geometry: v.near.plaster, material: mat(kit.housePlaster, 'D'), tinted: true },
          { geometry: v.near.timber, material: mat(kit.houseTimber, 'D'), castShadow: false },
          { geometry: v.near.recess, material: kit.darkRecess, castShadow: false },
          { geometry: v.near.roof, material: mat(kit.houseRoof, 'D') },
        ],
        far: [
          { geometry: v.far.body, material: mat(kit.housePlaster, 'D'), tinted: true, castShadow: false },
          { geometry: v.far.roof, material: mat(kit.houseRoof, 'D'), castShadow: false },
        ],
      })),
    [set, kit, mat]
  );

  const litVariants = useMemo<LodVariant[]>(
    () =>
      set.map((v) => ({
        near: [
          { geometry: v.near.stone, material: mat(kit.masonryLimestone, 'D') },
          { geometry: v.near.plaster, material: mat(kit.housePlaster, 'D'), tinted: true },
          { geometry: v.near.timber, material: mat(kit.houseTimber, 'D'), castShadow: false },
          { geometry: v.near.recess, material: kit.houseLitRecess, castShadow: false },
          { geometry: v.near.spill, material: kit.houseLightSpill, castShadow: false },
          { geometry: v.near.roof, material: mat(kit.houseRoof, 'D') },
        ],
        far: [
          { geometry: v.far.body, material: mat(kit.housePlaster, 'D'), tinted: true, castShadow: false },
          { geometry: v.far.roof, material: mat(kit.houseRoof, 'D'), castShadow: false },
          { geometry: v.far.litWindows, material: kit.houseLitRecess, castShadow: false },
        ],
      })),
    [set, kit, mat]
  );

  const { unlitItems, litItems } = useMemo(() => {
    const unlit: LodItem[] = [];
    const lit: LodItem[] = [];
    for (const h of houses) {
      const turn = h.ridgeTurn === 1;
      const nominalH = h.twoStorey ? HOUSE_DIMS.hDouble : HOUSE_DIMS.hSingle;
      const tone = 0.94 + ((Math.abs(Math.sin(h.x * 12.9898 + h.z * 78.233)) * 43758.5453) % 1) * 0.12;
      const base: [number, number, number] = h.paletteIndex === 0 ? [1, 0.98, 0.94] : [0.93, 0.8, 0.66];
      const item: LodItem = {
        x: h.x,
        y: h.maxCornerY + 0.35,
        z: h.z,
        yaw: h.rotationY + (turn ? Math.PI / 2 : 0),
        sx: (turn ? h.sizeZ : h.sizeX) / HOUSE_DIMS.W,
        sy: h.wallHeight / nominalH,
        sz: (turn ? h.sizeX : h.sizeZ) / HOUSE_DIMS.D,
        variant: pickHouseVariant(h),
        color: [base[0] * tone, base[1] * tone, base[2] * tone],
      };
      if (isHouseOccupied(h)) lit.push(item);
      else unlit.push(item);
    }
    return { unlitItems: unlit, litItems: lit };
  }, [houses]);

  const plinthVariants = useMemo<LodVariant[]>(
    () =>
      plinths.map((p) => ({
        near: [{ geometry: p.near, material: mat(kit.masonryLimestone, 'D'), castShadow: false }],
        far: [{ geometry: p.far, material: mat(kit.masonryLimestone, 'D'), castShadow: false }],
      })),
    [plinths, kit, mat]
  );

  const plinthItems = useMemo<LodItem[]>(
    () =>
      houses.map((h) => {
        const top = h.maxCornerY + 0.35;
        const required = top - (h.minCornerY - 2.2);
        return {
          x: h.x,
          y: top,
          z: h.z,
          yaw: h.rotationY,
          sx: (h.sizeX + 0.85) / PLINTH_DIMS.W,
          sy: 1,
          sz: (h.sizeZ + 0.85) / PLINTH_DIMS.D,
          variant: plinthBucketFor(required),
        };
      }),
    [houses]
  );

  const nearD =
    qualityPreset === 'high'
      ? Math.min(115, 68 * Math.min(geo.lodScale, 1.7))
      : 46;
  return (
    <>
      <LodInstances name="procedural-house-plinths" items={plinthItems} variants={plinthVariants} nearDist={nearD} farDist={1e9} />
      {unlitItems.length > 0 && (
        <LodInstances name="procedural-houses" items={unlitItems} variants={unlitVariants} nearDist={nearD} farDist={1e9} />
      )}
      <LodInstances name="procedural-houses-lit" items={litItems} variants={litVariants} nearDist={nearD} farDist={1e9} />
    </>
  );
}

interface RocksProps {
  kit: MaterialKit;
  boulders: ClutterPlacement[];
  seed: number;
  geo: GeoParams;
  castShadow: boolean;
  qualityPreset?: 'low' | 'balanced' | 'high';
}

export function ProceduralRocks({ kit, boulders, seed, geo, castShadow, qualityPreset = 'balanced' }: RocksProps) {
  const set = useMemo(() => getRockGeometrySet(seed, geo), [seed, geo]);
  const variants = useMemo<LodVariant[]>(
    () =>
      set.map((r) => ({
        near: [{ geometry: r.near, material: kit.fracturedRock, castShadow }],
        far: [{ geometry: r.far, material: kit.fracturedRock, castShadow: false }],
      })),
    [set, kit, castShadow]
  );
  const items = useMemo<LodItem[]>(
    () => buildRockItems(boulders, seed, geo.irregularity, sampleTerrainHeight).map((r) => ({ ...r })),
    [boulders, seed, geo.irregularity]
  );
  const nearD =
    qualityPreset === 'high'
      ? Math.min(82, (boulders.length > 1200 ? 36 : 52) * Math.min(geo.lodScale, 1.65))
      : 52;
  const farD = qualityPreset === 'high' ? (boulders.length > 1200 ? 320 : 430) : 260;
  return <LodInstances name="procedural-rocks" items={items} variants={variants} nearDist={nearD} farDist={farD} />;
}
