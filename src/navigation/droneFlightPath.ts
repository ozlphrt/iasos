import { CatmullRomCurve3, Euler, Vector3 } from 'three';
import { DEG2RAD, RAD2DEG, normalizeHeadingDeg } from '../world/coordinates.ts';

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

/** Curated 13-landmark aerial tour visiting every key monument across ancient Iasos. */
export const IASOS_GRAND_TOUR_FLIGHT: DroneFlightWaypoint[] = [
  createTargetedWaypoint(1, 'Mausoleum & Isthmus', { x: -72, y: 26, z: -210 }, { x: -112, y: 8, z: -261 }),
  createTargetedWaypoint(2, 'North Propylon', { x: 106, y: 20, z: -104 }, { x: 56, y: 8, z: -58 }),
  createTargetedWaypoint(3, 'Roman Agora & Naiskos', { x: 58, y: 17, z: -42 }, { x: 28, y: 7, z: -14 }),
  createTargetedWaypoint(4, 'Agora South Stoa', { x: 30, y: 15, z: 16 }, { x: 6, y: 8, z: 34 }),
  createTargetedWaypoint(5, 'Bouleuterion', { x: -18, y: 22, z: 28 }, { x: -5, y: 8, z: 37 }),
  createTargetedWaypoint(6, 'South Agora & Temple', { x: -8, y: 24, z: 78 }, { x: 10, y: 9, z: 66 }),
  createTargetedWaypoint(7, 'Eastern Harbour', { x: 432, y: 30, z: 48 }, { x: 356, y: 6, z: 26 }),
  createTargetedWaypoint(8, 'East Gate & Zeus', { x: 316, y: 22, z: 36 }, { x: 280, y: 10, z: 20 }),
  createTargetedWaypoint(9, 'Theatre', { x: 252, y: 54, z: 104 }, { x: 201, y: 32, z: 150 }),
  createTargetedWaypoint(10, 'Acropolis & Houses', { x: 246, y: 74, z: 272 }, { x: 158, y: 46, z: 286 }),
  createTargetedWaypoint(11, 'House of the Mosaics', { x: 244, y: 44, z: 514 }, { x: 207, y: 25, z: 518 }),
  createTargetedWaypoint(12, 'Demeter & South Cape', { x: 192, y: 38, z: 622 }, { x: 165, y: 16, z: 576 }),
  createTargetedWaypoint(13, 'Western Harbour Gate', { x: 8, y: 36, z: 658 }, { x: 4, y: 8, z: 578 }),
];

/**
 * C1 smooth cruise timing: gentle cosine ease-in over the first 12%, steady cruise
 * across the middle, and gentle cosine ease-out over the final 12%.
 */
function easeCruise(u: number): number {
  const t = Math.max(0, Math.min(1, u));
  const ramp = 0.12;
  const vMax = 1 / (1 - ramp);
  if (t < ramp) {
    const p = t / ramp;
    return vMax * ramp * 0.5 * (p - Math.sin(Math.PI * p) / Math.PI);
  }
  if (t > 1 - ramp) {
    const rem = (1 - t) / ramp;
    return 1 - vMax * ramp * 0.5 * (rem - Math.sin(Math.PI * rem) / Math.PI);
  }
  return vMax * (t - ramp * 0.5);
}

/**
 * Builds an arc-length parameterized smooth centripetal Catmull-Rom flight path
 * interpolating both camera position and look-at target across recorded waypoints.
 */
export function buildSmoothDroneFlight(
  waypoints: DroneFlightWaypoint[],
  speedMps?: number
): SmoothDroneFlight | null {
  if (waypoints.length < 2) return null;
  const effSpeed = speedMps ?? (waypoints.length >= 6 ? 18 : 22);
  const posPts = waypoints.map((w) => new Vector3(w.position.x, w.position.y, w.position.z));
  const tgtPts = waypoints.map((w) => new Vector3(w.target.x, w.target.y, w.target.z));

  const positionCurve = new CatmullRomCurve3(posPts, false, 'centripetal');
  const targetCurve = new CatmullRomCurve3(tgtPts, false, 'centripetal');
  const totalLength = positionCurve.getLength();
  if (!Number.isFinite(totalLength) || totalLength < 0.05) return null;

  const durationSec = Math.max(3.5, totalLength / Math.max(1, effSpeed));

  return {
    positionCurve,
    targetCurve,
    totalLength,
    durationSec,
    sample(u: number): DroneFlightSample {
      const s = easeCruise(u);
      const p = positionCurve.getPointAt(s);
      const t = targetCurve.getPointAt(s);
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
    },
  };
}
