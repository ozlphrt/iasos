import { create } from 'zustand';
import type { HistoricalLayer, WaypointRecord } from '../data/schemas.ts';
import type { BenchmarkResult } from '../navigation/benchmarkStats.ts';
import {
  HISTORIAN_TOUR_FLIGHT,
  relabelDroneWaypoints,
  type DroneFlightWaypoint,
} from '../navigation/droneFlightPath.ts';
import { WAYPOINTS, WAYPOINT_BY_ID } from '../data/siteData.ts';
import { inferDistrictAt, sampleTerrainHeight, sampleWalkFloorHeight } from '../world/terrain.ts';
import { normalizeAgora, type AgoraFinishes, type AgoraGroup, type Finish } from '../world/agoraFinishes.ts';
import { RAD2DEG, normalizeHeadingDeg } from '../world/coordinates.ts';
import { DEFAULT_PROCEDURAL_RULES, normalizeProceduralRules, type ProceduralRules } from '../world/cityBlockouts.ts';
import {
  DEFAULT_TEXTURE_PARAMS,
  normalizeTextureParams,
  type ProceduralTextureParams,
} from '../world/proceduralMaterials.ts';
import { DEFAULT_GEO_PARAMS, normalizeGeoParams, type GeoParams } from '../world/geoParams.ts';
import {
  DEFAULT_GOD_RAYS_PARAMS,
  normalizeGodRaysParams,
  type GodRaysParams,
} from '../world/godRaysMath.ts';
import {
  DEFAULT_NORMAL_PARAMS,
  normalizeNormalParams,
  type NormalMapParams,
} from '../world/normalMapping.ts';
import {
  DEFAULT_NOISE_PARAMS,
  normalizeNoiseParams,
  type LayeredNoiseParams,
} from '../world/seededNoise.ts';

export type CameraMode = 'walk' | 'drone' | 'orbit' | 'boat';
export type EvidenceOverlay = 'off' | 'confidence' | 'strict';
export type QualityPreset = 'low' | 'balanced' | 'high';
export type LightingPreset = 'daylight' | 'sunrise' | 'late_afternoon' | 'full_moon';
export type ShorelineMode = 'modern_approx' | 'uncertainty_band' | 'minus_0_5m';

export interface UserSettings {
  orbitSensitivity: number;
  sensitivity: number;
  invertY: boolean;
  fov: number;
  reducedMotion: boolean;
  sprintEnabled: boolean;
  showTouchControls: boolean;
  textScale: 'normal' | 'large';
}

export interface PlayerPose {
  x: number;
  y: number;
  z: number;
  yawDeg: number;
  pitchDeg: number;
  district: string;
}

export interface PerfStats {
  fps: number;
  frameMs: number;
  drawCalls: number;
  triangles: number;
}

export interface VirtualMove {
  forward: number;
  right: number;
  vertical?: number;
}

export interface VirtualLook {
  yaw: number;
  pitch: number;
}

export type DroneFlightStatus = 'idle' | 'recording' | 'playing' | 'paused' | 'finished';

export interface DroneCaptureRequest {
  kind: 'start' | 'waypoint' | 'finish' | 'update' | 'insert';
  index?: number;
  seq: number;
}

// Strictly monotonic sequence counters so cleared requests (null) never reset seq back to 1
let nextDroneCaptureSeq = 1;
let nextDroneJumpSeq = 1;

const DEFAULT_WP = WAYPOINT_BY_ID.get('wp-agora-north') ?? WAYPOINTS[0];

const SETTINGS_STORAGE_KEY = 'iasos150ce.settings.v2';

function loadSavedSettings(): Partial<UserSettings> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Partial<UserSettings>;
  } catch {
    return {};
  }
}

const defaultSettings: UserSettings = {
  orbitSensitivity: 1,
  sensitivity: 1.0,
  invertY: false,
  fov: 62,
  reducedMotion: false,
  sprintEnabled: true,
  showTouchControls:
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches,
  textScale: 'normal',
  ...loadSavedSettings(),
};

const initialY = sampleWalkFloorHeight(DEFAULT_WP.position.x, DEFAULT_WP.position.z);

export interface FeatureTooltipState {
  id: string;
  x: number;
  y: number;
}

export interface IasosState {
  agoraFinishes: AgoraFinishes;
  updateAgora: (group: AgoraGroup, patch: Partial<Finish>) => void;
  started: boolean;
  cameraMode: CameraMode;
  historicalLayer: HistoricalLayer;
  evidenceOverlay: EvidenceOverlay;
  qualityPreset: QualityPreset;
  lightingPreset: LightingPreset;
  shorelineMode: ShorelineMode;
  showMap: boolean;
  showSettings: boolean;
  showDevOverlay: boolean;
  showVegetation: boolean;
  showTerrainRocks: boolean;
  selectedFeatureId: string | null;
  tooltipFeature: FeatureTooltipState | null;
  lastDismissedUiAt: number;
  lastDismissedTooltipId: string | null;
  hoveredFeatureId: string | null;
  pointerLocked: boolean;
  contextLost: boolean;
  recoveryNotice: string | null;
  blockedCue: string | null;
  activeWaypointId: string;
  poseVersion: number;
  playerPose: PlayerPose;
  virtualMove: VirtualMove;
  virtualLook: VirtualLook;
  lookDelta: { dx: number; dy: number };
  settings: UserSettings;
  proceduralRules: ProceduralRules;
  textureParams: ProceduralTextureParams;
  geoParams: GeoParams;
  procGeometry: boolean;
  dofEnabled: boolean;
  giEnabled: boolean;
  giIntensity: number;
  godRaysParams: GodRaysParams;
  normalParams: NormalMapParams;
  noiseParams: LayeredNoiseParams;
  lastCopiedSettingsJson: string;
  droneRecorderOpen: boolean;
  droneSplineEditOpen: boolean;
  droneSplineDragging: boolean;
  droneSplineEditHandle: 'position' | 'target';
  droneWaypointUndoStack: DroneFlightWaypoint[][];
  droneFlightStatus: DroneFlightStatus;
  droneWaypoints: DroneFlightWaypoint[];
  droneFlightProgress: number;
  activeDroneWaypointIndex: number;
  droneCaptureRequest: DroneCaptureRequest | null;
  droneJumpRequest: { wp: DroneFlightWaypoint; index: number; fromIndex: number; seq: number } | null;
  historianTourActive: boolean;
  historianMuted: boolean;
  historianAudioBlocked: boolean;
  historianChapterIndex: number;
  historianFeatureAudioId: string | null;
  worldReady: boolean;
  perfStats: PerfStats;
  benchmark: {
    running: boolean;
    targetSec: number;
    progressPct: number;
    lastResult: BenchmarkResult | null;
  };

