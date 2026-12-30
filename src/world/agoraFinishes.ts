import type * as THREE from 'three';
import type { MaterialKit } from './proceduralMaterials.ts';

export const agoraGroups = {
  walls: 'Walls & stone trim',
  paving: 'Paving & courtyard tiles',
  columns: 'Columns & capitals',
  roof: 'Terracotta roof tiles',
};
export type AgoraGroup = keyof typeof agoraGroups;
export const agoraControls = {
  brightness: ['Brightness', 0.45, 4.2],
  weathering: ['Weathering', 0, 4.8],
  fractures: ['Crack visibility', 0, 6],
  size: ['Block size', 0.55, 5.4],
} as const;
export type Finish = Record<keyof typeof agoraControls, number>;
export type AgoraFinishes = Record<AgoraGroup, Finish>;
export const groupKeys = Object.keys(agoraGroups) as AgoraGroup[];
export const finishKeys = Object.keys(agoraControls) as (keyof Finish)[];

export const DEFAULT_AGORA_FINISHES: AgoraFinishes = {
  walls: { brightness: 0.98, weathering: 2.2, fractures: 2.75, size: 1.45 },
  paving: { brightness: 1, weathering: 1, fractures: 1, size: 1 },
  columns: { brightness: 1, weathering: 1, fractures: 1, size: 1 },
  roof: { brightness: 1, weathering: 1, fractures: 1, size: 1 },
};

export function normalizeAgora(input?: AgoraFinishes): AgoraFinishes {
  return Object.fromEntries(groupKeys.map(group => {
    const finish = { ...DEFAULT_AGORA_FINISHES[group] };
    for (const key of finishKeys) {
      const value = input?.[group]?.[key];
      const [, min, max] = agoraControls[key];
      if (typeof value === 'number' && Number.isFinite(value)) finish[key] = Math.max(min, Math.min(max, value));
    }
    return [group, finish];
  })) as AgoraFinishes;
}

// Reuse the shared textures and compiled programs. Only the material uniforms are local.
export function createAgoraFinishes(kit: MaterialKit) {
  const copies = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  const updates: ((values: AgoraFinishes) => void)[] = [];
  function local(base: THREE.MeshStandardMaterial, group: AgoraGroup) {
    const copy = base.clone();
    const wear = { value: 1 }, cracks = { value: 1 }, scale = { value: 1 };
    copy.customProgramCacheKey = base.customProgramCacheKey;
    copy.onBeforeCompile = (shader, renderer) => {
      base.onBeforeCompile(shader, renderer);
      shader.uniforms.uWeathering = wear;
      shader.uniforms.uCrackStrength = cracks;
      const shared = shader.uniforms.uPatternScale;
      shader.uniforms.uPatternScale = { get value() { return shared.value / scale.value; } };
    };
    updates.push(values => {
      const v = values[group];
      copy.color.copy(base.color).multiplyScalar(v.brightness);
      wear.value = v.weathering;
      cracks.value = v.fractures;
      scale.value = v.size;
    });
    return copy;
  }
  for (const base of [kit.limestoneWall, kit.limestoneWallShaded, kit.limestoneDark, kit.limestoneTrim]) copies.set(base, local(base,'walls'));
  for (const base of [kit.agoraMarblePaving, kit.opusSectileVestibule]) copies.set(base, local(base,'paving'));
  for (const base of [kit.agoraMarbleColumn, kit.agoraMarbleShaftGray, kit.columnMarbleTrim]) copies.set(base, local(base,'columns'));
  copies.set(kit.terracottaRoof, local(kit.terracottaRoof,'roof'));
  const border = local(kit.polychromeAccentMarble,'paving');
  const centre = local(kit.opusSectileVestibule,'paving');
  return {
    copies, border, centre,
    update(values: AgoraFinishes) { updates.forEach(update => update(values)); },
    dispose() { copies.forEach(m => m.dispose()); border.dispose(); centre.dispose(); },
  };
}
