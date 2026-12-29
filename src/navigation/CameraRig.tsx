import { useMemo, useRef } from 'react';
import { CatmullRomCurve3, Vector3 } from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useIasosStore } from '../state/useIasosStore.ts';
import { sampleTerrainHeight } from '../world/terrain.ts';
import { RAD2DEG, normalizeHeadingDeg } from '../world/coordinates.ts';
import type { CameraClearance } from './cameraClearance.ts';

/**
 * Verified deep-water approach starting outside the peninsula to the west, threading the
 * 54 m Western Harbour entrance between the twin molehead towers (x ≈ 3, z ≈ 580), gliding
 * inside the sheltered bay clear of moored ships, and easing gently to a dock beside the
 * Western Harbour port quay & landing steps.
 */
export const BOAT_DOCK_POINTS: ReadonlyArray<[number, number]> = [
  [-150, 745],  // Outside the peninsula to the west-southwest
  [-95, 710],   // Sweeping outside the Western Mole
  [-32, 665],   // Lining up with the twin molehead towers
  [3, 615],     // Approaching the 54 m harbour gate
  [3, 575],     // Passing cleanly between the twin molehead gates
  [-16, 505],   // Entering the sheltered Western Harbour bay
  [-52, 425],   // Cruising along the walled peninsula flank
  [-82, 335],   // Passing moored merchantmen to port
  [-88, 240],   // Approaching the harbourfront quarter
  [-88, 162],   // Aligning parallel to the stone port quay
  [-84.5, 114], // Gently docked beside the Western Harbour port quay & landing steps
];

export const BOAT_VOYAGE_SECONDS = 105;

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
 * Boat mode: begins outside the peninsula to the west, glides slowly through the twin
 * Western Harbour molehead gates, and eases smoothly to a dock at the port quay.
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

    // Smoothly transition scenic framing: harbour gate -> port quay -> docked Acropolis panorama
    if (u < 0.30) {
      scratchLook.copy(scratchAhead).lerp(GATE_FOCUS, 0.48);
    } else if (u < 0.80) {
      const k = (u - 0.30) / 0.50;
      scratchLook.copy(scratchAhead).lerp(QUAY_FOCUS, 0.32 + 0.25 * k);
    } else {
      const k = (u - 0.80) / 0.20;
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
