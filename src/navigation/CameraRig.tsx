import { useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { useIasosStore } from '../state/useIasosStore.ts';

/**
 * Complementary Overview (orbit) and Harbour View (interpretive boat-level camera).
 * Neither substitutes for Walk mode; returning to Walk restores a validated safe position.
 */
export function CameraRig() {
  const cameraMode = useIasosStore((s) => s.cameraMode);
  const reducedMotion = useIasosStore((s) => s.settings.reducedMotion);
  const { camera } = useThree();
  const angleRef = useRef(2.4);

  useFrame((_state, delta) => {
    if (cameraMode === 'harbour') {
      if (!reducedMotion) {
        angleRef.current += delta * 0.065;
      }
      // Safe maritime viewing path outside the western & southern bays
      const a = angleRef.current;
      const cx = 8 + Math.cos(a) * 145;
      const cz = 95 + Math.sin(a) * 155;
      camera.position.set(cx, 3.4, cz);
      camera.lookAt(8, 12, 48);
    }
  });

  if (cameraMode === 'overview') {
    return (
      <OrbitControls
        makeDefault
        target={[6, 8, 52]}
        minDistance={35}
        maxDistance={420}
        maxPolarAngle={Math.PI * 0.46}
        enableDamping
        dampingFactor={0.07}
      />
    );
  }

  return null;
}
