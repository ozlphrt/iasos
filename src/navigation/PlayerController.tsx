import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useIasosStore } from '../state/useIasosStore.ts';
import {
  buildSceneColliders,
  PLAYER_PARAMS,
  resolveSafePositionAfterLayerSwap,
  stepKinematicCapsule,
  type PlayerState,
} from './collisionEngine.ts';
import { sampleTerrainHeight } from '../world/terrain.ts';
import { DEG2RAD } from '../world/coordinates.ts';
import { FEATURES, WAYPOINTS } from '../data/siteData.ts';

/**
 * First-person walking controller with fixed 60 Hz accumulator,
 * desktop WASD/Arrows + Pointer Lock (and click-drag fallback),
 * Escape clean release, Shift optional sprint, and mobile dual-touch integration.
 */
export function PlayerController() {
  const { camera, gl } = useThree();

  const started = useIasosStore((s) => s.started);
  const cameraMode = useIasosStore((s) => s.cameraMode);
  const historicalLayer = useIasosStore((s) => s.historicalLayer);
  const poseVersion = useIasosStore((s) => s.poseVersion);
  const showMap = useIasosStore((s) => s.showMap);
  const showSettings = useIasosStore((s) => s.showSettings);
  const selectedFeatureId = useIasosStore((s) => s.selectedFeatureId);
  const settings = useIasosStore((s) => s.settings);

  const colliders = useMemo(() => buildSceneColliders(historicalLayer), [historicalLayer]);

  const keysRef = useRef<Set<string>>(new Set());
  const draggingRef = useRef<{ active: boolean; x: number; y: number }>({
    active: false,
    x: 0,
    y: 0,
  });
  const accRef = useRef(0);
  const lastSyncRef = useRef(0);
  const playerRef = useRef<PlayerState>({
    x: useIasosStore.getState().playerPose.x,
    y: useIasosStore.getState().playerPose.y,
    z: useIasosStore.getState().playerPose.z,
    yawDeg: useIasosStore.getState().playerPose.yawDeg,
    pitchDeg: useIasosStore.getState().playerPose.pitchDeg,
    grounded: true,
    blockedReason: null,
  });

  // Sync camera pose whenever teleport / waypoint jump triggers
  useEffect(() => {
    const p = useIasosStore.getState().playerPose;
    playerRef.current = {
      x: p.x,
      y: p.y,
      z: p.z,
      yawDeg: p.yawDeg,
      pitchDeg: p.pitchDeg,
      grounded: true,
      blockedReason: null,
    };
  }, [poseVersion]);

  // Atomically validate position when switching Roman 150 CE <-> Evidence Mode (WALK-07)
  useEffect(() => {
    const res = resolveSafePositionAfterLayerSwap(
      playerRef.current,
      colliders,
      sampleTerrainHeight,
      WAYPOINTS,
      historicalLayer
    );
    playerRef.current = res.state;
    if (res.relocatedTo) {
      useIasosStore.getState().updatePlayerPose({
        x: res.state.x,
        y: res.state.y,
        z: res.state.z,
        yawDeg: res.state.yawDeg,
        pitchDeg: res.state.pitchDeg,
      });
      useIasosStore
        .getState()
        .setRecoveryNotice(`Repositioned safely to ${res.relocatedTo.label} after layer switch.`);
    }
  }, [colliders, historicalLayer]);

  // Apply FOV setting
  useEffect(() => {
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.fov = settings.fov;
      camera.updateProjectionMatrix();
    }
  }, [camera, settings.fov]);

  // Keyboard & Pointer handlers
  useEffect(() => {
    const dom = gl.domElement;

    const isUiInputFocused = () => {
      const el = document.activeElement;
      if (!el) return false;
      const tag = el.tagName.toLowerCase();
      return tag === 'input' || tag === 'textarea' || tag === 'select';
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isUiInputFocused()) return;
      const code = e.code;

      if (code === 'KeyM') {
        useIasosStore.getState().setShowMap(!useIasosStore.getState().showMap);
        return;
      }
      if (code === 'KeyT' && useIasosStore.getState().started) {
        const cur = useIasosStore.getState().historicalLayer;
        useIasosStore
          .getState()
          .setHistoricalLayer(cur === 'roman_150ce' ? 'evidence_now' : 'roman_150ce');
        return;
      }
      if (code === 'KeyR' && useIasosStore.getState().started) {
        useIasosStore.getState().resetToNearestSafeWaypoint();
        return;
      }
      if (code === 'Escape') {
        const st = useIasosStore.getState();
        if (st.selectedFeatureId) {
          st.selectFeature(null);
        } else if (st.showMap) {
          st.setShowMap(false);
        } else if (st.showSettings) {
          st.setShowSettings(false);
        }
        return;
      }
      if (code === 'KeyE' && useIasosStore.getState().started && cameraMode === 'walk') {
        const st = useIasosStore.getState();
        if (st.selectedFeatureId) {
          st.selectFeature(null);
        } else {
          // Pick closest feature visible in current layer
          const px = playerRef.current.x;
          const pz = playerRef.current.z;
          let bestId = 'agora';
          let bestDist = Infinity;
          for (const f of FEATURES) {
            if (st.historicalLayer === 'roman_150ce' && !f.phaseInterval.includes150CE) continue;
            const d = Math.hypot(px - f.center.x, pz - f.center.z);
            if (d < bestDist) {
              bestDist = d;
              bestId = f.id;
            }
          }
          st.selectFeature(bestId);
        }
        return;
      }

      keysRef.current.add(code);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };

    const onBlur = () => {
      keysRef.current.clear();
      draggingRef.current.active = false;
      useIasosStore.getState().setPointerLocked(false);
    };

    const onPointerLockChange = () => {
      const locked = document.pointerLockElement === dom;
      useIasosStore.getState().setPointerLocked(locked);
      if (!locked) {
        keysRef.current.clear();
      }
    };

    const onMouseMove = (e: MouseEvent) => {
      const st = useIasosStore.getState();
      if (!st.started || st.cameraMode !== 'walk' || st.showMap || st.showSettings) return;
      const sens = 0.16 * st.settings.sensitivity;
      const invY = st.settings.invertY ? -1 : 1;

      if (document.pointerLockElement === dom) {
        playerRef.current.yawDeg = (playerRef.current.yawDeg + e.movementX * sens + 360) % 360;
        playerRef.current.pitchDeg = Math.max(
          -85,
          Math.min(85, playerRef.current.pitchDeg - e.movementY * sens * invY)
        );
      } else if (draggingRef.current.active) {
        const dx = e.clientX - draggingRef.current.x;
        const dy = e.clientY - draggingRef.current.y;
        draggingRef.current.x = e.clientX;
        draggingRef.current.y = e.clientY;
        playerRef.current.yawDeg = (playerRef.current.yawDeg + dx * sens + 360) % 360;
        playerRef.current.pitchDeg = Math.max(
          -85,
          Math.min(85, playerRef.current.pitchDeg - dy * sens * invY)
        );
      }
    };

    const onMouseDown = (e: MouseEvent) => {
      const st = useIasosStore.getState();
      if (!st.started || st.cameraMode !== 'walk' || st.showMap || st.showSettings) return;
      if (e.button === 0) {
        draggingRef.current = { active: true, x: e.clientX, y: e.clientY };
      }
    };

    const onMouseUp = () => {
      draggingRef.current.active = false;
    };

    const onDoubleClick = () => {
      const st = useIasosStore.getState();
      if (!st.started || st.cameraMode !== 'walk' || st.showMap || st.showSettings) return;
      if (document.pointerLockElement !== dom && typeof dom.requestPointerLock === 'function') {
        try {
          dom.requestPointerLock();
        } catch {
          // graceful click-drag fallback
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    document.addEventListener('pointerlockchange', onPointerLockChange);
    dom.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    dom.addEventListener('dblclick', onDoubleClick);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('pointerlockchange', onPointerLockChange);
      dom.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      dom.removeEventListener('dblclick', onDoubleClick);
    };
  }, [gl, cameraMode]);

  const euler = useMemo(() => new THREE.Euler(0, 0, 0, 'YXZ'), []);

  useFrame((_state, rawDelta) => {
    if (cameraMode !== 'walk' || useIasosStore.getState().benchmark.running) return;

    const dt = Math.min(rawDelta, PLAYER_PARAMS.maxAccumulator);
    const paused = !started || showMap || showSettings || selectedFeatureId !== null;

    // Apply queued touch look delta even if keyboard paused
    const look = useIasosStore.getState().consumeLookDelta();
    if (!paused && (look.dx !== 0 || look.dy !== 0)) {
      const sens = 0.18 * settings.sensitivity;
      const invY = settings.invertY ? -1 : 1;
      playerRef.current.yawDeg = (playerRef.current.yawDeg + look.dx * sens + 360) % 360;
      playerRef.current.pitchDeg = Math.max(
        -85,
        Math.min(85, playerRef.current.pitchDeg - look.dy * sens * invY)
      );
    }

    if (!paused) {
      const k = keysRef.current;
      const vMove = useIasosStore.getState().virtualMove;
      let fwd = vMove.forward;
      let right = vMove.right;
      if (k.has('KeyW') || k.has('ArrowUp')) fwd += 1;
      if (k.has('KeyS') || k.has('ArrowDown')) fwd -= 1;

      const turnInput =
        (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) -
        (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
      if (turnInput !== 0) {
        // Gentle lateral step paired with smooth heading turn (one-handed WASD steering!)
        right += turnInput * 0.35;
      }

      const sprint = k.has('ShiftLeft') || k.has('ShiftRight');

      accRef.current = Math.min(accRef.current + dt, PLAYER_PARAMS.maxAccumulator);
      while (accRef.current >= PLAYER_PARAMS.fixedDt) {
        if (turnInput !== 0) {
          playerRef.current.yawDeg =
            (playerRef.current.yawDeg + turnInput * 85 * PLAYER_PARAMS.fixedDt + 360) % 360;
        }
        playerRef.current = stepKinematicCapsule(
          playerRef.current,
          { forward: fwd, right, sprint, sprintEnabled: settings.sprintEnabled },
          PLAYER_PARAMS.fixedDt,
          colliders,
          sampleTerrainHeight
        );
        accRef.current -= PLAYER_PARAMS.fixedDt;
      }
    }

    // Apply camera eye transform (+Y up, heading clockwise from -Z north)
    const p = playerRef.current;
    camera.position.set(p.x, p.y + PLAYER_PARAMS.eyeHeight, p.z);
    euler.set(p.pitchDeg * DEG2RAD, -p.yawDeg * DEG2RAD, 0, 'YXZ');
    camera.quaternion.setFromEuler(euler);

    // Sync HUD store at ~12 Hz to keep React overhead near zero
    lastSyncRef.current += rawDelta;
    if (lastSyncRef.current >= 0.08) {
      lastSyncRef.current = 0;
      useIasosStore.getState().updatePlayerPose({
        x: p.x,
        y: p.y,
        z: p.z,
        yawDeg: p.yawDeg,
        pitchDeg: p.pitchDeg,
      });
      const cue =
        p.blockedReason === 'sea'
          ? 'Shoreline boundary — sea depth unmodeled'
          : p.blockedReason === 'slope'
            ? 'Steep slope — use terrace path or map waypoints'
            : p.blockedReason === 'boundary'
              ? 'Edge of provisional site bounds'
              : null;
      if (useIasosStore.getState().blockedCue !== cue) {
        useIasosStore.getState().setBlockedCue(cue);
      }
    }
  });

  return null;
}
