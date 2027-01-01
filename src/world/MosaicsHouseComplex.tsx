import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { ProximityReflectorWater } from './ProximityReflectorWater.tsx';
import type { BoxCollider } from '../navigation/collisionEngine.ts';
import type { HistoricalLayer, Confidence } from '../data/schemas.ts';
import type { MaterialKit } from './proceduralMaterials.ts';
import { pickConfidenceMaterial } from './proceduralMaterials.ts';
import {
  createAmphoraGeometry,
  createBrazierCoalBedGeometry,
  createBronzeBrazierGeometry,
  createDisplacedBoulderGeometry,
  createSlopedTiledRoofSlabGeometry,
  createWeatheredGableRoofGeometry,
} from './architecturalGeometries.ts';
import { rngFrom } from './proceduralKit.ts';
import { RomanBrazier } from './RomanBrazier.tsx';
import { BeveledBox, mergeBeveledBoxes } from './BeveledBox.tsx';
import { MOSAICS_BASE_Y } from './terrain.ts';
import { rotatePointAround, VILLA_ROT_Y } from './civicTransform.ts';
import { useIasosStore, type LightingPreset, type QualityPreset } from '../state/useIasosStore.ts';

/**
 * Villa I / House of the Mosaics scaled to Baldıran 2026 (Höyük 18, E27, Fig. 4, pp. 132–135):
 *   - 4 northern living rooms opening SOUTH into Room 1 (pastas) above a 13 × 12 m peristyle court
 *   - Solid north exterior windbreak wall (with 2.0 m visitor walk opening at x = 207, z = 506)
 *   - Room 1 (pastas): 6.57 × 7.41 m reported (DISCREPANCY: E27 prints 89.68 m² vs arithmetic 48.68 m²)
 *   - Room 2 (NE, probable triclinium): 5.20 × 7.41 m (38.53 m²)
 *   - Room 3: 3.93 × 7.47 m (29.36 m²)
 *   - Room 4: 3.63 × 7.31 m (26.54 m²)
 *   - Room 5 (NW, probable cubiculum): 5.29 × 9.00 m (47.61 m²) + adjacent latrina/bath
 *   - 3-sided porticoes (W, S, E — NOT N, where pastas opens directly onto the court)
 *   - 3 small circular cistern rims; Corinthian roof tiles attested in excavation
 *   - CHRONOLOGY DISCIPLINE: Published luxury B&W octagonal and polychrome animal-hunt mosaics
 *     (bear, wild ass, dog) & red frescoes date to LATE 2nd–MID 3rd c. CE — NOT confirmed 150 CE!
 *     In 150 CE mode, show conservative early-Roman lime/stone paving and omit the later ~25 m
 *     south approach corridor. In Evidence Mode, display surviving plinths + corridor/mosaic outlines.
 */
export const VILLA_I_METRICS = {
  room1PastasDepth: 6.57,
  room1PastasReportedW: 7.41, // printed area 89.68 m² conflicts with 48.68 m²
  room2W: 5.20,
  room2D: 7.41,
  room3W: 3.93,
  room3D: 7.47,
  room4W: 3.63,
  room4D: 7.31,
  room5W: 5.29,
  room5D: 9.00,
  peristyleW: 13.0,
  peristyleD: 12.0,
  southCorridorLen: 25.0,
} as const;

export const MOSAICS_HOUSE_METRICS = {
  cx: 207,
  cz: 517,
  baseY: MOSAICS_BASE_Y, // 23.5 m
  minXLocal: -9.80,
  maxXLocal: 8.25,
  northZLocal: -11.0,
  southZLocal: 15.04,
  peristyleW: VILLA_I_METRICS.peristyleW,
  peristyleD: VILLA_I_METRICS.peristyleD,
  peristyleCenterZLocal: 9.04, // z_world = 526.04
  doorWidth: 2.0,
} as const;

