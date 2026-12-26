import { useEffect, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { Bloom, EffectComposer, GodRays, N8AO, ToneMapping } from '@react-three/postprocessing';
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
  const [sunMesh, setSunMesh] = useState<THREE.Mesh | null>(null);

  // Dev/QA helper: ?shot=A..F jumps straight to a validation camera (used for before/after captures)
  useEffect(() => {
    const s = new URLSearchParams(window.location.search).get('shot');
    if (s && 'ABCDEF'.includes(s) && s.length === 1) {
      useIasosStore.getState().jumpToValidationShot(s as 'A' | 'B' | 'C' | 'D' | 'E' | 'F');
    }
  }, []);

  const useComposer = qualityPreset !== 'low';
  const maxDpr: [number, number] =
    qualityPreset === 'low' ? [1, 1.15] : qualityPreset === 'balanced' ? [1, 1.35] : [1, 1.75];

  return (
    <div className="app-shell">
      <div className="canvas-container">
        <Canvas
          shadows
          dpr={maxDpr}
          camera={{ fov: settings.fov, near: 0.35, far: 9500, position: [18, 6.15, -92] }}
          gl={{
            antialias: qualityPreset === 'low',
            // #21 Single-pass ACES rule: EffectComposer applies ACES when active; renderer applies it on Low fallback.
            toneMapping: useComposer ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping,
            toneMappingExposure: 1.0,
            powerPreference: 'high-performance',
          }}
          onCreated={({ gl }) => {
            // Half-resolution transmission buffer keeps High preset glass refraction silky fast!
            (gl as THREE.WebGLRenderer & { transmissionResolutionScale?: number }).transmissionResolutionScale = 0.5;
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
          <IasosWorld onSunMeshReady={setSunMesh} />
          <PlayerController />
          <CameraRig />
          <BenchmarkRunner />

          {useComposer && (
            <EffectComposer
              multisampling={qualityPreset === 'high' ? 4 : 0}
              resolutionScale={qualityPreset === 'high' ? 1 : 0.85}
            >
              {/* #16 Ground-Truth Ambient Occlusion */}
              <N8AO
                aoRadius={qualityPreset === 'high' ? 1.85 : 1.35}
                distanceFalloff={0.85}
                intensity={qualityPreset === 'high' ? 2.15 : 1.75}
                halfRes={qualityPreset !== 'high'}
              />
              {/* #20 Bloom only on High: it costs ~1 ms for a few braziers and the sun disc */}
              {qualityPreset === 'high' ? (
                <Bloom
                  mipmapBlur
                  luminanceThreshold={1.12}
                  luminanceSmoothing={0.22}
                  intensity={0.42}
                  radius={0.55}
                />
              ) : (
                <></>
              )}
              {/* #27 Screen-space god rays only on High */}
              {qualityPreset === 'high' && sunMesh ? (
                <GodRays
                  sun={sunMesh}
                  samples={28}
                  resolutionScale={0.65}
                  density={0.90}
                  decay={0.93}
                  weight={0.22}
                  exposure={0.28}
                  clampMax={0.8}
                  blur
                />
              ) : (
                <></>
              )}
              {/* #21 Single-Pass ACES Filmic Tone Mapping */}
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
