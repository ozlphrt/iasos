import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

/**
 * Distance-LOD instancing: every item is rendered with the full-detail "near" geometry inside
 * `nearDist`, with the cheap "far" geometry out to `farDist`, and culled beyond. Instance matrices are
 * rewritten only when the camera has moved (> 3 m) or the inputs change, with hysteresis to avoid popping.
 */

export interface LodPart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  castShadow?: boolean;
  receiveShadow?: boolean;
  /** Receives per-item colour (instanceColor) when true. */
  tinted?: boolean;
}

export interface LodVariant {
  near: LodPart[];
  far: LodPart[];
}

export interface LodItem {
  x: number;
  y: number;
  z: number;
  yaw: number;
  sx: number;
  sy: number;
  sz: number;
  variant: number;
  color?: [number, number, number];
}

interface Props {
  name: string;
  items: LodItem[];
  variants: LodVariant[];
  nearDist: number;
  farDist: number;
}

export interface LodStats {
  near: number;
  far: number;
  culled: number;
}

export const lodStats: Record<string, LodStats> = {};

export function LodInstances({ name, items, variants, nearDist, farDist }: Props) {
  const counts = useMemo(() => variants.map((_, v) => items.filter((i) => i.variant === v).length), [items, variants]);
  const nearRefs = useRef<Array<Array<THREE.InstancedMesh | null>>>([]);
  const farRefs = useRef<Array<Array<THREE.InstancedMesh | null>>>([]);
  const lastCam = useRef(new THREE.Vector3(Infinity, Infinity, Infinity));
  const dirty = useRef(true);
  const lodState = useRef<Uint8Array>(new Uint8Array(0));
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const tmpColor = useMemo(() => new THREE.Color(), []);

  useEffect(() => {
    dirty.current = true;
    lodState.current = new Uint8Array(items.length).fill(255);
    // allocate instanceColor on tinted parts so the shader variant never changes at runtime
    variants.forEach((v, vi) => {
      v.near.forEach((p, pi) => {
        if (p.tinted) nearRefs.current[vi]?.[pi]?.setColorAt(0, tmpColor.setRGB(1, 1, 1));
      });
      v.far.forEach((p, pi) => {
        if (p.tinted) farRefs.current[vi]?.[pi]?.setColorAt(0, tmpColor.setRGB(1, 1, 1));
      });
    });
  }, [items, variants, nearDist, farDist, tmpColor]);

  useFrame(({ camera }) => {
    const moved = camera.position.distanceToSquared(lastCam.current);
    if (!dirty.current && moved < 9) return;
    lastCam.current.copy(camera.position);
    dirty.current = false;
    const cx = camera.position.x;
    const cy = camera.position.y;
    const cz = camera.position.z;
    const ndSq = nearDist * nearDist;
    const ndHystSq = nearDist * 1.08 * (nearDist * 1.08);
    const fdSq = farDist * 1.04 * (farDist * 1.04);
    const fdHystSq = farDist * 0.94 * (farDist * 0.94);
    const fadeStart = farDist < 1e6 ? farDist * 0.8 : Infinity;
    const fadeSpan = Math.max(1e-3, farDist - fadeStart);
    const nearCount = new Array<number>(variants.length).fill(0);
    const farCount = new Array<number>(variants.length).fill(0);
    const state = lodState.current;
    let culled = 0;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const dx = it.x - cx;
      const dy = it.y - cy;
      const dz = it.z - cz;
      const dSq = dx * dx + dy * dy + dz * dz;
      const prev = state[i];
      const ndLimSq = prev === 0 ? ndHystSq : ndSq;
      const fdLimSq = prev === 2 ? fdHystSq : fdSq;
      const lod = dSq < ndLimSq ? 0 : dSq < fdLimSq ? 1 : 2;
      state[i] = lod;
      if (lod === 2) {
        culled++;
        continue;
      }
      const v = it.variant;
      const idx = lod === 0 ? nearCount[v]++ : farCount[v]++;
      let scaleMul = 1;
      if (lod === 1 && fadeStart < Infinity) {
        const d = Math.sqrt(dSq);
        if (d > fadeStart) {
          const t = Math.max(0, Math.min(1, 1 - (d - fadeStart) / fadeSpan));
          scaleMul = t * t * (3 - 2 * t);
        }
      }
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(0, it.yaw, 0);
      dummy.scale.set(it.sx * scaleMul, it.sy * scaleMul, it.sz * scaleMul);
      dummy.updateMatrix();
      const meshes = (lod === 0 ? nearRefs.current[v] : farRefs.current[v]) ?? [];
      const parts = lod === 0 ? variants[v].near : variants[v].far;
      for (let p = 0; p < meshes.length; p++) {
        const m = meshes[p];
        if (!m) continue;
        m.setMatrixAt(idx, dummy.matrix);
        if (parts[p].tinted && it.color) m.setColorAt(idx, tmpColor.setRGB(it.color[0], it.color[1], it.color[2]));
      }
    }
    let nTot = 0;
    let fTot = 0;
    for (let v = 0; v < variants.length; v++) {
      (nearRefs.current[v] ?? []).forEach((m) => {
        if (!m) return;
        m.count = nearCount[v];
        m.visible = nearCount[v] > 0;
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      });
      (farRefs.current[v] ?? []).forEach((m) => {
        if (!m) return;
        m.count = farCount[v];
        m.visible = farCount[v] > 0;
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      });
      nTot += nearCount[v];
      fTot += farCount[v];
    }
    lodStats[name] = { near: nTot, far: fTot, culled };
  });

  return (
    <group name={name}>
      {variants.map((v, vi) =>
        counts[vi] === 0 ? null : (
          <group key={`v${vi}`}>
            {v.near.map((p, pi) => (
              <instancedMesh
                key={`n${pi}`}
                ref={(m) => {
                  (nearRefs.current[vi] ??= [])[pi] = m;
                }}
                args={[p.geometry, p.material, counts[vi]]}
                frustumCulled={false}
                visible={false}
                castShadow={p.castShadow ?? true}
                receiveShadow={p.receiveShadow ?? true}
              />
            ))}
            {v.far.map((p, pi) => (
              <instancedMesh
                key={`f${pi}`}
                ref={(m) => {
                  (farRefs.current[vi] ??= [])[pi] = m;
                }}
                args={[p.geometry, p.material, counts[vi]]}
                frustumCulled={false}
                visible={false}
                castShadow={p.castShadow ?? true}
                receiveShadow={p.receiveShadow ?? true}
              />
            ))}
          </group>
        )
      )}
    </group>
  );
}
