import { CatmullRomCurve3, Euler, Vector3 } from 'three';
import { DEG2RAD, RAD2DEG, normalizeHeadingDeg } from '../world/coordinates.ts';
import { civicLocalToWorld } from '../world/civicTransform.ts';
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

const cw = (lx: number, lz: number, y: number): { x: number; y: number; z: number } => {
  const p = civicLocalToWorld(lx, lz);
  return { x: round2(p.x), y, z: round2(p.z) };
};

/**
 * Curated 64-waypoint strictly forward-flowing clockwise closed loop synchronized with
 * the 13-chapter female-historian narration. Opens looking straight at Balık Pazarı's
 * main Corinthian temple door, pulls back smoothly down the marble stairs and straight
 * through the external east gateway, cranes up above the Roman Aqueduct looking SW into
 * the courtyard with the late-afternoon sun overhead, turns smoothly toward the Roman
 * Agora (Hero #1) and Hillside Theatre (Hero #2), visits every major monument interior,
 * culminates at the Bakdakhin Tomb, and returns smoothly back through the east gate.
 */
export const IASOS_GRAND_TOUR_FLIGHT: DroneFlightWaypoint[] = [
  // Ch 0: Balik Pazari main-door pullback -> external gate exit -> aqueduct crane-up -> turn to Agora (indices 0..7)
  createTargetedWaypoint(1, 'Balik Pazari Main Door', { x: -108.6, y: 6.35, z: -261.0 }, { x: -112.0, y: 6.35, z: -261.0 }),
  createTargetedWaypoint(2, 'Balik Pazari Stairs Pullback', { x: -100.5, y: 5.45, z: -261.0 }, { x: -112.0, y: 6.10, z: -261.0 }),
  createTargetedWaypoint(3, 'Balik Pazari External Gate Exit', { x: -89.2, y: 5.40, z: -261.0 }, { x: -112.0, y: 6.00, z: -261.0 }),
  createTargetedWaypoint(4, 'Balik Pazari Aqueduct Crane-Up', { x: -58.0, y: 20.50, z: -282.0 }, { x: -112.0, y: 7.20, z: -261.0 }),
  createTargetedWaypoint(5, 'Balik Pazari Turning to Agora', { x: -26.0, y: 23.00, z: -252.0 }, { x: -48.0, y: 8.50, z: -210.0 }),
  createTargetedWaypoint(6, 'Isthmus Wall & Gate', { x: 6.0, y: 21.50, z: -176.0 }, { x: 24.0, y: 9.50, z: -104.0 }),
  createTargetedWaypoint(7, 'Propylon Approach', { x: 52.0, y: 18.00, z: -104.0 }, { x: 64.0, y: 8.50, z: -62.0 }),

  // Ch 1: HERO #1 Roman Agora (indices 7..14) — enters over North Propylon, swoops low inside plaza, cranes up before South Stoa
  createTargetedWaypoint(8, 'North Propylon Over', cw(20, -86, 16.0), cw(22, -40, 7.5)),
  createTargetedWaypoint(9, 'Agora North Court Entry', cw(24, -60, 14.8), cw(20, -24, 6.8)),
  createTargetedWaypoint(10, 'Agora East Colonnade Low', cw(34, -38, 8.6), cw(18, -14, 6.6)),
  createTargetedWaypoint(11, 'Agora Central Naiskos Low', cw(30, -16, 8.2), cw(14, 4, 6.6)),
  createTargetedWaypoint(12, 'Agora South Plaza Low', cw(20, 4, 8.8), cw(6, 24, 6.8)),
  createTargetedWaypoint(13, 'Agora South Court Crane-Up', cw(12, 12, 14.8), cw(0, 34, 6.4)),
  createTargetedWaypoint(14, 'Agora South Stoa Over', cw(6, 20, 16.0), cw(-2, 36, 6.2)),

  // Ch 2: Bouleuterion / Senate open-sky marble horseshoe reveal & dip (indices 14..17)
  createTargetedWaypoint(15, 'Bouleuterion Bema Reveal', cw(3, 25, 16.2), cw(-1, 38, 6.2)),
  createTargetedWaypoint(16, 'Bouleuterion Orchestra Inside', cw(0, 33, 13.6), cw(0, 43, 6.4)),
  createTargetedWaypoint(17, 'Bouleuterion Tiers Exit', cw(5, 42, 15.2), cw(16, 60, 6.8)),

  // Ch 3: South Agora Precinct (indices 17..22)
  createTargetedWaypoint(18, 'South Agora North Entry', { x: 12, y: 15.6, z: 48 }, { x: 6.5, y: 6.8, z: 72.5 }),
  createTargetedWaypoint(19, 'South Agora Portico Court', { x: 10, y: 13.2, z: 60 }, { x: 8.5, y: 6.8, z: 75.0 }),
  createTargetedWaypoint(20, 'South Agora Temple Facade', { x: 11, y: 14.2, z: 72 }, { x: 24.0, y: 7.5, z: 95.0 }),
  createTargetedWaypoint(21, 'Civic East Terrace', { x: 68, y: 22.5, z: 84 }, { x: 146.0, y: 13.0, z: 114.0 }),
  createTargetedWaypoint(22, 'East Gate Approach', { x: 194, y: 20.5, z: 48 }, { x: 276.0, y: 11.0, z: 20.0 }),

  // Ch 4: East Gate, Walls & Zeus Precinct (indices 22..25)
  createTargetedWaypoint(23, 'East Gate & Zeus Precinct', { x: 246, y: 17.5, z: 31 }, { x: 280.0, y: 10.5, z: 20.0 }),
  createTargetedWaypoint(24, 'East Gate Twin Towers', { x: 272, y: 16.5, z: 22 }, { x: 304.0, y: 9.5, z: 20.0 }),
  createTargetedWaypoint(25, 'East Gate Archway Exit', { x: 304, y: 15.5, z: 20 }, { x: 368.0, y: 6.0, z: 26.0 }),

  // Ch 5: Eastern Harbour low water-skim & rising bay curve (indices 25..30)
  createTargetedWaypoint(26, 'Eastern Harbour Quays', { x: 346, y: 15.5, z: 24 }, { x: 386.0, y: 5.0, z: 42.0 }),
  createTargetedWaypoint(27, 'Eastern Harbour Basin Low', { x: 378, y: 14.5, z: 42 }, { x: 408.0, y: 5.5, z: 82.0 }),
  createTargetedWaypoint(28, 'Eastern Harbour Ships Skim', { x: 392, y: 17.5, z: 78 }, { x: 388.5, y: 8.0, z: 128.0 }),
  createTargetedWaypoint(29, 'Eastern Bay Rising Curve', { x: 370, y: 26.0, z: 120 }, { x: 325.0, y: 20.0, z: 165.0 }),
  createTargetedWaypoint(30, 'Theatre Bay Alignment', { x: 306, y: 34.5, z: 122 }, { x: 204.0, y: 29.5, z: 150.0 }),

  // Ch 6: HERO #2 Hillside Theatre (indices 30..35) — clears skene gable cleanly, dips into sunlit orchestra bowl, cranes out
  createTargetedWaypoint(31, 'Theatre Front Panorama', { x: 256, y: 40.5, z: 124 }, { x: 201.0, y: 30.0, z: 150.0 }),
  createTargetedWaypoint(32, 'Theatre Skene Over', { x: 214, y: 43.2, z: 140 }, { x: 195.0, y: 30.5, z: 156.0 }),
  createTargetedWaypoint(33, 'Theatre Orchestra Bowl Dip', { x: 198, y: 34.8, z: 153 }, { x: 184.0, y: 32.5, z: 168.0 }),
  createTargetedWaypoint(34, 'Theatre Diazoma & 25 Tiers', { x: 188, y: 38.4, z: 164 }, { x: 177.0, y: 36.5, z: 178.0 }),
  createTargetedWaypoint(35, 'Theatre Upper Rim Crane-Up', { x: 180, y: 47.0, z: 179 }, { x: 164.0, y: 46.0, z: 236.0 }),

  // Ch 7: Acropolis, Kastron & Residential Terraces (indices 35..39)
  createTargetedWaypoint(36, 'Acropolis Kastron Approach', { x: 172, y: 58.0, z: 226 }, { x: 156.0, y: 53.0, z: 286.0 }),
  createTargetedWaypoint(37, 'Acropolis Kastron Summit', { x: 165, y: 66.0, z: 282 }, { x: 172.0, y: 44.0, z: 362.0 }),
  createTargetedWaypoint(38, 'Hillside Residential Terraces', { x: 188, y: 48.0, z: 388 }, { x: 202.0, y: 30.0, z: 468.0 }),
  createTargetedWaypoint(39, 'Villa I Approach', { x: 214, y: 34.5, z: 476 }, { x: 205.0, y: 24.5, z: 522.0 }),

  // Ch 8: House of the Mosaics / Villa I intimate low peristyle skim (indices 39..42)
  createTargetedWaypoint(40, 'Villa I Peristyle North', { x: 214, y: 30.0, z: 502 }, { x: 204.0, y: 24.0, z: 525.0 }),
  createTargetedWaypoint(41, 'Villa I Courtyard Mosaics', { x: 208, y: 29.2, z: 515 }, { x: 202.0, y: 24.0, z: 527.0 }),
  createTargetedWaypoint(42, 'Villa I South Portico', { x: 200, y: 28.8, z: 528 }, { x: 176.0, y: 16.5, z: 564.0 }),

  // Ch 9: Sanctuary of Demeter & Kore intimate headland skim (indices 42..46)
  createTargetedWaypoint(43, 'Demeter Temenos Entry', { x: 183, y: 20.5, z: 558 }, { x: 165.0, y: 14.5, z: 576.0 }),
  createTargetedWaypoint(44, 'Demeter Shrine & Altar', { x: 170, y: 19.0, z: 572 }, { x: 161.0, y: 14.2, z: 580.0 }),
  createTargetedWaypoint(45, 'Demeter Headland Vista', { x: 155, y: 19.5, z: 587 }, { x: 106.0, y: 11.5, z: 608.0 }),
  createTargetedWaypoint(46, 'South Headland to West Gate', { x: 94, y: 18.5, z: 616 }, { x: 20.0, y: 9.0, z: 600.0 }),

  // Ch 10: Western Harbour low gate-tower skim & ridge soar (indices 46..52)
  createTargetedWaypoint(47, 'Western Harbour Breakwaters', { x: 50, y: 15.0, z: 606 }, { x: 4.0, y: 8.5, z: 579.0 }),
  createTargetedWaypoint(48, 'Byzantine Tower Channel Skim', { x: 2, y: 13.8, z: 570 }, { x: -52.0, y: 8.0, z: 450.0 }),
  createTargetedWaypoint(49, 'Western Harbour Basin Skim', { x: -58, y: 20.0, z: 340 }, { x: -62.0, y: 9.0, z: 140.0 }),
  createTargetedWaypoint(50, 'Western Quay & Warehouse', { x: -56, y: 28.0, z: 95 }, { x: -12.0, y: 14.0, z: -90.0 }),
  createTargetedWaypoint(51, 'Northern Necropolis Ridge', { x: 72, y: 50.0, z: -340 }, { x: 215.0, y: 18.0, z: -640.0 }),
  createTargetedWaypoint(52, 'Bakdakhin South Approach', { x: 244, y: 19.0, z: -754 }, { x: 307.3, y: 13.2, z: -825.1 }),

  // Ch 11: Bakdakhin Tomb / Horologhion — heroic low-angle golden-hour finale (indices 52..57)
  createTargetedWaypoint(53, 'Bakdakhin Hero Low Reveal', { x: 272, y: 12.2, z: -790 }, { x: 307.3, y: 13.4, z: -825.1 }),
  createTargetedWaypoint(54, 'Bakdakhin Doorway & Arches', { x: 293, y: 11.4, z: -801 }, { x: 307.3, y: 13.2, z: -825.1 }),
  createTargetedWaypoint(55, 'Bakdakhin South Pavilion', { x: 312, y: 11.8, z: -801 }, { x: 307.3, y: 13.2, z: -825.1 }),
  createTargetedWaypoint(56, 'Bakdakhin Southeast Arches', { x: 328, y: 12.8, z: -807 }, { x: 307.3, y: 13.4, z: -825.1 }),
  createTargetedWaypoint(57, 'Bakdakhin East & Sun Glow', { x: 336, y: 15.0, z: -823 }, { x: 307.3, y: 13.5, z: -825.1 }),

  // Ch 12: Finale — smooth northern coast return gliding back through external gate to Balik Pazari main door (indices 57..63)
  createTargetedWaypoint(58, 'Bakdakhin North Overlook', { x: 316.0, y: 24.00, z: -848.0 }, { x: 220.0, y: 14.00, z: -816.0 }),
  createTargetedWaypoint(59, 'Northern Hills Coast', { x: 166.0, y: 36.00, z: -754.0 }, { x: 40.0, y: 14.00, z: -618.0 }),
  createTargetedWaypoint(60, 'Northern Coast Panorama', { x: 12.0, y: 32.00, z: -560.0 }, { x: -72.0, y: 12.00, z: -400.0 }),
  createTargetedWaypoint(61, 'Aqueduct East Return', { x: -54.0, y: 16.50, z: -340.0 }, { x: -126.0, y: 8.50, z: -292.0 }),
  createTargetedWaypoint(62, 'Balik Pazari Gate Return', { x: -78.0, y: 5.65, z: -263.0 }, { x: -112.0, y: 6.00, z: -261.0 }),
  createTargetedWaypoint(63, 'Balik Pazari Courtyard Return', { x: -95.5, y: 5.45, z: -261.0 }, { x: -112.0, y: 6.10, z: -261.0 }),
  createTargetedWaypoint(64, 'Balik Pazari Main Door', { x: -108.6, y: 6.35, z: -261.0 }, { x: -112.0, y: 6.35, z: -261.0 }),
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
  positionCurve.arcLengthDivisions = Math.max(1200, waypoints.length * 48);
  const totalLength = positionCurve.getLength();
  const durationSec = chapters[chapters.length - 1].endSec;
  if (!Number.isFinite(totalLength) || !Number.isFinite(durationSec) || durationSec <= 0) {
    return null;
  }

  const maxIdx = waypoints.length - 1;
  const lengths = positionCurve.getLengths(positionCurve.arcLengthDivisions);
  const arcAtU = (u: number): number => {
    const idxF = Math.max(0, Math.min(1, u)) * positionCurve.arcLengthDivisions;
    const i0 = Math.floor(idxF);
    const i1 = Math.min(positionCurve.arcLengthDivisions, i0 + 1);
    return (lengths[i0] + (lengths[i1] - lengths[i0]) * (idxF - i0)) / totalLength;
  };

  // Arc-length parameterized PCHIP across [0 .. durationSec] -> normalized arc length [0 .. 1]
  // Guarantees exact 0.000s chapter-boundary sync with uniform physical cruise speeds inside chapters
  const ts: number[] = [0];
  const ys: number[] = [0];
  for (let i = 1; i < chapters.length; i++) {
    ts.push(chapters[i].startSec);
    ys.push(Math.max(0, Math.min(1, arcAtU(chapters[i].waypointStart / maxIdx))));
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
    if (lo === n - 2) {
      // Exact monotonic quintic landing settle on final chapter (preserves C1 entry, silky deceleration to 0)
      const dy = ys[lo + 1] - ys[lo];
      const m0 = Math.min(h * ms[lo], 2.0 * dy);
      const r = 1 - q;
      const r4 = r * r * r * r;
      const a = m0 - 4 * dy;
      const b = 5 * dy - m0;
      return Math.max(0, Math.min(1, ys[lo + 1] - (a * r4 * r + b * r4)));
    }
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
      const sNorm = evalPchip(clampedU * durationSec);
      const uCurve = positionCurve.getUtoTmapping(sNorm, sNorm * totalLength);
      return sampleCurvesAtParam(positionCurve, targetCurve, uCurve, clampedU);
    },
  };
}
