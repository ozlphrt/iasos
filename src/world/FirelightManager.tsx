import { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useIasosStore, type LightingPreset, type QualityPreset } from '../state/useIasosStore.ts';
import { getLightingPresetConfig } from './sunDirection.ts';
import {
  ALL_WORLD_BRAZIERS,
  computeBrazierFlicker,
  type WorldBrazierSpec,
} from './brazierRegistry.ts';
import { giBrazierStrength, giBrazierWorldPos } from './proceduralMaterials.ts';

interface FirelightManagerProps {
  lightingPreset: LightingPreset;
  qualityPreset: QualityPreset;
  isRoman: boolean;
  isStrict: boolean;
  extraEmitters?: ReadonlyArray<WorldBrazierSpec>;
}

const POOL_COLORS = ['#ff9638', '#ff8e30', '#ff892b'] as const;

/**
 * Centralized firelight coordinator for all 13 Roman braziers:
 *   1. Feeds the 4 nearest active braziers into `giBrazierWorldPos` (Vector4: xyz = flame, w = power*flicker)
 *      for zero-compile, bowl-shadowed, normal-wrapped diffuse + Blinn-Phong specular firelight across
 *      walls, columns, ceilings, bronze rims & floors on ALL quality tiers (0 NUM_POINT_LIGHTS cost!).
 *   2. On `high` ONLY, mounts a fixed 3-slot pool of dynamic PointLights (slot 0 casts 256px soft
 *      shadows when within 14 m). Balanced/Low keep ZERO mounted `<pointLight>`s so Three.js keeps
 *      `NUM_POINT_LIGHTS === 0` across all 86 PBR shaders for locked 60 FPS on integrated GPUs.
 */
export function FirelightManager({
  lightingPreset,
  qualityPreset,
  isRoman,
  isStrict,
  extraEmitters,
}: FirelightManagerProps) {
  const reducedMotion = useIasosStore((s) => s.settings.reducedMotion);
  const presetCfg = getLightingPresetConfig(lightingPreset);
  const fireScale = presetCfg.fireScale;

  const lightRefs = useRef<Array<THREE.PointLight | null>>([null, null, null]);
  const simTimeRef = useRef(0);
  const sortedIdxRef = useRef<Array<{ spec: WorldBrazierSpec; dSq: number; dist: number }>>([]);
  const isHigh = qualityPreset === 'high';

  useEffect(() => {
    const l0 = lightRefs.current[0];
    if (l0 && l0.shadow && l0.shadow.mapSize.x !== 256) {
      l0.shadow.mapSize.set(256, 256);
    }
  }, [isHigh]);

  useFrame(({ camera }, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    if (!reducedMotion) simTimeRef.current += dt;
    const t = simTimeRef.current;

    if (!isRoman) {
      giBrazierStrength.value = 0.0;
      for (let i = 0; i < 4; i++) {
        giBrazierWorldPos.value[i].set(0, -100, 0, 0);
      }
      if (isHigh) {
        for (let s = 0; s < 3; s++) {
          const l = lightRefs.current[s];
          if (l) l.intensity = 0;
        }
      }
      return;
    }

    const cx = camera.position.x;
    const cy = camera.position.y;
    const cz = camera.position.z;

    const list = sortedIdxRef.current;
    list.length = 0;
    for (let i = 0; i < ALL_WORLD_BRAZIERS.length; i++) {
      const spec = ALL_WORLD_BRAZIERS[i];
      if (isStrict && spec.isConjectural) continue;
      const dx = spec.x - cx;
      const dy = spec.flameY - cy;
      const dz = spec.z - cz;
      const dSq = dx * dx + dy * dy + dz * dz;
      list.push({ spec, dSq, dist: Math.sqrt(dSq) });
    }
    if (extraEmitters) {
      for (let i = 0; i < extraEmitters.length; i++) {
        const spec = extraEmitters[i];
        if (isStrict && spec.isConjectural) continue;
        const dx = spec.x - cx;
        const dy = spec.flameY - cy;
        const dz = spec.z - cz;
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq > 95 * 95) continue;
        list.push({ spec, dSq, dist: Math.sqrt(dSq) });
      }
    }
    list.sort((a, b) => a.dSq - b.dSq);

    // 1. Feed top 4 nearest active braziers into global architectural firelight shader
    giBrazierStrength.value = fireScale;
    for (let i = 0; i < 4; i++) {
      const slot = giBrazierWorldPos.value[i];
      const entry = list[i];
      if (!entry || entry.dist > 95) {
        slot.set(0, -100, 0, 0);
        continue;
      }
      const { spec, dist } = entry;
      const distFade =
        dist <= 65
          ? 1.0
          : (() => {
              const u = Math.max(0, Math.min(1, (dist - 65) / 30));
              return 1.0 - u * u * (3 - 2 * u);
            })();
      const fl = computeBrazierFlicker(t, spec.phase, reducedMotion);
      slot.set(
        spec.x + fl.swayX,
        spec.flameY,
        spec.z + fl.swayZ,
        spec.weight * fl.intensity * distFade
      );
    }

    // 2. High-only fixed 3-slot dynamic PointLight pool (slot 0 shadow-casting within 14 m)
    if (!isHigh) return;
    const maxPoolDist = 36;
    const innerPoolDist = 26;
    for (let s = 0; s < 3; s++) {
      const light = lightRefs.current[s];
      if (!light) continue;
      const entry = list[s];
      if (!entry || entry.dist > maxPoolDist) {
        light.intensity = 0;
        light.position.set(0, -120, 0);
        continue;
      }
      const { spec, dist } = entry;
      const fade =
        dist <= innerPoolDist
          ? 1.0
          : (() => {
              const u = Math.max(0, Math.min(1, (dist - innerPoolDist) / (maxPoolDist - innerPoolDist)));
              return 1.0 - u * u * (3 - 2 * u);
            })();
      const fl = computeBrazierFlicker(t, spec.phase, reducedMotion);
      light.position.set(spec.x + fl.swayX * 1.4, spec.flameY + 0.16, spec.z + fl.swayZ * 1.4);
      light.distance = spec.radius * 1.15;
      light.intensity = 4.2 * spec.weight * fireScale * fl.intensity * fade;
      if (s === 0) {
        light.castShadow = dist < 14;
      }
    }
  });

  if (!isHigh) return null;

  return (
    <group name="firelight-pool-manager">
      <pointLight
        ref={(el) => {
          lightRefs.current[0] = el;
        }}
        position={[0, -120, 0]}
        color={POOL_COLORS[0]}
        intensity={0}
        distance={13}
        decay={2}
        castShadow
        shadow-mapSize-width={256}
        shadow-mapSize-height={256}
        shadow-bias={-0.002}
        shadow-normalBias={0.04}
      />
      <pointLight
        ref={(el) => {
          lightRefs.current[1] = el;
        }}
        position={[0, -120, 0]}
        color={POOL_COLORS[1]}
        intensity={0}
        distance={12}
        decay={2}
      />
      <pointLight
        ref={(el) => {
          lightRefs.current[2] = el;
        }}
        position={[0, -120, 0]}
        color={POOL_COLORS[2]}
        intensity={0}
        distance={12}
        decay={2}
      />
    </group>
  );
}
