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
 * Curated 28-waypoint strictly forward-flowing clockwise closed loop synchronized with
 * the 13-chapter female-historian narration. Opens dramatically at ground level behind the
 * Bakdakhin / Horologhion Monumental Tomb silhouetted against the late-afternoon sun, pans
 * sideways to reveal the sun halo and rises up along the northern shore toward Balık Pazarı,
 * circles the peninsula monuments (including Villa I's courtyard and Demeter & Kore), and
 * returns over the Western Harbour to Bakdakhin.
 */
export const IASOS_GRAND_TOUR_FLIGHT: DroneFlightWaypoint[] = [
  createTargetedWaypoint(1, 'Bakdakhin Start', { x: 320.5, y: 10.2, z: -833.4 }, { x: 307.3, y: 14.5, z: -825.1 }),
  createTargetedWaypoint(2, 'Bakdakhin Sun Reveal', { x: 324.5, y: 10.8, z: -820.5 }, { x: 307.3, y: 14.2, z: -825.1 }),
  createTargetedWaypoint(3, 'Bakdakhin Rising Ascent', { x: 314, y: 18.5, z: -805 }, { x: 307.3, y: 13.5, z: -825.1 }),
  createTargetedWaypoint(4, 'Bakdakhin South-West Orbit', { x: 278, y: 24, z: -796 }, { x: 307.3, y: 12.8, z: -825.1 }),
  createTargetedWaypoint(5, 'Northern Coast Sweep', { x: 105, y: 40, z: -560 }, { x: -112, y: 8.0, z: -261 }),
  createTargetedWaypoint(6, 'Mausoleum North-East Approach', { x: -64, y: 21, z: -292 }, { x: -112, y: 7.5, z: -261 }),
  createTargetedWaypoint(7, 'Mausoleum Courtyard', { x: -84, y: 17.5, z: -216 }, { x: -112, y: 7.0, z: -261 }),
  createTargetedWaypoint(8, 'Isthmus Crossing', { x: -62, y: 26, z: -146 }, { x: 18, y: 8.5, z: -68 }),
  createTargetedWaypoint(9, 'North Propylon', { x: 56, y: 17, z: -96 }, { x: 42, y: 8, z: -38 }),
  createTargetedWaypoint(10, 'Roman Agora & Naiskos', { x: 56, y: 14.5, z: -24 }, { x: 26, y: 6.5, z: -12 }),
  createTargetedWaypoint(11, 'Agora South Stoa & Bouleuterion', { x: 28, y: 18, z: 24 }, { x: -4, y: 8, z: 37 }),
  createTargetedWaypoint(12, 'South Agora Precinct', { x: 18, y: 21, z: 98 }, { x: 26, y: 10, z: 64 }),
  createTargetedWaypoint(13, 'Civic Core to Theatre Sweep', { x: 120, y: 44, z: 128 }, { x: 201, y: 30, z: 148 }),
  createTargetedWaypoint(14, 'Hillside Theatre', { x: 246, y: 39, z: 98 }, { x: 201, y: 29, z: 148 }),
  createTargetedWaypoint(15, 'East Gate & Zeus', { x: 336, y: 22, z: 50 }, { x: 278, y: 10, z: 22 }),
  createTargetedWaypoint(16, 'Eastern Harbour', { x: 430, y: 22, z: 124 }, { x: 356, y: 6, z: 26 }),
  createTargetedWaypoint(17, 'Acropolis & Kastron Summit', { x: 368, y: 80, z: 240 }, { x: 165, y: 48, z: 284 }),
  createTargetedWaypoint(18, 'Hillside Settlement', { x: 278, y: 46, z: 404 }, { x: 186, y: 30, z: 444 }),
  createTargetedWaypoint(19, 'House of the Mosaics Approach', { x: 230, y: 34, z: 498 }, { x: 206, y: 24.5, z: 521 }),
  createTargetedWaypoint(20, 'House of the Mosaics Courtyard', { x: 215, y: 31.5, z: 535 }, { x: 204, y: 24.2, z: 524 }),
  createTargetedWaypoint(21, 'Sanctuary of Demeter and Kore', { x: 186, y: 23, z: 600 }, { x: 165, y: 13.5, z: 576 }),
  createTargetedWaypoint(22, 'Demeter South Cape', { x: 136, y: 21, z: 626 }, { x: 165, y: 13.0, z: 576 }),
  createTargetedWaypoint(23, 'Western Harbour Gate', { x: -18, y: 19, z: 636 }, { x: 6, y: 8, z: 580 }),
  createTargetedWaypoint(24, 'Western Harbour Bay', { x: -150, y: 42, z: 340 }, { x: 28, y: 16, z: 230 }),
  createTargetedWaypoint(25, 'Northern Bay Return', { x: -110, y: 58, z: -140 }, { x: 70, y: 14, z: -220 }),
  createTargetedWaypoint(26, 'Mainland Hills Return', { x: 120, y: 52, z: -660 }, { x: 307.3, y: 13.0, z: -825.1 }),
  createTargetedWaypoint(27, 'Bakdakhin North Approach', { x: 270, y: 28, z: -858 }, { x: 307.3, y: 14.0, z: -825.1 }),
  createTargetedWaypoint(28, 'Bakdakhin Start', { x: 320.5, y: 10.2, z: -833.4 }, { x: 307.3, y: 14.5, z: -825.1 }),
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
  { id: 'mosaics-house', label: 'House of the Mosaics', target: { x: 204, y: 24.2, z: 524 }, approach: { x: 230, y: 34, z: 498 }, finish: { x: 214, y: 31.0, z: 536 } },
  { id: 'demeter-kore', label: 'Sanctuary of Demeter & Kore', target: { x: 165, y: 13.5, z: 576 }, approach: { x: 196, y: 25, z: 598 }, finish: { x: 144, y: 21, z: 604 } },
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
 * female historian's voice chapters using a C1-continuous Fritsch-Carlson monotonic
 * cubic Hermite spline (PCHIP) — eliminating abrupt speed jumps and gap freezes across
 * chapter boundaries while preserving gentle quintic ease-in/out at tour start & end.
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

  // Knots across full duration [0 .. durationSec] -> normalized curve parameter [0 .. 1]
  const ts: number[] = [0];
  const ys: number[] = [0];
  for (let i = 1; i < chapters.length; i++) {
    ts.push(chapters[i].startSec);
    ys.push(Math.max(0, Math.min(1, chapters[i].waypointStart / maxIdx)));
  }
  ts.push(durationSec);
  ys.push(1);

  const n = ts.length;
  const hs: number[] = new Array(n - 1);
  const ds: number[] = new Array(n - 1);
  for (let i = 0; i < n - 1; i++) {
    hs[i] = Math.max(1e-4, ts[i + 1] - ts[i]);
    ds[i] = Math.max(0, ys[i + 1] - ys[i]) / hs[i];
  }

  // Fritsch-Carlson monotonic tangents (strictly overshoot-free, C1 continuous at every chapter boundary)
  const ms: number[] = new Array(n).fill(0);
  for (let i = 1; i < n - 1; i++) {
    if (ds[i - 1] <= 0 || ds[i] <= 0) {
      ms[i] = 0;
    } else {
      const w1 = 2 * hs[i] + hs[i - 1];
      const w2 = hs[i] + 2 * hs[i - 1];
      ms[i] = (w1 + w2) / (w1 / ds[i - 1] + w2 / ds[i]);
    }
  }
  ms[0] = 0;
  ms[n - 1] = 0;

  // Soft C2 endpoint time-warp on opening/closing ~3.5% for ultra-graceful launch & landing
  const warpEnds = (u: number): number => {
    const t = Math.max(0, Math.min(1, u));
    const r = 0.04;
    const vMax = 1 / (1 - r);
    if (t < r) {
      const p = t / r;
      return vMax * r * (p * p * p * p * (p * p - 3 * p + 2.5));
    }
    if (t > 1 - r) {
      const rem = (1 - t) / r;
      return 1 - vMax * r * (rem * rem * rem * rem * (rem * rem - 3 * rem + 2.5));
    }
    return vMax * (t - r * 0.5);
  };

  const evalPchip = (tSec: number): number => {
    if (tSec <= 0) return 0;
    if (tSec >= durationSec) return 1;
    let lo = 0;
    for (let i = 0; i < n - 1; i++) {
      if (tSec <= ts[i + 1]) {
        lo = i;
        break;
      }
    }
    const h = hs[lo];
    const q = Math.max(0, Math.min(1, (tSec - ts[lo]) / h));
    const q2 = q * q;
    const q3 = q2 * q;
    const h00 = 2 * q3 - 3 * q2 + 1;
    const h10 = q3 - 2 * q2 + q;
    const h01 = -2 * q3 + 3 * q2;
    const h11 = q3 - q2;
    const val = h00 * ys[lo] + h10 * h * ms[lo] + h01 * ys[lo + 1] + h11 * h * ms[lo + 1];
    return Math.max(0, Math.min(1, val));
  };

  return {
    positionCurve,
    targetCurve,
    totalLength,
    durationSec,
    sample(u: number): DroneFlightSample {
      const clampedU = Math.max(0, Math.min(1, u));
      const tSec = warpEnds(clampedU) * durationSec;
      const uCurve = evalPchip(tSec);
      return sampleCurvesAtParam(positionCurve, targetCurve, uCurve, clampedU);
    },
  };
}
