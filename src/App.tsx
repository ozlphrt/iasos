import { useEffect, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { PerformanceMonitor } from '@react-three/drei';
import { Bloom, DepthOfField, EffectComposer, GodRays, N8AO, Noise, ToneMapping, Vignette } from '@react-three/postprocessing';
import { BlendFunction, ToneMappingMode } from 'postprocessing';
import * as THREE from 'three';
import { IasosWorld } from './world/IasosWorld.tsx';
import { AtmosphericMist } from './world/AtmosphericMist.tsx';
import { BenchmarkRunner } from './navigation/BenchmarkRunner.tsx';
import { LandingOverlay } from './ui/LandingOverlay.tsx';
import { Hud } from './ui/Hud.tsx';
import { SourceCard } from './ui/SourceCard.tsx';
import { OrthoMapModal } from './ui/OrthoMapModal.tsx';
import { SettingsModal } from './ui/SettingsModal.tsx';
import { TouchControls } from './ui/TouchControls.tsx';
import { useIasosStore } from './state/useIasosStore.ts';
import { computeEffectiveGodRaysConfig } from './world/godRaysMath.ts';
import { ActiveLandmarkOverlay } from './world/ActiveLandmarkSign3D.tsx';

export function App() {
  const started = useIasosStore((s) => s.started);
  const qualityPreset = useIasosStore((s) => s.qualityPreset);
  const dofEnabled = useIasosStore((s) => s.dofEnabled);
  const perfLevel = useIasosStore((s) => s.perfLevel);
  const setPerfLevel = useIasosStore((s) => s.setPerfLevel);
  const lightingPreset = useIasosStore((s) => s.lightingPreset);
  const godRaysParams = useIasosStore((s) => s.godRaysParams);
  const contextLost = useIasosStore((s) => s.contextLost);
  const setContextLost = useIasosStore((s) => s.setContextLost);
  const settings = useIasosStore((s) => s.settings);
  const [sunMesh, setSunMesh] = useState<THREE.Mesh | null>(null);
  const lastPerfChangeRef = useRef(0);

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
  const useComposer = qualityPreset !== 'low' && !rawGeo && perfLevel < 2;
  const grCfg = computeEffectiveGodRaysConfig(godRaysParams, qualityPreset, lightingPreset);
  // Adaptive resolution: lower pixel ratio as the frame-time monitor steps the perf level down.
  const baseDpr: [number, number] =
    qualityPreset === 'low' ? [1, 1.0] : qualityPreset === 'balanced' ? [1, 1.25] : [1, 1.5];
  const maxDpr: [number, number] =
    perfLevel >= 3 ? [0.75, 0.75] : perfLevel >= 2 ? [0.85, 0.85] : baseDpr;
  const aoOn = qualityPreset === 'high' && perfLevel === 0;
  const dofOn = dofEnabled && perfLevel === 0 && (qualityPreset === 'high' || qualityPreset === 'balanced');
  const godRaysOn = perfLevel < 2;

  return (
    <div className="app-shell">
      <div className="canvas-container">
        <Canvas
          shadows
          dpr={maxDpr}
          camera={{ fov: settings.fov, near: 0.14, far: 9500, position: [73.75, 6.65, -68.36] }}
          gl={{
            antialias: qualityPreset === 'low',
            stencil: false,
            depth: true,
            preserveDrawingBuffer: false,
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
          <AtmosphericMist />
          <BenchmarkRunner />

          {/* Adaptive quality: step down when sustained fps < 26, step back up when stable > 56 (4s cooldown prevents mid-pan oscillation) */}
          <PerformanceMonitor
            ms={500}
            iterations={6}
            flipflops={2}
            bounds={() => [26, 56]}
            onDecline={() => {
              const now = performance.now();
              if (now - lastPerfChangeRef.current < 4000) return;
              lastPerfChangeRef.current = now;
              setPerfLevel(useIasosStore.getState().perfLevel + 1);
            }}
            onIncline={() => {
              const now = performance.now();
              if (now - lastPerfChangeRef.current < 4000) return;
              lastPerfChangeRef.current = now;
              setPerfLevel(useIasosStore.getState().perfLevel - 1);
            }}
          />

          {useComposer && (
            <EffectComposer
              multisampling={qualityPreset === 'high' ? 4 : perfLevel === 0 ? 4 : 2}
            >
              {/* #16 Ground-Truth Ambient Occlusion (half-res on Balanced; dropped by adaptive level 2) */}
              {aoOn ? (
                <N8AO
                  aoRadius={qualityPreset === 'high' ? 0.88 : 0.72}
                  distanceFalloff={qualityPreset === 'high' ? 0.62 : 0.55}
                  intensity={qualityPreset === 'high' ? 1.15 : 0.95}
                  aoSamples={qualityPreset === 'high' ? 12 : 4}
                  denoiseSamples={qualityPreset === 'high' ? 5 : 3}
                  denoiseRadius={qualityPreset === 'high' ? 7 : 4}
                  halfRes={qualityPreset !== 'high'}
                />
              ) : (
                <></>
              )}
              {/* Subtle far-only Depth of Field (toggleable in Settings, Balanced & High at perfLevel 0) */}
              {dofOn ? (
                <DepthOfField
                  worldFocusDistance={105}
                  worldFocusRange={185}
                  bokehScale={qualityPreset === 'high' ? 2.1 : 1.6}
                  resolutionScale={0.5}
                />
              ) : (
                <></>
              )}
              {/* Black Pro-Mist lens diffusion Bloom on Balanced (when perf < 2) and High */}
              {qualityPreset === 'high' ? (
                <Bloom
                  mipmapBlur
                  luminanceThreshold={0.72}
                  luminanceSmoothing={0.55}
                  intensity={0.30}
                  radius={0.78}
                />
              ) : qualityPreset === 'balanced' && perfLevel < 2 ? (
                <Bloom
                  mipmapBlur
                  luminanceThreshold={0.74}
                  luminanceSmoothing={0.58}
                  intensity={0.22}
                  radius={0.78}
                />
              ) : (
                <></>
              )}
              {/* #27 Depth-aware screen-space god rays synchronized with volumetric light shafts */}
              {sunMesh && grCfg.screenSpaceEnabled && godRaysOn ? (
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
              {/* Hardware WebGL2 MSAA handles sub-pixel edges directly on Balanced & High */}
              {/* Whisper-light film grain & subtle optical vignette soften digital crispness */}
              <Noise premultiply blendFunction={BlendFunction.SOFT_LIGHT} opacity={0.045} />
              <Vignette offset={0.32} darkness={0.24} eskil={false} />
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

      <ActiveLandmarkOverlay />
      {!started ? <LandingOverlay /> : <Hud />}
      <TouchControls />
      <SourceCard />
      <OrthoMapModal />
      <SettingsModal />
    </div>
  );
}