  startCity: () => void;
  openOverview: () => void;
  setCameraMode: (mode: CameraMode) => void;
  setHistoricalLayer: (layer: HistoricalLayer) => void;
  setEvidenceOverlay: (overlay: EvidenceOverlay) => void;
  setQualityPreset: (preset: QualityPreset) => void;
  /** Adaptive performance level 0 (full quality) .. 3 (lowest), driven by a frame-time monitor. */
  perfLevel: number;
  setPerfLevel: (level: number) => void;
  setLightingPreset: (preset: LightingPreset) => void;
  setShorelineMode: (mode: ShorelineMode) => void;
  startBenchmark: (targetSec: number) => void;
  updateBenchmarkProgress: (pct: number) => void;
  finishBenchmark: (result: BenchmarkResult) => void;
  cancelBenchmark: () => void;
  setShowMap: (open: boolean) => void;
  setShowSettings: (open: boolean) => void;
  setShowDevOverlay: (open: boolean) => void;
  setShowVegetation: (on: boolean) => void;
  setShowTerrainRocks: (on: boolean) => void;
  jumpToValidationShot: (shot: 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G') => void;
  selectFeature: (id: string | null) => void;
  showFeatureTooltip: (id: string, x: number, y: number) => void;
  clearFeatureTooltip: (dismissedId?: string | null) => void;
  setHoveredFeature: (id: string | null) => void;
  setPointerLocked: (locked: boolean) => void;
  setContextLost: (lost: boolean) => void;
  setRecoveryNotice: (msg: string | null) => void;
  setBlockedCue: (cue: string | null) => void;
  updatePlayerPose: (pose: Partial<PlayerPose>) => void;
  teleportToWaypoint: (wp: WaypointRecord, enterWalk?: boolean) => void;
  resetToNearestSafeWaypoint: () => void;
  setVirtualMove: (mv: VirtualMove) => void;
  setVirtualLook: (vl: VirtualLook) => void;
  addLookDelta: (dx: number, dy: number) => void;
  consumeLookDelta: () => { dx: number; dy: number };
  updateSettings: (patch: Partial<UserSettings>) => void;
  updateProceduralRules: (patch: Partial<ProceduralRules>) => void;
  resetProceduralRules: () => void;
  updateTextureParams: (patch: Partial<ProceduralTextureParams>) => void;
  resetTextureParams: () => void;
  updateGeoParams: (patch: Partial<GeoParams>) => void;
  resetGeoParams: () => void;
  setProcGeometry: (on: boolean) => void;
  setDofEnabled: (enabled: boolean) => void;
  setGiEnabled: (on: boolean) => void;
  setGiIntensity: (val: number) => void;
  updateGodRaysParams: (patch: Partial<GodRaysParams>) => void;
  resetGodRaysParams: () => void;
  updateNormalParams: (patch: Partial<NormalMapParams>) => void;
  resetNormalParams: () => void;
  updateNoiseParams: (patch: Partial<LayeredNoiseParams>) => void;
  resetNoiseParams: () => void;
  markSettingsCopied: () => void;
  setDroneRecorderOpen: (open: boolean) => void;
  setDroneSplineEditOpen: (open: boolean) => void;
  setDroneSplineDragging: (dragging: boolean) => void;
  setDroneSplineEditHandle: (handle: 'position' | 'target') => void;
  pushDroneWaypointUndo: () => void;
  undoDroneWaypoints: () => void;
  moveDroneWaypointPosition: (
    index: number,
    pos: { x: number; y: number; z: number },
    pushUndo?: boolean
  ) => void;
  moveDroneWaypointTarget: (
    index: number,
    target: { x: number; y: number; z: number },
    pushUndo?: boolean
  ) => void;
  smoothDroneWaypoints: (strength?: number, passes?: number) => void;
  requestDroneCapture: (kind: 'start' | 'waypoint' | 'finish') => void;
  requestDroneUpdate: (index: number) => void;
  requestDroneInsert: (afterIndex: number) => void;
  commitDroneWaypoint: (wp: DroneFlightWaypoint, kind: 'start' | 'waypoint' | 'finish' | 'update' | 'insert', index?: number) => void;
  deleteDroneWaypoint: (index: number) => void;
  reorderDroneWaypoint: (fromIndex: number, toIndex: number) => void;
  jumpToDroneWaypoint: (index: number) => void;
  setDroneFlightStatus: (status: DroneFlightStatus) => void;
  setDroneFlightProgress: (progress: number) => void;
  setActiveDroneWaypointIndex: (index: number) => void;
  replayDroneFlight: () => void;
  clearDroneFlight: () => void;
  setHistorianTourActive: (active: boolean) => void;
  setHistorianMuted: (muted: boolean) => void;
  setHistorianAudioBlocked: (blocked: boolean) => void;
  setHistorianChapterIndex: (idx: number) => void;
  setHistorianFeatureAudioId: (id: string | null) => void;
  setWorldReady: (ready: boolean) => void;
  setPerfStats: (stats: PerfStats) => void;
}

const DEFAULTS_KEY = 'iasos150ce.defaults.v5';
const LEGACY_DEFAULTS_KEYS = [
  'iasos150ce.defaults.v1',
  'iasos150ce.defaults.v2',
  'iasos150ce.defaults.v3',
  'iasos150ce.defaults.v4',
] as const;
const AUDIO_PREF_KEY = 'iasos150ce.audio.v1';

function loadAudioMutedPref(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.localStorage.getItem(AUDIO_PREF_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { enabled?: boolean; muted?: boolean };
    if (typeof parsed.enabled === 'boolean') return !parsed.enabled;
    if (typeof parsed.muted === 'boolean') return parsed.muted;
    return false;
  } catch {
    return false;
  }
}

export function saveAudioPreference(enabled: boolean): boolean {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.setItem(AUDIO_PREF_KEY, JSON.stringify({ enabled }));
    return true;
  } catch {
    return false;
  }
}

// Only persist controls in Settings. Navigation, overlays and adaptive quality are session state.
function settingsSnapshot(s: Partial<IasosState>) {
  const settings = { ...defaultSettings, ...s.settings };
  return {
    settings,
    qualityPreset: s.qualityPreset === 'low' || s.qualityPreset === 'high' ? s.qualityPreset : 'balanced' as const,
    lightingPreset:
      s.lightingPreset === 'daylight' ||
      s.lightingPreset === 'late_afternoon' ||
      s.lightingPreset === 'full_moon'
        ? s.lightingPreset
        : ('sunrise' as const),
    shorelineMode: s.shorelineMode === 'uncertainty_band' || s.shorelineMode === 'minus_0_5m' ? s.shorelineMode : 'modern_approx' as const,
    showDevOverlay: s.showDevOverlay === true,
    showVegetation: s.showVegetation === true,
    showTerrainRocks: s.showTerrainRocks === true,
    procGeometry: s.procGeometry !== false,
    dofEnabled: s.dofEnabled === true,
    giEnabled: s.giEnabled !== false,
    giIntensity: typeof s.giIntensity === 'number' ? Math.max(0, Math.min(4.8, s.giIntensity)) : 1,
    proceduralRules: normalizeProceduralRules(s.proceduralRules),
    textureParams: normalizeTextureParams(s.textureParams),
    agoraFinishes: normalizeAgora(s.agoraFinishes),
    geoParams: normalizeGeoParams(s.geoParams),
    godRaysParams: normalizeGodRaysParams(s.godRaysParams),
    normalParams: normalizeNormalParams(s.normalParams),
    noiseParams: normalizeNoiseParams(s.noiseParams),
  };
}

