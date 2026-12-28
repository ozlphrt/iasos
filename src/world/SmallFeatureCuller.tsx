import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

/**
 * Small-feature culling: a classic screen-size cull applied to the hand-modelled monument groups.
 *
 *  - A mesh is hidden once its projected size drops below a few pixels (`dist > VIS_K * radius`).
 *  - A mesh stops casting into the shadow map well before that (`dist > SHADOW_K * radius`), which
 *    removes hundreds of tiny draws from the shadow pass without visibly changing shadows.
 *
 * Instanced meshes, vegetation, terrain, water and sky are never touched (they have their own
 * culling). Only meshes that this component itself hid are ever un-hidden, so it never fights other
 * systems that toggle `visible` (e.g. wall LOD, tile culling). Measured geometry and colliders are
 * unaffected: this changes rendering only.
 */
const ROOT_PREFIXES = ['civic-core', 'fortifications', 'feature-'];
const VIS_K = 320; // hide when projected diameter < ~4 px at 720p / 60° fov
const SHADOW_K = 110; // stop casting shadows beyond ~110 radii
const HYSTERESIS = 0.9;
const MAX_RADIUS = 7; // large meshes are never worth tracking
const RESCAN_SECONDS = 4;
const UPDATE_EVERY_N_FRAMES = 5;

interface Entry {
  mesh: THREE.Mesh;
  center: THREE.Vector3;
  radius: number;
  castShadow: boolean;
  hidden: boolean;
}

export function SmallFeatureCuller({ root }: { root: React.RefObject<THREE.Group | null> }) {
  const entries = useRef<Entry[]>([]);
  const lastScan = useRef(-100);
  const frame = useRef(0);
  const tmp = useMemo(() => new THREE.Vector3(), []);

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

  useFrame(({ camera, clock }) => {
    const t = clock.elapsedTime;
    if (t - lastScan.current > RESCAN_SECONDS) {
      scan();
      lastScan.current = t;
    } else {
      frame.current++;
      if (frame.current % UPDATE_EVERY_N_FRAMES !== 0) return;
    }
    const cam = camera.position;
    for (const e of entries.current) {
      const dist = tmp.copy(e.center).sub(cam).length();
      const visLimit = VIS_K * e.radius;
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
