import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { PerformanceMonitor } from '@react-three/drei';
import { Bloom, DepthOfField, EffectComposer, GodRays, N8AO, Noise, ToneMapping, Vignette } from '@react-three/postprocessing';
import { BlendFunction, ToneMappingMode, type EffectComposer as PostprocessingComposer } from 'postprocessing';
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
import { StartupProgressOverlay } from './ui/StartupProgressOverlay.tsx';
import {
  createInitialStartupProgress,
  markShadersStageActive,
  markStartupComplete,
  runStartupAssetBuild,
  type StartupProgressState,
} from './world/startupPreloader.ts';
import {
  canvasToPngBlob,
  HIDDEN_CAPTURE_OBJECT_NAMES,
  registerCanvasCaptureHandler,
} from './utils/screenshotCapture.ts';

function ScreenshotBridge({
  composerRef,
  useComposer,
}: {
  composerRef: MutableRefObject<PostprocessingComposer | null>;
  useComposer: boolean;
}) {
  const { gl, scene, camera } = useThree();

  useEffect(() => {
    return registerCanvasCaptureHandler(async () => {
      const hiddenObjects: THREE.Object3D[] = [];
      scene.traverse((obj) => {
        if (
          obj.visible &&
          (HIDDEN_CAPTURE_OBJECT_NAMES.has(obj.name) || obj.type === 'GridHelper')
        ) {
          obj.visible = false;
          hiddenObjects.push(obj);
        }
      });

      let blobPromise: Promise<Blob | null>;
      try {
        if (useComposer && composerRef.current) {
          composerRef.current.render(0);
        } else {
          gl.render(scene, camera);
        }
        blobPromise = canvasToPngBlob(gl.domElement);
      } finally {
        for (let i = 0; i < hiddenObjects.length; i++) {
          hiddenObjects[i].visible = true;
        }
      }

      return await blobPromise;
    });
  }, [gl, scene, camera, composerRef, useComposer]);

  return null;
}

