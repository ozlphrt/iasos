import { useEffect, useRef, useState } from 'react';
import {
  getUncopiedSettingsMarks,
  useIasosStore,
  type CameraMode,
  type LightingPreset,
} from '../state/useIasosStore.ts';
import {
  BUILDING_FLYOVER_TARGETS,
  buildBuildingFlyoverPath,
  directCinematicDroneWaypoints,
  HISTORIAN_TOUR_FLIGHT,
  relabelDroneWaypoints,
  type BuildingFlyoverTarget,
  type DroneFlightWaypoint,
} from '../navigation/droneFlightPath.ts';
import { buildSceneColliders } from '../navigation/collisionEngine.ts';
import { sampleTerrainHeight } from '../world/terrain.ts';
import { historianAudio } from '../audio/historianAudio.ts';
import { getLightingPresetConfig, LIGHTING_PRESET_ORDER } from '../world/sunDirection.ts';
import { captureViewportScreenshot } from '../utils/screenshotCapture.ts';

const LEGACY_SAVED_FLIGHT_KEY = 'iasos150ce.savedDroneFlight.v1';
const SAVED_FLIGHTS_KEY = 'iasos150ce.savedDroneFlights.v2';

interface SavedDroneFlight {
  id: string;
  name: string;
  waypoints: DroneFlightWaypoint[];
  savedAt: number;
}

function isValidWaypoint(w: unknown): w is DroneFlightWaypoint {
  if (!w || typeof w !== 'object') return false;
  const wp = w as Partial<DroneFlightWaypoint>;
  const okVec = (v: unknown) =>
    !!v &&
    typeof v === 'object' &&
    typeof (v as { x?: unknown }).x === 'number' &&
    Number.isFinite((v as { x: number }).x) &&
    typeof (v as { y?: unknown }).y === 'number' &&
    Number.isFinite((v as { y: number }).y) &&
    typeof (v as { z?: unknown }).z === 'number' &&
    Number.isFinite((v as { z: number }).z);
  return okVec(wp.position) && okVec(wp.target);
}

function loadSavedDroneFlights(): SavedDroneFlight[] {
  if (typeof window === 'undefined') return [];
  const parseList = (raw: string | null): SavedDroneFlight[] | null => {
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    return parsed
      .filter(
        (item): item is SavedDroneFlight =>
          !!item &&
          typeof item === 'object' &&
          typeof item.id === 'string' &&
          typeof item.name === 'string' &&
          Array.isArray(item.waypoints) &&
          item.waypoints.length >= 2 &&
          item.waypoints.every(isValidWaypoint)
      )
      .map((item) => ({
        ...item,
        waypoints: relabelDroneWaypoints(item.waypoints),
      }));
  };
  try {
    const localList = parseList(window.localStorage.getItem(SAVED_FLIGHTS_KEY));
    if (localList) return localList;
    // Migrate legacy single saved path (v1) cleanly on first load
    const rawV1 = window.localStorage.getItem(LEGACY_SAVED_FLIGHT_KEY);
    if (rawV1) {
      const parsed = JSON.parse(rawV1);
      if (Array.isArray(parsed) && parsed.length >= 2 && parsed.every(isValidWaypoint)) {
        const migrated: SavedDroneFlight[] = [
          {
            id: `path-${Date.now()}`,
            name: 'Saved Path 1',
            waypoints: relabelDroneWaypoints(parsed),
            savedAt: Date.now(),
          },
        ];
        try {
          window.localStorage.setItem(SAVED_FLIGHTS_KEY, JSON.stringify(migrated));
          window.localStorage.removeItem(LEGACY_SAVED_FLIGHT_KEY);
        } catch {
          // ignore migration write failure
        }
        return migrated;
      }
    }
  } catch {
    // fall through to sessionStorage fallback
  }
  try {
    const sessionList = parseList(window.sessionStorage.getItem(SAVED_FLIGHTS_KEY));
    if (sessionList) return sessionList;
  } catch {
    // ignore storage access errors
  }
  return [];
}

function formatStorageError(err: unknown): string {
  const name = err instanceof Error ? err.name : '';
  const msg = err instanceof Error ? err.message : String(err);
  if (name === 'QuotaExceededError' || /quota/i.test(msg)) return 'storage quota full';
  if (name === 'SecurityError' || /denied|disabled/i.test(msg)) return 'storage blocked';
  return name || 'storage error';
}

function persistSavedDroneFlights(list: SavedDroneFlight[]): {
  storage: 'local' | 'session' | 'memory';
  reason?: string;
} {
  const payload = JSON.stringify(list);
  let lastErr: unknown = null;
  try {
    window.localStorage.removeItem(LEGACY_SAVED_FLIGHT_KEY);
    window.localStorage.setItem(SAVED_FLIGHTS_KEY, payload);
    return { storage: 'local' };
  } catch (err) {
    lastErr = err;
    console.warn('[Iasos] localStorage save failed:', err);
    try {
      window.localStorage.removeItem(LEGACY_SAVED_FLIGHT_KEY);
      window.localStorage.setItem(SAVED_FLIGHTS_KEY, payload);
      return { storage: 'local' };
    } catch (retryErr) {
      lastErr = retryErr;
    }
  }
  const reason = formatStorageError(lastErr);
  try {
    window.sessionStorage.setItem(SAVED_FLIGHTS_KEY, payload);
    return { storage: 'session', reason };
  } catch {
    return { storage: 'memory', reason };
  }
}

async function copyFlightJson(waypoints: DroneFlightWaypoint[]): Promise<boolean> {
  const text = JSON.stringify(waypoints, null, 2);
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', 'true');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

function WalkIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="13" cy="4.5" r="2" />
      <path d="M9.5 11.5l3-3 2.5 2.5 3.5 1" />
      <path d="M12.5 8.5L11 14l-3.5 6" />
      <path d="M11 14l4 2.5L16.5 20" />
    </svg>
  );
}

function DroneIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="9" y="9" width="6" height="6" rx="1.5" />
      <path d="M9 10L6 7M15 10l3-3M9 14l-3 3M15 14l3 3" />
      <circle cx="5" cy="6" r="2.2" />
      <circle cx="19" cy="6" r="2.2" />
      <circle cx="5" cy="18" r="2.2" />
      <circle cx="19" cy="18" r="2.2" />
    </svg>
  );
}

function OrbitIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <ellipse cx="12" cy="12" rx="9.5" ry="4.5" transform="rotate(-24 12 12)" />
      <circle cx="19.5" cy="8.7" r="1.4" fill="currentColor" />
    </svg>
  );
}

function BoatIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 4v11" />
      <path d="M12 5l6 7h-6" />
      <path d="M3 16h18l-2 4H5l-2-4Z" />
    </svg>
  );
}

function FlyToIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polygon points="3 11 22 2 13 21 11 13 3 11" />
    </svg>
  );
}

