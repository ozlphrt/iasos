import type * as THREE from 'three';
import type { QualityPreset } from '../state/useIasosStore.ts';
import type { GeoParams } from './geoParams.ts';
import { buildRockLedges } from './rockLedges.ts';
import { roughenGround, terrainSurface } from './groundDetail.ts';
import { buildDistantTerrainGeometry, buildPeninsulaTerrainGeometry } from './terrain.ts';
import {
  createMaterialKit,
  normalizeTextureParams,
  type MaterialKit,
  type ProceduralTextureParams,
} from './proceduralMaterials.ts';
import {
  createBeveledBoxGeometry,
  createCrossGrassTuftGeometry,
  createDisplacedBoulderGeometry,
  createGenericRomanHouseKit,
} from './architecturalGeometries.ts';
import {
  createFractalCypressGeometry,
  createFractalOliveTreeGeometries,
  createMaquisBushGeometry,
} from './fractalTrees.ts';
import { getHouseGeometrySet } from './proceduralHouse.ts';
import { getRockGeometrySet } from './proceduralRock.ts';

export type StartupStageId = 'terrain' | 'materials' | 'props' | 'monuments' | 'shaders';
export type StartupStageStatus = 'pending' | 'active' | 'done';

export interface StartupStageMeta {
  id: StartupStageId;
  label: string;
  detail: string;
  targetPct: number;
}

export const STARTUP_STAGES: ReadonlyArray<StartupStageMeta> = [
  {
    id: 'terrain',
    label: 'Peninsula terrain & limestone ridges',
    detail:
      'Sculpting Copernicus GLO-30 elevation mesh, coastal shoreline bathymetry, and karst rock ledges...',
    targetPct: 22,
  },
  {
    id: 'materials',
    label: 'Procedural stone, marble & foliage materials',
    detail:
      'Baking multilayer weathered limestone, marble paving, hand-laid terracotta roof tiles, and olive foliage PBR maps...',
    targetPct: 54,
  },
  {
    id: 'props',
    label: 'Houses, boulders & Mediterranean groves',
    detail:
      'Generating procedural Roman courtyard houses, fractured coastal boulders, fractal olive groves, and cypress canopies...',
    targetPct: 74,
  },
  {
    id: 'monuments',
    label: 'Monuments, Aegean sea & global illumination',
    detail:
      'Assembling the Roman Agora, Bouleuterion, Theatre, harbours, sea caustics, and multi-bounce light volumes...',
    targetPct: 88,
  },
  {
    id: 'shaders',
    label: 'Compiling GPU shaders & first frame',
    detail:
      'Compiling atmospheric lighting, shadows, and optical shaders and presenting the opening view...',
    targetPct: 100,
  },
];

export interface StartupStageState extends StartupStageMeta {
  status: StartupStageStatus;
  durationMs?: number;
}

export interface StartupProgressState {
  percent: number;
  elapsedMs: number;
  activeStageId: StartupStageId;
  activeDetail: string;
  stages: StartupStageState[];
  done: boolean;
}

export function createInitialStartupProgress(): StartupProgressState {
  return {
    percent: 4,
    elapsedMs: 0,
    activeStageId: STARTUP_STAGES[0].id,
    activeDetail: STARTUP_STAGES[0].detail,
    stages: STARTUP_STAGES.map((s, i) => ({
      ...s,
      status: i === 0 ? 'active' : 'pending',
    })),
    done: false,
  };
}

export function buildKitCacheKey(
  qualityPreset: QualityPreset,
  textureParams: ProceduralTextureParams
): string {
  return `${qualityPreset}:${JSON.stringify(normalizeTextureParams(textureParams))}`;
}

export interface PrebuiltTerrainAssets {
  nearTerrainGeo: THREE.BufferGeometry;
  distantTerrainGeo: THREE.BufferGeometry;
  surface: ReturnType<typeof terrainSurface>;
  ledges: ReturnType<typeof buildRockLedges>;
}

export interface PrebuiltPropGeometries {
  houseKit1: ReturnType<typeof createGenericRomanHouseKit>;
  houseKit2: ReturnType<typeof createGenericRomanHouseKit>;
  terraceBaseGeo: THREE.BufferGeometry;
  displacedBoulderGeo: THREE.BufferGeometry;
  grassTuftGeo: THREE.BufferGeometry;
  maquisGeo: THREE.BufferGeometry;
  fractalOlive: ReturnType<typeof createFractalOliveTreeGeometries>;
  fractalCypress: ReturnType<typeof createFractalCypressGeometry>;
}

let cachedTerrain: PrebuiltTerrainAssets | null = null;
let cachedKit: { key: string; kit: MaterialKit } | null = null;
let cachedProps: PrebuiltPropGeometries | null = null;
let buildPromise: Promise<void> | null = null;

export function getPrebuiltTerrainAssets(): PrebuiltTerrainAssets | null {
  return cachedTerrain;
}

export function getPrebuiltKit(cacheKey: string): MaterialKit | null {
  return cachedKit && cachedKit.key === cacheKey ? cachedKit.kit : null;
}

export function getPrebuiltPropGeometries(): PrebuiltPropGeometries | null {
  return cachedProps;
}

