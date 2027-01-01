import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BoxCollider } from '../navigation/collisionEngine.ts';
import type { HistoricalLayer, Confidence } from '../data/schemas.ts';
import type { MaterialKit } from './proceduralMaterials.ts';
import { pickConfidenceMaterial } from './proceduralMaterials.ts';
import {
  createAmphoraGeometry,
  createAtticBaseGeometry,
  createBeveledBoxGeometry,
  createBrazierCoalBedGeometry,
  createBronzeBrazierGeometry,
  createCorinthianCapitalGeometry,
  createDisplacedBoulderGeometry,
  createEntasisColumnShaftGeometry,
  createPedimentTriangleGeometry,
  createPitchedGableRoofGeometry,
  createRomanArchBayGeometry,
  createSlopedTiledRoofSlabGeometry,
  createTerrainConformingWallGeometry,
  createTrapezoidalMoleGeometry,
  createWeatheredGableRoofGeometry,
  weatherGeometryVertices,
} from './architecturalGeometries.ts';
import {
  VESSEL_METRICS,
  createVesselGeometryLibrary,
  disposeVesselGeometryLibrary,
  type VesselLodGeometries,
  type VesselVariant,
} from './romanVessels.ts';
import { VesselWakeRibbon } from './boatWake.ts';
import { RomanBrazier } from './RomanBrazier.tsx';
import { BeveledBox, mergeBeveledBoxes } from './BeveledBox.tsx';
import { PENINSULA_WALL_SEGMENTS, distancePointToSegment } from './cityBlockouts.ts';
import { MeshBuilder, rngFrom, tint, type V3 } from './proceduralKit.ts';
import { getAshlarWallGeometry, type WallPart } from './proceduralWall.ts';
import { getRockGeometrySet } from './proceduralRock.ts';
import { sampleTerrainHeight } from './terrain.ts';
import { useIasosStore, type LightingPreset, type QualityPreset } from '../state/useIasosStore.ts';

/**
 * Western Harbour published mole dimensions from Baldıran & Görgülü 2023 (Höyük 12,
 * E11 / docs/IASOS_HARBOUR_SOURCE_2023.pdf Figs. 7 & 9, HB-01..11) aligned to
 * OSM way 361079721 (East Mole tower center x ≈ 29.7, z ≈ 579.3).
 */
export const HARBOUR_MOLE_METRICS = {
  eastMoleStartX: 85,
  eastMoleTipX: 30, // length = 55 m preserved above sea (HB-05)
  eastMoleLengthAboveWater: 55, // HB-05
  eastMoleSeabedLength: 65, // HB-06
  westMoleStartX: -137,
  westMoleStartZ: 558, // angled NW→SE per E11 p. 162, Figs. 7 & 9
  westMoleTipX: -24,
  westMoleTipZ: 580, // Math.hypot(113, 22) ≈ 115.1 m (HB-09)
  westMoleLength: 115, // HB-09
  moleBaseWidth: 20, // HB-07 & HB-10
  eastMoleTopWidth: 5, // HB-08
  entranceWidth: 54, // HB-04 (30 - (-24) = 54 m!)
  moleZ: 580,
} as const;

export const FORTIFICATION_METRICS = {
  curtainThickness: 2.0, // WAL-01 (Berti 2012/2024, E35)
  curtainSurvivingH: 2.80, // WAL-01 east preserved 4 courses (NOT full original height)
  eastGateOpeningW: 2.23, // WAL-02 original East Gate aperture
  t01Size: 6.4, // WAL-03 (6-7 m)
  t02Width: 6.6, // WAL-03
  t02Depth: 6.8, // WAL-03
  t02BaseH: 3.50, // WAL-04 solid base
  t02UpperSurvivingH: 1.50, // WAL-04 upper remains (~5.0 m total)
  t03OuterSize: 7.0, // WAL-05 (distinct from 5.05×4.75 m chamber!)
  t03BaseH: 1.50, // WAL-05 exposed base height
  t03WallT: 1.30, // WAL-06 (1.23-1.40 m)
  isthmusCourtSize: 22.0, // WAL-08 (22×22 m inner court)
  isthmusWallT: 3.0, // WAL-08
  isthmusWallLen: 21.5, // WAL-08 (21-22 m)
} as const;

export function getEastGateColliders(layer: HistoricalLayer): BoxCollider[] {
  const baseY = sampleTerrainHeight(286, 20);
  const maxH = layer === 'evidence_now' ? 1.8 : 7.0;
  return [
    // T.01 North East-Gate Tower (6.4×6.4 m) + curtain jamb to 2.23 m opening (z=18.885)
    {
      id: 'east-gate-tower-t01',
      kind: 'box',
      minX: 282.8,
      maxX: 289.2,
      minY: baseY - 2,
      maxY: baseY + maxH,
      minZ: 10.6,
      maxZ: 17.0,
      blocksMovement: true,
      featureId: 'east-gate',
    },
    {
      id: 'east-gate-jamb-n',
      kind: 'box',
      minX: 285.0,
      maxX: 287.0,
      minY: baseY - 2,
      maxY: baseY + Math.min(maxH, 3.6),
      minZ: 17.0,
      maxZ: 18.885,
      blocksMovement: true,
      featureId: 'east-gate',
    },
    // T.02 South East-Gate Tower (6.6×6.8 m) + curtain jamb from 2.23 m opening (z=21.115)
    {
      id: 'east-gate-jamb-s',
      kind: 'box',
      minX: 285.0,
      maxX: 287.0,
      minY: baseY - 2,
      maxY: baseY + Math.min(maxH, 3.6),
      minZ: 21.115,
      maxZ: 23.1,
      blocksMovement: true,
      featureId: 'east-gate',
    },
    {
      id: 'east-gate-tower-t02',
      kind: 'box',
      minX: 282.7,
      maxX: 289.3,
      minY: baseY - 2,
      maxY: baseY + Math.min(maxH, 5.0),
      minZ: 23.1,
      maxZ: 29.9,
      blocksMovement: true,
      featureId: 'east-gate',
    },
  ];
}

export function getWestHarbourColliders(layer: HistoricalLayer): BoxCollider[] {
  if (layer !== 'roman_150ce') return [];
  return [
    {
      id: 'west-harbour-warehouse',
      kind: 'box',
      minX: -54.5,
      maxX: -45.5,
      minY: 0,
      maxY: 6.0,
      minZ: 125.2,
      maxZ: 146.8,
      blocksMovement: true,
      featureId: 'harbour-west',
    },
  ];
}

interface Props {
  kit: MaterialKit;
  isRoman: boolean;
  isStrict: boolean;
  evidenceOverlay: 'off' | 'confidence' | 'strict';
  qualityPreset: QualityPreset;
  lightingPreset: LightingPreset;
  onSelectFeature: (id: string) => void;
}

// WAL-10 (Berti 2012/2024, Curti 2013): historic "18 towers" belongs to mainland circuit, NOT evenly spaced
// peninsula bastions. Keep only 4 historically noted, phase-uncertain headland watchtowers (D-mode only).
const UNCERTAIN_HEADLAND_WATCHTOWERS: Array<[number, number]> = [
  [392, 152],
  [254, 608],
  [194, 650],
  [118, 602],
];

/**
 * One wall segment/part with distance LOD: the cheap terrain-conforming ribbon at range, the full
 * rule-based ashlar masonry (real blocks, stepped courses, merlons) within `nearDist`. The ashlar
 * geometry is generated lazily on first approach and cached per parameter set.
 */
function AshlarWallLod({
  index,
  part,
  ribbon,
  farMaterial,
  nearMaterial,
  nearDist,
}: {
  index: number;
  part: WallPart;
  ribbon: THREE.BufferGeometry;
  farMaterial: THREE.Material;
  nearMaterial: THREE.Material;
  nearDist: number;
}) {
  const geoParams = useIasosStore((s) => s.geoParams);
  const procGeometry = useIasosStore((s) => s.procGeometry);
  const seed = useIasosStore((s) => s.proceduralRules.seed);
  const seg = PENINSULA_WALL_SEGMENTS[index];
  const farRef = useRef<THREE.Mesh>(null);
  const nearRef = useRef<THREE.Mesh>(null);
  const nearOn = useRef(false);
  const [nearGeo, setNearGeo] = useState<THREE.BufferGeometry | null>(null);

  useEffect(() => {
    setNearGeo(null);
    nearOn.current = false;
  }, [geoParams, seed, procGeometry]);

  useFrame(({ camera }) => {
    let on = false;
    if (procGeometry) {
      const dxz = distancePointToSegment(camera.position.x, camera.position.z, seg.x1, seg.z1, seg.x2, seg.z2);
      // include camera altitude so aerial views fall back to the cheap ribbon
      const d = Math.hypot(dxz, Math.max(0, camera.position.y - 14));
      on = d < (nearOn.current ? nearDist * 1.1 : nearDist);
    }
    nearOn.current = on;
    if (on && !nearGeo) setNearGeo(getAshlarWallGeometry(index, part, geoParams, seed));
    const ready = on && nearGeo !== null;
    if (nearRef.current) nearRef.current.visible = ready;
    if (farRef.current) farRef.current.visible = !ready;
  });

  return (
    <>
      <mesh ref={farRef} geometry={ribbon} castShadow receiveShadow material={farMaterial} />
      {nearGeo && <mesh ref={nearRef} geometry={nearGeo} castShadow receiveShadow material={nearMaterial} visible={false} />}
    </>
  );
}

/**
 * Option B — Conjectural (Confidence D) Hellenistic/Roman Carian dressed ashlar
 * harbour-gate watch & signal tower crowning each molehead (limen kleistos hypothesis).
 * Distinct from the later medieval Byzantine buttressed rubble tower shown in Evidence Mode.
 */
function AncientHarbourMoleTower({
  position,
  rotationY = 0,
  mat,
  kit,
  brazierGeo: _brazierGeo,
  coalBedGeo: _coalBedGeo,
  withLight,
  reducedMotion,
}: {
  position: [number, number, number];
  rotationY?: number;
  mat: (normal: THREE.Material, conf: Confidence) => THREE.Material;
  kit: MaterialKit;
  brazierGeo: THREE.BufferGeometry;
  coalBedGeo: THREE.BufferGeometry;
  withLight: boolean;
  reducedMotion: boolean;
}) {
  const towerSeed = position[0] > 0 ? 711 : 947;
  const geos = useMemo(() => {
    const r = rngFrom(towerSeed);
    const AX: V3 = [1, 0, 0];
    const AY: V3 = [0, 1, 0];
    const AZ: V3 = [0, 0, 1];
    const mb = new MeshBuilder();
    const palette: V3[] = [
      [0.90, 0.86, 0.79],
      [0.95, 0.91, 0.83],
      [0.99, 0.95, 0.87],
      [0.88, 0.84, 0.77],
      [0.86, 0.83, 0.76],
    ];
    const plinthPalette: V3[] = [
      [0.78, 0.74, 0.67],
      [0.83, 0.79, 0.72],
      [0.76, 0.72, 0.66],
      [0.81, 0.77, 0.70],
    ];
    const pick = (pal: V3[], mult = 1): V3 => {
      const base = pal[Math.floor(r() * pal.length)];
      const k = (0.9 + r() * 0.2) * mult;
      return [base[0] * k, base[1] * k, base[2] * k];
    };
    const addBlock = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, col: V3, bev = 0.055, chip = 0.048, jit = 0.022) => {
      mb.setColor(col[0], col[1], col[2]);
      mb.chippedObox(
        [cx, cy, cz],
        AX,
        AY,
        AZ,
        sx * 0.5,
        sy * 0.5,
        sz * 0.5,
        { bevel: bev, chip, jitter: jit, rng: r }
      );
    };

    // 1. Rugged 3-course cyclopean/ashlar battered plinth wrapping 7.45 × 7.45 m (y = 0.0..1.45)
    const plinthRows: Array<[number, number, number]> = [
      [0.24, 0.50, 3.74],
      [0.73, 0.48, 3.68],
      [1.20, 0.46, 3.60],
    ];
    plinthRows.forEach(([ry, rh, half], ri) => {
      for (const side of [0, 1, 2, 3]) {
        let u = -half + (ri % 2 === 0 ? 0.0 : 0.45);
        while (u < half - 0.15) {
          const bw = Math.min(half - u, 1.15 + r() * 0.65);
          if (bw < 0.35) break;
          const uc = u + bw * 0.5;
          const dep = 0.62 + r() * 0.14;
          const out = half - dep * 0.32 + (r() - 0.5) * 0.06;
          const col = pick(plinthPalette, ri === 0 ? 0.90 : ri === 1 ? 0.98 : 1.06);
          if (side === 0) addBlock(uc, ry, out, bw - 0.03, rh - 0.025, dep, col, 0.075, 0.065, 0.030);
          else if (side === 1) addBlock(uc, ry, -out, bw - 0.03, rh - 0.025, dep, col, 0.075, 0.065, 0.030);
          else if (side === 2) addBlock(out, ry, uc, dep, rh - 0.025, bw - 0.03, col, 0.075, 0.065, 0.030);
          else addBlock(-out, ry, uc, dep, rh - 0.025, bw - 0.03, col, 0.075, 0.065, 0.030);
          u += bw;
        }
      }
    });

    // 2. 3D alternating chipped corner quoins up all 4 vertical tower corners (y = 1.45..7.25)
    const shaftHalf = 3.36;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        let qy = 1.48;
        let step = 0;
        while (qy < 7.22) {
          const qh = Math.min(7.24 - qy, 0.48 + r() * 0.18);
          if (qh < 0.25) break;
          const longX = (step + (sx > 0 ? 1 : 0)) % 2 === 0;
          const lenX = longX ? 0.96 + r() * 0.28 : 0.58 + r() * 0.16;
          const lenZ = longX ? 0.58 + r() * 0.16 : 0.96 + r() * 0.28;
          const pro = 0.07 + r() * 0.045;
          const cx = sx * (shaftHalf + pro - lenX * 0.5);
          const cz = sz * (shaftHalf + pro - lenZ * 0.5);
          addBlock(cx, qy + qh * 0.5, cz, lenX, qh - 0.03, lenZ, pick(palette, 0.98 + (r() - 0.5) * 0.08), 0.06, 0.055, 0.024);
          qy += qh;
          step++;
        }
      }
    }

    // 3. Segmented chipped mid-height stringcourse (y = 4.45) & overhanging top cornice (y = 7.36)
    const addBandCourse = (cy: number, ch: number, halfSpan: number, dep: number, mult: number, chip: number) => {
      for (const side of [0, 1, 2, 3]) {
        let u = -halfSpan;
        while (u < halfSpan - 0.1) {
          const bw = Math.min(halfSpan - u, 0.95 + r() * 0.48);
          if (bw < 0.28) break;
          const uc = u + bw * 0.5;
          const dy = (r() - 0.5) * 0.035;
          const out = halfSpan - dep * 0.5 + (r() - 0.5) * 0.045;
          const bh = ch - 0.02 + (r() - 0.5) * 0.025;
          const col = pick(palette, mult);
          if (side === 0) addBlock(uc, cy + dy, out, bw - 0.035, bh, dep, col, 0.055, chip, 0.022);
          else if (side === 1) addBlock(uc, cy + dy, -out, bw - 0.035, bh, dep, col, 0.055, chip, 0.022);
          else if (side === 2) addBlock(out, cy + dy, uc, dep, bh, bw - 0.035, col, 0.055, chip, 0.022);
          else addBlock(-out, cy + dy, uc, dep, bh, bw - 0.035, col, 0.055, chip, 0.022);
          u += bw;
        }
      }
    };
    addBandCourse(4.46, 0.30, 3.60, 0.56, 1.03, 0.048);
    addBandCourse(7.36, 0.38, 3.74, 0.72, 1.02, 0.062);

    // 4. 2-course segmented chipped parapet walls (y = 7.62..8.58)
    for (let pr = 0; pr < 2; pr++) {
      const py = pr === 0 ? 7.82 : 8.30;
      const ph = pr === 0 ? 0.46 : 0.44;
      for (const side of [0, 1, 2, 3]) {
        let u = -3.44 + (pr === 1 ? 0.25 : 0);
        while (u < 3.44 - 0.12) {
          const bw = Math.min(3.44 - u, 0.92 + r() * 0.55);
          if (bw < 0.3) break;
          const uc = u + bw * 0.5;
          const erodeTop = pr === 1 ? (r() - 0.5) * 0.06 : 0;
          const out = 3.12 + (r() - 0.5) * 0.04;
          const col = pick(palette, pr === 1 ? 1.04 : 0.97);
          if (side === 0) addBlock(uc, py + erodeTop * 0.5, out, bw - 0.035, ph + erodeTop, 0.60, col, 0.065, 0.058, 0.026);
          else if (side === 1) addBlock(uc, py + erodeTop * 0.5, -out, bw - 0.035, ph + erodeTop, 0.60, col, 0.065, 0.058, 0.026);
          else if (side === 2) addBlock(out, py + erodeTop * 0.5, uc, 0.60, ph + erodeTop, bw - 0.035, col, 0.065, 0.058, 0.026);
          else addBlock(-out, py + erodeTop * 0.5, uc, 0.60, ph + erodeTop, bw - 0.035, col, 0.065, 0.058, 0.026);
          u += bw;
        }
      }
    }

    // 5. Four eroded chipped corner merlons (2 stacked chipped cap blocks each)
    const merlonSpots: Array<[number, number]> = [
      [-3.12, -3.12],
      [3.12, -3.12],
      [-3.12, 3.12],
      [3.12, 3.12],
    ];
    merlonSpots.forEach(([mx, mz]) => {
      const h1 = 0.25 + r() * 0.06;
      const h2 = 0.16 + r() * 0.09;
      addBlock(mx, 8.54 + h1 * 0.5, mz, 0.80 + r() * 0.06, h1, 0.80 + r() * 0.06, pick(palette, 1.0), 0.055, 0.055, 0.026);
      addBlock(mx + (r() - 0.5) * 0.04, 8.54 + h1 + h2 * 0.5, mz + (r() - 0.5) * 0.04, 0.68 + r() * 0.08, h2, 0.68 + r() * 0.08, pick(palette, 1.05), 0.065, 0.062, 0.028);
    });

    // 6. Chipped window surrounds (lintels, sills & multi-block jambs) for all 3 embrasures
    const addWindowSurround = (wx: number, wy: number, wz: number, facing: '-x' | '+z' | '-z', h: number, w: number) => {
      const alongZ = facing === '-x';
      const nx = facing === '-x' ? -1 : 0;
      const nz = facing === '+z' ? 1 : facing === '-z' ? -1 : 0;
      const span = w + 0.30;
      const lintelY = wy + h * 0.5 + 0.11;
      const sillY = wy - h * 0.5 - 0.09;
      if (alongZ) {
        addBlock(wx + nx * 0.08, lintelY, wz, 0.30, 0.24, span + 0.14, pick(palette, 1.03), 0.042, 0.036, 0.014);
        addBlock(wx + nx * 0.09, sillY, wz, 0.32, 0.18, span + 0.16, pick(palette, 0.96), 0.040, 0.034, 0.014);
        for (const side of [-1, 1]) {
          for (let j = 0; j < 3; j++) {
            const jh = h / 3;
            const jy = wy - h * 0.5 + jh * (j + 0.5);
            addBlock(wx + nx * 0.06, jy, wz + side * (w * 0.5 + 0.09), 0.24, jh - 0.02, 0.18 + (j % 2 === 0 ? 0.06 : 0), pick(palette, 1.0), 0.035, 0.030, 0.012);
          }
        }
      } else {
        addBlock(wx, lintelY, wz + nz * 0.08, span + 0.14, 0.24, 0.30, pick(palette, 1.03), 0.042, 0.036, 0.014);
        addBlock(wx, sillY, wz + nz * 0.09, span + 0.16, 0.18, 0.32, pick(palette, 0.96), 0.040, 0.034, 0.014);
        for (const side of [-1, 1]) {
          for (let j = 0; j < 3; j++) {
            const jh = h / 3;
            const jy = wy - h * 0.5 + jh * (j + 0.5);
            addBlock(wx + side * (w * 0.5 + 0.09), jy, wz + nz * 0.06, 0.18 + (j % 2 === 0 ? 0.06 : 0), jh - 0.02, 0.24, pick(palette, 1.0), 0.035, 0.030, 0.012);
          }
        }
      }
    };
    addWindowSurround(-3.36, 5.9, -1.55, '-x', 1.24, 0.48);
    addWindowSurround(-3.36, 5.9, 1.55, '-x', 1.24, 0.48);
    addWindowSurround(0, 5.9, 3.36, '+z', 1.32, 0.56);
    addWindowSurround(0, 5.9, -3.36, '-z', 1.32, 0.56);

    // 7. Chipped doorway surround on mole-facing (+X) entrance
    addBlock(3.44, 3.84, 0, 0.36, 0.30, 2.02, pick(palette, 1.02), 0.048, 0.040, 0.016);
    for (const side of [-1, 1]) {
      for (let j = 0; j < 4; j++) {
        const jh = 2.38 / 4;
        addBlock(3.43, 1.40 + jh * (j + 0.5), side * 0.80, 0.30, jh - 0.02, 0.28 + (j % 2 === 0 ? 0.07 : 0), pick(palette, 0.99), 0.040, 0.035, 0.014);
      }
    }

    // 8. Chipped mooring-ring corbel & rooftop beacon plinth
    addBlock(-3.76, 1.15, 0, 0.52, 0.72, 0.94, pick(plinthPalette, 1.06), 0.06, 0.055, 0.024);
    addBlock(-0.6, 8.0, 0.6, 2.10, 0.58, 2.10, pick(palette, 0.96), 0.06, 0.05, 0.022);

    const towerStoneGeo = mb.build();
    const shaft = createBeveledBoxGeometry(6.72, 6.0, 6.72, 0.14, 2);
    const plinthCore = createBeveledBoxGeometry(7.05, 1.42, 7.05, 0.12, 1);
    const deck = weatherGeometryVertices(new THREE.BoxGeometry(6.55, 0.16, 6.55, 3, 1, 3), 0.02, 0.018, towerSeed + 49);
    return { shaft, plinthCore, deck, towerStoneGeo };
  }, [towerSeed]);

  useEffect(() => {
    return () => {
      geos.shaft.dispose();
      geos.plinthCore.dispose();
      geos.deck.dispose();
      geos.towerStoneGeo.dispose();
    };
  }, [geos]);

  // Local +X faces INTO the mole, local -X faces the 54 m entrance channel!
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      {/* Recessed weathered masonry core inside battered cyclopean plinth blocks */}
      <mesh position={[0, 0.70, 0]} geometry={geos.plinthCore} castShadow receiveShadow material={mat(kit.limestoneWall, 'D')} />
      {/* Soft-beveled square ashlar tower shaft (dead-level horizontal courses via fixed ashMetric) */}
      <mesh position={[0, 4.42, 0]} geometry={geos.shaft} castShadow receiveShadow material={mat(kit.limestoneWall, 'D')} />
      {/* Single merged chipped stonework layer: rugged plinth blocks, 3D quoins, cornice, parapet, merlons & window frames */}
      <mesh geometry={geos.towerStoneGeo} castShadow receiveShadow material={mat(kit.gateMasonryStone, 'D')} />
      {/* Watch deck floor */}
      <mesh position={[0, 7.66, 0]} geometry={geos.deck} receiveShadow material={mat(kit.quayStone, 'D')} />
      {/* Channel-facing (local -X) recessed stone embrasures with timber frames, bronze guard bars & warm lantern backing */}
      {[-1.55, 1.55].map((ez, ei) => (
        <group key={`mt-emb-c-${ei}`} position={[-3.38, 5.9, ez]}>
          <mesh position={[0.02, 0, 0]} receiveShadow material={mat(kit.limestoneWallShaded, 'D')}>
            <boxGeometry args={[0.14, 1.24, 0.48]} />
          </mesh>
          {withLight && (
            <mesh position={[0.0, -0.04, 0]}>
              <boxGeometry args={[0.08, 0.92, 0.34]} />
              <meshStandardMaterial color="#d48c46" emissive="#c87028" emissiveIntensity={0.42} roughness={0.9} />
            </mesh>
          )}
          <mesh position={[-0.03, 0, -0.22]} material={kit.timberDark}>
            <boxGeometry args={[0.08, 1.24, 0.06]} />
          </mesh>
          <mesh position={[-0.03, 0, 0.22]} material={kit.timberDark}>
            <boxGeometry args={[0.08, 1.24, 0.06]} />
          </mesh>
          <mesh position={[-0.03, 0, -0.08]} material={kit.bronzeHardware}>
            <cylinderGeometry args={[0.018, 0.018, 1.22, 6]} />
          </mesh>
          <mesh position={[-0.03, 0, 0.08]} material={kit.bronzeHardware}>
            <cylinderGeometry args={[0.018, 0.018, 1.22, 6]} />
          </mesh>
          <mesh position={[-0.03, 0.12, 0]} material={kit.bronzeHardware}>
            <boxGeometry args={[0.03, 0.03, 0.44]} />
          </mesh>
        </group>
      ))}
      {/* Seaward-facing (local +Z) recessed signal embrasure with timber frame & bronze bars */}
      <group position={[0, 5.9, 3.38]} rotation={[0, Math.PI / 2, 0]}>
        <mesh position={[0.02, 0, 0]} receiveShadow material={mat(kit.limestoneWallShaded, 'D')}>
          <boxGeometry args={[0.14, 1.32, 0.56]} />
        </mesh>
        {withLight && (
          <mesh position={[0.0, -0.04, 0]}>
            <boxGeometry args={[0.08, 0.96, 0.38]} />
            <meshStandardMaterial color="#d48c46" emissive="#c87028" emissiveIntensity={0.42} roughness={0.9} />
          </mesh>
        )}
        <mesh position={[-0.03, 0, -0.25]} material={kit.timberDark}>
          <boxGeometry args={[0.08, 1.32, 0.06]} />
        </mesh>
        <mesh position={[-0.03, 0, 0.25]} material={kit.timberDark}>
          <boxGeometry args={[0.08, 1.32, 0.06]} />
        </mesh>
        <mesh position={[-0.03, 0, -0.09]} material={kit.bronzeHardware}>
          <cylinderGeometry args={[0.018, 0.018, 1.30, 6]} />
        </mesh>
        <mesh position={[-0.03, 0, 0.09]} material={kit.bronzeHardware}>
          <cylinderGeometry args={[0.018, 0.018, 1.30, 6]} />
        </mesh>
      </group>
      {/* Opposite-side (local -Z) recessed watch embrasure */}
      <group position={[0, 5.9, -3.38]} rotation={[0, -Math.PI / 2, 0]}>
        <mesh position={[0.02, 0, 0]} receiveShadow material={mat(kit.limestoneWallShaded, 'D')}>
          <boxGeometry args={[0.14, 1.32, 0.56]} />
        </mesh>
        <mesh position={[-0.03, 0, -0.09]} material={kit.bronzeHardware}>
          <cylinderGeometry args={[0.018, 0.018, 1.30, 6]} />
        </mesh>
        <mesh position={[-0.03, 0, 0.09]} material={kit.bronzeHardware}>
          <cylinderGeometry args={[0.018, 0.018, 1.30, 6]} />
        </mesh>
      </group>
      {/* Harbour-side / mole-facing recessed weathered timber planked door with bronze strap hinges */}
      <group position={[3.38, 2.55, 0]}>
        <mesh position={[-0.01, 0, 0]} material={kit.timberDark}>
          <boxGeometry args={[0.14, 2.3, 1.35]} />
        </mesh>
        {[-0.45, 0.0, 0.45].map((pz, pi) => (
          <mesh key={`door-seam-${pi}`} position={[0.065, 0, pz]} material={kit.timberDark}>
            <boxGeometry args={[0.02, 2.24, 0.03]} />
          </mesh>
        ))}
        {[-0.55, 0.55].map((hy, hi) => (
          <mesh key={`door-strap-${hi}`} position={[0.075, hy, -0.18]} material={kit.bronzeHardware}>
            <boxGeometry args={[0.03, 0.08, 0.92]} />
          </mesh>
        ))}
        <mesh position={[0.09, -0.06, 0.42]} rotation={[0, Math.PI / 2, 0]} material={kit.bronzeHardware}>
          <torusGeometry args={[0.09, 0.02, 8, 16]} />
        </mesh>
      </group>
      {/* Low channel-facing cast-bronze chain-boom anchor ring */}
      <group position={[-4.0, 1.11, 0]}>
        <mesh rotation={[0, Math.PI / 2, 0]} castShadow material={kit.bronzeHardware}>
          <torusGeometry args={[0.34, 0.085, 12, 28]} />
        </mesh>
      </group>
      {/* Roman navigation brazier crowning the watch deck (R3: larger paired civic stone-pedestal beacon) */}
      <RomanBrazier
        position={[-0.6, 8.28, 0.6]}
        scale={2.15}
        variant="civic"
        kit={kit}
        withLight={false}
        reducedMotion={reducedMotion}
      />
    </group>
  );
}