export interface UncopiedSettingsMarks {
  quality: boolean;
  agora: boolean;
  sun: boolean;
  godRays: boolean;
  camera: boolean;
  houses: boolean;
  vegetation: boolean;
  geometry: boolean;
  materials: boolean;
  shoreline: boolean;
  normals: boolean;
  noise: boolean;
  seed: boolean;
  diagnostics: boolean;
  any: boolean;
}

export function getUncopiedSettingsMarks(
  state: Partial<IasosState> & { lastCopiedSettingsJson?: string }
): UncopiedSettingsMarks {
  const cur = settingsSnapshot(state);
  let base = cur;
  if (state.lastCopiedSettingsJson) {
    try {
      base = settingsSnapshot(JSON.parse(state.lastCopiedSettingsJson));
    } catch {
      base = cur;
    }
  }
  const curMat = { ...cur.textureParams, seed: 0 };
  const baseMat = { ...base.textureParams, seed: 0 };

  const quality = cur.qualityPreset !== base.qualityPreset || cur.dofEnabled !== base.dofEnabled;
  const agora = JSON.stringify(cur.agoraFinishes) !== JSON.stringify(base.agoraFinishes);
  const sun =
    cur.lightingPreset !== base.lightingPreset ||
    cur.giEnabled !== base.giEnabled ||
    cur.giIntensity !== base.giIntensity;
  const godRays = JSON.stringify(cur.godRaysParams) !== JSON.stringify(base.godRaysParams);
  const camera = JSON.stringify(cur.settings) !== JSON.stringify(base.settings);
  const houses =
    cur.proceduralRules.houseSpacingM !== base.proceduralRules.houseSpacingM ||
    cur.proceduralRules.houseScale !== base.proceduralRules.houseScale;
  const vegetation =
    cur.showVegetation !== base.showVegetation ||
    cur.showTerrainRocks !== base.showTerrainRocks ||
    cur.proceduralRules.vegetationDensity !== base.proceduralRules.vegetationDensity ||
    cur.proceduralRules.rockDensity !== base.proceduralRules.rockDensity;
  const geometry =
    cur.procGeometry !== base.procGeometry ||
    JSON.stringify(cur.geoParams) !== JSON.stringify(base.geoParams);
  const materials = JSON.stringify(curMat) !== JSON.stringify(baseMat);
  const shoreline = cur.shorelineMode !== base.shorelineMode;
  const normals = JSON.stringify(cur.normalParams) !== JSON.stringify(base.normalParams);
  const noise = JSON.stringify(cur.noiseParams) !== JSON.stringify(base.noiseParams);
  const seed =
    cur.proceduralRules.seed !== base.proceduralRules.seed ||
    cur.proceduralRules.variation !== base.proceduralRules.variation ||
    cur.textureParams.seed !== base.textureParams.seed;
  const diagnostics = cur.showDevOverlay !== base.showDevOverlay;
  const any =
    quality ||
    agora ||
    sun ||
    godRays ||
    camera ||
    houses ||
    vegetation ||
    geometry ||
    materials ||
    shoreline ||
    normals ||
    noise ||
    seed ||
    diagnostics;

  return {
    quality,
    agora,
    sun,
    godRays,
    camera,
    houses,
    vegetation,
    geometry,
    materials,
    shoreline,
    normals,
    noise,
    seed,
    diagnostics,
    any,
  };
}

export function formatSettingsSnapshotJson(): string {
  return JSON.stringify(settingsSnapshot(useIasosStore.getState()), null, 2);
}

export function saveSettingsDefaults(): boolean {
  try {
    window.localStorage.setItem(DEFAULTS_KEY, JSON.stringify(settingsSnapshot(useIasosStore.getState())));
    return true;
  } catch {
    return false;
  }
}

function loadDefaults() {
  if (typeof window === 'undefined') return {};
  try {
    for (const oldKey of LEGACY_DEFAULTS_KEYS) {
      window.localStorage?.removeItem?.(oldKey);
    }
    const raw = window.localStorage.getItem(DEFAULTS_KEY);
    if (!raw) return {};
    const saved = settingsSnapshot(JSON.parse(raw));
    const query = new URLSearchParams(window.location.search);
    if (query.has('geo')) saved.procGeometry = query.get('geo') !== 'legacy';
    if (query.has('gi')) saved.giEnabled = query.get('gi') !== 'off';
    if (query.has('godrays')) saved.godRaysParams.enabled = query.get('godrays') !== 'off';
    if (query.has('veg')) saved.showVegetation = query.get('veg') === 'on' || query.get('veg') === '1';
    if (query.has('rocks')) saved.showTerrainRocks = query.get('rocks') === 'on' || query.get('rocks') === '1';
    const rawLighting = query.get('lighting');
    if (
      rawLighting === 'daylight' ||
      rawLighting === 'sunrise' ||
      rawLighting === 'late_afternoon' ||
      rawLighting === 'full_moon'
    ) {
      saved.lightingPreset = rawLighting;
    }
    return saved;
  } catch {
    return {};
  }
}

const INITIAL_SETTINGS_STATE: Partial<IasosState> = {
  qualityPreset: 'balanced',
  lightingPreset: (() => {
    if (typeof window === 'undefined') return 'sunrise' as LightingPreset;
    const raw = new URLSearchParams(window.location.search).get('lighting');
    if (raw === 'daylight' || raw === 'sunrise' || raw === 'late_afternoon' || raw === 'full_moon') {
      return raw;
    }
    return 'sunrise' as LightingPreset;
  })(),
  shorelineMode: 'modern_approx',
  showDevOverlay: false,
  showVegetation:
    typeof window === 'undefined'
      ? true
      : !['off', '0'].includes(new URLSearchParams(window.location.search).get('veg') ?? ''),
  showTerrainRocks:
    typeof window === 'undefined'
      ? true
      : !['off', '0'].includes(new URLSearchParams(window.location.search).get('rocks') ?? ''),
  settings: defaultSettings,
  proceduralRules: DEFAULT_PROCEDURAL_RULES,
  textureParams: DEFAULT_TEXTURE_PARAMS,
  geoParams: DEFAULT_GEO_PARAMS,
  procGeometry:
    typeof window === 'undefined' ? true : new URLSearchParams(window.location.search).get('geo') !== 'legacy',
  dofEnabled: false,
  giEnabled:
    typeof window === 'undefined' ? true : new URLSearchParams(window.location.search).get('gi') !== 'off',
  giIntensity: 1.0,
  godRaysParams: {
    ...DEFAULT_GOD_RAYS_PARAMS,
    enabled:
      typeof window === 'undefined'
        ? true
        : new URLSearchParams(window.location.search).get('godrays') !== 'off',
  },
  normalParams: DEFAULT_NORMAL_PARAMS,
  noiseParams: DEFAULT_NOISE_PARAMS,
  agoraFinishes: normalizeAgora(),
  ...loadDefaults(),
};

