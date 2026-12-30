import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useIasosStore } from '../state/useIasosStore.ts';

/**
 * Small-feature culling: a classic screen-size cull applied to the hand-modelled monument groups.
 *
 *  - A mesh is hidden once its projected size drops below a few pixels (`dist > VIS_K * radius`).
 *  - A mesh stops casting into the shadow map well beyond viewing range (`dist > SHADOW_K * radius`),
 *    keeping Agora columns, braziers, altars, and market stalls casting consistent shadows while
 *    avoiding tiny distant shadow draws.
 *
 * Scans once on mount and whenever `historicalLayer` / `evidenceOverlay` changes (never periodically
 * mid-flight, eliminating recurring traversal hitches).
 */
const ROOT_PREFIXES = ['civic-core', 'fortifications', 'feature-'];
const VIS_K = 320; // hide when projected diameter < ~4 px at 720p / 60° fov
const SHADOW_K = 260; // keep small monument props casting consistent shadows up to ~260 radii
const HYSTERESIS = 0.9;
const MAX_RADIUS = 7; // large meshes are never worth tracking
const UPDATE_EVERY_N_FRAMES = 5;

interface Entry {
  mesh: THREE.Mesh;
  center: THREE.Vector3;
  radius: number;
  castShadow: boolean;
  hidden: boolean;
}

export function SmallFeatureCuller({ root }: { root: React.RefObject<THREE.Group | null> }) {
  const historicalLayer = useIasosStore((s) => s.historicalLayer);
  const evidenceOverlay = useIasosStore((s) => s.evidenceOverlay);
  const qualityPreset = useIasosStore((s) => s.qualityPreset);
  const entries = useRef<Entry[]>([]);
  const frame = useRef(0);
  const tmp = useMemo(() => new THREE.Vector3(), []);

  useEffect(() => {
    const restoreAll = () => {
      for (const e of entries.current) {
        if (e.hidden) {
          e.mesh.visible = true;
          e.hidden = false;
        }
        e.mesh.castShadow = e.castShadow;
      }
      entries.current = [];
    };

    const scan = () => {
      restoreAll();
      const group = root.current;
      if (!group) return;
      const list: Entry[] = [];
      for (const child of group.children) {
        if (!ROOT_PREFIXES.some((p) => child.name.startsWith(p))) continue;
        child.updateWorldMatrix(true, true);
        child.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh || (m as THREE.InstancedMesh).isInstancedMesh || !m.visible) return;
          if (m.userData.noSmallCull) return;
          const geo = m.geometry;
          if (!geo) return;
          if (!geo.boundingSphere) geo.computeBoundingSphere();
          const bs = geo.boundingSphere;
          if (!bs) return;
          m.updateWorldMatrix(true, false);
          const radius = bs.radius * m.matrixWorld.getMaxScaleOnAxis();
          if (!(radius > 0) || radius > MAX_RADIUS) return;
          list.push({
            mesh: m,
            center: bs.center.clone().applyMatrix4(m.matrixWorld),
            radius,
            castShadow: m.castShadow,
            hidden: false,
          });
        });
      }
      entries.current = list;
    };

    // Defer one frame so newly toggled layer groups finish mounting before scanning
    const raf = requestAnimationFrame(scan);
    return () => {
      cancelAnimationFrame(raf);
      restoreAll();
    };
  }, [root, historicalLayer, evidenceOverlay]);

  useFrame(({ camera }) => {
    frame.current++;
    if (frame.current % UPDATE_EVERY_N_FRAMES !== 0) return;
    const cam = camera.position;
    const visK = qualityPreset === 'high' ? VIS_K : 220;
    for (const e of entries.current) {
      const dist = tmp.copy(e.center).sub(cam).length();
      const visLimit = visK * e.radius;
      if (e.hidden) {
        if (dist < visLimit * HYSTERESIS) {
          e.mesh.visible = true;
          e.hidden = false;
        }
      } else if (dist > visLimit) {
        e.mesh.visible = false;
        e.hidden = true;
      }
      if (e.castShadow) {
        const want = dist < SHADOW_K * e.radius;
        if (e.mesh.castShadow !== want) e.mesh.castShadow = want;
      }
    }
  });

  return null;
}