/**
 * East Gate Towers T.01 (North) & T.02 (South) with 3D chipped corner quoins,
 * segmented chipped coping/cornices, and battered foundation blocks.
 */
function EastGateTowers({
  kit,
  mat,
  showD,
  onSelect,
}: {
  kit: MaterialKit;
  mat: (normal: THREE.Material, conf: Confidence) => THREE.Material;
  showD: boolean;
  onSelect: () => void;
}) {
  const tyN = sampleTerrainHeight(286, 13.8);
  const tyS = sampleTerrainHeight(286, 26.5);
  const tyG = sampleTerrainHeight(286, 20.0);
  const openHalf = FORTIFICATION_METRICS.eastGateOpeningW * 0.5;

  const eastGateMasonryGeo = useMemo(() => {
    const r = rngFrom(8821);
    const AX: V3 = [1, 0, 0];
    const AY: V3 = [0, 1, 0];
    const AZ: V3 = [0, 0, 1];
    const mb = new MeshBuilder();
    const palette: V3[] = [
      [0.90, 0.86, 0.79],
      [0.95, 0.91, 0.83],
      [0.99, 0.95, 0.87],
      [0.86, 0.83, 0.76],
    ];
    const darkPalette: V3[] = [
      [0.78, 0.74, 0.67],
      [0.83, 0.79, 0.72],
      [0.74, 0.71, 0.65],
    ];
    const pick = (pal: V3[], mult = 1): V3 => {
      const b = pal[Math.floor(r() * pal.length)];
      const k = (0.9 + r() * 0.2) * mult;
      return [b[0] * k, b[1] * k, b[2] * k];
    };
    const addBlock = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, col: V3, bev = 0.06, chip = 0.052) => {
      mb.setColor(col[0], col[1], col[2]);
      mb.chippedObox([cx, cy, cz], AX, AY, AZ, sx * 0.5, sy * 0.5, sz * 0.5, { bevel: bev, chip, jitter: 0.024, rng: r });
    };
    const addQuoins = (tx: number, tz: number, halfX: number, halfZ: number, yMin: number, yMax: number) => {
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          let y = yMin;
          let step = 0;
          while (y < yMax - 0.15) {
            const qh = Math.min(yMax - y, 0.52 + r() * 0.22);
            const longX = step % 2 === 0;
            const lx = longX ? 0.96 + r() * 0.26 : 0.58 + r() * 0.16;
            const lz = longX ? 0.58 + r() * 0.16 : 0.96 + r() * 0.26;
            const pro = 0.07 + r() * 0.05;
            addBlock(tx + sx * (halfX + pro - lx * 0.5), y + qh * 0.5, tz + sz * (halfZ + pro - lz * 0.5), lx, qh - 0.03, lz, pick(palette), 0.065, 0.058);
            y += qh;
            step++;
          }
        }
      }
    };
    const addCoping = (tx: number, tz: number, cy: number, halfX: number, halfZ: number, ch = 0.30, dep = 0.62) => {
      for (const side of [0, 1, 2, 3]) {
        const half = side < 2 ? halfX : halfZ;
        let u = -half;
        while (u < half - 0.1) {
          const bw = Math.min(half - u, 0.95 + r() * 0.48);
          if (bw < 0.28) break;
          const uc = u + bw * 0.5;
          const dy = (r() - 0.5) * 0.04;
          const col = pick(palette, 1.02);
          if (side === 0) addBlock(tx + uc, cy + dy, tz + halfZ - dep * 0.45, bw - 0.035, ch, dep, col, 0.06, 0.055);
          else if (side === 1) addBlock(tx + uc, cy + dy, tz - halfZ + dep * 0.45, bw - 0.035, ch, dep, col, 0.06, 0.055);
          else if (side === 2) addBlock(tx + halfX - dep * 0.45, cy + dy, tz + uc, dep, ch, bw - 0.035, col, 0.06, 0.055);
          else addBlock(tx - halfX + dep * 0.45, cy + dy, tz + uc, dep, ch, bw - 0.035, col, 0.06, 0.055);
          u += bw;
        }
      }
    };

    // T.01 North Tower quoins + segmented coping
    const t1Half = FORTIFICATION_METRICS.t01Size * 0.5;
    addQuoins(286, 13.8, t1Half, t1Half, tyN - 0.4, tyN + (showD ? 5.65 : 3.55));
    if (showD) addCoping(286, 13.8, tyN + 5.84, t1Half + 0.16, t1Half + 0.16, 0.30, 0.65);

    // T.02 South Tower battered dark foundation blocks + quoins + segmented coping
    const t2HX = FORTIFICATION_METRICS.t02Width * 0.5;
    const t2HZ = FORTIFICATION_METRICS.t02Depth * 0.5;
    for (let row = 0; row < 2; row++) {
      const ry = tyS + 0.25 + row * 0.54;
      for (const side of [0, 1, 2, 3]) {
        const half = side < 2 ? t2HX + 0.06 : t2HZ + 0.06;
        let u = -half + (row % 2 === 1 ? 0.35 : 0);
        while (u < half - 0.15) {
          const bw = Math.min(half - u, 1.15 + r() * 0.60);
          if (bw < 0.35) break;
          const uc = u + bw * 0.5;
          const col = pick(darkPalette, row === 0 ? 0.94 : 1.04);
          if (side === 0) addBlock(286 + uc, ry, 26.5 + t2HZ + 0.05, bw - 0.03, 0.50, 0.60, col, 0.075, 0.068);
          else if (side === 1) addBlock(286 + uc, ry, 26.5 - t2HZ - 0.05, bw - 0.03, 0.50, 0.60, col, 0.075, 0.068);
          else if (side === 2) addBlock(286 + t2HX + 0.05, ry, 26.5 + uc, 0.60, 0.50, bw - 0.03, col, 0.075, 0.068);
          else addBlock(286 - t2HX - 0.05, ry, 26.5 + uc, 0.60, 0.50, bw - 0.03, col, 0.075, 0.068);
          u += bw;
        }
      }
    }
    addQuoins(286, 26.5, t2HX, t2HZ, tyS + 0.9, tyS + 3.50);
    addQuoins(286, 26.5, t2HX - 0.21, t2HZ - 0.21, tyS + 3.50, tyS + 4.95);
    addCoping(286, 26.5, tyS + 5.12, t2HX - 0.10, t2HZ - 0.10, 0.28, 0.58);

    // Gate jamb chipped corner quoins framing the 2.23 m clear opening
    for (const jz of [18.885, 21.115]) {
      const sgnZ = jz < 20 ? -1 : 1;
      for (const sx of [-1, 1]) {
        let jy = tyG - 0.2;
        while (jy < tyG + 2.75) {
          const jh = Math.min(tyG + 2.8 - jy, 0.48 + r() * 0.16);
          addBlock(286 + sx * (FORTIFICATION_METRICS.curtainThickness * 0.5 - 0.22), jy + jh * 0.5, jz + sgnZ * 0.24, 0.56, jh - 0.03, 0.52, pick(palette), 0.05, 0.045);
          jy += jh;
        }
      }
    }

    return mb.build();
  }, [tyN, tyS, tyG, showD]);

  useEffect(() => () => eastGateMasonryGeo.dispose(), [eastGateMasonryGeo]);

  return (
    <group name="feature-east-gate" onClick={onSelect}>
      {/* Dressed 2.0 m thick gate jamb curtains framing EXACT 2.23 m opening */}
      <mesh position={[286, tyG + 1.4 - 1.0, 17.0 + (18.885 - 17.0) * 0.5]} castShadow receiveShadow material={mat(kit.limestoneWall, 'B')}>
        <BeveledBox args={[FORTIFICATION_METRICS.curtainThickness, 4.8, 1.885]} bevel={0.12} />
      </mesh>
      <mesh position={[286, tyG + 1.4 - 1.0, 21.115 + (23.1 - 21.115) * 0.5]} castShadow receiveShadow material={mat(kit.limestoneWall, 'B')}>
        <BeveledBox args={[FORTIFICATION_METRICS.curtainThickness, 4.8, 1.985]} bevel={0.12} />
      </mesh>
      <mesh position={[286, tyG + 0.08, 20.0]} receiveShadow material={mat(kit.dressedPaleStone, 'B')}>
        <BeveledBox args={[FORTIFICATION_METRICS.curtainThickness + 0.3, 0.16, openHalf * 2 + 0.1]} bevel={0.05} />
      </mesh>

      {/* Tower T.01 (North, 6.4 × 6.4 m) */}
      <group position={[286, 0, 13.8]}>
        <mesh position={[0, tyN + 1.75 - 2.0, 0]} castShadow receiveShadow material={mat(kit.limestoneWall, 'B')}>
          <BeveledBox args={[FORTIFICATION_METRICS.t01Size, 7.5, FORTIFICATION_METRICS.t01Size]} bevel={0.14} />
        </mesh>
        {showD && (
          <mesh position={[0, tyN + 4.6, 0]} castShadow receiveShadow material={mat(kit.limestoneWall, 'D')}>
            <BeveledBox args={[FORTIFICATION_METRICS.t01Size - 0.12, 2.2, FORTIFICATION_METRICS.t01Size - 0.12]} bevel={0.12} />
          </mesh>
        )}
      </group>

      {/* Tower T.02 (South, 6.6 × 6.8 m): 3.50 m battered solid base (B) + 1.50 m surviving upper (C) = ~5.0 m total */}
      <group position={[286, 0, 26.5]}>
        <mesh position={[0, tyS + 1.75 - 2.0, 0]} castShadow receiveShadow material={mat(kit.limestoneWall, 'B')}>
          <BeveledBox args={[FORTIFICATION_METRICS.t02Width, 7.5, FORTIFICATION_METRICS.t02Depth]} bevel={0.14} />
        </mesh>
        <mesh position={[0, tyS + 3.50 + 0.75, 0]} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')}>
          <BeveledBox args={[FORTIFICATION_METRICS.t02Width - 0.42, FORTIFICATION_METRICS.t02UpperSurvivingH, FORTIFICATION_METRICS.t02Depth - 0.42]} bevel={0.12} />
        </mesh>
      </group>

      {/* Merged 3D chipped quoins, segmented coping courses & battered foundation stones */}
      <mesh geometry={eastGateMasonryGeo} castShadow receiveShadow material={mat(kit.gateMasonryStone, 'B')} />
      {/* R7: Subtle interpretive carved classical lintel band crowning East Gate entry opening */}
      {showD && (
        <mesh position={[287.02, tyG + 2.98, 20.0]} castShadow receiveShadow material={mat(kit.carvedReliefStone, 'D')}>
          <BeveledBox args={[0.24, 0.36, 3.35]} bevel={0.03} />
        </mesh>
      )}
    </group>
  );
}

export interface MooredShipSpec {
  id: string;
  kind: 'oneraria' | 'lembos';
  variant: VesselVariant;
  x: number;
  z: number;
  rotY: number;
  furled?: boolean;
}

export interface SailingRouteSpec {
  id: string;
  kind: 'oneraria' | 'lembos';
  variant: VesselVariant;
  periodSec: number;
  phaseOffset: number;
  points: ReadonlyArray<readonly [number, number]>;
}

/**
 * Eleven moored vessels (6 Western Harbour + 5 Eastern Harbour) in verified deep water,
 * realistically oriented near both quays & sheltered roadsteads while keeping the Boat Tour
 * lane (>= 14 m clearance), molehead channel, and hull-to-hull spacing (>= 16 m) unobstructed.
 * Docked vessels never emit wakes.
 */
export const MOORED_SHIPS: ReadonlyArray<MooredShipSpec> = [
  // Western Harbour fleet (6 vessels: quay-adjacent roadstead + sheltered inner bay)
  { id: 'wh-oneraria-1', kind: 'oneraria', variant: 'corbita', x: -112, z: 195, rotY: 0.28, furled: true },
  { id: 'wh-oneraria-2', kind: 'oneraria', variant: 'corbita', x: -124, z: 305, rotY: -0.22, furled: true },
  { id: 'wh-actuaria-1', kind: 'lembos', variant: 'actuaria', x: -108, z: 132, rotY: 0.08, furled: true },
  { id: 'wh-horia-1', kind: 'lembos', variant: 'horia', x: -105, z: 88, rotY: 0.16, furled: true },
  { id: 'wh-lembos-1', kind: 'lembos', variant: 'actuaria', x: -132, z: 260, rotY: 0.55, furled: true },
  { id: 'wh-lembos-2', kind: 'lembos', variant: 'horia', x: -145, z: 420, rotY: 1.05, furled: true },

  // Eastern Harbour fleet (5 vessels: quay berths & sheltered eastern roadstead)
  { id: 'eh-oneraria-1', kind: 'oneraria', variant: 'corbita', x: 428, z: 48, rotY: -0.45, furled: true },
  { id: 'eh-actuaria-1', kind: 'lembos', variant: 'actuaria', x: 432, z: -2, rotY: 0.12, furled: true },
  { id: 'eh-horia-1', kind: 'lembos', variant: 'horia', x: 416, z: 74, rotY: -0.28, furled: true },
  { id: 'eh-oneraria-2', kind: 'oneraria', variant: 'corbita', x: 446, z: 185, rotY: 0.24, furled: true },
  { id: 'eh-lembos-1', kind: 'lembos', variant: 'actuaria', x: 435, z: 120, rotY: -0.78, furled: true },
];