export function getMosaicsHouseColliders(layer: HistoricalLayer): BoxCollider[] {
  const m = MOSAICS_HOUSE_METRICS;
  const maxH = layer === 'evidence_now' ? 1.4 : 4.2;
  const northZ = m.cz + m.northZLocal; // 506.0
  const southZ = m.cz + m.southZLocal; // 532.04
  const westX = m.cx + m.minXLocal; // 197.20
  const eastX = m.cx + m.maxXLocal; // 215.25
  const halfDoor = m.doorWidth / 2;

  return [
    {
      id: 'mosaics-wall-nw',
      kind: 'box',
      minX: westX,
      maxX: m.cx - halfDoor,
      minY: m.baseY - 0.5,
      maxY: m.baseY + maxH,
      minZ: northZ - 0.35,
      maxZ: northZ + 0.35,
      blocksMovement: true,
      featureId: 'mosaics-house',
    },
    {
      id: 'mosaics-wall-ne',
      kind: 'box',
      minX: m.cx + halfDoor,
      maxX: eastX,
      minY: m.baseY - 0.5,
      maxY: m.baseY + maxH,
      minZ: northZ - 0.35,
      maxZ: northZ + 0.35,
      blocksMovement: true,
      featureId: 'mosaics-house',
    },
    {
      id: 'mosaics-wall-w',
      kind: 'box',
      minX: westX - 0.35,
      maxX: westX + 0.35,
      minY: m.baseY - 0.5,
      maxY: m.baseY + maxH,
      minZ: northZ,
      maxZ: southZ,
      blocksMovement: true,
      featureId: 'mosaics-house',
    },
    {
      id: 'mosaics-wall-e',
      kind: 'box',
      minX: eastX - 0.35,
      maxX: eastX + 0.35,
      minY: m.baseY - 0.5,
      maxY: m.baseY + maxH,
      minZ: northZ,
      maxZ: southZ,
      blocksMovement: true,
      featureId: 'mosaics-house',
    },
    {
      id: 'mosaics-wall-s',
      kind: 'box',
      minX: westX,
      maxX: eastX,
      minY: m.baseY - 0.5,
      maxY: m.baseY + maxH,
      minZ: southZ - 0.35,
      maxZ: southZ + 0.35,
      blocksMovement: true,
      featureId: 'mosaics-house',
    },
  ];
}

interface MosaicsHouseProps {
  kit: MaterialKit;
  isRoman: boolean;
  isStrict: boolean;
  evidenceOverlay: 'off' | 'confidence' | 'strict';
  qualityPreset: QualityPreset;
  lightingPreset: LightingPreset;
  onSelect: () => void;
}