export function isPrebuiltKitInstance(kit: MaterialKit): boolean {
  return cachedKit !== null && cachedKit.kit === kit;
}

function yieldToPaint(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  return new Promise((resolve) => {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        window.setTimeout(resolve, 16);
      });
    });
  });
}

export interface StartupBuildOptions {
  qualityPreset: QualityPreset;
  textureParams: ProceduralTextureParams;
  seed: number;
  geoParams: GeoParams;
}

/**
 * Progressively builds heavy startup assets in background animation-frame slices so the
 * browser can continuously paint a clear live progress report instead of stalling silently.
 * Idempotent against React StrictMode double-mounts.
 */
export function runStartupAssetBuild(
  opts: StartupBuildOptions,
  onProgress: (state: StartupProgressState) => void
): Promise<void> {
  if (buildPromise) return buildPromise;

  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const stages: StartupStageState[] = STARTUP_STAGES.map((s) => ({ ...s, status: 'pending' }));

  const emit = (activeIdx: number, percent: number) => {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const meta = STARTUP_STAGES[Math.min(activeIdx, STARTUP_STAGES.length - 1)];
    onProgress({
      percent,
      elapsedMs: now - startedAt,
      activeStageId: meta.id,
      activeDetail: meta.detail,
      stages: stages.map((st) => ({ ...st })),
      done: false,
    });
  };

  buildPromise = (async () => {
    // Stage 0: Peninsula terrain & limestone ridges
    stages[0].status = 'active';
    emit(0, 6);
    await yieldToPaint();
    const t0 = performance.now();
    if (!cachedTerrain) {
      const nearTerrainGeo = buildPeninsulaTerrainGeometry(224, 264);
      roughenGround(nearTerrainGeo);
      const surface = terrainSurface(nearTerrainGeo, 224, 264);
      const ledges = buildRockLedges(nearTerrainGeo);
      const distantTerrainGeo = buildDistantTerrainGeometry();
      cachedTerrain = { nearTerrainGeo, distantTerrainGeo, surface, ledges };
    }
    stages[0].status = 'done';
    stages[0].durationMs = Math.round(performance.now() - t0);

    // Stage 1: Procedural stone, marble & foliage PBR materials
    stages[1].status = 'active';
    emit(1, stages[0].targetPct);
    await yieldToPaint();
    const t1 = performance.now();
    const normTex = normalizeTextureParams(opts.textureParams);
    const kitKey = buildKitCacheKey(opts.qualityPreset, normTex);
    if (!cachedKit || cachedKit.key !== kitKey) {
      cachedKit = { key: kitKey, kit: createMaterialKit(normTex, opts.qualityPreset) };
    }
    stages[1].status = 'done';
    stages[1].durationMs = Math.round(performance.now() - t1);

    // Stage 2: Houses, boulders & Mediterranean groves
    stages[2].status = 'active';
    emit(2, stages[1].targetPct);
    await yieldToPaint();
    const t2 = performance.now();
    if (!cachedProps) {
      cachedProps = {
        houseKit1: createGenericRomanHouseKit(1),
        houseKit2: createGenericRomanHouseKit(2),
        terraceBaseGeo: createBeveledBoxGeometry(1, 1, 1, 0.035, 1),
        displacedBoulderGeo: createDisplacedBoulderGeometry(77),
        grassTuftGeo: createCrossGrassTuftGeometry(),
        maquisGeo: createMaquisBushGeometry(303),
        fractalOlive: createFractalOliveTreeGeometries(101),
        fractalCypress: createFractalCypressGeometry(202),
      };
    }
    // Pre-warm procedural house & fractured rock geometry caches
    getHouseGeometrySet(opts.seed, opts.geoParams);
    getRockGeometrySet(opts.seed, opts.geoParams);
    stages[2].status = 'done';
    stages[2].durationMs = Math.round(performance.now() - t2);

    // Stage 3: Ready to mount <IasosWorld /> (monuments, sea, GI volumes)
    stages[3].status = 'active';
    emit(3, stages[2].targetPct);
    await yieldToPaint();
  })();

  return buildPromise;
}

export function markShadersStageActive(prev: StartupProgressState, elapsedMs: number): StartupProgressState {
  const stages = prev.stages.map((s) => {
    if (s.id === 'monuments') {
      return { ...s, status: 'done' as const, durationMs: s.durationMs ?? Math.max(120, Math.round(elapsedMs * 0.15)) };
    }
    if (s.id === 'shaders') {
      return { ...s, status: 'active' as const };
    }
    return s.status === 'pending' ? { ...s, status: 'done' as const } : s;
  });
  const shaderMeta = STARTUP_STAGES[4];
  return {
    percent: Math.max(prev.percent, 90),
    elapsedMs,
    activeStageId: shaderMeta.id,
    activeDetail: shaderMeta.detail,
    stages,
    done: false,
  };
}

export function markStartupComplete(prev: StartupProgressState, elapsedMs: number): StartupProgressState {
  const stages = prev.stages.map((s) => ({
    ...s,
    status: 'done' as const,
  }));
  return {
    percent: 100,
    elapsedMs,
    activeStageId: 'shaders',
    activeDetail: 'Reconstruction ready — starting guided tour...',
    stages,
    done: true,
  };
}
