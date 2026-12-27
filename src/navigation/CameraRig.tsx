import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { useIasosStore } from '../state/useIasosStore.ts';
import { sampleTerrainHeight } from '../world/terrain.ts';

const MIN_CLEARANCE = 2.6; // metres of eye clearance above terrain in non-walk cameras

/**
 * Complementary Overview (orbit) and Harbour View (interpretive boat-level camera).
 * Neither substitutes for Walk mode; returning to Walk restores a validated safe position.
 * Both keep the camera above the terrain surface (never clips under the ground).
 */
export function CameraRig() {
  const cameraMode = useIasosStore((s) => s.cameraMode);
  const reducedMotion = useIasosStore((s) => s.settings.reducedMotion);
  const { camera } = useThree();
  const angleRef = useRef(2.4);
  const heightRef = useRef(5.5);

  const rawCam = new URLSearchParams(window.location.search).get('cam');
  const parsedCam = rawCam ? rawCam.split(',').map(Number) : null;
  const hasCustomCam =
    parsedCam !== null && parsedCam.length === 6 && parsedCam.every((n) => Number.isFinite(n));
  const customTarget: [number, number, number] = hasCustomCam
    ? [parsedCam![3], parsedCam![4], parsedCam![5]]
    : [40, 12, 180];

  // Dev/QA helper: ?cam=x,y,z,tx,ty,tz switches to overview aimed at exact world coordinates
  useEffect(() => {
    if (!hasCustomCam || !parsedCam) return;
    useIasosStore.setState({ started: true, cameraMode: 'overview', showMap: false });
    camera.position.set(parsedCam[0], parsedCam[1], parsedCam[2]);
    camera.lookAt(parsedCam[3], parsedCam[4], parsedCam[5]);
  }, [camera, hasCustomCam]);

  useFrame((_state, delta) => {
    if (cameraMode === 'harbour') {
      if (!reducedMotion) {
        angleRef.current += delta * 0.065;
      }
      // Safe maritime viewing path around the real GLO-30 peninsula & bays
      const a = angleRef.current;
      const cx = 40 + Math.cos(a) * 380;
      const cz = 220 + Math.sin(a) * 480;
      // Rise over headlands/shore instead of passing through them (smoothed)
      const ground = sampleTerrainHeight(cx, cz);
      const targetY = Math.max(5.5, ground + MIN_CLEARANCE + 1.2);
      heightRef.current += (targetY - heightRef.current) * Math.min(1, delta * 3);
      camera.position.set(cx, Math.max(heightRef.current, targetY), cz);
      camera.lookAt(40, 18, 220);
    } else if (cameraMode === 'overview') {
      const minY = sampleTerrainHeight(camera.position.x, camera.position.z) + MIN_CLEARANCE;
      if (camera.position.y < minY) camera.position.y = minY;
    }
  });

  if (cameraMode === 'overview') {
    return (
      <OrbitControls
        makeDefault
        target={customTarget}
        minDistance={8}
        maxDistance={1200}
        maxPolarAngle={Math.PI * 0.49}
        enableDamping
        dampingFactor={0.07}
      />
    );
  }

  return null;
}