export function App() {
  const started = useIasosStore((s) => s.started);
  const qualityPreset = useIasosStore((s) => s.qualityPreset);
  const cameraMode = useIasosStore((s) => s.cameraMode);
  const dofEnabled = useIasosStore((s) => s.dofEnabled);
  const setPerfLevel = useIasosStore((s) => s.setPerfLevel);
  const lightingPreset = useIasosStore((s) => s.lightingPreset);
  const godRaysParams = useIasosStore((s) => s.godRaysParams);
  const contextLost = useIasosStore((s) => s.contextLost);
  const setContextLost = useIasosStore((s) => s.setContextLost);
  const settings = useIasosStore((s) => s.settings);
  const textureParams = useIasosStore((s) => s.textureParams);
  const proceduralRules = useIasosStore((s) => s.proceduralRules);
  const geoParams = useIasosStore((s) => s.geoParams);
  const worldReady = useIasosStore((s) => s.worldReady);
  const setWorldReady = useIasosStore((s) => s.setWorldReady);
  const [sunMesh, setSunMesh] = useState<THREE.Mesh | null>(null);
  const [mountWorld, setMountWorld] = useState(false);
  const [perfMonitorArmed, setPerfMonitorArmed] = useState(false);
  const [startupProgress, setStartupProgress] = useState<StartupProgressState>(() =>
    createInitialStartupProgress()
  );
  const composerRef = useRef<PostprocessingComposer | null>(null);
  const startupStartedAtRef = useRef(0);
  const lastPerfChangeRef = useRef(0);

  // Only arm adaptive PerformanceMonitor after worldReady + warm-up grace so cold shader compilation never drops perfLevel to Q-1
  useEffect(() => {
    if (!worldReady) {
      setPerfMonitorArmed(false);
      return;
    }
    setStartupProgress((prev) => (prev.done ? prev : markStartupComplete(prev, prev.elapsedMs)));
    setPerfLevel(0);
    lastPerfChangeRef.current = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const timer = window.setTimeout(() => {
      setPerfMonitorArmed(true);
    }, 4500);
    return () => {
      window.clearTimeout(timer);
    };
  }, [worldReady, setPerfLevel]);

  // Progressively build heavy procedural terrain, PBR textures & geometry caches before mounting WebGL scene
  useEffect(() => {
    let active = true;
    startupStartedAtRef.current = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const timer = window.setInterval(() => {
      if (!active || useIasosStore.getState().worldReady) return;
      const elapsedMs =
        (typeof performance !== 'undefined' ? performance.now() : Date.now()) -
        startupStartedAtRef.current;
      setStartupProgress((prev) => (prev.done ? prev : { ...prev, elapsedMs }));
    }, 250);

    runStartupAssetBuild(
      {
        qualityPreset,
        textureParams,
        seed: proceduralRules.seed,
        geoParams,
      },
      (state) => {
        if (active) setStartupProgress(state);
      }
    ).then(() => {
      if (!active) return;
      const elapsedMs =
        (typeof performance !== 'undefined' ? performance.now() : Date.now()) -
        startupStartedAtRef.current;
      setStartupProgress((prev) => markShadersStageActive(prev, elapsedMs));
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          if (active) setMountWorld(true);
        });
      });
    });

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const handleShaderProgress = useCallback((percent: number, detail?: string) => {
    const elapsedMs =
      (typeof performance !== 'undefined' ? performance.now() : Date.now()) -
      startupStartedAtRef.current;
    setStartupProgress((prev) =>
      prev.done
        ? prev
        : {
            ...prev,
            percent: Math.max(prev.percent, Math.min(99, percent)),
            elapsedMs,
            activeDetail: detail ?? prev.activeDetail,
          }
    );
  }, []);

  const handleFirstFrameReady = useCallback(() => {
    const elapsedMs =
      (typeof performance !== 'undefined' ? performance.now() : Date.now()) -
      startupStartedAtRef.current;
    setStartupProgress((prev) => markStartupComplete(prev, elapsedMs));
    setWorldReady(true);
  }, [setWorldReady]);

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
  const useComposer =
    (qualityPreset === 'high' ||
      (qualityPreset === 'balanced' && dofEnabled && cameraMode === 'drone')) &&
    !rawGeo;
  const grCfg = computeEffectiveGodRaysConfig(godRaysParams, qualityPreset, lightingPreset);
  // Keep native DPR (>= 1.0) locked to preset so EffectComposer/MSAA never drop out or stair-step mid-flight.
  const baseDpr: [number, number] =
    qualityPreset === 'high' ? [1, 1.35] : [1, 1.0];
  const maxDpr: [number, number] = baseDpr;
  // Decouple EffectComposer passes completely from perfLevel so adaptive culling never mutates WebGL FBO passes mid-flight.
  const aoOn = qualityPreset === 'high';
  // Restrict Depth of Field strictly to optional cinematic Drone mode (never blurs Walk/Orbit!)
  const dofOn =
    dofEnabled &&
    cameraMode === 'drone' &&
    (qualityPreset === 'high' || qualityPreset === 'balanced');
  const hasGodRays = Boolean(sunMesh) && grCfg.screenSpaceEnabled;
  const composerKey = `${qualityPreset}-${dofOn ? 1 : 0}-${hasGodRays ? 1 : 0}`;

  return (
    <div className="app-shell">
      <div className="canvas-container">
        <Canvas
          shadows
          dpr={maxDpr}
          camera={{ fov: settings.fov, near: 0.14, far: 9500, position: [73.75, 6.65, -68.36] }}
          gl={{
            antialias: true,
            stencil: false,
            depth: true,
            preserveDrawingBuffer: false,
            // #21 Single-pass ACES rule: EffectComposer applies ACES when active; renderer applies it on Low fallback.
            toneMapping: useComposer ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping,
            toneMappingExposure: 1.0,
            powerPreference: 'high-performance',
          }}
          onCreated={({ gl }) => {
            // Match Three.js r187 runtime coercion upfront so compileAsync never double-compiles shaders on Frame 1
            gl.shadowMap.type = THREE.PCFShadowMap;
            // Skip synchronous getProgramInfoLog/getShaderInfoLog validation in production (~930 ms stall saved)
            gl.debug.checkShaderErrors = !import.meta.env.PROD;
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
          {mountWorld && (
            <IasosWorld
              onSunMeshReady={setSunMesh}
              onFirstFrameReady={handleFirstFrameReady}
              onShaderProgress={handleShaderProgress}
            />
          )}
          <AtmosphericMist />
          <BenchmarkRunner />
          <ScreenshotBridge composerRef={composerRef} useComposer={useComposer} />

          {/* Adaptive quality: step down when sustained fps < 26, step back up when stable > 56 (4s cooldown prevents mid-pan oscillation) */}
          {perfMonitorArmed && (
            <PerformanceMonitor
              ms={500}
              iterations={6}
              flipflops={2}
              bounds={() => [26, 56]}
              onDecline={() => {
                if (!useIasosStore.getState().worldReady) return;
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
          )}

          {useComposer && (
            <EffectComposer
              ref={composerRef}
              key={composerKey}
              multisampling={qualityPreset === 'high' ? 4 : 2}
            >
              {/* #16 Ground-Truth Ambient Occlusion (half-res on Balanced; dropped by adaptive level 2) */}
              {aoOn ? (
                <N8AO
                  aoRadius={qualityPreset === 'high' ? 0.88 : 0.78}
                  distanceFalloff={qualityPreset === 'high' ? 0.62 : 0.55}
                  intensity={qualityPreset === 'high' ? 1.15 : 1.18}
                  aoSamples={qualityPreset === 'high' ? 12 : 4}
                  denoiseSamples={qualityPreset === 'high' ? 5 : 3}
                  denoiseRadius={qualityPreset === 'high' ? 7 : 4}
                  halfRes={qualityPreset !== 'high'}
                />
              ) : (
                <></>
              )}
              {/* Ultra-subtle far-horizon Depth of Field (off by default; toggleable in Settings) */}
              {dofOn ? (
                <DepthOfField
                  worldFocusDistance={160}
                  worldFocusRange={320}
                  bokehScale={qualityPreset === 'high' ? 0.85 : 0.65}
                  resolutionScale={0.35}
                />
              ) : (
                <></>
              )}
              {/* Black Pro-Mist lens diffusion Bloom (always stable inside EffectComposer on Balanced & High) */}
              {qualityPreset === 'high' ? (
                <Bloom
                  mipmapBlur
                  luminanceThreshold={0.72}
                  luminanceSmoothing={0.55}
                  intensity={0.30}
                  radius={0.78}
                />
              ) : (
                <Bloom
                  mipmapBlur
                  luminanceThreshold={0.74}
                  luminanceSmoothing={0.58}
                  intensity={0.22}
                  radius={0.78}
                />
              )}
              {/* #27 Depth-aware screen-space god rays synchronized with volumetric light shafts */}
              {hasGodRays ? (
                <GodRays
                  sun={sunMesh!}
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
      <StartupProgressOverlay progress={startupProgress} visible={!worldReady} />
    </div>
  );
}
