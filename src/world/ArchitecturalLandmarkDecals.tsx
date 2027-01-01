import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { BAKDAKHIN_METRICS } from './bakdakhinGeometry.ts';
import { CIVIC_ROT_Y, civicLocalToWorld, VILLA_ROT_Y } from './civicTransform.ts';
import { DEFAULT_PROCEDURAL_RULES, getSeededHousePlacements } from './cityBlockouts.ts';
import { MOSAICS_HOUSE_METRICS } from './MosaicsHouseComplex.tsx';
import { THEATRE_METRICS } from './TheatreComplex.tsx';
import { sampleTerrainHeight } from './terrain.ts';
import {
  buildDecalTexture,
  flatRot,
  transformLocalToWorld,
  type DecalPlacement,
} from './LabelDecalMockupPreview.tsx';
import { useIasosStore } from '../state/useIasosStore.ts';

export interface ProductionLandmarkDecal extends DecalPlacement {
  id: string;
  opacity: number;
  /** Visibility gate matching the backing structure's historical/evidence layer. */
  requires: 'always' | 'roman' | 'showD';
}

const DECAL_CULL_DIST_SQ = 280 * 280;

function civicPos(lx: number, ly: number, lz: number): [number, number, number] {
  const wp = civicLocalToWorld(lx, lz);
  return [wp.x, ly, wp.z];
}

function theatrePos(lx: number, ly: number, lz: number): [number, number, number] {
  return transformLocalToWorld(
    [THEATRE_METRICS.orchestraX, THEATRE_METRICS.orchestraY, THEATRE_METRICS.orchestraZ],
    -Math.PI * 0.25,
    [lx, ly, lz],
    [0, 0, 0]
  ).pos;
}

function villaPos(lx: number, ly: number, lz: number): [number, number, number] {
  return transformLocalToWorld(
    [MOSAICS_HOUSE_METRICS.cx, MOSAICS_HOUSE_METRICS.baseY, MOSAICS_HOUSE_METRICS.cz],
    VILLA_ROT_Y,
    [lx, ly, lz],
    [0, 0, 0]
  ).pos;
}

/**
 * Approved production architectural surface decals for all 12 Iasos landmarks.
 * All 10 flight-path selections match the user's exact picks:
 *   1D · 2B · 3D (dark/black font) · 4A · 5B · 6C · 7A · 8C · 9D · 10A
 * plus matching Bold Style 1 Georgia Serif treatments for Acropolis & Bakdakhin Tomb.
 */
