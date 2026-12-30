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
          <label className="setting-row">
            <span>
              Graphics Quality (does not alter geometry or collision)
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
              {qualityPreset === 'low' ? '1024 PCF shadows and reduced foliage'
                : qualityPreset === 'balanced' ? '1024 PCF shadows, LOD vegetation, coastal mist and volumetric shafts'
                : '2048 PCSS shadows (14 samples), full GTAO, bloom and volumetric clouds'}
            </small>
          </label>

          <label className="setting-check">
            <input
              type="checkbox"
              checked={dofEnabled}
              onChange={(e) => setDofEnabled(e.target.checked)}
            />
            Soft distant focus (Depth of Field — Balanced &amp; High)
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

          <details className="asset-group">
            <summary>View &amp; Evidence</summary>
            <div className="asset-controls">
              <p>Switch between the c. 150 CE reconstruction and Present Evidence overlays, open the map, or reset to the nearest safe waypoint.</p>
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
            </div>
          </details>

          <AgoraSettings dirty={marks.agora} />
          <details className="asset-group" open>
            <summary>
              Sun &amp; reflected light
              <DirtyMark show={marks.sun} />
            </summary>
            <div className="asset-controls">
              <p>The preset changes the whole scene. Reflected light fills shaded walls, porticoes and interiors.</p>
              <label className="setting-row">
                <span>Lighting preset</span>
                <select
                  value={lightingPreset}
                  onChange={(e) => setLightingPreset(e.target.value as LightingPreset)}
                >
                  <option value="daylight">Clear Late Afternoon</option>
                  <option value="late_afternoon">Warm Late Afternoon (Default)</option>
                </select>
              </label>
              <label className="setting-check">
                <input
                  type="checkbox"
                  checked={giEnabled}
                  onChange={(e) => setGiEnabled(e.target.checked)}
                />
                Enable reflected light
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
            </div>
          </details>

          <details className="asset-group">
            <summary>
              Sunbeams &amp; haze
              <DirtyMark show={marks.godRays} />
            </summary>
            <div className="asset-controls">
              <p>Adjust shafts of light through openings and around columns. Availability depends on graphics quality.</p>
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
                  max={6}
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
                  max={6}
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
                  max={6}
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
              <button className="shot-btn" onClick={resetGodRaysParams}>
                Reset God Rays Defaults
              </button>
            </div>
          </details>

          <details className="asset-group">
            <summary>
              Camera &amp; movement
              <DirtyMark show={marks.camera} />
            </summary>
            <div className="asset-controls">
              <p>Adjust the view, walking controls and harbour camera.</p>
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
                <span>Walk look sensitivity ({settings.sensitivity.toFixed(1)}×)</span>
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
                <span>Drone / camera sensitivity ({settings.orbitSensitivity.toFixed(1)}×)</span>
                <input type="range" min={0.2} max={6} step={0.1} value={settings.orbitSensitivity}
                  onChange={e => updateSettings({ orbitSensitivity: Number(e.target.value) })} />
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
            </div>
          </details>

          <details className="asset-group">
            <summary>
              Houses &amp; terraces
              <DirtyMark show={marks.houses} />
            </summary>
            <div className="asset-controls">
              <p>Spacing and size affect reconstructed homes. Monument dimensions stay fixed.</p>
              <label className="setting-row">
                <span>Terrace Spacing ({proceduralRules.houseSpacingM.toFixed(1)} m)</span>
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

          <details className="asset-group">
            <summary>
              Trees, shrubs &amp; ground cover
              <DirtyMark show={marks.vegetation} />
            </summary>
            <div className="asset-controls">
              <p>Toggle terrain foliage or scattered ground stones, or adjust their density on the landscape.</p>
              <label className="setting-check">
                <input
                  type="checkbox"
                  checked={showVegetation}
                  onChange={(e) => setShowVegetation(e.target.checked)}
                />
                Show vegetation (trees, shrubs, grass &amp; shadows)
              </label>
              <label className="setting-check">
                <input
                  type="checkbox"
                  checked={showTerrainRocks}
                  onChange={(e) => setShowTerrainRocks(e.target.checked)}
                />
                Show small terrain rocks &amp; stones (scattered rocks, pebbles &amp; shadows)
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
              <label className="setting-row">
                <span>Boulders &amp; Rocks Density ({Math.round(proceduralRules.rockDensity * 100)}%)</span>
                <input
                  type="range"
                  min={0}
                  max={4.5}
                  step={0.05}
                  value={proceduralRules.rockDensity}
                  onChange={(e) => updateProceduralRules({ rockDensity: Number(e.target.value) })}
                />
              </label>
            </div>
          </details>

          <details className="asset-group">
            <summary>
              Walls, houses &amp; boulders
              <DirtyMark show={marks.geometry} />
            </summary>
            <div className="asset-controls">
              <p>Control stone shapes and how far detailed geometry remains visible.</p>
              <label className="setting-check">
                <input
                  type="checkbox"
                  checked={procGeometry}
                  onChange={(e) => setProcGeometry(e.target.checked)}
                />
                Use detailed houses, walls and rocks
              </label>
              <label className="setting-row">
                <span>Stone shape variation ({Math.round(geoParams.irregularity * 100)}%)</span>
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
              <button className="shot-btn" onClick={resetGeoParams}>Reset geometry</button>
            </div>
          </details>

          <details className="asset-group">
            <summary>
              Stone, paving &amp; roof tiles
              <DirtyMark show={marks.materials} />
            </summary>
            <div className="asset-controls">
              <p>Shared material controls also affect timber and plaster. Weathering adds stains, worn joints and fine cracks to masonry, seats and pillars.</p>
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
                <span>Pattern scale ({textureParams.patternScale.toFixed(2)}×)</span>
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
                <span>Pattern Density ({(textureParams.patternDensity ?? 1).toFixed(2)}×)</span>
                <input
                  type="range"
                  min={0.5}
                  max={5.4}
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
            </div>
          </details>

          <details className="asset-group">
            <summary>
              Shoreline &amp; sea level
              <DirtyMark show={marks.shoreline} />
            </summary>
            <div className="asset-controls">
              <p>Compare the modern shoreline with hypothetical water levels.</p>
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
            </div>
          </details>

          <details className="asset-group">
            <summary>
              Shared surface relief
              <DirtyMark show={marks.normals} />
            </summary>
            <div className="asset-controls">
              <p>Change how strongly light reveals fine bumps on terrain, masonry, wood and other materials. Shapes stay fixed.</p>
              <label className="setting-row">
                <span>Bump strength ({normalParams.normalIntensity.toFixed(2)}×)</span>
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
                <span>Fine texture strength ({normalParams.detailBlend.toFixed(2)}×)</span>
                <input
                  type="range"
                  min={0}
                  max={4.5}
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

          <details className="asset-group">
            <summary>
              Shared landscape &amp; material patterns
              <DirtyMark show={marks.noise} />
            </summary>
            <div className="asset-controls">
              <p>These settings change the natural variation in ground cover, rock, stone and wood across the scene.</p>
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
                <span>Pattern frequency ({noiseParams.frequency.toFixed(2)}×)</span>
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
                <span>Pattern strength ({noiseParams.amplitude.toFixed(2)}×)</span>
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
                <span>Layers of detail ({noiseParams.octaves})</span>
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
                <span>Fine layer strength ({noiseParams.persistence.toFixed(2)})</span>
                <input
                  type="range"
                  min={0.25}
                  max={0.95}
                  step={0.05}
                  value={noiseParams.persistence}
                  onChange={(e) => updateNoiseParams({ persistence: Number(e.target.value) })}
                />
              </label>
              <label className="setting-row">
                <span>Pattern distortion ({noiseParams.domainWarp.toFixed(2)}×)</span>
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
              <button className="shot-btn" onClick={resetNoiseParams}>
                Reset Noise Defaults
              </button>
            </div>
          </details>

          <details className="asset-group">
            <summary>
              Shared layout &amp; material seed
              <DirtyMark show={marks.seed} />
            </summary>
            <div className="asset-controls">
              <p>The seed changes house placement, vegetation and textures together. Layout variation affects houses and ground clutter.</p>
              <label className="setting-row">
                <span>Layout and texture seed</span>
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
            </div>
          </details>

          <details className="asset-group">
            <summary>
              Performance &amp; diagnostics
              <DirtyMark show={marks.diagnostics} />
            </summary>
            <div className="asset-controls">
              <p>Check frame rate, run a benchmark or inspect measurements.</p>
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
          </details>

          <details className="asset-group">
            <summary>Reset scene generation</summary>
            <div className="asset-controls">
              <p>Restore house layout, vegetation, material and geometry settings together.</p>
              <button
                className="shot-btn"
                onClick={() => {
                  resetProceduralRules();
                  resetTextureParams();
                  resetGeoParams();
                }}
              >
                Reset layout, materials and geometry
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
        <SaveDefaults dirty={marks.any} />
      </aside>
  );
}
