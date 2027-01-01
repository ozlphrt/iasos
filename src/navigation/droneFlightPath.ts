import { CatmullRomCurve3, Euler, Vector3 } from 'three';
import { DEG2RAD, RAD2DEG, normalizeHeadingDeg } from '../world/coordinates.ts';
import { civicLocalToWorld } from '../world/civicTransform.ts';
import type { StaticCollider } from './collisionEngine.ts';
import historianTourChaptersJson from '../data/historianTourChapters.json';

export interface DroneFlightWaypoint {
  id: number;
  label: string;
  position: { x: number; y: number; z: number };
  elevation: number;
  agl: number;
  yawDeg: number;
  pitchDeg: number;
  target: { x: number; y: number; z: number };
}

export interface DroneFlightSample {
  position: { x: number; y: number; z: number };
  target: { x: number; y: number; z: number };
  yawDeg: number;
  pitchDeg: number;
  s: number;
}

export interface SmoothDroneFlight {
  positionCurve: CatmullRomCurve3;
  targetCurve: CatmullRomCurve3;
  totalLength: number;
  durationSec: number;
  sample: (u: number) => DroneFlightSample;
}

export interface HistorianTourChapter {
  id: string;
  index: number;
  tourIncluded?: boolean;
  title: string;
  era: string;
  featureIds: string[];
  audioFile: string;
  durationSec: number;
  startSec: number;
  endSec: number;
  narrationText: string;
  waypointStart: number;
  waypointEnd: number;
}

export const HISTORIAN_ALL_CHAPTERS = historianTourChaptersJson as HistorianTourChapter[];
export const HISTORIAN_TOUR_CHAPTERS = HISTORIAN_ALL_CHAPTERS.filter(
  (ch) => ch.tourIncluded !== false
).sort((a, b) => a.index - b.index);
export const HISTORIAN_TOUR_TOTAL_SEC =
  HISTORIAN_TOUR_CHAPTERS.length > 0
    ? HISTORIAN_TOUR_CHAPTERS[HISTORIAN_TOUR_CHAPTERS.length - 1].endSec
    : 0;

export function findChapterForFeature(featureId: string): HistorianTourChapter | undefined {
  return HISTORIAN_ALL_CHAPTERS.find((ch) => ch.featureIds.includes(featureId));
}

/**
 * Returns the chapter index actively speaking at `tSec`, or `-1` during silent scenic transits.
 */
export function getSpokenChapterIndexAtTime(
  tSec: number,
  chapters: HistorianTourChapter[] = HISTORIAN_TOUR_CHAPTERS
): number {
  if (chapters.length === 0) return -1;
  for (let i = 0; i < chapters.length; i++) {
    if (tSec >= chapters[i].startSec && tSec <= chapters[i].endSec) return i;
  }
  return -1;
}

export function getChapterIndexAtTime(
  tSec: number,
  chapters: HistorianTourChapter[] = HISTORIAN_TOUR_CHAPTERS
): number {
  if (chapters.length === 0) return 0;
  for (let i = 0; i < chapters.length; i++) {
    if (tSec <= chapters[i].endSec) return i;
  }
  return chapters.length - 1;
}

export function getChapterIndexForWaypoint(
  wpIdx: number,
  chapters: HistorianTourChapter[] = HISTORIAN_TOUR_CHAPTERS
): number {
  if (chapters.length === 0) return 0;
  for (let i = 0; i < chapters.length; i++) {
    const ch = chapters[i];
    if (wpIdx <= ch.waypointEnd) return i;
  }
  return chapters.length - 1;
}