function LightingIcon({ preset }: { preset: LightingPreset }) {
  if (preset === 'full_moon') {
    return (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
      </svg>
    );
  }
  if (preset === 'sunrise') {
    return (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 2v4M4.93 10.93l2.83 2.83M19.07 10.93l-2.83 2.83M2 18h20M7 18a5 5 0 0 1 10 0" />
      </svg>
    );
  }
  if (preset === 'late_afternoon') {
    return (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M17 18a5 5 0 0 0-10 0M2 18h20M12 9v2M4.93 10.93l1.41 1.41M19.07 10.93l-1.41 1.41M5 21h14" />
      </svg>
    );
  }
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
    </svg>
  );
}

function AudioIcon({ muted }: { muted: boolean }) {
  if (muted) {
    return (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
        <line x1="23" y1="9" x2="17" y2="15" />
        <line x1="17" y1="9" x2="23" y2="15" />
      </svg>
    );
  }
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
      <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
    </svg>
  );
}

function PlayIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true">
      <polygon points="6 4 20 12 6 20 6 4" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true">
      <rect x="6" y="4" width="4.5" height="16" rx="1" />
      <rect x="13.5" y="4" width="4.5" height="16" rx="1" />
    </svg>
  );
}

function RestartIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <polyline points="3 3 3 8 8 8" />
    </svg>
  );
}

function StopIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true">
      <rect x="5" y="5" width="14" height="14" rx="2" />
    </svg>
  );
}

function RouteIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="6" cy="18" r="2.5" />
      <circle cx="18" cy="6" r="2.5" />
      <path d="M8.5 18H13a3 3 0 0 0 3-3V9.5a2.5 2.5 0 0 0-2.5-2.5H11" />
    </svg>
  );
}

function CameraIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
      <circle cx="12" cy="13" r="4" />
    </svg>
  );
}

function CogIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3.2" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
    </svg>
  );
}