export function buildProductionLandmarkDecals(): ProductionLandmarkDecal[] {
  const zeusY = sampleTerrainHeight(276, 18);

  let demMaxH = -Infinity;
  for (const dx of [-9.5, 0, 9.5]) {
    for (const dz of [-8.0, 0, 8.0]) {
      const h = sampleTerrainHeight(165 + dx, 576 + dz);
      if (h > demMaxH) demMaxH = h;
    }
  }
  const demY = demMaxH - 0.15;

  const bk = BAKDAKHIN_METRICS;
  const bkY = sampleTerrainHeight(bk.anchorX, bk.anchorZ);

  // Acropolis terrace house (matches Stage 2 selection)
  const allHouses = getSeededHousePlacements(DEFAULT_PROCEDURAL_RULES);
  const acropCandidates = allHouses.filter((h) => h.x > 130 && h.x < 245 && h.z > 220 && h.z < 340);
  const acropHouse =
    acropCandidates
      .filter((h) => h.twoStorey)
      .sort((a, b) => Math.hypot(a.x - 190, a.z - 280) - Math.hypot(b.x - 190, b.z - 280))[0] ??
    acropCandidates.sort((a, b) => b.wallHeight - a.wallHeight)[0] ??
    allHouses[0];
  const ahTurn = acropHouse.ridgeTurn === 1;
  const ahYaw = acropHouse.rotationY + (ahTurn ? Math.PI / 2 : 0);
  const ahW = ahTurn ? acropHouse.sizeZ : acropHouse.sizeX;
  const ahD = ahTurn ? acropHouse.sizeX : acropHouse.sizeZ;
  const ahBaseY = acropHouse.maxCornerY + 0.35;
  const ahWall = transformLocalToWorld(
    [acropHouse.x, ahBaseY, acropHouse.z],
    ahYaw,
    [0, acropHouse.wallHeight * 0.52, ahD * 0.5 + 0.05],
    [0, 0, 0]
  );

  return [
    // 1D — Mainland Mausoleum (Balık Pazarı): unobstructed outer east ashlar enclosure wall (north of East Portal)
    {
      id: 'ch01-mausoleum',
      pos: [-91.75, 5.20, -273.8],
      rot: [0, Math.PI / 2, 0],
      size: [14.8, 2.05],
      title: 'Mainland Mausoleum',
      subtitle: 'Balik Pazari · 2nd c. CE',
      indexCode: '01',
      tone: 'dark-on-light',
      surfaceLabel: 'East exterior ashlar wall',
      fontWeight: '700',
      strokeBoost: 2.3,
      fillScale: 1.35,
      erosionStrength: 0.42,
      opacity: 0.90,
      requires: 'roman',
    },
    // 2B — Roman Agora: north exterior ashlar wall (west of North Propylon)
    {
      id: 'ch02-agora',
      pos: civicPos(3.0, 7.55, -80.98),
      rot: [0, CIVIC_ROT_Y + Math.PI, 0],
      size: [16.5, 2.25],
      title: 'Roman Agora',
      subtitle: 'North Propylon · 2nd c. CE',
      indexCode: '02',
      tone: 'dark-on-light',
      surfaceLabel: 'North exterior ashlar wall',
      fontWeight: '700',
      strokeBoost: 2.3,
      fillScale: 1.35,
      erosionStrength: 0.42,
      opacity: 0.90,
      requires: 'roman',
    },
    // 3D (black/dark mineral font) — South Agora Precinct: north portico terracotta fascia
    {
      id: 'ch04-south-agora',
      pos: civicPos(27.0, 9.865, 38.74),
      rot: [0, CIVIC_ROT_Y + Math.PI, 0],
      size: [14.2, 0.94],
      title: 'South Agora Precinct',
      indexCode: '03',
      tone: 'dark-on-light',
      surfaceLabel: 'North portico terracotta fascia',
      fontWeight: '700',
      strokeBoost: 2.0,
      fillScale: 1.40,
      erosionStrength: 0.45,
      opacity: 0.88,
      requires: 'roman',
    },
    // 4A — Bouleuterion (Council Hall): south exterior sunlit ashlar wall
    {
      id: 'ch03-bouleuterion',
      pos: civicPos(0.0, 8.10, 46.96),
      rot: [0, CIVIC_ROT_Y, 0],
      size: [22.4, 4.8],
      title: 'Bouleuterion',
      subtitle: 'Council Hall · 4th c. BCE – 1st c. CE',
      indexCode: '04',
      tone: 'dark-on-light',
      surfaceLabel: 'South exterior ashlar wall',
      fontWeight: '700',
      strokeBoost: 1.8,
      fillScale: 1.28,
      erosionStrength: 0.50,
      opacity: 0.86,
      requires: 'roman',
    },
    // 5B — East Gate & Zeus Megistos: west shrine exterior wall
    {
      id: 'ch06-east-gate',
      pos: [269.335, zeusY + 2.40, 18.4],
      rot: [0, -Math.PI / 2, 0],
      size: [5.15, 2.55],
      title: 'East Gate',
      subtitle: 'Zeus Megistos · 4th c. BCE',
      indexCode: '05',
      tone: 'dark-on-light',
      surfaceLabel: 'Zeus precinct west shrine wall',
      fontWeight: '700',
      strokeBoost: 2.3,
      fillScale: 1.36,
      erosionStrength: 0.44,
      opacity: 0.88,
      requires: 'showD',
    },
    // 6C — Eastern Harbour: flat commercial quay stone deck
    {
      id: 'ch07-east-harbour',
      pos: [385.0, 1.40, 25.0],
      rot: flatRot(Math.PI / 2),
      size: [48.0, 9.8],
      title: 'Eastern Harbour',
      subtitle: 'Commercial Quay · Ancient Anchorage',
      indexCode: '06',
      tone: 'dark-on-light',
      surfaceLabel: 'Flat stone quay deck',
      fontWeight: '700',
      strokeBoost: 2.2,
      fillScale: 1.32,
      erosionStrength: 0.42,
      opacity: 0.88,
      requires: 'always',
    },
    // 7A — The Hillside Theatre: east-facing exterior face of upper skene stone wall
    {
      id: 'ch05-theatre',
      pos: theatrePos(0.0, 6.95, -13.96),
      rot: [0, -Math.PI * 0.25 + Math.PI, 0],
      size: [21.5, 2.75],
      title: 'Hillside Theatre',
      subtitle: 'Hellenistic – Roman Cavea',
      indexCode: '07',
      tone: 'dark-on-light',
      surfaceLabel: 'Upper skene east exterior wall',
      fontWeight: '700',
      strokeBoost: 2.1,
      fillScale: 1.32,
      erosionStrength: 0.44,
      opacity: 0.88,
      requires: 'showD',
    },
    // 8C — House of the Mosaics (Villa I): full-width upper band above north doorway
    {
      id: 'ch09-mosaics-house',
      pos: villaPos(-0.78, 3.24, -11.40),
      rot: [0, VILLA_ROT_Y + Math.PI, 0],
      size: [17.0, 1.25],
      title: 'House of the Mosaics',
      subtitle: 'Villa I · 1st–3rd c. CE',
      indexCode: '08',
      tone: 'dark-on-light',
      surfaceLabel: 'North exterior upper band above doorway',
      fontWeight: '700',
      strokeBoost: 2.0,
      fillScale: 1.32,
      erosionStrength: 0.45,
      opacity: 0.88,
      requires: 'showD',
    },
    // 9D — Sanctuary of Demeter and Kore: compact two-line on south retaining plinth
    {
      id: 'ch10-demeter',
      pos: [165.0, demY - 0.72, 576 + 7.56],
      rot: [0, 0, 0],
      size: [13.5, 1.85],
      title: 'Demeter & Kore',
      subtitle: 'Headland Sanctuary',
      indexCode: '09',
      tone: 'dark-on-light',
      surfaceLabel: 'South limestone retaining plinth',
      fontWeight: '700',
      strokeBoost: 1.8,
      fillScale: 1.32,
      erosionStrength: 0.50,
      opacity: 0.86,
      requires: 'showD',
    },
    // 10A — Western Harbour: waterfront warehouse upper wall above 3 doors
    {
      id: 'ch11-west-harbour',
      pos: [-54.46, 4.22, 136.0],
      rot: [0, -Math.PI / 2, 0],
      size: [20.4, 1.24],
      title: 'Western Harbour',
      subtitle: 'Commercial Quay & Warehouse · Roman',
      indexCode: '10',
      tone: 'dark-on-light',
      surfaceLabel: 'Warehouse upper stone wall',
      fontWeight: '700',
      strokeBoost: 1.8,
      fillScale: 1.32,
      erosionStrength: 0.50,
      opacity: 0.86,
      requires: 'showD',
    },
    // Matching Style 1 default — Acropolis & Residential Terraces
    {
      id: 'ch08-acropolis-housing',
      pos: ahWall.pos,
      rot: ahWall.rot,
      size: [Math.max(4.4, ahW * 0.72), Math.max(1.5, acropHouse.wallHeight * 0.36)],
      title: 'Terrace Quarter',
      subtitle: 'Acropolis · Hellenistic',
      indexCode: '11',
      tone: 'dark-on-light',
      surfaceLabel: `Downhill lime-plaster facade (${acropHouse.id})`,
      fontWeight: '700',
      strokeBoost: 1.8,
      fillScale: 1.32,
      erosionStrength: 0.50,
      opacity: 0.86,
      requires: 'showD',
    },
    // Matching Style 1 default — Bakdakhin Tomb (Horologhion)
    {
      id: 'ch12-bakdakhin',
      pos: [bk.anchorX + bk.lowerExtW * 0.5 + 0.05, bkY + 2.30, bk.anchorZ],
      rot: [0, Math.PI / 2, 0],
      size: [4.2, 1.35],
      title: 'Bakdakhin Tomb',
      subtitle: 'Horologhion · 2nd–3rd c. CE',
      indexCode: '12',
      tone: 'dark-on-light',
      surfaceLabel: 'Lower east schist-masonry exterior wall',
      fontWeight: '700',
      strokeBoost: 1.8,
      fillScale: 1.32,
      erosionStrength: 0.50,
      opacity: 0.86,
      requires: 'always',
    },
  ];
}