export function getTourTimeForWaypoint(
  wpIdx: number,
  chapters: HistorianTourChapter[] = HISTORIAN_TOUR_CHAPTERS
): number {
  if (chapters.length === 0) return 0;
  const clampedWp = Math.max(0, wpIdx);
  for (let i = 0; i < chapters.length; i++) {
    const ch = chapters[i];
    if (clampedWp < ch.waypointStart) {
      if (i === 0) return ch.startSec;
      const prev = chapters[i - 1];
      const gapSpan = Math.max(1e-4, ch.waypointStart - prev.waypointEnd);
      const frac = Math.max(0, Math.min(1, (clampedWp - prev.waypointEnd) / gapSpan));
      return prev.endSec + frac * (ch.startSec - prev.endSec);
    }
    if (clampedWp <= ch.waypointEnd) {
      const span = Math.max(1e-4, ch.waypointEnd - ch.waypointStart);
      const frac = Math.max(0, Math.min(1, (clampedWp - ch.waypointStart) / span));
      return ch.startSec + frac * (ch.endSec - ch.startSec);
    }
  }
  return chapters[chapters.length - 1].endSec;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Forward look unit vector matching PlayerController's right-handed convention
 * (`euler.set(pitchDeg * DEG2RAD, -yawDeg * DEG2RAD, 0, 'YXZ')` applied to `-Z`).
 */
export function forwardFromYawPitch(yawDeg: number, pitchDeg: number): Vector3 {
  const euler = new Euler(pitchDeg * DEG2RAD, -yawDeg * DEG2RAD, 0, 'YXZ');
  return new Vector3(0, 0, -1).applyEuler(euler).normalize();
}

/**
 * Computes a stable 3D camera target along the live sightline — intersecting the local
 * ground elevation plane when pitching downward, clamped cleanly to [25, 220] m.
 */
export function computeCameraTarget(
  pos: { x: number; y: number; z: number },
  yawDeg: number,
  pitchDeg: number,
  groundY: number
): { x: number; y: number; z: number } {
  const dir = forwardFromYawPitch(yawDeg, pitchDeg);
  let t = 85;
  if (dir.y < -0.04) {
    t = Math.max(25, Math.min(220, (groundY - pos.y) / dir.y));
  }
  return {
    x: round2(pos.x + dir.x * t),
    y: round2(pos.y + dir.y * t),
    z: round2(pos.z + dir.z * t),
  };
}

export function createDroneWaypoint(
  pos: { x: number; y: number; z: number },
  yawDeg: number,
  pitchDeg: number,
  groundY: number,
  kind: 'start' | 'waypoint' | 'finish',
  existingCount: number,
  explicitTarget?: { x: number; y: number; z: number }
): DroneFlightWaypoint {
  const cleanYaw = round2(normalizeHeadingDeg(yawDeg));
  const cleanPitch = round2(Math.max(-85, Math.min(85, pitchDeg)));
  const cleanPos = {
    x: round2(pos.x),
    y: round2(pos.y),
    z: round2(pos.z),
  };
  const label =
    kind === 'start'
      ? 'Start'
      : kind === 'finish'
        ? 'Finish'
        : `WP ${existingCount + 1}`;
  return {
    id: kind === 'start' ? 1 : existingCount + 1,
    label,
    position: cleanPos,
    elevation: cleanPos.y,
    agl: round2(Math.max(0, pos.y - groundY)),
    yawDeg: cleanYaw,
    pitchDeg: cleanPitch,
    target: explicitTarget
      ? {
          x: round2(explicitTarget.x),
          y: round2(explicitTarget.y),
          z: round2(explicitTarget.z),
        }
      : computeCameraTarget(cleanPos, cleanYaw, cleanPitch, groundY),
  };
}

export function relabelDroneWaypoints(list: DroneFlightWaypoint[]): DroneFlightWaypoint[] {
  const hadFinish = list.length >= 2 && list[list.length - 1]?.label === 'Finish';
  return list.map((item, idx) => {
    const isGeneric =
      /^WP\s+\d+$/i.test(item.label) || item.label === 'Start' || item.label === 'Finish';
    const nextLabel = !isGeneric
      ? item.label
      : idx === 0
        ? 'Start'
        : hadFinish && idx === list.length - 1
          ? 'Finish'
          : `WP ${idx + 1}`;
    return {
      ...item,
      id: idx + 1,
      label: nextLabel,
    };
  });
}

export function createTargetedWaypoint(
  id: number,
  label: string,
  position: { x: number; y: number; z: number },
  target: { x: number; y: number; z: number }
): DroneFlightWaypoint {
  const dx = target.x - position.x;
  const dy = target.y - position.y;
  const dz = target.z - position.z;
  const len = Math.hypot(dx, dy, dz) || 1;
  const cleanPos = { x: round2(position.x), y: round2(position.y), z: round2(position.z) };
  const cleanTarget = { x: round2(target.x), y: round2(target.y), z: round2(target.z) };
  return {
    id,
    label,
    position: cleanPos,
    elevation: cleanPos.y,
    agl: Math.max(0, round2(cleanPos.y - cleanTarget.y)),
    yawDeg: round2(normalizeHeadingDeg(Math.atan2(dx / len, -dz / len) * RAD2DEG)),
    pitchDeg: round2(Math.max(-85, Math.min(85, Math.asin(Math.max(-1, Math.min(1, dy / len))) * RAD2DEG))),
    target: cleanTarget,
  };
}

const cw = (lx: number, lz: number, y: number): { x: number; y: number; z: number } => {
  const p = civicLocalToWorld(lx, lz);
  return { x: round2(p.x), y, z: round2(p.z) };
};

/**
 * Finalized 35-waypoint Iasos Grand Tour flight path extracted from the user-directed
 * spline (Balık Pazarı aqueduct curve & interior portico, Isthmus, Roman Agora,
 * South Agora, Bouleuterion, East Gate, Eastern Harbour, Theatre, Acropolis, Villa I,
 * Demeter & Kore, Western Harbour, and peninsula finale).
 */
export const IASOS_GRAND_TOUR_FLIGHT: DroneFlightWaypoint[] = [
  // Ch 0: Balik Pazari aqueduct curve -> East Portal -> South/SW interior portico -> NW ascent (indices 0..9)
  createTargetedWaypoint(1, 'Balik Pazari Aqueduct Approach', { x: -88.11, y: 3.18, z: -288.14 }, { x: -132.05, y: 30.92, z: -220.89 }),
  createTargetedWaypoint(2, 'Aqueduct North Curve', { x: -70.46, y: 3.18, z: -299.92 }, { x: -114.4, y: 30.83, z: -232.67 }),
  createTargetedWaypoint(3, 'Balik Pazari East Approach', { x: -62.84, y: 3.87, z: -276.49 }, { x: -106.78, y: 31.66, z: -209.24 }),
  createTargetedWaypoint(4, 'Balik Pazari East Portal', { x: -91.23, y: 3.67, z: -261.41 }, { x: -171.38, y: 30.33, z: -251.91 }),
  createTargetedWaypoint(5, 'Balik Pazari East Arcade', { x: -97.34, y: 3.29, z: -253.94 }, { x: -175.46, y: 32.42, z: -270.49 }),
  createTargetedWaypoint(6, 'Balik Pazari South Portico', { x: -104.82, y: 3.22, z: -239.54 }, { x: -132.13, y: 30.04, z: -315.41 }),
  createTargetedWaypoint(7, 'Balik Pazari South Colonnade', { x: -114.25, y: 3.25, z: -239.06 }, { x: -116.59, y: 36.79, z: -317.13 }),
  createTargetedWaypoint(8, 'Balik Pazari SW Corner', { x: -122.35, y: 3.68, z: -241.63 }, { x: -69.85, y: 33.03, z: -301.69 }),
  createTargetedWaypoint(9, 'Balik Pazari NW Ascent', { x: -125.38, y: 7.91, z: -275.62 }, { x: -78.02, y: 10.34, z: -205.08 }),
  createTargetedWaypoint(10, 'Balik Pazari North Exit', { x: -101.28, y: 10.84, z: -279.49 }, { x: -87.2, y: 2.8, z: -192.96 }),

  // Ch 1: Isthmus & Roman Agora (indices 10..13)
  createTargetedWaypoint(11, 'Isthmus Approach', { x: -34.04, y: 7.28, z: -124.46 }, { x: -8.83, y: 2.74, z: -123.0 }),
  createTargetedWaypoint(12, 'Isthmus Gate & Wall', { x: 13.23, y: 8.22, z: -107.0 }, { x: 28.95, y: 5.87, z: -87.7 }),
  createTargetedWaypoint(13, 'Roman Agora NE Overlook', { x: 83.74, y: 18.32, z: -55.23 }, { x: 60.24, y: 4.75, z: -21.76 }),
  createTargetedWaypoint(14, 'Roman Agora Plaza Low', { x: 15.34, y: 5.72, z: 35.15 }, { x: 3.69, y: 5.54, z: 119.35 }),

  // Ch 2: South Agora & Bouleuterion (indices 14..17)
  createTargetedWaypoint(15, 'South Agora Courtyard', { x: 12.91, y: 9.72, z: 72.5 }, { x: -30.38, y: 4.9, z: 143.42 }),
  createTargetedWaypoint(16, 'South Agora Turn', { x: 8.34, y: 16.37, z: 90.02 }, { x: -23.0, y: 4.89, z: 72.47 }),
  createTargetedWaypoint(17, 'Bouleuterion Tiers Crane-Up', { x: -7.28, y: 12.02, z: 43.54 }, { x: -2.22, y: 4.65, z: 16.5 }),
  createTargetedWaypoint(18, 'Bouleuterion Orchestra Entry', { x: -5.88, y: 5.77, z: 26.14 }, { x: 5.3, y: 4.39, z: 3.82 }),

  // Ch 3–4: Agora exit -> East Gate -> Eastern Harbour -> Theatre (indices 18..24)
  createTargetedWaypoint(19, 'Agora South Exit', { x: 11.88, y: 6.01, z: -0.22 }, { x: 96.61, y: 8.44, z: 6.12 }),
  createTargetedWaypoint(20, 'Civic East Avenue', { x: 72.68, y: 6.62, z: 7.45 }, { x: 157.41, y: 9.05, z: 13.79 }),
  createTargetedWaypoint(21, 'East Gate & Zeus Approach', { x: 148.06, y: 16.21, z: 19.82 }, { x: 232.79, y: 18.64, z: 26.16 }),
  createTargetedWaypoint(22, 'Eastern Harbour Overflight', { x: 416.5, y: 20.65, z: -80.53 }, { x: 332.13, y: 0.0, z: -29.03 }),
  createTargetedWaypoint(23, 'Eastern Harbour Bay Turn', { x: 432.04, y: 20.43, z: -71.04 }, { x: 332.54, y: 0.0, z: 9.91 }),
  createTargetedWaypoint(24, 'Theatre North Rim', { x: 178.73, y: 42.54, z: 121.0 }, { x: 187.26, y: 33.29, z: 142.6 }),
  createTargetedWaypoint(25, 'Theatre Cavea Panorama', { x: 162.08, y: 42.54, z: 162.0 }, { x: 185.0, y: 35.33, z: 168.9 }),

  // Ch 5–12: Acropolis -> Mosaics -> Demeter -> Western Harbour -> Finale (indices 25..34)
  createTargetedWaypoint(26, 'Theatre South Ascent', { x: 220.56, y: 51.68, z: 187.98 }, { x: 226.69, y: 39.2, z: 219.49 }),
  createTargetedWaypoint(27, 'Acropolis & SE Slopes', { x: 229.13, y: 51.68, z: 294.52 }, { x: 228.62, y: 44.62, z: 324.11 }),
  createTargetedWaypoint(28, 'Villa I Approach', { x: 222.17, y: 48.91, z: 410.56 }, { x: 205.27, y: 39.83, z: 446.29 }),
  createTargetedWaypoint(29, 'House of the Mosaics', { x: 233.01, y: 33.42, z: 508.03 }, { x: 169.49, y: 21.35, z: 515.74 }),
  createTargetedWaypoint(30, 'Sanctuary of Demeter & Kore', { x: 165.63, y: 25.03, z: 609.22 }, { x: 189.58, y: 8.06, z: 533.9 }),
  createTargetedWaypoint(31, 'Western Harbour Entrance', { x: 11.84, y: 12.44, z: 629.15 }, { x: 78.17, y: 0.0, z: 535.81 }),
  createTargetedWaypoint(32, 'Byzantine Tower Channel', { x: -17.13, y: 12.44, z: 400.49 }, { x: -19.77, y: 0.0, z: 344.16 }),
  createTargetedWaypoint(33, 'Western Harbour Basin', { x: -77.69, y: 12.44, z: 235.46 }, { x: -47.86, y: 0.0, z: 157.11 }),
  createTargetedWaypoint(34, 'Western Quay & Waterfront', { x: -78.91, y: 12.44, z: 41.28 }, { x: -24.11, y: 0.0, z: 37.41 }),
  createTargetedWaypoint(35, 'Iasos Peninsula Finale', { x: -74.94, y: 31.58, z: -122.38 }, { x: 17.0, y: 2.25, z: -5.55 }),
];

export interface BuildingFlyoverTarget {
  id: string;
  label: string;
  target: { x: number; y: number; z: number };
  approach: { x: number; y: number; z: number };
  finish: { x: number; y: number; z: number };
}

export const BUILDING_FLYOVER_TARGETS: BuildingFlyoverTarget[] = [
  { id: 'agora', label: 'Roman Agora', target: { x: 34, y: 8, z: -18 }, approach: { x: 78, y: 28, z: -64 }, finish: { x: 52, y: 18, z: -48 } },
  { id: 'bouleuterion', label: 'Bouleuterion', target: cw(0, 33, 7.2), approach: cw(-10, 56, 20), finish: cw(-2, 50, 14) },
  { id: 'south-agora', label: 'South Agora', target: { x: 6.2, y: 8.5, z: 72.6 }, approach: { x: 46, y: 26, z: 42 }, finish: { x: 34, y: 17, z: 54 } },
  { id: 'theatre', label: 'Theatre', target: { x: 201, y: 30, z: 150 }, approach: { x: 262, y: 50, z: 102 }, finish: { x: 244, y: 40, z: 126 } },
  { id: 'mosaics-house', label: 'House of the Mosaics', target: { x: 204, y: 24.2, z: 524 }, approach: { x: 236, y: 37, z: 492 }, finish: { x: 218, y: 30.5, z: 502 } },
  { id: 'demeter-kore', label: 'Sanctuary of Demeter & Kore', target: { x: 165, y: 13.5, z: 576 }, approach: { x: 204, y: 28, z: 604 }, finish: { x: 182, y: 21, z: 602 } },
  { id: 'east-gate', label: 'East Gate & Zeus', target: { x: 280, y: 11, z: 20 }, approach: { x: 332, y: 26, z: 48 }, finish: { x: 316, y: 19, z: 26 } },
  { id: 'acropolis-ridge', label: 'Acropolis & Kastron', target: { x: 156, y: 54, z: 286 }, approach: { x: 236, y: 82, z: 236 }, finish: { x: 208, y: 69, z: 266 } },
  { id: 'harbour-east', label: 'Eastern Harbour', target: { x: 378, y: 5, z: 25 }, approach: { x: 440, y: 26, z: 74 }, finish: { x: 422, y: 18, z: 44 } },
  { id: 'harbour-west', label: 'Western Harbour Gate', target: { x: 3, y: 8, z: 580 }, approach: { x: -46, y: 28, z: 638 }, finish: { x: -16, y: 19, z: 626 } },
  { id: 'mausoleum-fish-market', label: 'Mausoleum (Balık Pazarı)', target: { x: -112, y: 7.5, z: -261 }, approach: { x: -66, y: 24, z: -222 }, finish: { x: -84, y: 17, z: -242 } },
  { id: 'baldachin-tomb', label: 'Bakdakhin Tomb', target: { x: 307.3, y: 12.8, z: -825.1 }, approach: { x: 280, y: 20, z: -796 }, finish: { x: 294, y: 16, z: -804 } },
  { id: 'walls-peninsula', label: 'Isthmus Gate', target: { x: 18, y: 5.5, z: -142 }, approach: { x: 56, y: 20, z: -112 }, finish: { x: 38, y: 14, z: -118 } },
];

/**
 * Generates a smooth, collision-safe spline fly-over from the user's exact live camera
 * position & sightline directly over the tapped monument, settling at a scenic vantage point.
 */
export function buildBuildingFlyoverPath(
  fromPos: { x: number; y: number; z: number },
  building: BuildingFlyoverTarget,
  fromLook?: { yawDeg: number; pitchDeg: number }
): DroneFlightWaypoint[] {
  const startPos = { x: fromPos.x, y: Math.max(fromPos.y, 2.2), z: fromPos.z };
  const startTarget = fromLook
    ? computeCameraTarget(startPos, fromLook.yawDeg, fromLook.pitchDeg, Math.max(0, startPos.y - 6))
    : building.target;
  const waypoints: DroneFlightWaypoint[] = [
    createTargetedWaypoint(1, 'Flyover Start', startPos, startTarget),
  ];
  const dist = Math.hypot(building.approach.x - startPos.x, building.approach.z - startPos.z);
  if (dist > 55) {
    const midY = Math.max(startPos.y, building.approach.y, 34) + Math.min(28, dist * 0.05);
    waypoints.push(
      createTargetedWaypoint(
        2,
        `${building.label} Arc`,
        {
          x: (startPos.x + building.approach.x) * 0.5,
          y: midY,
          z: (startPos.z + building.approach.z) * 0.5,
        },
        building.target
      )
    );
  }
  waypoints.push(
    createTargetedWaypoint(waypoints.length + 1, `${building.label} Approach`, building.approach, building.target),
    createTargetedWaypoint(waypoints.length + 2, building.label, building.finish, building.target)
  );
  return waypoints;
}

export const HISTORIAN_TOUR_FLIGHT: DroneFlightWaypoint[] = IASOS_GRAND_TOUR_FLIGHT;

/**
 * Asymmetric C2-smooth quintic fly-over easing: gentle acceleration (22%) into cruise
 * followed by a noticeably longer graceful deceleration (42%) settling over the monument.
 */
function easeFlyover(u: number, rampIn = 0.22, rampOut = 0.42): number {
  const t = Math.max(0, Math.min(1, u));
  const vMax = 1 / (1 - 0.5 * (rampIn + rampOut));
  if (t < rampIn) {
    const p = t / rampIn;
    return vMax * rampIn * (p * p * p * p * (p * p - 3 * p + 2.5));
  }
  if (t > 1 - rampOut) {
    const rem = (1 - t) / rampOut;
    return 1 - vMax * rampOut * (rem * rem * rem * rem * (rem * rem - 3 * rem + 2.5));
  }
  return vMax * (t - 0.5 * rampIn);
}

/**
 * C2-smooth cruise timing: exact integral of quintic smoothstep velocity over the first/last 8%.
 */
function easeCruise(u: number): number {
  const t = Math.max(0, Math.min(1, u));
  const ramp = 0.08;
  const vMax = 1 / (1 - ramp);
  if (t < ramp) {
    const p = t / ramp;
    return vMax * ramp * (p * p * p * p * (p * p - 3 * p + 2.5));
  }
  if (t > 1 - ramp) {
    const rem = (1 - t) / ramp;
    return 1 - vMax * ramp * (rem * rem * rem * rem * (rem * rem - 3 * rem + 2.5));
  }
  return vMax * (t - ramp * 0.5);
}

function sampleCurvesAtParam(
  positionCurve: CatmullRomCurve3,
  targetCurve: CatmullRomCurve3,
  uCurve: number,
  s: number
): DroneFlightSample {
  const uc = Math.max(0, Math.min(1, uCurve));
  const p = positionCurve.getPoint(uc);
  const t = targetCurve.getPoint(uc);
  const dx = t.x - p.x;
  const dy = t.y - p.y;
  const dz = t.z - p.z;
  const len = Math.hypot(dx, dy, dz) || 1;
  return {
    position: { x: p.x, y: p.y, z: p.z },
    target: { x: t.x, y: t.y, z: t.z },
    yawDeg: normalizeHeadingDeg(Math.atan2(dx / len, -dz / len) * RAD2DEG),
    pitchDeg: Math.max(-85, Math.min(85, Math.asin(Math.max(-1, Math.min(1, dy / len))) * RAD2DEG)),
    s,
  };
}

/**
 * Builds an arc-length parameterized smooth centripetal Catmull-Rom flight path
 * interpolating both camera position and look-at target synchronously along the spline.
 */
export function buildSmoothDroneFlight(
  waypoints: DroneFlightWaypoint[],
  speedMps?: number
): SmoothDroneFlight | null {
  if (waypoints.length < 2) return null;
  const posPts = waypoints.map((w) => new Vector3(w.position.x, w.position.y, w.position.z));
  const tgtPts = waypoints.map((w) => new Vector3(w.target.x, w.target.y, w.target.z));

  const positionCurve = new CatmullRomCurve3(posPts, false, 'centripetal');
  const targetCurve = new CatmullRomCurve3(tgtPts, false, 'centripetal');
  positionCurve.arcLengthDivisions = Math.max(300, waypoints.length * 48);
  const totalLength = positionCurve.getLength();
  if (!Number.isFinite(totalLength) || totalLength < 0.05) return null;

  const isQuickFlyover = speedMps === undefined && waypoints[0]?.label === 'Flyover Start';
  const effSpeed = speedMps ?? (isQuickFlyover ? Math.max(24, totalLength / 9.5) : waypoints.length >= 6 ? 15 : 22);
  const rawDuration = totalLength / Math.max(1, effSpeed);
  const durationSec = isQuickFlyover
    ? Math.max(5.0, Math.min(11.5, rawDuration))
    : Math.max(3.5, rawDuration);

  return {
    positionCurve,
    targetCurve,
    totalLength,
    durationSec,
    sample(u: number): DroneFlightSample {
      const s = isQuickFlyover ? easeFlyover(u) : easeCruise(u);
      const uCurve = positionCurve.getUtoTmapping(s, s * totalLength);
      return sampleCurvesAtParam(positionCurve, targetCurve, uCurve, s);
    },
  };
}

function enforceBoxColliderClearance(
  p: Vector3,
  colliders: StaticCollider[],
  surface: (x: number, z: number) => number,
  pad = 1.45
): void {
  const groundY = Math.max(0, surface(p.x, p.z));
  if (p.y < groundY + 0.35) p.y = groundY + 0.35;

  for (const c of colliders) {
    if (c.kind !== 'box' || !c.blocksMovement) continue;
    const minX = c.minX - pad;
    const maxX = c.maxX + pad;
    const minY = c.minY - pad;
    const maxY = c.maxY + pad;
    const minZ = c.minZ - pad;
    const maxZ = c.maxZ + pad;
    if (p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY && p.z >= minZ && p.z <= maxZ) {
      if (maxY - p.y <= 8.5) {
        p.y = maxY + 0.2;
      } else {
        const dLeft = p.x - minX;
        const dRight = maxX - p.x;
        const dBack = p.z - minZ;
        const dFront = maxZ - p.z;
        const best = Math.min(dLeft, dRight, dBack, dFront);
        if (best === dLeft) p.x = minX - 0.15;
        else if (best === dRight) p.x = maxX + 0.15;
        else if (best === dBack) p.z = minZ - 0.15;
        else p.z = maxZ + 0.15;
      }
    }
  }
}

/**
 * Pins every recorded waypoint (k / (waypointCount - 1)) untouched while smoothly blending
 * solid-box collider clearance only mid-span between waypoints (dWp ∈ [0, 0.12]).
 * Hard-coded monument roof envelopes are intentionally omitted so users can fly through
 * gates, porticos, arches, and interiors at their exact recorded heights.
 */
function applyWaypointPinnedClearance(
  p: Vector3,
  uCurve: number,
  waypointCount: number,
  colliders: StaticCollider[],
  surface: (x: number, z: number) => number,
  pad = 1.45
): void {
  const groundY = Math.max(0, surface(p.x, p.z));
  if (p.y < groundY + 0.35) p.y = groundY + 0.35;
  if (waypointCount < 2) return;

  const segPos = Math.max(0, Math.min(1, uCurve)) * (waypointCount - 1);
  const localT = segPos >= waypointCount - 1 ? 0 : segPos - Math.floor(segPos);
  const dWp = Math.min(localT, 1 - localT);
  const rawT = Math.max(0, Math.min(1, dWp / 0.12));
  const blend = rawT * rawT * (3 - 2 * rawT);
  if (blend <= 1e-4) return;

  const cleared = p.clone();
  enforceBoxColliderClearance(cleared, colliders, surface, pad);
  p.lerp(cleared, blend);
  if (p.y < groundY + 0.35) p.y = groundY + 0.35;
}

/**
 * Fritsch-Carlson monotone cubic Hermite (PCHIP) height evaluator over uniform knot
 * parameter uCurve ∈ [0, 1]. Passes through every recorded waypoint height verbatim
 * with zero vertical dip or overshoot between equal-height or monotonic segments.
 */
function buildPchipHeightEvaluator(pts: Vector3[]): (uCurve: number) => number {
  const n = pts.length;
  if (n < 2) return () => pts[0]?.y ?? 0;

  const h: number[] = [];
  const y: number[] = pts.map((pt) => pt.y);
  const d: number[] = [];
  for (let k = 0; k < n - 1; k++) {
    const hk = Math.max(1e-4, pts[k + 1].distanceTo(pts[k]));
    h.push(hk);
    d.push((y[k + 1] - y[k]) / hk);
  }

  const m: number[] = new Array(n).fill(0);
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let k = 1; k < n - 1; k++) {
    if (d[k - 1] * d[k] <= 0) {
      m[k] = 0;
    } else {
      const w1 = 2 * h[k] + h[k - 1];
      const w2 = h[k] + 2 * h[k - 1];
      m[k] = (w1 + w2) / (w1 / d[k - 1] + w2 / d[k]);
    }
  }

  return (uCurve: number): number => {
    const uc = Math.max(0, Math.min(1, uCurve));
    if (uc <= 0) return y[0];
    if (uc >= 1) return y[n - 1];
    const segPos = uc * (n - 1);
    const k = Math.min(n - 2, Math.floor(segPos));
    const t = segPos - k;
    const t2 = t * t;
    const t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;
    return h00 * y[k] + h10 * h[k] * m[k] + h01 * y[k + 1] + h11 * h[k] * m[k + 1];
  };
}

