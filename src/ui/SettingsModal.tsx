import { useEffect, useState } from 'react';
import { agoraControls, agoraGroups, finishKeys, groupKeys, normalizeAgora } from '../world/agoraFinishes.ts';
import {
  formatSettingsSnapshotJson,
  getUncopiedSettingsMarks,
  saveSettingsDefaults,
  useIasosStore,
  type EvidenceOverlay,
  type LightingPreset,
  type QualityPreset,
  type ShorelineMode,
} from '../state/useIasosStore.ts';
import type { GodRaysSamplingQuality } from '../world/godRaysMath.ts';

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback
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

function DirtyMark({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <span
      className="dirty-dot"
      title="Changed — not copied to clipboard yet"
      aria-label="Uncopied change"
    />
  );
}

function SaveDefaults({ dirty }: { dirty: boolean }) {
  const [message, setMessage] = useState('');
  const markSettingsCopied = useIasosStore((s) => s.markSettingsCopied);
  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(''), 3500);
    return () => window.clearTimeout(timer);
  }, [message]);
  return (
    <footer className="settings-save">
      <div className="settings-save-actions">
        <button className="btn btn-primary" onClick={() => {
          setMessage(saveSettingsDefaults() ? 'Defaults saved in this browser.' : 'Could not save. Check browser storage permissions.');
        }}>Save as default</button>
        <button
          className={`btn ${dirty ? 'btn-uncopied' : ''}`}
          onClick={async () => {
            const ok = await copyTextToClipboard(formatSettingsSnapshotJson());
            if (ok) markSettingsCopied();
            setMessage(ok ? 'Settings copied to clipboard.' : 'Could not copy to clipboard.');
          }}
        >
          Copy to clipboard
          <DirtyMark show={dirty} />
        </button>
      </div>
      <small role="status">
        {message || (dirty ? 'Unsaved changes since last copy.' : 'Use these settings next time in this browser.')}
      </small>
    </footer>
  );
}

function AgoraSettings({ dirty }: { dirty: boolean }) {
  const finishes = useIasosStore(s => s.agoraFinishes);
  const update = useIasosStore(s => s.updateAgora);
  return (
    <details className="asset-group">
      <summary>
        Roman Agora
        <DirtyMark show={dirty} />
      </summary>
      <div className="asset-controls">
        <p>Local finishes for the Agora only. Crack visibility increases with weathering. Block size changes the pattern on the surface.</p>
        {groupKeys.map(group => (
          <fieldset key={group} className="agora-controls">
            <legend>{agoraGroups[group]}</legend>
            {finishKeys.map(key => {
              if (key === 'size' && group !== 'walls' && group !== 'paving') return null;
              const [label, min, max] = agoraControls[key];
              const value = finishes[group][key];
              const title = group === 'paving' && key === 'size' ? 'Tile size' : label;
              return (
                <label key={key} className="setting-row">
                  <span>{title} ({Math.round(value*100)}%)</span>
                  <input type="range" min={min} max={max} step={0.05} value={value}
                    aria-label={agoraGroups[group] + ' ' + title}
                    onChange={e => update(group, { [key]: Number(e.target.value) })} />
                </label>
              );
            })}
            <button className="shot-btn" onClick={() => update(group, normalizeAgora()[group])}>Reset {agoraGroups[group].toLowerCase()}</button>
          </fieldset>
        ))}
      </div>
    </details>
  );
}

