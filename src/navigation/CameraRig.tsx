import { useMemo, useRef } from 'react';
import { CatmullRomCurve3, Vector3 } from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useIasosStore } from '../state/useIasosStore.ts';
import { sampleTerrainHeight } from '../world/terrain.ts';
import { RAD2DEG, normalizeHeadingDeg } from '../world/coordinates.ts';
import type { CameraClearance } from './cameraClearance.ts';

/**
 * Verified deep-water voyage casting off from the Eastern Harbour quay, sweeping south
 * around the eastern bay and southern cape clear of moored vessels, threading the 54 m
 * Western Harbour entrance between the twin molehead towers (x ≈ 3, z ≈ 580), and
 * easing gently to a dock beside the Western Harbour port quay & landing steps.
 */
export const BOAT_DOCK_POINTS: ReadonlyArray<[number, number]> = [
  [408, 12],    // Casting off right beside the Eastern Harbour quay (x ≈ 385..392, z ≈ 25)
  [454, 48],    // Clearing moored Eastern Harbour merchantman to starboard
  [468, 125],   // Heading south into the open Eastern Bay
  [478, 220],   // Cruising along the eastern peninsula flank below the Theatre & Acropolis
  [480, 340],   // Sweeping past the eastern rocky headland
  [455, 480],   // Rounding the southeastern cliffs
  [385, 600],   // Approaching the southern cape beneath House of the Mosaics
  [255, 695],   // Rounding the southern cape (Sanctuary of Demeter & Kore)
  [120, 710],   // Sweeping west across the southern bay
  [28, 650],    // Lining up with the 54 m Western Harbour entrance
  [3, 610],     // Approaching the twin molehead towers
  [3, 575],     // Passing cleanly between the twin molehead gates
  [-16, 505],   // Entering the sheltered Western Harbour bay
  [-52, 425],   // Cruising along the walled western peninsula flank
  [-82, 335],   // Passing moored merchantmen to port
  [-88, 240],   // Approaching the harbourfront quarter
  [-88, 162],   // Aligning parallel to the stone port quay
  [-84.5, 114], // Gently docked beside the Western Harbour port quay & landing steps
];

export const BOAT_VOYAGE_SECONDS = 165;

const EAST_FLANK_FOCUS = new Vector3(245, 22, 180);
const SOUTH_CAPE_FOCUS = new Vector3(175, 18, 540);
const GATE_FOCUS = new Vector3(3, 8, 580);
const QUAY_FOCUS = new Vector3(-71, 6, 112);
const DOCK_PAN_FOCUS = new Vector3(-50, 7, 116);

/**
 * Smooth departure ease-in (first 6%) and gentle docking deceleration (last 18%),
 * clamping strictly to 1.0 when moored at the port.
 */
function smoothDockProgress(raw: number): number {
  const t = Math.max(0, Math.min(1, raw));
  const easeInEnd = 0.06;
  const easeOutStart = 0.82;
  // Normalize area under smooth velocity profile so integral over [0, 1] equals 1
  const area = easeInEnd * 0.5 + (easeOutStart - easeInEnd) + (1 - easeOutStart) * 0.5;
  let dist = 0;
  if (t <= easeInEnd) {
    const s = t / easeInEnd;
    dist = 0.5 * easeInEnd * s * s;
  } else if (t <= easeOutStart) {
    dist = 0.5 * easeInEnd + (t - easeInEnd);
  } else {
    const s = (t - easeOutStart) / (1 - easeOutStart);
    dist = 0.5 * easeInEnd + (easeOutStart - easeInEnd) + (1 - easeOutStart) * (s - 0.5 * s * s);
  }
  return Math.max(0, Math.min(1, dist / area));
}

/**
 * Boat mode: casts off from the Eastern Harbour, sails around the eastern bay and
 * southern cape, threads the twin Western Harbour molehead gates, and docks gently
 * at the Western Harbour port quay.
 */