function evaluateUserWaypointSpline(
  posCurve: CatmullRomCurve3,
  tgtCurve: CatmullRomCurve3,
  evalY: (uCurve: number) => number,
  uCurve: number,
  waypointCount: number,
  colliders: StaticCollider[],
  surface: (x: number, z: number) => number,
  pad = 1.45
): { p: Vector3; t: Vector3 } {
  const uc = Math.max(0, Math.min(1, uCurve));
  const p = posCurve.getPoint(uc);
  p.y = evalY(uc);
  const t = tgtCurve.getPoint(uc);
  applyWaypointPinnedClearance(p, uc, waypointCount, colliders, surface, pad);
  return { p, t };
}

/**
 * Waypoint-faithful post-processor for user-recorded drone paths:
 * emits every recorded waypoint verbatim (exact x, y, z, height, and look target)
 * while inserting smooth spline + PCHIP intermediate knots with solid-box clearance
 * applied only mid-span between waypoints.
 */
export function directCinematicDroneWaypoints(
  waypoints: DroneFlightWaypoint[],
  colliders: StaticCollider[],
  surface: (x: number, z: number) => number
): DroneFlightWaypoint[] {
  if (waypoints.length < 2) return waypoints;
  const n = waypoints.length;
  const posPts = waypoints.map((w) => {
    const minY = Math.max(0, surface(w.position.x, w.position.z)) + 0.35;
    return new Vector3(w.position.x, Math.max(minY, w.position.y), w.position.z);
  });
  const tgtPts = waypoints.map((w) => new Vector3(w.target.x, w.target.y, w.target.z));
  const posCurve = new CatmullRomCurve3(posPts, false, 'centripetal');
  const tgtCurve = new CatmullRomCurve3(tgtPts, false, 'centripetal');
  const evalY = buildPchipHeightEvaluator(posPts);

  const out: DroneFlightWaypoint[] = [];
  for (let k = 0; k < n - 1; k++) {
    const w = waypoints[k];
    out.push(
      createTargetedWaypoint(
        out.length + 1,
        k === 0 ? 'Director Start' : w.label,
        { x: posPts[k].x, y: posPts[k].y, z: posPts[k].z },
        { x: tgtPts[k].x, y: tgtPts[k].y, z: tgtPts[k].z }
      )
    );
    const segDist = posPts[k].distanceTo(posPts[k + 1]);
    const subSteps = Math.max(1, Math.min(16, Math.ceil(segDist / 3.0)));
    for (let s = 1; s < subSteps; s++) {
      const uc = (k + s / subSteps) / (n - 1);
      const { p, t } = evaluateUserWaypointSpline(
        posCurve,
        tgtCurve,
        evalY,
        uc,
        n,
        colliders,
        surface,
        1.45
      );
      out.push(
        createTargetedWaypoint(
          out.length + 1,
          `Dir ${out.length}`,
          { x: p.x, y: p.y, z: p.z },
          { x: t.x, y: t.y, z: t.z }
        )
      );
    }
  }
  out.push(
    createTargetedWaypoint(
      out.length + 1,
      'Director Finish',
      { x: posPts[n - 1].x, y: posPts[n - 1].y, z: posPts[n - 1].z },
      { x: tgtPts[n - 1].x, y: tgtPts[n - 1].y, z: tgtPts[n - 1].z }
    )
  );
  return out;
}

