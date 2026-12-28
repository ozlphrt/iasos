import { useEffect, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { Bloom, EffectComposer, GodRays, N8AO, SMAA, ToneMapping } from '@react-three/postprocessing';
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
import { computeEffectiveGodRaysConfig } from './world/godRaysMath.ts';

export function App() {
  const started = useIasosStore((s) => s.started);
  const qualityPreset = useIasosStore((s) => s.qualityPreset);
  const lightingPreset = useIasosStore((s) => s.lightingPreset);
  const godRaysParams = useIasosStore((s) => s.godRaysParams);
  const contextLost = useIasosStore((s) => s.contextLost);
  const setContextLost = useIasosStore((s) => s.setContextLost);
  const settings = useIasosStore((s) => s.settings);
  const [sunMesh, setSunMesh] = useState<THREE.Mesh | null>(null);

  // Dev/QA helper: ?shot=A..F jumps straight to a validation camera (used for before/after captures)
  useEffect(() => {
    const s = new URLSearchParams(window.location.search).get('shot');
    if (s && 'ABCDEFG'.includes(s) && s.length === 1) {
      useIasosStore.getState().jumpToValidationShot(s as 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G');
    }
  }, []);

  const rawGeo =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('rawGeo') === '1';
  const useComposer = qualityPreset !== 'low' && !rawGeo;
  const grCfg = computeEffectiveGodRaysConfig(godRaysParams, qualityPreset, lightingPreset);
  const maxDpr: [number, number] =
    qualityPreset === 'low' ? [1, 1.0] : qualityPreset === 'balanced' ? [1, 1.5] : [1, 1.75];

  return (
    <div className="app-shell">
      <div className="canvas-container">
        <Canvas
          shadows
          dpr={maxDpr}
          camera={{ fov: settings.fov, near: 0.35, far: 9500, position: [73.75, 6.65, -68.36] }}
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
              multisampling={4}
            >
              {/* #16 Ground-Truth Ambient Occlusion at full-res (prevents 2x2 blocky contact stair-stepping) */}
              <N8AO
                aoRadius={qualityPreset === 'high' ? 0.88 : 0.72}
                distanceFalloff={qualityPreset === 'high' ? 0.62 : 0.55}
                intensity={qualityPreset === 'high' ? 1.15 : 0.95}
                aoSamples={qualityPreset === 'high' ? 12 : 4}
                denoiseSamples={qualityPreset === 'high' ? 5 : 3}
                denoiseRadius={qualityPreset === 'high' ? 7 : 4}
                halfRes={false}
              />
              {/* #20 Bloom only on High: narrow halo around bright braziers and sun disc */}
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
              {/* #27 Depth-aware screen-space god rays synchronized with volumetric light shafts */}
              {sunMesh && grCfg.screenSpaceEnabled ? (
                <GodRays
                  sun={sunMesh}
                  samples={grCfg.samples}
                  resolutionScale={grCfg.resolutionScale}
                  density={grCfg.density}
                  decay={grCfg.decay}
                  weight={grCfg.weight}
                  exposure={grCfg.exposure}
                  clampMax={grCfg.clampMax}
                  blur
                />
              ) : (
                <></>
              )}
              {/* Crisp subpixel morphological anti-aliasing on Balanced (High uses MSAA 4x, Low uses native AA) */}
              {qualityPreset === 'balanced' ? <SMAA /> : <></>}
              {/* #21 Single-Pass ACES Filmic Tone Mapping (UI DOM stays outside Canvas!) */}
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
