import { useEffect, useState } from 'react';
import { getUncopiedSettingsMarks, useIasosStore, type CameraMode } from '../state/useIasosStore.ts';
import {
  BUILDING_FLYOVER_TARGETS,
  buildBuildingFlyoverPath,
  directCinematicDroneWaypoints,
  HISTORIAN_TOUR_FLIGHT,
  type BuildingFlyoverTarget,
  type DroneFlightWaypoint,
} from '../navigation/droneFlightPath.ts';
import { buildSceneColliders } from '../navigation/collisionEngine.ts';
import { sampleTerrainHeight } from '../world/terrain.ts';
import { historianAudio } from '../audio/historianAudio.ts';
import { compassCardinal } from '../world/coordinates.ts';

const SAVED_FLIGHT_KEY = 'iasos150ce.savedDroneFlight.v1';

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

function loadSavedDroneFlight(): DroneFlightWaypoint[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SAVED_FLIGHT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length < 2) return [];
    return parsed.every(isValidWaypoint) ? parsed : [];
  } catch {
    return [];
  }
}

function persistSavedDroneFlight(waypoints: DroneFlightWaypoint[]): boolean {
  try {
    window.localStorage.setItem(SAVED_FLIGHT_KEY, JSON.stringify(waypoints));
    return true;
  } catch {
    return false;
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

  const setCameraMode = useIasosStore((s) => s.setCameraMode);
  const setShowSettings = useIasosStore((s) => s.setShowSettings);
  const showSettings = useIasosStore((s) => s.showSettings);
  const hasUncopiedChanges = useIasosStore((s) => getUncopiedSettingsMarks(s).any);
  const droneRecorderOpen = useIasosStore((s) => s.droneRecorderOpen);
  const droneFlightStatus = useIasosStore((s) => s.droneFlightStatus);
  const droneWaypoints = useIasosStore((s) => s.droneWaypoints);
  const droneFlightProgress = useIasosStore((s) => s.droneFlightProgress);
  const historianTourActive = useIasosStore((s) => s.historianTourActive);
  const setDroneRecorderOpen = useIasosStore((s) => s.setDroneRecorderOpen);
  const requestDroneCapture = useIasosStore((s) => s.requestDroneCapture);
  const setDroneFlightStatus = useIasosStore((s) => s.setDroneFlightStatus);
  const replayDroneFlight = useIasosStore((s) => s.replayDroneFlight);
  const clearDroneFlight = useIasosStore((s) => s.clearDroneFlight);
  const cancelBenchmark = useIasosStore((s) => s.cancelBenchmark);
  const setRecoveryNotice = useIasosStore((s) => s.setRecoveryNotice);

  const [savedFlight, setSavedFlight] = useState<DroneFlightWaypoint[]>(() => loadSavedDroneFlight());
  const [flightNotice, setFlightNotice] = useState('');
  const [buildingsOpen, setBuildingsOpen] = useState(false);
  const [activeFlyoverId, setActiveFlyoverId] = useState<string | null>(null);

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

  // Auto-rescue any live custom recorded flight path into localStorage so reloads keep it
  useEffect(() => {
    if (
      droneWaypoints.length >= 2 &&
      droneWaypoints !== HISTORIAN_TOUR_FLIGHT &&
      !isFlyoverPath &&
      savedFlight.length < 2
    ) {
      if (persistSavedDroneFlight(droneWaypoints)) {
        setSavedFlight(droneWaypoints);
      }
    }
  }, [droneWaypoints, isFlyoverPath, savedFlight.length]);

  const savedFlightAvailable =
    savedFlight.length >= 2 ||
    (droneWaypoints.length >= 2 && droneWaypoints !== HISTORIAN_TOUR_FLIGHT && !isFlyoverPath);
  const savedFlightCount =
    savedFlight.length >= 2 ? savedFlight.length : droneWaypoints.length;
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
    historianAudio.startTour(0);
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
      historianAudio.resumeTour();
      return;
    }
    restartGrandTour();
  };

  const launchSavedFlight = () => {
    const path =
      savedFlight.length >= 2
        ? savedFlight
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

  const cardinal = compassCardinal(playerPose.yawDeg);
  const headingInt = Math.round(playerPose.yawDeg);

  return (
    <>
      <header className="hud-top">
        <div className="hud-pill hud-location">
          <span className="hud-period">
            {historicalLayer === 'roman_150ce' ? 'c. 150 CE' : 'Evidence Mode'}
          </span>
          <span className="hud-sep">|</span>
          <strong>{playerPose.district}</strong>
          <span className="hud-sep">|</span>
          <span className="hud-compass" aria-label={`Heading ${headingInt} degrees ${cardinal}`}>
            {cardinal} {String(headingInt).padStart(3, '0')}°
          </span>
        </div>

        <div className="hud-controls">
          <div className="segmented" role="group" aria-label="Camera mode">
            {(['walk', 'drone', 'orbit', 'boat'] as CameraMode[]).map((m) => {
              const label =
                m === 'walk'
                  ? 'Walk mode'
                  : m === 'drone'
                    ? 'Drone mode'
                    : m === 'orbit'
                      ? 'Orbit mode'
                      : 'Boat cruise';
              return (
                <button
                  key={m}
                  type="button"
                  className={`seg-btn seg-icon-btn ${cameraMode === m ? 'active' : ''}`}
                  onClick={() => toggleMode(m)}
                  title={label}
                  aria-label={label}
                  aria-pressed={cameraMode === m}
                >
                  {m === 'walk' ? <WalkIcon /> : m === 'drone' ? <DroneIcon /> : m === 'orbit' ? <OrbitIcon /> : <BoatIcon />}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            className={`hud-btn hud-fly-btn ${isTourPlaying ? 'active' : ''}`}
            onClick={(e) => {
              e.currentTarget.blur();
              launchGrandTour();
            }}
            title={
              isTourPlaying
                ? 'Pause narrated historian tour (Space)'
                : isTourPaused
                  ? 'Resume narrated historian tour from where you paused (Space)'
                  : 'Start narrated historian tour across ancient & Byzantine Iasos'
            }
          >
            {isTourPlaying ? '⏸ Pause' : isTourPaused ? '▶ Resume' : '▶ Tour'}
          </button>

          {isTourPaused && (
            <button
              type="button"
              className="hud-btn hud-icon-btn"
              onClick={restartGrandTour}
              title="Restart tour from beginning"
              aria-label="Restart tour from beginning"
            >
              ↺
            </button>
          )}

          {savedFlightAvailable && (
            <button
              type="button"
              className={`hud-btn hud-fly-btn ${isFlyingSaved ? 'active' : ''}`}
              onClick={launchSavedFlight}
              title={
                isFlyingSaved
                  ? 'Stop flying saved drone path'
                  : `Fly saved drone path (${savedFlightCount} points)`
              }
            >
              {isFlyingSaved ? '■ Stop' : '▶ My Path'}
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
            <span className="drone-rec-status" style={{ fontSize: 10, opacity: 0.9 }}>
              Cinematic Director
            </span>
            <span className="drone-rec-status">
              {flightNotice ||
                (droneFlightStatus === 'recording'
                  ? `Recording (${droneWaypoints.length})`
                  : droneFlightStatus === 'playing'
                    ? `Flying ${Math.round(droneFlightProgress * 100)}%`
                    : droneFlightStatus === 'paused'
                      ? 'Paused'
                      : droneFlightStatus === 'finished'
                        ? 'Finished'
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
              Waypoint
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

          {droneWaypoints.length > 0 && (
            <div className="drone-wp-list" role="list">
              {droneWaypoints.map((wp) => (
                <div key={wp.id} className="drone-wp-row" role="listitem">
                  <span className="drone-wp-label">{wp.label}</span>
                  <span className="drone-wp-meta">
                    ({wp.position.x.toFixed(0)}, {wp.position.z.toFixed(0)}) · {wp.elevation.toFixed(1)} m → ({wp.target.x.toFixed(0)}, {wp.target.y.toFixed(0)}, {wp.target.z.toFixed(0)})
                  </span>
                </div>
              ))}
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
              <div className="drone-rec-actions">
                <button
                  type="button"
                  className="drone-rec-btn"
                  onClick={() => {
                    const ok = persistSavedDroneFlight(droneWaypoints);
                    if (ok) setSavedFlight(droneWaypoints);
                    setFlightNotice(ok ? 'Path saved.' : 'Could not save path.');
                  }}
                >
                  Save Path
                </button>
                <button
                  type="button"
                  className="drone-rec-btn"
                  onClick={async () => {
                    const directed = directCinematicDroneWaypoints(
                      droneWaypoints,
                      buildSceneColliders(historicalLayer),
                      sampleTerrainHeight
                    );
                    const ok = await copyFlightJson(directed);
                    setFlightNotice(ok ? 'Directed path JSON copied.' : 'Copy failed.');
                  }}
                >
                  Copy JSON
                </button>
              </div>
            </>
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
    </>
  );
}