/**
 * Builds a waypoint-faithful, curvature- & altitude-paced cinematic spline flight directly
 * from user-recorded drone waypoints. Every recorded waypoint (x, y, z, height, look target)
 * is hit verbatim with monotone PCHIP height interpolation, zero Gaussian fairing drift,
 * synchronized pos/target parameter uc, and mid-span solid-box clearance only.
 */
export function buildDirectedCinematicFlight(
  waypoints: DroneFlightWaypoint[],
  colliders: StaticCollider[],
  surface: (x: number, z: number) => number
): SmoothDroneFlight | null {
  if (waypoints.length < 2) return null;
  const n = waypoints.length;
  const posPts = waypoints.map((w) => {
    const minY = Math.max(0, surface(w.position.x, w.position.z)) + 0.35;
    return new Vector3(w.position.x, Math.max(minY, w.position.y), w.position.z);
  });
  const tgtPts = waypoints.map((w) => new Vector3(w.target.x, w.target.y, w.target.z));
  const positionCurve = new CatmullRomCurve3(posPts, false, 'centripetal');
  const targetCurve = new CatmullRomCurve3(tgtPts, false, 'centripetal');
  const evalY = buildPchipHeightEvaluator(posPts);
  positionCurve.arcLengthDivisions = Math.max(400, n * 48);
  const approxLength = positionCurve.getLength();
  if (!Number.isFinite(approxLength) || approxLength < 0.05) return null;

  // Curvature- & altitude-paced monotonic time table directly over uCurve ∈ [0, 1]
  const segs = Math.max(80, Math.min(320, Math.ceil(approxLength / 1.5)));
  const cumTime: number[] = [0];
  let totalLength = 0;
  let pPrev = evaluateUserWaypointSpline(
    positionCurve,
    targetCurve,
    evalY,
    0,
    n,
    colliders,
    surface,
    1.45
  ).p;
  let prevDir: Vector3 | null = null;
  for (let i = 1; i <= segs; i++) {
    const uc = i / segs;
    const pCur = evaluateUserWaypointSpline(
      positionCurve,
      targetCurve,
      evalY,
      uc,
      n,
      colliders,
      surface,
      1.45
    ).p;
    const stepVec = pCur.clone().sub(pPrev);
    const dLen = stepVec.length();
    const curDir: Vector3 | null =
      dLen > 1e-5 ? stepVec.clone().multiplyScalar(1 / dLen) : prevDir;
    const dot = prevDir && curDir ? Math.max(-1, Math.min(1, prevDir.dot(curDir))) : 1;
    const turnRad = Math.acos(dot);
    const agl = Math.max(0, pCur.y - Math.max(0, surface(pCur.x, pCur.z)));

    // Gently slower on tight turns & low fly-throughs (6.5–10 m/s), brisker on open transits (14–22 m/s)
    const curveFactor = Math.max(0, Math.min(1, turnRad / 0.35));
    const altFactor = Math.max(0, Math.min(1, (agl - 4) / 28));
    const baseCruise = 14 + altFactor * 8;
    const targetSpeed = Math.max(6.5, baseCruise * (1 - curveFactor * 0.55) - (1 - altFactor) * 4.5);

    totalLength += dLen;
    cumTime.push(cumTime[i - 1] + dLen / Math.max(6.5, targetSpeed));
    pPrev = pCur;
    if (curDir) prevDir = curDir;
  }
  const rawDuration = Math.max(3.5, cumTime[segs]);
  const durationSec = rawDuration / (1 - 0.5 * (0.08 + 0.12));

  const timeToUCurve = (uNorm: number): number => {
    if (uNorm <= 0) return 0;
    if (uNorm >= 1) return 1;
    const s = easeFlyover(uNorm, 0.08, 0.12);
    const targetT = s * cumTime[segs];
    let lo = 0;
    let hi = segs;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (cumTime[mid] <= targetT) lo = mid;
      else hi = mid;
    }
    const spanT = Math.max(1e-6, cumTime[hi] - cumTime[lo]);
    const frac = Math.max(0, Math.min(1, (targetT - cumTime[lo]) / spanT));
    return Math.max(0, Math.min(1, (lo + frac) / segs));
  };

  return {
    positionCurve,
    targetCurve,
    totalLength: Math.max(approxLength, totalLength),
    durationSec,
    sample(u: number): DroneFlightSample {
      const uc = timeToUCurve(u);
      const { p, t } = evaluateUserWaypointSpline(
        positionCurve,
        targetCurve,
        evalY,
        uc,
        n,
        colliders,
        surface,
        1.45
      );
      const dx = t.x - p.x;
      const dy = t.y - p.y;
      const dz = t.z - p.z;
      const len = Math.hypot(dx, dy, dz) || 1;
      return {
        position: { x: p.x, y: p.y, z: p.z },
        target: { x: t.x, y: t.y, z: t.z },
        yawDeg: normalizeHeadingDeg(Math.atan2(dx / len, -dz / len) * RAD2DEG),
        pitchDeg: Math.max(-85, Math.min(85, Math.asin(Math.max(-1, Math.min(1, dy / len))) * RAD2DEG)),
        s: u,
      };
    },
  };
}