const INITIAL_COPIED_SETTINGS_JSON = JSON.stringify(settingsSnapshot(INITIAL_SETTINGS_STATE));

export const useIasosStore = create<IasosState>((set, get) => ({
  started: true,
  cameraMode: 'drone',
  historicalLayer: 'roman_150ce',
  evidenceOverlay: 'off',
  perfLevel: 0,
  showMap: false,
  showSettings: false,
  selectedFeatureId: null,
  tooltipFeature: null,
  lastDismissedUiAt: 0,
  lastDismissedTooltipId: null,
  hoveredFeatureId: null,
  pointerLocked: false,
  contextLost: false,
  recoveryNotice: null,
  blockedCue: null,
  activeWaypointId: DEFAULT_WP.id,
  poseVersion: 0,
  playerPose: {
    x: DEFAULT_WP.position.x,
    y: initialY,
    z: DEFAULT_WP.position.z,
    yawDeg: DEFAULT_WP.lookAtHeadingDeg,
    pitchDeg: DEFAULT_WP.lookAtPitchDeg,
    district: DEFAULT_WP.district,
  },
  virtualMove: { forward: 0, right: 0, vertical: 0 },
  virtualLook: { yaw: 0, pitch: 0 },
  lookDelta: { dx: 0, dy: 0 },
  qualityPreset: INITIAL_SETTINGS_STATE.qualityPreset!,
  lightingPreset: INITIAL_SETTINGS_STATE.lightingPreset!,
  shorelineMode: INITIAL_SETTINGS_STATE.shorelineMode!,
  showDevOverlay: INITIAL_SETTINGS_STATE.showDevOverlay!,
  showVegetation: INITIAL_SETTINGS_STATE.showVegetation!,
  showTerrainRocks: INITIAL_SETTINGS_STATE.showTerrainRocks!,
  settings: INITIAL_SETTINGS_STATE.settings!,
  proceduralRules: INITIAL_SETTINGS_STATE.proceduralRules!,
  textureParams: INITIAL_SETTINGS_STATE.textureParams!,
  geoParams: INITIAL_SETTINGS_STATE.geoParams!,
  procGeometry: INITIAL_SETTINGS_STATE.procGeometry!,
  dofEnabled: INITIAL_SETTINGS_STATE.dofEnabled!,
  giEnabled: INITIAL_SETTINGS_STATE.giEnabled!,
  giIntensity: INITIAL_SETTINGS_STATE.giIntensity!,
  godRaysParams: INITIAL_SETTINGS_STATE.godRaysParams!,
  normalParams: INITIAL_SETTINGS_STATE.normalParams!,
  noiseParams: INITIAL_SETTINGS_STATE.noiseParams!,
  agoraFinishes: INITIAL_SETTINGS_STATE.agoraFinishes!,
  lastCopiedSettingsJson: INITIAL_COPIED_SETTINGS_JSON,
  droneRecorderOpen: false,
  droneSplineEditOpen: false,
  droneSplineDragging: false,
  droneSplineEditHandle: 'position',
  droneWaypointUndoStack: [],
  droneFlightStatus: 'playing',
  droneWaypoints: HISTORIAN_TOUR_FLIGHT,
  droneFlightProgress: 0,
  activeDroneWaypointIndex: 0,
  droneCaptureRequest: null,
  droneJumpRequest: null,
  historianTourActive: true,
  historianMuted: loadAudioMutedPref(),
  historianAudioBlocked: false,
  worldReady: false,
  historianChapterIndex: 0,
  historianFeatureAudioId: null,
  updateAgora: (group, patch) => set(s => ({
    agoraFinishes: normalizeAgora({ ...s.agoraFinishes, [group]: { ...s.agoraFinishes[group], ...patch } }),
  })),
  perfStats: { fps: 60, frameMs: 16.6, drawCalls: 0, triangles: 0 },
  benchmark: { running: false, targetSec: 60, progressPct: 0, lastResult: null },

  startCity: () =>
    set({
      started: true,
      cameraMode: 'walk',
      showMap: false,
      showSettings: false,
      historianTourActive: false,
      droneFlightStatus: 'idle',
    }),

  openOverview: () =>
    set({
      started: true,
      cameraMode: 'drone',
      showMap: false,
      pointerLocked: false,
      droneWaypoints: HISTORIAN_TOUR_FLIGHT,
      droneFlightProgress: 0,
      droneFlightStatus: 'playing',
      historianTourActive: true,
      historianChapterIndex: 0,
    }),

  setCameraMode: (mode) =>
    set((s) => ({
      cameraMode: mode,
      tooltipFeature: null,
      virtualMove: { forward: 0, right: 0, vertical: 0 },
      pointerLocked: mode === 'walk' ? s.pointerLocked : false,
      historianTourActive: false,
      droneFlightStatus: s.droneFlightStatus === 'playing' ? 'idle' : s.droneFlightStatus,
    })),

  setHistoricalLayer: (layer) =>
    set({
      historicalLayer: layer,
      recoveryNotice:
        layer === 'evidence_now'
          ? 'Evidence Mode: showing surviving lower shells & post-150 CE reference outlines (not modern photo scans).'
          : '150 CE Mode: later basilicas, Byzantine harbour tower, and medieval castle hidden.',
    }),

  setEvidenceOverlay: (overlay) => set({ evidenceOverlay: overlay }),
  setQualityPreset: (preset) => set({ qualityPreset: preset, perfLevel: 0 }),
  setPerfLevel: (level) => set({ perfLevel: Math.max(0, Math.min(3, Math.round(level))) }),
  setLightingPreset: (preset) => set({ lightingPreset: preset }),
  setShorelineMode: (mode) => set({ shorelineMode: mode }),
  startBenchmark: (targetSec) =>
    set({
      started: true,
      showSettings: false,
      showMap: false,
      pointerLocked: false,
      benchmark: {
        running: true,
        targetSec,
        progressPct: 0,
        lastResult: get().benchmark.lastResult,
      },
    }),
  updateBenchmarkProgress: (pct) =>
    set((s) => ({ benchmark: { ...s.benchmark, progressPct: pct } })),
  finishBenchmark: (result) =>
    set({
      benchmark: {
        running: false,
        targetSec: result.durationSec,
        progressPct: 100,
        lastResult: result,
      },
      showSettings: true,
      recoveryNotice: `Benchmark complete: median ${result.medianMs} ms, p95 ${result.p95Ms} ms, ${result.avgFps} fps.`,
    }),
  cancelBenchmark: () =>
    set((s) => ({
      benchmark: { ...s.benchmark, running: false, progressPct: 0 },
    })),
  setShowMap: (open) =>
    set({ showMap: open, tooltipFeature: open ? null : get().tooltipFeature, pointerLocked: open ? false : get().pointerLocked }),
  setShowSettings: (open) =>
    set({ showSettings: open, tooltipFeature: open ? null : get().tooltipFeature, pointerLocked: open ? false : get().pointerLocked }),
  setShowDevOverlay: (open) => set({ showDevOverlay: open }),
  setShowVegetation: (on) => set({ showVegetation: on }),
  setShowTerrainRocks: (on) => set({ showTerrainRocks: on }),
  jumpToValidationShot: (shot) => {
    const shots: Record<'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G', { label: string; x: number; z: number; yawDeg: number; pitchDeg: number }> = {
      A: { label: 'Shot A — Agora North Entry', x: 66.02, z: -54.35, yawDeg: 208.9, pitchDeg: -2 },
      B: { label: 'Shot B — Shaded Colonnade Looking Out', x: 11.56, z: -27.30, yawDeg: 113.9, pitchDeg: -1 },
      C: { label: 'Shot C — Bouleuterion Interior (E02)', x: -4.12, z: 32.35, yawDeg: 198.9, pitchDeg: 8 },
      D: { label: 'Shot D — SE Terrace Slope', x: 225, z: 260, yawDeg: 145, pitchDeg: -4 },
      E: { label: 'Shot E — Theatre Hillside Overlook', x: 216, z: 160, yawDeg: 290, pitchDeg: -4 },
      F: { label: 'Shot F — Western Harbour Quay', x: -52, z: 110, yawDeg: 220, pitchDeg: -3 },
      G: { label: 'Shot G — Zeus Megistos & East Gate', x: 263, z: 26, yawDeg: 62, pitchDeg: 3 },
    };
    const s = shots[shot];
    const gy = sampleWalkFloorHeight(s.x, s.z);
    set((state) => ({
      started: true,
      cameraMode: 'walk',
      showMap: false,
      tooltipFeature: null,
      historianTourActive: false,
      droneFlightStatus: 'idle',
      poseVersion: state.poseVersion + 1,
      blockedCue: null,
      playerPose: {
        x: s.x,
        y: Math.max(0.35, gy),
        z: s.z,
        yawDeg: s.yawDeg,
        pitchDeg: s.pitchDeg,
        district: inferDistrictAt(s.x, s.z),
      },
      recoveryNotice: s.label,
    }));
  },
  selectFeature: (id) =>
    set({
      selectedFeatureId: id,
      tooltipFeature: null,
      lastDismissedUiAt: id === null ? (typeof performance !== 'undefined' ? performance.now() : Date.now()) : get().lastDismissedUiAt,
      lastDismissedTooltipId: id === null ? null : get().lastDismissedTooltipId,
      pointerLocked: id !== null ? false : get().pointerLocked,
    }),
  showFeatureTooltip: (id, x, y) =>
    set({
      tooltipFeature: { id, x, y },
      selectedFeatureId: null,
      pointerLocked: false,
    }),
  clearFeatureTooltip: (dismissedId = null) =>
    set({
      tooltipFeature: null,
      lastDismissedUiAt: typeof performance !== 'undefined' ? performance.now() : Date.now(),
      lastDismissedTooltipId: dismissedId ?? null,
    }),
  setHoveredFeature: (id) => set({ hoveredFeatureId: id }),
  setPointerLocked: (locked) => set({ pointerLocked: locked }),
  setContextLost: (lost) => set({ contextLost: lost }),
  setRecoveryNotice: (msg) => set({ recoveryNotice: msg }),
  setBlockedCue: (cue) => set({ blockedCue: cue }),

  updatePlayerPose: (patch) =>
    set((state) => {
      const nextX = patch.x ?? state.playerPose.x;
      const nextZ = patch.z ?? state.playerPose.z;
      return {
        playerPose: {
          x: nextX,
          y: patch.y ?? state.playerPose.y,
          z: nextZ,
          yawDeg: normalizeHeadingDeg(patch.yawDeg ?? state.playerPose.yawDeg),
          pitchDeg: Math.max(-85, Math.min(85, patch.pitchDeg ?? state.playerPose.pitchDeg)),
          district: inferDistrictAt(nextX, nextZ),
        },
      };
    }),

  teleportToWaypoint: (wp, enterWalk = true) => {
    const gy = sampleWalkFloorHeight(wp.position.x, wp.position.z);
    set((state) => ({
      started: true,
      cameraMode: enterWalk ? 'walk' : state.cameraMode,
      showMap: false,
      tooltipFeature: null,
      historianTourActive: enterWalk ? false : state.historianTourActive,
      droneFlightStatus: enterWalk ? 'idle' : state.droneFlightStatus,
      activeWaypointId: wp.id,
      poseVersion: state.poseVersion + 1,
      blockedCue: null,
      playerPose: {
        x: wp.position.x,
        y: Math.max(0.35, gy),
        z: wp.position.z,
        yawDeg: wp.lookAtHeadingDeg,
        pitchDeg: wp.lookAtPitchDeg,
        district: wp.district,
      },
      recoveryNotice: `Moved to ${wp.label} (${wp.routeType}).`,
    }));
  },

  resetToNearestSafeWaypoint: () => {
    const { playerPose, historicalLayer } = get();
    const candidates = WAYPOINTS.filter((w) => w.sceneLayers.includes(historicalLayer));
    let best = candidates[0] ?? DEFAULT_WP;
    let bestD = Infinity;
    for (const wp of candidates) {
      const d = Math.hypot(wp.position.x - playerPose.x, wp.position.z - playerPose.z);
      if (d < bestD) {
        bestD = d;
        best = wp;
      }
    }
    get().teleportToWaypoint(best, true);
  },

  setVirtualMove: (mv) => set({ virtualMove: mv }),
  setVirtualLook: (vl) => set({ virtualLook: vl }),
  addLookDelta: (dx, dy) =>
    set((s) => ({ lookDelta: { dx: s.lookDelta.dx + dx, dy: s.lookDelta.dy + dy } })),
  consumeLookDelta: () => {
    const d = get().lookDelta;
    if (d.dx !== 0 || d.dy !== 0) {
      set({ lookDelta: { dx: 0, dy: 0 } });
    }
    return d;
  },

  updateSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),

  updateProceduralRules: (patch) =>
    set((s) => ({
      proceduralRules: normalizeProceduralRules({ ...s.proceduralRules, ...patch }),
    })),

  resetProceduralRules: () => set({ proceduralRules: DEFAULT_PROCEDURAL_RULES }),

  updateTextureParams: (patch) =>
    set((s) => ({
      textureParams: normalizeTextureParams({ ...s.textureParams, ...patch }),
    })),

  resetTextureParams: () => set({ textureParams: DEFAULT_TEXTURE_PARAMS }),

  updateGeoParams: (patch) => set((s) => ({ geoParams: normalizeGeoParams({ ...s.geoParams, ...patch }) })),

  resetGeoParams: () => set({ geoParams: DEFAULT_GEO_PARAMS }),

  setProcGeometry: (on) => set({ procGeometry: on }),
  setDofEnabled: (dofEnabled) => set({ dofEnabled }),
  setGiEnabled: (on) => set({ giEnabled: on }),
  setGiIntensity: (val) =>
    set({ giIntensity: Math.max(0, Math.min(4.8, Number.isFinite(val) ? val : 1.0)) }),

  updateGodRaysParams: (patch) =>
    set((s) => ({ godRaysParams: normalizeGodRaysParams({ ...s.godRaysParams, ...patch }) })),

  resetGodRaysParams: () => set({ godRaysParams: DEFAULT_GOD_RAYS_PARAMS }),

  updateNormalParams: (patch) =>
    set((s) => ({ normalParams: normalizeNormalParams({ ...s.normalParams, ...patch }) })),

  resetNormalParams: () => set({ normalParams: DEFAULT_NORMAL_PARAMS }),

  updateNoiseParams: (patch) =>
    set((s) => ({ noiseParams: normalizeNoiseParams({ ...s.noiseParams, ...patch }) })),

  resetNoiseParams: () => set({ noiseParams: DEFAULT_NOISE_PARAMS }),

  markSettingsCopied: () =>
    set((s) => ({ lastCopiedSettingsJson: JSON.stringify(settingsSnapshot(s)) })),

  setDroneRecorderOpen: (open) =>
    set((s) =>
      open
        ? { droneRecorderOpen: true }
        : {
            droneRecorderOpen: false,
            droneSplineEditOpen: false,
            droneSplineDragging: false,
            droneFlightStatus: s.droneFlightStatus,
          }
    ),

  setDroneSplineEditOpen: (open) =>
    set((s) => ({
      droneSplineEditOpen: open,
      droneSplineDragging: open ? s.droneSplineDragging : false,
      ...(open && s.droneFlightStatus === 'playing'
        ? { droneFlightStatus: 'paused' as const, historianTourActive: false }
        : {}),
    })),

  setDroneSplineDragging: (dragging) => set({ droneSplineDragging: dragging }),

  setDroneSplineEditHandle: (handle) => set({ droneSplineEditHandle: handle }),

  pushDroneWaypointUndo: () =>
    set((s) => {
      if (s.droneWaypoints.length === 0) return {};
      const snapshot = s.droneWaypoints.map((w) => ({
        ...w,
        position: { ...w.position },
        target: { ...w.target },
      }));
      const nextStack = [...s.droneWaypointUndoStack, snapshot];
      return {
        droneWaypointUndoStack: nextStack.length > 12 ? nextStack.slice(nextStack.length - 12) : nextStack,
      };
    }),

  undoDroneWaypoints: () =>
    set((s) => {
      if (s.droneWaypointUndoStack.length === 0) return {};
      const prev = s.droneWaypointUndoStack[s.droneWaypointUndoStack.length - 1];
      const nextStack = s.droneWaypointUndoStack.slice(0, -1);
      const nextActive =
        prev.length === 0 ? 0 : Math.max(0, Math.min(s.activeDroneWaypointIndex, prev.length - 1));
      return {
        droneWaypoints: prev,
        droneWaypointUndoStack: nextStack,
        activeDroneWaypointIndex: nextActive,
        droneFlightProgress: prev.length > 1 ? nextActive / (prev.length - 1) : 0,
        droneFlightStatus:
          prev.length < 2
            ? prev.length === 0
              ? ('idle' as const)
              : ('recording' as const)
            : s.droneFlightStatus === 'playing'
              ? ('paused' as const)
              : s.droneFlightStatus,
        historianTourActive: false,
      };
    }),

  moveDroneWaypointPosition: (index, pos, pushUndo = true) =>
    set((s) => {
      const wp = s.droneWaypoints[index];
      if (!wp) return {};
      const ground = sampleTerrainHeight(pos.x, pos.z);
      const safeY = Math.max(0.2, ground + 0.35, pos.y);
      const nx = pos.x;
      const ny = Number(safeY.toFixed(2));
      const nz = pos.z;
      const dx = nx - wp.position.x;
      const dy = ny - wp.position.y;
      const dz = nz - wp.position.z;
      const nextStack = pushUndo
        ? [
            ...s.droneWaypointUndoStack,
            s.droneWaypoints.map((w) => ({
              ...w,
              position: { ...w.position },
              target: { ...w.target },
            })),
          ].slice(-12)
        : s.droneWaypointUndoStack;
      const updated: DroneFlightWaypoint = {
        ...wp,
        position: { x: Number(nx.toFixed(2)), y: ny, z: Number(nz.toFixed(2)) },
        target: {
          x: Number((wp.target.x + dx).toFixed(2)),
          y: Number((wp.target.y + dy).toFixed(2)),
          z: Number((wp.target.z + dz).toFixed(2)),
        },
        elevation: ny,
        agl: Number(Math.max(0, ny - ground).toFixed(2)),
      };
      const next = s.droneWaypoints.map((item, i) => (i === index ? updated : item));
      return {
        droneWaypoints: next,
        droneWaypointUndoStack: nextStack,
        activeDroneWaypointIndex: index,
        droneFlightProgress: next.length > 1 ? index / (next.length - 1) : 0,
        droneFlightStatus:
          s.droneFlightStatus === 'playing' ? ('paused' as const) : s.droneFlightStatus,
        historianTourActive: false,
      };
    }),

  moveDroneWaypointTarget: (index, target, pushUndo = true) =>
    set((s) => {
      const wp = s.droneWaypoints[index];
      if (!wp) return {};
      const tx = Number(target.x.toFixed(2));
      const ty = Number(target.y.toFixed(2));
      const tz = Number(target.z.toFixed(2));
      const dx = tx - wp.position.x;
      const dy = ty - wp.position.y;
      const dz = tz - wp.position.z;
      const len = Math.hypot(dx, dy, dz) || 1;
      const yawDeg = normalizeHeadingDeg(Math.atan2(dx / len, -dz / len) * RAD2DEG);
      const pitchDeg = Math.max(-85, Math.min(85, Math.asin(Math.max(-1, Math.min(1, dy / len))) * RAD2DEG));
      const nextStack = pushUndo
        ? [
            ...s.droneWaypointUndoStack,
            s.droneWaypoints.map((w) => ({
              ...w,
              position: { ...w.position },
              target: { ...w.target },
            })),
          ].slice(-12)
        : s.droneWaypointUndoStack;
      const updated: DroneFlightWaypoint = {
        ...wp,
        target: { x: tx, y: ty, z: tz },
        yawDeg: Number(yawDeg.toFixed(2)),
        pitchDeg: Number(pitchDeg.toFixed(2)),
      };
      const next = s.droneWaypoints.map((item, i) => (i === index ? updated : item));
      return {
        droneWaypoints: next,
        droneWaypointUndoStack: nextStack,
        activeDroneWaypointIndex: index,
        droneFlightProgress: next.length > 1 ? index / (next.length - 1) : 0,
        droneFlightStatus:
          s.droneFlightStatus === 'playing' ? ('paused' as const) : s.droneFlightStatus,
        historianTourActive: false,
      };
    }),

  smoothDroneWaypoints: (strength = 0.45, passes = 1) =>
    set((s) => {
      const n = s.droneWaypoints.length;
      if (n < 3) return {};
      const k = Math.max(0.05, Math.min(0.95, strength));
      const numPasses = Math.max(1, Math.min(6, Math.round(passes)));
      const snapshot = s.droneWaypoints.map((w) => ({
        ...w,
        position: { ...w.position },
        target: { ...w.target },
      }));
      const nextStack = [...s.droneWaypointUndoStack, snapshot].slice(-12);

      let work = s.droneWaypoints.map((w) => ({
        ...w,
        position: { ...w.position },
        target: { ...w.target },
      }));

      for (let p = 0; p < numPasses; p++) {
        const nextPass = work.map((w) => ({
          ...w,
          position: { ...w.position },
          target: { ...w.target },
        }));
        for (let i = 1; i < n - 1; i++) {
          const prevW = work[i - 1];
          const curW = work[i];
          const nextW = work[i + 1];
          const avgPx = (prevW.position.x + nextW.position.x) * 0.5;
          const avgPy = (prevW.position.y + nextW.position.y) * 0.5;
          const avgPz = (prevW.position.z + nextW.position.z) * 0.5;
          const nx = curW.position.x + (avgPx - curW.position.x) * k;
          const rawNy = curW.position.y + (avgPy - curW.position.y) * k;
          const nz = curW.position.z + (avgPz - curW.position.z) * k;
          const ground = sampleTerrainHeight(nx, nz);
          const ny = Math.max(0.2, ground + 0.35, rawNy);

          const avgTx = (prevW.target.x + nextW.target.x) * 0.5;
          const avgTy = (prevW.target.y + nextW.target.y) * 0.5;
          const avgTz = (prevW.target.z + nextW.target.z) * 0.5;
          const tx = curW.target.x + (avgTx - curW.target.x) * k;
          const ty = curW.target.y + (avgTy - curW.target.y) * k;
          const tz = curW.target.z + (avgTz - curW.target.z) * k;

          const dx = tx - nx;
          const dy = ty - ny;
          const dz = tz - nz;
          const len = Math.hypot(dx, dy, dz) || 1;
          const yawDeg = normalizeHeadingDeg(Math.atan2(dx / len, -dz / len) * RAD2DEG);
          const pitchDeg = Math.max(
            -85,
            Math.min(85, Math.asin(Math.max(-1, Math.min(1, dy / len))) * RAD2DEG)
          );

          nextPass[i] = {
            ...curW,
            position: { x: Number(nx.toFixed(2)), y: Number(ny.toFixed(2)), z: Number(nz.toFixed(2)) },
            target: { x: Number(tx.toFixed(2)), y: Number(ty.toFixed(2)), z: Number(tz.toFixed(2)) },
            elevation: Number(ny.toFixed(2)),
            agl: Number(Math.max(0, ny - ground).toFixed(2)),
            yawDeg: Number(yawDeg.toFixed(2)),
            pitchDeg: Number(pitchDeg.toFixed(2)),
          };
        }
        work = nextPass;
      }

      return {
        droneWaypoints: work,
        droneWaypointUndoStack: nextStack,
        droneFlightStatus:
          s.droneFlightStatus === 'playing' ? ('paused' as const) : s.droneFlightStatus,
        historianTourActive: false,
      };
    }),

  requestDroneCapture: (kind) =>
    set(() => ({
      droneRecorderOpen: true,
      droneCaptureRequest: { kind, seq: nextDroneCaptureSeq++ },
      ...(kind === 'start'
        ? {
            droneFlightStatus: 'recording' as const,
            droneWaypoints: [],
            droneFlightProgress: 0,
            historianTourActive: false,
          }
        : {}),
    })),

  requestDroneUpdate: (index) =>
    set((s) =>
      index < 0 || index >= s.droneWaypoints.length
        ? {}
        : {
            droneRecorderOpen: true,
            droneCaptureRequest: { kind: 'update', index, seq: nextDroneCaptureSeq++ },
          }
    ),

  requestDroneInsert: (afterIndex) =>
    set((s) =>
      afterIndex < 0 || afterIndex >= s.droneWaypoints.length
        ? {}
        : {
            droneRecorderOpen: true,
            droneCaptureRequest: { kind: 'insert', index: afterIndex, seq: nextDroneCaptureSeq++ },
          }
    ),

  commitDroneWaypoint: (wp, kind, index) =>
    set((s) => {
      if (kind === 'insert') {
        const after = typeof index === 'number' ? index : s.activeDroneWaypointIndex;
        const insertAt = Math.max(0, Math.min(s.droneWaypoints.length, after + 1));
        const inserted: DroneFlightWaypoint = { ...wp, label: `WP ${insertAt + 1}` };
        const rawNext = [
          ...s.droneWaypoints.slice(0, insertAt),
          inserted,
          ...s.droneWaypoints.slice(insertAt),
        ];
        const next = relabelDroneWaypoints(rawNext);
        return {
          droneCaptureRequest: null,
          droneWaypoints: next,
          activeDroneWaypointIndex: insertAt,
          droneFlightProgress: next.length > 1 ? insertAt / (next.length - 1) : 0,
          droneFlightStatus: s.droneFlightStatus === 'playing' ? ('paused' as const) : s.droneFlightStatus,
          recoveryNotice: null,
        };
      }
      if (kind === 'update') {
        if (typeof index !== 'number' || index < 0 || index >= s.droneWaypoints.length) {
          return { droneCaptureRequest: null };
        }
        const next = s.droneWaypoints.map((item, i) =>
          i === index ? { ...wp, id: item.id, label: item.label } : item
        );
        return {
          droneCaptureRequest: null,
          droneWaypoints: next,
          activeDroneWaypointIndex: index,
          droneFlightStatus: s.droneFlightStatus === 'playing' ? ('paused' as const) : s.droneFlightStatus,
          recoveryNotice: null,
        };
      }
      if (kind === 'start') {
        return {
          droneCaptureRequest: null,
          droneWaypoints: [{ ...wp, id: 1, label: 'Start' }],
          droneFlightStatus: 'recording' as const,
          droneFlightProgress: 0,
          activeDroneWaypointIndex: 0,
          historianTourActive: false,
          recoveryNotice: null,
        };
      }
      if (kind === 'waypoint') {
        if (s.droneWaypoints.length === 0) {
          return {
            droneCaptureRequest: null,
            droneWaypoints: [{ ...wp, label: 'Start', id: 1 }],
            droneFlightStatus: 'recording' as const,
            activeDroneWaypointIndex: 0,
          };
        }
        const next = [...s.droneWaypoints, wp];
        return {
          droneCaptureRequest: null,
          droneWaypoints: next,
          activeDroneWaypointIndex: next.length - 1,
          droneFlightStatus: 'recording' as const,
        };
      }
      // finish
      const prev = s.droneWaypoints;
      if (prev.length === 0) {
        return {
          droneCaptureRequest: null,
          droneFlightStatus: 'idle' as const,
          recoveryNotice: 'Click Start first to record a drone flight path.',
        };
      }
      const last = prev[prev.length - 1];
      const dist = Math.hypot(
        wp.position.x - last.position.x,
        wp.position.y - last.position.y,
        wp.position.z - last.position.z
      );
      if (dist < 0.25 && prev.length < 2) {
        return {
          droneCaptureRequest: null,
          droneFlightStatus: 'recording' as const,
          recoveryNotice: 'Move the drone away from Start before clicking Finish.',
        };
      }
      const next =
        dist < 0.25
          ? prev.map((item, idx) =>
              idx === prev.length - 1 ? { ...wp, id: item.id, label: 'Finish' } : item
            )
          : [...prev, { ...wp, label: 'Finish', id: prev.length + 1 }];
      return {
        droneCaptureRequest: null,
        droneWaypoints: next,
        droneFlightStatus: 'playing' as const,
        droneFlightProgress: 0,
        activeDroneWaypointIndex: 0,
        historianTourActive: false,
        recoveryNotice: null,
      };
    }),

  setDroneFlightStatus: (status) => set({ droneFlightStatus: status }),
  setDroneFlightProgress: (progress) =>
    set({ droneFlightProgress: Math.max(0, Math.min(1, progress)) }),
  setActiveDroneWaypointIndex: (index) =>
    set((s) => ({
      activeDroneWaypointIndex:
        s.droneWaypoints.length === 0
          ? 0
          : Math.max(0, Math.min(s.droneWaypoints.length - 1, index)),
    })),

  replayDroneFlight: () =>
    set((s) =>
      s.droneWaypoints.length < 2
        ? {}
        : {
            cameraMode: 'drone' as const,
            droneFlightProgress: 0,
            activeDroneWaypointIndex: 0,
            droneFlightStatus: 'playing' as const,
            historianTourActive: false,
            recoveryNotice: null,
          }
    ),

  deleteDroneWaypoint: (index) =>
    set((s) => {
      if (index < 0 || index >= s.droneWaypoints.length) return {};
      const filtered = s.droneWaypoints.filter((_, i) => i !== index);
      const next = relabelDroneWaypoints(filtered);
      const nextStatus =
        next.length === 0
          ? ('idle' as const)
          : next.length === 1
            ? ('recording' as const)
            : s.droneFlightStatus === 'playing'
              ? ('paused' as const)
              : s.droneFlightStatus;
      return {
        droneWaypoints: next,
        droneFlightStatus: nextStatus,
        droneFlightProgress: next.length < 2 ? 0 : s.droneFlightProgress,
        activeDroneWaypointIndex:
          next.length === 0 ? 0 : Math.max(0, Math.min(s.activeDroneWaypointIndex, next.length - 1)),
        droneCaptureRequest: null,
      };
    }),

  reorderDroneWaypoint: (fromIndex, toIndex) =>
    set((s) => {
      const len = s.droneWaypoints.length;
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        fromIndex >= len ||
        toIndex < 0 ||
        toIndex >= len
      ) {
        return {};
      }
      const copy = s.droneWaypoints.slice();
      const [moved] = copy.splice(fromIndex, 1);
      copy.splice(toIndex, 0, moved);
      const next = relabelDroneWaypoints(copy);
      const active = s.activeDroneWaypointIndex;
      let nextActive = active;
      if (active === fromIndex) {
        nextActive = toIndex;
      } else if (fromIndex < active && toIndex >= active) {
        nextActive = active - 1;
      } else if (fromIndex > active && toIndex <= active) {
        nextActive = active + 1;
      }
      return {
        droneWaypoints: next,
        activeDroneWaypointIndex: nextActive,
        droneFlightProgress: next.length > 1 ? nextActive / (next.length - 1) : 0,
        droneFlightStatus:
          s.droneFlightStatus === 'playing' ? ('paused' as const) : s.droneFlightStatus,
        historianTourActive: false,
        droneCaptureRequest: null,
      };
    }),

  jumpToDroneWaypoint: (index) =>
    set((s) => {
      const wp = s.droneWaypoints[index];
      if (!wp) return {};
      return {
        activeDroneWaypointIndex: index,
        droneFlightProgress:
          s.droneWaypoints.length > 1 ? index / (s.droneWaypoints.length - 1) : 0,
        droneJumpRequest: { wp, index, fromIndex: s.activeDroneWaypointIndex, seq: nextDroneJumpSeq++ },
        droneFlightStatus: s.droneFlightStatus === 'playing' ? ('paused' as const) : s.droneFlightStatus,
        historianTourActive: false,
        recoveryNotice: null,
      };
    }),

  clearDroneFlight: () =>
    set({
      droneWaypoints: [],
      droneFlightStatus: 'idle',
      droneFlightProgress: 0,
      activeDroneWaypointIndex: 0,
      droneCaptureRequest: null,
      droneJumpRequest: null,
      droneSplineEditOpen: false,
      droneSplineDragging: false,
      droneWaypointUndoStack: [],
      historianTourActive: false,
    }),

  setHistorianTourActive: (active) => set({ historianTourActive: active }),
  setHistorianMuted: (muted) => {
    saveAudioPreference(!muted);
    set({ historianMuted: muted });
  },
  setHistorianAudioBlocked: (blocked) => set({ historianAudioBlocked: blocked }),
  setHistorianChapterIndex: (idx) => set({ historianChapterIndex: Math.max(0, idx) }),
  setHistorianFeatureAudioId: (id) => set({ historianFeatureAudioId: id }),
  setWorldReady: (worldReady) => set({ worldReady }),

  setPerfStats: (stats) => set({ perfStats: stats }),
}));
