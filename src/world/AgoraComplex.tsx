import { useEffect, useMemo, useRef } from 'react';
import { createAgoraFinishes } from './agoraFinishes.ts';
import * as THREE from 'three';
import { ProximityReflectorWater } from './ProximityReflectorWater.tsx';
import {
  AGORA_METRICS,
  getAgoraBackWalls,
  getAgoraColumnPositions,
  getAgoraInnerNSColumns,
  NORTH_STOA_METRICS,
} from './agoraGeometry.ts';
import {
  createAmphoraGeometry,
  createAtticBaseGeometry,
  createBeveledBoxGeometry,
  createBrazierCoalBedGeometry,
  createBronzeBrazierGeometry,
  createClassicalCapitalGeometry,
  createClassicalFramedPedimentGeometry,
  createClassicalStatueGeometry,
  createCorinthianCapitalGeometry,
  createEntasisColumnShaftGeometry,
  createPedimentTriangleGeometry,
  createPitchedGableRoofGeometry,
  createShedRoofGeometry,
} from './architecturalGeometries.ts';
import { RomanBrazier } from './RomanBrazier.tsx';
import { BeveledBox, mergeBeveledBoxes } from './BeveledBox.tsx';
import { civicLocalToWorld } from './civicTransform.ts';
import { sampleTerrainHeight } from './terrain.ts';
import { twoScaleNoise2D } from './seededNoise.ts';
import type { MaterialKit } from './proceduralMaterials.ts';
import { pickConfidenceMaterial } from './proceduralMaterials.ts';
import type { Confidence } from '../data/schemas.ts';
import { useIasosStore, type LightingPreset, type QualityPreset } from '../state/useIasosStore.ts';

interface AgoraProps {
  kit: MaterialKit;
  isRoman: boolean;
  isStrict: boolean;
  evidenceOverlay: 'off' | 'confidence' | 'strict';
  qualityPreset: QualityPreset;
  lightingPreset: LightingPreset;
  onSelect: (id?: string) => void;
}

