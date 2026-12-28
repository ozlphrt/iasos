import {
  useIasosStore,
  type LightingPreset,
  type QualityPreset,
  type ShorelineMode,
} from '../state/useIasosStore.ts';
import type { GodRaysSamplingQuality } from '../world/godRaysMath.ts';

export function SettingsModal() {
  const showSettings = useIasosStore((s) => s.showSettings);
  const settings = useIasosStore((s) => s.settings);
  const qualityPreset = useIasosStore((s) => s.qualityPreset);
  const lightingPreset = useIasosStore((s) => s.lightingPreset);
  const shorelineMode = useIasosStore((s) => s.shorelineMode);
  const showDevOverlay = useIasosStore((s) => s.showDevOverlay);
  const benchmark = useIasosStore((s) => s.benchmark);
  const perfStats = useIasosStore((s) => s.perfStats);
  const proceduralRules = useIasosStore((s) => s.proceduralRules);
  const textureParams = useIasosStore((s) => s.textureParams);
  const setShowSettings = useIasosStore((s) => s.setShowSettings);
  const setShowDevOverlay = useIasosStore((s) => s.setShowDevOverlay);
  const updateSettings = useIasosStore((s) => s.updateSettings);
  const updateProceduralRules = useIasosStore((s) => s.updateProceduralRules);
  const resetProceduralRules = useIasosStore((s) => s.resetProceduralRules);
  const updateTextureParams = useIasosStore((s) => s.updateTextureParams);
  const resetTextureParams = useIasosStore((s) => s.resetTextureParams);
  const geoParams = useIasosStore((s) => s.geoParams);
  const procGeometry = useIasosStore((s) => s.procGeometry);
  const giEnabled = useIasosStore((s) => s.giEnabled);
  const giIntensity = useIasosStore((s) => s.giIntensity);
  const godRaysParams = useIasosStore((s) => s.godRaysParams);
  const normalParams = useIasosStore((s) => s.normalParams);
  const noiseParams = useIasosStore((s) => s.noiseParams);
  const updateGeoParams = useIasosStore((s) => s.updateGeoParams);
  const resetGeoParams = useIasosStore((s) => s.resetGeoParams);
  const setProcGeometry = useIasosStore((s) => s.setProcGeometry);
  const setGiEnabled = useIasosStore((s) => s.setGiEnabled);
  const setGiIntensity = useIasosStore((s) => s.setGiIntensity);
  const updateGodRaysParams = useIasosStore((s) => s.updateGodRaysParams);
  const resetGodRaysParams = useIasosStore((s) => s.resetGodRaysParams);
  const updateNormalParams = useIasosStore((s) => s.updateNormalParams);
  const resetNormalParams = useIasosStore((s) => s.resetNormalParams);
  const updateNoiseParams = useIasosStore((s) => s.updateNoiseParams);
  const resetNoiseParams = useIasosStore((s) => s.resetNoiseParams);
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
              <option value="low">Mobile / Low (1024 PCF fallback, reduced foliage)</option>
              <option value="balanced">Balanced (2048 PCSS 8-sample, GTAO, mist, god rays)</option>
              <option value="high">Desktop High (2048 PCSS 14-sample, full GTAO, bloom, volumetric clouds)</option>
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
            Allow Shift faster walk (~7.2 m/s)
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
            <span>Lighting Preset (default: Warm Late Afternoon)</span>
            <select
              value={lightingPreset}
              onChange={(e) => setLightingPreset(e.target.value as LightingPreset)}
            >
              <option value="daylight">Clear Late-Morning Daylight</option>
              <option value="late_afternoon">Warm Late Afternoon (Default)</option>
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

          <label className="setting-check">
            <input
              type="checkbox"
              checked={giEnabled}
              onChange={(e) => setGiEnabled(e.target.checked)}
            />
            Multi-Bounce Global Illumination (2-bounce volumes + SH probe)
          </label>

          <label className="setting-row">
            <span>GI Bounce Intensity ({giIntensity.toFixed(2)}×)</span>
            <input
              type="range"
              min={0}
              max={1.6}
              step={0.05}
              value={giIntensity}
              onChange={(e) => setGiIntensity(Number(e.target.value))}
            />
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

          <details className="profile-box" style={{ fontSize: 11, lineHeight: 1.45 }}>
            <summary style={{ cursor: 'pointer', fontWeight: 600, color: '#f3c677' }}>
              Layered Procedural Noise (3-Scale)
            </summary>
            <div style={{ marginTop: 8, display: 'grid', gap: 8 }}>
              <label className="setting-row">
                <span>Noise Seed</span>
                <input
                  type="number"
                  step={1}
                  value={noiseParams.seed}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isFinite(n)) updateNoiseParams({ seed: n });
                  }}
                />
              </label>
              <label className="setting-row">
                <span>Frequency ({noiseParams.frequency.toFixed(2)}×)</span>
                <input
                  type="range"
                  min={0.4}
                  max={2.2}
                  step={0.05}
                  value={noiseParams.frequency}
                  onChange={(e) => updateNoiseParams({ frequency: Number(e.target.value) })}
                />
              </label>
              <label className="setting-row">
                <span>Amplitude ({noiseParams.amplitude.toFixed(2)}×)</span>
                <input
                  type="range"
                  min={0}
                  max={1.8}
                  step={0.05}
                  value={noiseParams.amplitude}
                  onChange={(e) => updateNoiseParams({ amplitude: Number(e.target.value) })}
                />
              </label>
              <label className="setting-row">
                <span>Octave Count ({noiseParams.octaves})</span>
                <input
                  type="range"
                  min={1}
                  max={5}
                  step={1}
                  value={noiseParams.octaves}
                  onChange={(e) => updateNoiseParams({ octaves: Number(e.target.value) })}
                />
              </label>
              <label className="setting-row">
                <span>Persistence ({noiseParams.persistence.toFixed(2)})</span>
                <input
                  type="range"
                  min={0.25}
                  max={0.75}
                  step={0.05}
                  value={noiseParams.persistence}
                  onChange={(e) => updateNoiseParams({ persistence: Number(e.target.value) })}
                />
              </label>
              <label className="setting-row">
                <span>Domain Warping ({noiseParams.domainWarp.toFixed(2)}×)</span>
                <input
                  type="range"
                  min={0}
                  max={2}
                  step={0.05}
                  value={noiseParams.domainWarp}
                  onChange={(e) => updateNoiseParams({ domainWarp: Number(e.target.value) })}
                />
              </label>
              <label className="setting-row">
                <span>Variation Intensity ({noiseParams.variationIntensity.toFixed(2)}×)</span>
                <input
                  type="range"
                  min={0}
                  max={1.6}
                  step={0.05}
                  value={noiseParams.variationIntensity}
                  onChange={(e) => updateNoiseParams({ variationIntensity: Number(e.target.value) })}
                />
              </label>
              <button className="shot-btn" onClick={resetNoiseParams}>
                Reset Noise Defaults
              </button>
            </div>
          </details>

          <details className="profile-box" style={{ fontSize: 11, lineHeight: 1.45 }}>
            <summary style={{ cursor: 'pointer', fontWeight: 600, color: '#f3c677' }}>
              Normal Mapping &amp; Surface Relief
            </summary>
            <div style={{ marginTop: 8, display: 'grid', gap: 8 }}>
              <label className="setting-row">
                <span>Normal Intensity ({normalParams.normalIntensity.toFixed(2)}×)</span>
                <input
                  type="range"
                  min={0}
                  max={2}
                  step={0.05}
                  value={normalParams.normalIntensity}
                  onChange={(e) => updateNormalParams({ normalIntensity: Number(e.target.value) })}
                />
              </label>
              <label className="setting-row">
                <span>Detail Scale ({normalParams.detailScale.toFixed(2)}×)</span>
                <input
                  type="range"
                  min={0.5}
                  max={2.5}
                  step={0.05}
                  value={normalParams.detailScale}
                  onChange={(e) => updateNormalParams({ detailScale: Number(e.target.value) })}
                />
              </label>
              <label className="setting-row">
                <span>Detail Blending ({normalParams.detailBlend.toFixed(2)}×)</span>
                <input
                  type="range"
                  min={0}
                  max={1.5}
                  step={0.05}
                  value={normalParams.detailBlend}
                  onChange={(e) => updateNormalParams({ detailBlend: Number(e.target.value) })}
                />
              </label>
              <button className="shot-btn" onClick={resetNormalParams}>
                Reset Normal Defaults
              </button>
            </div>
          </details>

          <details className="profile-box" style={{ fontSize: 11, lineHeight: 1.45 }}>
            <summary style={{ cursor: 'pointer', fontWeight: 600, color: '#f3c677' }}>
              God Rays &amp; Volumetric Light Shafts
            </summary>
            <div style={{ marginTop: 8, display: 'grid', gap: 8 }}>
              <label className="setting-check">
                <input
                  type="checkbox"
                  checked={godRaysParams.enabled}
                  onChange={(e) => updateGodRaysParams({ enabled: e.target.checked })}
                />
                Enable volumetric light shafts &amp; screen-space god rays
              </label>
              <label className="setting-row">
                <span>Scattering Intensity ({godRaysParams.scatteringIntensity.toFixed(2)}×)</span>
                <input
                  type="range"
                  min={0}
                  max={2}
                  step={0.05}
                  value={godRaysParams.scatteringIntensity}
                  onChange={(e) => updateGodRaysParams({ scatteringIntensity: Number(e.target.value) })}
                />
              </label>
              <label className="setting-row">
                <span>Beam Softness ({godRaysParams.beamSoftness.toFixed(2)}×)</span>
                <input
                  type="range"
                  min={0.2}
                  max={2}
                  step={0.05}
                  value={godRaysParams.beamSoftness}
                  onChange={(e) => updateGodRaysParams({ beamSoftness: Number(e.target.value) })}
                />
              </label>
              <label className="setting-row">
                <span>Atmospheric Density ({godRaysParams.atmosphericDensity.toFixed(2)}×)</span>
                <input
                  type="range"
                  min={0}
                  max={2}
                  step={0.05}
                  value={godRaysParams.atmosphericDensity}
                  onChange={(e) => updateGodRaysParams({ atmosphericDensity: Number(e.target.value) })}
                />
              </label>
              <label className="setting-row">
                <span>Distance Falloff ({godRaysParams.falloff.toFixed(2)}×)</span>
                <input
                  type="range"
                  min={0.4}
                  max={2.2}
                  step={0.05}
                  value={godRaysParams.falloff}
                  onChange={(e) => updateGodRaysParams({ falloff: Number(e.target.value) })}
                />
              </label>
              <label className="setting-row">
                <span>Sampling Quality</span>
                <select
                  value={godRaysParams.samplingQuality}
                  onChange={(e) =>
                    updateGodRaysParams({ samplingQuality: e.target.value as GodRaysSamplingQuality })
                  }
                >
                  <option value="auto">Auto (match Graphics Quality)</option>
                  <option value="low">Low (10 samples, fast)</option>
                  <option value="medium">Medium (16 samples)</option>
                  <option value="high">High (28 samples, smooth)</option>
                </select>
              </label>
              <label className="setting-row">
                <span>Maximum Distance ({Math.round(godRaysParams.maxDistance)} m)</span>
                <input
                  type="range"
                  min={40}
                  max={320}
                  step={10}
                  value={godRaysParams.maxDistance}
                  onChange={(e) => updateGodRaysParams({ maxDistance: Number(e.target.value) })}
                />
              </label>
              <button className="shot-btn" onClick={resetGodRaysParams}>
                Reset God Rays Defaults
              </button>
            </div>
          </details>

          <details className="profile-box" style={{ fontSize: 11, lineHeight: 1.45 }}>
            <summary style={{ cursor: 'pointer', fontWeight: 600, color: '#f3c677' }}>
              Procedural Rules &amp; Texture Controls
            </summary>
            <div style={{ marginTop: 8, display: 'grid', gap: 8 }}>
              <label className="setting-row">
                <span>Fixed Seed</span>
                <input
                  type="number"
                  step={1}
                  value={proceduralRules.seed}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isFinite(n)) {
                      updateProceduralRules({ seed: n });
                      updateTextureParams({ seed: n });
                    }
                  }}
                />
              </label>
              <label className="setting-row">
                <span>Terrace Spacing ({proceduralRules.houseSpacingM.toFixed(1)} m)</span>
                <input
                  type="range"
                  min={11.5}
                  max={18.0}
                  step={0.5}
                  value={proceduralRules.houseSpacingM}
                  onChange={(e) => updateProceduralRules({ houseSpacingM: Number(e.target.value) })}
                />
              </label>
              <label className="setting-row">
                <span>House Scale ({proceduralRules.houseScale.toFixed(2)}×)</span>
                <input
                  type="range"
                  min={0.85}
                  max={1.18}
                  step={0.01}
                  value={proceduralRules.houseScale}
                  onChange={(e) => updateProceduralRules({ houseScale: Number(e.target.value) })}
                />
              </label>
              <label className="setting-row">
                <span>Layout Variation ({Math.round(proceduralRules.variation * 100)}%)</span>
                <input
                  type="range"
                  min={0}
                  max={1.5}
                  step={0.05}
                  value={proceduralRules.variation}
                  onChange={(e) => updateProceduralRules({ variation: Number(e.target.value) })}
                />
              </label>
              <label className="setting-row">
                <span>Vegetation Density ({Math.round(proceduralRules.vegetationDensity * 100)}%)</span>
                <input
                  type="range"
                  min={0.5}
                  max={1.5}
                  step={0.05}
                  value={proceduralRules.vegetationDensity}
                  onChange={(e) => updateProceduralRules({ vegetationDensity: Number(e.target.value) })}
                />
              </label>
              <label className="setting-row">
                <span>Texture Pattern Scale ({textureParams.patternScale.toFixed(2)}×)</span>
                <input
                  type="range"
                  min={0.6}
                  max={1.6}
                  step={0.05}
                  value={textureParams.patternScale}
                  onChange={(e) => updateTextureParams({ patternScale: Number(e.target.value) })}
                />
              </label>
              <label className="setting-row">
                <span>Pattern Density ({(textureParams.patternDensity ?? 1).toFixed(2)}×)</span>
                <input
                  type="range"
                  min={0.5}
                  max={1.8}
                  step={0.05}
                  value={textureParams.patternDensity ?? 1}
                  onChange={(e) => updateTextureParams({ patternDensity: Number(e.target.value) })}
                />
              </label>
              <label className="setting-row">
                <span>Texture Contrast ({(textureParams.contrast ?? 1).toFixed(2)}×)</span>
                <input
                  type="range"
                  min={0.5}
                  max={1.6}
                  step={0.05}
                  value={textureParams.contrast ?? 1}
                  onChange={(e) => updateTextureParams({ contrast: Number(e.target.value) })}
                />
              </label>
              <label className="setting-row">
                <span>Color Variation ({Math.round(textureParams.variation * 100)}%)</span>
                <input
                  type="range"
                  min={0}
                  max={1.5}
                  step={0.05}
                  value={textureParams.variation}
                  onChange={(e) => updateTextureParams({ variation: Number(e.target.value) })}
                />
              </label>
              <label className="setting-row">
                <span>Surface Detail ({Math.round((textureParams.surfaceDetail ?? 1) * 100)}%)</span>
                <input
                  type="range"
                  min={0.3}
                  max={1.8}
                  step={0.05}
                  value={textureParams.surfaceDetail ?? 1}
                  onChange={(e) => updateTextureParams({ surfaceDetail: Number(e.target.value) })}
                />
              </label>
              <label className="setting-row">
                <span>Weathering ({Math.round((textureParams.weathering ?? 1) * 100)}%)</span>
                <input
                  type="range"
                  min={0}
                  max={1.6}
                  step={0.05}
                  value={textureParams.weathering ?? 1}
                  onChange={(e) => updateTextureParams({ weathering: Number(e.target.value) })}
                />
              </label>
              <label className="setting-check">
                <input
                  type="checkbox"
                  checked={procGeometry}
                  onChange={(e) => setProcGeometry(e.target.checked)}
                />
                Hierarchical procedural houses, walls &amp; rock (off = legacy simple geometry)
              </label>
              <label className="setting-row">
                <span>Masonry Irregularity ({Math.round(geoParams.irregularity * 100)}%)</span>
                <input
                  type="range"
                  min={0}
                  max={1.5}
                  step={0.05}
                  value={geoParams.irregularity}
                  onChange={(e) => updateGeoParams({ irregularity: Number(e.target.value) })}
                />
              </label>
              <label className="setting-row">
                <span>Geometry Detail Density ({geoParams.detail.toFixed(2)}×)</span>
                <input
                  type="range"
                  min={0.6}
                  max={1.6}
                  step={0.05}
                  value={geoParams.detail}
                  onChange={(e) => updateGeoParams({ detail: Number(e.target.value) })}
                />
              </label>
              <label className="setting-row">
                <span>Detail LOD Distance ({geoParams.lodScale.toFixed(2)}×)</span>
                <input
                  type="range"
                  min={0.5}
                  max={2}
                  step={0.05}
                  value={geoParams.lodScale}
                  onChange={(e) => updateGeoParams({ lodScale: Number(e.target.value) })}
                />
              </label>
              <button
                className="shot-btn"
                onClick={() => {
                  resetProceduralRules();
                  resetTextureParams();
                  resetGeoParams();
                }}
              >
                Reset Procedural Defaults
              </button>
            </div>
          </details>

          <details className="profile-box" style={{ fontSize: 11, lineHeight: 1.45 }}>
            <summary style={{ cursor: 'pointer', fontWeight: 600, color: '#f3c677' }}>
              Visual Techniques Matrix (31 / 31 Implemented)
            </summary>
            <div style={{ marginTop: 6, color: '#cbd5e1' }}>
              <strong>Geometry:</strong> Beveling · Subdivision · Procedural Modeling (seeded rules) · Cliff &amp; Boulder Displacement<br />
              <strong>Textures &amp; Surfaces:</strong> Two-Scale Seeded Noise · Baked Procedural Textures · Normal Maps · Roughness Maps · Triplanar Rock &amp; Terrain<br />
              <strong>Materials:</strong> Calibrated PBR · Glass Transmission · SSS · Alpha Masking (coverage-preserving mipmaps &amp; shadows) · Emissive Coals<br />
              <strong>Lighting:</strong> Fresnel Rim · Tuned GTAO (N8AO) · PCSS Soft Shadows · Planar Reflections · Baked Ground-Bounce GI<br />
              <strong>Post &amp; Water:</strong> Selective Bloom · Single-Pass ACES · Seabed Water Caustics · Coastal Flow Maps · Event-Driven Pooled Particles<br />
              <strong>Atmosphere &amp; World:</strong> Localized Coastal Mist · Volumetric Light Shafts · Screen-Space God Rays · Volumetric 3D Clouds · Frustum-Culled Tiled Foliage · World Dressing · Fractal Trees<br />
              <span style={{ opacity: 0.78 }}>
                Scaling: <strong>Low</strong> uses 1024 PCF fallback, 2D cirrus &amp; distance fog; <strong>Balanced</strong> adds 2048 8-sample PCSS, half-res GTAO, coastal mist &amp; god rays; <strong>High</strong> adds 14-sample PCSS, full-res GTAO, bloom, volumetric clouds/shafts &amp; glass transmission.
              </span>
            </div>
          </details>
        </div>
      </div>
    </div>
  );
}
