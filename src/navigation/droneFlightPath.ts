import { CatmullRomCurve3, Euler, Vector3 } from 'three';
import { DEG2RAD, RAD2DEG, normalizeHeadingDeg } from '../world/coordinates.ts';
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

export const HISTORIAN_TOUR_CHAPTERS = historianTourChaptersJson as HistorianTourChapter[];
export const HISTORIAN_TOUR_TOTAL_SEC =
  HISTORIAN_TOUR_CHAPTERS.length > 0
    ? HISTORIAN_TOUR_CHAPTERS[HISTORIAN_TOUR_CHAPTERS.length - 1].endSec
    : 0;

export function findChapterForFeature(featureId: string): HistorianTourChapter | undefined {
  return HISTORIAN_TOUR_CHAPTERS.find((ch) => ch.featureIds.includes(featureId));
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
  existingCount: number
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
        : `WP ${existingCount}`;
  return {
    id: kind === 'start' ? 1 : existingCount + 1,
    label,
    position: cleanPos,
    elevation: cleanPos.y,
    agl: round2(Math.max(0, pos.y - groundY)),
    yawDeg: cleanYaw,
    pitchDeg: cleanPitch,
    target: computeCameraTarget(cleanPos, cleanYaw, cleanPitch, groundY),
  };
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

/**
 * Curated 23-waypoint strictly forward-flowing clockwise closed loop synchronized with
 * the 13-chapter female-historian narration (including the Bakdakhin / Horologhion tomb
 * in the northern mainland necropolis). Zero backtracking (positive forward dot product
 * at every interior waypoint), ending exactly at the starting pose & view.
 */
export const IASOS_GRAND_TOUR_FLIGHT: DroneFlightWaypoint[] = [
  createTargetedWaypoint(1, 'Peninsula Start', { x: -128, y: 60, z: -140 }, { x: 40, y: 14, z: 40 }),
  createTargetedWaypoint(2, 'Mausoleum West Approach', { x: -142, y: 26, z: -246 }, { x: -112, y: 7.5, z: -261 }),
  createTargetedWaypoint(3, 'Mausoleum Courtyard', { x: -82, y: 18, z: -320 }, { x: -112, y: 7.0, z: -261 }),
  createTargetedWaypoint(4, 'Northern Necropolis Approach', { x: 120, y: 42, z: -620 }, { x: 307.3, y: 13.0, z: -825.1 }),
  createTargetedWaypoint(5, 'Bakdakhin South-West Facade', { x: 282, y: 16, z: -804 }, { x: 307.3, y: 12.6, z: -825.1 }),
  createTargetedWaypoint(6, 'Bakdakhin South-East Arch View', { x: 326, y: 17, z: -812 }, { x: 307.3, y: 13.2, z: -825.1 }),
  createTargetedWaypoint(7, 'Bakdakhin East Slope Turn', { x: 356, y: 28, z: -774 }, { x: 307.3, y: 12.8, z: -825.1 }),
  createTargetedWaypoint(8, 'Northern Coast Return', { x: 300, y: 44, z: -460 }, { x: 120, y: 16, z: -120 }),
  createTargetedWaypoint(9, 'North Propylon', { x: 96, y: 18, z: -120 }, { x: 50, y: 8, z: -58 }),
  createTargetedWaypoint(10, 'Roman Agora & Naiskos', { x: 58, y: 14, z: -30 }, { x: 26, y: 6, z: -16 }),
  createTargetedWaypoint(11, 'Agora South Stoa & Bouleuterion', { x: 18, y: 18, z: 22 }, { x: -4, y: 8, z: 37 }),
  createTargetedWaypoint(12, 'South Agora & Temple', { x: 32, y: 30, z: 84 }, { x: 16, y: 9, z: 64 }),
  createTargetedWaypoint(13, 'Civic Core & Theatre Approach', { x: 138, y: 54, z: 118 }, { x: 201, y: 30, z: 150 }),
  createTargetedWaypoint(14, 'Theatre', { x: 248, y: 36, z: 92 }, { x: 204, y: 28, z: 145 }),
  createTargetedWaypoint(15, 'East Gate & Zeus', { x: 338, y: 22, z: 48 }, { x: 278, y: 10, z: 22 }),
  createTargetedWaypoint(16, 'Eastern Harbour', { x: 436, y: 20, z: 130 }, { x: 356, y: 6, z: 26 }),
  createTargetedWaypoint(17, 'Acropolis & Peninsula Summit', { x: 376, y: 82, z: 232 }, { x: 175, y: 42, z: 278 }),
  createTargetedWaypoint(18, 'Hillside Settlement', { x: 292, y: 46, z: 396 }, { x: 176, y: 32, z: 428 }),
  createTargetedWaypoint(19, 'House of the Mosaics', { x: 244, y: 32, z: 518 }, { x: 207, y: 25, z: 518 }),
  createTargetedWaypoint(20, 'Demeter & South Cape', { x: 176, y: 24, z: 638 }, { x: 165, y: 16, z: 576 }),
  createTargetedWaypoint(21, 'Western Harbour Gate', { x: -24, y: 18, z: 648 }, { x: -10, y: 8, z: 576 }),
  createTargetedWaypoint(22, 'Western Harbour Bay', { x: -142, y: 38, z: 290 }, { x: 25, y: 16, z: 210 }),
  createTargetedWaypoint(23, 'Peninsula Start', { x: -128, y: 60, z: -140 }, { x: 40, y: 14, z: 40 }),
];

export interface BuildingFlyoverTarget {
  id: string;
  label: string;
  target: { x: number; y: number; z: number };
  approach: { x: number; y: number; z: number };
  finish: { x: number; y: number; z: number };
}

export const BUILDING_FLYOVER_TARGETS: BuildingFlyoverTarget[] = [
  { id: 'agora', label: 'Roman Agora', target: { x: 34, y: 8, z: -18 }, approach: { x: 74, y: 24, z: -56 }, finish: { x: 24, y: 18, z: 14 } },
  { id: 'bouleuterion', label: 'Bouleuterion', target: { x: -4, y: 8, z: 37 }, approach: { x: 22, y: 20, z: 16 }, finish: { x: -16, y: 16, z: 54 } },
  { id: 'south-agora', label: 'South Agora', target: { x: 14, y: 9, z: 66 }, approach: { x: 42, y: 22, z: 52 }, finish: { x: -4, y: 18, z: 96 } },
  { id: 'theatre', label: 'Theatre', target: { x: 201, y: 30, z: 150 }, approach: { x: 256, y: 46, z: 108 }, finish: { x: 226, y: 42, z: 192 } },
  { id: 'mosaics-house', label: 'House of the Mosaics', target: { x: 207, y: 25, z: 518 }, approach: { x: 246, y: 36, z: 486 }, finish: { x: 214, y: 32, z: 546 } },
  { id: 'east-gate', label: 'East Gate & Zeus', target: { x: 280, y: 11, z: 20 }, approach: { x: 324, y: 24, z: 48 }, finish: { x: 294, y: 20, z: -10 } },
  { id: 'acropolis-ridge', label: 'Acropolis & Kastron', target: { x: 156, y: 54, z: 286 }, approach: { x: 226, y: 78, z: 240 }, finish: { x: 118, y: 74, z: 334 } },
  { id: 'harbour-east', label: 'Eastern Harbour', target: { x: 378, y: 5, z: 25 }, approach: { x: 432, y: 22, z: 78 }, finish: { x: 404, y: 18, z: -18 } },
  { id: 'harbour-west', label: 'Western Harbour Gate', target: { x: 3, y: 8, z: 580 }, approach: { x: -42, y: 24, z: 636 }, finish: { x: 46, y: 20, z: 616 } },
  { id: 'mausoleum-fish-market', label: 'Mausoleum (Balık Pazarı)', target: { x: -112, y: 7.5, z: -261 }, approach: { x: -72, y: 20, z: -228 }, finish: { x: -136, y: 18, z: -286 } },
  { id: 'baldachin-tomb', label: 'Bakdakhin Tomb', target: { x: 307.3, y: 12.8, z: -825.1 }, approach: { x: 284, y: 18, z: -802 }, finish: { x: 330, y: 19, z: -814 } },
  { id: 'walls-peninsula', label: 'Isthmus Gate', target: { x: 18, y: 5.5, z: -142 }, approach: { x: 52, y: 18, z: -114 }, finish: { x: -8, y: 16, z: -162 } },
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

function easeInToCruise(p: number, ramp = 0.35): number {
  const t = Math.max(0, Math.min(1, p));
  const vMax = 1 / (1 - 0.5 * ramp);
  if (t < ramp) {
    const q = t / ramp;
    return vMax * ramp * (q * q * q * q * (q * q - 3 * q + 2.5));
  }
  return vMax * (t - 0.5 * ramp);
}

function easeOutFromCruise(p: number, ramp = 0.35): number {
  return 1 - easeInToCruise(1 - p, ramp);
}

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

/**
 * Builds a chapter-synchronized spline flight whose exact playback time matches the
 * female historian's voice chapters (smooth glide across each chapter's waypoint range).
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
  positionCurve.arcLengthDivisions = Math.max(800, waypoints.length * 48);
  const totalLength = positionCurve.getLength();
  const durationSec = chapters[chapters.length - 1].endSec;
  if (!Number.isFinite(totalLength) || !Number.isFinite(durationSec) || durationSec <= 0) {
    return null;
  }

  const maxIdx = waypoints.length - 1;

  return {
    positionCurve,
    targetCurve,
    totalLength,
    durationSec,
    sample(u: number): DroneFlightSample {
      const clampedU = Math.max(0, Math.min(1, u));
      const tSec = clampedU * durationSec;
      const idx = getChapterIndexAtTime(tSec, chapters);
      const ch = chapters[idx];
      const nextCh = chapters[idx + 1];
      const spanEnd = nextCh ? nextCh.startSec : ch.endSec;
      const span = Math.max(0.01, spanEnd - ch.startSec);
      const localP = Math.max(0, Math.min(1, (tSec - ch.startSec) / span));
      // C2 quintic ease-in on chapter 1 and ease-out on finale; linear cruise across middle chapters
      const shapedP =
        idx === 0
          ? easeInToCruise(localP, 0.35)
          : idx === chapters.length - 1
            ? easeOutFromCruise(localP, 0.4)
            : localP;
      const wpPos = ch.waypointStart + shapedP * (ch.waypointEnd - ch.waypointStart);
      const uCurve = wpPos / maxIdx;
      return sampleCurvesAtParam(positionCurve, targetCurve, uCurve, clampedU);
    },
  };
}