function useInstanced(
  count: number,
  configure: (dummy: THREE.Object3D, i: number) => void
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

export const AGORA_ENTABLATURE_INWARD_EXT = 0.52;

export const AGORA_BRAZIER_POSITIONS: Array<[number, number, number]> = [
  // North Portal pair — seated cleanly on North Stoa stylobate (y = baseY + 0.30), 1.3 m south of back wall
  [14.8, AGORA_METRICS.baseY + 0.30, -78.5],
  [21.2, AGORA_METRICS.baseY + 0.30, -78.5],
  // Naiskos pair — clear of Naiskos steps & plinth
  [1.7, AGORA_METRICS.baseY + 0.18, -32.2],
  [6.3, AGORA_METRICS.baseY + 0.18, -32.2],
  // South Stoa Portal pair — replaces excluded post-150 CE Tripartite Building pair (E36)
  [14.8, AGORA_METRICS.baseY + 0.30, 25.4],
  [21.2, AGORA_METRICS.baseY + 0.30, 25.4],
];

export const AGORA_BRAZIER_WORLD_POSITIONS: Array<[number, number, number]> =
  AGORA_BRAZIER_POSITIONS.map(([x, y, z]) => {
    const w = civicLocalToWorld(x, z);
    return [w.x, y, w.z];
  });

/**
 * Evidence-Upgraded Roman Agora scaled to Spanu 2013 Fig. 1 (E30) + E19–E21, E24, E26:
 *   - Inner open court: 62 × 82 m (x ∈ [-13, 49], z ∈ [-67, 15])
 *   - Double-aisled N/S porticoes: 13.5 m deep with square central pier rows & gable roofs
 *   - Single-aisled E/W porticoes: W = 7.25 m, E = 7.40 m, E col 4.14 m, top 6.17 m
 *   - Bouleuterion (k = 25.644 m at z = 28.0) directly behind SW corner of South Stoa
 *   - East entrance vestibule irregular polychrome opus sectile inlay (Angiolillo 2022, E26)
 *   - Central Agora Naiskos a Edicola (NK-01..07, Masturzo 1995, E24 — NO invented roof!)
 *   - SE Tripartite Building (~14 × 23 m immediately east of SE Agora corner, E30)
 */
export function AgoraComplex({ kit, isRoman, isStrict, evidenceOverlay, qualityPreset, lightingPreset: _lightingPreset, onSelect }: AgoraProps) {
  const reducedMotion = useIasosStore((s) => s.settings.reducedMotion);
  const values = useIasosStore(s => s.agoraFinishes);
  const finishes = useMemo(() => createAgoraFinishes(kit), [kit]);
  useEffect(() => () => finishes.dispose(), [finishes]);
  useEffect(() => finishes.update(values), [finishes, values]);
  const mat = (normal: THREE.Material, conf: Confidence) =>
    evidenceOverlay === 'confidence' ? pickConfidenceMaterial(kit, conf) : finishes.copies.get(normal) ?? normal;

  const cols = useMemo(() => getAgoraColumnPositions(), []);
  const innerCols = useMemo(() => getAgoraInnerNSColumns(), []);
  const walls = useMemo(() => getAgoraBackWalls(), []);
  const m = AGORA_METRICS;
  const baseY = m.baseY;
  const colH = m.colHeight; // 4.14 m (AG-01)

  const nsTotalW = m.outerMaxX - m.outerMinX; // 76.65 m
  const nsCenterX = (m.outerMinX + m.outerMaxX) / 2; // 18.075 m
  const ewCourtLen = m.courtMaxZ - m.courtMinZ; // 82.0 m
  const nStoaCZ = m.courtMinZ - m.northStoaDepth / 2; // -73.75 m
  const sStoaCZ = m.courtMaxZ + (m.outerMaxZ - 0.1 - m.courtMaxZ) / 2; // +21.45 m (stops cleanly at z=27.90!)
  const sStoaD = m.outerMaxZ - 0.1 - m.courtMaxZ; // 12.90 m
  const wStoaCX = m.outerMinX + m.westStoaDepth / 2; // -16.625 m
  const eStoaCX = m.courtMaxX + m.eastStoaDepth / 2; // +52.70 m
  // Extend all 4 entablatures, soffits & roofs inward so every 0.88 m abacus (±0.44 m) is 100% covered (+0.08 m overhang)
  const entExt = AGORA_ENTABLATURE_INWARD_EXT;
  const nEntD = m.northStoaDepth + entExt;
  const nEntCZ = nStoaCZ + entExt * 0.5;
  const sEntD = sStoaD + entExt;
  const sEntCZ = sStoaCZ - entExt * 0.5;
  const wEntD = m.westStoaDepth + entExt;
  const wEntCX = wStoaCX + entExt * 0.5;
  const eEntD = m.eastStoaDepth + entExt;
  const eEntCX = eStoaCX - entExt * 0.5;
  const ewEntLen = ewCourtLen - entExt * 2; // butts cleanly against extended N/S wings (zero overlap!)

  const geoDetail: 'balanced' | 'high' = qualityPreset === 'high' ? 'high' : 'balanced';
  const atticGeo = useMemo(() => createAtticBaseGeometry(geoDetail), [geoDetail]);
  const shaftGeo = useMemo(() => createEntasisColumnShaftGeometry(3.26, geoDetail), [geoDetail]);
  const capGeo = useMemo(() => createCorinthianCapitalGeometry(0.42, geoDetail), [geoDetail]);
  const innerCapGeo = useMemo(() => createClassicalCapitalGeometry(geoDetail), [geoDetail]);
  useEffect(() => {
    return () => {
      atticGeo.dispose();
      shaftGeo.dispose();
      capGeo.dispose();
      innerCapGeo.dispose();
    };
  }, [atticGeo, shaftGeo, capGeo, innerCapGeo]);

  // Batched static Agora masonry groups (cuts ~75 BeveledBox draws -> ~8 draws)
  const wingSpecs = useMemo(
    () => [
      { pos: [nsCenterX, nEntCZ] as [number, number], arch: [nsTotalW + 0.2, nEntD + 0.14] as [number, number], frie: [nsTotalW + 0.38, nEntD + 0.34] as [number, number], corn: [nsTotalW + 0.88, nEntD + 0.84] as [number, number] },
      { pos: [nsCenterX, sEntCZ - 0.08] as [number, number], arch: [nsTotalW + 0.2, sEntD + 0.14] as [number, number], frie: [nsTotalW + 0.38, sEntD + 0.22] as [number, number], corn: [nsTotalW + 0.88, sEntD + 0.30] as [number, number] },
      { pos: [wEntCX, m.centerZ] as [number, number], arch: [wEntD + 0.14, ewEntLen - 0.18] as [number, number], frie: [wEntD + 0.34, ewEntLen - 0.38] as [number, number], corn: [wEntD + 0.84, ewEntLen - 0.88] as [number, number] },
      { pos: [eEntCX, m.centerZ] as [number, number], arch: [eEntD + 0.14, ewEntLen - 0.18] as [number, number], frie: [eEntD + 0.34, ewEntLen - 0.38] as [number, number], corn: [eEntD + 0.84, ewEntLen - 0.88] as [number, number] },
    ],
    [nsCenterX, nEntCZ, nsTotalW, nEntD, sEntCZ, sEntD, wEntCX, eEntCX, m.centerZ, wEntD, eEntD, ewEntLen]
  );
  const backWallsGeo = useMemo(
    () =>
      mergeBeveledBoxes([
        ...walls.map((w) => ({
          pos: [w.cx, baseY + 2.45, w.cz] as [number, number, number],
          size: [w.sizeX, 4.30, w.sizeZ] as [number, number, number],
        })),
        // V1: Historically plausible stone masonry closure hiding the 1.35 m rear face of E/W shed roofs (0 extra draw calls)
        { pos: [m.outerMinX - 0.30, baseY + 6.89, m.centerZ] as [number, number, number], size: [0.14, 1.48, ewEntLen - 0.14] as [number, number, number] },
        { pos: [m.outerMaxX + 0.30, baseY + 6.89, m.centerZ] as [number, number, number], size: [0.14, 1.48, ewEntLen - 0.14] as [number, number, number] },
      ]),
    [walls, baseY, m.outerMinX, m.outerMaxX, m.centerZ, ewEntLen]
  );
  // Organic, dust-and-grass-encroached North Propylon Roman flagstone causeway (replaces rigid sharp rectangle)
  const causewayGeo = useMemo(() => {
    const W = 9.4;
    const L = 32.0;
    const geo = new THREE.PlaneGeometry(W, L, 24, 48);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const cz = m.outerMinZ - 16.0;
    for (let i = 0; i < pos.count; i++) {
      let lx = pos.getX(i);
      const lz = pos.getZ(i);
      // t = 0 at Propylon south edge (lz=+16), 1 at far north approach end (lz=-16)
      const tNorth = Math.max(0, Math.min(1, (L * 0.5 - lz) / L));
      const nW = twoScaleNoise2D(lx * 0.45, lz * 0.25, 913, 0.28, 0.85, 0.45) - 0.5;
      const nH = twoScaleNoise2D(lx * 0.72 + 11, lz * 0.38 - 7, 1171, 0.35, 1.15, 0.48) - 0.5;
      // Gently taper & organically warp outer edges further from the Propylon threshold
      const edgeFrac = Math.abs(lx) / (W * 0.5);
      const warpAmt = tNorth * 0.92 + 0.18;
      if (edgeFrac > 0.42) {
        lx += Math.sign(lx) * nW * 1.45 * warpAmt * (edgeFrac - 0.42);
      }
      const wPos = civicLocalToWorld(m.centerX + lx, cz + lz);
      const groundY = sampleTerrainHeight(wPos.x, wPos.z);
      const crown = (1 - edgeFrac * edgeFrac) * 0.11 * (1 - tNorth * 0.45);
      // Outer margins and far north end dip slightly beneath surrounding earth so dust & grass drift over stones
      const sinkEdge = Math.max(0, edgeFrac - 0.62) * 0.36 * (0.55 + tNorth * 0.95);
      const sinkNorth = Math.pow(Math.max(0, tNorth - 0.68) / 0.32, 1.7) * 0.14;
      const patchDip = nH * 0.11 * (0.28 + tNorth * 0.95 + edgeFrac * 0.45);
      const worldY = Math.max(groundY + 0.045, baseY + 0.13) + crown - sinkEdge - sinkNorth + patchDip;
      // Convert to local space relative to mesh at [m.centerX, baseY, cz]
      pos.setXYZ(i, lx, worldY - baseY, lz);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    return geo;
  }, [m.centerX, m.outerMinZ, baseY]);
  // Shaded interior portico wall liners (9 courtyard-facing quads = 18 tris, 1 draw call).
  // Exterior Agora perimeter faces remain on sunlit kit.limestoneWall; inner gallery faces use kit.limestoneWallShaded.
  const backWallsInteriorGeo = useMemo(() => {
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const y0 = baseY + 0.30;
    const y1 = baseY + 4.60;
    const pushQuad = (
      x0: number, y0p: number, z0: number,
      x1: number, y1p: number, z1: number,
      x2: number, y2p: number, z2: number,
      x3: number, y3p: number, z3: number,
      nx: number, ny: number, nz: number,
      uSpan: number
    ) => {
      const base = positions.length / 3;
      positions.push(x0, y0p, z0, x1, y1p, z1, x2, y2p, z2, x3, y3p, z3);
      for (let i = 0; i < 4; i++) normals.push(nx, ny, nz);
      uvs.push(0, 0, uSpan, 0, uSpan, y1 - y0, 0, y1 - y0);
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };
    const inset = 0.04;
    for (const w of walls) {
      if (w.id.startsWith('agora-wall-n')) {
        const hw = Math.max(0.1, w.sizeX * 0.5 - inset);
        const z = m.outerMinZ + 0.708;
        pushQuad(w.cx - hw, y0, z, w.cx + hw, y0, z, w.cx + hw, y1, z, w.cx - hw, y1, z, 0, 0, 1, hw * 2);
      } else if (w.id.startsWith('agora-wall-s')) {
        const hw = Math.max(0.1, w.sizeX * 0.5 - inset);
        const z = m.outerMaxZ - 0.708;
        pushQuad(w.cx + hw, y0, z, w.cx - hw, y0, z, w.cx - hw, y1, z, w.cx + hw, y1, z, 0, 0, -1, hw * 2);
      } else if (w.id.startsWith('agora-wall-w')) {
        const hl = Math.max(0.1, w.sizeZ * 0.5 - inset);
        const x = m.outerMinX + 0.706;
        pushQuad(x, y0, w.cz + hl, x, y0, w.cz - hl, x, y1, w.cz - hl, x, y1, w.cz + hl, 1, 0, 0, hl * 2);
      } else if (w.id.startsWith('agora-wall-e')) {
        const hl = Math.max(0.1, w.sizeZ * 0.5 - inset);
        const x = m.outerMaxX - 0.706;
        pushQuad(x, y0, w.cz - hl, x, y0, w.cz + hl, x, y1, w.cz + hl, x, y1, w.cz - hl, -1, 0, 0, hl * 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeBoundingSphere();
    return geo;
  }, [walls, baseY, m.outerMinZ, m.outerMaxZ, m.outerMinX, m.outerMaxX]);
  // R10: Real 3D recessed tabernae doorway reveals seated proud of back wall (never occluded by solid backWallsGeo!)
  // Side jambs & soffit frame a 0.28 m deep shaded interior reveal with slightly ajar cedar shop doors behind bronze grille.
  const tabernaeRecessGeo = useMemo(() => {
    const parts: Array<{ pos: [number, number, number]; size: [number, number, number] }> = [];
    for (const dz of [-56, -42, -10, 4]) {
      for (const [wx, dir] of [[m.outerMinX + 0.77, -1], [m.outerMaxX - 0.77, 1]] as Array<[number, number]>) {
        // Back wall seated flush just in front of solid backWallsInteriorGeo (never clipped)
        parts.push({ pos: [wx - dir * 0.04, baseY + 1.65, dz], size: [0.04, 2.74, 1.84] });
        // Deep side jamb reveals projecting slightly into stoa opening
        parts.push({ pos: [wx - dir * 0.14, baseY + 1.65, dz - 0.90], size: [0.24, 2.74, 0.08] });
        parts.push({ pos: [wx - dir * 0.14, baseY + 1.65, dz + 0.90], size: [0.24, 2.74, 0.08] });
        // Interior lintel soffit & threshold step
        parts.push({ pos: [wx - dir * 0.14, baseY + 3.00, dz], size: [0.24, 0.08, 1.84] });
        parts.push({ pos: [wx - dir * 0.14, baseY + 0.32, dz], size: [0.28, 0.08, 1.88] });
      }
    }
    return mergeBeveledBoxes(parts, 0.008);
  }, [m.outerMinX, m.outerMaxX, baseY]);
  // Slightly ajar paneled cedar shop doors visibly nested inside the tabernae reveals (batched 1 draw call)
  const tabernaeDoorsGeo = useMemo(() => {
    const parts: Array<{ pos: [number, number, number]; size: [number, number, number] }> = [];
    for (const dz of [-56, -42, -10, 4]) {
      for (const [wx, dir] of [[m.outerMinX + 0.77, -1], [m.outerMaxX - 0.77, 1]] as Array<[number, number]>) {
        // Left door leaf closed inside reveal, right door leaf stepped deeper/narrower reading ajar
        parts.push({ pos: [wx - dir * 0.10, baseY + 1.32, dz - 0.44], size: [0.06, 1.98, 0.80] });
        parts.push({ pos: [wx - dir * 0.17, baseY + 1.32, dz + 0.56], size: [0.06, 1.98, 0.54] });
      }
    }
    return mergeBeveledBoxes(parts, 0.008);
  }, [m.outerMinX, m.outerMaxX, baseY]);
  const westDadoGeo = useMemo(
    () =>
      mergeBeveledBoxes(
        [-56, -42, -10, 4].map((dz) => ({
          pos: [m.outerMinX + 0.72, baseY + 0.30 + m.westMarbleDadoH * 0.5, dz] as [number, number, number],
          size: [0.04, m.westMarbleDadoH, 10.6] as [number, number, number],
        }))
      ),
    [m.outerMinX, m.westMarbleDadoH, baseY]
  );
  // R7: Tile-proportional UV strip for carved classical relief frieze crowning West Stoa dado (prevents horizontal stretch)
  const westDadoReliefGeo = useMemo(() => {
    const g = new THREE.BoxGeometry(10.4, 0.28, 0.04);
    const uv = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) {
      uv.setX(i, uv.getX(i) * 8.0);
    }
    uv.needsUpdate = true;
    return g;
  }, []);
  const tabernaeTrimGeo = useMemo(
    () =>
      mergeBeveledBoxes(
        [-56, -42, -10, 4].flatMap((dz) =>
          [m.outerMinX + 0.77, m.outerMaxX - 0.77].flatMap((wx) => [
            { pos: [wx, baseY + 1.65 + 1.46, dz] as [number, number, number], size: [0.26, 0.28, 2.3] as [number, number, number] },
            { pos: [wx, baseY + 1.65, dz - 1.02] as [number, number, number], size: [0.24, 2.75, 0.24] as [number, number, number] },
            { pos: [wx, baseY + 1.65, dz + 1.02] as [number, number, number], size: [0.24, 2.75, 0.24] as [number, number, number] },
          ])
        )
      ),
    [m.outerMinX, m.outerMaxX, baseY]
  );
  const entablatureTrimGeo = useMemo(
    () =>
      mergeBeveledBoxes(
        wingSpecs.flatMap((wing) => [
          { pos: [wing.pos[0], baseY + 4.70, wing.pos[1]] as [number, number, number], size: [wing.arch[0] - 0.14, 0.20, wing.arch[1] - 0.14] as [number, number, number] },
          { pos: [wing.pos[0], baseY + 4.90, wing.pos[1]] as [number, number, number], size: [wing.arch[0] - 0.06, 0.20, wing.arch[1] - 0.06] as [number, number, number] },
          { pos: [wing.pos[0], baseY + 5.10, wing.pos[1]] as [number, number, number], size: [wing.arch[0], 0.20, wing.arch[1]] as [number, number, number] },
          { pos: [wing.pos[0], baseY + 5.96, wing.pos[1]] as [number, number, number], size: [wing.corn[0], 0.42, wing.corn[1]] as [number, number, number] },
        ])
      ),
    [wingSpecs, baseY]
  );
  const entablatureFriezeGeo = useMemo(
    () =>
      mergeBeveledBoxes(
        wingSpecs.map((wing) => ({
          pos: [wing.pos[0], baseY + 5.475, wing.pos[1]] as [number, number, number],
          size: [wing.frie[0], 0.55, wing.frie[1]] as [number, number, number],
        }))
      ),
    [wingSpecs, baseY]
  );
  const ceilingSoffitsGeo = useMemo(
    () =>
      mergeBeveledBoxes(
        [
          { pos: [nsCenterX, baseY + 4.555, nEntCZ], size: [nsTotalW - 1.2, 0.08, nEntD - 0.8] },
          { pos: [nsCenterX, baseY + 4.555, sEntCZ], size: [nsTotalW - 1.2, 0.08, sEntD - 0.8] },
          { pos: [wEntCX, baseY + 4.555, m.centerZ], size: [wEntD - 0.8, 0.08, ewEntLen - 0.4] },
          { pos: [eEntCX, baseY + 4.555, m.centerZ], size: [eEntD - 0.8, 0.08, ewEntLen - 0.4] },
        ],
        0.016
      ),
    [nsCenterX, nEntCZ, nsTotalW, nEntD, sEntCZ, sEntD, wEntCX, eEntCX, m.centerZ, wEntD, eEntD, ewEntLen, baseY]
  );
  const crepidomaTrimGeo = useMemo(
    () =>
      mergeBeveledBoxes([
        { pos: [m.centerX, baseY + 0.19, m.courtMinZ + 0.90], size: [m.courtWidthEW - 1.32, 0.08, 0.48] },
        { pos: [m.centerX, baseY + 0.19, m.courtMaxZ - 0.90], size: [m.courtWidthEW - 1.32, 0.08, 0.48] },
        { pos: [m.courtMinX + 0.90, baseY + 0.19, m.centerZ], size: [0.48, 0.08, ewCourtLen - 2.28] },
        { pos: [m.courtMaxX - 0.90, baseY + 0.19, m.centerZ], size: [0.48, 0.08, ewCourtLen - 2.28] },
      ]),
    [m.centerX, m.centerZ, m.courtMinZ, m.courtMaxZ, m.courtMinX, m.courtMaxX, m.courtWidthEW, ewCourtLen, baseY]
  );
  const fountainTrimGeo = useMemo(
    () =>
      mergeBeveledBoxes([
        { pos: [0, 0.07, 0], size: [4.78, 0.14, 4.78] },
        { pos: [0, 0.46, -2.09], size: [4.62, 0.64, 0.44] },
        { pos: [0, 0.46, 2.09], size: [4.62, 0.64, 0.44] },
        { pos: [-2.09, 0.46, 0], size: [0.44, 0.64, 3.74] },
        { pos: [2.09, 0.46, 0], size: [0.44, 0.64, 3.74] },
        { pos: [0, 0.80, -2.10], size: [4.74, 0.09, 0.54] },
        { pos: [0, 0.80, 2.10], size: [4.74, 0.09, 0.54] },
        { pos: [-2.10, 0.80, 0], size: [0.54, 0.09, 3.70] },
        { pos: [2.10, 0.80, 0], size: [0.54, 0.09, 3.70] },
      ]),
    []
  );
  useEffect(() => {
    return () => {
      backWallsGeo?.dispose();
      backWallsInteriorGeo?.dispose();
      tabernaeRecessGeo?.dispose();
      tabernaeDoorsGeo?.dispose();
      westDadoGeo?.dispose();
      westDadoReliefGeo.dispose();
      tabernaeTrimGeo?.dispose();
      entablatureTrimGeo?.dispose();
      entablatureFriezeGeo?.dispose();
      ceilingSoffitsGeo?.dispose();
      crepidomaTrimGeo?.dispose();
      fountainTrimGeo?.dispose();
    };
  }, [backWallsGeo, backWallsInteriorGeo, tabernaeRecessGeo, tabernaeDoorsGeo, westDadoGeo, tabernaeTrimGeo, entablatureTrimGeo, entablatureFriezeGeo, ceilingSoffitsGeo, crepidomaTrimGeo, fountainTrimGeo]);
  const plinthGeo = useMemo(() => createBeveledBoxGeometry(0.98, 0.24, 0.98, 0.03), []);
  const abacusGeo = useMemo(() => createBeveledBoxGeometry(0.88, 0.14, 0.88, 0.025), []);
  const nstBasePadGeo = useMemo(
    () => createBeveledBoxGeometry(NORTH_STOA_METRICS.centralBaseX, 0.16, NORTH_STOA_METRICS.centralBaseZ, 0.025, 1),
    []
  );
  const nstBlockGeo = useMemo(
    () => createBeveledBoxGeometry(1, 0.018, NORTH_STOA_METRICS.outerBlockW, 0.006, 1),
    []
  );
  const benchGeo = useMemo(() => createBeveledBoxGeometry(0.72, 0.56, 3.6, 0.04), []);
  const dentilGeo = useMemo(() => createBeveledBoxGeometry(0.38, 0.22, 0.26, 0.02, 1), []);
  const beamNSGeo = useMemo(() => createBeveledBoxGeometry(0.26, 0.22, nEntD - 0.8, 0.032, 2), [nEntD]);
  const beamEWGeo = useMemo(() => createBeveledBoxGeometry(wEntD - 0.8, 0.22, 0.26, 0.032, 2), [wEntD]);
  const purlinNSGeo = useMemo(() => createBeveledBoxGeometry(nsTotalW - 1.4, 0.14, 0.22, 0.024, 2), [nsTotalW]);
  const purlinEWGeo = useMemo(() => createBeveledBoxGeometry(0.22, 0.14, ewEntLen - 0.6, 0.024, 2), [ewEntLen]);
  const brazierGeo = useMemo(() => createBronzeBrazierGeometry(), []);
  const coalBedGeo = useMemo(() => createBrazierCoalBedGeometry(), []);
  const statueGeo = useMemo(() => createClassicalStatueGeometry(), []);
  const stoaPedNGeo = useMemo(() => createPedimentTriangleGeometry(nEntD + 0.6, 2.0, 0.5), [nEntD]);
  const stoaPedSGeo = useMemo(() => createPedimentTriangleGeometry(sEntD, 1.9, 0.5), [sEntD]);
  const tripPedGeo = useMemo(() => createPedimentTriangleGeometry(m.tripartiteW + 0.5, 2.1, 0.5), [m.tripartiteW]);
  const gableNRoofGeo = useMemo(() => createPitchedGableRoofGeometry(nsTotalW + 0.8, nEntD + 0.8, 2.0, 0.35), [nsTotalW, nEntD]);
  const gableSRoofGeo = useMemo(() => createPitchedGableRoofGeometry(nsTotalW + 0.8, sEntD + 0.1, 1.9, 0.32), [nsTotalW, sEntD]);
  const shedERoofGeo = useMemo(() => createShedRoofGeometry(ewEntLen - 0.1, eEntD + 0.6, 1.35, 0.12), [ewEntLen, eEntD]);
  const shedWRoofGeo = useMemo(() => createShedRoofGeometry(ewEntLen - 0.1, wEntD + 0.6, 1.35, 0.12), [ewEntLen, wEntD]);
  const amphoraGeo = useMemo(() => createAmphoraGeometry(), []);
  // R6: Framed North Propylon pediment with recessed tympanum, solid rear closure & projecting geison mouldings
  // Matched to N-S gable ridge: roof ends just behind the stone pediment front frame so tympanum & rosette show cleanly!
  const propPedGeo = useMemo(() => createClassicalFramedPedimentGeometry(12.6, 2.04, 0.72, 0.30), []);
  const propRoofGeo = useMemo(() => createPitchedGableRoofGeometry(3.85, 12.6, 2.06, 0.25), []);
  const tripRoofGeo = useMemo(() => createPitchedGableRoofGeometry(m.tripartiteD + 0.8, m.tripartiteW + 0.8, 2.1, 0.3), [m.tripartiteD, m.tripartiteW]);

  useEffect(() => {
    return () => {
      brazierGeo.dispose();
      coalBedGeo.dispose();
    };
  }, [brazierGeo, coalBedGeo]);

  useEffect(() => {
    return () => {
      plinthGeo.dispose();
      abacusGeo.dispose();
      nstBasePadGeo.dispose();
      nstBlockGeo.dispose();
      benchGeo.dispose();
      dentilGeo.dispose();
      beamNSGeo.dispose();
      beamEWGeo.dispose();
      purlinNSGeo.dispose();
      purlinEWGeo.dispose();
      statueGeo.dispose();
      stoaPedNGeo.dispose();
      stoaPedSGeo.dispose();
      tripPedGeo.dispose();
      gableNRoofGeo.dispose();
      gableSRoofGeo.dispose();
      shedERoofGeo.dispose();
      shedWRoofGeo.dispose();
      amphoraGeo.dispose();
      propPedGeo.dispose();
      propRoofGeo.dispose();
      tripRoofGeo.dispose();
      causewayGeo.dispose();
    };
  }, [plinthGeo, abacusGeo, nstBasePadGeo, nstBlockGeo, benchGeo, dentilGeo, beamNSGeo, beamEWGeo, purlinNSGeo, purlinEWGeo, statueGeo, stoaPedNGeo, stoaPedSGeo, tripPedGeo, gableNRoofGeo, gableSRoofGeo, shedERoofGeo, shedWRoofGeo, amphoraGeo, propPedGeo, propRoofGeo, tripRoofGeo, causewayGeo]);

  // Outer columns sit cleanly on raised stylobate top (baseY + 0.30); total column ≈ 4.14 m (AG-01)
  const plinthRef = useInstanced(cols.length, (d, i) => {
    d.position.set(cols[i].x, baseY + 0.38, cols[i].z);
  });
  const atticRef = useInstanced(cols.length, (d, i) => {
    d.position.set(cols[i].x, baseY + 0.50, cols[i].z);
  });
  const shaftRef = useInstanced(cols.length, (d, i) => {
    d.position.set(cols[i].x, baseY + 0.76, cols[i].z);
  });
  const capRef = useInstanced(cols.length, (d, i) => {
    d.position.set(cols[i].x, baseY + 4.02, cols[i].z);
  });
  const abacusRef = useInstanced(cols.length, (d, i) => {
    d.position.set(cols[i].x, baseY + 4.52, cols[i].z);
  });
  const aoRef = useInstanced(cols.length, (d, i) => {
    d.position.set(cols[i].x, baseY + 0.303, cols[i].z);
    d.rotation.set(-Math.PI / 2, 0, 0);
    d.scale.set(1.64, 1.64, 1);
  });

  // Double-aisled N/S stoa classical round inner marble columns on square molded plinths
  // (preserving the square foundation pads on Spanu 2013 Fig. 1)
  const innerPlinthRef = useInstanced(innerCols.length, (d, i) => {
    d.position.set(innerCols[i].x, baseY + 0.38, innerCols[i].z);
  });
  const innerAtticRef = useInstanced(innerCols.length, (d, i) => {
    d.position.set(innerCols[i].x, baseY + 0.50, innerCols[i].z);
  });
  const innerShaftRef = useInstanced(innerCols.length, (d, i) => {
    d.position.set(innerCols[i].x, baseY + 0.76, innerCols[i].z);
  });
  const innerCapRef = useInstanced(innerCols.length, (d, i) => {
    d.position.set(innerCols[i].x, baseY + 4.02, innerCols[i].z);
  });
  const innerAbacusRef = useInstanced(innerCols.length, (d, i) => {
    d.position.set(innerCols[i].x, baseY + 4.31, innerCols[i].z);
  });
  const innerAoRef = useInstanced(innerCols.length, (d, i) => {
    d.position.set(innerCols[i].x, baseY + 0.303, innerCols[i].z);
    d.rotation.set(-Math.PI / 2, 0, 0);
    d.scale.set(1.64, 1.64, 1);
  });
  // NST-04: explicit 1.30 × 1.20 m limestone base pads under double-aisle central supports (Romagnoli 2012, E34)
  const innerBasePadRef = useInstanced(innerCols.length, (d, i) => {
    d.position.set(innerCols[i].x, baseY + 0.38, innerCols[i].z);
    d.rotation.set(0, 0, 0);
    d.scale.set(1, 1, 1);
  });
  // NST-02/03: North Stoa alternating 0.90 × 1.15 m column blocks & 0.90 × 1.48 m intervening slabs (E34)
  const northBlockSpecs = useMemo(() => {
    const out: Array<{ x: number; len: number; isSupport: boolean }> = [];
    const nCols = cols.filter((c) => Math.abs(c.z - m.courtMinZ) < 0.05).sort((a, b) => a.x - b.x);
    for (let i = 0; i < nCols.length; i++) {
      out.push({ x: nCols[i].x, len: NORTH_STOA_METRICS.outerBlockL, isSupport: true });
      if (i + 1 < nCols.length && nCols[i + 1].x - nCols[i].x < 5.0) {
        const midX = (nCols[i].x + nCols[i + 1].x) * 0.5;
        const gapLen = Math.max(0.4, nCols[i + 1].x - nCols[i].x - NORTH_STOA_METRICS.outerBlockL - 0.04);
        out.push({ x: midX, len: Math.min(gapLen, NORTH_STOA_METRICS.interBlockL), isSupport: false });
      }
    }
    return out;
  }, [cols, m.courtMinZ]);
  const northStylobateBlocksRef = useInstanced(northBlockSpecs.length, (d, i) => {
    const sp = northBlockSpecs[i];
    d.position.set(sp.x, baseY + 0.308, m.courtMinZ);
    d.rotation.set(0, 0, 0);
    d.scale.set(sp.len, 1, 1);
  });

  const raftersNS = useMemo(() => {
    const out: number[] = [];
    for (let x = m.outerMinX + 2.0; x <= m.outerMaxX - 2.0; x += 3.2) out.push(x);
    return out;
  }, [m.outerMinX, m.outerMaxX]);
  const raftersEW = useMemo(() => {
    const out: number[] = [];
    for (let z = m.courtMinZ + 1.6; z <= m.courtMaxZ - 1.6; z += 3.4) out.push(z);
    return out;
  }, [m.courtMinZ, m.courtMaxZ]);

  // Batch cedar tie-beams & purlins into 4 exact-dimensioned beveled InstancedMeshes (unstretched bevels!)
  const beamNSSpecs = useMemo(() => {
    const out: Array<[number, number, number, number]> = [];
    const sScaleZ = (sEntD - 0.8) / (nEntD - 0.8);
    for (const rx of raftersNS) {
      out.push([rx, baseY + 4.265, nEntCZ, 1]);
      out.push([rx, baseY + 4.265, sEntCZ, sScaleZ]);
    }
    return out;
  }, [raftersNS, baseY, nEntCZ, sEntCZ, nEntD, sEntD]);

  const beamEWSpecs = useMemo(() => {
    const out: Array<[number, number, number, number]> = [];
    const eScaleX = (eEntD - 0.8) / (wEntD - 0.8);
    for (const rz of raftersEW) {
      out.push([wEntCX, baseY + 4.265, rz, 1]);
      out.push([eEntCX, baseY + 4.265, rz, eScaleX]);
    }
    return out;
  }, [raftersEW, baseY, wEntCX, eEntCX, wEntD, eEntD]);

  const purlinNSSpecs = useMemo(() => {
    const out: Array<[number, number, number]> = [];
    for (const pzOff of [-3.4, 0, 3.4]) {
      out.push([nsCenterX, baseY + 4.445, nEntCZ + pzOff]);
      out.push([nsCenterX, baseY + 4.445, sEntCZ + pzOff]);
    }
    return out;
  }, [baseY, nEntCZ, sEntCZ, nsCenterX]);

  const purlinEWSpecs = useMemo(
    () => [
      [wEntCX, baseY + 4.445, m.centerZ] as [number, number, number],
      [eEntCX, baseY + 4.445, m.centerZ] as [number, number, number],
    ],
    [baseY, wEntCX, eEntCX, m.centerZ]
  );

  const beamNSRef = useInstanced(beamNSSpecs.length, (d, i) => {
    const [bx, by, bz, sz] = beamNSSpecs[i];
    d.position.set(bx, by, bz);
    d.rotation.set(0, 0, 0);
    d.scale.set(1, 1, sz);
  });
  const beamEWRef = useInstanced(beamEWSpecs.length, (d, i) => {
    const [bx, by, bz, sx] = beamEWSpecs[i];
    d.position.set(bx, by, bz);
    d.rotation.set(0, 0, 0);
    d.scale.set(sx, 1, 1);
  });
  const purlinNSRef = useInstanced(purlinNSSpecs.length, (d, i) => {
    const [bx, by, bz] = purlinNSSpecs[i];
    d.position.set(bx, by, bz);
    d.rotation.set(0, 0, 0);
    d.scale.set(1, 1, 1);
  });
  const purlinEWRef = useInstanced(purlinEWSpecs.length, (d, i) => {
    const [bx, by, bz] = purlinEWSpecs[i];
    d.position.set(bx, by, bz);
    d.rotation.set(0, 0, 0);
    d.scale.set(1, 1, 1);
  });

  // Classical marble dentil blocks running continuously underneath all 4 extended stoa cornices (1 draw call!)
  const dentilSpecs = useMemo(() => {
    const out: Array<[number, number, number, number]> = [];
    for (let x = m.courtMinX + 1.1; x <= m.courtMaxX - 1.1; x += 0.92) {
      out.push([x, baseY + 5.71, m.courtMinZ + entExt - 0.05, 0]);
      out.push([x, baseY + 5.71, m.courtMaxZ - entExt + 0.05, 0]);
    }
    for (let z = m.courtMinZ + 1.3; z <= m.courtMaxZ - 1.3; z += 0.92) {
      out.push([m.courtMinX + entExt - 0.05, baseY + 5.71, z, Math.PI / 2]);
      out.push([m.courtMaxX - entExt + 0.05, baseY + 5.71, z, Math.PI / 2]);
    }
    return out;
  }, [m.courtMinX, m.courtMaxX, m.courtMinZ, m.courtMaxZ, baseY, entExt]);

  const dentilRef = useInstanced(dentilSpecs.length, (d, i) => {
    const [dx, dy, dz, ry] = dentilSpecs[i];
    d.position.set(dx, dy, dz);
    d.rotation.set(0, ry, 0);
  });

  // Stage 7: Instanced 150 CE Agora margin dressing (amphora clusters, votive stelai & North Propylon approach kerbstones)
  const stoaAmphoraSpecs = useMemo(
    () => [
      // West Stoa tabernae jamb clusters
      [m.outerMinX + 1.55, baseY + 0.30, -54.2, 0.04, 0.2, 0.02, 1.04],
      [m.outerMinX + 1.98, baseY + 0.30, -53.85, -0.06, 1.4, 0.05, 0.90],
      [m.outerMinX + 1.48, baseY + 0.30, -53.45, 0.05, 2.5, -0.03, 0.96],
      [m.outerMinX + 1.55, baseY + 0.30, -40.2, -0.03, 0.8, 0.04, 1.08],
      [m.outerMinX + 1.96, baseY + 0.30, -40.55, 0.06, 2.1, -0.04, 0.88],
      // East Stoa tabernae jamb clusters
      [m.outerMaxX - 1.55, baseY + 0.30, -11.8, 0.05, 1.1, -0.04, 1.02],
      [m.outerMaxX - 1.98, baseY + 0.30, -11.45, -0.04, 2.7, 0.03, 0.91],
      [m.outerMaxX - 1.52, baseY + 0.30, 5.8, -0.05, 0.4, 0.04, 1.06],
      [m.outerMaxX - 1.94, baseY + 0.30, 6.25, 0.04, 1.9, -0.05, 0.93],
      [m.outerMaxX - 1.48, baseY + 0.30, 6.65, 0.03, 3.0, 0.02, 0.86],
      // North Stoa sheltered inner corners flanking the Propylon axis
      [m.centerX - 8.2, baseY + 0.30, m.outerMinZ + 1.45, 0.04, 0.7, 0.03, 1.05],
      [m.centerX - 8.72, baseY + 0.30, m.outerMinZ + 1.75, -0.05, 2.2, -0.04, 0.92],
      [m.centerX + 8.2, baseY + 0.30, m.outerMinZ + 1.45, -0.04, 1.6, 0.03, 1.03],
      [m.centerX + 8.72, baseY + 0.30, m.outerMinZ + 1.75, 0.05, 0.3, -0.03, 0.89],
    ],
    [m.outerMinX, m.outerMaxX, m.outerMinZ, m.centerX, baseY]
  );

  const agoraSteleSpecs = useMemo(
    () => [
      // Slim honorific/votive limestone stelai along sheltered stoa back-wall margins
      [m.outerMinX + 1.18, baseY + 1.06, -32.0, Math.PI / 2, 1.0],
      [m.outerMinX + 1.18, baseY + 1.02, -20.0, Math.PI / 2, 0.94],
      [m.outerMaxX - 1.18, baseY + 1.08, -48.0, -Math.PI / 2, 1.04],
      [m.outerMaxX - 1.18, baseY + 1.01, -26.0, -Math.PI / 2, 0.92],
      [m.centerX - 14.0, baseY + 1.05, m.outerMinZ + 1.22, 0, 0.98],
      [m.centerX + 14.0, baseY + 1.07, m.outerMinZ + 1.22, 0, 1.02],
    ],
    [m.outerMinX, m.outerMaxX, m.outerMinZ, m.centerX, baseY]
  );

  const agoraKerbSpecs = useMemo(() => {
    const out: Array<[number, number, number, number, number, number]> = [];
    const offsets = [-6.5, -12.0, -17.5, -23.0, -28.0];
    for (let i = 0; i < offsets.length; i++) {
      const dz = offsets[i];
      for (const side of [-1, 1]) {
        const lx = m.centerX + side * (4.92 + (i % 2) * 0.16);
        const lz = m.outerMinZ + dz;
        const w = civicLocalToWorld(lx, lz);
        const gy = sampleTerrainHeight(w.x, w.z);
        const h = i === 0 || i === 4 ? 0.92 : 0.62 + (i % 2) * 0.14;
        // Seat bottom 0.25 m into terrain so approach milestones never float
        out.push([lx, gy + h * 0.5 - 0.25, lz, (i * 0.37 + side * 0.12), h, i === 0 ? 1.15 : 0.92]);
      }
    }
    return out;
  }, [m.centerX, m.outerMinZ]);

  const agoraAmphoraRef = useInstanced(stoaAmphoraSpecs.length, (d, i) => {
    const [ax, ay, az, rx, ry, rz, sc] = stoaAmphoraSpecs[i];
    d.position.set(ax, ay, az);
    d.rotation.set(rx, ry, rz);
    d.scale.set(sc, sc * (0.96 + (i % 3) * 0.04), sc);
  });
  const agoraSteleRef = useInstanced(agoraSteleSpecs.length, (d, i) => {
    const [sx, sy, sz, ry, sc] = agoraSteleSpecs[i];
    d.position.set(sx, sy, sz);
    d.rotation.set(0, ry, 0);
    d.scale.set(sc, sc, 1);
  });
  const agoraKerbRef = useInstanced(agoraKerbSpecs.length, (d, i) => {
    const [kx, ky, kz, ry, h, sc] = agoraKerbSpecs[i];
    d.position.set(kx, ky, kz);
    d.rotation.set((i % 2 === 0 ? 0.025 : -0.02), ry, 0.015);
    d.scale.set(sc, h / 0.72, sc * 0.85);
  });

  const steleGeo = useMemo(() => createBeveledBoxGeometry(0.62, 1.52, 0.24, 0.032, 1), []);
  const kerbGeo = useMemo(() => createBeveledBoxGeometry(0.46, 0.72, 0.68, 0.065, 2), []);
  useEffect(() => {
    return () => {
      steleGeo.dispose();
      kerbGeo.dispose();
    };
  }, [steleGeo, kerbGeo]);

  const showDressing = isRoman && !isStrict;
  const glassMat = qualityPreset === 'high' ? kit.romanGlassTransmissive : kit.romanGlass;

  return (
    <group name="feature-agora" onClick={(e) => { e.stopPropagation(); onSelect('agora'); }}>
      {/* Main Proconnesos/veined marble civic plaza — top at baseY + 0.18 */}
      <mesh position={[nsCenterX, baseY - 0.02, (m.outerMinZ + m.outerMaxZ) / 2]} receiveShadow material={mat(kit.agoraMarblePaving, 'B')}>
        <boxGeometry args={[nsTotalW, 0.4, m.outerMaxZ - m.outerMinZ - 0.1]} />
      </mesh>

      {/* East Agora Entrance Vestibule irregular polychrome opus sectile ONLY (Angiolillo 2022, E26) */}
      <mesh
        position={[eStoaCX, baseY + 0.315, m.centerZ]}
        rotation={[-Math.PI / 2, 0, 0]}
        receiveShadow
        material={mat(kit.opusSectileVestibule, 'B')}
      >
        <planeGeometry args={[6.8, 6.8]} />
      </mesh>

      {/* Recessed perimeter stone rainwater gutter inside the 62 × 82 m courtyard (shifted inward past extended stylobate & crepidoma) */}
      <mesh position={[m.centerX, baseY + 0.195, m.courtMinZ + 1.56]} receiveShadow material={mat(kit.limestoneDark, 'B')}>
        <boxGeometry args={[m.courtWidthEW - 2.68, 0.03, 0.44]} />
      </mesh>
      <mesh position={[m.centerX, baseY + 0.195, m.courtMaxZ - 1.56]} receiveShadow material={mat(kit.limestoneDark, 'B')}>
        <boxGeometry args={[m.courtWidthEW - 2.68, 0.03, 0.44]} />
      </mesh>
      <mesh position={[m.courtMinX + 1.56, baseY + 0.195, m.centerZ]} receiveShadow material={mat(kit.limestoneDark, 'B')}>
        <boxGeometry args={[0.44, 0.03, ewCourtLen - 3.56]} />
      </mesh>
      <mesh position={[m.courtMaxX - 1.56, baseY + 0.195, m.centerZ]} receiveShadow material={mat(kit.limestoneDark, 'B')}>
        <boxGeometry args={[0.44, 0.03, ewCourtLen - 3.56]} />
      </mesh>

      {/* Raised portico stylobate stone-slab paving extended +0.66 m inward past column centerlines (0.17 m margin beyond every 0.98 m plinth!) */}
      <mesh position={[nsCenterX, baseY + 0.24, nStoaCZ + 0.27]} receiveShadow material={mat(kit.agoraMarblePaving, 'B')}>
        <BeveledBox args={[nsTotalW + 0.24, 0.12, m.northStoaDepth + 0.78]} />
      </mesh>
      <mesh position={[nsCenterX, baseY + 0.24, sStoaCZ - 0.33]} receiveShadow material={mat(kit.agoraMarblePaving, 'B')}>
        <BeveledBox args={[nsTotalW + 0.24, 0.12, sStoaD + 0.66]} />
      </mesh>
      <mesh position={[wStoaCX + 0.27, baseY + 0.24, m.centerZ]} receiveShadow material={mat(kit.agoraMarblePaving, 'B')}>
        <BeveledBox args={[m.westStoaDepth + 0.78, 0.12, ewCourtLen - 1.34]} />
      </mesh>
      <mesh position={[eStoaCX - 0.27, baseY + 0.24, m.centerZ]} receiveShadow material={mat(kit.agoraMarblePaving, 'B')}>
        <BeveledBox args={[m.eastStoaDepth + 0.78, 0.12, ewCourtLen - 1.34]} />
      </mesh>

      {/* Subtle polychrome marble inlay anchoring the grand courtyard center */}
      <mesh position={[m.centerX, baseY + 0.198, m.centerZ]} receiveShadow material={mat(finishes.border, 'C')}>
        <BeveledBox args={[16.0, 0.035, 16.0]} />
      </mesh>
      <mesh position={[m.centerX, baseY + 0.23, m.centerZ]} receiveShadow material={mat(finishes.centre, 'C')}>
        <boxGeometry args={[12.4, 0.03, 12.4]} />
      </mesh>

      {/* North arrival Roman flagstone causeway with large blocks & organic earth/grass encroachment */}
      <mesh position={[m.centerX, baseY, m.outerMinZ - 16.0]} geometry={causewayGeo} receiveShadow material={mat(kit.stoneRoad, 'C')} />

      {/* Measured Central Agora Naiskos a Edicola (NK-01..07, Masturzo 1995 E24 — NO invented roof!) */}
      <group
        name="feature-agora-naiskos"
        position={[m.naiskosX, baseY + 0.18, m.naiskosZ]}
        onClick={(e) => {
          e.stopPropagation();
          onSelect('agora-naiskos');
        }}
      >
        <mesh position={[0, m.naiskosStepRise * 0.5, 0]} receiveShadow material={mat(kit.limestoneTrim, 'A')}>
          <BeveledBox args={[m.naiskosExtW + m.naiskosStepTread * 2, m.naiskosStepRise, m.naiskosExtD + m.naiskosStepTread * 2]} />
        </mesh>
        <mesh position={[0, m.naiskosStepRise + m.naiskosBaseMouldH * 0.5, 0]} receiveShadow material={mat(kit.limestoneTrim, 'A')}>
          <BeveledBox args={[m.naiskosExtW + 0.16, m.naiskosBaseMouldH, m.naiskosExtD + 0.16]} />
        </mesh>
        <mesh position={[0, m.naiskosStepRise + m.naiskosBaseMouldH + m.naiskosOrthostatH * 0.5, -m.naiskosExtD * 0.5 + 0.14]} castShadow receiveShadow material={mat(kit.limestoneWall, 'B')}>
          <BeveledBox args={[m.naiskosExtW, m.naiskosOrthostatH, 0.28]} />
        </mesh>
        <mesh position={[-m.naiskosExtW * 0.5 + 0.14, m.naiskosStepRise + m.naiskosBaseMouldH + m.naiskosOrthostatH * 0.5, 0]} castShadow receiveShadow material={mat(kit.limestoneWall, 'B')}>
          <BeveledBox args={[0.28, m.naiskosOrthostatH, m.naiskosExtD - 0.28]} />
        </mesh>
        <mesh position={[m.naiskosExtW * 0.5 - 0.14, m.naiskosStepRise + m.naiskosBaseMouldH + m.naiskosOrthostatH * 0.5, 0]} castShadow receiveShadow material={mat(kit.limestoneWall, 'B')}>
          <BeveledBox args={[0.28, m.naiskosOrthostatH, m.naiskosExtD - 0.28]} />
        </mesh>
        {[-0.64, 0.64].map((cx, ci) => (
          <mesh key={`nkc-${ci}`} position={[cx, m.naiskosStepRise + m.naiskosBaseMouldH + m.naiskosOrthostatH * 0.5, m.naiskosExtD * 0.5 - 0.51]} castShadow material={mat(kit.agoraMarbleShaftGray, 'C')}>
            <cylinderGeometry args={[0.15, 0.18, m.naiskosOrthostatH, 28]} />
          </mesh>
        ))}
        <mesh position={[0, m.naiskosStepRise + m.naiskosBaseMouldH + m.naiskosOrthostatH + m.naiskosArchitraveH * 0.5, 0]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'B')}>
          <BeveledBox args={[m.naiskosExtW + 0.24, m.naiskosArchitraveH, m.naiskosExtD + 0.24]} />
        </mesh>
      </group>

      {isRoman && (
        <>
          {/* Outer Corinthian colonnade: unified Carian ivory marble across plinth, base, shaft, capital & abacus */}
          <instancedMesh ref={plinthRef} args={[plinthGeo, undefined, cols.length]} castShadow receiveShadow material={mat(kit.columnMarbleTrim, 'B')} />
          <instancedMesh ref={atticRef} args={[atticGeo, undefined, cols.length]} castShadow receiveShadow material={mat(kit.columnMarbleTrim, 'B')} />
          <instancedMesh ref={shaftRef} args={[shaftGeo, undefined, cols.length]} castShadow receiveShadow material={mat(kit.agoraMarbleColumn, 'B')} />
          <instancedMesh ref={capRef} args={[capGeo, undefined, cols.length]} castShadow receiveShadow material={mat(kit.columnMarbleTrim, 'C')} />
          <instancedMesh ref={abacusRef} args={[abacusGeo, undefined, cols.length]} castShadow receiveShadow material={mat(kit.columnMarbleTrim, 'C')} />
          <instancedMesh ref={aoRef} args={[undefined, undefined, cols.length]} material={kit.contactAo}>
            <planeGeometry args={[1, 1]} />
          </instancedMesh>

          {/* Double-aisled N/S portico inner row: unified Carian ivory marble + NST-04 1.30×1.20 m limestone base pads (E34) */}
          <instancedMesh ref={innerBasePadRef} args={[nstBasePadGeo, undefined, innerCols.length]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'A')} />
          <instancedMesh ref={northStylobateBlocksRef} args={[nstBlockGeo, undefined, northBlockSpecs.length]} receiveShadow material={mat(kit.dressedPaleStone, 'A')} />
          <instancedMesh ref={innerPlinthRef} args={[plinthGeo, undefined, innerCols.length]} castShadow receiveShadow material={mat(kit.columnMarbleTrim, 'B')} />
          <instancedMesh ref={innerAtticRef} args={[atticGeo, undefined, innerCols.length]} castShadow receiveShadow material={mat(kit.columnMarbleTrim, 'B')} />
          <instancedMesh ref={innerShaftRef} args={[shaftGeo, undefined, innerCols.length]} castShadow receiveShadow material={mat(kit.agoraMarbleColumn, 'B')} />
          <instancedMesh ref={innerCapRef} args={[innerCapGeo, undefined, innerCols.length]} castShadow receiveShadow material={mat(kit.columnMarbleTrim, 'C')} />
          <instancedMesh ref={innerAbacusRef} args={[abacusGeo, undefined, innerCols.length]} castShadow receiveShadow material={mat(kit.columnMarbleTrim, 'C')} />
          <instancedMesh ref={innerAoRef} args={[undefined, undefined, innerCols.length]} material={kit.contactAo}>
            <planeGeometry args={[1, 1]} />
          </instancedMesh>

          {/* Ashlar rear stoa walls strictly between stylobate (+0.30) and architrave underside (+4.60) (batched) */}
          {backWallsGeo && (
            <mesh geometry={backWallsGeo} castShadow receiveShadow material={mat(kit.limestoneWall, 'B')} />
          )}
          {/* Shaded interior portico wall liners keeping exterior Agora walls sunlit */}
          {backWallsInteriorGeo && (
            <mesh geometry={backWallsInteriorGeo} receiveShadow material={mat(kit.limestoneWallShaded, 'B')} />
          )}

          {/* AG-08: 1.30 m marble wainscoting dado flush against West back wall (batched) + subtle carved upper relief fascia (interpretive R7) */}
          {westDadoGeo && (
            <mesh geometry={westDadoGeo} receiveShadow material={mat(kit.dressedPaleStone, 'B')} />
          )}
          {[-56, -42, -10, 4].map((dz) => (
            <mesh
              key={`west-dado-relief-${dz}`}
              position={[m.outerMinX + 0.75, baseY + 0.30 + m.westMarbleDadoH + 0.14, dz]}
              rotation={[0, Math.PI / 2, 0]}
              geometry={westDadoReliefGeo}
              receiveShadow
              material={mat(kit.carvedReliefStone, 'D')}
            />
          ))}

          {/* Recessed civic tabernae doorways with #13 alpha-masked bronze transom grilles (trims & recesses batched) */}
          {tabernaeTrimGeo && (
            <mesh geometry={tabernaeTrimGeo} castShadow material={mat(kit.limestoneTrim, 'C')} />
          )}
          {tabernaeRecessGeo && (
            <mesh geometry={tabernaeRecessGeo} receiveShadow material={mat(kit.limestoneWallShaded, 'C')} />
          )}
          {tabernaeDoorsGeo && (
            <mesh geometry={tabernaeDoorsGeo} castShadow receiveShadow material={mat(kit.timberDark, 'C')} />
          )}
          {[-56, -42, -10, 4].map((dz) => (
            <group key={`tab-${dz}`}>
              {[m.outerMinX + 0.77, m.outerMaxX - 0.77].map((wx, wi) => (
                <group key={wi} position={[wx, baseY + 1.65, dz]}>
                  {/* #13 Alpha-masked Roman bronze transom lattice grille with matched cutout shadow */}
                  <mesh
                    position={[wi === 0 ? 0.22 : -0.22, 1.02, 0]}
                    rotation={[0, Math.PI / 2, 0]}
                    castShadow
                    material={kit.bronzeGrille}
                    customDepthMaterial={kit.bronzeGrilleDepthMat}
                  >
                    <planeGeometry args={[1.76, 0.62]} />
                  </mesh>
                </group>
              ))}
            </group>
          ))}

          {/* Three-fascia white Milas stepped architrave, frieze & cornice (batched into 2 draw calls) */}
          {entablatureTrimGeo && (
            <mesh geometry={entablatureTrimGeo} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')} />
          )}
          {entablatureFriezeGeo && (
            <mesh geometry={entablatureFriezeGeo} castShadow receiveShadow material={mat(kit.polychromeAccentMarble, 'C')} />
          )}

          {/* Coffered Mediterranean cedar ceiling soffit decks (batched into 1 draw call) */}
          {ceilingSoffitsGeo && (
            <mesh geometry={ceilingSoffitsGeo} receiveShadow material={mat(kit.timberCeiling, 'C')} />
          )}

          {/* Double-pitched gable roofs on double-aisled N/S stoas + triangular pedimented gable ends! */}
          <mesh position={[nsCenterX, baseY + 6.17, nEntCZ]} geometry={gableNRoofGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')} />
          <mesh position={[nsCenterX, baseY + 6.17, sEntCZ - 0.08]} geometry={gableSRoofGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')} />
          <mesh position={[m.outerMinX, baseY + 6.17, nEntCZ]} rotation={[0, Math.PI / 2, 0]} geometry={stoaPedNGeo} castShadow material={mat(kit.limestoneTrim, 'C')} />
          <mesh position={[m.outerMaxX, baseY + 6.17, nEntCZ]} rotation={[0, Math.PI / 2, 0]} geometry={stoaPedNGeo} castShadow material={mat(kit.limestoneTrim, 'C')} />
          <mesh position={[m.outerMinX, baseY + 6.17, sEntCZ - 0.08]} rotation={[0, Math.PI / 2, 0]} geometry={stoaPedSGeo} castShadow material={mat(kit.limestoneTrim, 'C')} />
          <mesh position={[m.outerMaxX, baseY + 6.17, sEntCZ - 0.08]} rotation={[0, Math.PI / 2, 0]} geometry={stoaPedSGeo} castShadow material={mat(kit.limestoneTrim, 'C')} />
          <mesh position={[wEntCX, baseY + 6.17, m.centerZ]} rotation={[0, -Math.PI / 2, 0]} geometry={shedWRoofGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')} />
          <mesh position={[eEntCX, baseY + 6.17, m.centerZ]} rotation={[0, Math.PI / 2, 0]} geometry={shedERoofGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')} />

          {/* Instanced carved classical marble dentil frieze running under all 4 courtyard cornices */}
          <instancedMesh ref={dentilRef} args={[dentilGeo, undefined, dentilSpecs.length]} material={mat(kit.limestoneTrim, 'C')} />

          {/* Lower marble crepidoma step cleanly outside the extended stylobate (batched into 1 draw call) */}
          {crepidomaTrimGeo && (
            <mesh geometry={crepidomaTrimGeo} receiveShadow material={mat(kit.limestoneTrim, 'B')} />
          )}

          {/* 4 exact-dimensioned beveled cedar framing InstancedMeshes (unstretched bevels, ZERO intersecting faces!) */}
          <instancedMesh ref={beamNSRef} args={[beamNSGeo, undefined, beamNSSpecs.length]} material={mat(kit.timberDark, 'C')} />
          <instancedMesh ref={beamEWRef} args={[beamEWGeo, undefined, beamEWSpecs.length]} material={mat(kit.timberDark, 'C')} />
          <instancedMesh ref={purlinNSRef} args={[purlinNSGeo, undefined, purlinNSSpecs.length]} material={mat(kit.timberDark, 'C')} />
          <instancedMesh ref={purlinEWRef} args={[purlinEWGeo, undefined, purlinEWSpecs.length]} material={mat(kit.timberDark, 'C')} />

          {/* Monumental North Propylon entrance portico framing arrival axis at x=18, z=-82.0 */}
          <group name="agora-north-propylon" position={[m.centerX, baseY, m.outerMinZ - 1.5]}>
            {/* Solid stone stylobate podium seating all 4 Propylon column plinths cleanly */}
            <mesh position={[0, 0.12, -0.4]} receiveShadow material={mat(kit.limestoneTrim, 'C')}>
              <BeveledBox args={[12.8, 0.24, 3.6]} />
            </mesh>
            {[-5.6, -4.4, 4.4, 5.6].map((px, i) => (
              <group key={`prop-col-${i}`} position={[px, 0, -0.4]}>
                <mesh position={[0, 0.34, 0]} castShadow material={mat(kit.columnMarbleTrim, 'C')}>
                  <BeveledBox args={[0.96, 0.22, 0.96]} />
                </mesh>
                <mesh position={[0, 2.52, 0]} castShadow material={mat(kit.agoraMarbleColumn, 'C')}>
                  <cylinderGeometry args={[0.31, 0.36, colH, 32]} />
                </mesh>
                <mesh position={[0, 4.70, 0]} castShadow material={mat(kit.columnMarbleTrim, 'C')}>
                  <BeveledBox args={[0.9, 0.2, 0.9]} />
                </mesh>
              </group>
            ))}
            <mesh position={[0, 5.10, -0.2]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')}>
              <BeveledBox args={[12.4, 0.56, 3.6]} />
            </mesh>
            <mesh position={[0, 5.53, -0.2]} castShadow receiveShadow material={mat(kit.polychromeAccentMarble, 'C')}>
              <BeveledBox args={[12.6, 0.3, 3.8]} />
            </mesh>
            <mesh position={[0, 5.82, -0.2]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')}>
              <BeveledBox args={[13.0, 0.26, 4.1]} />
            </mesh>
            {/* R6/R7: Framed North & South classical pediments proud of N-S gable roof + interpretive tympanum rosette & acroteria */}
            <mesh position={[0, 5.95, -2.55]} rotation={[0, Math.PI, 0]} geometry={propPedGeo} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')} />
            <mesh position={[0, 5.95, 2.15]} geometry={propPedGeo} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')} />
            {/* Interpretive 3D carved stone patera/shield boss inside recessed tympanum */}
            <group position={[0, 6.72, -2.72]}>
              <mesh castShadow receiveShadow material={mat(kit.dressedPaleStone, 'D')}>
                <torusGeometry args={[0.38, 0.065, 10, 24]} />
              </mesh>
              <mesh scale={[1, 1, 0.35]} castShadow receiveShadow material={mat(kit.dressedPaleStone, 'D')}>
                <sphereGeometry args={[0.20, 14, 10]} />
              </mesh>
            </group>
            {/* Three modest acroteria plinth blocks */}
            <mesh position={[0, 8.16, -2.52]} castShadow material={mat(kit.dressedPaleStone, 'D')}>
              <BeveledBox args={[0.52, 0.36, 0.48]} />
            </mesh>
            <mesh position={[-6.42, 6.26, -2.52]} castShadow material={mat(kit.dressedPaleStone, 'D')}>
              <BeveledBox args={[0.38, 0.34, 0.42]} />
            </mesh>
            <mesh position={[6.42, 6.26, -2.52]} castShadow material={mat(kit.dressedPaleStone, 'D')}>
              <BeveledBox args={[0.38, 0.34, 0.42]} />
            </mesh>
            <mesh position={[0, 5.95, -0.2]} rotation={[0, Math.PI / 2, 0]} geometry={propRoofGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'C')} />
          </group>

          {showDressing && (
            <group name="agora-dressing">
              {/* #1 Beveled marble seating benches */}
              {[-44, -8].map((z) => (
                <group key={`bench-${z}`}>
                  <mesh position={[m.outerMinX + 1.8, baseY + 0.58, z]} geometry={benchGeo} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')} />
                  <mesh position={[m.outerMaxX - 1.8, baseY + 0.58, z]} geometry={benchGeo} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')} />
                </group>
              ))}
              {/* Recessed Roman marble lustral fountain pool with animated caustics & central bronze spout */}
              <group name="agora-lustral-fountain" position={[29.0, baseY + 0.18, -26.0]}>
                {/* Stepped base plinth, hollow perimeter parapet walls & coping rim (batched 1 draw call) */}
                {fountainTrimGeo && (
                  <mesh geometry={fountainTrimGeo} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')} />
                )}
                {/* Submerged pale marble basin floor */}
                <mesh position={[0, 0.18, 0]} receiveShadow material={mat(kit.agoraMarblePaving, 'C')}>
                  <BeveledBox args={[3.78, 0.08, 3.78]} />
                </mesh>
                {/* Central carved Roman marble pedestal, shallow bowl & bronze spout finial */}
                <mesh position={[0, 0.58, 0]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')}>
                  <cylinderGeometry args={[0.22, 0.28, 0.72, 14]} />
                </mesh>
                <mesh position={[0, 0.98, 0]} castShadow receiveShadow material={mat(kit.agoraMarbleColumn, 'C')}>
                  <cylinderGeometry args={[0.52, 0.22, 0.16, 18]} />
                </mesh>
                <mesh position={[0, 1.14, 0]} castShadow material={mat(kit.bronzeHardware, 'C')}>
                  <cylinderGeometry args={[0.045, 0.095, 0.22, 10]} />
                </mesh>
                {/* Translucent animated pool water recessed 14 cm below coping rim */}
                <ProximityReflectorWater
                  width={3.72}
                  depth={3.72}
                  position={[0, 0.66, 0]}
                  worldCenter={(() => {
                    const w = civicLocalToWorld(29.0, -26.0);
                    return [w.x, baseY + 0.84, w.z] as [number, number, number];
                  })()}
                  qualityPreset={qualityPreset}
                  color="#27828f"
                  threshold={55}
                  hasSpout
                />
              </group>
              {/* Oxidized Roman Bronze Tripod Braziers with lumpy coal bed & flickering flame */}
              {AGORA_BRAZIER_POSITIONS.map(([bx, by, bz], bi) => (
                <RomanBrazier
                  key={`ag-brazier-${bi}`}
                  position={[bx, by, bz]}
                  scale={1.38}
                  variant="ceremonial"
                  kit={kit}
                  withLight={false}
                  lightIntensity={4.5}
                  lightDistance={12}
                  reducedMotion={reducedMotion}
                />
              ))}
              {/* Market stalls with #11 refractive Roman blown-glass vessels */}
              {[{ x: 2.0, z: -50.0 }, { x: 35.0, z: -2.0 }].map((st, idx) => (
                <group key={`stall-${idx}`} position={[st.x, baseY + 0.18, st.z]}>
                  {[[-1.4, -0.9], [1.4, -0.9], [-1.4, 0.9], [1.4, 0.9]].map(([px, pz], pi) => (
                    <mesh key={pi} position={[px, 1.25, pz]} castShadow material={kit.timberDark}>
                      <BeveledBox args={[0.1, 2.5, 0.1]} bevel={0.016} />
                    </mesh>
                  ))}
                  <mesh position={[0, 2.55, 0]} rotation={[0.08, 0, 0]} castShadow material={kit.linenCanopy}>
                    <BeveledBox args={[3.3, 0.05, 2.3]} bevel={0.012} />
                  </mesh>
                  <mesh position={[0, 0.45, 0]} castShadow receiveShadow material={kit.timberDark}>
                    <BeveledBox args={[2.6, 0.9, 1.0]} />
                  </mesh>
                  <mesh position={[-0.75, 0.9, 0.05]} geometry={amphoraGeo} material={kit.terracottaRoof} />
                  <mesh position={[0.55, 0.9, -0.1]} geometry={amphoraGeo} scale={[0.92, 0.92, 0.92]} material={kit.terracottaRoof} />
                  <mesh position={[-1.75, 0.0, 0.45]} geometry={amphoraGeo} scale={[1.1, 1.05, 1.1]} material={kit.terracottaRoof} />
                  {/* #11 Smart Roman glass display jars */}
                  <mesh position={[0.0, 1.08, 0.1]} material={glassMat}>
                    <cylinderGeometry args={[0.11, 0.14, 0.34, 24]} />
                  </mesh>
                  <mesh position={[0.28, 1.04, 0.18]} material={glassMat}>
                    <sphereGeometry args={[0.13, 24, 18]} />
                  </mesh>
                </group>
              ))}
              {[[2.0, -2.0], [34.0, -50.0]].map(([px, pz], idx) => (
                <group key={`plinth-${idx}`} position={[px, baseY + 0.18, pz]}>
                  <mesh position={[0, 0.15, 0]} castShadow receiveShadow material={kit.limestoneDark}>
                    <BeveledBox args={[1.5, 0.3, 1.5]} />
                  </mesh>
                  <mesh position={[0, 0.85, 0]} castShadow receiveShadow material={kit.limestoneTrim}>
                    <BeveledBox args={[1.05, 1.1, 1.05]} />
                  </mesh>
                  <mesh position={[0, 1.48, 0]} castShadow material={kit.limestoneTrim}>
                    <BeveledBox args={[1.32, 0.18, 1.32]} />
                  </mesh>
                  {/* Sculpted Roman draped toga honorific marble statue */}
                  <mesh position={[0, 1.57, 0]} geometry={statueGeo} castShadow receiveShadow material={kit.agoraMarbleColumn} />
                </group>
              ))}
              {/* Restrained stoa-margin world dressing: instanced amphora clusters, votive stelai, approach kerbstones & East Stoa display tables */}
              <instancedMesh ref={agoraAmphoraRef} args={[amphoraGeo, undefined, stoaAmphoraSpecs.length]} castShadow receiveShadow material={kit.terracottaRoof} />
              <instancedMesh ref={agoraSteleRef} args={[steleGeo, undefined, agoraSteleSpecs.length]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'C')} />
              <instancedMesh ref={agoraKerbRef} args={[kerbGeo, undefined, agoraKerbSpecs.length]} castShadow receiveShadow material={mat(kit.limestoneWall, 'C')} />
              {[-36, -16].map((tz, ti) => (
                <group key={`e-table-${ti}`} position={[m.outerMaxX - 2.35, baseY + 0.30, tz]}>
                  <mesh position={[0, 0.42, 0]} castShadow receiveShadow material={mat(kit.timberDark, 'D')}>
                    <BeveledBox args={[0.92, 0.84, 2.2]} />
                  </mesh>
                  <mesh position={[0.1, 0.84, -0.55]} geometry={amphoraGeo} scale={[0.78, 0.78, 0.78]} material={kit.terracottaRoof} />
                </group>
              ))}
            </group>
          )}
        </>
      )}

      {!isRoman &&
        walls.map((w) => (
          <mesh key={`ev-${w.id}`} position={[w.cx, baseY + 0.38, w.cz]} material={mat(kit.limestoneDark, 'B')}>
            <BeveledBox args={[w.sizeX, 0.76, w.sizeZ]} />
          </mesh>
        ))}

      {/* SE Tripartite Building — POST-150 CE (late 2nd/early 3rd c. CE, Baldoni 2013/2014 E36).
          EXCLUDED from 150 CE default mode; shown ONLY in Evidence Mode as the exact measured surviving lower shell. */}
      {!isRoman && (
        <group
          name="feature-tripartite-building"
          position={[m.tripartiteX, baseY, m.tripartiteZ]}
          onClick={(e) => {
            e.stopPropagation();
            onSelect('tripartite-building');
          }}
        >
          {/* Derived exterior footprint: 13.75 m E-W × 23.77 m N-S (1.30 m side/dividers, 0.65 m front/rear) */}
          {/* North & South outer walls (1.30 m) */}
          <mesh position={[0, 0.56, -m.tripartiteD / 2 + 0.65]} material={mat(kit.limestoneDark, 'B')}>
            <BeveledBox args={[m.tripartiteW, 0.9, 1.30]} />
          </mesh>
          <mesh position={[0, 0.56, m.tripartiteD / 2 - 0.65]} material={mat(kit.limestoneDark, 'B')}>
            <BeveledBox args={[m.tripartiteW, 0.9, 1.30]} />
          </mesh>
          {/* Interior dividers (1.30 m) defining N=5.83 m, C=6.50 m, S=6.24 m halls × 12.45 m depth */}
          <mesh position={[0, 0.56, -m.tripartiteD / 2 + 1.30 + 5.83 + 0.65]} material={mat(kit.limestoneDark, 'A')}>
            <BeveledBox args={[m.tripartiteW - 1.30, 0.9, 1.30]} />
          </mesh>
          <mesh position={[0, 0.56, m.tripartiteD / 2 - 1.30 - 6.24 - 0.65]} material={mat(kit.limestoneDark, 'A')}>
            <BeveledBox args={[m.tripartiteW - 1.30, 0.9, 1.30]} />
          </mesh>
          {/* Rear east wall (0.65 m) */}
          <mesh position={[m.tripartiteW / 2 - 0.325, 0.56, 0]} material={mat(kit.limestoneDark, 'B')}>
            <BeveledBox args={[0.65, 0.9, m.tripartiteD - 2.60]} />
          </mesh>
          {/* Front west wall (0.65 m) split around exact 3.25 m central transverse passage */}
          <mesh position={[-m.tripartiteW / 2 + 0.325, 0.56, -6.75]} material={mat(kit.limestoneDark, 'B')}>
            <BeveledBox args={[0.65, 0.9, 10.26]} />
          </mesh>
          <mesh position={[-m.tripartiteW / 2 + 0.325, 0.56, 6.75]} material={mat(kit.limestoneDark, 'B')}>
            <BeveledBox args={[0.65, 0.9, 10.26]} />
          </mesh>
          {/* 4.10 × 3.50 m vestibule outline & 4.50 m marble basin outline (Baldoni 2014 p. 371/377) */}
          <mesh position={[-m.tripartiteW / 2 - 1.75, 0.22, 0]} material={kit.evidenceWire}>
            <boxGeometry args={[3.50, 0.25, 4.10]} />
          </mesh>
          <mesh position={[-m.tripartiteW / 2 + 1.45, 0.26, 0]} material={mat(kit.dressedPaleStone, 'B')}>
            <BeveledBox args={[1.2, 0.16, 4.50]} />
          </mesh>
        </group>
      )}
    </group>
  );
}
