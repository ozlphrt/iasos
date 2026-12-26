import {
  useIasosStore,
  type LightingPreset,
  type QualityPreset,
  type ShorelineMode,
} from '../state/useIasosStore.ts';

export function SettingsModal() {
  const showSettings = useIasosStore((s) => s.showSettings);
  const settings = useIasosStore((s) => s.settings);
  const qualityPreset = useIasosStore((s) => s.qualityPreset);
  const lightingPreset = useIasosStore((s) => s.lightingPreset);
  const shorelineMode = useIasosStore((s) => s.shorelineMode);
  const showDevOverlay = useIasosStore((s) => s.showDevOverlay);
  const benchmark = useIasosStore((s) => s.benchmark);
  const perfStats = useIasosStore((s) => s.perfStats);
  const setShowSettings = useIasosStore((s) => s.setShowSettings);
  const setShowDevOverlay = useIasosStore((s) => s.setShowDevOverlay);
  const updateSettings = useIasosStore((s) => s.updateSettings);
  const setQualityPreset = useIasosStore((s) => s.setQualityPreset);
  const setLightingPreset = useIasosStore((s) => s.setLightingPreset);
  const setShorelineMode = useIasosStore((s) => s.setShorelineMode);
  const startBenchmark = useIasosStore((s) => s.startBenchmark);

  if (!showSettings) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-labelledby="settings-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) setShowSettings(false);
      }}
    >
      <div className="settings-modal">
        <div className="modal-header">
          <h2 id="settings-title">Settings & Graphics</h2>
          <button
            className="sc-close"
            onClick={() => setShowSettings(false)}
            aria-label="Close settings"
          >
            ×
          </button>
        </div>

        <div className="settings-body">
          <label className="setting-row">
            <span>Graphics Quality (does not alter geometry or collision)</span>
            <select
              value={qualityPreset}
              onChange={(e) => setQualityPreset(e.target.value as QualityPreset)}
            >
              <option value="low">Mobile / Low (1024 shadow, reduced foliage)</option>
              <option value="balanced">Balanced (2048 shadow, DPR ≤ 1.5)</option>
              <option value="high">Desktop High (2048 shadow, full DPR ≤ 2)</option>
            </select>
          </label>

          <label className="setting-row">
            <span>Field of View ({settings.fov}°)</span>
            <input
              type="range"
              min={55}
              max={95}
              value={settings.fov}
              onChange={(e) => updateSettings({ fov: Number(e.target.value) })}
            />
          </label>

          <label className="setting-row">
            <span>Look Sensitivity ({settings.sensitivity.toFixed(1)}×)</span>
            <input
              type="range"
              min={0.4}
              max={2.2}
              step={0.1}
              value={settings.sensitivity}
              onChange={(e) => updateSettings({ sensitivity: Number(e.target.value) })}
            />
          </label>

          <label className="setting-check">
            <input
              type="checkbox"
              checked={settings.invertY}
              onChange={(e) => updateSettings({ invertY: e.target.checked })}
            />
            Invert vertical look axis
          </label>

          <label className="setting-check">
            <input
              type="checkbox"
              checked={settings.reducedMotion}
              onChange={(e) => updateSettings({ reducedMotion: e.target.checked })}
            />
            Reduced motion (pauses boat orbit drift)
          </label>

          <label className="setting-check">
            <input
              type="checkbox"
              checked={settings.sprintEnabled}
              onChange={(e) => updateSettings({ sprintEnabled: e.target.checked })}
            />
            Allow Shift faster walk (~2.5 m/s)
          </label>

          <label className="setting-check">
            <input
              type="checkbox"
              checked={settings.showTouchControls}
              onChange={(e) => updateSettings({ showTouchControls: e.target.checked })}
            />
            Show on-screen touch controls
          </label>

          <label className="setting-row">
            <span>Lighting Preset (comparisons use Daylight default)</span>
            <select
              value={lightingPreset}
              onChange={(e) => setLightingPreset(e.target.value as LightingPreset)}
            >
              <option value="daylight">Clear Late-Morning Daylight (Default)</option>
              <option value="late_afternoon">Warm Late Afternoon</option>
            </select>
          </label>

          <label className="setting-row">
            <span>Shoreline Scenario (no bathymetry claimed)</span>
            <select
              value={shorelineMode}
              onChange={(e) => setShorelineMode(e.target.value as ShorelineMode)}
            >
              <option value="modern_approx">Modern GLO-30 Approx. (Default)</option>
              <option value="uncertainty_band">Show ±0.6 m Uncertainty Band</option>
              <option value="minus_0_5m">Hypothetical -0.5 m Test</option>
            </select>
          </label>

          <label className="setting-check">
            <input
              type="checkbox"
              checked={showDevOverlay}
              onChange={(e) => setShowDevOverlay(e.target.checked)}
            />
            Developer 10 m grid & E02 Bouleuterion rulers
          </label>

          <div className="perf-readout">
            <div>
              <strong>Frame:</strong> {perfStats.fps} fps ({perfStats.frameMs} ms)
            </div>
            <div>
              <strong>Draw Calls:</strong> {perfStats.drawCalls}
            </div>
            <div>
              <strong>Triangles:</strong> {perfStats.triangles.toLocaleString()}
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <button className="shot-btn" style={{ flex: 1 }} onClick={() => startBenchmark(60)}>
              Run 60s PERF-01 Trail
            </button>
            <button className="shot-btn" style={{ flex: 1 }} onClick={() => startBenchmark(15)}>
              Quick 15s Trail
            </button>
          </div>

          {benchmark.lastResult && (
            <div className="profile-box">
              <div className="profile-title">
                Last PERF-01 ({benchmark.lastResult.durationSec}s · {benchmark.lastResult.preset} · {benchmark.lastResult.sampleCount} frames)
              </div>
              <div style={{ fontSize: 12, fontFamily: 'ui-monospace, monospace' }}>
                median {benchmark.lastResult.medianMs} ms · p95 {benchmark.lastResult.p95Ms} ms · {benchmark.lastResult.avgFps} fps<br />
                max {benchmark.lastResult.maxDrawCalls} dc · max {benchmark.lastResult.maxTriangles.toLocaleString()} tris<br />
                Desktop budget: {benchmark.lastResult.withinDesktopBudget ? 'PASS' : 'OVER'} · Mobile: {benchmark.lastResult.withinMobileBudget ? 'PASS' : 'OVER'}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
