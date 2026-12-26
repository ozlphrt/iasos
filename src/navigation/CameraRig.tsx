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
      // Safe maritime viewing path around the real GLO-30 peninsula & bays
      const a = angleRef.current;
      const cx = 40 + Math.cos(a) * 380;
      const cz = 220 + Math.sin(a) * 480;
      camera.position.set(cx, 5.5, cz);
      camera.lookAt(40, 18, 220);
    }
  });

  if (cameraMode === 'overview') {
    return (
      <OrbitControls
        makeDefault
        target={[40, 12, 180]}
        minDistance={45}
        maxDistance={1200}
        maxPolarAngle={Math.PI * 0.46}
        enableDamping
        dampingFactor={0.07}
      />
    );
  }

  return null;
}