export function CameraRig({ clearance }: { clearance: CameraClearance }) {
  const cameraMode = useIasosStore((s) => s.cameraMode);
  const reducedMotion = useIasosStore((s) => s.settings.reducedMotion);
  const { camera } = useThree();
  const progressRef = useRef(0);
  const waveTimeRef = useRef(0);
  const lastSyncRef = useRef(0);
  const lastBoat = useRef<Vector3 | null>(null);
  const wasBoatRef = useRef(false);
  const smoothLookRef = useRef<Vector3 | null>(null);

  const curve = useMemo(
    () =>
      new CatmullRomCurve3(
        BOAT_DOCK_POINTS.map(([x, z]) => new Vector3(x, 4.6, z)),
        false,
        'centripetal'
      ),
    []
  );
  const scratchPos = useMemo(() => new Vector3(), []);
  const scratchAhead = useMemo(() => new Vector3(), []);
  const scratchLook = useMemo(() => new Vector3(), []);
  const scratchFocus = useMemo(() => new Vector3(), []);
  const scratchDir = useMemo(() => new Vector3(), []);

  useFrame((_state, rawDelta) => {
    if (cameraMode !== 'boat') {
      lastBoat.current = null;
      wasBoatRef.current = false;
      smoothLookRef.current = null;
      return;
    }

    if (!wasBoatRef.current) {
      wasBoatRef.current = true;
      progressRef.current = 0;
      smoothLookRef.current = null;
    }

    const delta = Math.min(rawDelta, 0.1);
    if (!reducedMotion) {
      progressRef.current = Math.min(1, progressRef.current + delta / BOAT_VOYAGE_SECONDS);
      waveTimeRef.current += delta;
    }

    const u = smoothDockProgress(progressRef.current);
    const docked = progressRef.current >= 1;

    curve.getPointAt(u, scratchPos);
    curve.getPointAt(Math.min(1, u + 0.055), scratchAhead);

    const ground = sampleTerrainHeight(scratchPos.x, scratchPos.z);
    const bobAmp = docked ? 0.08 : 0.15;
    const bob = reducedMotion ? 0 : Math.sin(waveTimeRef.current * (docked ? 0.9 : 1.15)) * bobAmp;
    scratchPos.y = Math.max(4.6 + bob, Math.max(0, ground) + 2.8);

    clearance.constrain(scratchPos, lastBoat.current);
    camera.position.copy(scratchPos);
    (lastBoat.current ??= new Vector3()).copy(scratchPos);

    // Smoothly transition scenic framing: eastern flank -> southern cape -> harbour gate -> port quay -> Acropolis
    if (u < 0.28) {
      scratchLook.copy(scratchAhead).lerp(EAST_FLANK_FOCUS, 0.30);
    } else if (u < 0.56) {
      const k = (u - 0.28) / 0.28;
      scratchFocus.copy(EAST_FLANK_FOCUS).lerp(SOUTH_CAPE_FOCUS, k);
      scratchLook.copy(scratchAhead).lerp(scratchFocus, 0.28);
    } else if (u < 0.72) {
      scratchLook.copy(scratchAhead).lerp(GATE_FOCUS, 0.48);
    } else if (u < 0.90) {
      const k = (u - 0.72) / 0.18;
      scratchLook.copy(scratchAhead).lerp(QUAY_FOCUS, 0.32 + 0.25 * k);
    } else {
      const k = (u - 0.90) / 0.10;
      scratchLook.copy(QUAY_FOCUS).lerp(DOCK_PAN_FOCUS, k);
    }
    scratchLook.y = Math.max(5.2, scratchLook.y);

    if (!smoothLookRef.current) {
      smoothLookRef.current = scratchLook.clone();
    } else {
      const alpha = reducedMotion ? 1 : 1 - Math.exp(-3.5 * delta);
      smoothLookRef.current.lerp(scratchLook, alpha);
    }
    camera.lookAt(smoothLookRef.current);
    camera.updateMatrixWorld();

    lastSyncRef.current += rawDelta;
    if (lastSyncRef.current >= 0.1) {
      lastSyncRef.current = 0;
      camera.getWorldDirection(scratchDir);
      const yawDeg = normalizeHeadingDeg(Math.atan2(scratchDir.x, -scratchDir.z) * RAD2DEG);
      const pitchDeg = Math.asin(Math.max(-1, Math.min(1, scratchDir.y))) * RAD2DEG;
      useIasosStore.getState().updatePlayerPose({
        x: scratchPos.x,
        y: scratchPos.y,
        z: scratchPos.z,
        yawDeg,
        pitchDeg,
      });
    }
  });

  return null;
}