/** Ten naturally distributed deep-water sailing loops across the Western, Southern & Eastern bays. */
export const SAILING_SHIP_ROUTES: ReadonlyArray<SailingRouteSpec> = [
  {
    id: 'sail-south-oneraria',
    kind: 'oneraria',
    variant: 'corbita',
    periodSec: 165,
    phaseOffset: 0.12,
    points: [
      [20, 690],
      [200, 820],
      [420, 760],
      [510, 580],
      [340, 710],
      [120, 735],
    ],
  },
  {
    id: 'sail-east-bay-oneraria',
    kind: 'oneraria',
    variant: 'actuaria',
    periodSec: 150,
    phaseOffset: 0.35,
    points: [
      [465, -40],
      [530, 140],
      [535, 360],
      [485, 470],
      [450, 260],
      [445, 70],
    ],
  },
  {
    id: 'sail-east-gulf-oneraria',
    kind: 'oneraria',
    variant: 'corbita',
    periodSec: 190,
    phaseOffset: 0.68,
    points: [
      [520, -70],
      [610, 150],
      [600, 420],
      [520, 610],
      [470, 380],
      [480, 100],
    ],
  },
  {
    id: 'sail-west-bay-lembos',
    kind: 'lembos',
    variant: 'horia',
    periodSec: 95,
    phaseOffset: 0.22,
    points: [
      [-118, 225],
      [-108, 340],
      [-108, 455],
      [-142, 460],
      [-152, 345],
      [-140, 230],
    ],
  },
  {
    id: 'sail-south-bay-lembos',
    kind: 'lembos',
    variant: 'actuaria',
    periodSec: 120,
    phaseOffset: 0.52,
    points: [
      [10, 650],
      [125, 760],
      [275, 755],
      [190, 845],
      [35, 815],
      [-45, 720],
    ],
  },
  {
    id: 'sail-west-outer-corbita',
    kind: 'oneraria',
    variant: 'corbita',
    periodSec: 210,
    phaseOffset: 0.41,
    points: [
      [-105, 315],
      [-70, 440],
      [-55, 515],
      [-115, 505],
      [-140, 420],
      [-136, 335],
    ],
  },
  {
    id: 'sail-west-fisher-horia',
    kind: 'lembos',
    variant: 'horia',
    periodSec: 88,
    phaseOffset: 0.77,
    points: [
      [-104, 155],
      [-94, 215],
      [-102, 275],
      [-126, 265],
      [-128, 198],
      [-120, 152],
    ],
  },
  {
    id: 'sail-se-cape-actuaria',
    kind: 'lembos',
    variant: 'actuaria',
    periodSec: 138,
    phaseOffset: 0.19,
    points: [
      [420, 610],
      [540, 560],
      [595, 675],
      [495, 790],
      [360, 735],
      [345, 645],
    ],
  },
  {
    id: 'sail-east-fisher-horia',
    kind: 'lembos',
    variant: 'horia',
    periodSec: 92,
    phaseOffset: 0.61,
    points: [
      [495, -15],
      [545, 55],
      [555, 165],
      [512, 200],
      [482, 105],
      [474, 15],
    ],
  },
  {
    id: 'sail-far-south-corbita',
    kind: 'oneraria',
    variant: 'corbita',
    periodSec: 215,
    phaseOffset: 0.86,
    points: [
      [40, 880],
      [250, 960],
      [470, 900],
      [620, 730],
      [460, 815],
      [180, 840],
    ],
  },
];

function VesselLodMeshes({
  lod,
  kit,
  furled,
  moving,
  castShadow,
}: {
  lod: VesselLodGeometries;
  kit: MaterialKit;
  furled: boolean;
  moving: boolean;
  castShadow: boolean;
}) {
  const oarsGeo = moving ? lod.oarsDeployed : lod.oarsStowed;
  return (
    <>
      <mesh geometry={lod.hullTimber} castShadow={castShadow} receiveShadow material={kit.timberDark} />
      <mesh geometry={lod.deckTimber} castShadow={castShadow} receiveShadow material={kit.timberCeiling} />
      {lod.terracotta && (
        <mesh geometry={lod.terracotta} castShadow={castShadow} receiveShadow material={kit.terracottaRoof} />
      )}
      {lod.bronze && (
        <mesh geometry={lod.bronze} castShadow={false} material={kit.bronzeHardware} />
      )}
      <mesh
        geometry={furled ? lod.linenFurled : lod.linenSailing}
        castShadow={castShadow}
        material={kit.linenCanopy}
      />
      {oarsGeo && (
        <mesh geometry={oarsGeo} castShadow={castShadow} material={kit.timberCeiling} />
      )}
    </>
  );
}

function RomanVessel({
  kit,
  lod0,
  lod1,
  lod0Ref,
  lod1Ref,
  furled = false,
  moving = false,
}: {
  kit: MaterialKit;
  lod0: VesselLodGeometries;
  lod1: VesselLodGeometries;
  lod0Ref: (el: THREE.Group | null) => void;
  lod1Ref: (el: THREE.Group | null) => void;
  furled?: boolean;
  moving?: boolean;
}) {
  return (
    <group>
      <group ref={lod0Ref}>
        <VesselLodMeshes lod={lod0} kit={kit} furled={furled} moving={moving} castShadow />
      </group>
      <group ref={lod1Ref} visible={false}>
        <VesselLodMeshes lod={lod1} kit={kit} furled={furled} moving={moving} castShadow={false} />
      </group>
    </group>
  );
}

const VESSEL_LOD_FAR_SQ = 155 * 155;
const VESSEL_LOD_NEAR_SQ = 130 * 130;

function MaritimeFleet({
  kit,
  reducedMotion,
}: {
  kit: MaterialKit;
  reducedMotion: boolean;
}) {
  const lightingPreset = useIasosStore((s) => s.lightingPreset);
  const mooredRefs = useRef<Array<THREE.Group | null>>([]);
  const sailingRefs = useRef<Array<THREE.Group | null>>([]);
  const mooredLod0Refs = useRef<Array<THREE.Group | null>>([]);
  const mooredLod1Refs = useRef<Array<THREE.Group | null>>([]);
  const sailingLod0Refs = useRef<Array<THREE.Group | null>>([]);
  const sailingLod1Refs = useRef<Array<THREE.Group | null>>([]);
  const wakeMeshRefs = useRef<Array<THREE.Mesh | null>>([]);
  const vesselLib = useMemo(() => createVesselGeometryLibrary(), []);

  useEffect(() => {
    return () => {
      disposeVesselGeometryLibrary(vesselLib);
    };
  }, [vesselLib]);

  const routes = useMemo(
    () =>
      SAILING_SHIP_ROUTES.map((r) => {
        const curve = new THREE.CatmullRomCurve3(
          r.points.map(([x, z]) => new THREE.Vector3(x, 0.0, z)),
          true,
          'centripetal'
        );
        const curveLength = curve.getLength();
        const cruiseSpeed = curveLength / Math.max(1, r.periodSec);
        const metrics = VESSEL_METRICS[r.variant];
        const wake = new VesselWakeRibbon(
          {
            hullLength: metrics.length,
            hullBeam: metrics.beam * metrics.wakeBeamScale,
            cruiseSpeed,
            displacementFactor: metrics.displacementFactor,
          },
          lightingPreset
        );
        wake.seedFromCurve(curve, r.phaseOffset, curveLength, cruiseSpeed);
        return {
          ...r,
          curve,
          wake,
        };
      }),
    // lightingPreset updates dynamically inside useFrame without rebuilding curves/ribbons
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  useEffect(() => {
    return () => {
      for (const r of routes) r.wake.dispose();
    };
  }, [routes]);

  const scratchPos = useMemo(() => new THREE.Vector3(), []);
  const scratchTan = useMemo(() => new THREE.Vector3(), []);
  const simTimeRef = useRef(0);

  const updateLod = (
    l0: THREE.Group | null,
    l1: THREE.Group | null,
    cam: THREE.Vector3,
    x: number,
    z: number
  ) => {
    if (!l0 || !l1) return;
    const dx = cam.x - x;
    const dy = cam.y;
    const dz = cam.z - z;
    const dSq = dx * dx + dy * dy + dz * dz;
    if (l0.visible && dSq > VESSEL_LOD_FAR_SQ) {
      l0.visible = false;
      l1.visible = true;
    } else if (!l0.visible && dSq < VESSEL_LOD_NEAR_SQ) {
      l0.visible = true;
      l1.visible = false;
    }
  };

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.1);
    if (!reducedMotion) simTimeRef.current += dt;
    const t = simTimeRef.current;
    const cam = state.camera.position;

    for (let i = 0; i < MOORED_SHIPS.length; i++) {
      const g = mooredRefs.current[i];
      if (!g) continue;
      const spec = MOORED_SHIPS[i];
      const ph = i * 1.73;
      g.position.set(spec.x, 0.06 + Math.sin(t * 1.15 + ph) * 0.07, spec.z);
      g.rotation.set(
        Math.sin(t * 0.92 + ph) * 0.018,
        spec.rotY,
        Math.cos(t * 1.05 + ph) * 0.028
      );
      updateLod(mooredLod0Refs.current[i], mooredLod1Refs.current[i], cam, spec.x, spec.z);
    }

    for (let i = 0; i < routes.length; i++) {
      const g = sailingRefs.current[i];
      if (!g) continue;
      const r = routes[i];
      const u = (r.phaseOffset + t / r.periodSec) % 1;
      r.curve.getPointAt(u, scratchPos);
      r.curve.getTangentAt(u, scratchTan);
      const ph = i * 2.17;
      const headingY = Math.atan2(scratchTan.x, scratchTan.z);
      g.position.set(scratchPos.x, 0.08 + Math.sin(t * 1.3 + ph) * 0.10, scratchPos.z);
      // Orient ship strictly bow-first along travel tangent (+Z is bow in hull geometry)
      g.rotation.set(
        Math.sin(t * 1.1 + ph) * 0.022,
        headingY,
        Math.cos(t * 1.2 + ph) * 0.032
      );
      r.wake.update(scratchPos.x, scratchPos.z, headingY, reducedMotion ? 0 : dt, t, lightingPreset, cam.x, cam.z);
      const wm = wakeMeshRefs.current[i];
      if (wm) wm.visible = r.wake.isVisible;
      updateLod(sailingLod0Refs.current[i], sailingLod1Refs.current[i], cam, scratchPos.x, scratchPos.z);
    }
  });

  return (
    <group name="iasos-maritime-fleet">
      {MOORED_SHIPS.map((spec, i) => (
        <group
          key={spec.id}
          ref={(el) => {
            mooredRefs.current[i] = el;
          }}
          position={[spec.x, 0.06, spec.z]}
          rotation={[0, spec.rotY, 0]}
        >
          <RomanVessel
            kit={kit}
            lod0={vesselLib[spec.variant].lod0}
            lod1={vesselLib[spec.variant].lod1}
            lod0Ref={(el) => {
              mooredLod0Refs.current[i] = el;
            }}
            lod1Ref={(el) => {
              mooredLod1Refs.current[i] = el;
            }}
            furled={spec.furled}
          />
        </group>
      ))}
      {routes.map((r, i) => (
        <group key={r.id}>
          <group
            ref={(el) => {
              sailingRefs.current[i] = el;
            }}
          >
            <RomanVessel
              kit={kit}
              lod0={vesselLib[r.variant].lod0}
              lod1={vesselLib[r.variant].lod1}
              lod0Ref={(el) => {
                sailingLod0Refs.current[i] = el;
              }}
              lod1Ref={(el) => {
                sailingLod1Refs.current[i] = el;
              }}
              moving
            />
          </group>
          <mesh
            ref={(el) => {
              wakeMeshRefs.current[i] = el;
            }}
            geometry={r.wake.geometry}
            material={r.wake.material}
            renderOrder={2}
            frustumCulled={false}
          />
        </group>
      ))}
    </group>
  );
}

/**
 * Eroded ancient limestone rubble-masonry ruins for the mainland Isthmus Gate (WAL-08):
 * 22×22 m inner court, 3.0 m × 21.5 m walls, stepped hand-hewn courses with zero
 * overlapping sharp box corners, plus instanced fallen talus boulders along the footings.
 */
