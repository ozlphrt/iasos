import { Canvas } from '@react-three/fiber';
import { EffectComposer, N8AO, ToneMapping } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import * as THREE from 'three';
import { IasosWorld } from './world/IasosWorld.tsx';
import { PlayerController } from './navigation/PlayerController.tsx';
import { CameraRig } from './navigation/CameraRig.tsx';
import { BenchmarkRunner } from './navigation/BenchmarkRunner.tsx';
import { LandingOverlay } from './ui/LandingOverlay.tsx';
import { Hud } from './ui/Hud.tsx';
import { SourceCard } from './ui/SourceCard.tsx';
import { OrthoMapModal } from './ui/OrthoMapModal.tsx';
import { SettingsModal } from './ui/SettingsModal.tsx';
import { TouchControls } from './ui/TouchControls.tsx';
import { useIasosStore } from './state/useIasosStore.ts';

export function App() {
  const started = useIasosStore((s) => s.started);
  const qualityPreset = useIasosStore((s) => s.qualityPreset);
  const contextLost = useIasosStore((s) => s.contextLost);
  const setContextLost = useIasosStore((s) => s.setContextLost);
  const settings = useIasosStore((s) => s.settings);

  const useComposer = qualityPreset !== 'low';
  const maxDpr: [number, number] =
    qualityPreset === 'low' ? [1, 1.15] : qualityPreset === 'balanced' ? [1, 1.5] : [1, 2];

  return (
    <div className="app-shell">
      <div className="canvas-container">
        <Canvas
          shadows
          dpr={maxDpr}
          camera={{ fov: settings.fov, near: 0.35, far: 9500, position: [0, 6.15, -34] }}
          gl={{
            antialias: qualityPreset === 'low',
            // Single-pass ACES rule: EffectComposer applies ACES when active; renderer applies it on Low fallback.
            toneMapping: useComposer ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping,
            toneMappingExposure: 1.0,
            powerPreference: 'high-performance',
          }}
          onCreated={({ gl }) => {
            const canvas = gl.domElement;
            canvas.addEventListener('webglcontextlost', (e) => {
              e.preventDefault();
              setContextLost(true);
            });
            canvas.addEventListener('webglcontextrestored', () => {
              setContextLost(false);
            });
          }}
        >
          <IasosWorld />
          <PlayerController />
          <CameraRig />
          <BenchmarkRunner />

          {useComposer && (
            <EffectComposer multisampling={qualityPreset === 'high' ? 4 : 0}>
              <N8AO
                aoRadius={qualityPreset === 'high' ? 1.9 : 1.4}
                distanceFalloff={0.85}
                intensity={qualityPreset === 'high' ? 2.1 : 1.65}
                halfRes={qualityPreset !== 'high'}
              />
              <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
            </EffectComposer>
          )}
        </Canvas>
      </div>

      {contextLost && (
        <div className="modal-backdrop" role="alert">
          <div className="settings-modal">
            <h2>WebGL Context Interrupted</h2>
            <p>Your waypoint and settings are preserved. Waiting for browser GPU recovery.</p>
            <button className="btn btn-primary" onClick={() => window.location.reload()}>
              Reload Viewer
            </button>
          </div>
        </div>
      )}

      {!started ? <LandingOverlay /> : <Hud />}
      <TouchControls />
      <SourceCard />
      <OrthoMapModal />
      <SettingsModal />
    </div>
  );
}
