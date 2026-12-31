import { useIasosStore } from '../state/useIasosStore.ts';
import { historianAudio } from '../audio/historianAudio.ts';
import { SPATIAL_REF } from '../data/siteData.ts';

export function LandingOverlay() {
  const startCity = useIasosStore((s) => s.startCity);
  const openOverview = useIasosStore((s) => s.openOverview);
  const setShowSettings = useIasosStore((s) => s.setShowSettings);
  const historianMuted = useIasosStore((s) => s.historianMuted);

  return (
    <div className="landing-backdrop" role="dialog" aria-labelledby="landing-title">
      <div className="landing-card">
        <div className="landing-kicker">Caria · Near Kıyıkışlacık, Milas</div>
        <h1 id="landing-title" className="landing-title">
          IASOS · CIRCA 150 CE
        </h1>
        <p className="landing-subtitle">Evidence-based historical reconstruction</p>

        <div className="provisional-banner" role="status">
          <strong>Fallback 30 m DEM (Copernicus GLO-30, E16); broad relief only.</strong>{' '}
          Real peninsula silhouette, 53.94 m Acropolis ridge, and Güllük Gulf horizon are
          projected to EPSG:32635 (UTM 35N). Bouleuterion ground dimensions match E02 Table 1
          (k = 25.644 m). Street-scale 2021 photogrammetry (E09) has not yet been obtained.
        </div>

        <p className="landing-copy">
          Walk freely at human eye level from the Roman Agora into the Bouleuterion,
          inspect per-component confidence levels (A–D), and switch between the ~150 CE
          Antonine snapshot and Present Evidence outlines.
        </p>

        <div className="landing-actions">
          <button
            className="btn btn-primary"
            onClick={() => {
              openOverview();
              historianAudio.startTour(0, true);
            }}
          >
            ▶ Begin Narrated Tour
          </button>
          <button className="btn btn-secondary" onClick={startCity}>
            Enter City (Walk)
          </button>
          <button
            className={`btn btn-ghost${historianMuted ? '' : ' active'}`}
            aria-pressed={!historianMuted}
            onClick={() => historianAudio.setMuted(!historianMuted, true)}
          >
            {historianMuted ? '🔇 Audio Off' : '🔊 Audio On'}
          </button>
          <button className="btn btn-ghost" onClick={() => setShowSettings(true)}>
            Settings
          </button>
        </div>

        <div className="landing-meta">
          <span>Frame: {SPATIAL_REF.orientationConvention}</span>
          <span>Controls: WASD / Arrows · Drag or dbl-click to look · M Map · E Inspect</span>
        </div>
      </div>
    </div>
  );
}