function IsthmusGateRuins({
  kit,
  mat,
  qualityPreset,
}: {
  kit: MaterialKit;
  mat: (base: THREE.Material, conf: Confidence) => THREE.Material;
  qualityPreset: QualityPreset;
}) {
  const gx = 18;
  const gz = -142;
  const gy = sampleTerrainHeight(gx, gz);
  const rotY = -Math.PI * 0.22;
  const cosR = Math.cos(rotY);
  const sinR = Math.sin(rotY);
  const c = FORTIFICATION_METRICS.isthmusCourtSize; // 22.0 m inner court
  const wt = FORTIFICATION_METRICS.isthmusWallT; // 3.0 m thick
  const wl = FORTIFICATION_METRICS.isthmusWallLen; // 21.5 m side wall length

  const rockVariants = useMemo(
    () => getRockGeometrySet(88421, { irregularity: 1.2, detail: 1.1, lodScale: 1.0 }).slice(0, 3),
    []
  );

  const { wallsGeo, rubbleBuckets } = useMemo(() => {
    const b = new MeshBuilder();
    const rng = rngFrom(88421);
    const UP: V3 = [0, 1, 0];

    const addRuinedWall = (
      x0: number,
      z0: number,
      x1: number,
      z1: number,
      thickness: number,
      baseTopH: number,
      taperStart: boolean,
      taperEnd: boolean
    ) => {
      const dx = x1 - x0;
      const dz = z1 - z0;
      const L = Math.hypot(dx, dz);
      const t: V3 = [dx / L, 0, dz / L];
      const n: V3 = [-dz / L, 0, dx / L];
      const courseH = 0.44;
      const yMin = -2.2;
      const maxK = Math.ceil((baseTopH + 0.5) / courseH);
      for (let k = Math.floor(yMin / courseH); k < maxK; k++) {
        const yb = k * courseH;
        const yt = yb + courseH;
        let s = 0;
        while (s < L - 0.15) {
          const bLen = Math.min(L - s, 1.05 + rng() * 0.95);
          const sMid = s + bLen * 0.5;
          const distEdge = Math.min(
            taperStart ? sMid : 99,
            taperEnd ? L - sMid : 99
          );
          const ruinDrop =
            (Math.sin(sMid * 0.47 + x0 * 0.13) * 0.36 +
              Math.cos(sMid * 0.91 - z0 * 0.19) * 0.22) *
            (yb > 1.4 ? 1 : 0);
          const edgeDrop = distEdge < 3.6 ? (1 - distEdge / 3.6) * 0.85 : 0;
          const localTop = baseTopH + ruinDrop - edgeDrop;
          if (yb > localTop) {
            s += bLen;
            continue;
          }
          if (yb > localTop - courseH && rng() < 0.28) {
            s += bLen;
            continue;
          }
          const damp = Math.max(0, 1 - Math.max(0, yb + 0.15) / 1.55);
          const isCap = yt > localTop - 0.18;
          // Sunlit weathered Carian limestone matching peninsula walls (no dark charcoal cast)
          const roll = rng();
          const baseCol: V3 =
            roll < 0.36
              ? [0.80, 0.78, 0.73]
              : roll < 0.72
                ? [0.87, 0.84, 0.78]
                : [0.94, 0.90, 0.83];
          const col = tint(baseCol, rng, 0.12, 0.03);
          const kDark = (1 - damp * 0.16) * (isCap ? 0.95 : 1.0);
          b.setColor(col[0] * kDark, col[1] * kDark, col[2] * kDark * (1.0 - damp * 0.02));
          const cx = x0 + t[0] * sMid + n[0] * ((rng() - 0.5) * 0.07);
          const cz = z0 + t[2] * sMid + n[2] * ((rng() - 0.5) * 0.07);
          // True 3D chipped/chamfered stone block with worn edges & broken corners
          b.chippedObox(
            [cx, yb + courseH * 0.5, cz],
            t,
            UP,
            n,
            bLen * 0.5 + 0.008,
            courseH * 0.5 + 0.008,
            thickness * 0.5 + (rng() - 0.5) * 0.08,
            { rng, bevel: 0.052, chip: isCap ? 0.068 : 0.042, jitter: isCap ? 0.085 : 0.052 }
          );
          // Scatter fractured rubble-core & broken cap stones across exposed wall crowns
          if (isCap) {
            const nCap = 1 + (rng() < 0.65 ? 1 : 0);
            for (let cr = 0; cr < nCap; cr++) {
              const rw = 0.35 + rng() * 0.40;
              const rh = 0.14 + rng() * 0.18;
              const rd = 0.38 + rng() * 0.45;
              const rOffS = (rng() - 0.5) * Math.max(0.2, bLen - 0.35);
              const rOffN = (rng() - 0.5) * (thickness - 0.7);
              const cTone = rng() < 0.35 ? [0.76, 0.77, 0.73] : [0.62, 0.63, 0.62];
              const rc = tint(cTone as V3, rng, 0.14, 0.03);
              b.setColor(rc[0], rc[1], rc[2]);
              b.chippedObox(
                [cx + t[0] * rOffS + n[0] * rOffN, yt + rh * 0.28, cz + t[2] * rOffS + n[2] * rOffN],
                t,
                UP,
                n,
                rw * 0.5,
                rh * 0.5,
                rd * 0.5,
                { rng, bevel: 0.042, chip: 0.048, jitter: 0.058 }
              );
            }
          }
          s += bLen;
        }
      }
    };

    const sideX = c / 2 + wt / 2; // ±12.5 m
    addRuinedWall(-sideX, -wl * 0.5, -sideX, wl * 0.5, wt, 2.95, true, true);
    addRuinedWall(sideX, -wl * 0.5, sideX, wl * 0.5, wt, 3.05, true, true);
    const wingOuter = c / 2; // 11.0 m inner face
    const wingInner = 3.4; // wide central arrival passage (6.8 m clear)
    addRuinedWall(-wingOuter, -c / 2, -wingInner, -c / 2, wt, 2.7, false, true);
    addRuinedWall(wingInner, -c / 2, wingOuter, -c / 2, wt, 2.65, true, false);
    addRuinedWall(-wingOuter, c / 2, -wingInner, c / 2, wt, 2.8, false, true);
    addRuinedWall(wingInner, c / 2, wingOuter, c / 2, wt, 2.6, true, false);

    // Build weathered geometry and apply chamfered corner chipping + quarry-hammer tooling relief
    const rawWallsGeo = b.build();
    const wp = rawWallsGeo.attributes.position as THREE.BufferAttribute;
    const wc = rawWallsGeo.attributes.color as THREE.BufferAttribute | undefined;
    for (let i = 0; i < wp.count; i++) {
      const vx = wp.getX(i);
      const vy = wp.getY(i);
      const vz = wp.getZ(i);
      const h1 = Math.sin(vx * 11.3 + vy * 17.7 + vz * 13.1);
      const h2 = Math.cos(vx * 23.9 - vy * 19.3 + vz * 29.7);
      const hammer = (h1 * 0.6 + h2 * 0.4) * (vy > 1.8 ? 0.032 : 0.022);
      const spall = h1 > 0.72 && vy > 0.35 ? -0.024 : 0;
      wp.setXYZ(i, vx + hammer + spall * Math.sign(h2), vy + hammer * 0.55, vz + hammer - spall * Math.sign(h1));
      if (wc && h1 * h2 > 0.58) {
        // Subtle chipped fracture & tool-mark darkening
        const dk = 0.86;
        wc.setXYZ(i, wc.getX(i) * dk, wc.getY(i) * dk, wc.getZ(i) * dk);
      }
    }
    rawWallsGeo.computeVertexNormals();

    // Tumbled angular talus rubble grounded strictly on sloped terrain at each rock's exact world (x, z)
    type TalusItem = { x: number; y: number; z: number; sx: number; sy: number; sz: number; rx: number; ry: number; rz: number; tone: [number, number, number] };
    const buckets: TalusItem[][] = [[], [], []];
    const wallRuns: Array<[number, number, number, number]> = [
      [-sideX, -wl * 0.5, -sideX, wl * 0.5],
      [sideX, -wl * 0.5, sideX, wl * 0.5],
      [-wingOuter, -c / 2, -wingInner, -c / 2],
      [wingInner, -c / 2, wingOuter, -c / 2],
      [-wingOuter, c / 2, -wingInner, c / 2],
      [wingInner, c / 2, wingOuter, c / 2],
    ];
    for (let i = 0; i < 96; i++) {
      const run = wallRuns[i % wallRuns.length];
      const u = rng();
      const side = rng() < 0.5 ? -1 : 1;
      const dx = run[2] - run[0];
      const dz = run[3] - run[1];
      const L = Math.hypot(dx, dz) || 1;
      const nx = -dz / L;
      const nz = dx / L;
      const off = side * (wt * 0.52 + 0.18 + rng() * 1.55);
      const lx = run[0] + dx * u + nx * off;
      const lz = run[1] + dz * u + nz * off;
      const wx = gx + lx * cosR + lz * sinR;
      const wz = gz - lx * sinR + lz * cosR;
      const groundLocalY = sampleTerrainHeight(wx, wz) - gy;
      const szBase = 0.24 + rng() * 0.61;
      const sx = szBase * (0.85 + rng() * 0.62);
      const sy = szBase * (0.45 + rng() * 0.42);
      const sz = szBase * (0.78 + rng() * 0.55);
      const shade = 0.64 + rng() * 0.24;
      const vIdx = Math.floor(rng() * 3) % 3;
      buckets[vIdx].push({
        x: lx,
        y: groundLocalY - sy * 0.16,
        z: lz,
        sx,
        sy,
        sz,
        rx: (rng() - 0.5) * 0.55,
        ry: rng() * Math.PI * 2,
        rz: (rng() - 0.5) * 0.55,
        tone: [shade * 0.92, shade * 0.96, shade * 1.01],
      });
    }

    return {
      wallsGeo: rawWallsGeo,
      rubbleBuckets: buckets,
    };
  }, [c, wt, wl, gx, gy, gz, cosR, sinR]);

  useEffect(() => {
    return () => {
      wallsGeo.dispose();
    };
  }, [wallsGeo]);

  const bucketRefs = useRef<Array<THREE.InstancedMesh | null>>([null, null, null]);
  useEffect(() => {
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    for (let v = 0; v < 3; v++) {
      const mesh = bucketRefs.current[v];
      const list = rubbleBuckets[v];
      if (!mesh) continue;
      for (let i = 0; i < list.length; i++) {
        const it = list[i];
        dummy.position.set(it.x, it.y, it.z);
        dummy.rotation.set(it.rx, it.ry, it.rz);
        dummy.scale.set(it.sx, it.sy, it.sz);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        color.setRGB(it.tone[0], it.tone[1], it.tone[2]);
        mesh.setColorAt(i, color);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
  }, [rubbleBuckets]);

  return (
    <group name="isthmus-gate-wal08" position={[gx, gy, gz]} rotation={[0, rotY, 0]}>
      <mesh
        geometry={wallsGeo}
        castShadow
        receiveShadow
        material={mat(kit.gateMasonryStone, 'B')}
      />
      {rockVariants.map((rv, v) =>
        rubbleBuckets[v].length > 0 ? (
          <instancedMesh
            key={`ig-rock-${v}`}
            ref={(el) => {
              bucketRefs.current[v] = el;
            }}
            args={[qualityPreset === 'high' ? rv.near : rv.far, undefined, rubbleBuckets[v].length]}
            castShadow={qualityPreset === 'high'}
            receiveShadow
            material={kit.boulderRock}
          />
        ) : null
      )}
    </group>
  );
}

/**
 * 2-draw-call organic rubble-mound breakwater armour boulders + weathered cyclopean causeway
 * stones wrapping both Western Harbour moles and molehead tower foundations.
 */
function BreakwaterRubbleMound({
  kit,
  qualityPreset,
  isRoman,
}: {
  kit: MaterialKit;
  qualityPreset: QualityPreset;
  isRoman: boolean;
}) {
  const rockVariants = useMemo(
    () => getRockGeometrySet(51427, { irregularity: 1.25, detail: 1.15, lodScale: 1.0 }),
    []
  );
  const { stoneGeo, buckets, causeway } = useMemo(() => {
    const rng = rngFrom(51427);
    type ArmourItem = {
      x: number; y: number; z: number;
      sx: number; sy: number; sz: number;
      rx: number; ry: number; rz: number;
      tone: [number, number, number];
    };
    const bkts: ArmourItem[][] = [[], [], [], [], []];
    const slabs: ArmourItem[] = [];
    const pushArmour = (item: ArmourItem) => {
      bkts[Math.floor(rng() * 5) % 5].push(item);
    };

    const populateMole = (
      x0: number,
      z0: number,
      x1: number,
      z1: number,
      stepArmour: number,
      _stepSlab: number
    ) => {
      const dx = x1 - x0;
      const dz = z1 - z0;
      const L = Math.hypot(dx, dz);
      const ux = dx / L;
      const uz = dz / L;
      const nx = -uz;
      const nz = ux;
      const yaw = Math.atan2(ux, uz);
      const topShift = isRoman ? 0 : -0.82;

      const count = Math.floor(L / stepArmour);
      for (let i = 0; i <= count; i++) {
        // Dense organic irregular clustering covering BOTH sides of each mole completely
        const s = Math.max(0, Math.min(L, (i + (rng() - 0.5) * 0.52) * (L / Math.max(1, count))));
        const bx = x0 + ux * s;
        const bz = z0 + uz * s;
        for (const side of [-1, 1]) {
          // Tier 1: 100% continuous wet waterline angular armour blocks
          {
            const off1 = side * (2.55 + rng() * 2.30);
            const isMega = rng() < 0.28;
            const base = isMega ? 1.55 + rng() * 1.15 : 0.92 + rng() * 0.85;
            const wet = 0.44 + rng() * 0.14;
            pushArmour({
              x: bx + nx * off1 + (rng() - 0.5) * 0.95,
              y: -0.35 + rng() * 0.77 + topShift * 0.45,
              z: bz + nz * off1 + (rng() - 0.5) * 0.95,
              sx: base * (0.88 + rng() * 0.65),
              sy: base * (isMega ? 0.44 + rng() * 0.30 : 0.52 + rng() * 0.40),
              sz: base * (0.78 + rng() * 0.62),
              rx: (rng() - 0.5) * 0.58,
              ry: rng() * Math.PI * 2,
              rz: (rng() - 0.5) * 0.58,
              tone: [wet * 0.92, wet * 0.96, wet * 1.02],
            });
          }

          // Tier 2: 100% continuous mid-slope angular limestone bank masking straight core sides completely
          {
            const off2 = side * (1.75 + rng() * 1.35);
            const sc2 = 0.82 + rng() * 0.95;
            const mid = 0.60 + rng() * 0.20;
            pushArmour({
              x: bx + nx * off2 + (rng() - 0.5) * 0.75,
              y: 0.28 + rng() * 0.88 + topShift * 0.65,
              z: bz + nz * off2 + (rng() - 0.5) * 0.75,
              sx: sc2 * (0.88 + rng() * 0.60),
              sy: sc2 * (0.50 + rng() * 0.38),
              sz: sc2 * (0.82 + rng() * 0.55),
              rx: (rng() - 0.5) * 0.50,
              ry: rng() * Math.PI * 2,
              rz: (rng() - 0.5) * 0.50,
              tone: [mid * 0.97, mid * 0.99, mid * 1.02],
            });
          }

          // Tier 3: dense upper shoulder curb boulder bank flanking the paved Roman trail on BOTH sides
          if (rng() < 0.90) {
            const off3 = side * (1.55 + rng() * 0.90);
            const sc3 = 0.58 + rng() * 0.62;
            const hi = 0.66 + rng() * 0.20;
            pushArmour({
              x: bx + nx * off3 + (rng() - 0.5) * 0.65,
              y: 0.86 + rng() * 0.60 + topShift * 0.55,
              z: bz + nz * off3 + (rng() - 0.5) * 0.65,
              sx: sc3 * (0.88 + rng() * 0.62),
              sy: sc3 * (0.48 + rng() * 0.36),
              sz: sc3 * (0.80 + rng() * 0.56),
              rx: (rng() - 0.5) * 0.55,
              ry: rng() * Math.PI * 2,
              rz: (rng() - 0.5) * 0.55,
              tone: [hi * 0.98, hi * 1.0, hi * 1.02],
            });
          }
          // Extra chinking scree stones wedged between larger blocks
          if (rng() < 0.72) {
            const offS = side * (1.6 + rng() * 2.5);
            const scS = 0.36 + rng() * 0.38;
            const hi = 0.64 + rng() * 0.20;
            pushArmour({
              x: bx + nx * offS + (rng() - 0.5) * 1.1,
              y: 0.36 + rng() * 0.85 + topShift * 0.5,
              z: bz + nz * offS + (rng() - 0.5) * 1.1,
              sx: scS * (0.85 + rng() * 0.65),
              sy: scS * (0.46 + rng() * 0.42),
              sz: scS * (0.78 + rng() * 0.60),
              rx: (rng() - 0.5) * 0.7,
              ry: rng() * Math.PI * 2,
              rz: (rng() - 0.5) * 0.7,
              tone: [hi * 0.98, hi * 1.0, hi * 1.02],
            });
          }
        }
      }

      if (isRoman) {
        // Place one clean, flat, continuous Agora-style Roman flagstone deck strip per mole
        // (avoids non-uniformly scaling a weathered unit box which skewed normals 21×!)
        slabs.push({
          x: (x0 + x1) * 0.5,
          y: 1.24,
          z: (z0 + z1) * 0.5,
          sx: 3.6,
          sy: 0.44,
          sz: L + 2.0,
          rx: 0,
          ry: yaw,
          rz: 0,
          tone: [0.96, 0.95, 0.93],
        });
      }
    };

    populateMole(33, 580, 104, 580, 1.45, 2.2);
    populateMole(-158, 554, -27, 580, 1.55, 2.2);

    // Dense 48-stone angular riprap boulder + scree collar embracing both molehead piers
    for (const [px, pz] of [
      [31.5, 580],
      [-25.5, 580],
    ]) {
      for (let i = 0; i < 48; i++) {
        const ang = (i / 48) * Math.PI * 2 + (rng() - 0.5) * 0.28;
        const ring = i % 3;
        const rad = ring === 0 ? 4.3 + rng() * 1.2 : ring === 1 ? 5.1 + rng() * 1.7 : 5.9 + rng() * 2.1;
        const isMega = ring === 1 && rng() < 0.35;
        const sc = isMega ? 1.55 + rng() * 1.0 : ring === 2 ? 0.56 + rng() * 0.68 : 0.95 + rng() * 0.95;
        const wet = ring === 2 ? 0.44 + rng() * 0.14 : ring === 1 ? 0.56 + rng() * 0.16 : 0.68 + rng() * 0.18;
        pushArmour({
          x: px + Math.cos(ang) * rad,
          y: (ring === 2 ? -0.35 : ring === 1 ? 0.24 : 0.85) + rng() * 0.45,
          z: pz + Math.sin(ang) * rad,
          sx: sc * (0.82 + rng() * 0.65),
          sy: sc * (0.42 + rng() * 0.38),
          sz: sc * (0.76 + rng() * 0.60),
          rx: (rng() - 0.5) * 0.58,
          ry: rng() * Math.PI * 2,
          rz: (rng() - 0.5) * 0.58,
          tone: [wet * 0.94, wet * 0.98, wet * 1.03],
        });
      }
    }

    const slabGeo = new THREE.BoxGeometry(1, 1, 1);

    return {
      stoneGeo: slabGeo,
      buckets: bkts,
      causeway: slabs,
    };
  }, [isRoman]);

  useEffect(() => {
    return () => {
      stoneGeo.dispose();
    };
  }, [stoneGeo]);

  const bucketRefs = useRef<Array<THREE.InstancedMesh | null>>([null, null, null, null, null]);
  // Use crisp flat unit box for continuous Roman flagstone mole deck (normals stay 100% orthogonal!)
  const causewayRef = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    for (let v = 0; v < 5; v++) {
      const mesh = bucketRefs.current[v];
      const list = buckets[v];
      if (!mesh) continue;
      for (let i = 0; i < list.length; i++) {
        const it = list[i];
        dummy.position.set(it.x, it.y, it.z);
        dummy.rotation.set(it.rx, it.ry, it.rz);
        dummy.scale.set(it.sx, it.sy, it.sz);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        color.setRGB(it.tone[0], it.tone[1], it.tone[2]);
        mesh.setColorAt(i, color);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
    if (causewayRef.current) {
      for (let i = 0; i < causeway.length; i++) {
        const it = causeway[i];
        dummy.position.set(it.x, it.y, it.z);
        dummy.rotation.set(it.rx, it.ry, it.rz);
        dummy.scale.set(it.sx, it.sy, it.sz);
        dummy.updateMatrix();
        causewayRef.current.setMatrixAt(i, dummy.matrix);
        color.setRGB(it.tone[0], it.tone[1], it.tone[2]);
        causewayRef.current.setColorAt(i, color);
      }
      causewayRef.current.instanceMatrix.needsUpdate = true;
      if (causewayRef.current.instanceColor) causewayRef.current.instanceColor.needsUpdate = true;
      causewayRef.current.computeBoundingSphere();
    }
  }, [buckets, causeway]);

  return (
    <group name="harbour-rubble-breakwaters">
      {rockVariants.map((rv, v) =>
        buckets[v].length > 0 ? (
          <instancedMesh
            key={`bw-rock-${v}`}
            ref={(el) => {
              bucketRefs.current[v] = el;
            }}
            args={[qualityPreset === 'high' ? rv.near : rv.far, undefined, buckets[v].length]}
            castShadow={qualityPreset === 'high'}
            receiveShadow
            material={kit.boulderRock}
          />
        ) : null
      )}
      {isRoman && causeway.length > 0 && (
        <instancedMesh
          ref={causewayRef}
          args={[stoneGeo, undefined, causeway.length]}
          receiveShadow
          material={kit.quayStone}
        />
      )}
    </group>
  );
}

/**
 * Terrain-conforming pale Carian limestone city walls with parapet & 8 pitched-roof bastion towers,
 * East Gate flanking towers, waterfront harbour quays seated directly on the smoothed 0.0 m waterline,
 * sculpted Roman oneraria merchant ships, pitched-roof Mainland Mausoleum, and northern aqueduct fragment.
 */
export function FortificationsAndHarbours({
  kit,
  isRoman,
  isStrict,
  evidenceOverlay,
  qualityPreset,
  lightingPreset,
  onSelectFeature,
}: Props) {
  const reducedMotion = useIasosStore((s) => s.settings.reducedMotion);
  const geoLodScale = useIasosStore((s) => s.geoParams.lodScale);
  const mat = (normal: THREE.Material, conf: Confidence) =>
    evidenceOverlay === 'confidence' ? pickConfidenceMaterial(kit, conf) : normal;
  const showD = !isStrict && isRoman;
  const select = (id: string) => (e: { stopPropagation: () => void }) => {
    e.stopPropagation();
    onSelectFeature(id);
  };

  // Terrain-conforming ashlar fortification wall ribbons: 2.0 m wide (WAL-01) separating
  // flat-topped 2.80 m measured lower courses (B) from upper parapet courses stacked cleanly ABOVE 2.76 m (D).
  // Connected segments share exact mitered corner rings so walls meet seamlessly with zero V-notch gaps.
  const wallJoins = useMemo(() => {
    const n = PENINSULA_WALL_SEGMENTS.length;
    return PENINSULA_WALL_SEGMENTS.map((seg, idx) => {
      const prev = PENINSULA_WALL_SEGMENTS[(idx - 1 + n) % n];
      const next = PENINSULA_WALL_SEGMENTS[(idx + 1) % n];
      const startConnected = Math.hypot(prev.x2 - seg.x1, prev.z2 - seg.z1) < 0.05;
      const endConnected = Math.hypot(next.x1 - seg.x2, next.z1 - seg.z2) < 0.05;
      return {
        startJoinDir: startConnected
          ? ([prev.x2 - prev.x1, prev.z2 - prev.z1] as [number, number])
          : undefined,
        endJoinDir: endConnected
          ? ([next.x2 - next.x1, next.z2 - next.z1] as [number, number])
          : undefined,
        startHeight: startConnected ? (prev.height + seg.height) * 0.5 : seg.height,
        endHeight: endConnected ? (seg.height + next.height) * 0.5 : seg.height,
      };
    });
  }, []);
  const wallLowerGeos = useMemo(
    () =>
      PENINSULA_WALL_SEGMENTS.map((seg, idx) => ({
        id: `${seg.id}-low`,
        geo: createTerrainConformingWallGeometry(
          seg.x1,
          seg.z1,
          seg.x2,
          seg.z2,
          FORTIFICATION_METRICS.curtainSurvivingH,
          FORTIFICATION_METRICS.curtainThickness,
          sampleTerrainHeight,
          6,
          {
            hasParapet: false,
            outwardSign: -1,
            startJoinDir: wallJoins[idx].startJoinDir,
            endJoinDir: wallJoins[idx].endJoinDir,
          }
        ),
      })),
    [wallJoins]
  );
  const wallUpperGeos = useMemo(
    () =>
      PENINSULA_WALL_SEGMENTS.map((seg, idx) => ({
        id: `${seg.id}-up`,
        geo: createTerrainConformingWallGeometry(
          seg.x1,
          seg.z1,
          seg.x2,
          seg.z2,
          seg.height,
          FORTIFICATION_METRICS.curtainThickness - 0.08,
          sampleTerrainHeight,
          6,
          {
            baseOffsetY: FORTIFICATION_METRICS.curtainSurvivingH - 0.04,
            hasParapet: true,
            outwardSign: -1,
            startJoinDir: wallJoins[idx].startJoinDir,
            endJoinDir: wallJoins[idx].endJoinDir,
            startHeight: wallJoins[idx].startHeight,
            endHeight: wallJoins[idx].endHeight,
          }
        ),
      })),
    [wallJoins]
  );
  // Batched ribbon meshes collapse 70 draw calls -> 2 draw calls on balanced/low
  const mergedWallLowerGeo = useMemo(
    () => mergeGeometries(wallLowerGeos.map((w) => w.geo), false),
    [wallLowerGeos]
  );
  const mergedWallUpperGeo = useMemo(
    () => mergeGeometries(wallUpperGeos.map((w) => w.geo), false),
    [wallUpperGeos]
  );

  const bastionRoofGeo = useMemo(() => createPitchedGableRoofGeometry(5.6, 5.6, 1.5, 0.35), []);
  const warehouseRoofGeo = useMemo(() => createWeatheredGableRoofGeometry(21.8, 9.0, 2.0, 0.48, 731), []);
  const warehousePedGeo = useMemo(
    () => weatherGeometryVertices(createPedimentTriangleGeometry(8.8, 2.0, 0.52), 0.016, 0.016, 733),
    []
  );
  const amphoraGeo = useMemo(() => createAmphoraGeometry(), []);
  const harbourCrateGeo = useMemo(() => {
    const mb = new MeshBuilder();
    const rng = rngFrom(53107);
    const AX: V3 = [1, 0, 0];
    const AY: V3 = [0, 1, 0];
    const AZ: V3 = [0, 0, 1];
    // Core recessed plank box (1.06 × 0.88 × 1.06, bottom flush at y=-0.48)
    mb.color = [0.74, 0.62, 0.48];
    mb.chippedObox([0, 0, 0], AX, AY, AZ, 0.52, 0.44, 0.52, { bevel: 0.015, chip: 0.008, rng });
    // Horizontal plank seams & raised outer frame stiles (authentic slatted Roman shipping crate)
    mb.color = [0.92, 0.82, 0.66];
    for (const sx of [-0.52, 0.52]) {
      for (const sz of [-0.52, 0.52]) {
        mb.chippedObox([sx, 0, sz], AX, AY, AZ, 0.055, 0.48, 0.055, { bevel: 0.012, chip: 0.006, rng });
      }
    }
    for (const sy of [-0.42, 0.0, 0.42]) {
      mb.color = sy === 0 ? [0.82, 0.72, 0.56] : [0.90, 0.80, 0.64];
      for (const sz of [-0.545, 0.545]) {
        mb.chippedObox([0, sy, sz], AX, AY, AZ, 0.56, 0.055, 0.032, { bevel: 0.010, chip: 0.005, rng });
      }
      for (const sx of [-0.545, 0.545]) {
        mb.chippedObox([sx, sy, 0], AX, AY, AZ, 0.032, 0.055, 0.56, { bevel: 0.010, chip: 0.005, rng });
      }
    }
    // Top lid slats & cross-battens
    mb.color = [0.84, 0.73, 0.58];
    for (let i = -2; i <= 2; i++) {
      mb.chippedObox([0, 0.455, i * 0.205], AX, AY, AZ, 0.53, 0.025, 0.09, { bevel: 0.008, chip: 0.004, rng });
    }
    mb.color = [0.96, 0.86, 0.70];
    for (const sx of [-0.36, 0.36]) {
      mb.chippedObox([sx, 0.47, 0], AX, AY, AZ, 0.055, 0.022, 0.54, { bevel: 0.007, chip: 0.004, rng });
    }
    return mb.build();
  }, []);
  const harbourBollardGeo = useMemo(() => {
    // Authentic carved Roman limestone mooring stone (orthostate / hitching block, base flush at y=-0.36)
    const mb = new MeshBuilder();
    const rng = rngFrom(53197);
    const AX: V3 = [1, 0, 0];
    const AY: V3 = [0, 1, 0];
    const AZ: V3 = [0, 0, 1];
    // Wide rough-dressed bedding plinth
    mb.color = [0.84, 0.80, 0.74];
    mb.chippedObox([0, -0.28, 0], AX, AY, AZ, 0.31, 0.08, 0.31, { bevel: 0.028, chip: 0.014, rng });
    // Tapered square-chamfered limestone shaft
    mb.color = [0.94, 0.90, 0.83];
    mb.chippedObox([0, -0.02, 0], AX, AY, AZ, 0.23, 0.20, 0.23, { bevel: 0.065, chip: 0.016, rng });
    // Neck groove / rope-worn collar
    mb.color = [0.76, 0.71, 0.63];
    mb.chippedObox([0, 0.19, 0], AX, AY, AZ, 0.195, 0.055, 0.195, { bevel: 0.055, chip: 0.012, rng });
    // Thick weathered rounded cap stone & horizontal mooring lug
    mb.color = [0.98, 0.94, 0.86];
    mb.chippedObox([0, 0.295, 0], AX, AY, AZ, 0.245, 0.075, 0.245, { bevel: 0.05, chip: 0.015, rng });
    mb.color = [0.88, 0.83, 0.76];
    mb.chippedObox([0.22, 0.04, 0], AX, AY, AZ, 0.09, 0.11, 0.11, { bevel: 0.035, chip: 0.01, rng });
    return mb.build();
  }, []);
  const harbourRopeGeo = useMemo(() => {
    // Rugged 2-turn stacked tarred-hemp mooring coil (bottom flush at y=-0.08)
    const mb = new MeshBuilder();
    const rng = rngFrom(53269);
    const AY: V3 = [0, 1, 0];
    const addTurn = (radius: number, cy: number, tube: number, segs: number, phase: number, shade: number) => {
      for (let i = 0; i < segs; i++) {
        const a0 = phase + (i / segs) * Math.PI * 2;
        const a1 = phase + ((i + 1) / segs) * Math.PI * 2;
        const am = (a0 + a1) * 0.5;
        const r = radius + (rng() - 0.5) * 0.02;
        const cx = Math.cos(am) * r;
        const cz = Math.sin(am) * r;
        const segLen = radius * ((Math.PI * 2) / segs) * 0.56;
        const uDir: V3 = [-Math.sin(am), 0, Math.cos(am)];
        const wDir: V3 = [Math.cos(am), 0, Math.sin(am)];
        mb.color = [shade * 0.96, shade * 0.82, shade * 0.62];
        mb.chippedObox([cx, cy + (rng() - 0.5) * 0.008, cz], uDir, AY, wDir, segLen, tube, tube * 1.15, {
          bevel: tube * 0.45,
          chip: 0.004,
          rng,
        });
      }
    };
    addTurn(0.39, -0.02, 0.058, 14, 0, 0.72);
    addTurn(0.36, 0.07, 0.052, 13, 0.28, 0.82);
    return mb.build();
  }, []);
  // Authentic 150 CE Roman ashlar quay masonry, waterline tidal footing, landing steps, riprap & oak fender pilings
  const { harbourQuayAshlarGeo, harbourQuayDarkGeo, harbourQuayTimberGeo } = useMemo(() => {
    const ashlar = new MeshBuilder();
    const dark = new MeshBuilder();
    const timber = new MeshBuilder();
    const rng = rngFrom(54121);
    const AX: V3 = [1, 0, 0];
    const AY: V3 = [0, 1, 0];
    const AZ: V3 = [0, 0, 1];

    const addStoneEdge = (
      mb: MeshBuilder,
      x0: number,
      z0: number,
      x1: number,
      z1: number,
      yTop: number,
      yBot: number,
      depth: number,
      outX: number,
      outZ: number,
      minLen: number,
      maxLen: number,
      toneBase: number
    ) => {
      const dx = x1 - x0;
      const dz = z1 - z0;
      const total = Math.hypot(dx, dz);
      const u: V3 = [dx / total, 0, dz / total];
      const w: V3 = [outX, 0, outZ];
      const h = (yTop - yBot) * 0.5;
      const cy = (yTop + yBot) * 0.5;
      let s = 0;
      while (s < total - 0.15) {
        const len = Math.min(total - s, minLen + rng() * (maxLen - minLen));
        const sm = s + len * 0.5;
        const proj = (rng() - 0.5) * 0.10;
        const yJit = (rng() - 0.5) * 0.05;
        const t = toneBase + (rng() - 0.5) * 0.18;
        mb.color = [t * 1.01, t * 0.96, t * 0.88];
        const px = x0 + u[0] * sm + outX * proj;
        const pz = z0 + u[2] * sm + outZ * proj;
        mb.chippedObox([px, cy + yJit, pz], u, AY, w, len * 0.492, h + (rng() - 0.5) * 0.025, depth * 0.5, {
          bevel: 0.06,
          chip: 0.026,
          rng,
        });
        s += len + 0.02;
      }
    };

    const addQuay = (cx: number, cz: number, sx: number, sz: number, seaDir: -1 | 1, withWestSteps: boolean) => {
      const xMin = cx - sx * 0.5;
      const xMax = cx + sx * 0.5;
      const zMin = cz - sz * 0.5;
      const zMax = cz + sz * 0.5;
      const seaX = seaDir < 0 ? xMin : xMax;
      const landX = seaDir < 0 ? xMax : xMin;

      // Upper coping course (irregular chipped limestone headers framing the stone quay deck at y = 1.38)
      addStoneEdge(ashlar, seaX - seaDir * 0.38, zMin, seaX - seaDir * 0.38, zMax, 1.44, 0.98, 0.86, seaDir, 0, 1.5, 2.5, 0.95);
      addStoneEdge(ashlar, xMin, zMin + 0.38, xMax, zMin + 0.38, 1.43, 0.96, 0.84, 0, -1, 1.6, 2.6, 0.92);
      addStoneEdge(ashlar, xMin, zMax - 0.38, xMax, zMax - 0.38, 1.43, 0.96, 0.84, 0, 1, 1.6, 2.6, 0.92);
      addStoneEdge(ashlar, landX + seaDir * 0.35, zMin, landX + seaDir * 0.35, zMax, 1.41, 0.98, 0.78, -seaDir, 0, 1.8, 2.8, 0.90);

      // Middle ashlar wall courses visible from boat & shoreline (y = 0.48..1.00)
      addStoneEdge(ashlar, seaX - seaDir * 0.28, zMin, seaX - seaDir * 0.28, zMax, 1.00, 0.48, 0.82, seaDir, 0, 1.4, 2.4, 0.82);
      addStoneEdge(ashlar, xMin, zMin + 0.28, xMax, zMin + 0.28, 0.98, 0.46, 0.82, 0, -1, 1.5, 2.5, 0.80);
      addStoneEdge(ashlar, xMin, zMax - 0.28, xMax, zMax - 0.28, 0.98, 0.46, 0.82, 0, 1, 1.5, 2.5, 0.80);

      // Stepped tidal waterline footing course (dark algae/spray-worn limestone y = -0.42..0.52)
      addStoneEdge(dark, seaX + seaDir * 0.14, zMin - 0.3, seaX + seaDir * 0.14, zMax + 0.3, 0.50, -0.42, 0.98, seaDir, 0, 1.3, 2.3, 0.70);
      addStoneEdge(dark, xMin - 0.2, zMin - 0.08, xMax + 0.2, zMin - 0.08, 0.48, -0.42, 0.94, 0, -1, 1.4, 2.4, 0.68);
      addStoneEdge(dark, xMin - 0.2, zMax + 0.08, xMax + 0.2, zMax + 0.08, 0.48, -0.42, 0.94, 0, 1, 1.4, 2.4, 0.68);

      // Irregular weathered limestone riprap boulders softening north/south corners into beach sand
      const cornerSpots: Array<[number, number]> = [
        [seaX + seaDir * 0.85, zMin - 0.65],
        [seaX + seaDir * 0.85, zMax + 0.65],
        [cx - 2.5, zMin - 0.75],
        [cx + 1.8, zMin - 0.85],
        [cx - 2.2, zMax + 0.75],
        [cx + 2.1, zMax + 0.80],
      ];
      for (const [bx, bz] of cornerSpots) {
        const cluster = 3 + Math.floor(rng() * 3);
        for (let k = 0; k < cluster; k++) {
          const rx = bx + (rng() - 0.5) * 3.4;
          const rz = bz + (rng() - 0.5) * 2.2;
          const sxR = 0.42 + rng() * 0.52;
          const syR = 0.28 + rng() * 0.36;
          const szR = 0.38 + rng() * 0.48;
          const yaw = rng() * Math.PI;
          const uDir: V3 = [Math.cos(yaw), 0, Math.sin(yaw)];
          const wDir: V3 = [-Math.sin(yaw), 0, Math.cos(yaw)];
          const t = 0.62 + rng() * 0.24;
          dark.color = [t * 1.02, t * 0.96, t * 0.86];
          dark.chippedObox([rx, 0.05 + rng() * 0.28, rz], uDir, AY, wDir, sxR, syR, szR, {
            bevel: 0.14,
            chip: 0.06,
            rng,
          });
        }
      }

      // Carved ashlar boat-landing steps (replaces floating precast slabs)
      if (withWestSteps) {
        for (let st = 0; st < 3; st++) {
          const sxPos = seaX + seaDir * (0.48 + st * 0.62);
          const yTop = 0.96 - st * 0.38;
          const yBot = st === 2 ? -0.45 : yTop - 0.46;
          addStoneEdge(ashlar, sxPos, 95.3, sxPos, 100.7, yTop, yBot, 0.72, seaDir, 0, 1.0, 1.5, 0.90 - st * 0.06);
        }
      }

      // Hand-hewn aged oak/cedar sea-fender pilings & horizontal waling timbers along sea berth
      const pileX = seaX + seaDir * 0.44;
      let pz = zMin + 2.4;
      let prevPileZ = -999;
      while (pz < zMax - 1.8) {
        const inSteps = withWestSteps && pz > 94.6 && pz < 101.4;
        const inSpur = withWestSteps && pz > 117.6 && pz < 122.4;
        if (!inSteps && !inSpur) {
          const topY = 1.58 + rng() * 0.48;
          const botY = -3.2;
          const r = 0.13 + rng() * 0.045;
          const leanX = (rng() - 0.5) * 0.06;
          const leanZ = (rng() - 0.5) * 0.06;
          const t = 0.62 + rng() * 0.26;
          timber.color = [t * 0.98, t * 0.84, t * 0.68];
          const uDir: V3 = [1, leanX, 0];
          const vDir: V3 = [-leanX, 1, -leanZ];
          const wDir: V3 = [0, leanZ, 1];
          timber.chippedObox(
            [pileX + (rng() - 0.5) * 0.08, (topY + botY) * 0.5, pz],
            uDir, vDir, wDir, r, (topY - botY) * 0.5, r,
            { bevel: r * 0.28, chip: 0.015, rng }
          );
          // Cross-tie stub anchoring piling back into quay coping
          timber.color = [t * 0.86, t * 0.72, t * 0.58];
          timber.chippedObox(
            [pileX - seaDir * 0.26, 1.16 + (rng() - 0.5) * 0.04, pz],
            AX, AY, AZ, 0.26, 0.08, 0.09, { bevel: 0.02, chip: 0.01, rng }
          );
          // Continuous horizontal waling timber spanning between adjacent pilings
          if (prevPileZ > -900 && pz - prevPileZ < 7.2) {
            const wz = (pz + prevPileZ) * 0.5;
            const wh = (pz - prevPileZ) * 0.52;
            for (const wy of [0.58, 1.12]) {
              const wt = 0.56 + rng() * 0.22;
              timber.color = [wt * 0.96, wt * 0.82, wt * 0.66];
              timber.chippedObox(
                [pileX + seaDir * 0.09, wy + (rng() - 0.5) * 0.03, wz],
                AX, AY, AZ, 0.065, 0.09, wh, { bevel: 0.018, chip: 0.01, rng }
              );
            }
          }
          prevPileZ = pz;
        } else {
          prevPileZ = -999;
        }
        pz += 4.6 + rng() * 1.4;
      }

      // Rustic hand-hewn Roman timber unloading spur projecting slightly into Western Harbour (z=118.2..121.8)
      if (withWestSteps) {
        const z0 = 118.3;
        const z1 = 121.7;
        const deckY = 1.16;
        const xCols = [seaX - 0.6, seaX - 2.9, seaX - 5.1];
        for (const px of xCols) {
          for (const pyz of [z0 + 0.35, z1 - 0.35]) {
            const topY = deckY + 0.42 + rng() * 0.35;
            const r = 0.135 + rng() * 0.03;
            const t = 0.60 + rng() * 0.24;
            timber.color = [t * 0.96, t * 0.82, t * 0.66];
            timber.chippedObox([px, (topY - 3.2) * 0.5, pyz], AX, AY, AZ, r, (topY + 3.2) * 0.5, r, {
              bevel: r * 0.25, chip: 0.014, rng,
            });
          }
          // Cross-cap beam
          timber.color = [0.64, 0.54, 0.42];
          timber.chippedObox([px, deckY - 0.12, (z0 + z1) * 0.5], AX, AY, AZ, 0.11, 0.11, 1.82, {
            bevel: 0.02, chip: 0.01, rng,
          });
        }
        // Longitudinal stringers
        for (const szPos of [z0 + 0.55, (z0 + z1) * 0.5, z1 - 0.55]) {
          timber.color = [0.58, 0.48, 0.36];
          timber.chippedObox([seaX - 2.65, deckY - 0.02, szPos], AX, AY, AZ, 2.75, 0.08, 0.10, {
            bevel: 0.016, chip: 0.01, rng,
          });
        }
        // Hand-hewn irregular timber deck planks (slight gap, jitter, varied warmth)
        let plX = seaX - 0.05;
        while (plX > seaX - 5.45) {
          const pw = 0.26 + rng() * 0.12;
          const pt = 0.66 + rng() * 0.28;
          timber.color = [pt * 1.00, pt * 0.85, pt * 0.66];
          timber.chippedObox(
            [plX - pw * 0.5, deckY + 0.065 + (rng() - 0.5) * 0.018, (z0 + z1) * 0.5 + (rng() - 0.5) * 0.12],
            AX, AY, AZ, pw * 0.47, 0.042, 1.72 + (rng() - 0.5) * 0.16,
            { bevel: 0.012, chip: 0.008, rng }
          );
          plX -= pw + 0.025;
        }
      }
    };

    addQuay(-71, 110, 14, 68, -1, true);
    addQuay(385, 25, 14, 56, 1, false);

    return {
      harbourQuayAshlarGeo: ashlar.build(),
      harbourQuayDarkGeo: dark.build(),
      harbourQuayTimberGeo: timber.build(),
    };
  }, []);
  const harbourAmphoraRef = useRef<THREE.InstancedMesh>(null);
  const harbourCrateRef = useRef<THREE.InstancedMesh>(null);
  const harbourBollardRef = useRef<THREE.InstancedMesh>(null);
  const harbourRopeRef = useRef<THREE.InstancedMesh>(null);
  const brazierGeo = useMemo(() => createBronzeBrazierGeometry(), []);
  const coalBedGeo = useMemo(() => createBrazierCoalBedGeometry(), []);
  const mausRoofGeo = useMemo(() => createWeatheredGableRoofGeometry(10.8, 8.0, 2.0, 0.42, 517), []);
  const mausPedGeo = useMemo(
    () => weatherGeometryVertices(createPedimentTriangleGeometry(7.7, 1.9, 0.48), 0.018, 0.018, 521),
    []
  );
  const geoDetail: 'balanced' | 'high' = qualityPreset === 'high' ? 'high' : 'balanced';
  const mausColBaseGeo = useMemo(() => createAtticBaseGeometry(geoDetail), [geoDetail]);
  const mausColShaftGeo = useMemo(() => createEntasisColumnShaftGeometry(3.22, geoDetail), [geoDetail]);
  const mausColCapGeo = useMemo(() => createCorinthianCapitalGeometry(0.46, geoDetail), [geoDetail]);
  useEffect(() => {
    return () => {
      mausColBaseGeo.dispose();
      mausColShaftGeo.dispose();
      mausColCapGeo.dispose();
    };
  }, [mausColBaseGeo, mausColShaftGeo, mausColCapGeo]);
  const mausPorticoRoofNS = useMemo(
    () => createSlopedTiledRoofSlabGeometry(40.4, 4.6, 0.85, 0.12, 0.24, 24, 6, 541),
    []
  );
  const mausPorticoRoofEW = useMemo(
    () => createSlopedTiledRoofSlabGeometry(40.0, 4.6, 0.85, 0.12, 0.24, 24, 6, 577),
    []
  );
  // Aged-cedar hand-hewn random plank ceiling soffit & organically varied tie-beams/purlins/corbels
  // under all 4 Balik Pazari portico roofs (matching Agora's timber framing with natural ancient variation)
  const mausTimberCeilingGeo = useMemo(() => {
    const mb = new MeshBuilder();
    const rng = rngFrom(91337);
    const AX: V3 = [1, 0, 0];
    const AY: V3 = [0, 1, 0];
    const AZ: V3 = [0, 0, 1];
    // Thin dark shadow backing strips at y=3.975 so plank gaps read deep without leaking terracotta
    const backStrips: Array<[number, number, number, number]> = [
      [0, -21.4, 39.2, 4.02],
      [0, 21.4, 39.2, 4.02],
      [-17.4, 0, 4.02, 39.2],
      [17.4, 0, 4.02, 39.2],
    ];
    for (const [cx, cz, sx, sz] of backStrips) {
      mb.color = [0.16, 0.13, 0.10];
      mb.chippedObox([cx, 3.975, cz], AX, AY, AZ, sx * 0.5, 0.012, sz * 0.5, { bevel: 0.005, chip: 0, rng });
    }
    const buildAislePlanks = (alongX: boolean, crossMin: number, crossMax: number, runMin: number, runMax: number) => {
      let c = crossMin;
      while (c < crossMax - 0.18) {
        const w = Math.min(crossMax - c, 0.30 + rng() * 0.14);
        const gap = 0.015 + rng() * 0.010;
        const cMid = c + w * 0.5;
        let r = runMin + (rng() > 0.35 ? -(0.6 + rng() * 1.8) : 0);
        while (r < runMax - 0.3) {
          const len = 2.6 + rng() * 2.8;
          const s0 = Math.max(runMin, r);
          const s1 = Math.min(runMax, r + len - 0.015);
          if (s1 - s0 > 0.25) {
            const sMid = (s0 + s1) * 0.5;
            const sLen = s1 - s0;
            const thick = 0.048 + rng() * 0.020;
            const py = 3.935 + (rng() - 0.5) * 0.022;
            const sh = 0.72 + rng() * 0.42;
            const tilt = (rng() - 0.5) * 0.008;
            // Always keep uAxis along +X and wAxis along +Z so (hx, hy, hz) match world (X, Y, Z)
            const uAxis: V3 = [1, tilt, 0];
            const vAxis: V3 = [0, 1, 0];
            const wAxis: V3 = [0, -tilt, 1];
            const warmDrift = rng() > 0.5 ? [sh * 1.08, sh * 0.96, sh * 0.82] : [sh * 0.98, sh * 0.94, sh * 0.88];
            mb.color = tint(warmDrift as V3, rng, 0.16);
            mb.chippedObox(
              alongX ? [sMid, py, cMid] : [cMid, py, sMid],
              uAxis,
              vAxis,
              wAxis,
              (alongX ? sLen : w - gap) * 0.5,
              thick * 0.5,
              (alongX ? w - gap : sLen) * 0.5,
              { bevel: 0.012, chip: 0.010, rng }
            );
          }
          r += len;
        }
        c += w;
      }
    };
    buildAislePlanks(true, -23.4, -19.4, -19.4, 19.4);
    buildAislePlanks(true, 19.4, 23.4, -19.4, 19.4);
    buildAislePlanks(false, -19.4, -15.4, -19.2, 19.2);
    buildAislePlanks(false, 15.4, 19.4, -19.2, 19.2);
    return mb.build();
  }, []);

  const mausTimberBeamsGeo = useMemo(() => {
    const mb = new MeshBuilder();
    const rng = rngFrom(94771);
    const buildAisleFraming = (alongX: boolean, aisleCenter: number, runMin: number, runMax: number) => {
      // Hand-hewn transverse tie-beams spaced organically (1.90–2.75 m bays)
      const beamPositions: number[] = [];
      let pos = runMin + 0.5 + rng() * 0.8;
      while (pos < runMax - 0.6) {
        beamPositions.push(pos);
        const bw = 0.19 + rng() * 0.09;
        const bh = 0.18 + rng() * 0.08;
        const by = 3.78 + (rng() - 0.5) * 0.036;
        const yaw = (rng() - 0.5) * 0.014;
        const pitch = (rng() - 0.5) * 0.010;
        const c = Math.cos(yaw), s = Math.sin(yaw);
        // Always keep uAxis along +X and wAxis along +Z so (hx, hy, hz) match world (X, Y, Z)
        const uAxis: V3 = [c, pitch, s];
        const vAxis: V3 = [0, 1, 0];
        const wAxis: V3 = [-s, -pitch, c];
        const sh = 0.50 + rng() * 0.34;
        mb.color = tint([sh * 1.06, sh * 0.92, sh * 0.78], rng, 0.15);
        mb.chippedObox(
          alongX ? [pos, by, aisleCenter] : [aisleCenter, by, pos],
          uAxis,
          vAxis,
          wAxis,
          (alongX ? bw : 3.96) * 0.5,
          bh * 0.5,
          (alongX ? 3.96 : bw) * 0.5,
          { bevel: 0.028, chip: 0.022, rng }
        );
        // Carved wooden corbel brackets tucked under ~75% of wall/arcade ends
        if (rng() < 0.75) {
          for (const side of [-1, 1]) {
            const cOff = aisleCenter + side * 1.68;
            const cSh = sh * (0.86 + rng() * 0.22);
            mb.color = tint([cSh * 1.04, cSh * 0.92, cSh * 0.78], rng, 0.14);
            mb.chippedObox(
              alongX ? [pos, by - bh * 0.62, cOff] : [cOff, by - bh * 0.62, pos],
              uAxis,
              vAxis,
              wAxis,
              (alongX ? bw * 0.92 : 0.44) * 0.5,
              0.09,
              (alongX ? 0.44 : bw * 0.92) * 0.5,
              { bevel: 0.022, chip: 0.016, rng }
            );
          }
        }
        pos += 1.9 + rng() * 0.85;
      }
      // Scarfed longitudinal purlins (2 lines per aisle built from overlapping 3.4–6.2 m segments)
      for (const lineOff of [-1.00, 1.00]) {
        let p = runMin;
        while (p < runMax - 0.3) {
          const segLen = Math.min(runMax - p, 3.4 + rng() * 2.8);
          const pMid = p + segLen * 0.5;
          const lat = aisleCenter + lineOff + (rng() - 0.5) * 0.12;
          const pw = 0.13 + rng() * 0.06;
          const ph = 0.12 + rng() * 0.04;
          const py = 3.86 + (rng() - 0.5) * 0.024;
          const tilt = (rng() - 0.5) * 0.008;
          const sh = 0.56 + rng() * 0.32;
          mb.color = tint([sh * 1.06, sh * 0.94, sh * 0.80], rng, 0.15);
          mb.chippedObox(
            alongX ? [pMid, py, lat] : [lat, py, pMid],
            [1, tilt, 0],
            [0, 1, 0],
            [0, -tilt, 1],
            (alongX ? segLen : pw) * 0.5,
            ph * 0.5,
            (alongX ? pw : segLen) * 0.5,
            { bevel: 0.018, chip: 0.014, rng }
          );
          p += segLen - 0.08;
        }
      }
      // Irregular wooden cross-noggins between purlins in ~35% of bays
      for (let i = 1; i < beamPositions.length; i++) {
        if (rng() > 0.35) continue;
        const mid = (beamPositions[i - 1] + beamPositions[i]) * 0.5 + (rng() - 0.5) * 0.35;
        const sh = 0.54 + rng() * 0.30;
        mb.color = tint([sh * 1.05, sh * 0.92, sh * 0.78], rng, 0.15);
        mb.chippedObox(
          alongX ? [mid, 3.865, aisleCenter + (rng() - 0.5) * 0.08] : [aisleCenter + (rng() - 0.5) * 0.08, 3.865, mid],
          [1, 0, 0],
          [0, 1, 0],
          [0, 0, 1],
          (alongX ? 0.14 : 1.94) * 0.5,
          0.065,
          (alongX ? 1.94 : 0.14) * 0.5,
          { bevel: 0.015, chip: 0.012, rng }
        );
      }
    };
    buildAisleFraming(true, -21.4, -19.2, 19.2);
    buildAisleFraming(true, 21.4, -19.2, 19.2);
    buildAisleFraming(false, -17.4, -19.2, 19.2);
    buildAisleFraming(false, 17.4, -19.2, 19.2);
    return mb.build();
  }, []);

  // 4 solid square corner piers matching the exact ashlar material (kit.limestoneWall) of the arches
  const mausCornerPiersGeo = useMemo(
    () =>
      mergeBeveledBoxes([
        { pos: [-15.4, 0.16 + 3.55 * 0.5, -19.4], size: [1.02, 3.55, 1.02], bevel: 0.08 },
        { pos: [15.4, 0.16 + 3.55 * 0.5, -19.4], size: [1.02, 3.55, 1.02], bevel: 0.08 },
        { pos: [-15.4, 0.16 + 3.55 * 0.5, 19.4], size: [1.02, 3.55, 1.02], bevel: 0.08 },
        { pos: [15.4, 0.16 + 3.55 * 0.5, 19.4], size: [1.02, 3.55, 1.02], bevel: 0.08 },
      ]),
    []
  );
  const mausStoneworkGeo = useMemo(() => {
    const mb = new MeshBuilder();
    const rng = rngFrom(81937);
    const AX: V3 = [1, 0, 0];
    const AY: V3 = [0, 1, 0];
    const AZ: V3 = [0, 0, 1];
    const addBlock = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, toneShift = 0, bev = 0.036, chip = 0.028) => {
      const sh = Math.max(0.82, Math.min(1.02, 0.88 + rng() * 0.12 + toneShift * 0.5));
      mb.color = tint([sh * 1.01, sh * 0.98, sh * 0.92], rng, 0.06);
      mb.chippedObox([cx, cy, cz], AX, AY, AZ, sx * 0.5, sy * 0.5, sz * 0.5, {
        bevel: Math.min(bev, sx * 0.22, sy * 0.28, sz * 0.22),
        chip: Math.min(chip, sx * 0.16, sy * 0.22, sz * 0.16),
        jitter: 0.011,
        rng,
      });
    };
    const addRow = (
      x0: number,
      z0: number,
      x1: number,
      z1: number,
      cy: number,
      sy: number,
      thick: number,
      targetLen: number,
      toneShift = 0,
      bev = 0.034
    ) => {
      const dx = x1 - x0;
      const dz = z1 - z0;
      const len = Math.hypot(dx, dz);
      const count = Math.max(1, Math.round(len / targetLen));
      const isAlongX = Math.abs(dx) >= Math.abs(dz);
      for (let i = 0; i < count; i++) {
        const t = (i + 0.5) / count;
        const px = x0 + dx * t;
        const pz = z0 + dz * t;
        const seg = len / count - 0.022;
        addBlock(
          px,
          cy + (rng() - 0.5) * 0.01,
          pz,
          isAlongX ? seg : thick,
          sy,
          isAlongX ? thick : seg,
          toneShift,
          bev,
          bev * 0.85
        );
      }
    };

    // 1. All 6 Corinthian column floor plinths (y = 2.16..2.38) & ceiling abaci (y = 6.27..6.43)
    const cols: Array<[number, number]> = [
      [4.4, -2.7], [4.4, -0.9], [4.4, 0.9], [4.4, 2.7], [2.4, -2.7], [2.4, 2.7],
    ];
    for (const [cx, cz] of cols) {
      addBlock(cx, 2.25, cz, 0.84, 0.18, 0.84, 0.04, 0.032, 0.024);
      addBlock(cx, 2.36, cz, 0.76, 0.04, 0.76, 0.05, 0.014, 0.012);
      addBlock(cx, 6.32, cz, 0.82, 0.10, 0.82, 0.04, 0.022, 0.018);
      addBlock(cx, 6.40, cz, 0.90, 0.06, 0.90, 0.05, 0.018, 0.014);
    }

    // 2. Segmented podium top paving slabs (y = 2.02..2.16) — staggered grid eliminating flat slab plank
    for (let r = 0; r < 7; r++) {
      const zCenter = -3.65 + r * 1.217;
      const zLen = 1.19;
      const colsN = r % 2 === 0 ? 9 : 8;
      const xStart = -6.0;
      const span = 12.0;
      for (let c = 0; c < colsN; c++) {
        const w = span / colsN - 0.026;
        const xCenter = xStart + (c + 0.5) * (span / colsN);
        addBlock(xCenter, 2.09 + (rng() - 0.5) * 0.01, zCenter, w, 0.14, zLen, -0.02, 0.028, 0.022);
      }
    }
    // Podium base plinth courses (y = 0.16..0.54) & projecting corner quoins
    addRow(-6.1, -4.3, 6.1, -4.3, 0.35, 0.38, 0.52, 1.35, -0.05, 0.04);
    addRow(-6.1, 4.3, 6.1, 4.3, 0.35, 0.38, 0.52, 1.35, -0.05, 0.04);
    addRow(-6.1, -4.1, -6.1, 4.1, 0.35, 0.38, 0.52, 1.35, -0.05, 0.04);
    addRow(6.1, -4.1, 6.1, 4.1, 0.35, 0.38, 0.52, 1.35, -0.05, 0.04);
    for (const qx of [-5.85, 5.85]) {
      for (const qz of [-4.05, 4.05]) {
        for (let k = 0; k < 3; k++) {
          addBlock(qx, 0.72 + k * 0.44, qz, k % 2 === 0 ? 0.88 : 0.72, 0.42, k % 2 === 0 ? 0.72 : 0.88, -0.02, 0.036, 0.03);
        }
      }
    }

    // 3. Segmented chipped entablature & coffered pronaos stone ceiling (y = 6.43..7.16)
    // Column-to-column architrave beams
    addRow(4.4, -3.45, 4.4, 3.45, 6.58, 0.30, 0.72, 1.80, 0.02, 0.032);
    addRow(-5.05, -3.45, -5.05, 3.45, 6.58, 0.30, 0.72, 1.80, 0.02, 0.032);
    addRow(-5.2, -3.1, 4.8, -3.1, 6.58, 0.30, 0.72, 1.75, 0.02, 0.032);
    addRow(-5.2, 3.1, 4.8, 3.1, 6.58, 0.30, 0.72, 1.75, 0.02, 0.032);
    // Interior pronaos cross-beams & recessed coffered ceiling slabs
    addRow(2.4, -2.9, 2.4, 2.9, 6.57, 0.28, 0.48, 1.80, 0.0, 0.028);
    addRow(1.0, -0.9, 4.2, -0.9, 6.58, 0.24, 0.38, 1.60, 0.0, 0.024);
    addRow(1.0, 0.9, 4.2, 0.9, 6.58, 0.24, 0.38, 1.60, 0.0, 0.024);
    for (const bx of [1.72, 3.40]) {
      for (const bz of [-1.85, 0.0, 1.85]) {
        addBlock(bx, 6.69, bz, 1.48, 0.14, 1.62, -0.06, 0.022, 0.016);
      }
    }
    // Solid upper frieze backing slab + segmented frieze blocks & dentils
    addRow(4.8, -3.35, 4.8, 3.35, 6.86, 0.22, 0.62, 1.35, 0.01, 0.028);
    addRow(-4.8, -3.35, -4.8, 3.35, 6.86, 0.22, 0.62, 1.35, 0.01, 0.028);
    addRow(-4.95, -3.15, 4.95, -3.15, 6.86, 0.22, 0.62, 1.35, 0.01, 0.028);
    addRow(-4.95, 3.15, 4.95, 3.15, 6.86, 0.22, 0.62, 1.35, 0.01, 0.028);
    for (let dz = -3.1; dz <= 3.11; dz += 0.36) {
      addBlock(5.16, 6.94, dz, 0.16, 0.10, 0.18, 0.04, 0.012, 0.01);
      addBlock(-5.16, 6.94, dz, 0.16, 0.10, 0.18, 0.04, 0.012, 0.01);
    }
    for (let dx = -4.9; dx <= 4.91; dx += 0.38) {
      addBlock(dx, 6.94, -3.52, 0.18, 0.10, 0.16, 0.04, 0.012, 0.01);
      addBlock(dx, 6.94, 3.52, 0.18, 0.10, 0.16, 0.04, 0.012, 0.01);
    }
    // Projecting segmented cornice coping blocks (y = 6.96..7.16)
    addRow(5.12, -3.72, 5.12, 3.72, 7.06, 0.20, 0.72, 1.15, 0.04, 0.03);
    addRow(-5.12, -3.72, -5.12, 3.72, 7.06, 0.20, 0.72, 1.15, 0.04, 0.03);
    addRow(-5.3, -3.52, 5.3, -3.52, 7.06, 0.20, 0.72, 1.15, 0.04, 0.03);
    addRow(-5.3, 3.52, 5.3, 3.52, 7.06, 0.20, 0.72, 1.15, 0.04, 0.03);

    // 4. Segmented chipped stone treads for all 8 eastern stairs + cheek-wall copings
    for (let i = 0; i < 8; i++) {
      const stepY = 0.26 + i * 0.24;
      const stepX = 8.45 - i * 0.38;
      const count = i % 2 === 0 ? 6 : 5;
      for (let s = 0; s < count; s++) {
        const w = 6.8 / count - 0.024;
        const sz = -3.4 + (s + 0.5) * (6.8 / count);
        addBlock(stepX, stepY + (rng() - 0.5) * 0.012, sz, 0.42, 0.24, w, -0.02, 0.032, 0.026);
      }
    }
    for (const cz of [-3.8, 3.8]) {
      addRow(5.55, cz, 8.65, cz, 2.12, 0.16, 0.84, 1.05, 0.02, 0.028);
    }

    // 5. Segmented inner courtyard arcade entablature blocks (y = 3.70..3.98) & curb blocks
    addRow(-15.92, -19.4, 15.92, -19.4, 3.84, 0.28, 1.04, 1.45, 0.02, 0.035);
    addRow(-15.92, 19.4, 15.92, 19.4, 3.84, 0.28, 1.04, 1.45, 0.02, 0.035);
    addRow(-15.4, -19.6, -15.4, 19.6, 3.84, 0.28, 1.04, 1.45, 0.02, 0.035);
    addRow(15.4, -19.6, 15.4, -2.2, 3.84, 0.28, 1.04, 1.45, 0.02, 0.035);
    addRow(15.4, 2.2, 15.4, 19.6, 3.84, 0.28, 1.04, 1.45, 0.02, 0.035);

    addRow(-15.9, -19.65, 15.9, -19.65, 0.20, 0.08, 0.36, 1.55, -0.02, 0.022);
    addRow(-15.9, 19.65, 15.9, 19.65, 0.20, 0.08, 0.36, 1.55, -0.02, 0.022);
    addRow(-15.65, -19.7, -15.65, 19.7, 0.20, 0.08, 0.36, 1.55, -0.02, 0.022);
    addRow(15.65, -19.7, 15.65, 19.7, 0.20, 0.08, 0.36, 1.55, -0.02, 0.022);

    // 6. Cella doorway jamb/lintel blocks, cella corner quoins & East Entry Portal caps/lintel blocks
    for (const jz of [-1.12, 1.12]) {
      for (let k = 0; k < 5; k++) {
        addBlock(1.05, 2.48 + k * 0.56, jz, 0.38, 0.54, 0.34, 0.03, 0.026, 0.022);
      }
    }
    addRow(1.06, -1.5, 1.06, 1.5, 5.24, 0.34, 0.54, 1.02, 0.03, 0.03);
    for (const qx of [-4.95, 0.95]) {
      for (const qz of [-3.05, 3.05]) {
        for (let k = 0; k < 8; k++) {
          const alt = k % 2 === 0;
          addBlock(qx, 2.42 + k * 0.50, qz, alt ? 0.62 : 0.48, 0.48, alt ? 0.48 : 0.62, 0.01, 0.034, 0.028);
        }
      }
    }
    // East Entry Portal pier caps & pediment lintel (in mausoleum local coords at x = 19.8, baseY = 0.16)
    for (const pz of [-2.35, 2.35]) {
      addBlock(19.8, 4.58, pz, 1.82, 0.28, 1.62, 0.02, 0.038, 0.03);
    }
    addRow(19.8, -3.45, 19.8, 3.45, 4.84, 0.42, 1.90, 1.38, 0.02, 0.038);

    return mb.build();
  }, []);
  const aqArchGeo = useMemo(
    () => weatherGeometryVertices(createRomanArchBayGeometry(9.0, 2.0, 7.4, 9.2, 1.6), 0.020, 0.020, 613),
    []
  );
  const mausArchGeo = useMemo(
    () => weatherGeometryVertices(createRomanArchBayGeometry(4.0, 0.85, 2.85, 3.55, 0.72), 0.018, 0.018, 593),
    []
  );
  const mausImbrexGeo = useMemo(() => new THREE.CylinderGeometry(0.11, 0.125, 0.72, 6, 1, false, 0, Math.PI), []);
  const mausTalusGeo = useMemo(() => createDisplacedBoulderGeometry(257), []);

  // Instanced 4-sided inner courtyard arches (35 bays, 1 draw call), 6 Corinthian columns,
  // weathered ridge/eave imbrex cover tiles & grounded talus stones
  const mausArchRef = useRef<THREE.InstancedMesh>(null);
  const mausBaseRef = useRef<THREE.InstancedMesh>(null);
  const mausShaftRef = useRef<THREE.InstancedMesh>(null);
  const mausCapRef = useRef<THREE.InstancedMesh>(null);
  const mausRoofTileRef = useRef<THREE.InstancedMesh>(null);
  const mausTalusRef = useRef<THREE.InstancedMesh>(null);

  const mausRoofTileItems = useMemo(() => {
    const rng = rngFrom(61877);
    const items: Array<{ x: number; y: number; z: number; rx: number; ry: number; rz: number; sx: number; sy: number; sz: number; tone: [number, number, number] }> = [];
    const pushTile = (x: number, y: number, z: number, ry: number, tilt: number) => {
      const shade = 0.68 + rng() * 0.34;
      items.push({
        x: x + (rng() - 0.5) * 0.06,
        y: y + (rng() - 0.5) * 0.035,
        z: z + (rng() - 0.5) * 0.06,
        rx: tilt + (rng() - 0.5) * 0.08,
        ry: ry + (rng() - 0.5) * 0.09,
        rz: (rng() - 0.5) * 0.09,
        sx: 0.92 + rng() * 0.24,
        sy: 0.85 + rng() * 0.32,
        sz: 0.9 + rng() * 0.22,
        tone: [shade * 1.06, shade * 0.94, shade * 0.84],
      });
    };
    // Uneven ridge cap tiles seated tightly along temple roof ridge (y = 9.14)
    for (let i = -5; i <= 5; i++) {
      pushTile(i * 0.98, 9.14, 0, Math.PI / 2, Math.PI / 2);
    }
    return items;
  }, []);

  const mausTalusItems = useMemo(() => {
    const rng = rngFrom(64123);
    const out: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; rx: number; ry: number; rz: number; tone: number }> = [];
    // Naturally clustered angular pale Carian limestone footing stones tucked tight against walls & corners
    const clusters: Array<{ side: number; center: number; count: number }> = [
      { side: 0, center: -21.5, count: 5 },
      { side: 0, center: 6.5, count: 4 },
      { side: 0, center: 20.5, count: 5 },
      { side: 2, center: -18.5, count: 5 },
      { side: 2, center: 14.0, count: 4 },
      { side: 3, center: -14.5, count: 4 },
      { side: 3, center: 16.5, count: 5 },
      { side: 1, center: -16.5, count: 4 },
    ];
    for (const cl of clusters) {
      for (let j = 0; j < cl.count; j++) {
        const along = cl.center + (rng() - 0.5) * 3.8;
        const inset = 0.16 + rng() * 0.42;
        const x = cl.side === 0 ? -20.05 - inset : cl.side === 1 ? 20.05 + inset : along;
        const z = cl.side === 2 ? -24.05 - inset : cl.side === 3 ? 24.05 + inset : along;
        if (cl.side === 1 && Math.abs(z) < 5.0) continue;
        const sc = 0.24 + rng() * 0.34;
        out.push({
          x,
          y: -0.02 + sc * 0.10,
          z,
          sx: sc * (1.05 + rng() * 0.55),
          sy: sc * (0.30 + rng() * 0.20),
          sz: sc * (0.85 + rng() * 0.50),
          rx: (rng() - 0.5) * 0.18,
          ry: rng() * Math.PI * 2,
          rz: (rng() - 0.5) * 0.18,
          tone: 0.86 + rng() * 0.16,
        });
      }
    }
    return out;
  }, []);

  const mausArchTransforms = useMemo(() => {
    const list: Array<{ x: number; z: number; rotY: number; scaleX: number }> = [];
    // North & South: 8 bays spanning exact x ∈ [-15.4, +15.4] (bayW = 3.85 m)
    const nsBayW = 30.8 / 8;
    const nsScale = nsBayW / 4.0;
    for (let i = 0; i < 8; i++) {
      const x = -15.4 + (i + 0.5) * nsBayW;
      list.push({ x, z: -19.4, rotY: 0, scaleX: nsScale });
      list.push({ x, z: 19.4, rotY: 0, scaleX: nsScale });
    }
    // West & East: 9 bays spanning exact z ∈ [-19.4, +19.4] (bayW = 4.311 m); omit center bay i=4 on East portal
    const ewBayW = 38.8 / 9;
    const ewScale = ewBayW / 4.0;
    for (let i = 0; i < 9; i++) {
      const z = -19.4 + (i + 0.5) * ewBayW;
      list.push({ x: -15.4, z, rotY: Math.PI / 2, scaleX: ewScale });
      if (i !== 4) {
        list.push({ x: 15.4, z, rotY: Math.PI / 2, scaleX: ewScale });
      }
    }
    return list;
  }, []);

  const mausColPositions = useMemo(
    () => [
      { x: 4.4, z: -2.7 },
      { x: 4.4, z: -0.9 },
      { x: 4.4, z: 0.9 },
      { x: 4.4, z: 2.7 },
      { x: 2.4, z: -2.7 },
      { x: 2.4, z: 2.7 },
    ],
    []
  );

  useEffect(() => {
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    const rng = rngFrom(71231);
    if (mausArchRef.current) {
      mausArchTransforms.forEach((t, i) => {
        dummy.position.set(t.x, 0.16 + (rng() - 0.5) * 0.012, t.z);
        dummy.rotation.set((rng() - 0.5) * 0.004, t.rotY + (rng() - 0.5) * 0.004, (rng() - 0.5) * 0.004);
        dummy.scale.set(t.scaleX, 1, 1);
        dummy.updateMatrix();
        mausArchRef.current!.setMatrixAt(i, dummy.matrix);
        const shade = 0.80 + rng() * 0.24;
        color.setRGB(shade * 1.02, shade * 0.99, shade * 0.93);
        mausArchRef.current!.setColorAt(i, color);
      });
      mausArchRef.current.instanceMatrix.needsUpdate = true;
      if (mausArchRef.current.instanceColor) mausArchRef.current.instanceColor.needsUpdate = true;
      mausArchRef.current.computeBoundingSphere();
    }
    const baseM = mausBaseRef.current;
    const shaftM = mausShaftRef.current;
    const capM = mausCapRef.current;
    mausColPositions.forEach((c, i) => {
      const ySettle = (rng() - 0.5) * 0.024;
      const tiltX = (rng() - 0.5) * 0.012;
      const tiltZ = (rng() - 0.5) * 0.012;
      const shade = 0.76 + rng() * 0.16;
      color.setRGB(shade * 1.01, shade * 0.99, shade * 0.95);
      if (baseM) {
        dummy.position.set(c.x, 2.38 + ySettle, c.z);
        dummy.rotation.set(tiltX, 0, tiltZ);
        dummy.scale.set(0.88, 0.92, 0.88);
        dummy.updateMatrix();
        baseM.setMatrixAt(i, dummy.matrix);
        baseM.setColorAt(i, color);
      }
      if (shaftM) {
        dummy.position.set(c.x, 2.65 + ySettle, c.z);
        dummy.rotation.set(tiltX, 0, tiltZ);
        dummy.scale.set(0.86, 1, 0.86);
        dummy.updateMatrix();
        shaftM.setMatrixAt(i, dummy.matrix);
        shaftM.setColorAt(i, color);
      }
      if (capM) {
        dummy.position.set(c.x, 5.87 + ySettle, c.z);
        dummy.rotation.set(tiltX, 0, tiltZ);
        dummy.scale.set(0.88, 1, 0.88);
        dummy.updateMatrix();
        capM.setMatrixAt(i, dummy.matrix);
        capM.setColorAt(i, color);
      }
    });
    for (const m of [baseM, shaftM, capM]) {
      if (m) {
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
        m.computeBoundingSphere();
      }
    }
    if (mausRoofTileRef.current) {
      mausRoofTileItems.forEach((it, i) => {
        dummy.position.set(it.x, it.y, it.z);
        dummy.rotation.set(it.rx, it.ry, it.rz);
        dummy.scale.set(it.sx, it.sy, it.sz);
        dummy.updateMatrix();
        mausRoofTileRef.current!.setMatrixAt(i, dummy.matrix);
        color.setRGB(it.tone[0], it.tone[1], it.tone[2]);
        mausRoofTileRef.current!.setColorAt(i, color);
      });
      mausRoofTileRef.current.instanceMatrix.needsUpdate = true;
      if (mausRoofTileRef.current.instanceColor) mausRoofTileRef.current.instanceColor.needsUpdate = true;
      mausRoofTileRef.current.computeBoundingSphere();
    }
    if (mausTalusRef.current) {
      mausTalusItems.forEach((it, i) => {
        dummy.position.set(it.x, it.y, it.z);
        dummy.rotation.set(it.rx, it.ry, it.rz);
        dummy.scale.set(it.sx, it.sy, it.sz);
        dummy.updateMatrix();
        mausTalusRef.current!.setMatrixAt(i, dummy.matrix);
        color.setRGB(it.tone * 1.02, it.tone * 0.98, it.tone * 0.90);
        mausTalusRef.current!.setColorAt(i, color);
      });
      mausTalusRef.current.instanceMatrix.needsUpdate = true;
      if (mausTalusRef.current.instanceColor) mausTalusRef.current.instanceColor.needsUpdate = true;
      mausTalusRef.current.computeBoundingSphere();
    }
  }, [mausArchTransforms, mausColPositions, mausRoofTileItems, mausTalusItems, isRoman]);
  // Stage 7: Instanced harbour waterfront dressing (clusters W & E quays into 4 lean draw calls)
  const harbourAmphoraItems = useMemo<Array<[number, number, number, number, number, number, number]>>(
    () => [
      // Western Harbour north quay cluster (clear of stepped landing z ∈ [95, 102])
      [-67.5, 1.35, 86.2, 0.05, 0.4, 0.03, 1.06],
      [-67.0, 1.35, 86.8, -0.06, 1.7, 0.04, 0.92],
      [-67.9, 1.35, 87.0, 0.03, 2.8, -0.05, 0.98],
      [-68.3, 1.35, 86.3, -0.04, 0.9, 0.06, 0.88],
      [-67.5, 1.35, 91.0, 0.02, 1.2, -0.02, 1.02],
      [-67.1, 1.35, 91.6, -0.05, 2.3, 0.03, 0.94],
      [-68.0, 1.35, 91.5, 0.06, 0.6, -0.04, 1.09],
      [-67.6, 1.35, 92.2, -0.03, 1.9, 0.02, 0.90],
      // Western Harbour mid-south quay clusters
      [-68.2, 1.35, 118.4, 0.04, 0.8, 0.03, 1.04],
      [-67.6, 1.35, 118.9, -0.05, 2.1, -0.04, 0.93],
      [-67.8, 1.35, 126.0, 0.03, 1.5, 0.04, 1.12],
      [-67.2, 1.35, 126.7, -0.04, 2.9, -0.03, 0.96],
      [-68.3, 1.35, 126.6, 0.05, 0.2, 0.05, 0.89],
      [-67.7, 1.35, 134.8, -0.03, 1.1, 0.03, 1.01],
      [-67.1, 1.35, 135.4, 0.04, 2.5, -0.05, 0.91],
      [-68.1, 1.35, 135.5, -0.06, 0.7, 0.04, 1.07],
      // Eastern Harbour quay clusters
      [381.4, 1.35, 12.0, 0.04, 0.9, -0.03, 1.05],
      [381.9, 1.35, 12.6, -0.05, 2.2, 0.04, 0.92],
      [382.5, 1.35, 12.1, 0.03, 1.4, -0.04, 0.97],
      [381.6, 1.35, 13.2, -0.04, 0.3, 0.03, 0.88],
      [382.2, 1.35, 38.0, 0.05, 1.8, 0.02, 1.08],
      [382.8, 1.35, 38.6, -0.03, 0.7, -0.05, 0.94],
      [381.9, 1.35, 38.9, 0.04, 2.7, 0.03, 0.99],
      [382.4, 1.35, 28.4, -0.04, 1.3, 0.04, 1.02],
      [381.8, 1.35, 29.0, 0.06, 2.4, -0.03, 0.89],
      [382.5, 1.35, 29.4, -0.03, 0.5, 0.02, 0.95],
    ],
    []
  );
  const harbourCrateItems = useMemo<Array<[number, number, number, number, number]>>(
    () => [
      [-71.5, 1.83, 88.0, 0.08, 1.0],
      [-72.8, 1.83, 89.1, 0.42, 0.92],
      [-71.9, 2.68, 88.4, -0.18, 0.76],
      [-71.2, 1.83, 130.0, 0.78, 1.02],
      [-72.5, 1.83, 131.2, 0.24, 0.88],
      [-70.8, 1.83, 117.5, -0.35, 0.94],
      [382.0, 1.83, 18.0, 0.05, 0.98],
      [383.2, 1.83, 19.1, 0.36, 0.88],
    ],
    []
  );
  const harbourBollardItems = useMemo<Array<[number, number, number]>>(
    () => [
      [-76.8, 1.71, 84], [-76.8, 1.71, 97], [-76.8, 1.71, 110], [-76.8, 1.71, 123], [-76.8, 1.71, 136],
      [390.6, 1.71, 5], [390.6, 1.71, 15], [390.6, 1.71, 25], [390.6, 1.71, 35], [390.6, 1.71, 45],
    ],
    []
  );
  const harbourRopeItems = useMemo<Array<[number, number, number]>>(
    () => [
      [-76.8, 1.43, 84], [-76.8, 1.43, 110], [-76.8, 1.43, 136],
      [390.6, 1.43, 15], [390.6, 1.43, 35],
    ],
    []
  );

  useEffect(() => {
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    const rng = rngFrom(51907);
    if (harbourAmphoraRef.current) {
      harbourAmphoraItems.forEach(([x, y, z, rx, ry, rz, sc], i) => {
        dummy.position.set(x, y, z);
        dummy.rotation.set(rx, ry, rz);
        dummy.scale.set(sc, sc * (0.94 + rng() * 0.14), sc);
        dummy.updateMatrix();
        harbourAmphoraRef.current!.setMatrixAt(i, dummy.matrix);
        const t = 0.84 + rng() * 0.24;
        color.setRGB(t * 1.04, t * 0.94, t * 0.86);
        harbourAmphoraRef.current!.setColorAt(i, color);
      });
      harbourAmphoraRef.current.instanceMatrix.needsUpdate = true;
      if (harbourAmphoraRef.current.instanceColor) harbourAmphoraRef.current.instanceColor.needsUpdate = true;
      harbourAmphoraRef.current.computeBoundingSphere();
    }
    if (harbourCrateRef.current) {
      harbourCrateItems.forEach(([x, y, z, ry, sc], i) => {
        dummy.position.set(x, y, z);
        dummy.rotation.set(0, ry, 0);
        dummy.scale.set(sc, sc, sc * (0.92 + rng() * 0.16));
        dummy.updateMatrix();
        harbourCrateRef.current!.setMatrixAt(i, dummy.matrix);
      });
      harbourCrateRef.current.instanceMatrix.needsUpdate = true;
      harbourCrateRef.current.computeBoundingSphere();
    }
    if (harbourBollardRef.current) {
      harbourBollardItems.forEach(([x, y, z], i) => {
        dummy.position.set(x, y, z);
        dummy.rotation.set((rng() - 0.5) * 0.03, rng() * Math.PI * 2, (rng() - 0.5) * 0.03);
        dummy.scale.set(1, 0.96 + rng() * 0.08, 1);
        dummy.updateMatrix();
        harbourBollardRef.current!.setMatrixAt(i, dummy.matrix);
      });
      harbourBollardRef.current.instanceMatrix.needsUpdate = true;
      harbourBollardRef.current.computeBoundingSphere();
    }
    if (harbourRopeRef.current) {
      harbourRopeItems.forEach(([x, y, z], i) => {
        dummy.position.set(x, y, z);
        dummy.rotation.set(0, i * 0.9, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        harbourRopeRef.current!.setMatrixAt(i, dummy.matrix);
      });
      harbourRopeRef.current.instanceMatrix.needsUpdate = true;
      harbourRopeRef.current.computeBoundingSphere();
    }
  }, [harbourAmphoraItems, harbourCrateItems, harbourBollardItems, harbourRopeItems, isRoman, showD]);

  const eastMoleGeo = useMemo(
    () =>
      createTrapezoidalMoleGeometry(
        HARBOUR_MOLE_METRICS.eastMoleLengthAboveWater,
        HARBOUR_MOLE_METRICS.moleBaseWidth,
        HARBOUR_MOLE_METRICS.eastMoleTopWidth,
        4.65
      ),
    []
  );
  const eastMoleAbutGeo = useMemo(
    () => createTrapezoidalMoleGeometry(24, HARBOUR_MOLE_METRICS.moleBaseWidth, HARBOUR_MOLE_METRICS.eastMoleTopWidth, 4.65),
    []
  );
  const westMoleMarineLen = useMemo(
    () =>
      Math.hypot(
        HARBOUR_MOLE_METRICS.westMoleTipX - HARBOUR_MOLE_METRICS.westMoleStartX,
        HARBOUR_MOLE_METRICS.westMoleTipZ - HARBOUR_MOLE_METRICS.westMoleStartZ
      ),
    []
  );
  const westMoleAngleY = useMemo(
    () =>
      -Math.atan2(
        HARBOUR_MOLE_METRICS.westMoleTipZ - HARBOUR_MOLE_METRICS.westMoleStartZ,
        HARBOUR_MOLE_METRICS.westMoleTipX - HARBOUR_MOLE_METRICS.westMoleStartX
      ),
    []
  );
  const westMoleGeo = useMemo(
    () =>
      createTrapezoidalMoleGeometry(
        westMoleMarineLen,
        HARBOUR_MOLE_METRICS.moleBaseWidth,
        6.0,
        4.65
      ),
    [westMoleMarineLen]
  );
  const westMoleAbutGeo = useMemo(
    () => createTrapezoidalMoleGeometry(32, HARBOUR_MOLE_METRICS.moleBaseWidth, 6.0, 4.65),
    []
  );

  useEffect(() => {
    return () => {
      wallLowerGeos.forEach((w) => w.geo.dispose());
      wallUpperGeos.forEach((w) => w.geo.dispose());
      mergedWallLowerGeo?.dispose();
      mergedWallUpperGeo?.dispose();
      bastionRoofGeo.dispose();
      warehouseRoofGeo.dispose();
      warehousePedGeo.dispose();
      amphoraGeo.dispose();
      harbourCrateGeo.dispose();
      harbourBollardGeo.dispose();
      harbourRopeGeo.dispose();
      harbourQuayAshlarGeo.dispose();
      harbourQuayDarkGeo.dispose();
      harbourQuayTimberGeo.dispose();
      brazierGeo.dispose();
      coalBedGeo.dispose();
      mausRoofGeo.dispose();
      mausPedGeo.dispose();
      mausPorticoRoofNS.dispose();
      mausPorticoRoofEW.dispose();
      mausTimberCeilingGeo?.dispose();
      mausTimberBeamsGeo?.dispose();
      mausCornerPiersGeo?.dispose();
      mausStoneworkGeo.dispose();
      aqArchGeo.dispose();
      mausArchGeo.dispose();
      mausImbrexGeo.dispose();
      mausTalusGeo.dispose();
      eastMoleGeo.dispose();
      eastMoleAbutGeo.dispose();
      westMoleGeo.dispose();
      westMoleAbutGeo.dispose();
    };
  }, [
    wallLowerGeos,
    wallUpperGeos,
    mergedWallLowerGeo,
    mergedWallUpperGeo,
    bastionRoofGeo,
    warehouseRoofGeo,
    warehousePedGeo,
    amphoraGeo,
    harbourCrateGeo,
    harbourBollardGeo,
    harbourRopeGeo,
    harbourQuayAshlarGeo,
    harbourQuayDarkGeo,
    harbourQuayTimberGeo,
    brazierGeo,
    coalBedGeo,
    mausRoofGeo,
    mausPedGeo,
    mausPorticoRoofNS,
    mausPorticoRoofEW,
    mausTimberCeilingGeo,
    mausTimberBeamsGeo,
    mausCornerPiersGeo,
    mausStoneworkGeo,
    aqArchGeo,
    mausArchGeo,
    mausImbrexGeo,
    mausTalusGeo,
    eastMoleGeo,
    eastMoleAbutGeo,
    westMoleGeo,
    westMoleAbutGeo,
  ]);

  return (
    <group name="fortifications-and-harbours">
      {/* Peninsula City Walls (WAL-01..10, E35): 2.0 m wide curtains, piece-specific East Gate / T.01 / T.02 / T.03 & Isthmus Gate */}
      {isRoman && (
        <group name="feature-walls" onClick={select('walls-peninsula')}>
          {/* Lower surviving 2.80 m masonry courses (B): merged ribbon on balanced/low (1 dc); ashlar LOD on High */}
          {qualityPreset === 'high' ? (
            wallLowerGeos.map((w, i) => (
              <AshlarWallLod
                key={w.id}
                index={i}
                part="lower"
                ribbon={w.geo}
                farMaterial={mat(kit.limestoneWall, 'B')}
                nearMaterial={mat(kit.masonryLimestone, 'B')}
                nearDist={150 * geoLodScale}
              />
            ))
          ) : mergedWallLowerGeo ? (
            <mesh
              geometry={mergedWallLowerGeo}
              castShadow
              receiveShadow
              material={mat(kit.limestoneWall, 'B')}
            />
          ) : (
            wallLowerGeos.map((w) => (
              <mesh
                key={w.id}
                geometry={w.geo}
                castShadow
                receiveShadow
                material={mat(kit.limestoneWall, 'B')}
              />
            ))
          )}
          {/* Conjectural upper parapet courses above 2.80 m (D — hidden in Strict Evidence mode!) */}
          {showD &&
            (qualityPreset === 'high' ? (
              wallUpperGeos.map((w, i) => (
                <AshlarWallLod
                  key={w.id}
                  index={i}
                  part="upper"
                  ribbon={w.geo}
                  farMaterial={mat(kit.limestoneWall, 'D')}
                  nearMaterial={mat(kit.masonryLimestone, 'D')}
                  nearDist={150 * geoLodScale}
                />
              ))
            ) : mergedWallUpperGeo ? (
              <mesh
                geometry={mergedWallUpperGeo}
                castShadow
                receiveShadow
                material={mat(kit.limestoneWall, 'D')}
              />
            ) : (
              wallUpperGeos.map((w) => (
                <mesh
                  key={w.id}
                  geometry={w.geo}
                  castShadow
                  receiveShadow
                  material={mat(kit.limestoneWall, 'D')}
                />
              ))
            ))}

          {/* Only 4 historically recorded, phase-uncertain headland watchtowers (D-mode only; WAL-10) */}
          {showD &&
            UNCERTAIN_HEADLAND_WATCHTOWERS.map(([tx, tz], idx) => {
              const ty = sampleTerrainHeight(tx, tz);
              const towerTop = ty + 4.8;
              const towerBot = ty - 4.5;
              const towerH = towerTop - towerBot;
              return (
                <group key={`watch-${idx}`} position={[tx, 0, tz]}>
                  <mesh
                    position={[0, (towerTop + towerBot) * 0.5, 0]}
                    castShadow
                    receiveShadow
                    material={mat(kit.limestoneWall, 'D')}
                  >
                    <BeveledBox args={[5.4, towerH, 5.4]} bevel={0.12} />
                  </mesh>
                  <mesh
                    position={[0, towerTop + 0.14, 0]}
                    castShadow
                    receiveShadow
                    material={mat(kit.limestoneTrim, 'D')}
                  >
                    <BeveledBox args={[5.8, 0.28, 5.8]} bevel={0.10} />
                  </mesh>
                </group>
              );
            })}

          {/* Piece-specific Tower T.03 west of Bouleuterion (WAL-05/06): 7.0×7.0 m outer base, 1.50 m exposed, 1.30 m walls enclosing ~5.05×4.75 m chamber */}
          {(() => {
            const tx = -26;
            const tz = 46;
            const ty = sampleTerrainHeight(tx, tz);
            const wt = FORTIFICATION_METRICS.t03WallT;
            const out = FORTIFICATION_METRICS.t03OuterSize;
            const h = FORTIFICATION_METRICS.t03BaseH + 1.2;
            const yMid = ty + FORTIFICATION_METRICS.t03BaseH - h * 0.5;
            return (
              <group name="tower-t03-bouleuterion-west" position={[tx, 0, tz]}>
                <mesh position={[0, yMid, -out / 2 + wt / 2]} castShadow receiveShadow material={mat(kit.limestoneDark, 'B')}>
                  <BeveledBox args={[out, h, wt]} />
                </mesh>
                <mesh position={[0, yMid, out / 2 - wt / 2]} castShadow receiveShadow material={mat(kit.limestoneDark, 'B')}>
                  <BeveledBox args={[out, h, wt]} />
                </mesh>
                <mesh position={[-out / 2 + wt / 2, yMid, 0]} castShadow receiveShadow material={mat(kit.limestoneDark, 'B')}>
                  <BeveledBox args={[wt, h, out - wt * 2]} />
                </mesh>
                <mesh position={[out / 2 - wt / 2, yMid, 0]} castShadow receiveShadow material={mat(kit.limestoneDark, 'B')}>
                  <BeveledBox args={[wt, h, out - wt * 2]} />
                </mesh>
              </group>
            );
          })()}

          {/* Documented Mainland Isthmus Gate (WAL-08, SW–NE oriented): weathered ruined ashlar court with tumbled talus */}
          <IsthmusGateRuins kit={kit} mat={mat} qualityPreset={qualityPreset} />

          {/* Piece-specific East Gate (WAL-02..04): exact 2.23 m clear opening, T.01 (N) & battered T.02 (S, 3.5+1.5 m = 5.0 m surviving) */}
          <EastGateTowers kit={kit} mat={mat} showD={showD} onSelect={() => onSelectFeature('east-gate')} />
        </group>
      )}

      {/* Western Harbour: dual trapezoidal rubble-core moles framing EXACT 54 m entrance (HB-04..10, E11 Fig. 7 & Fig. 9) */}
      <group name="feature-harbour-west" onClick={select('harbour-west')}>
        {(() => {
          const eastY = isRoman ? -3.42 : -4.1; // Core tucked beneath organic boulder mound & causeway
          const westY = isRoman ? -3.42 : -4.9;
          const moleTopY = 1.45;
          const dxW = HARBOUR_MOLE_METRICS.westMoleTipX - HARBOUR_MOLE_METRICS.westMoleStartX;
          const dzW = HARBOUR_MOLE_METRICS.westMoleTipZ - HARBOUR_MOLE_METRICS.westMoleStartZ;
          const uxW = dxW / westMoleMarineLen;
          const uzW = dzW / westMoleMarineLen;
          const westMidX = (HARBOUR_MOLE_METRICS.westMoleStartX + HARBOUR_MOLE_METRICS.westMoleTipX) * 0.5;
          const westMidZ = (HARBOUR_MOLE_METRICS.westMoleStartZ + HARBOUR_MOLE_METRICS.westMoleTipZ) * 0.5;
          // Landward abutment extends back 32 m along exact NW vector (3 m overlap at start)
          const westAbutX = HARBOUR_MOLE_METRICS.westMoleStartX - uxW * 13;
          const westAbutZ = HARBOUR_MOLE_METRICS.westMoleStartZ - uzW * 13;
          const towerLight = lightingPreset !== 'daylight';
          return (
            <>
              {/* Eastern mole: 55 m marine E–W (20 m base tapering to 5 m top) + seamless beach abutment */}
              <mesh
                position={[(HARBOUR_MOLE_METRICS.eastMoleStartX + HARBOUR_MOLE_METRICS.eastMoleTipX) * 0.5, eastY, HARBOUR_MOLE_METRICS.moleZ]}
                geometry={eastMoleGeo}
                castShadow
                receiveShadow
                material={mat(kit.quayStone, 'B')}
              />
              <mesh
                position={[94, eastY, HARBOUR_MOLE_METRICS.moleZ]}
                geometry={eastMoleAbutGeo}
                castShadow
                receiveShadow
                material={mat(kit.quayStone, 'B')}
              />
              {/* Western mole: 115 m angled NW→SE (E11 p. 162, Figs. 7 & 9) + seamless mainland headland abutment */}
              <mesh
                position={[westMidX, westY, westMidZ]}
                rotation={[0, westMoleAngleY, 0]}
                geometry={westMoleGeo}
                castShadow={isRoman}
                receiveShadow
                material={mat(isRoman ? kit.quayStone : kit.limestoneDark, 'B')}
              />
              <mesh
                position={[westAbutX, westY, westAbutZ]}
                rotation={[0, westMoleAngleY, 0]}
                geometry={westMoleAbutGeo}
                castShadow={isRoman}
                receiveShadow
                material={mat(isRoman ? kit.quayStone : kit.limestoneDark, 'B')}
              />

              {/* Organic rubble-mound coastal boulder breakwaters & uneven cyclopean causeway stones */}
              <BreakwaterRubbleMound kit={kit} qualityPreset={qualityPreset} isRoman={isRoman} />

              {/* Flared molehead pier platforms tucked inside the angular boulder riprap collar */}
              {isRoman && (
                <>
                  <mesh position={[31.5, moleTopY - 2.20, HARBOUR_MOLE_METRICS.moleZ]} castShadow receiveShadow material={mat(kit.quayStone, 'C')}>
                    <BeveledBox args={[7.8, 4.4, 7.8]} bevel={0.22} />
                  </mesh>
                  <mesh position={[-25.5, moleTopY - 2.20, HARBOUR_MOLE_METRICS.moleZ]} castShadow receiveShadow material={mat(kit.quayStone, 'C')}>
                    <BeveledBox args={[7.8, 4.4, 7.8]} bevel={0.22} />
                  </mesh>
                </>
              )}

              {/* Option B: Paired conjectural ancient Carian ashlar molehead towers (Confidence D, hidden in Strict Mode) */}
              {showD && (
                <group name="harbour-west-gate-towers">
                  <AncientHarbourMoleTower
                    position={[31.5, moleTopY, HARBOUR_MOLE_METRICS.moleZ]}
                    rotationY={0}
                    mat={mat}
                    kit={kit}
                    brazierGeo={brazierGeo}
                    coalBedGeo={coalBedGeo}
                    withLight={towerLight}
                    reducedMotion={reducedMotion}
                  />
                  <AncientHarbourMoleTower
                    position={[-25.5, moleTopY, HARBOUR_MOLE_METRICS.moleZ]}
                    rotationY={Math.PI}
                    mat={mat}
                    kit={kit}
                    brazierGeo={brazierGeo}
                    coalBedGeo={coalBedGeo}
                    withLight={towerLight}
                    reducedMotion={reducedMotion}
                  />
                </group>
              )}

              {/* Strict Evidence Mode fallback: lone low navigation beacon on East Mole tip */}
              {isRoman && isStrict && (
                <RomanBrazier
                  position={[31.5, moleTopY, HARBOUR_MOLE_METRICS.moleZ]}
                  scale={1.45}
                  variant="harbour"
                  kit={kit}
                  withLight={false}
                  lightIntensity={4.5}
                  lightDistance={14}
                  reducedMotion={reducedMotion}
                />
              )}
            </>
          );
        })()}

        {/* Authentic 150 CE Roman ashlar waterfront quay seated on exact OSM 0.0 m shoreline (x=-67 -> quay spans [-78, -64], top +1.35 m) */}
        <mesh position={[-71, -0.925, 110]} castShadow receiveShadow material={mat(kit.quayStone, 'C')}>
          <BeveledBox args={[12.8, 4.52, 66.8]} bevel={0.08} />
        </mesh>
        <mesh geometry={harbourQuayAshlarGeo} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')} />
        <mesh geometry={harbourQuayDarkGeo} castShadow receiveShadow material={mat(kit.limestoneDark, 'C')} />
        <mesh geometry={harbourQuayTimberGeo} castShadow receiveShadow material={mat(kit.houseTimber, 'D')} />

        {isRoman && (
          <instancedMesh ref={harbourBollardRef} args={[harbourBollardGeo, undefined, harbourBollardItems.length]} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')} />
        )}
        {/* Dockside civic stone-pedestal braziers (6 total) are now rendered via BatchedCivicBraziers in 6 shared draw calls */}
        {/* Molehead navigation braziers now crown the twin ancient towers (or east tip in Strict Mode) */}

        {/* #30 World Dressing: instanced amphora shipping clusters, slatted Roman cargo crates & tarred hemp ropes across W. & E. Harbour quays */}
        {showD && (
          <group name="west-harbour-dressing">
            <instancedMesh ref={harbourAmphoraRef} args={[amphoraGeo, undefined, harbourAmphoraItems.length]} castShadow receiveShadow material={kit.terracottaRoof} />
            <instancedMesh ref={harbourCrateRef} args={[harbourCrateGeo, undefined, harbourCrateItems.length]} castShadow receiveShadow material={kit.houseTimber} />
            <instancedMesh ref={harbourRopeRef} args={[harbourRopeGeo, undefined, harbourRopeItems.length]} receiveShadow material={kit.houseTimber} />
            {/* Relocated inland/south clear of wp-harbour-west (-52, 110) with stepped stone plinth & recessed planked doors */}
            <group position={[-50, 1.18, 136]}>
              {/* Stepped weathered dark-stone foundation plinth seated firmly into beach sand */}
              <mesh position={[0, -0.75, 0]} castShadow receiveShadow material={mat(kit.limestoneDark, 'D')}>
                <BeveledBox args={[9.3, 2.2, 21.9]} bevel={0.14} />
              </mesh>
              <mesh position={[0, 0.7, 0]} castShadow receiveShadow material={mat(kit.limestoneWall, 'D')}>
                <BeveledBox args={[8.8, 6.2, 21.4]} />
              </mesh>
              <mesh position={[0, 3.82, 0]} rotation={[0, Math.PI / 2, 0]} geometry={warehouseRoofGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'D')} />
              <mesh position={[0, 3.82, -10.42]} geometry={warehousePedGeo} castShadow receiveShadow material={mat(kit.limestoneWall, 'D')} />
              <mesh position={[0, 3.82, 10.42]} geometry={warehousePedGeo} castShadow receiveShadow material={mat(kit.limestoneWall, 'D')} />
              {[-6, 0, 6].map((dz) => (
                <group key={`whd-${dz}`} position={[-4.42, 1.15, dz]}>
                  {/* Stone doorstep sill meeting foundation plinth */}
                  <mesh position={[-0.22, -1.16, 0]} receiveShadow material={mat(kit.limestoneTrim, 'D')}>
                    <BeveledBox args={[0.72, 0.24, 3.05]} bevel={0.05} />
                  </mesh>
                  {/* Recessed weathered timber planked door with vertical seams & bronze strap hinges */}
                  <mesh position={[0.02, 0, 0]} material={kit.timberDark}>
                    <boxGeometry args={[0.10, 2.3, 2.4]} />
                  </mesh>
                  {[-0.8, -0.4, 0, 0.4, 0.8].map((pz, pi) => (
                    <mesh key={`whd-seam-${pi}`} position={[-0.035, 0, pz]} material={kit.timberDark}>
                      <boxGeometry args={[0.02, 2.24, 0.03]} />
                    </mesh>
                  ))}
                  {[-0.65, 0.65].map((hy, hi) => (
                    <group key={`whd-strap-${hi}`}>
                      <mesh position={[-0.045, hy, -0.78]} material={kit.bronzeHardware}>
                        <boxGeometry args={[0.03, 0.09, 0.78]} />
                      </mesh>
                      <mesh position={[-0.045, hy, 0.78]} material={kit.bronzeHardware}>
                        <boxGeometry args={[0.03, 0.09, 0.78]} />
                      </mesh>
                    </group>
                  ))}
                  <mesh position={[-0.08, 0, -1.28]} castShadow material={mat(kit.limestoneTrim, 'D')}>
                    <BeveledBox args={[0.24, 2.45, 0.24]} />
                  </mesh>
                  <mesh position={[-0.08, 0, 1.28]} castShadow material={mat(kit.limestoneTrim, 'D')}>
                    <BeveledBox args={[0.24, 2.45, 0.24]} />
                  </mesh>
                  <mesh position={[-0.08, 1.32, 0]} castShadow material={mat(kit.limestoneTrim, 'D')}>
                    <BeveledBox args={[0.28, 0.28, 2.86]} />
                  </mesh>
                </group>
              ))}
            </group>
          </group>
        )}

        {/* Watertight moored & actively sailing Roman merchantmen and fishing skiffs */}
        {showD && (
          <MaritimeFleet
            kit={kit}
            reducedMotion={reducedMotion}
          />
        )}
      </group>

      {/* Eastern Harbour: recessed stone core framed by batched Roman ashlar masonry, riprap & timber fenders in W. Harbour meshes above */}
      <group name="feature-harbour-east" onClick={select('harbour-east')}>
        <mesh position={[385, -0.925, 25]} castShadow receiveShadow material={mat(kit.quayStone, 'C')}>
          <BeveledBox args={[12.8, 4.52, 54.8]} bevel={0.08} />
        </mesh>
      </group>

      {/* Mainland Roman Mausoleum / Balık Pazarı (OSM way 1165379133: -112, -261) — East-facing Corinthian temple-tomb inside 4-sided arcaded portico courtyard */}
      {isRoman && (
        <group name="feature-mausoleum" position={[-112, 2.8, -261]} onClick={select('mausoleum-fish-market')}>
          {/* Stepped Roman Agora-matched Proconnesos marble flagstone courtyard rotated 90° horizontally */}
          <mesh position={[0, -0.04, 0]} rotation={[0, Math.PI / 2, 0]} receiveShadow material={mat(kit.agoraMarblePaving, 'C')}>
            <BeveledBox args={[48.4, 0.4, 40.4]} bevel={0.11} />
          </mesh>
          <mesh position={[0, 0.14, 0]} rotation={[0, Math.PI / 2, 0]} receiveShadow material={mat(kit.agoraMarblePaving, 'C')}>
            <BeveledBox args={[39.4, 0.12, 31.4]} bevel={0.04} />
          </mesh>

          {/* Subtle sky-occlusion shade planes over the 4 covered portico floor aisles */}
          <mesh position={[0, 0.205, -21.7]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={1}>
            <planeGeometry args={[39.0, 4.1]} />
            <meshBasicMaterial color="#120f0b" transparent opacity={0.22} depthWrite={false} polygonOffset polygonOffsetFactor={-1} />
          </mesh>
          <mesh position={[0, 0.205, 21.7]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={1}>
            <planeGeometry args={[39.0, 4.1]} />
            <meshBasicMaterial color="#120f0b" transparent opacity={0.22} depthWrite={false} polygonOffset polygonOffsetFactor={-1} />
          </mesh>
          <mesh position={[-17.6, 0.205, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={1}>
            <planeGeometry args={[3.9, 39.3]} />
            <meshBasicMaterial color="#120f0b" transparent opacity={0.22} depthWrite={false} polygonOffset polygonOffsetFactor={-1} />
          </mesh>
          <mesh position={[17.6, 0.205, -11.0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={1}>
            <planeGeometry args={[3.9, 17.3]} />
            <meshBasicMaterial color="#120f0b" transparent opacity={0.22} depthWrite={false} polygonOffset polygonOffsetFactor={-1} />
          </mesh>
          <mesh position={[17.6, 0.205, 11.0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={1}>
            <planeGeometry args={[3.9, 17.3]} />
            <meshBasicMaterial color="#120f0b" transparent opacity={0.22} depthWrite={false} polygonOffset polygonOffsetFactor={-1} />
          </mesh>

          {/* 4-sided outer ashlar enclosure walls (sunlit exterior meeting high back of sloped portico roofs at y = 4.70) */}
          <mesh position={[0, 2.43, -23.8]} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')}>
            <BeveledBox args={[40.4, 4.54, 0.78]} bevel={0.13} />
          </mesh>
          <mesh position={[0, 2.43, 23.8]} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')}>
            <BeveledBox args={[40.4, 4.54, 0.78]} bevel={0.13} />
          </mesh>
          <mesh position={[-19.8, 2.43, 0]} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')}>
            <BeveledBox args={[0.78, 4.54, 48.0]} bevel={0.13} />
          </mesh>
          <mesh position={[19.8, 2.43, -13.2]} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')}>
            <BeveledBox args={[0.78, 4.54, 21.6]} bevel={0.13} />
          </mesh>
          <mesh position={[19.8, 2.43, 13.2]} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')}>
            <BeveledBox args={[0.78, 4.54, 21.6]} bevel={0.13} />
          </mesh>

          {/* Shaded interior portico gallery walls behind the open-air arches */}
          <mesh position={[0, 2.40, -23.38]} receiveShadow material={mat(kit.limestoneWallShaded, 'C')}>
            <boxGeometry args={[39.0, 4.46, 0.06]} />
          </mesh>
          <mesh position={[0, 2.40, 23.38]} receiveShadow material={mat(kit.limestoneWallShaded, 'C')}>
            <boxGeometry args={[39.0, 4.46, 0.06]} />
          </mesh>
          <mesh position={[-19.38, 2.40, 0]} receiveShadow material={mat(kit.limestoneWallShaded, 'C')}>
            <boxGeometry args={[0.06, 4.46, 46.8]} />
          </mesh>
          <mesh position={[19.38, 2.40, -12.95]} receiveShadow material={mat(kit.limestoneWallShaded, 'C')}>
            <boxGeometry args={[0.06, 4.46, 20.8]} />
          </mesh>
          <mesh position={[19.38, 2.40, 12.95]} receiveShadow material={mat(kit.limestoneWallShaded, 'C')}>
            <boxGeometry args={[0.06, 4.46, 20.8]} />
          </mesh>

          {/* Merged chipped ancient masonry (plinths, abaci, coffered ceiling, entablature, podium slabs, curbs, stairs, quoins) */}
          <mesh geometry={mausStoneworkGeo} castShadow receiveShadow material={mat(kit.gateMasonryStone, 'C')} />

          {/* Instanced weathered pale Carian limestone footing stones clustered tightly along walls & corners */}
          <instancedMesh
            ref={mausTalusRef}
            args={[mausTalusGeo, undefined, mausTalusItems.length]}
            receiveShadow
            material={mat(kit.limestoneWall, 'C')}
          />

          {/* Instanced 4-sided inner courtyard arches (35 bays, 1 draw call) */}
          <instancedMesh
            ref={mausArchRef}
            args={[mausArchGeo, undefined, mausArchTransforms.length]}
            castShadow
            receiveShadow
            material={mat(kit.limestoneWall, 'C')}
          />

          {/* 4 undulating weathered terracotta portico roofs sloping cleanly down onto inner arcade cornice */}
          <mesh position={[0, 3.98, -21.7]} rotation={[0, 0, 0]} geometry={mausPorticoRoofNS} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')} />
          <mesh position={[0, 3.98, 21.7]} rotation={[0, Math.PI, 0]} geometry={mausPorticoRoofNS} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')} />
          <mesh position={[-17.7, 3.98, 0]} rotation={[0, Math.PI / 2, 0]} geometry={mausPorticoRoofEW} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')} />
          <mesh position={[17.7, 3.98, 0]} rotation={[0, -Math.PI / 2, 0]} geometry={mausPorticoRoofEW} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')} />
          {mausTimberCeilingGeo && (
            <mesh geometry={mausTimberCeilingGeo} receiveShadow material={mat(kit.houseTimber, 'C')} />
          )}
          {mausTimberBeamsGeo && (
            <mesh geometry={mausTimberBeamsGeo} castShadow receiveShadow material={mat(kit.houseTimber, 'C')} />
          )}
          {mausCornerPiersGeo && (
            <mesh geometry={mausCornerPiersGeo} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')} />
          )}
          <instancedMesh
            ref={mausRoofTileRef}
            args={[mausImbrexGeo, undefined, mausRoofTileItems.length]}
            receiveShadow
            material={mat(kit.terracottaRoof, 'C')}
          />

          {/* Monumental Eastern Entry Portal (deeply grounded weathered two-step stone threshold, twin piers, pedimented crown) */}
          <group name="mausoleum-east-portal" position={[19.8, 0.16, 0]}>
            <mesh position={[0.55, -0.58, 0]} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')}>
              <BeveledBox args={[3.0, 1.35, 7.1]} bevel={0.11} />
            </mesh>
            <mesh position={[0.40, 0.11, 0]} castShadow receiveShadow material={mat(kit.agoraMarblePaving, 'C')}>
              <BeveledBox args={[2.45, 0.26, 6.55]} bevel={0.08} />
            </mesh>
            {[-2.35, 2.35].map((pz, i) => (
              <mesh key={`mp-pier-${i}`} position={[0, 2.15, pz]} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')}>
                <BeveledBox args={[1.55, 4.3, 1.35]} bevel={0.12} />
              </mesh>
            ))}
            <mesh position={[0, 4.89, 0]} rotation={[0, Math.PI / 2, 0]} geometry={mausPedGeo} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')} />
            {/* R7: Subtle interpretive carved lintel band across Balık Pazarı Eastern Entry Portal */}
            <mesh position={[0.78, 4.56, 0]} castShadow receiveShadow material={mat(kit.carvedReliefStone, 'D')}>
              <BeveledBox args={[0.16, 0.34, 5.8]} bevel={0.02} />
            </mesh>
          </group>

          {/* Flanking funerary altars along eastern processional axis */}
          {[-4.2, 4.2].map((az, i) => (
            <group key={`maus-altar-${i}`} position={[10.8, 0.2, az]}>
              <mesh position={[0, 0.18, 0]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')}>
                <BeveledBox args={[1.35, 0.36, 1.35]} bevel={0.08} />
              </mesh>
              <mesh position={[0, 0.68, 0]} castShadow receiveShadow material={mat(kit.agoraMarbleColumn, 'C')}>
                <BeveledBox args={[0.96, 0.72, 0.96]} bevel={0.09} />
              </mesh>
              <mesh position={[0, 1.14, 0]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')}>
                <BeveledBox args={[1.28, 0.24, 1.28]} bevel={0.06} />
              </mesh>
            </group>
          ))}

          {/* High moulded Roman Podium core (y = 0.54..2.02; chipped base plinth, quoins & top slabs are in mausStoneworkGeo) */}
          <mesh position={[0, 1.28, 0]} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')}>
            <BeveledBox args={[11.4, 1.48, 7.8]} bevel={0.12} />
          </mesh>

          {/* West rear hypogeum crypt doorway */}
          <group position={[-5.75, 0.2, 0]}>
            <mesh position={[0, 0.95, 0]} castShadow material={mat(kit.limestoneTrim, 'C')}>
              <BeveledBox args={[0.38, 1.9, 2.05]} />
            </mesh>
            <mesh position={[-0.08, 0.85, 0]} castShadow receiveShadow material={mat(kit.timberDark, 'C')}>
              <BeveledBox args={[0.18, 1.54, 1.32]} />
            </mesh>
            <mesh position={[-0.18, 0.85, 0]} castShadow material={kit.bronzeHardware}>
              <BeveledBox args={[0.04, 0.09, 1.18]} />
            </mesh>
          </group>

          {/* Grand 8-step Eastern staircase cheek walls (segmented treads & copings live in mausStoneworkGeo) */}
          <group name="mausoleum-east-stairs">
            {[-3.8, 3.8].map((cz, i) => (
              <mesh key={`ms-cheek-${i}`} position={[7.1, 1.12, cz]} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')}>
                <BeveledBox args={[3.1, 1.92, 0.72]} bevel={0.11} />
              </mesh>
            ))}
          </group>

          {/* East-facing Temple-Form Cella (x in [-5.0, +1.0], z in [-3.1, +3.1], y = 2.16..6.43; corner quoins & doorway frame in mausStoneworkGeo) */}
          <mesh position={[-2.0, 4.29, 0]} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')}>
            <BeveledBox args={[6.0, 4.27, 6.2]} bevel={0.14} />
          </mesh>
          {/* Paneled double Roman timber doors with bronze strap hardware */}
          <mesh position={[1.14, 3.55, -0.47]} castShadow receiveShadow material={mat(kit.timberDark, 'C')}>
            <BeveledBox args={[0.16, 2.74, 0.88]} />
          </mesh>
          <mesh position={[1.14, 3.55, 0.47]} castShadow receiveShadow material={mat(kit.timberDark, 'C')}>
            <BeveledBox args={[0.16, 2.74, 0.88]} />
          </mesh>
          <mesh position={[1.22, 3.55, 0]} material={kit.timberDark}>
            <boxGeometry args={[0.04, 2.74, 0.04]} />
          </mesh>
          {[2.95, 3.65, 4.35].map((by) => (
            <mesh key={`md-bar-${by}`} position={[1.23, by, 0]} castShadow material={kit.bronzeHardware}>
              <BeveledBox args={[0.04, 0.08, 1.72]} />
            </mesh>
          ))}

          {/* Instanced 6 Corinthian temple columns (seated cleanly between chipped floor plinths & ceiling abaci) */}
          <instancedMesh ref={mausBaseRef} args={[mausColBaseGeo, undefined, mausColPositions.length]} castShadow receiveShadow material={mat(kit.agoraMarbleColumn, 'C')} />
          <instancedMesh ref={mausShaftRef} args={[mausColShaftGeo, undefined, mausColPositions.length]} castShadow receiveShadow material={mat(kit.agoraMarbleColumn, 'C')} />
          <instancedMesh ref={mausCapRef} args={[mausColCapGeo, undefined, mausColPositions.length]} castShadow receiveShadow material={mat(kit.agoraMarbleColumn, 'C')} />

          {/* East & West triangular pediments, pitched terracotta roof & 3 acroteria seated flush at y = 7.16 */}
          <mesh position={[5.05, 7.16, 0]} rotation={[0, Math.PI / 2, 0]} geometry={mausPedGeo} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')} />
          <mesh position={[-5.05, 7.16, 0]} rotation={[0, Math.PI / 2, 0]} geometry={mausPedGeo} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')} />
          <mesh position={[0, 7.16, 0]} geometry={mausRoofGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')} />
          <mesh position={[5.15, 9.24, 0]} castShadow receiveShadow material={mat(kit.agoraMarbleColumn, 'C')}>
            <BeveledBox args={[0.38, 0.56, 0.44]} />
          </mesh>
          <mesh position={[5.15, 7.41, -3.72]} castShadow receiveShadow material={mat(kit.agoraMarbleColumn, 'C')}>
            <BeveledBox args={[0.34, 0.46, 0.34]} />
          </mesh>
          <mesh position={[5.15, 7.41, 3.72]} castShadow receiveShadow material={mat(kit.agoraMarbleColumn, 'C')}>
            <BeveledBox args={[0.34, 0.46, 0.34]} />
          </mesh>
        </group>
      )}

      {/* Observed Northern Aqueduct Fragment (unextended per E15) — weathered Roman arches + flush per-bay U-shaped stone specus */}
      {isRoman && (
        <group name="feature-aqueduct" onClick={select('aqueduct-north')}>
          {[-284.5, -293.5, -302.5, -311.5].map((az, i) => {
            const baseY = sampleTerrainHeight(-78, az) - 1.8;
            return (
              <group key={`aq-arch-${i}`} position={[-78, baseY, az]}>
                <mesh
                  rotation={[0, Math.PI / 2, 0]}
                  geometry={aqArchGeo}
                  castShadow
                  receiveShadow
                  material={mat(kit.limestoneWall, 'C')}
                />
                {/* Flush weathered stone specus channel bed seated directly on arch top (local y = 9.2) */}
                <mesh
                  position={[0, 9.29, 0]}
                  castShadow
                  receiveShadow
                  material={mat(kit.limestoneWall, 'C')}
                >
                  <BeveledBox args={[1.80, 0.34, 9.08]} bevel={0.07} />
                </mesh>
                {/* Twin weathered limestone side parapet walls */}
                <mesh
                  position={[-0.72, 9.74, 0]}
                  castShadow
                  receiveShadow
                  material={mat(kit.limestoneWall, 'C')}
                >
                  <BeveledBox args={[0.36, 0.72, 9.08]} bevel={0.08} />
                </mesh>
                <mesh
                  position={[0.72, 9.74, 0]}
                  castShadow
                  receiveShadow
                  material={mat(kit.limestoneWall, 'C')}
                >
                  <BeveledBox args={[0.36, 0.72, 9.08]} bevel={0.08} />
                </mesh>
                {/* Recessed hydraulic lime-mortar inner trough liner */}
                <mesh
                  position={[0, 9.48, 0]}
                  receiveShadow
                  material={mat(kit.limestoneDark, 'C')}
                >
                  <boxGeometry args={[1.06, 0.04, 9.04]} />
                </mesh>
              </group>
            );
          })}
        </group>
      )}
    </group>
  );
}