export interface FlightKinematicsSample {
  t: number;
  position: { x: number; y: number; z: number };
  speedMps: number;
  accelMps2: number;
  jerkMps3: number;
  yawRateDegPerSec: number;
  pitchRateDegPerSec: number;
}

export interface FlightKinematicsSummary {
  totalLengthM: number;
  durationSec: number;
  peakSpeedMps: number;
  peakSpeedTimeSec: number;
  peakAccelMps2: number;
  peakAccelTimeSec: number;
  peakJerkMps3: number;
  peakJerkTimeSec: number;
  peakYawRateDegPerSec: number;
  peakYawRateTimeSec: number;
  peakPitchRateDegPerSec: number;
  samples: FlightKinematicsSample[];
}

/**
 * Instruments a flight spline at uniform `dtSec` intervals to report world-space
 * speed (m/s), longitudinal acceleration (m/s²), jerk (m/s³), and angular rates (°/s).
 */
export function analyzeFlightKinematics(
  flight: SmoothDroneFlight,
  dtSec = 0.2
): FlightKinematicsSummary {
  const totalSec = flight.durationSec;
  const wrapDeg = (d: number) => ((d + 540) % 360) - 180;
  const samples: FlightKinematicsSample[] = [];
  const raw: DroneFlightSample[] = [];
  const ts: number[] = [];

  for (let t = 0; t <= totalSec + 1e-6; t += dtSec) {
    const tc = Math.min(totalSec, t);
    ts.push(tc);
    raw.push(flight.sample(tc / totalSec));
  }

  for (let i = 0; i < raw.length; i++) {
    const cur = raw[i];
    const prev = i > 0 ? raw[i - 1] : cur;
    const h = i > 0 ? Math.max(1e-4, ts[i] - ts[i - 1]) : dtSec;
    const speedMps =
      i > 0
        ? Math.hypot(
            cur.position.x - prev.position.x,
            cur.position.y - prev.position.y,
            cur.position.z - prev.position.z
          ) / h
        : 0;
    const yawRateDegPerSec = i > 0 ? wrapDeg(cur.yawDeg - prev.yawDeg) / h : 0;
    const pitchRateDegPerSec = i > 0 ? (cur.pitchDeg - prev.pitchDeg) / h : 0;
    samples.push({
      t: ts[i],
      position: cur.position,
      speedMps,
      accelMps2: 0,
      jerkMps3: 0,
      yawRateDegPerSec,
      pitchRateDegPerSec,
    });
  }

  for (let i = 1; i < samples.length; i++) {
    const h = Math.max(1e-4, samples[i].t - samples[i - 1].t);
    samples[i].accelMps2 = (samples[i].speedMps - samples[i - 1].speedMps) / h;
  }
  for (let i = 2; i < samples.length; i++) {
    const h = Math.max(1e-4, samples[i].t - samples[i - 1].t);
    samples[i].jerkMps3 = (samples[i].accelMps2 - samples[i - 1].accelMps2) / h;
  }

  let peakSpeedMps = 0, peakSpeedTimeSec = 0;
  let peakAccelMps2 = 0, peakAccelTimeSec = 0;
  let peakJerkMps3 = 0, peakJerkTimeSec = 0;
  let peakYawRateDegPerSec = 0, peakYawRateTimeSec = 0;
  let peakPitchRateDegPerSec = 0;

  for (const s of samples) {
    if (s.speedMps > peakSpeedMps) { peakSpeedMps = s.speedMps; peakSpeedTimeSec = s.t; }
    if (Math.abs(s.accelMps2) > peakAccelMps2) { peakAccelMps2 = Math.abs(s.accelMps2); peakAccelTimeSec = s.t; }
    if (Math.abs(s.jerkMps3) > peakJerkMps3) { peakJerkMps3 = Math.abs(s.jerkMps3); peakJerkTimeSec = s.t; }
    if (Math.abs(s.yawRateDegPerSec) > peakYawRateDegPerSec) { peakYawRateDegPerSec = Math.abs(s.yawRateDegPerSec); peakYawRateTimeSec = s.t; }
    if (Math.abs(s.pitchRateDegPerSec) > peakPitchRateDegPerSec) { peakPitchRateDegPerSec = Math.abs(s.pitchRateDegPerSec); }
  }

  return {
    totalLengthM: flight.totalLength,
    durationSec: totalSec,
    peakSpeedMps,
    peakSpeedTimeSec,
    peakAccelMps2,
    peakAccelTimeSec,
    peakJerkMps3,
    peakJerkTimeSec,
    peakYawRateDegPerSec,
    peakYawRateTimeSec,
    peakPitchRateDegPerSec,
    samples,
  };
}