/**
 * Renders the 12 approved semi-transparent Georgia Bold 700 architectural surface decals
 * flush against real stone, plaster, terracotta, and quay surfaces. Uses FrontSide culling
 * (no reverse bleed inside buildings) and 280 m camera-distance culling so typically only
 * 1–3 quads draw per frame with zero shadow-map overhead.
 */
export function ArchitecturalLandmarkDecals() {
  const historicalLayer = useIasosStore((s) => s.historicalLayer);
  const evidenceOverlay = useIasosStore((s) => s.evidenceOverlay);

  const disabledForMockup = useMemo(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return params.has('labelMockup') || params.get('flightMockup') === '1';
  }, []);

  const isRoman = historicalLayer !== 'evidence_now';
  const showD = isRoman && evidenceOverlay !== 'strict';

  const entries = useMemo(() => {
    if (disabledForMockup) return [];
    const specs = buildProductionLandmarkDecals();
    return specs.map((spec) => {
      const geo = new THREE.PlaneGeometry(spec.size[0], spec.size[1]);
      const tex = buildDecalTexture('1', spec);
      const mat = new THREE.MeshStandardMaterial({
        map: tex,
        transparent: true,
        opacity: spec.opacity,
        roughness: 0.93,
        metalness: 0.02,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
        side: THREE.FrontSide,
      });
      return { spec, geo, tex, mat };
    });
  }, [disabledForMockup]);

  useEffect(() => {
    return () => {
      for (const e of entries) {
        e.geo.dispose();
        e.tex.dispose();
        e.mat.dispose();
      }
    };
  }, [entries]);

  const meshRefs = useRef<Array<THREE.Mesh | null>>([]);

  useFrame(({ camera }) => {
    if (entries.length === 0) return;
    const cx = camera.position.x;
    const cy = camera.position.y;
    const cz = camera.position.z;
    for (let i = 0; i < entries.length; i++) {
      const mesh = meshRefs.current[i];
      if (!mesh) continue;
      const spec = entries[i].spec;
      const allowed =
        spec.requires === 'always' ||
        (spec.requires === 'roman' && isRoman) ||
        (spec.requires === 'showD' && showD);
      if (!allowed) {
        mesh.visible = false;
        continue;
      }
      const dx = spec.pos[0] - cx;
      const dy = spec.pos[1] - cy;
      const dz = spec.pos[2] - cz;
      mesh.visible = dx * dx + dy * dy + dz * dz < DECAL_CULL_DIST_SQ;
    }
  });

  if (disabledForMockup) return null;

  return (
    <group name="architectural-landmark-decals">
      {entries.map((entry, idx) => (
        <mesh
          key={entry.spec.id}
          ref={(el) => {
            meshRefs.current[idx] = el;
          }}
          name={`landmark-decal-${entry.spec.id}`}
          position={entry.spec.pos}
          rotation={entry.spec.rot}
          geometry={entry.geo}
          material={entry.mat}
          receiveShadow
          castShadow={false}
          renderOrder={12}
          raycast={() => {}}
          userData={{ noSmallCull: true }}
        />
      ))}
    </group>
  );
}