export function SettingsModal() {
  const showSettings = useIasosStore((s) => s.showSettings);
  const settings = useIasosStore((s) => s.settings);
  const qualityPreset = useIasosStore((s) => s.qualityPreset);
  const lightingPreset = useIasosStore((s) => s.lightingPreset);
  const shorelineMode = useIasosStore((s) => s.shorelineMode);
  const showDevOverlay = useIasosStore((s) => s.showDevOverlay);
  const showVegetation = useIasosStore((s) => s.showVegetation);
  const showTerrainRocks = useIasosStore((s) => s.showTerrainRocks);
  const benchmark = useIasosStore((s) => s.benchmark);
  const perfStats = useIasosStore((s) => s.perfStats);
  const proceduralRules = useIasosStore((s) => s.proceduralRules);
  const textureParams = useIasosStore((s) => s.textureParams);
  const setShowSettings = useIasosStore((s) => s.setShowSettings);
  const setShowDevOverlay = useIasosStore((s) => s.setShowDevOverlay);
  const setShowVegetation = useIasosStore((s) => s.setShowVegetation);
  const setShowTerrainRocks = useIasosStore((s) => s.setShowTerrainRocks);
  const updateSettings = useIasosStore((s) => s.updateSettings);
  const updateProceduralRules = useIasosStore((s) => s.updateProceduralRules);
  const resetProceduralRules = useIasosStore((s) => s.resetProceduralRules);
  const updateTextureParams = useIasosStore((s) => s.updateTextureParams);
  const resetTextureParams = useIasosStore((s) => s.resetTextureParams);
  const geoParams = useIasosStore((s) => s.geoParams);
  const procGeometry = useIasosStore((s) => s.procGeometry);
  const dofEnabled = useIasosStore((s) => s.dofEnabled);
  const giEnabled = useIasosStore((s) => s.giEnabled);
  const giIntensity = useIasosStore((s) => s.giIntensity);
  const godRaysParams = useIasosStore((s) => s.godRaysParams);
  const normalParams = useIasosStore((s) => s.normalParams);
  const noiseParams = useIasosStore((s) => s.noiseParams);
  const updateGeoParams = useIasosStore((s) => s.updateGeoParams);
  const resetGeoParams = useIasosStore((s) => s.resetGeoParams);
  const setProcGeometry = useIasosStore((s) => s.setProcGeometry);
  const setDofEnabled = useIasosStore((s) => s.setDofEnabled);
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
  const historicalLayer = useIasosStore((s) => s.historicalLayer);
  const evidenceOverlay = useIasosStore((s) => s.evidenceOverlay);
  const setHistoricalLayer = useIasosStore((s) => s.setHistoricalLayer);
  const setEvidenceOverlay = useIasosStore((s) => s.setEvidenceOverlay);
  const setShowMap = useIasosStore((s) => s.setShowMap);
  const resetToNearestSafeWaypoint = useIasosStore((s) => s.resetToNearestSafeWaypoint);
  const cameraMode = useIasosStore((s) => s.cameraMode);
  const droneRecorderOpen = useIasosStore((s) => s.droneRecorderOpen);
  const droneFlightStatus = useIasosStore((s) => s.droneFlightStatus);
  const setDroneRecorderOpen = useIasosStore((s) => s.setDroneRecorderOpen);
  const setCameraMode = useIasosStore((s) => s.setCameraMode);

  const agoraFinishes = useIasosStore((s) => s.agoraFinishes);
  const lastCopiedSettingsJson = useIasosStore((s) => s.lastCopiedSettingsJson);

  if (!showSettings) return null;

  const marks = getUncopiedSettingsMarks({
    settings,
    qualityPreset,
    lightingPreset,
    shorelineMode,
    showDevOverlay,
    showVegetation,
    showTerrainRocks,
    procGeometry,
    giEnabled,
    giIntensity,
    proceduralRules,
    textureParams,
    agoraFinishes,
    geoParams,
    godRaysParams,
    normalParams,
    noiseParams,
    lastCopiedSettingsJson,
  });

  const isHigh = qualityPreset === 'high';
  const dirtyDisplay = marks.sun || marks.godRays;
  const dirtyLandscape = marks.vegetation || marks.shoreline || marks.houses;
  const dirtyMaterials = marks.agora || marks.materials || marks.normals || marks.geometry || marks.noise || marks.seed;
  const dirtyCamera = marks.camera;
  const dirtyDiag = marks.diagnostics;

  return (
      <aside className="settings-dock" id="settings-dock" aria-labelledby="settings-title">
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
          {/* Top Bar: Quality Preset + Summary + Drone Recorder */}
          <label className="setting-row">
            <span>
              Graphics Quality
              <DirtyMark show={marks.quality} />
            </span>
            <select
              value={qualityPreset}
              onChange={(e) => setQualityPreset(e.target.value as QualityPreset)}
            >
              <option value="low">Mobile / Low</option>
              <option value="balanced">Balanced</option>
              <option value="high">Desktop High</option>
            </select>
            <small className="preset-description">
              {qualityPreset === 'low' ? '1024 PCF shadows and simplified sky/foliage'
                : qualityPreset === 'balanced' ? '1024 PCF shadows, baked GI, mist & LOD foliage'
                : '2048 PCSS soft shadows, full AO, bloom, volumetric clouds & god rays'}
            </small>
          </label>

          <button
            type="button"
            className="shot-btn"
            style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
            onClick={() => {
              const isOpen = cameraMode === 'drone' && droneRecorderOpen;
              if (isOpen) {
                setDroneRecorderOpen(false);
              } else {
                setCameraMode('drone');
                setDroneRecorderOpen(true);
                setShowSettings(false);
              }
            }}
          >
            <span
              className={`rec-dot ${droneFlightStatus === 'recording' ? 'recording' : droneFlightStatus === 'playing' ? 'playing' : ''}`}
              aria-hidden="true"
            />
            {cameraMode === 'drone' && droneRecorderOpen
              ? 'Hide Drone Recorder'
              : 'Record Drone Path'}
          </button>

          {/* Group 1: Display & Lighting */}
          <details className="asset-group">
            <summary>
              Display &amp; Lighting
              <DirtyMark show={dirtyDisplay} />
            </summary>
            <div className="asset-controls">
              <label className="setting-row">
                <span>Lighting preset</span>
                <select
                  value={lightingPreset}
                  onChange={(e) => setLightingPreset(e.target.value as LightingPreset)}
                >
                  <option value="sunrise">Sunrise (Dawn)</option>
                  <option value="daylight">Daylight (Clear)</option>
                  <option value="late_afternoon">Dusk / Late Afternoon (Default)</option>
                  <option value="full_moon">Full Moon (Night)</option>
                </select>
              </label>
              <label className="setting-check">
                <input
                  type="checkbox"
                  checked={giEnabled}
                  onChange={(e) => setGiEnabled(e.target.checked)}
                />
                Enable reflected light (GI)
              </label>
              <label className="setting-row">
                <span>Reflected light strength ({giIntensity.toFixed(2)}×)</span>
                <input
                  type="range"
                  min={0}
                  max={4.8}
                  step={0.05}
                  value={giIntensity}
                  onChange={(e) => setGiIntensity(Number(e.target.value))}
                />
              </label>
              <label className="setting-check">
                <input
                  type="checkbox"
                  checked={dofEnabled}
                  onChange={(e) => setDofEnabled(e.target.checked)}
                />
                Soft distant focus (Depth of Field)
              </label>

              <details className="asset-group">
                <summary>
                  Sunbeams &amp; Haze
                  <DirtyMark show={marks.godRays} />
                </summary>
                <div className="asset-controls">
                  <p>Atmospheric shafts and coastal haze.{!isHigh ? ' Extra screen-space ray controls unlock in Desktop High.' : ''}</p>
                  <label className="setting-check">
                    <input
                      type="checkbox"
                      checked={godRaysParams.enabled}
                      onChange={(e) => updateGodRaysParams({ enabled: e.target.checked })}
                    />
                    Enable light shafts &amp; god rays
                  </label>
                  <label className="setting-row">
                    <span>Scattering Intensity ({godRaysParams.scatteringIntensity.toFixed(2)}×)</span>
                    <input
                      type="range"
                      min={0}
                      max={6}
                      step={0.05}
                      value={godRaysParams.scatteringIntensity}
                      onChange={(e) => updateGodRaysParams({ scatteringIntensity: Number(e.target.value) })}
                    />
                  </label>
                  <label className="setting-row">
                    <span>Atmospheric Density ({godRaysParams.atmosphericDensity.toFixed(2)}×)</span>
                    <input
                      type="range"
                      min={0}
                      max={6}
                      step={0.05}
                      value={godRaysParams.atmosphericDensity}
                      onChange={(e) => updateGodRaysParams({ atmosphericDensity: Number(e.target.value) })}
                    />
                  </label>
                  {isHigh && (
                    <>
                      <label className="setting-row">
                        <span>Beam Softness ({godRaysParams.beamSoftness.toFixed(2)}×)</span>
                        <input
                          type="range"
                          min={0.2}
                          max={6}
                          step={0.05}
                          value={godRaysParams.beamSoftness}
                          onChange={(e) => updateGodRaysParams({ beamSoftness: Number(e.target.value) })}
                        />
                      </label>
                      <label className="setting-row">
                        <span>Distance Falloff ({godRaysParams.falloff.toFixed(2)}×)</span>
                        <input
                          type="range"
                          min={0.4}
                          max={6.6}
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
                          max={960}
                          step={10}
                          value={godRaysParams.maxDistance}
                          onChange={(e) => updateGodRaysParams({ maxDistance: Number(e.target.value) })}
                        />
                      </label>
                    </>
                  )}
                  <button className="shot-btn" onClick={resetGodRaysParams}>
                    Reset Sunbeams &amp; Haze
                  </button>
                </div>
              </details>
            </div>
          </details>

          {/* Group 2: Landscape & World */}
          <details className="asset-group">
            <summary>
              Landscape &amp; World
              <DirtyMark show={dirtyLandscape} />
            </summary>
            <div className="asset-controls">
              <label className="setting-check">
                <input
                  type="checkbox"
                  checked={showVegetation}
                  onChange={(e) => setShowVegetation(e.target.checked)}
                />
                Show vegetation (trees, shrubs &amp; shadows)
              </label>
              <label className="setting-row">
                <span>Vegetation Density ({Math.round(proceduralRules.vegetationDensity * 100)}%)</span>
                <input
                  type="range"
                  min={0.5}
                  max={4.5}
                  step={0.05}
                  value={proceduralRules.vegetationDensity}
                  onChange={(e) => updateProceduralRules({ vegetationDensity: Number(e.target.value) })}
                />
              </label>
              <label className="setting-check">
                <input
                  type="checkbox"
                  checked={showTerrainRocks}
                  onChange={(e) => setShowTerrainRocks(e.target.checked)}
                />
                Show terrain rocks &amp; scree stones
              </label>
              <label className="setting-row">
                <span>Rocks &amp; Boulders Density ({Math.round(proceduralRules.rockDensity * 100)}%)</span>
                <input
                  type="range"
                  min={0}
                  max={4.5}
                  step={0.05}
                  value={proceduralRules.rockDensity}
                  onChange={(e) => updateProceduralRules({ rockDensity: Number(e.target.value) })}
                />
              </label>
              <label className="setting-row">
                <span>Shoreline Scenario</span>
                <select
                  value={shorelineMode}
                  onChange={(e) => setShorelineMode(e.target.value as ShorelineMode)}
                >
                  <option value="modern_approx">Modern GLO-30 Approx. (Default)</option>
                  <option value="uncertainty_band">Show ±0.6 m Uncertainty Band</option>
                  <option value="minus_0_5m">Hypothetical -0.5 m Test</option>
                </select>
              </label>
              <label className="setting-row">
                <span>Terrace House Spacing ({proceduralRules.houseSpacingM.toFixed(1)} m)</span>
                <input
                  type="range"
                  min={11.5}
                  max={54.0}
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
                  max={3.54}
                  step={0.01}
                  value={proceduralRules.houseScale}
                  onChange={(e) => updateProceduralRules({ houseScale: Number(e.target.value) })}
                />
              </label>
            </div>
          </details>

          {/* Group 3: Materials & Architecture */}
          <details className="asset-group">
            <summary>
              Materials &amp; Architecture
              <DirtyMark show={dirtyMaterials} />
            </summary>
            <div className="asset-controls">
              <AgoraSettings dirty={marks.agora} />

              <label className="setting-row">
                <span>Weathering ({Math.round((textureParams.weathering ?? 1) * 100)}%)</span>
                <input
                  type="range"
                  min={0}
                  max={4.8}
                  step={0.05}
                  value={textureParams.weathering ?? 1}
                  onChange={(e) => updateTextureParams({ weathering: Number(e.target.value) })}
                />
              </label>
              <label className="setting-row">
                <span>Pattern Scale ({textureParams.patternScale.toFixed(2)}×)</span>
                <input
                  type="range"
                  min={0.6}
                  max={4.8}
                  step={0.05}
                  value={textureParams.patternScale}
                  onChange={(e) => updateTextureParams({ patternScale: Number(e.target.value) })}
                />
              </label>
              <label className="setting-row">
                <span>Texture Contrast ({(textureParams.contrast ?? 1).toFixed(2)}×)</span>
                <input
                  type="range"
                  min={0.5}
                  max={4.8}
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
                  max={4.5}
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
                  max={5.4}
                  step={0.05}
                  value={textureParams.surfaceDetail ?? 1}
                  onChange={(e) => updateTextureParams({ surfaceDetail: Number(e.target.value) })}
                />
              </label>
              <label className="setting-row">
                <span>Bump Strength ({normalParams.normalIntensity.toFixed(2)}×)</span>
                <input
                  type="range"
                  min={0}
                  max={6}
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
                  max={7.5}
                  step={0.05}
                  value={normalParams.detailScale}
                  onChange={(e) => updateNormalParams({ detailScale: Number(e.target.value) })}
                />
              </label>
              <label className="setting-row">
                <span>Fine Relief Blend ({normalParams.detailBlend.toFixed(2)}×)</span>
                <input
                  type="range"
                  min={0}
                  max={4.5}
                  step={0.05}
                  value={normalParams.detailBlend}
                  onChange={(e) => updateNormalParams({ detailBlend: Number(e.target.value) })}
                />
              </label>

              <label className="setting-check">
                <input
                  type="checkbox"
                  checked={procGeometry}
                  onChange={(e) => setProcGeometry(e.target.checked)}
                />
                Use detailed stone geometry
              </label>
              <label className="setting-row">
                <span>Stone Shape Variation ({Math.round(geoParams.irregularity * 100)}%)</span>
                <input
                  type="range"
                  min={0}
                  max={4.5}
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
                  max={4.8}
                  step={0.05}
                  value={geoParams.detail}
                  onChange={(e) => updateGeoParams({ detail: Number(e.target.value) })}
                />
              </label>
              {isHigh && (
                <label className="setting-row">
                  <span>Full-detail viewing distance ({geoParams.lodScale.toFixed(2)}×)</span>
                  <input
                    type="range"
                    min={0.5}
                    max={6}
                    step={0.05}
                    value={geoParams.lodScale}
                    onChange={(e) => updateGeoParams({ lodScale: Number(e.target.value) })}
                  />
                </label>
              )}

              <details className="asset-group">
                <summary>
                  Advanced Pattern &amp; Seed
                  <DirtyMark show={marks.noise || marks.seed} />
                </summary>
                <div className="asset-controls">
                  <p>Unified seed updates layout, vegetation, stone placement and procedural noise together.</p>
                  <label className="setting-row">
                    <span>Unified World Seed</span>
                    <input
                      type="number"
                      step={1}
                      value={proceduralRules.seed}
                      onChange={(e) => {
                        const n = Number(e.target.value);
                        if (Number.isFinite(n)) {
                          updateProceduralRules({ seed: n });
                          updateTextureParams({ seed: n });
                          updateNoiseParams({ seed: n });
                        }
                      }}
                    />
                  </label>
                  <label className="setting-row">
                    <span>Layout Variation ({Math.round(proceduralRules.variation * 100)}%)</span>
                    <input
                      type="range"
                      min={0}
                      max={4.5}
                      step={0.05}
                      value={proceduralRules.variation}
                      onChange={(e) => updateProceduralRules({ variation: Number(e.target.value) })}
                    />
                  </label>
                  <label className="setting-row">
                    <span>Pattern Frequency ({noiseParams.frequency.toFixed(2)}×)</span>
                    <input
                      type="range"
                      min={0.4}
                      max={6.6}
                      step={0.05}
                      value={noiseParams.frequency}
                      onChange={(e) => updateNoiseParams({ frequency: Number(e.target.value) })}
                    />
                  </label>
                  <label className="setting-row">
                    <span>Pattern Strength ({noiseParams.amplitude.toFixed(2)}×)</span>
                    <input
                      type="range"
                      min={0}
                      max={5.4}
                      step={0.05}
                      value={noiseParams.amplitude}
                      onChange={(e) => updateNoiseParams({ amplitude: Number(e.target.value) })}
                    />
                  </label>
                  <label className="setting-row">
                    <span>Pattern Distortion ({noiseParams.domainWarp.toFixed(2)}×)</span>
                    <input
                      type="range"
                      min={0}
                      max={6}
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
                      max={4.8}
                      step={0.05}
                      value={noiseParams.variationIntensity}
                      onChange={(e) => updateNoiseParams({ variationIntensity: Number(e.target.value) })}
                    />
                  </label>
                  {isHigh && (
                    <>
                      <label className="setting-row">
                        <span>Noise Octaves ({noiseParams.octaves})</span>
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
                        <span>Octave Persistence ({noiseParams.persistence.toFixed(2)})</span>
                        <input
                          type="range"
                          min={0.25}
                          max={0.95}
                          step={0.05}
                          value={noiseParams.persistence}
                          onChange={(e) => updateNoiseParams({ persistence: Number(e.target.value) })}
                        />
                      </label>
                    </>
                  )}
                  <button
                    className="shot-btn"
                    onClick={() => {
                      resetProceduralRules();
                      resetTextureParams();
                      resetGeoParams();
                      resetNormalParams();
                      resetNoiseParams();
                    }}
                  >
                    Reset All Generation Defaults
                  </button>
                </div>
              </details>
            </div>
          </details>

          {/* Group 4: Camera & Controls */}
          <details className="asset-group">
            <summary>
              Camera &amp; Controls
              <DirtyMark show={dirtyCamera} />
            </summary>
            <div className="asset-controls">
              <label className="setting-row">
                <span>Field of View ({settings.fov}°)</span>
                <input
                  type="range"
                  min={55}
                  max={120}
                  value={settings.fov}
                  onChange={(e) => updateSettings({ fov: Number(e.target.value) })}
                />
              </label>
              <label className="setting-row">
                <span>Walk Look Sensitivity ({settings.sensitivity.toFixed(1)}×)</span>
                <input
                  type="range"
                  min={0.4}
                  max={6.6}
                  step={0.1}
                  value={settings.sensitivity}
                  onChange={(e) => updateSettings({ sensitivity: Number(e.target.value) })}
                />
              </label>
              <label className="setting-row">
                <span>Drone / Orbit Sensitivity ({settings.orbitSensitivity.toFixed(1)}×)</span>
                <input
                  type="range"
                  min={0.2}
                  max={6}
                  step={0.1}
                  value={settings.orbitSensitivity}
                  onChange={(e) => updateSettings({ orbitSensitivity: Number(e.target.value) })}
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
                Reduced motion
              </label>
              <label className="setting-check">
                <input
                  type="checkbox"
                  checked={settings.sprintEnabled}
                  onChange={(e) => updateSettings({ sprintEnabled: e.target.checked })}
                />
                Allow Shift sprint (~7.2 m/s)
              </label>
              <label className="setting-check">
                <input
                  type="checkbox"
                  checked={settings.showTouchControls}
                  onChange={(e) => updateSettings({ showTouchControls: e.target.checked })}
                />
                Show on-screen touch controls
              </label>
            </div>
          </details>

          {/* Group 5: View, Evidence & Diagnostics */}
          <details className="asset-group">
            <summary>
              View, Evidence &amp; Diagnostics
              <DirtyMark show={dirtyDiag} />
            </summary>
            <div className="asset-controls">
              <button
                className="shot-btn"
                onClick={() =>
                  setHistoricalLayer(
                    historicalLayer === 'roman_150ce' ? 'evidence_now' : 'roman_150ce'
                  )
                }
              >
                {historicalLayer === 'roman_150ce' ? 'Switch to Evidence Mode' : 'Back to 150 CE Mode'}
              </button>
              <label className="setting-row">
                <span>Evidence Overlay</span>
                <select
                  value={evidenceOverlay}
                  onChange={(e) => setEvidenceOverlay(e.target.value as EvidenceOverlay)}
                >
                  <option value="off">Overlay: Natural</option>
                  <option value="confidence">Overlay: A–D Confidence</option>
                  <option value="strict">Overlay: Strict (No D)</option>
                </select>
              </label>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="shot-btn" style={{ flex: 1 }} onClick={() => setShowMap(true)}>
                  Open Map
                </button>
                <button className="shot-btn" style={{ flex: 1 }} onClick={resetToNearestSafeWaypoint}>
                  Reset Waypoint
                </button>
              </div>
              <label className="setting-check">
                <input
                  type="checkbox"
                  checked={showDevOverlay}
                  onChange={(e) => setShowDevOverlay(e.target.checked)}
                />
                Developer 10 m grid &amp; E02 rulers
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
                  Run 60s Trail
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
          </details>
        </div>
        <SaveDefaults dirty={marks.any} />
      </aside>
  );
}
