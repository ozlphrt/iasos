import { useEffect, useState } from 'react';
import { getUncopiedSettingsMarks, useIasosStore, type CameraMode } from '../state/useIasosStore.ts';
import {
  HISTORIAN_TOUR_CHAPTERS,
  HISTORIAN_TOUR_FLIGHT,
  type DroneFlightWaypoint,
} from '../navigation/droneFlightPath.ts';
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

function BoatIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 4v11" />
      <path d="M12 5l6 7h-6" />
      <path d="M3 16h18l-2 4H5l-2-4Z" />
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
  const historianMuted = useIasosStore((s) => s.historianMuted);
  const historianAudioBlocked = useIasosStore((s) => s.historianAudioBlocked);
  const historianChapterIndex = useIasosStore((s) => s.historianChapterIndex);
  const historianFeatureAudioId = useIasosStore((s) => s.historianFeatureAudioId);
  const setDroneRecorderOpen = useIasosStore((s) => s.setDroneRecorderOpen);
  const requestDroneCapture = useIasosStore((s) => s.requestDroneCapture);
  const setDroneFlightStatus = useIasosStore((s) => s.setDroneFlightStatus);
  const replayDroneFlight = useIasosStore((s) => s.replayDroneFlight);
  const clearDroneFlight = useIasosStore((s) => s.clearDroneFlight);
  const cancelBenchmark = useIasosStore((s) => s.cancelBenchmark);
  const setRecoveryNotice = useIasosStore((s) => s.setRecoveryNotice);

  const [savedFlight, setSavedFlight] = useState<DroneFlightWaypoint[]>(() => loadSavedDroneFlight());
  const [flightNotice, setFlightNotice] = useState('');

  useEffect(() => {
    if (!flightNotice) return;
    const t = window.setTimeout(() => setFlightNotice(''), 3000);
    return () => window.clearTimeout(t);
  }, [flightNotice]);

  // Auto-rescue any live custom recorded flight path into localStorage so reloads keep it
  useEffect(() => {
    if (
      droneWaypoints.length >= 2 &&
      droneWaypoints !== HISTORIAN_TOUR_FLIGHT &&
      savedFlight.length < 2
    ) {
      if (persistSavedDroneFlight(droneWaypoints)) {
        setSavedFlight(droneWaypoints);
      }
    }
  }, [droneWaypoints, savedFlight.length]);

  const savedFlightAvailable =
    savedFlight.length >= 2 ||
    (droneWaypoints.length >= 2 && droneWaypoints !== HISTORIAN_TOUR_FLIGHT);
  const savedFlightCount =
    savedFlight.length >= 2 ? savedFlight.length : droneWaypoints.length;
  const isTourActive =
    historianTourActive ||
    (cameraMode === 'drone' &&
      droneFlightStatus === 'playing' &&
      droneWaypoints === HISTORIAN_TOUR_FLIGHT);
  const isFlyingSaved =
    !isTourActive &&
    cameraMode === 'drone' &&
    droneFlightStatus === 'playing' &&
    droneWaypoints !== HISTORIAN_TOUR_FLIGHT;

  const toggleMode = (m: CameraMode) => {
    if (m !== 'drone' && historianTourActive) {
      historianAudio.stopAll();
    }
    setCameraMode(m);
  };

  const launchGrandTour = () => {
    if (isTourActive) {
      historianAudio.stopAll();
      useIasosStore.getState().setDroneFlightStatus('idle');
      return;
    }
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

  const activeChapter = HISTORIAN_TOUR_CHAPTERS[historianChapterIndex] ?? null;
  const showHistorianBar = Boolean(
    activeChapter && (historianTourActive || historianFeatureAudioId)
  );
  const isTourPaused = historianTourActive && droneFlightStatus === 'paused';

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
            {(['walk', 'drone', 'boat'] as CameraMode[]).map((m) => {
              const label = m === 'walk' ? 'Walk mode' : m === 'drone' ? 'Drone mode' : 'Boat cruise';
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
                  {m === 'walk' ? <WalkIcon /> : m === 'drone' ? <DroneIcon /> : <BoatIcon />}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            className={`hud-btn hud-fly-btn ${isTourActive ? 'active' : ''}`}
            onClick={launchGrandTour}
            title={
              isTourActive
                ? 'Stop narrated historian tour'
                : 'Start narrated historian tour across ancient & Byzantine Iasos'
            }
          >
            {isTourActive ? '■ Stop' : '▶ Tour'}
          </button>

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

      {cameraMode === 'drone' && droneRecorderOpen && (
        <section className="drone-recorder-panel" aria-label="Drone flight recorder">
          <div className="drone-rec-header">
            <strong>Drone Path</strong>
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
                  <button type="button" className="drone-rec-btn primary" onClick={replayDroneFlight}>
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
                    const ok = await copyFlightJson(droneWaypoints);
                    setFlightNotice(ok ? 'Path JSON copied.' : 'Copy failed.');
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

        {showHistorianBar && activeChapter && (
          <section className="historian-bar" aria-label="Historian audio guide">
            <div className="historian-bar-top">
              <div className="historian-meta">
                <span className="historian-index">
                  {historianTourActive
                    ? `${activeChapter.index + 1}/${HISTORIAN_TOUR_CHAPTERS.length}`
                    : 'GUIDE'}
                </span>
                <span className="historian-title">{activeChapter.title}</span>
                <span className="historian-era">{activeChapter.era}</span>
              </div>
              <div className="historian-controls">
                {historianAudioBlocked && (
                  <button
                    type="button"
                    className="historian-unlock-btn"
                    onClick={() => historianAudio.unlockAudio()}
                  >
                    🔊 Tap to enable narration
                  </button>
                )}
                {historianTourActive && (
                  <>
                    <button
                      type="button"
                      className="historian-ctrl-btn"
                      disabled={activeChapter.index <= 0}
                      onClick={() => historianAudio.jumpToChapter(activeChapter.index - 1)}
                      title="Previous chapter"
                      aria-label="Previous chapter"
                    >
                      ‹
                    </button>
                    <button
                      type="button"
                      className="historian-ctrl-btn"
                      onClick={() => {
                        if (isTourPaused) {
                          setDroneFlightStatus('playing');
                          historianAudio.resumeTour();
                        } else {
                          setDroneFlightStatus('paused');
                          historianAudio.pauseTour();
                        }
                      }}
                      title={isTourPaused ? 'Resume tour' : 'Pause tour'}
                      aria-label={isTourPaused ? 'Resume tour' : 'Pause tour'}
                    >
                      {isTourPaused ? '▶' : '❚❚'}
                    </button>
                    <button
                      type="button"
                      className="historian-ctrl-btn"
                      disabled={activeChapter.index >= HISTORIAN_TOUR_CHAPTERS.length - 1}
                      onClick={() => historianAudio.jumpToChapter(activeChapter.index + 1)}
                      title="Next chapter"
                      aria-label="Next chapter"
                    >
                      ›
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className="historian-ctrl-btn"
                  onClick={() => historianAudio.setMuted(!historianMuted)}
                  title={historianMuted ? 'Unmute audio' : 'Mute audio'}
                  aria-label={historianMuted ? 'Unmute audio' : 'Mute audio'}
                >
                  {historianMuted ? '🔇' : '🔊'}
                </button>
                <button
                  type="button"
                  className="historian-ctrl-btn"
                  onClick={() => {
                    historianAudio.stopAll();
                    if (historianTourActive) setDroneFlightStatus('idle');
                  }}
                  title="Stop audio guide"
                  aria-label="Stop audio guide"
                >
                  ×
                </button>
              </div>
            </div>
            {historianTourActive && (
              <div className="historian-progress" aria-hidden="true">
                <div
                  className="historian-progress-fill"
                  style={{ width: `${Math.round(droneFlightProgress * 100)}%` }}
                />
              </div>
            )}
          </section>
        )}

        <div className="hud-bottom-row">
          <div className="hud-pill hud-hint">
            {cameraMode === 'walk'
              ? pointerLocked
                ? 'WASD move · Space jump · Shift sprint · Esc release'
                : 'WASD move · Space jump · Shift sprint · Drag look'
              : cameraMode === 'drone'
                ? 'WASD fly · Q elevate · E descend · Shift boost · Drag look'
                : 'Auto peninsula cruise · Switch to Walk or Drone anytime'}
          </div>
          <div className="hud-pill hud-stats">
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
