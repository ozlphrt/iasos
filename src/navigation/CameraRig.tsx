import { useMemo, useRef } from 'react';
import { CatmullRomCurve3, Vector3 } from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useIasosStore } from '../state/useIasosStore.ts';
import { sampleTerrainHeight } from '../world/terrain.ts';
import { RAD2DEG, normalizeHeadingDeg } from '../world/coordinates.ts';
import type { CameraClearance } from './cameraClearance.ts';

// Verified deep-water loop (elev < -1.9 m) threading the 54 m Western Harbour entrance between
// the twin molehead towers, cruising the bay clear of moored ships, sweeping wide around the
// southern headland, gliding past the Eastern Harbour walls & Theatre, and returning around the gulf.
const BOAT_LOOP_POINTS: ReadonlyArray<[number, number]> = [
  [-2, 655],
  [3, 580],
  [-68, 460],
  [-90, 355],
  [-88, 250],
  [-125, 225],
  [-135, 360],
  [-75, 485],
  [3, 580],
  [35, 700],
  [230, 725],
  [435, 630],
  [475, 410],
  [470, 175],
  [505, 70],
  [535, 265],
  [510, 535],
  [355, 745],
  [120, 750],
];

const BOAT_LAP_SECONDS = 115;
const PENINSULA_FOCUS = new Vector3(135, 20, 260);

/**
 * Boat mode: simple continuous scenic auto-loop around the Iasos peninsula over verified open water.
 * Walk and Drone modes are handled directly by `PlayerController`.
 */
export function CameraRig({ clearance }: { clearance: CameraClearance }) {
  const cameraMode = useIasosStore((s) => s.cameraMode);
  const reducedMotion = useIasosStore((s) => s.settings.reducedMotion);
  const { camera } = useThree();
  const progressRef = useRef(0);
  const waveTimeRef = useRef(0);
  const lastSyncRef = useRef(0);
  const lastBoat = useRef<Vector3 | null>(null);

  const curve = useMemo(
    () =>
      new CatmullRomCurve3(
        BOAT_LOOP_POINTS.map(([x, z]) => new Vector3(x, 4.6, z)),
        true,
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
      return;
    }

    const delta = Math.min(rawDelta, 0.1);
    if (!reducedMotion) {
      progressRef.current = (progressRef.current + delta / BOAT_LAP_SECONDS) % 1;
      waveTimeRef.current += delta;
    }

    curve.getPointAt(progressRef.current, scratchPos);
    curve.getPointAt((progressRef.current + 0.035) % 1, scratchAhead);

    const ground = sampleTerrainHeight(scratchPos.x, scratchPos.z);
    const bob = reducedMotion ? 0 : Math.sin(waveTimeRef.current * 1.15) * 0.16;
    scratchPos.y = Math.max(4.6 + bob, Math.max(0, ground) + 2.8);

    clearance.constrain(scratchPos, lastBoat.current);
    camera.position.copy(scratchPos);
    (lastBoat.current ??= new Vector3()).copy(scratchPos);

    // Blend scenic focus toward the peninsula with forward course direction
    scratchLook.copy(PENINSULA_FOCUS).lerp(scratchAhead, 0.38);
    scratchLook.y = Math.max(6, scratchLook.y);
    camera.lookAt(scratchLook);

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