export function Hud() {
  const cameraMode = useIasosStore((s) => s.cameraMode);
  const lightingPreset = useIasosStore((s) => s.lightingPreset);
  const setLightingPreset = useIasosStore((s) => s.setLightingPreset);
  const perfLevel = useIasosStore((s) => s.perfLevel);
  const historicalLayer = useIasosStore((s) => s.historicalLayer);
  const evidenceOverlay = useIasosStore((s) => s.evidenceOverlay);
  const playerPose = useIasosStore((s) => s.playerPose);
  const shorelineMode = useIasosStore((s) => s.shorelineMode);
  const benchmark = useIasosStore((s) => s.benchmark);
  const blockedCue = useIasosStore((s) => s.blockedCue);
  const recoveryNotice = useIasosStore((s) => s.recoveryNotice);
  const pointerLocked = useIasosStore((s) => s.pointerLocked);
  const perfStats = useIasosStore((s) => s.perfStats);
  const reducedMotion = useIasosStore((s) => s.settings.reducedMotion);

  const setCameraMode = useIasosStore((s) => s.setCameraMode);
  const setShowSettings = useIasosStore((s) => s.setShowSettings);
  const showSettings = useIasosStore((s) => s.showSettings);
  const hasUncopiedChanges = useIasosStore((s) => getUncopiedSettingsMarks(s).any);
  const droneRecorderOpen = useIasosStore((s) => s.droneRecorderOpen);
  const droneSplineEditOpen = useIasosStore((s) => s.droneSplineEditOpen);
  const droneSplineEditHandle = useIasosStore((s) => s.droneSplineEditHandle);
  const droneWaypointUndoCount = useIasosStore((s) => s.droneWaypointUndoStack.length);
  const droneFlightStatus = useIasosStore((s) => s.droneFlightStatus);
  const droneWaypoints = useIasosStore((s) => s.droneWaypoints);
  const droneFlightProgress = useIasosStore((s) => s.droneFlightProgress);
  const activeDroneWaypointIndex = useIasosStore((s) => s.activeDroneWaypointIndex);
  const historianTourActive = useIasosStore((s) => s.historianTourActive);
  const historianMuted = useIasosStore((s) => s.historianMuted);
  const historianAudioBlocked = useIasosStore((s) => s.historianAudioBlocked);
  const setDroneRecorderOpen = useIasosStore((s) => s.setDroneRecorderOpen);
  const setDroneSplineEditOpen = useIasosStore((s) => s.setDroneSplineEditOpen);
  const setDroneSplineEditHandle = useIasosStore((s) => s.setDroneSplineEditHandle);
  const undoDroneWaypoints = useIasosStore((s) => s.undoDroneWaypoints);
  const moveDroneWaypointPosition = useIasosStore((s) => s.moveDroneWaypointPosition);
  const smoothDroneWaypoints = useIasosStore((s) => s.smoothDroneWaypoints);
  const requestDroneCapture = useIasosStore((s) => s.requestDroneCapture);
  const requestDroneUpdate = useIasosStore((s) => s.requestDroneUpdate);
  const requestDroneInsert = useIasosStore((s) => s.requestDroneInsert);
  const deleteDroneWaypoint = useIasosStore((s) => s.deleteDroneWaypoint);
  const reorderDroneWaypoint = useIasosStore((s) => s.reorderDroneWaypoint);
  const jumpToDroneWaypoint = useIasosStore((s) => s.jumpToDroneWaypoint);
  const setDroneFlightStatus = useIasosStore((s) => s.setDroneFlightStatus);
  const replayDroneFlight = useIasosStore((s) => s.replayDroneFlight);
  const clearDroneFlight = useIasosStore((s) => s.clearDroneFlight);
  const cancelBenchmark = useIasosStore((s) => s.cancelBenchmark);
  const setRecoveryNotice = useIasosStore((s) => s.setRecoveryNotice);

  const [savedFlights, setSavedFlights] = useState<SavedDroneFlight[]>(() => loadSavedDroneFlights());
  const [activeSavedId, setActiveSavedId] = useState<string | null>(null);
  const [pathNameInput, setPathNameInput] = useState('');
  const [flightNotice, setFlightNotice] = useState('');
  const [buildingsOpen, setBuildingsOpen] = useState(false);
  const [activeFlyoverId, setActiveFlyoverId] = useState<string | null>(null);
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [lightingMenuOpen, setLightingMenuOpen] = useState(false);
  const [capturingPhoto, setCapturingPhoto] = useState(false);
  const [shutterFlash, setShutterFlash] = useState(false);
  const [photoToast, setPhotoToast] = useState<string | null>(null);
  const shutterTimerRef = useRef<number | null>(null);
  const photoToastTimerRef = useRef<number | null>(null);
  const modeMenuRef = useRef<HTMLDivElement>(null);
  const lightingMenuRef = useRef<HTMLDivElement>(null);
  const wpListRef = useRef<HTMLDivElement>(null);
  const [wpDrag, setWpDrag] = useState<{ startIdx: number; dropIdx: number } | null>(null);
  const wpDragRef = useRef<{
    startIdx: number;
    dropIdx: number;
    startY: number;
    currentY: number;
    active: boolean;
    pointerId: number;
    timer: number | null;
    raf: number | null;
  } | null>(null);
  const suppressWpClickRef = useRef(false);

  const computeWpDropIdx = (clientY: number, startIdx: number): number => {
    const listEl = wpListRef.current;
    if (!listEl) return startIdx;
    const rows = listEl.querySelectorAll<HTMLElement>('.drone-wp-row');
    if (rows.length === 0) return startIdx;
    let rawSlot = rows.length;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i].getBoundingClientRect();
      if (clientY < r.top + r.height * 0.5) {
        rawSlot = i;
        break;
      }
    }
    const target = rawSlot > startIdx ? rawSlot - 1 : rawSlot;
    return Math.max(0, Math.min(rows.length - 1, target));
  };

  const cleanupWpDragListenersRef = useRef<(() => void) | null>(null);

  const endWpDrag = (commit: boolean) => {
    const d = wpDragRef.current;
    if (!d) return;
    if (d.timer !== null) window.clearTimeout(d.timer);
    if (d.raf !== null) window.cancelAnimationFrame(d.raf);
    cleanupWpDragListenersRef.current?.();
    cleanupWpDragListenersRef.current = null;
    wpDragRef.current = null;
    setWpDrag(null);

    if (d.active) {
      suppressWpClickRef.current = true;
      window.setTimeout(() => {
        suppressWpClickRef.current = false;
      }, 50);
      if (commit && d.dropIdx !== d.startIdx) {
        const movedWp = useIasosStore.getState().droneWaypoints[d.startIdx];
        reorderDroneWaypoint(d.startIdx, d.dropIdx);
        if (movedWp) {
          setFlightNotice(`Moved ${movedWp.label} → #${String(d.dropIdx + 1).padStart(2, '0')}`);
        }
      }
    }
  };

  useEffect(() => {
    return () => {
      endWpDrag(false);
      if (shutterTimerRef.current !== null) window.clearTimeout(shutterTimerRef.current);
      if (photoToastTimerRef.current !== null) window.clearTimeout(photoToastTimerRef.current);
    };
  }, []);

  const showPhotoToast = (msg: string) => {
    setPhotoToast(msg);
    if (photoToastTimerRef.current !== null) {
      window.clearTimeout(photoToastTimerRef.current);
    }
    photoToastTimerRef.current = window.setTimeout(() => {
      setPhotoToast(null);
      photoToastTimerRef.current = null;
    }, 2600);
  };

  const handleTakePhoto = async () => {
    if (capturingPhoto) return;
    setModeMenuOpen(false);
    setLightingMenuOpen(false);
    setCapturingPhoto(true);
    try {
      const res = await captureViewportScreenshot({
        lightingPreset,
        cameraMode,
        district: playerPose.district,
      });
      if (res.ok && res.filename) {
        if (!reducedMotion) {
          setShutterFlash(true);
          if (shutterTimerRef.current !== null) {
            window.clearTimeout(shutterTimerRef.current);
          }
          shutterTimerRef.current = window.setTimeout(() => {
            setShutterFlash(false);
            shutterTimerRef.current = null;
          }, 200);
        }
        showPhotoToast(`Saved ${res.filename}`);
      } else {
        showPhotoToast('Photo capture failed');
      }
    } finally {
      setCapturingPhoto(false);
    }
  };

  const activateWpDrag = () => {
    const d = wpDragRef.current;
    if (!d || d.active) return;
    d.active = true;
    suppressWpClickRef.current = true;
    d.dropIdx = computeWpDropIdx(d.currentY, d.startIdx);
    setWpDrag({ startIdx: d.startIdx, dropIdx: d.dropIdx });

    const stepAutoScroll = () => {
      const cur = wpDragRef.current;
      const listEl = wpListRef.current;
      if (!cur || !cur.active || !listEl) return;
      const rect = listEl.getBoundingClientRect();
      const edge = 32;
      let delta = 0;
      if (cur.currentY < rect.top + edge) {
        delta = -Math.ceil(((rect.top + edge - cur.currentY) / edge) * 9);
      } else if (cur.currentY > rect.bottom - edge) {
        delta = Math.ceil(((cur.currentY - (rect.bottom - edge)) / edge) * 9);
      }
      if (delta !== 0) {
        listEl.scrollTop += delta;
        const nextDrop = computeWpDropIdx(cur.currentY, cur.startIdx);
        if (nextDrop !== cur.dropIdx) {
          cur.dropIdx = nextDrop;
          setWpDrag({ startIdx: cur.startIdx, dropIdx: nextDrop });
        }
      }
      cur.raf = window.requestAnimationFrame(stepAutoScroll);
    };
    d.raf = window.requestAnimationFrame(stepAutoScroll);
  };

  const onWpRowPointerDown = (idx: number) => (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || !e.isPrimary) return;
    if (droneFlightStatus === 'playing' || droneWaypoints.length < 2) return;
    if ((e.target as HTMLElement).closest('.drone-wp-act')) return;
    if (e.pointerType === 'mouse') {
      e.preventDefault();
    }
    suppressWpClickRef.current = false;
    endWpDrag(false);

    const onGrip = Boolean((e.target as HTMLElement).closest('.drone-wp-drag'));
    const timer = window.setTimeout(() => {
      activateWpDrag();
    }, 160);

    const dragObj: {
      startIdx: number;
      dropIdx: number;
      startY: number;
      currentY: number;
      active: boolean;
      pointerId: number;
      timer: number | null;
      raf: number | null;
    } = {
      startIdx: idx,
      dropIdx: idx,
      startY: e.clientY,
      currentY: e.clientY,
      active: false,
      pointerId: e.pointerId,
      timer,
      raf: null,
    };
    wpDragRef.current = dragObj;

    const matchPointer = (ev: PointerEvent) =>
      ev.pointerType === 'mouse' || ev.pointerId === dragObj.pointerId;

    const onMove = (ev: PointerEvent) => {
      const cur = wpDragRef.current;
      if (!cur || !matchPointer(ev)) return;
      cur.currentY = ev.clientY;
      if (!cur.active && Math.abs(ev.clientY - cur.startY) >= 5) {
        if (cur.timer !== null) {
          window.clearTimeout(cur.timer);
          cur.timer = null;
        }
        activateWpDrag();
      }
      if (cur.active) {
        ev.preventDefault();
        ev.stopPropagation();
        const nextDrop = computeWpDropIdx(ev.clientY, cur.startIdx);
        if (nextDrop !== cur.dropIdx) {
          cur.dropIdx = nextDrop;
          setWpDrag({ startIdx: cur.startIdx, dropIdx: nextDrop });
        }
      }
    };
    const onUp = (ev: PointerEvent) => {
      const cur = wpDragRef.current;
      if (!cur || !matchPointer(ev)) return;
      if (cur.active) {
        ev.preventDefault();
        ev.stopPropagation();
      }
      endWpDrag(true);
    };
    const onMouseUpFallback = (ev: MouseEvent) => {
      const cur = wpDragRef.current;
      if (!cur || ev.button !== 0) return;
      if (cur.active) {
        ev.preventDefault();
        ev.stopPropagation();
      }
      endWpDrag(true);
    };
    const onCancel = (ev: PointerEvent) => {
      const cur = wpDragRef.current;
      if (!cur || !matchPointer(ev)) return;
      endWpDrag(false);
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        endWpDrag(false);
      }
    };

    window.addEventListener('pointermove', onMove, { passive: false, capture: true });
    window.addEventListener('pointerup', onUp, { capture: true });
    window.addEventListener('mouseup', onMouseUpFallback, { capture: true });
    window.addEventListener('pointercancel', onCancel, { capture: true });
    window.addEventListener('keydown', onKeyDown, { capture: true });
    cleanupWpDragListenersRef.current = () => {
      window.removeEventListener('pointermove', onMove, { capture: true });
      window.removeEventListener('pointerup', onUp, { capture: true });
      window.removeEventListener('mouseup', onMouseUpFallback, { capture: true });
      window.removeEventListener('pointercancel', onCancel, { capture: true });
      window.removeEventListener('keydown', onKeyDown, { capture: true });
    };

    if (onGrip) {
      e.preventDefault();
      e.stopPropagation();
      if (dragObj.timer !== null) {
        window.clearTimeout(dragObj.timer);
        dragObj.timer = null;
      }
      activateWpDrag();
    }
  };

  useEffect(() => {
    if (!modeMenuOpen && !lightingMenuOpen) return;
    const onOutside = (e: MouseEvent | TouchEvent) => {
      if (modeMenuOpen && modeMenuRef.current && !modeMenuRef.current.contains(e.target as Node)) {
        setModeMenuOpen(false);
      }
      if (
        lightingMenuOpen &&
        lightingMenuRef.current &&
        !lightingMenuRef.current.contains(e.target as Node)
      ) {
        setLightingMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setModeMenuOpen(false);
        setLightingMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('touchstart', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('touchstart', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [modeMenuOpen, lightingMenuOpen]);

  useEffect(() => {
    if (!droneRecorderOpen || !wpListRef.current || wpDrag) return;
    const activeEl = wpListRef.current.querySelector('.drone-wp-row.active');
    if (activeEl instanceof HTMLElement) {
      activeEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [activeDroneWaypointIndex, droneRecorderOpen, wpDrag]);

  useEffect(() => {
    if (droneFlightStatus !== 'playing' && activeFlyoverId !== null) {
      setActiveFlyoverId(null);
    }
  }, [droneFlightStatus, activeFlyoverId]);

  useEffect(() => {
    if (!flightNotice) return;
    const t = window.setTimeout(() => setFlightNotice(''), 3000);
    return () => window.clearTimeout(t);
  }, [flightNotice]);

  const isFlyoverPath = droneWaypoints[0]?.label === 'Flyover Start';

  const activeSaved = savedFlights.find((p) => p.id === activeSavedId) ?? savedFlights[0] ?? null;
  const savedFlightAvailable =
    savedFlights.length > 0 ||
    (droneWaypoints.length >= 2 && droneWaypoints !== HISTORIAN_TOUR_FLIGHT && !isFlyoverPath);
  const savedFlightCount = activeSaved ? activeSaved.waypoints.length : droneWaypoints.length;
  const isTourPlaying =
    (historianTourActive && droneFlightStatus === 'playing') ||
    (cameraMode === 'drone' &&
      droneFlightStatus === 'playing' &&
      droneWaypoints === HISTORIAN_TOUR_FLIGHT);
  const isTourPaused =
    !isTourPlaying &&
    droneFlightStatus === 'paused' &&
    droneWaypoints === HISTORIAN_TOUR_FLIGHT &&
    historianAudio.isTourPaused();
  const isFlyingSaved =
    !isTourPlaying &&
    !isFlyoverPath &&
    cameraMode === 'drone' &&
    droneFlightStatus === 'playing' &&
    droneWaypoints !== HISTORIAN_TOUR_FLIGHT;

  const flyToBuilding = (b: BuildingFlyoverTarget) => {
    if (activeFlyoverId === b.id && droneFlightStatus === 'playing' && isFlyoverPath) {
      useIasosStore.getState().setDroneFlightStatus('idle');
      setActiveFlyoverId(null);
      return;
    }
    if (isTourPlaying) {
      historianAudio.pauseTour();
    }
    const startY = cameraMode === 'drone' || cameraMode === 'orbit' ? playerPose.y : playerPose.y + 2.2;
    const path = buildBuildingFlyoverPath(
      { x: playerPose.x, y: startY, z: playerPose.z },
      b,
      { yawDeg: playerPose.yawDeg, pitchDeg: playerPose.pitchDeg }
    );
    setActiveFlyoverId(b.id);
    setBuildingsOpen(false);
    useIasosStore.setState({
      started: true,
      cameraMode: 'drone',
      showMap: false,
      selectedFeatureId: null,
      tooltipFeature: null,
      droneWaypoints: path,
      droneFlightProgress: 0,
      droneFlightStatus: 'playing',
      historianTourActive: false,
      recoveryNotice: null,
    });
  };

  const toggleMode = (m: CameraMode) => {
    if (isTourPlaying) {
      historianAudio.pauseTour();
      useIasosStore.setState({
        droneFlightStatus: 'paused',
        historianTourActive: false,
      });
    }
    setCameraMode(m);
  };

  const restartGrandTour = () => {
    useIasosStore.setState({
      started: true,
      cameraMode: 'drone',
      showMap: false,
      selectedFeatureId: null,
      tooltipFeature: null,
      droneWaypoints: HISTORIAN_TOUR_FLIGHT,
      droneFlightProgress: 0,
      droneFlightStatus: 'playing',
      historianTourActive: true,
      historianChapterIndex: 0,
      recoveryNotice: null,
    });
    historianAudio.startTour(0, true);
  };

  const launchGrandTour = () => {
    if (isTourPlaying) {
      historianAudio.pauseTour();
      useIasosStore.setState({
        droneFlightStatus: 'paused',
        historianTourActive: false,
      });
      return;
    }
    if (isTourPaused) {
      useIasosStore.setState({
        started: true,
        cameraMode: 'drone',
        showMap: false,
        selectedFeatureId: null,
        tooltipFeature: null,
        droneWaypoints: HISTORIAN_TOUR_FLIGHT,
        droneFlightStatus: 'playing',
        historianTourActive: true,
        recoveryNotice: null,
      });
      historianAudio.resumeTour(true);
      return;
    }
    restartGrandTour();
  };

  const launchSavedFlight = () => {
    const path = activeSaved
      ? activeSaved.waypoints
      : droneWaypoints !== HISTORIAN_TOUR_FLIGHT
        ? droneWaypoints
        : [];
    if (path.length < 2) return;
    if (isFlyingSaved) {
      useIasosStore.getState().setDroneFlightStatus('idle');
      return;
    }
    historianAudio.stopAll();
    useIasosStore.setState({
      started: true,
      cameraMode: 'drone',
      showMap: false,
      selectedFeatureId: null,
      tooltipFeature: null,
      droneWaypoints: path,
      droneFlightProgress: 0,
      droneFlightStatus: 'playing',
      historianTourActive: false,
      recoveryNotice: null,
    });
  };

  const currentLightingCfg = getLightingPresetConfig(lightingPreset);

  return (
    <>
      <header className="hud-top">
        <div className="hud-controls">
          <div className="mode-dropdown" ref={lightingMenuRef}>
            <button
              type="button"
              className={`hud-btn mode-dropdown-trigger${lightingMenuOpen ? ' active' : ''}`}
              onClick={() => {
                setLightingMenuOpen((v) => !v);
                setModeMenuOpen(false);
              }}
              aria-haspopup="menu"
              aria-expanded={lightingMenuOpen}
              aria-label={`Lighting preset: ${currentLightingCfg.label}`}
              title={`Lighting: ${currentLightingCfg.label}`}
            >
              <LightingIcon preset={lightingPreset} />
              <span className={`mode-dropdown-caret${lightingMenuOpen ? ' open' : ''}`} aria-hidden="true">▾</span>
            </button>
            {lightingMenuOpen && (
              <div className="mode-dropdown-menu" role="menu" aria-label="Lighting preset">
                {LIGHTING_PRESET_ORDER.map((preset) => {
                  const cfg = getLightingPresetConfig(preset);
                  const isActive = lightingPreset === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      role="menuitemradio"
                      aria-checked={isActive}
                      className={`mode-dropdown-item${isActive ? ' active' : ''}`}
                      onClick={() => {
                        setLightingPreset(preset);
                        setLightingMenuOpen(false);
                      }}
                    >
                      <LightingIcon preset={preset} />
                      <span>{cfg.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="mode-dropdown" ref={modeMenuRef}>
            {(() => {
              const modeMeta: Record<CameraMode, { short: string; label: string; hint?: string }> = {
                walk: { short: 'Walk', label: 'Walk mode' },
                drone: { short: 'Drone', label: 'Drone mode' },
                orbit: { short: 'Orbit', label: 'Orbit mode', hint: 'Ctrl+O' },
                boat: { short: 'Boat', label: 'Boat cruise' },
              };
              const renderIcon = (m: CameraMode) =>
                m === 'walk' ? <WalkIcon /> : m === 'drone' ? <DroneIcon /> : m === 'orbit' ? <OrbitIcon /> : <BoatIcon />;
              const current = modeMeta[cameraMode];
              return (
                <>
                  <button
                    type="button"
                    className={`hud-btn mode-dropdown-trigger${modeMenuOpen ? ' active' : ''}`}
                    onClick={() => {
                      setModeMenuOpen((v) => !v);
                      setLightingMenuOpen(false);
                    }}
                    aria-haspopup="menu"
                    aria-expanded={modeMenuOpen}
                    aria-label={`Camera mode: ${current.label}`}
                    title={`Camera mode: ${current.label}`}
                  >
                    {renderIcon(cameraMode)}
                    <span className={`mode-dropdown-caret${modeMenuOpen ? ' open' : ''}`} aria-hidden="true">▾</span>
                  </button>
                  {modeMenuOpen && (
                    <div className="mode-dropdown-menu" role="menu" aria-label="Camera mode">
                      {(['walk', 'drone', 'orbit', 'boat'] as CameraMode[]).map((m) => {
                        const info = modeMeta[m];
                        const isActive = cameraMode === m;
                        return (
                          <button
                            key={m}
                            type="button"
                            role="menuitemradio"
                            aria-checked={isActive}
                            className={`mode-dropdown-item${isActive ? ' active' : ''}`}
                            onClick={() => {
                              toggleMode(m);
                              setModeMenuOpen(false);
                            }}
                          >
                            {renderIcon(m)}
                            <span>{info.label}</span>
                            {info.hint && <span className="mode-dropdown-hint">{info.hint}</span>}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              );
            })()}
          </div>

          <button
            type="button"
            className={`hud-btn hud-audio-btn${historianMuted ? ' muted' : historianAudioBlocked && isTourPlaying ? ' needs-tap' : ' on'}`}
            onClick={(e) => {
              e.currentTarget.blur();
              historianAudio.toggleAudioFromButton();
            }}
            aria-pressed={!historianMuted}
            aria-label={
              historianMuted
                ? 'Audio Off — tap to enable narration'
                : historianAudioBlocked && isTourPlaying
                  ? 'Tap to unlock tour audio'
                  : 'Audio On — tap to mute narration'
            }
            title={
              historianMuted
                ? 'Turn Tour narration audio on (saved across sessions)'
                : historianAudioBlocked && isTourPlaying
                  ? 'Tap to enable browser audio playback for the Tour'
                  : 'Mute Tour narration audio (saved across sessions)'
            }
          >
            <AudioIcon muted={historianMuted} />
            {!historianMuted && historianAudioBlocked && isTourPlaying && (
              <span className="audio-tap-dot" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            className={`hud-btn hud-fly-btn ${isTourPlaying ? 'active' : ''}`}
            onClick={(e) => {
              e.currentTarget.blur();
              launchGrandTour();
            }}
            aria-label={
              isTourPlaying
                ? 'Pause Grand Tour'
                : isTourPaused
                  ? 'Resume Grand Tour'
                  : 'Start Grand Tour'
            }
            title={
              isTourPlaying
                ? 'Pause narrated historian tour (Space)'
                : isTourPaused
                  ? 'Resume narrated historian tour from where you paused (Space)'
                  : 'Start narrated historian tour across ancient & Byzantine Iasos'
            }
          >
            {isTourPlaying ? <PauseIcon /> : <PlayIcon />}
          </button>

          {isTourPaused && (
            <button
              type="button"
              className="hud-btn hud-icon-btn hud-restart-btn"
              onClick={restartGrandTour}
              title="Restart tour from beginning"
              aria-label="Restart tour from beginning"
            >
              <RestartIcon />
            </button>
          )}

          {savedFlightAvailable && (
            <button
              type="button"
              className={`hud-btn hud-icon-btn hud-saved-btn ${isFlyingSaved ? 'active' : ''}`}
              onClick={launchSavedFlight}
              aria-label={
                isFlyingSaved
                  ? 'Stop flying saved drone path'
                  : `Fly saved drone path (${savedFlightCount} points)`
              }
              title={
                isFlyingSaved
                  ? 'Stop flying saved drone path'
                  : `Fly saved drone path (${savedFlightCount} points)`
              }
            >
              {isFlyingSaved ? <StopIcon /> : <RouteIcon />}
            </button>
          )}

          <button
            type="button"
            className={`hud-btn hud-icon-btn ${buildingsOpen || (activeFlyoverId !== null && droneFlightStatus === 'playing' && isFlyoverPath) ? 'active' : ''}`}
            onClick={() => setBuildingsOpen((v) => !v)}
            title="Fly to a building"
            aria-label="Fly to a building"
            aria-expanded={buildingsOpen}
          >
            <FlyToIcon />
          </button>

          <button
            type="button"
            className={`hud-btn hud-icon-btn hud-camera-btn${capturingPhoto ? ' active' : ''}`}
            onClick={(e) => {
              e.currentTarget.blur();
              void handleTakePhoto();
            }}
            disabled={capturingPhoto}
            title="Take photo (saves HUD-free PNG to Downloads)"
            aria-label="Take photo"
          >
            <CameraIcon />
          </button>

          <button
            className="hud-btn hud-icon-btn"
            onClick={() => setShowSettings(!showSettings)}
            title={hasUncopiedChanges ? 'Settings (uncopied changes)' : 'Settings'}
            aria-label={hasUncopiedChanges ? 'Settings (uncopied changes)' : 'Settings'}
            aria-expanded={showSettings}
            aria-controls="settings-dock"
          >
            <CogIcon />
            {hasUncopiedChanges && <span className="cog-dirty-dot" aria-hidden="true" />}
          </button>
        </div>
      </header>

      {!historianMuted && historianAudioBlocked && isTourPlaying && (
        <div className="narration-prompt-bar" role="status" aria-live="polite">
          <button
            type="button"
            className="hud-btn enable-narration-btn"
            onClick={(e) => {
              e.currentTarget.blur();
              historianAudio.unlockFromUserGesture();
            }}
            aria-label="Enable Narration"
          >
            <AudioIcon muted={false} />
            <span>Enable Narration</span>
          </button>
        </div>
      )}

      {buildingsOpen && !((cameraMode === 'drone' || cameraMode === 'orbit') && droneRecorderOpen) && (
        <nav className="building-fly-menu" aria-label="Fly to building">
          <div className="building-fly-header">
            <strong>Buildings</strong>
            <button
              type="button"
              className="building-fly-close"
              onClick={() => setBuildingsOpen(false)}
              aria-label="Close buildings list"
              title="Close"
            >
              ×
            </button>
          </div>
          <div className="building-fly-list">
            {BUILDING_FLYOVER_TARGETS.map((b) => {
              const isActive =
                activeFlyoverId === b.id && droneFlightStatus === 'playing' && isFlyoverPath;
              return (
                <button
                  key={b.id}
                  type="button"
                  className={`building-fly-item ${isActive ? 'active' : ''}`}
                  onClick={() => flyToBuilding(b)}
                  title={isActive ? `Stop flying over ${b.label}` : `Fly drone over ${b.label}`}
                >
                  <span>{b.label}</span>
                  {isActive && <span className="building-fly-dot" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {(cameraMode === 'drone' || cameraMode === 'orbit') && droneRecorderOpen && (
        <section className="drone-recorder-panel" aria-label="Drone flight recorder">
          <div className="drone-rec-header">
            <strong>Drone Path</strong>
            <span className="drone-rec-status">
              {flightNotice ||
                (droneFlightStatus === 'playing'
                  ? `Flying ${Math.round(droneFlightProgress * 100)}%`
                  : droneFlightStatus === 'paused'
                    ? 'Paused'
                    : droneWaypoints.length > 0
                      ? `${droneWaypoints.length} pts`
                      : 'Ready')}
            </span>
            <button
              type="button"
              className="drone-rec-close"
              onClick={() => setDroneRecorderOpen(false)}
              aria-label="Close drone path recorder"
              title="Close recorder"
            >
              ×
            </button>
          </div>

          <div className="drone-rec-actions">
            <button
              type="button"
              className="drone-rec-btn primary"
              onClick={() => requestDroneCapture('start')}
              disabled={droneFlightStatus === 'playing'}
            >
              Start
            </button>
            <button
              type="button"
              className="drone-rec-btn"
              onClick={() => requestDroneCapture('waypoint')}
              disabled={droneWaypoints.length === 0 || droneFlightStatus === 'playing'}
            >
              + WP
            </button>
            <button
              type="button"
              className="drone-rec-btn"
              onClick={() => {
                requestDroneInsert(activeDroneWaypointIndex);
                setFlightNotice(`Inserted WP after #${String(activeDroneWaypointIndex + 1).padStart(2, '0')}`);
              }}
              disabled={droneWaypoints.length === 0 || droneFlightStatus === 'playing'}
              title="Insert current camera view after the active waypoint"
            >
              Insert WP
            </button>
            <button
              type="button"
              className="drone-rec-btn finish"
              onClick={() => requestDroneCapture('finish')}
              disabled={droneWaypoints.length === 0 || droneFlightStatus === 'playing'}
            >
              Finish
            </button>
          </div>

          <div className="drone-rec-actions">
            <button
              type="button"
              className={`drone-rec-btn spline${droneSplineEditOpen ? ' active' : ''}`}
              aria-pressed={droneSplineEditOpen}
              disabled={droneWaypoints.length < 2 || droneFlightStatus === 'playing'}
              title="Show and edit 3D camera motion spline and waypoint handles"
              onClick={() => {
                const next = !droneSplineEditOpen;
                setDroneSplineEditOpen(next);
                setFlightNotice(next ? '3D spline editor active' : '3D spline editor hidden');
              }}
            >
              {droneSplineEditOpen ? 'Hide Spline' : 'Edit Spline'}
            </button>
          </div>

          {droneSplineEditOpen && droneWaypoints.length >= 2 && (() => {
            const safeIdx = Math.max(0, Math.min(activeDroneWaypointIndex, droneWaypoints.length - 1));
            const curWp = droneWaypoints[safeIdx];
            return (
              <div className="drone-spline-bar" aria-label="Camera motion spline editor">
                <div className="drone-spline-row">
                  <div className="drone-spline-seg" role="group" aria-label="Gizmo handle">
                    <button
                      type="button"
                      className={`drone-spline-btn${droneSplineEditHandle === 'position' ? ' active' : ''}`}
                      onClick={() => setDroneSplineEditHandle('position')}
                      title="Drag camera position node"
                    >
                      Pos
                    </button>
                    <button
                      type="button"
                      className={`drone-spline-btn${droneSplineEditHandle === 'target' ? ' active' : ''}`}
                      onClick={() => setDroneSplineEditHandle('target')}
                      title="Drag camera aim target"
                    >
                      Aim
                    </button>
                  </div>
                  <button
                    type="button"
                    className="drone-spline-btn"
                    disabled={droneWaypoints.length < 3}
                    onClick={() => {
                      smoothDroneWaypoints(0.45, 1);
                      setFlightNotice('Smoothed spline');
                    }}
                    title="Smooth interior waypoints and camera targets (keeps Start & Finish pinned)"
                  >
                    Smooth
                  </button>
                  <button
                    type="button"
                    className="drone-spline-btn"
                    disabled={droneWaypointUndoCount === 0}
                    onClick={() => {
                      undoDroneWaypoints();
                      setFlightNotice('Undid spline edit');
                    }}
                    title="Undo last spline edit"
                  >
                    Undo
                  </button>
                  <button
                    type="button"
                    className="drone-spline-btn"
                    onClick={() => {
                      if (!curWp) return;
                      moveDroneWaypointPosition(safeIdx, {
                        ...curWp.position,
                        y: curWp.position.y - 1,
                      }, true);
                    }}
                    title="Lower active waypoint by 1 m"
                  >
                    -1m
                  </button>
                  <button
                    type="button"
                    className="drone-spline-btn"
                    onClick={() => {
                      if (!curWp) return;
                      moveDroneWaypointPosition(safeIdx, {
                        ...curWp.position,
                        y: curWp.position.y + 1,
                      }, true);
                    }}
                    title="Raise active waypoint by 1 m"
                  >
                    +1m
                  </button>
                </div>
                {curWp && (
                  <div className="drone-spline-readout">
                    <span>
                      #{String(safeIdx + 1).padStart(2, '0')} · {curWp.position.x.toFixed(1)}, {curWp.position.y.toFixed(1)}, {curWp.position.z.toFixed(1)}
                    </span>
                    <span className="drone-spline-hint">Click 3D node · Drag arrows</span>
                  </div>
                )}
              </div>
            );
          })()}

          {droneWaypoints.length > 0 && (
            <div className={`drone-wp-list${wpDrag ? ' is-dragging' : ''}`} role="list" ref={wpListRef}>
              {droneWaypoints.map((wp, idx) => {
                const isActive = idx === activeDroneWaypointIndex;
                const isDragging = wpDrag?.startIdx === idx;
                const isDropBefore =
                  wpDrag !== null && wpDrag.dropIdx < wpDrag.startIdx && idx === wpDrag.dropIdx;
                const isDropAfter =
                  wpDrag !== null && wpDrag.dropIdx > wpDrag.startIdx && idx === wpDrag.dropIdx;
                const canDrag = droneFlightStatus !== 'playing' && droneWaypoints.length >= 2;
                return (
                  <div
                    key={`${wp.id}-${idx}`}
                    className={`drone-wp-row${isActive ? ' active' : ''}${isDragging ? ' dragging' : ''}${isDropBefore ? ' drop-before' : ''}${isDropAfter ? ' drop-after' : ''}`}
                    role="listitem"
                    draggable={false}
                    onPointerDown={onWpRowPointerDown(idx)}
                  >
                    <span
                      className={`drone-wp-drag${canDrag ? '' : ' disabled'}`}
                      aria-hidden="true"
                      title={canDrag ? 'Hold and drag to reorder' : undefined}
                    >
                      <svg width="10" height="14" viewBox="0 0 10 14" fill="currentColor">
                        <circle cx="3" cy="2.5" r="1.25" />
                        <circle cx="7" cy="2.5" r="1.25" />
                        <circle cx="3" cy="7" r="1.25" />
                        <circle cx="7" cy="7" r="1.25" />
                        <circle cx="3" cy="11.5" r="1.25" />
                        <circle cx="7" cy="11.5" r="1.25" />
                      </svg>
                    </span>
                    <button
                      type="button"
                      className="drone-wp-go"
                      draggable={false}
                      aria-current={isActive ? 'step' : undefined}
                      onClick={() => {
                        if (suppressWpClickRef.current) {
                          suppressWpClickRef.current = false;
                          return;
                        }
                        jumpToDroneWaypoint(idx);
                        setFlightNotice(`Flying to ${wp.label}`);
                      }}
                      title={`Fly to ${wp.label} (${wp.elevation.toFixed(1)} m) · Hold & drag to reorder`}
                    >
                      <span className="drone-wp-num">{String(idx + 1).padStart(2, '0')}</span>
                      {wp.label}
                    </button>
                    <button
                      type="button"
                      className="drone-wp-act insert"
                      onClick={() => {
                        requestDroneInsert(idx);
                        setFlightNotice(`Inserted WP after ${wp.label}`);
                      }}
                      disabled={droneFlightStatus === 'playing'}
                      title={`Insert current camera view after ${wp.label}`}
                      aria-label={`Insert waypoint after ${wp.label}`}
                    >
                      +
                    </button>
                    <button
                      type="button"
                      className="drone-wp-act"
                      onClick={() => {
                        requestDroneUpdate(idx);
                        setFlightNotice(`Updated ${wp.label}`);
                      }}
                      disabled={droneFlightStatus === 'playing'}
                      title="Update to current camera view"
                      aria-label={`Update ${wp.label} to current camera view`}
                    >
                      ↻
                    </button>
                    <button
                      type="button"
                      className="drone-wp-act danger"
                      onClick={() => {
                        deleteDroneWaypoint(idx);
                        setFlightNotice(`Removed ${wp.label}`);
                      }}
                      disabled={droneFlightStatus === 'playing'}
                      title={`Delete ${wp.label}`}
                      aria-label={`Delete ${wp.label}`}
                    >
                      ×
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {droneWaypoints.length === 1 && (
            <div className="drone-rec-actions">
              <button type="button" className="drone-rec-btn" onClick={clearDroneFlight}>
                Clear
              </button>
            </div>
          )}

          {droneWaypoints.length >= 2 && (
            <>
              <div className="drone-flight-bar" aria-hidden="true">
                <div
                  className="drone-flight-fill"
                  style={{ width: `${Math.round(droneFlightProgress * 100)}%` }}
                />
              </div>
              <div className="drone-rec-actions">
                {droneFlightStatus === 'playing' ? (
                  <button type="button" className="drone-rec-btn" onClick={() => setDroneFlightStatus('paused')}>
                    Pause
                  </button>
                ) : droneFlightStatus === 'paused' ? (
                  <button type="button" className="drone-rec-btn primary" onClick={() => setDroneFlightStatus('playing')}>
                    Resume
                  </button>
                ) : (
                  <button
                    type="button"
                    className="drone-rec-btn primary"
                    title="Plays with Cinematic Director smoothing and obstacle avoidance"
                    onClick={() => {
                      if (cameraMode !== 'drone') setCameraMode('drone');
                      replayDroneFlight();
                    }}
                  >
                    {droneFlightStatus === 'finished' ? 'Replay' : 'Fly Path'}
                  </button>
                )}
                {(droneFlightStatus === 'playing' || droneFlightStatus === 'paused') && (
                  <button type="button" className="drone-rec-btn" onClick={() => setDroneFlightStatus('idle')}>
                    Stop
                  </button>
                )}
                <button type="button" className="drone-rec-btn" onClick={clearDroneFlight}>
                  Clear
                </button>
              </div>
              <div className="drone-save-row">
                <input
                  type="text"
                  className="drone-save-input"
                  placeholder={`Path ${savedFlights.length + 1}`}
                  value={pathNameInput}
                  onChange={(e) => setPathNameInput(e.target.value)}
                  aria-label="Fly path name"
                />
                <button
                  type="button"
                  className="drone-rec-btn"
                  onClick={() => {
                    const trimmed = pathNameInput.trim();
                    const nextNum = savedFlights.length + 1;
                    const name = trimmed || `Path ${nextNum}`;
                    const existing = savedFlights.find(
                      (p) => p.name.toLowerCase() === name.toLowerCase()
                    );
                    const entry: SavedDroneFlight = existing
                      ? { ...existing, name, waypoints: droneWaypoints, savedAt: Date.now() }
                      : { id: `path-${Date.now()}`, name, waypoints: droneWaypoints, savedAt: Date.now() };
                    const nextList = [entry, ...savedFlights.filter((p) => p.id !== entry.id)];
                    const res = persistSavedDroneFlights(nextList);
                    setSavedFlights(nextList);
                    setActiveSavedId(entry.id);
                    setPathNameInput('');
                    setFlightNotice(
                      res.storage === 'local'
                        ? `Saved "${name}"`
                        : `Saved "${name}" (session only: ${res.reason})`
                    );
                  }}
                >
                  Save
                </button>
                <button
                  type="button"
                  className="drone-rec-btn"
                  title="Copy directed collision-free path JSON"
                  onClick={async () => {
                    const directed = directCinematicDroneWaypoints(
                      droneWaypoints,
                      buildSceneColliders(historicalLayer),
                      sampleTerrainHeight
                    );
                    const ok = await copyFlightJson(directed);
                    setFlightNotice(ok ? 'Copied JSON' : 'Copy failed');
                  }}
                >
                  Copy
                </button>
              </div>
            </>
          )}

          {savedFlights.length > 0 && (
            <div className="drone-saved-section">
              <div className="drone-saved-title">Saved Paths ({savedFlights.length})</div>
              <div className="drone-saved-list" role="list">
                {savedFlights.map((p) => (
                  <div key={p.id} className="drone-wp-row" role="listitem">
                    <button
                      type="button"
                      className="drone-wp-go"
                      onClick={() => {
                        setActiveSavedId(p.id);
                        setPathNameInput(p.name);
                        useIasosStore.setState({
                          droneWaypoints: p.waypoints,
                          droneFlightStatus: 'idle',
                          droneFlightProgress: 0,
                          historianTourActive: false,
                          recoveryNotice: null,
                        });
                        useIasosStore.getState().jumpToDroneWaypoint(0);
                        setFlightNotice(`Loaded "${p.name}"`);
                      }}
                      title={`Load "${p.name}" (${p.waypoints.length} pts)`}
                    >
                      {p.name}
                    </button>
                    <button
                      type="button"
                      className="drone-wp-act"
                      onClick={() => {
                        if (isTourPlaying) historianAudio.pauseTour();
                        setActiveSavedId(p.id);
                        useIasosStore.setState({
                          started: true,
                          cameraMode: 'drone',
                          showMap: false,
                          selectedFeatureId: null,
                          tooltipFeature: null,
                          droneWaypoints: p.waypoints,
                          droneFlightProgress: 0,
                          droneFlightStatus: 'playing',
                          historianTourActive: false,
                          recoveryNotice: null,
                        });
                        setFlightNotice(`Flying "${p.name}"`);
                      }}
                      title={`Fly "${p.name}"`}
                      aria-label={`Fly ${p.name}`}
                    >
                      ▶
                    </button>
                    <button
                      type="button"
                      className="drone-wp-act danger"
                      onClick={() => {
                        const nextList = savedFlights.filter((x) => x.id !== p.id);
                        if (persistSavedDroneFlights(nextList)) {
                          setSavedFlights(nextList);
                          if (activeSavedId === p.id) setActiveSavedId(null);
                          setFlightNotice(`Deleted "${p.name}"`);
                        }
                      }}
                      title={`Delete "${p.name}"`}
                      aria-label={`Delete ${p.name}`}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {cameraMode === 'walk' && (
        <div className="hud-reticle" aria-hidden="true">
          <div className="reticle-dot" />
        </div>
      )}

      {evidenceOverlay === 'confidence' && (
        <aside className="hud-legend" aria-label="Evidence confidence legend">
          <div className="legend-title">Confidence (A–D)</div>
          <div className="legend-row"><span className="swatch swatch-a" /> A · Measured</div>
          <div className="legend-row"><span className="swatch swatch-b" /> B · Supported</div>
          <div className="legend-row"><span className="swatch swatch-c" /> C · Plausible</div>
          <div className="legend-row"><span className="swatch swatch-d" /> D · Hypothetical</div>
        </aside>
      )}

      <footer className="hud-bottom">
        {photoToast && (
          <div className="hud-notice photo-toast" role="status" aria-live="polite">
            <span>{photoToast}</span>
          </div>
        )}
        {benchmark.running && (
          <div className="hud-notice amber">
            <span>PERF-01 Benchmark ({benchmark.targetSec}s): {benchmark.progressPct}%</span>
            <button className="notice-close" onClick={cancelBenchmark} aria-label="Cancel benchmark">×</button>
          </div>
        )}
        {historicalLayer === 'evidence_now' && (
          <div className="hud-notice amber">
            Evidence Mode — surviving footprints & post-150 CE outlines (not modern photo scans)
          </div>
        )}
        {shorelineMode === 'minus_0_5m' && (
          <div className="hud-notice amber">
            Hypothetical -0.5 m shoreline test (not measured paleoshoreline)
          </div>
        )}
        {blockedCue && <div className="hud-notice amber">{blockedCue}</div>}
        {recoveryNotice && (
          <div className="hud-notice">
            <span>{recoveryNotice}</span>
            <button className="notice-close" onClick={() => setRecoveryNotice(null)}>×</button>
          </div>
        )}

        <div className="hud-bottom-row">
          {!isTourPlaying && (
            <div className="hud-pill hud-hint">
              {cameraMode === 'walk'
                ? pointerLocked
                  ? 'WASD move · Space jump · Shift sprint · Esc release'
                  : 'WASD move · Space jump · Shift sprint · Drag look'
                : cameraMode === 'drone'
                  ? 'WASD fly · Q elevate · E descend · Shift boost · Drag look'
                  : cameraMode === 'orbit'
                    ? 'Left-drag orbit · Right-drag pan · Scroll zoom · Q raise · E lower'
                    : 'Auto peninsula cruise · Switch to Walk or Drone anytime'}
            </div>
          )}
          <div className={isTourPlaying ? 'hud-pill hud-stats hud-stats-tour' : 'hud-pill hud-stats'}>
            <span>{perfStats.fps} fps</span>
            <span>{perfStats.frameMs} ms</span>
            <span>{perfStats.drawCalls} dc</span>
            {perfLevel > 0 && <span title="Adaptive quality lowered to hold frame rate">Q-{perfLevel}</span>}
          </div>
        </div>
      </footer>
      {shutterFlash && <div className="photo-shutter-flash" aria-hidden="true" />}
    </>
  );
}
