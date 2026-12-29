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
  createTargetedWaypoint(2, 'Bakdakhin Sun Reveal', { x: 324.2, y: 11.6, z: -825.8 }, { x: 307.3, y: 14.0, z: -825.1 }),
  createTargetedWaypoint(3, 'Bakdakhin Rising Ascent', { x: 318.0, y: 20.5, z: -808.0 }, { x: 295.0, y: 12.5, z: -812.0 }),
  createTargetedWaypoint(4, 'Bakdakhin Coastal Overlook', { x: 262.0, y: 32.0, z: -748.0 }, { x: 180.0, y: 13.0, z: -692.0 }),
  createTargetedWaypoint(5, 'Northern Coast Glide', { x: 105.0, y: 36.0, z: -555.0 }, { x: -112.0, y: 8.0, z: -261.0 }),
  createTargetedWaypoint(6, 'Mausoleum Approach', { x: -48.0, y: 21.0, z: -324.0 }, { x: -112.0, y: 7.5, z: -261.0 }),
  createTargetedWaypoint(7, 'Mausoleum Courtyard', { x: -80.0, y: 18.5, z: -296.0 }, { x: -108.0, y: 7.2, z: -252.0 }),
  createTargetedWaypoint(8, 'Mausoleum to Isthmus Glide', { x: -68.0, y: 24.0, z: -212.0 }, { x: -52.0, y: 8.0, z: -110.0 }),
  createTargetedWaypoint(9, 'North Propylon', { x: -14.0, y: 20.0, z: -120.0 }, { x: 36.0, y: 8.0, z: -32.0 }),
  createTargetedWaypoint(10, 'Roman Agora & Naiskos', { x: 14.0, y: 17.5, z: -48.0 }, { x: 36.0, y: 7.0, z: 12.0 }),
  createTargetedWaypoint(11, 'Agora South & Bouleuterion', { x: 16.0, y: 18.0, z: 6.0 }, { x: 2.0, y: 8.0, z: 52.0 }),
  createTargetedWaypoint(12, 'South Agora Precinct', { x: 22.0, y: 20.0, z: 48.0 }, { x: 42.0, y: 9.5, z: 92.0 }),
  createTargetedWaypoint(13, 'Civic Core to Theatre Climb', { x: 86.0, y: 35.0, z: 98.0 }, { x: 172.0, y: 24.0, z: 152.0 }),
  createTargetedWaypoint(14, 'Hillside Theatre', { x: 152.0, y: 43.0, z: 120.0 }, { x: 218.0, y: 29.0, z: 146.0 }),
  createTargetedWaypoint(15, 'East Gate & Zeus', { x: 238.0, y: 28.0, z: 72.0 }, { x: 312.0, y: 10.0, z: 84.0 }),
  createTargetedWaypoint(16, 'Eastern Harbour', { x: 348.0, y: 28.0, z: 48.0 }, { x: 408.0, y: 8.0, z: 118.0 }),
  createTargetedWaypoint(17, 'East Bay Ridge', { x: 388.0, y: 62.0, z: 178.0 }, { x: 392.0, y: 38.0, z: 286.0 }),
  createTargetedWaypoint(18, 'Acropolis & Hillside Settlement', { x: 312.0, y: 60.0, z: 344.0 }, { x: 230.0, y: 38.0, z: 460.0 }),
  createTargetedWaypoint(19, 'House of the Mosaics Approach', { x: 238.0, y: 34.0, z: 486.0 }, { x: 205.0, y: 24.5, z: 522.0 }),
  createTargetedWaypoint(20, 'House of the Mosaics Courtyard', { x: 218.0, y: 30.0, z: 514.0 }, { x: 202.0, y: 24.0, z: 528.0 }),
  createTargetedWaypoint(21, 'Sanctuary of Demeter and Kore', { x: 188.0, y: 25.0, z: 560.0 }, { x: 165.0, y: 13.5, z: 576.0 }),
  createTargetedWaypoint(22, 'Demeter South Cape', { x: 148.0, y: 23.0, z: 612.0 }, { x: 100.0, y: 11.5, z: 608.0 }),
  createTargetedWaypoint(23, 'Western Harbour Gate', { x: 52.0, y: 22.0, z: 626.0 }, { x: 6.0, y: 8.0, z: 584.0 }),
  createTargetedWaypoint(24, 'Western Harbour Bay', { x: -98.0, y: 38.0, z: 476.0 }, { x: -116.0, y: 16.0, z: 330.0 }),
  createTargetedWaypoint(25, 'Northern Bay Return', { x: -116.0, y: 54.0, z: 70.0 }, { x: -155.0, y: 16.0, z: -70.0 }),
  createTargetedWaypoint(26, 'Mainland Hills Return', { x: 62.0, y: 54.0, z: -540.0 }, { x: -58.0, y: 16.0, z: -630.0 }),
  createTargetedWaypoint(27, 'Bakdakhin East Approach', { x: 285.0, y: 24.0, z: -836.0 }, { x: 165.0, y: 14.0, z: -836.0 }),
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
  { id: 'agora', label: 'Roman Agora', target: { x: 34, y: 8, z: -18 }, approach: { x: 78, y: 28, z: -64 }, finish: { x: 52, y: 18, z: -48 } },
  { id: 'bouleuterion', label: 'Bouleuterion', target: { x: -4, y: 8, z: 37 }, approach: { x: 24, y: 24, z: 8 }, finish: { x: 8, y: 16, z: 16 } },
  { id: 'south-agora', label: 'South Agora', target: { x: 14, y: 9, z: 66 }, approach: { x: 46, y: 26, z: 42 }, finish: { x: 34, y: 17, z: 54 } },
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
