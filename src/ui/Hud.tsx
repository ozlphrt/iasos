import { useIasosStore, type CameraMode, type EvidenceOverlay } from '../state/useIasosStore.ts';
import { FEATURES } from '../data/siteData.ts';
import { compassCardinal } from '../world/coordinates.ts';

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
  const setHistoricalLayer = useIasosStore((s) => s.setHistoricalLayer);
  const setEvidenceOverlay = useIasosStore((s) => s.setEvidenceOverlay);
  const setShowMap = useIasosStore((s) => s.setShowMap);
  const setShowSettings = useIasosStore((s) => s.setShowSettings);
  const cancelBenchmark = useIasosStore((s) => s.cancelBenchmark);
  const resetToNearestSafeWaypoint = useIasosStore((s) => s.resetToNearestSafeWaypoint);
  const setRecoveryNotice = useIasosStore((s) => s.setRecoveryNotice);
  const selectFeature = useIasosStore((s) => s.selectFeature);

  const cardinal = compassCardinal(playerPose.yawDeg);
  const headingInt = Math.round(playerPose.yawDeg);

  const openNearestGuide = () => {
    let bestId = 'agora';
    let bestDist = Infinity;
    for (const f of FEATURES) {
      if (historicalLayer === 'roman_150ce' && !f.phaseInterval.includes150CE) continue;
      const d = Math.hypot(playerPose.x - f.center.x, playerPose.z - f.center.z);
      if (d < bestDist) {
        bestDist = d;
        bestId = f.id;
      }
    }
    selectFeature(bestId);
  };

  return (
    <>
      {/* Top Bar */}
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

        <div className="hud-pill hud-warning-chip" title="Copernicus GLO-30 30 m DSM fallback; raw 2021 survey not yet acquired">
          30 m DEM fallback
        </div>

        <div className="hud-controls">
          <div className="segmented" role="group" aria-label="Camera mode">
            {(['walk', 'overview', 'harbour'] as CameraMode[]).map((m) => (
              <button
                key={m}
                className={`seg-btn ${cameraMode === m ? 'active' : ''}`}
                onClick={() => setCameraMode(m)}
              >
                {m === 'walk' ? 'Walk' : m === 'overview' ? 'Overview' : 'Harbour'}
              </button>
            ))}
          </div>

          <button
            className={`hud-btn ${historicalLayer === 'evidence_now' ? 'active-amber' : ''}`}
            onClick={() =>
              setHistoricalLayer(
                historicalLayer === 'roman_150ce' ? 'evidence_now' : 'roman_150ce'
              )
            }
            title="Toggle between ~150 CE reconstruction and Present Evidence outlines"
          >
            {historicalLayer === 'roman_150ce' ? '150 CE / Evidence' : 'Back to 150 CE'}
          </button>

          <select
            aria-label="Evidence confidence overlay"
            className="hud-select"
            value={evidenceOverlay}
            onChange={(e) => setEvidenceOverlay(e.target.value as EvidenceOverlay)}
          >
            <option value="off">Overlay: Natural</option>
            <option value="confidence">Overlay: A–D Confidence</option>
            <option value="strict">Overlay: Strict (No D)</option>
          </select>

          <button className="hud-btn" onClick={openNearestGuide} title="Inspect nearest monument (E)">
            Field Guide
          </button>
          <button className="hud-btn" onClick={() => setShowMap(true)} title="Open North-up Map (M)">
            Map
          </button>
          <button
            className="hud-btn"
            onClick={resetToNearestSafeWaypoint}
            title="Return to nearest safe waypoint (R)"
          >
            Reset
          </button>
          <button className="hud-btn" onClick={() => setShowSettings(true)} title="Settings">
            Settings
          </button>
        </div>
      </header>

      {/* Center subtle reticle in walk mode */}
      {cameraMode === 'walk' && (
        <div className="hud-reticle" aria-hidden="true">
          <div className="reticle-dot" />
        </div>
      )}

      {/* Confidence Legend when active */}
      {evidenceOverlay === 'confidence' && (
        <aside className="hud-legend" aria-label="Evidence confidence legend">
          <div className="legend-title">Confidence (A–D)</div>
          <div className="legend-row">
            <span className="swatch swatch-a" /> A · Measured
          </div>
          <div className="legend-row">
            <span className="swatch swatch-b" /> B · Supported
          </div>
          <div className="legend-row">
            <span className="swatch swatch-c" /> C · Plausible
          </div>
          <div className="legend-row">
            <span className="swatch swatch-d" /> D · Hypothetical
          </div>
        </aside>
      )}

      {/* Bottom status / interpretive notices */}
      <footer className="hud-bottom">
        {benchmark.running && (
          <div className="hud-notice amber">
            <span>PERF-01 Benchmark ({benchmark.targetSec}s): {benchmark.progressPct}%</span>
            <button className="notice-close" onClick={cancelBenchmark} aria-label="Cancel benchmark">
              ×
            </button>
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
        {cameraMode === 'harbour' && (
          <div className="hud-notice">Interpretive maritime viewing route (no hydrographic claim)</div>
        )}
        {blockedCue && <div className="hud-notice amber">{blockedCue}</div>}
        {recoveryNotice && (
          <div className="hud-notice">
            <span>{recoveryNotice}</span>
            <button className="notice-close" onClick={() => setRecoveryNotice(null)}>
              ×
            </button>
          </div>
        )}

        <div className="hud-bottom-row">
          <div className="hud-pill hud-hint">
            {cameraMode === 'walk'
              ? pointerLocked
                ? 'WASD move · Shift sprint · Esc release · E field guide · T mode · M map'
                : 'WASD move · Shift sprint · Drag look · E field guide · T mode · M map'
              : cameraMode === 'overview'
                ? 'Drag to orbit · Scroll to zoom · Tap monument for tooltip'
                : 'Boat-level harbour view · Switch to Walk anytime'}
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