export function MosaicsHouseComplex({
  kit,
  isRoman,
  isStrict,
  evidenceOverlay,
  qualityPreset,
  lightingPreset,
  onSelect,
}: MosaicsHouseProps) {
  const reducedMotion = useIasosStore((s) => s.settings.reducedMotion);
  const mat = (normal: THREE.Material, conf: Confidence) =>
    evidenceOverlay === 'confidence' ? pickConfidenceMaterial(kit, conf) : normal;

  const m = MOSAICS_HOUSE_METRICS;
  const v = VILLA_I_METRICS;
  const showD = !isStrict && isRoman;
  const totalW = m.maxXLocal - m.minXLocal; // 18.05 m
  const totalD = m.southZLocal - m.northZLocal; // 26.04 m
  const midX = (m.minXLocal + m.maxXLocal) / 2; // -0.775 m
  const midZ = (m.northZLocal + m.southZLocal) / 2; // +2.02 m

  // Room x-boundaries derived directly from Baldıran 2026 Fig. 4 widths
  const r5MinX = m.minXLocal; // -9.80
  const r5MaxX = r5MinX + v.room5W; // -4.51
  const r4MaxX = r5MaxX + v.room4W; // -0.88
  const r3MaxX = r4MaxX + v.room3W; // +3.05 (Room 2 spans +3.05..+8.25 = m.maxXLocal)

  const northRoofGeo = useMemo(
    () => createSlopedTiledRoofSlabGeometry(totalW + 0.7, 14.2, 1.32, 0.14, 0.24, 18, 6, 311),
    [totalW]
  );
  const southRoofGeo = useMemo(
    () => createSlopedTiledRoofSlabGeometry(totalW + 0.7, 3.6, 1.25, 0.12, 0.24, 16, 4, 347),
    [totalW]
  );
  const sideRoofGeo = useMemo(
    () => createSlopedTiledRoofSlabGeometry(10.2, 3.1, 1.22, 0.12, 0.24, 12, 4, 389),
    []
  );
  const westWingRoofGeo = useMemo(
    () => createWeatheredGableRoofGeometry(9.3, 5.2, 0.95, 0.28, 613),
    []
  );
  // R9: Continuous stone/timber peristyle architrave ring resting directly atop `periCols` capitals + exposed rafter tails
  const periArchitraveGeo = useMemo(() => {
    const cz = m.peristyleCenterZLocal;
    const hx = m.peristyleW / 2 - 1.1; // 5.4 m
    const hz = m.peristyleD / 2 - 1.1; // 4.9 m
    return mergeBeveledBoxes([
      { pos: [0, 3.98, cz - hz], size: [hx * 2 + 0.65, 0.28, 0.48] },
      { pos: [0, 3.98, cz + hz], size: [hx * 2 + 0.65, 0.28, 0.48] },
      { pos: [-hx, 3.98, cz], size: [0.48, 0.28, hz * 2 + 0.65] },
      { pos: [hx, 3.98, cz], size: [0.48, 0.28, hz * 2 + 0.65] },
    ], 0.02);
  }, [m]);
  const eaveRaftersGeo = useMemo(() => {
    const parts: Array<{ pos: [number, number, number]; size: [number, number, number] }> = [];
    // South & North eaves rafters linking outer walls to peristyle architraves
    for (let x = m.minXLocal + 1.0; x <= m.maxXLocal - 0.8; x += 1.65) {
      parts.push({ pos: [x, 4.02, 13.7], size: [0.14, 0.16, 2.8] });
      parts.push({ pos: [x, 4.02, 2.95], size: [0.14, 0.16, 1.9] });
    }
    // West & East eaves rafters
    for (let z = 4.6; z <= 13.6; z += 1.65) {
      parts.push({ pos: [m.minXLocal + 1.4, 4.02, z], size: [2.8, 0.16, 0.14] });
      parts.push({ pos: [m.maxXLocal - 1.4, 4.02, z], size: [2.8, 0.16, 0.14] });
    }
    return mergeBeveledBoxes(parts, 0.01);
  }, [m]);
  // R9: Sloped triangular plaster spandrel wedges closing the side walls beneath `northRoofGeo` (y = 3.96..5.30 m)
  const northSpandrelGeo = useMemo(() => {
    const shape = new THREE.Shape();
    // northRoofGeo back (y=+1.32) is at z=-11.0, front (y=+0.14) is at z=+3.2
    shape.moveTo(-11.0, 3.96);
    shape.lineTo(3.2, 3.96);
    shape.lineTo(3.2, 4.10);
    shape.lineTo(-11.0, 5.18);
    shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, { depth: 0.56, bevelEnabled: false });
    g.translate(0, 0, -0.28);
    g.rotateY(-Math.PI / 2); // +X -> +Z so shape.x maps to world z
    g.computeVertexNormals();
    return g;
  }, []);
  const talusGeo = useMemo(() => createDisplacedBoulderGeometry(317), []);
  const brazierGeo = useMemo(() => createBronzeBrazierGeometry(), []);
  const coalBedGeo = useMemo(() => createBrazierCoalBedGeometry(), []);
  const amphoraGeo = useMemo(() => createAmphoraGeometry(), []);

  useEffect(() => {
    return () => {
      northRoofGeo.dispose();
      southRoofGeo.dispose();
      sideRoofGeo.dispose();
      westWingRoofGeo.dispose();
      periArchitraveGeo?.dispose();
      eaveRaftersGeo?.dispose();
      northSpandrelGeo.dispose();
      talusGeo.dispose();
      brazierGeo.dispose();
      coalBedGeo.dispose();
      amphoraGeo.dispose();
    };
  }, [northRoofGeo, southRoofGeo, sideRoofGeo, westWingRoofGeo, periArchitraveGeo, eaveRaftersGeo, northSpandrelGeo, talusGeo, brazierGeo, coalBedGeo, amphoraGeo]);

  // Deterministic weathered limestone talus fragments grounding the downhill retaining walls & plinth
  const talusRef = useRef<THREE.InstancedMesh>(null);
  const talusItems = useMemo(() => {
    const rng = rngFrom(42719);
    const out: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; rx: number; ry: number; rz: number; tone: number }> = [];
    for (let i = 0; i < 36; i++) {
      const side = i % 4;
      let x = 0;
      let z = 0;
      if (side === 0) {
        x = m.minXLocal - 0.55 - rng() * 0.95;
        z = m.northZLocal + rng() * totalD;
      } else if (side === 1) {
        x = m.maxXLocal + 0.55 + rng() * 0.95;
        z = m.northZLocal + rng() * totalD;
      } else if (side === 2) {
        x = m.minXLocal + rng() * totalW;
        z = m.southZLocal + 0.55 + rng() * 0.95;
      } else {
        x = m.minXLocal + rng() * totalW;
        z = m.northZLocal - 0.55 - rng() * 0.85;
      }
      const sc = 0.28 + rng() * 0.56;
      out.push({
        x,
        y: -0.02 + sc * 0.18 + rng() * 0.08,
        z,
        sx: sc * (0.85 + rng() * 0.5),
        sy: sc * (0.42 + rng() * 0.34),
        sz: sc * (0.8 + rng() * 0.48),
        rx: (rng() - 0.5) * 0.45,
        ry: rng() * Math.PI * 2,
        rz: (rng() - 0.5) * 0.45,
        tone: 0.66 + rng() * 0.26,
      });
    }
    return out;
  }, [m, totalW, totalD]);

  useEffect(() => {
    const mesh = talusRef.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    for (let i = 0; i < talusItems.length; i++) {
      const it = talusItems[i];
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(it.rx, it.ry, it.rz);
      dummy.scale.set(it.sx, it.sy, it.sz);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      color.setRGB(it.tone * 1.02, it.tone * 0.98, it.tone * 0.90);
      mesh.setColorAt(i, color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [talusItems]);

  // 3-sided peristyle columns (W, S, E) + south colonnade of the open Room 1 pastas (N)
  const periCols = useMemo(() => {
    const out: Array<[number, number]> = [];
    const cz = m.peristyleCenterZLocal;
    const hx = m.peristyleW / 2 - 1.1; // 5.4 m
    const hz = m.peristyleD / 2 - 1.1; // 4.9 m
    // North edge: pastas colonnade opening south into peristyle
    for (const x of [-hx, -hx * 0.35, hx * 0.35, hx]) {
      out.push([x, cz - hz]);
      out.push([x, cz + hz]);
    }
    // West & East sides of 3-sided porticoes
    for (const z of [cz - hz * 0.35, cz + hz * 0.35]) {
      out.push([-hx, z]);
      out.push([hx, z]);
    }
    return out;
  }, [m]);

  return (
    <group
      name="feature-mosaics-house"
      position={[m.cx, m.baseY, m.cz]}
      rotation={[0, VILLA_ROT_Y, 0]}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
    >
      {/* Heavy ashlar downhill terrace retaining base */}
      <mesh position={[midX, -2.18, midZ]} castShadow receiveShadow material={mat(kit.limestoneDark, 'C')}>
        <BeveledBox args={[totalW + 1.0, 4.2, totalD + 1.0]} bevel={0.12} />
      </mesh>
      <instancedMesh
        ref={talusRef}
        args={[talusGeo, undefined, talusItems.length]}
        receiveShadow
        material={kit.boulderRock}
      />

      {/* Main early-Roman lime/stone floor slab across Rooms 1–5 + peristyle (top +0.16) */}
      <mesh position={[midX, 0.04, midZ]} receiveShadow material={mat(kit.stoneRoad, 'B')}>
        <BeveledBox args={[totalW, 0.24, totalD]} />
      </mesh>

      {/* Peristyle courtyard marble opus sectile center (+0.185) — NOT late 2nd–3rd c. CE mosaics in 150 CE mode! */}
      <mesh
        position={[0, 0.185, m.peristyleCenterZLocal]}
        rotation={[-Math.PI / 2, 0, 0]}
        receiveShadow
        material={mat(kit.agoraMarblePaving, 'B')}
      >
        <planeGeometry args={[m.peristyleW - 2.6, m.peristyleD - 2.6]} />
      </mesh>

      {/* Later 2nd–mid 3rd c. CE luxury mosaic reference zone — Evidence Mode ONLY! */}
      {!isRoman && (
        <mesh
          position={[0, 0.205, m.peristyleCenterZLocal]}
          rotation={[-Math.PI / 2, 0, 0]}
          receiveShadow
          material={kit.mosaicFloor}
        >
          <planeGeometry args={[m.peristyleW, m.peristyleD]} />
        </mesh>
      )}

      {/* #18 Proximity-culled planar reflective central stone impluvium basin (0 cost away from Villa I!) */}
      <mesh position={[0, 0.26, m.peristyleCenterZLocal]} receiveShadow material={mat(kit.limestoneTrim, 'C')}>
        <BeveledBox args={[3.4, 0.16, 2.8]} />
      </mesh>
      <ProximityReflectorWater
        width={2.8}
        depth={2.2}
        position={[0, 0.355, m.peristyleCenterZLocal]}
        worldCenter={(() => {
          const w = rotatePointAround(m.cx, m.cz + m.peristyleCenterZLocal, m.cx, m.cz, VILLA_ROT_Y);
          return [w.x, m.baseY + 0.355, w.z] as [number, number, number];
        })()}
        qualityPreset={qualityPreset}
        color="#2a6e7c"
        threshold={40}
      />

      {/* #14 Courtyard bronze fire brazier & #11 smart specularia glass clerestory pane */}
      {isRoman && (
        <group>
          <RomanBrazier
            position={[0, 0.18, 3.0]}
            variant="domestic"
            kit={kit}
            withLight={false}
            lightIntensity={2.4}
            lightDistance={8}
            reducedMotion={reducedMotion}
          />
          <mesh position={[0, 3.3, 3.04]} material={qualityPreset === 'high' ? kit.romanGlassTransmissive : kit.romanGlass}>
            <planeGeometry args={[4.4, 0.68]} />
          </mesh>
          {/* Warm oil-lamp glow visible inside northern Rooms 2-5 at dawn, dusk & full moon (0 dynamic lights) */}
          {lightingPreset !== 'daylight' &&
            [-7.1, -2.7, 1.1, 5.6].map((rx, ri) => (
              <group key={`vi-lamp-${ri}`} position={[rx, 0.18, -3.1]}>
                <mesh position={[0, 1.22, 0.10]} material={kit.houseLitRecess}>
                  <planeGeometry args={[1.12, 2.02]} />
                </mesh>
                <mesh position={[0, 0.035, 1.35]} rotation={[-Math.PI / 2, 0, Math.PI]} material={kit.houseLightSpill}>
                  <planeGeometry args={[2.35, 2.65]} />
                </mesh>
              </group>
            ))}
        </group>
      )}
      {showD && (
        <group name="villa-i-dressing">
          <mesh position={[-4.4, 0.18, 2.2]} geometry={amphoraGeo} castShadow material={kit.terracottaRoof} />
          <mesh position={[-4.9, 0.18, 2.6]} geometry={amphoraGeo} scale={[0.92, 0.92, 0.92]} castShadow material={kit.terracottaRoof} />
          <mesh position={[4.3, 0.44, m.peristyleCenterZLocal]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'D')}>
            <BeveledBox args={[0.62, 0.48, 2.1]} />
          </mesh>
        </group>
      )}

      {/* Three small cistern stone rims documented in Baldıran 2026 (E27 p. 132) */}
      {[
        [-4.2, m.peristyleCenterZLocal - 3.0],
        [4.1, m.peristyleCenterZLocal + 2.8],
        [-7.8, 0.2],
      ].map(([cx, cz], ci) => (
        <mesh key={`vi-cistern-${ci}`} position={[cx, 0.34, cz]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'B')}>
          <cylinderGeometry args={[0.52, 0.58, 0.34, 24]} />
        </mesh>
      ))}

      {/* Adjacent small latrina & bath basin south of Room 5 (E27 Fig. 4) */}
      <mesh position={[-8.1, 0.32, -0.25]} receiveShadow material={mat(kit.limestoneTrim, 'B')}>
        <BeveledBox args={[2.6, 0.28, 3.1]} />
      </mesh>
      <mesh position={[-8.1, 0.48, -0.25]}>
        <boxGeometry args={[1.9, 0.04, 2.2]} />
        <meshStandardMaterial color="#2f707d" roughness={0.22} metalness={0.06} />
      </mesh>

      {/* Surviving lower exterior plinths matching Baldıran 2026 perimeter (2.0 m north entry at x_local=0) */}
      <mesh position={[(m.minXLocal - 1.0) / 2, 0.86, m.northZLocal]} castShadow receiveShadow material={mat(kit.limestoneDark, 'B')}>
        <BeveledBox args={[-1.0 - m.minXLocal, 1.4, 0.65]} bevel={0.09} />
      </mesh>
      <mesh position={[(1.0 + m.maxXLocal) / 2, 0.86, m.northZLocal]} castShadow receiveShadow material={mat(kit.limestoneDark, 'B')}>
        <BeveledBox args={[m.maxXLocal - 1.0, 1.4, 0.65]} bevel={0.09} />
      </mesh>
      <mesh position={[m.minXLocal, 0.86, midZ]} castShadow receiveShadow material={mat(kit.limestoneDark, 'B')}>
        <BeveledBox args={[0.65, 1.4, totalD - 0.65]} bevel={0.09} />
      </mesh>
      <mesh position={[m.maxXLocal, 0.86, midZ]} castShadow receiveShadow material={mat(kit.limestoneDark, 'B')}>
        <BeveledBox args={[0.65, 1.4, totalD - 0.65]} bevel={0.09} />
      </mesh>
      <mesh position={[midX, 0.86, m.southZLocal]} castShadow receiveShadow material={mat(kit.limestoneDark, 'B')}>
        <BeveledBox args={[totalW + 0.65, 1.4, 0.65]} bevel={0.09} />
      </mesh>

      {/* Baldıran 2026 Fig. 4 interior dividers between Rooms 5, 4, 3, and 2 (extended to roof underside in Roman mode, R9) */}
      {[
        { x: r5MaxX, d: v.room5D },
        { x: r4MaxX, d: v.room4D },
        { x: r3MaxX, d: v.room3D },
      ].map((div, di) => (
        <mesh
          key={`vi-div-${di}`}
          position={[div.x, isRoman ? 2.38 : 0.72, m.northZLocal + 0.35 + div.d / 2]}
          castShadow
          receiveShadow
          material={mat(kit.limestoneWall, 'B')}
        >
          <BeveledBox args={[0.36, isRoman ? 4.44 : 1.12, div.d]} />
        </mesh>
      ))}

      {/* South room walls facing into pastas, leaving doors open (wider triclinium entry in Room 2; -2 cm top offset avoids Evidence Mode divider z-fighting) */}
      <mesh position={[r5MinX + v.room5W / 2, 0.85, m.northZLocal + v.room5D]} castShadow material={mat(kit.limestoneWall, 'B')}>
        <BeveledBox args={[v.room5W - 1.4, 1.38, 0.36]} />
      </mesh>
      <mesh position={[r5MaxX + v.room4W / 2, 0.85, m.northZLocal + v.room4D]} castShadow material={mat(kit.limestoneWall, 'B')}>
        <BeveledBox args={[v.room4W - 1.3, 1.38, 0.36]} />
      </mesh>
      <mesh position={[r3MaxX + v.room2W / 2, 0.85, m.northZLocal + v.room2D]} castShadow material={mat(kit.limestoneWall, 'B')}>
        <BeveledBox args={[v.room2W - 2.2, 1.38, 0.36]} />
      </mesh>

      {/* Peristyle & pastas columns with Attic plinths and capitals */}
      {isRoman &&
        periCols.map(([px, pz], idx) => (
          <group key={`mp-col-${idx}`} position={[px, 0.2, pz]}>
            <mesh position={[0, 0.09, 0]} castShadow material={mat(kit.columnMarbleTrim, 'C')}>
              <BeveledBox args={[0.56, 0.18, 0.56]} />
            </mesh>
            <mesh position={[0, 1.84, 0]} castShadow receiveShadow material={mat(kit.agoraMarbleColumn, 'C')}>
              <cylinderGeometry args={[0.18, 0.21, 3.3, 24]} />
            </mesh>
            <mesh position={[0, 3.57, 0]} castShadow material={mat(kit.columnMarbleTrim, 'C')}>
              <BeveledBox args={[0.54, 0.16, 0.54]} />
            </mesh>
          </group>
        ))}

      {/* Upper weathered lime-plaster domestic walls & undulating terracotta Corinthian-tile roofs (D, hidden in Strict Evidence mode) */}
      {/* R9: Outer walls raised to meet roof eaves + sloped side spandrels + peristyle architraves + rafter tails (ZERO floating-roof gaps!) */}
      {showD && (
        <group>
          {/* North wall raised to y = 5.30 m meeting northRoofGeo back edge cleanly */}
          <mesh position={[(m.minXLocal - 1.0) / 2, 3.43, m.northZLocal]} castShadow receiveShadow material={mat(kit.plasterWarm, 'D')}>
            <BeveledBox args={[-1.0 - m.minXLocal, 3.74, 0.58]} bevel={0.08} />
          </mesh>
          <mesh position={[(1.0 + m.maxXLocal) / 2, 3.43, m.northZLocal]} castShadow receiveShadow material={mat(kit.plasterWarm, 'D')}>
            <BeveledBox args={[m.maxXLocal - 1.0, 3.74, 0.58]} bevel={0.08} />
          </mesh>
          {/* Solid north lintel spandrel sealing doorway top (y=2.5) to roof back (y=5.30) */}
          <mesh position={[0, 3.90, m.northZLocal]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'D')}>
            <BeveledBox args={[2.5, 2.80, 0.68]} bevel={0.07} />
          </mesh>
          {/* West & East walls raised cleanly beneath sideRoofGeo outer edges (no poke-through) */}
          <mesh position={[m.minXLocal, 3.31, midZ]} castShadow receiveShadow material={mat(kit.plasterOchre, 'D')}>
            <BeveledBox args={[0.58, 3.50, totalD - 0.55]} bevel={0.08} />
          </mesh>
          <mesh position={[m.maxXLocal, 3.31, midZ]} castShadow receiveShadow material={mat(kit.plasterOchre, 'D')}>
            <BeveledBox args={[0.58, 3.50, totalD - 0.55]} bevel={0.08} />
          </mesh>
          {/* Sloped plaster spandrel wedges sealing sides beneath northRoofGeo */}
          <mesh position={[m.minXLocal, 0, 0]} geometry={northSpandrelGeo} castShadow receiveShadow material={mat(kit.plasterOchre, 'D')} />
          <mesh position={[m.maxXLocal, 0, 0]} geometry={northSpandrelGeo} castShadow receiveShadow material={mat(kit.plasterOchre, 'D')} />
          {/* South wall raised cleanly beneath southRoofGeo back edge (top = 5.10 m < roof top 5.23 m) */}
          <mesh position={[midX, 3.33, m.southZLocal]} castShadow receiveShadow material={mat(kit.plasterWarm, 'D')}>
            <BeveledBox args={[totalW + 0.58, 3.54, 0.58]} bevel={0.08} />
          </mesh>

          {/* Peristyle stone architrave ring resting directly atop column capitals + exposed cedar rafter tails */}
          {periArchitraveGeo && (
            <mesh geometry={periArchitraveGeo} castShadow receiveShadow material={mat(kit.dressedPaleStone, 'D')} />
          )}
          {eaveRaftersGeo && (
            <mesh geometry={eaveRaftersGeo} receiveShadow material={mat(kit.timberDark, 'D')} />
          )}

          {/* Thin undulating sloped terracotta roof decks (seated directly onto raised walls & architraves!) */}
          <mesh position={[midX, 4.02, -3.9]} geometry={northRoofGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'D')} />
          <mesh position={[midX, 4.02, 13.8]} rotation={[0, Math.PI, 0]} geometry={southRoofGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'D')} />
          <mesh position={[m.minXLocal + 1.4, 4.02, m.peristyleCenterZLocal]} rotation={[0, Math.PI / 2, 0]} geometry={sideRoofGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'D')} />
          <mesh position={[m.maxXLocal - 1.4, 4.02, m.peristyleCenterZLocal]} rotation={[0, -Math.PI / 2, 0]} geometry={sideRoofGeo} castShadow receiveShadow material={mat(kit.terracottaRoof, 'D')} />

          {/* R9 Interpretive western upper-storey wing seated cleanly over Room 5's solid perimeter & divider walls (depth 9.0 m, z=-11..-2) */}
          <mesh position={[r5MinX + v.room5W / 2, 5.45, m.northZLocal + v.room5D / 2]} castShadow receiveShadow material={mat(kit.plasterOchre, 'D')}>
            <BeveledBox args={[v.room5W, 2.35, v.room5D]} bevel={0.09} />
          </mesh>
          <mesh
            position={[r5MinX + v.room5W / 2, 6.62, m.northZLocal + v.room5D / 2]}
            rotation={[0, Math.PI / 2, 0]}
            geometry={westWingRoofGeo}
            castShadow
            receiveShadow
            material={mat(kit.terracottaRoof, 'D')}
          />
        </group>
      )}

      {/* Later ~25 m south approach corridor & 5 southern entry steps (Evidence Mode ONLY — uncertain/post-150 CE!) */}
      {!isRoman && (
        <group name="villa-i-later-south-corridor" position={[0, 0.22, m.southZLocal + v.southCorridorLen / 2]}>
          <mesh receiveShadow>
            <BeveledBox args={[4.4, 0.08, v.southCorridorLen]} />
            <meshStandardMaterial color="#f59e0b" transparent opacity={0.35} roughness={0.9} />
          </mesh>
          {[0, 1, 2, 3, 4].map((si) => (
            <mesh key={`vi-step-${si}`} position={[0, -0.08 - si * 0.14, v.southCorridorLen / 2 + si * 0.36]}>
              <BeveledBox args={[4.4, 0.14, 0.34]} />
              <meshStandardMaterial color="#fbbf24" transparent opacity={0.55} roughness={0.8} />
            </mesh>
          ))}
        </group>
      )}
    </group>
  );
}