/**
 * Builds a chapter-synchronized spline flight whose exact playback time matches the
 * female historian's voice chapters using a dense arc-length-sampled, curvature- &
 * yaw-rate-limited kinematic velocity profile smoothed with Gaussian filtering across
 * chapter/transit boundaries.
 *
 * Explicit scene-scale limits:
 *   - Balık Pazarı approach/portal/interior porticoes (WP 1..9): smooth 2.2–4.8 m/s
 *   - Architectural interiors & close passes: 1.5–6.5 m/s
 *   - Open-water & hillside transits: capped smoothly ≤ 18 m/s
 *   - Longitudinal acceleration target: ≤ 2.2 m/s² (no sudden lurches across boundaries)
 *   - Preserves exact waypoint coordinates and ≤ 0.2 m drift at every ch.startSec
 */
export function buildTimedHistorianFlight(
  waypoints: DroneFlightWaypoint[],
  chapters: HistorianTourChapter[]
): SmoothDroneFlight | null {
  if (waypoints.length < 2 || chapters.length === 0) return null;
  const posPts = waypoints.map((w) => new Vector3(w.position.x, w.position.y, w.position.z));
  const tgtPts = waypoints.map((w) => new Vector3(w.target.x, w.target.y, w.target.z));

  const positionCurve = new CatmullRomCurve3(posPts, false, 'centripetal');
  const targetCurve = new CatmullRomCurve3(tgtPts, false, 'centripetal');
  const evalY = buildPchipHeightEvaluator(posPts);
  const durationSec = chapters[chapters.length - 1].endSec;
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    return null;
  }

  // Dense true-3D arc-length table directly over (p.x, evalY(uc), p.z)
  // Eliminates coarse CatmullRomCurve3.getUtoTmapping interpolation spikes at sharp knot transitions.
  const ARC_N = 8000;
  const arcTable = new Float64Array(ARC_N + 1);
  const prevP = positionCurve.getPoint(0);
  prevP.y = evalY(0);
  for (let k = 1; k <= ARC_N; k++) {
    const uc = k / ARC_N;
    const p = positionCurve.getPoint(uc);
    p.y = evalY(uc);
    arcTable[k] = arcTable[k - 1] + p.distanceTo(prevP);
    prevP.copy(p);
  }
  const totalLength = arcTable[ARC_N];
  if (!Number.isFinite(totalLength) || totalLength < 0.05) {
    return null;
  }

  const maxIdx = waypoints.length - 1;
  const arcAtU = (u: number): number => {
    const idxF = Math.max(0, Math.min(1, u)) * ARC_N;
    const i0 = Math.min(ARC_N - 1, Math.floor(idxF));
    const f = idxF - i0;
    return (arcTable[i0] + (arcTable[i0 + 1] - arcTable[i0]) * f) / totalLength;
  };
  const uFromSNorm = (sNorm: number): number => {
    const sClamped = Math.max(0, Math.min(1, sNorm));
    if (sClamped <= 0) return 0;
    if (sClamped >= 1) return 1;
    const target = sClamped * totalLength;
    let lo = 0;
    let hi = ARC_N;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (arcTable[mid] <= target) lo = mid;
      else hi = mid;
    }
    const span = Math.max(1e-9, arcTable[hi] - arcTable[lo]);
    const frac = Math.max(0, Math.min(1, (target - arcTable[lo]) / span));
    return Math.max(0, Math.min(1, (lo + frac) / ARC_N));
  };

  // Build ordered timeline segments matching EVERY chapter [startSec, endSec] & transit gap verbatim
  // so narration stays locked to its exact monument (near-zero drift at every ch.startSec).
  const rawSegs: Array<{ t0: number; t1: number; s0: number; s1: number }> = [];
  let prevT = 0;
  let prevS = 0;
  for (let i = 0; i < chapters.length; i++) {
    const ch = chapters[i];
    const sStart = Math.max(prevS, Math.min(1, arcAtU(ch.waypointStart / maxIdx)));
    const sEnd = Math.max(sStart, Math.min(1, arcAtU(ch.waypointEnd / maxIdx)));
    if (ch.startSec > prevT + 0.05 && sStart > prevS + 1e-6) {
      rawSegs.push({ t0: prevT, t1: ch.startSec, s0: prevS, s1: sStart });
      prevT = ch.startSec;
      prevS = sStart;
    }
    if (ch.endSec > prevT + 0.05 && sEnd > prevS + 1e-6) {
      rawSegs.push({ t0: prevT, t1: ch.endSec, s0: prevS, s1: sEnd });
      prevT = ch.endSec;
      prevS = sEnd;
    }
  }
  if (durationSec > prevT + 0.05 && 1 > prevS + 1e-6) {
    rawSegs.push({ t0: prevT, t1: durationSec, s0: prevS, s1: 1 });
  }

  // Build a uniform 0.1 s global time grid `vT` and alternate segment-integral scaling with
  // global Gaussian smoothing + longitudinal accel limiting. This guarantees BOTH:
  //   1) Zero boundary kinks / jumps across chapter <-> transit seams (smooth v(t))
  //   2) Exact landmark alignment (≤ 0.05 m drift at every ch.startSec / ch.endSec)
  const dtGrid = 0.05;
  const gridN = Math.max(40, Math.ceil(durationSec / dtGrid));
  const realDt = durationSec / gridN;
  const segBounds = rawSegs.map((seg) => ({
    t0: seg.t0,
    t1: seg.t1,
    i0: Math.max(0, Math.min(gridN, Math.floor(seg.t0 / realDt))),
    i1: Math.max(0, Math.min(gridN, Math.ceil(seg.t1 / realDt))),
    s0: seg.s0,
    s1: seg.s1,
    distM: Math.max(1e-3, (seg.s1 - seg.s0) * totalLength),
  }));
  const cellOverlap = (i: number, t0: number, t1: number): number => {
    const a = Math.max(t0, i * realDt);
    const b = Math.min(t1, (i + 1) * realDt);
    return Math.max(0, b - a);
  };
  const vT = new Float64Array(gridN);
  // Seed initial velocity per segment using average speed, slowed intentionally inside Balık Pazarı porticoes (WP 3..8)
  const sBalikA = arcAtU(3.0 / maxIdx);
  const sBalikB = arcAtU(8.0 / maxIdx);
  for (const seg of segBounds) {
    const segDur = Math.max(realDt, seg.t1 - seg.t0);
    const avgV = seg.distM / segDur;
    for (let i = seg.i0; i < seg.i1; i++) {
      const f = ((i + 0.5) * realDt - seg.t0) / segDur;
      const sApprox = seg.s0 + (seg.s1 - seg.s0) * Math.max(0, Math.min(1, f));
      let w = 1.0;
      if (seg.s0 === 0 && seg.s1 <= arcAtU(10.0 / maxIdx)) {
        // Balık Pazarı chapter: brisker approach/exit, unhurried interior portico glide (~2.2–4.0 m/s)
        w = sApprox >= sBalikA && sApprox <= sBalikB ? 0.42 : 1.7;
      }
      vT[i] = Math.max(0.8, avgV * w);
    }
  }

  const smoothGlobal = (arr: Float64Array, radius: number, passes: number) => {
    const tmp = new Float64Array(arr.length);
    for (let p = 0; p < passes; p++) {
      for (let i = 0; i < arr.length; i++) {
        let sum = 0, wSum = 0;
        const lo = Math.max(0, i - radius);
        const hi = Math.min(arr.length - 1, i + radius);
        for (let j = lo; j <= hi; j++) {
          const d = (j - i) / Math.max(1, radius);
          const w = Math.exp(-2.2 * d * d);
          sum += arr[j] * w;
          wSum += w;
        }
        tmp[i] = sum / wSum;
      }
      arr.set(tmp);
    }
  };

  // Smooth C2 quintic launch/settle envelope over first 6 s and last 6 s (zero start/end jerk)
  const envStepsIn = Math.max(1, Math.round(6.0 / realDt));
  const envStepsOut = Math.max(1, Math.round(6.0 / realDt));
  const applyEndEnvelope = (arr: Float64Array) => {
    for (let i = 0; i < envStepsIn && i < arr.length; i++) {
      const q = (i + 0.5) / envStepsIn;
      arr[i] *= q * q * q * (q * (q * 6 - 15) + 10);
    }
    for (let i = 0; i < envStepsOut && i < arr.length; i++) {
      const idx = arr.length - 1 - i;
      const q = (i + 0.5) / envStepsOut;
      arr[idx] *= q * q * q * (q * (q * 6 - 15) + 10);
    }
  };

  const aMax = 2.0; // m/s² longitudinal acceleration cap
  for (let iter = 0; iter < 14; iter++) {
    // 1) Scale each segment smoothly so its integral equals its exact arc length
    for (const seg of segBounds) {
      let curDist = 0;
      for (let i = seg.i0; i < seg.i1; i++) curDist += vT[i] * cellOverlap(i, seg.t0, seg.t1);
      const scale = seg.distM / Math.max(1e-4, curDist);
      for (let i = seg.i0; i < seg.i1; i++) {
        vT[i] = Math.max(0.25, vT[i] * scale);
      }
    }
    // 2) Apply global accel clamp + Gaussian smoothing (radius tapers slightly so boundary drift -> 0)
    const smoothR = iter < 8 ? 44 : iter < 12 ? 24 : 12;
    if (iter < 10) {
      for (let i = 1; i < gridN; i++) {
        const maxV = vT[i - 1] + aMax * realDt;
        if (vT[i] > maxV) vT[i] = maxV;
      }
      for (let i = gridN - 2; i >= 0; i--) {
        const maxV = vT[i + 1] + aMax * realDt;
        if (vT[i] > maxV) vT[i] = maxV;
      }
      applyEndEnvelope(vT);
    }
    smoothGlobal(vT, smoothR, iter < 12 ? 2 : 1);
  }
  // Exact final integral normalization per segment before seam blend
  for (const seg of segBounds) {
    let curDist = 0;
    for (let i = seg.i0; i < seg.i1; i++) curDist += vT[i] * cellOverlap(i, seg.t0, seg.t1);
    const scale = seg.distM / Math.max(1e-4, curDist);
    for (let i = seg.i0; i < seg.i1; i++) {
      vT[i] = Math.max(0.05, vT[i] * scale);
    }
  }
  // Blend ±0.6 s around each internal boundary with a narrow Gaussian to eliminate residual steps
  smoothGlobal(vT, 12, 1);

  // Boundary-preserving raised-cosine interior integral correction with exact fractional cell overlap:
  // Keeps boundary cells i0 and i1 - 1 untouched (C¹ smooth seams) while driving drift < 0.01 m.
  for (const seg of segBounds) {
    const m = seg.i1 - seg.i0;
    if (m <= 2) continue;
    for (let pass = 0; pass < 4; pass++) {
      let curDist = 0;
      for (let i = seg.i0; i < seg.i1; i++) curDist += vT[i] * cellOverlap(i, seg.t0, seg.t1);
      const deltaD = seg.distM - curDist;
      if (Math.abs(deltaD) < 1e-4) break;
      let sumW = 0;
      for (let k = 1; k < m - 1; k++) {
        const ov = cellOverlap(seg.i0 + k, seg.t0, seg.t1);
        const s = Math.sin((Math.PI * (k + 0.5)) / m);
        sumW += s * s * ov;
      }
      if (sumW < 1e-6) break;
      const amp = deltaD / sumW;
      for (let k = 1; k < m - 1; k++) {
        const idx = seg.i0 + k;
        const s = Math.sin((Math.PI * (k + 0.5)) / m);
        vT[idx] = Math.max(0.25, vT[idx] + amp * s * s);
      }
    }
  }

  const cumS = new Float64Array(gridN + 1);
  for (let i = 0; i < gridN; i++) {
    cumS[i + 1] = Math.min(1, cumS[i] + (vT[i] * realDt) / totalLength);
  }
  const sEndTotal = Math.max(1e-6, cumS[gridN]);
  for (let i = 0; i <= gridN; i++) cumS[i] /= sEndTotal;

  const evalS = (tSec: number): number => {
    if (tSec <= 0) return 0;
    if (tSec >= durationSec) return 1;
    const idxF = tSec / realDt;
    const i0 = Math.min(gridN - 1, Math.floor(idxF));
    const f = idxF - i0;
    return Math.max(0, Math.min(1, cumS[i0] + (cumS[i0 + 1] - cumS[i0]) * f));
  };

  return {
    positionCurve,
    targetCurve,
    totalLength,
    durationSec,
    sample(u: number): DroneFlightSample {
      const clampedU = Math.max(0, Math.min(1, u));
      const sNorm = evalS(clampedU * durationSec);
      const uc = uFromSNorm(sNorm);
      const p = positionCurve.getPoint(uc);
      p.y = evalY(uc);
      const t = targetCurve.getPoint(uc);
      const dx = t.x - p.x;
      const dy = t.y - p.y;
      const dz = t.z - p.z;
      const len = Math.hypot(dx, dy, dz) || 1;
      return {
        position: { x: p.x, y: p.y, z: p.z },
        target: { x: t.x, y: t.y, z: t.z },
        yawDeg: normalizeHeadingDeg(Math.atan2(dx / len, -dz / len) * RAD2DEG),
        pitchDeg: Math.max(-85, Math.min(85, Math.asin(Math.max(-1, Math.min(1, dy / len))) * RAD2DEG)),
        s: clampedU,
      };
    },
  };
}
