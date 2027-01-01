import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useIasosStore } from '../state/useIasosStore.ts';
import {
  type StaticCollider,
  PLAYER_PARAMS,
  computeDroneHoldRamp,
  resolveSafePositionAfterLayerSwap,
  resolveWalkPositionFromCamera,
  stepDroneVelocity,
  stepKinematicCapsule,
  stepVerticalJump,
  type PlayerState,
} from './collisionEngine.ts';
import {
  buildDirectedCinematicFlight,
  buildSmoothDroneFlight,
  buildTimedHistorianFlight,
  createDroneWaypoint,
  type DroneFlightWaypoint,
  type SmoothDroneFlight,
  getChapterIndexForWaypoint,
  getTourTimeForWaypoint,
  HISTORIAN_TOUR_CHAPTERS,
  HISTORIAN_TOUR_FLIGHT,
} from './droneFlightPath.ts';
import { historianAudio } from '../audio/historianAudio.ts';
import {
  stepVirtualLookAngles,
  VIRTUAL_LOOK_PITCH_DEG_PER_SEC,
  VIRTUAL_LOOK_YAW_DEG_PER_SEC,
} from './touchLookMath.ts';
import { sampleWalkFloorHeight } from '../world/terrain.ts';
import { DEG2RAD, RAD2DEG, normalizeHeadingDeg } from '../world/coordinates.ts';
import { FEATURES, WAYPOINTS } from '../data/siteData.ts';

const GROUND_LEVEL_CLEARANCE_M = 0.35;

const easeInOutQuint = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

function angleDiffDeg(a: number, b: number): number {
  return Math.abs(((a - b + 540) % 360) - 180);
}

type WpGlideState =
  | {
      mode: 'spline';
      flight: SmoothDroneFlight;
      ucStart: number;
      ucEnd: number;
      startPosOffset: THREE.Vector3;
      startTgtOffset: THREE.Vector3;
      elapsed: number;
      durationSec: number;
      destWp: DroneFlightWaypoint;
    }
  | {
      mode: 'curve';
      posCurve: THREE.CatmullRomCurve3;
      tgtCurve: THREE.CatmullRomCurve3;
      elapsed: number;
      durationSec: number;
      destWp: DroneFlightWaypoint;
    };

function yawPitchFromLook(fx: number, fy: number, fz: number): { yawDeg: number; pitchDeg: number } {
  const len = Math.hypot(fx, fy, fz) || 1;
  return {
    yawDeg: normalizeHeadingDeg(Math.atan2(fx / len, -fz / len) * RAD2DEG),
    pitchDeg: Math.max(-85, Math.min(85, Math.asin(Math.max(-1, Math.min(1, fy / len))) * RAD2DEG)),
  };
}

/**
 * First-person Walk controller (WASD + Space jump + Shift sprint) and free-flight
 * Drone controller (WASD + Q elevate / E descend + Shift boost + mouse wheel nudge).
 * Both share click-drag and double-click Pointer Lock look.
 */
export function PlayerController({
  colliders,
  surface,
}: {
  colliders: StaticCollider[];
  surface: (x: number, z: number) => number;
}) {
  const { camera, gl } = useThree();

  const started = useIasosStore((s) => s.started);
  const worldReady = useIasosStore((s) => s.worldReady);
  const cameraMode = useIasosStore((s) => s.cameraMode);
  const historicalLayer = useIasosStore((s) => s.historicalLayer);
  const poseVersion = useIasosStore((s) => s.poseVersion);
  const showMap = useIasosStore((s) => s.showMap);
  const selectedFeatureId = useIasosStore((s) => s.selectedFeatureId);
  const settings = useIasosStore((s) => s.settings);
  const droneFlightStatus = useIasosStore((s) => s.droneFlightStatus);
  const droneWaypoints = useIasosStore((s) => s.droneWaypoints);

  const smoothFlight = useMemo(() => {
    if (droneWaypoints.length < 2) return null;
    const isPresetOrFlyover =
      droneWaypoints === HISTORIAN_TOUR_FLIGHT || droneWaypoints[0]?.label === 'Flyover Start';
    return isPresetOrFlyover
      ? buildSmoothDroneFlight(droneWaypoints)
      : buildDirectedCinematicFlight(droneWaypoints, colliders, surface);
  }, [droneWaypoints, colliders, surface]);
  const timedHistorianFlight = useMemo(
    () => buildTimedHistorianFlight(HISTORIAN_TOUR_FLIGHT, HISTORIAN_TOUR_CHAPTERS),
    []
  );
  const flightElapsedRef = useRef(0);
  const flightSmoothPosRef = useRef<THREE.Vector3 | null>(null);
  const flightSmoothTargetRef = useRef<THREE.Vector3 | null>(null);
  const flightPrevYawRef = useRef<number | null>(null);
  const flightRollRef = useRef(0);
  const prevFlightStatusRef = useRef(droneFlightStatus);
  const prevWaypointsRef = useRef(droneWaypoints);
  const lastHandledCaptureSeqRef = useRef(0);
  const lastHandledJumpSeqRef = useRef(0);
  const wpGlideRef = useRef<WpGlideState | null>(null);

  const keysRef = useRef<Set<string>>(new Set());
  const draggingRef = useRef<{ active: boolean; x: number; y: number }>({
    active: false,
    x: 0,
    y: 0,
  });
  const accRef = useRef(0);
  const lastSyncRef = useRef(0);
  const prevModeRef = useRef(cameraMode);
  const jumpRef = useRef({ offsetY: 0, velY: 0 });
  const playerRef = useRef<PlayerState>({
    x: useIasosStore.getState().playerPose.x,
    y: useIasosStore.getState().playerPose.y,
    z: useIasosStore.getState().playerPose.z,
    yawDeg: useIasosStore.getState().playerPose.yawDeg,
    pitchDeg: useIasosStore.getState().playerPose.pitchDeg,
    grounded: true,
    blockedReason: null,
  });

  // Drone state
  const dronePosRef = useRef(new THREE.Vector3(playerRef.current.x, playerRef.current.y + 12, playerRef.current.z));
  const droneVelRef = useRef({ x: 0, y: 0, z: 0 });
  const droneHoldSecRef = useRef(0);
  const droneLookRef = useRef({ yawDeg: playerRef.current.yawDeg, pitchDeg: -10 });
  const pendingWheelRef = useRef(0);

  // Orbit state (left-drag rotate, right-drag pan, scroll zoom, Q raise / E lower)
  const orbitTargetRef = useRef(new THREE.Vector3(0, 8, 0));
  const orbitDesiredTargetRef = useRef(new THREE.Vector3(0, 8, 0));
  const orbitSphericalRef = useRef({ radius: 38, yawDeg: 0, pitchDeg: 28 });
  const orbitDesiredSphericalRef = useRef({ radius: 38, yawDeg: 0, pitchDeg: 28 });
  const orbitDragRef = useRef<{ mode: 'none' | 'rotate' | 'pan'; x: number; y: number }>({
    mode: 'none',
    x: 0,
    y: 0,
  });
  const orbitHoldSecRef = useRef(0);

  const scratchDir = useMemo(() => new THREE.Vector3(), []);
  const scratchRight = useMemo(() => new THREE.Vector3(), []);
  const scratchPanFwd = useMemo(() => new THREE.Vector3(), []);
  const euler = useMemo(() => new THREE.Euler(0, 0, 0, 'YXZ'), []);

  // Dev/QA helper: ?cam=x,y,z,tx,ty,tz enters Drone mode aimed at exact world coordinates
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const rawCam = params.get('cam');
    const isMockup = params.has('labelMockup') || params.get('flightMockup') === '1';
    const isQa = params.get('qa') === '1';
    const onMockupCam = (ev: Event) => {
      const arr = (ev as CustomEvent<number[]>).detail;
      if (!Array.isArray(arr) || arr.length !== 6 || !arr.every((n) => Number.isFinite(n))) return;
      const [cx, cy, cz, tx, ty, tz] = arr;
      dronePosRef.current.set(cx, cy, cz);
      droneLookRef.current = yawPitchFromLook(tx - cx, ty - cy, tz - cz);
      droneVelRef.current = { x: 0, y: 0, z: 0 };
      prevModeRef.current = 'drone';
      useIasosStore.setState({
        started: true,
        cameraMode: 'drone',
        showMap: false,
        historianTourActive: false,
        droneFlightStatus: 'idle',
      });
    };
    const onQaWalk = (ev: Event) => {
      const arr = (ev as CustomEvent<number[]>).detail;
      if (!Array.isArray(arr) || arr.length !== 4 || !arr.every((n) => Number.isFinite(n))) return;
      const [x, z, yawDeg, pitchDeg] = arr;
      const gy = Math.max(0.35, sampleWalkFloorHeight(x, z));
      prevModeRef.current = 'walk';
      useIasosStore.setState((state) => ({
        started: true,
        cameraMode: 'walk',
        showMap: false,
        historianTourActive: false,
        droneFlightStatus: 'idle',
        poseVersion: state.poseVersion + 1,
        playerPose: {
          ...state.playerPose,
          x,
          y: gy,
          z,
          yawDeg,
          pitchDeg,
        },
      }));
    };
    if (isMockup) window.addEventListener('iasos:mockup-cam', onMockupCam);
    if (isQa) {
      window.addEventListener('iasos:qa-cam', onMockupCam);
      window.addEventListener('iasos:qa-walk', onQaWalk);
    }
    if (rawCam) {
      const parts = rawCam.split(',').map(Number);
      if (parts.length !== 6 || !parts.every((n) => Number.isFinite(n))) {
        return () => {
          if (isMockup) window.removeEventListener('iasos:mockup-cam', onMockupCam);
          if (isQa) {
            window.removeEventListener('iasos:qa-cam', onMockupCam);
            window.removeEventListener('iasos:qa-walk', onQaWalk);
          }
        };
      }
      const [cx, cy, cz, tx, ty, tz] = parts;
      dronePosRef.current.set(cx, cy, cz);
      droneLookRef.current = yawPitchFromLook(tx - cx, ty - cy, tz - cz);
      droneVelRef.current = { x: 0, y: 0, z: 0 };
      prevModeRef.current = 'drone';
      historianAudio.stopAll();
      useIasosStore.setState({
        started: true,
        cameraMode: 'drone',
        showMap: false,
        historianTourActive: false,
        droneFlightStatus: 'idle',
      });
      return () => {
        if (isMockup) window.removeEventListener('iasos:mockup-cam', onMockupCam);
        if (isQa) {
          window.removeEventListener('iasos:qa-cam', onMockupCam);
          window.removeEventListener('iasos:qa-walk', onQaWalk);
        }
      };
    }
    return () => {
      if (isMockup) window.removeEventListener('iasos:mockup-cam', onMockupCam);
      if (isQa) {
        window.removeEventListener('iasos:qa-cam', onMockupCam);
        window.removeEventListener('iasos:qa-walk', onQaWalk);
      }
      historianAudio.stopAll();
    };
  }, []);

  // Warm only chapter 0's metadata lazily after worldReady settles (never triggers autoplay or blocks rendering)
  useEffect(() => {
    if (!worldReady) return;
    const rawShot = new URLSearchParams(window.location.search).get('shot');
    const rawCam = new URLSearchParams(window.location.search).get('cam');
    if (!rawShot && !rawCam) {
      historianAudio.warmMetadata();
    }
  }, [worldReady]);

  // Sync walk pose whenever teleport / waypoint jump triggers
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
    jumpRef.current = { offsetY: 0, velY: 0 };
    prevWalkRef.current = null;
  }, [poseVersion]);

  // Atomically validate position when switching Roman 150 CE <-> Evidence Mode (WALK-07)
  useEffect(() => {
    const res = resolveSafePositionAfterLayerSwap(
      playerRef.current,
      colliders,
      sampleWalkFloorHeight,
      WAYPOINTS,
      historicalLayer
    );
    playerRef.current = res.state;
    prevWalkRef.current = null;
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

  // Mode transition initialization: both Walk & Drone start at the user's exact live camera location
  useEffect(() => {
    const prev = prevModeRef.current;
    prevModeRef.current = cameraMode;
    wpGlideRef.current = null;
    jumpRef.current = { offsetY: 0, velY: 0 };
    droneVelRef.current = { x: 0, y: 0, z: 0 };
    pendingWheelRef.current = 0;

    if (cameraMode === 'walk' && prev !== 'walk') {
      camera.getWorldDirection(scratchDir);
      const look = yawPitchFromLook(scratchDir.x, scratchDir.y, scratchDir.z);
      const next = resolveWalkPositionFromCamera(
        camera.position.x,
        camera.position.z,
        look.yawDeg,
        look.pitchDeg,
        colliders,
        sampleWalkFloorHeight,
        WAYPOINTS,
        historicalLayer
      );
      playerRef.current = next;
      eyeFloor.current = null;
      prevWalkRef.current = null;
      camera.position.set(next.x, next.y + PLAYER_PARAMS.eyeHeight, next.z);
      euler.set(next.pitchDeg * DEG2RAD, -next.yawDeg * DEG2RAD, 0, 'YXZ');
      camera.quaternion.setFromEuler(euler);
      camera.updateMatrixWorld();
      useIasosStore.getState().updatePlayerPose({
        x: next.x,
        y: next.y,
        z: next.z,
        yawDeg: next.yawDeg,
        pitchDeg: next.pitchDeg,
      });
      useIasosStore.getState().setBlockedCue(null);
      return;
    }

    if (cameraMode === 'drone' && prev !== 'drone') {
      const stNow = useIasosStore.getState();
      if (stNow.droneFlightStatus === 'playing' && stNow.historianTourActive) {
        flightSmoothPosRef.current = null;
        flightSmoothTargetRef.current = null;
      }
      droneHoldSecRef.current = 0;
      const minY = Math.max(surface(camera.position.x, camera.position.z), 0) + GROUND_LEVEL_CLEARANCE_M;
      dronePosRef.current.set(
        camera.position.x,
        Math.max(minY, camera.position.y),
        camera.position.z
      );
      camera.getWorldDirection(scratchDir);
      droneLookRef.current = yawPitchFromLook(scratchDir.x, scratchDir.y, scratchDir.z);
      useIasosStore.getState().setBlockedCue(null);
      return;
    }

    if (cameraMode === 'orbit' && prev !== 'orbit') {
      if (document.pointerLockElement === gl.domElement && typeof document.exitPointerLock === 'function') {
        document.exitPointerLock();
      }
      orbitHoldSecRef.current = 0;
      orbitDragRef.current.mode = 'none';
      camera.getWorldDirection(scratchDir).normalize();
      let dist = 32;
      if (scratchDir.y < -0.05) {
        const gHere = Math.max(0, surface(camera.position.x, camera.position.z));
        dist = Math.max(12, Math.min(75, (gHere - camera.position.y) / scratchDir.y));
      }
      orbitTargetRef.current.copy(camera.position).addScaledVector(scratchDir, dist);
      orbitDesiredTargetRef.current.copy(orbitTargetRef.current);
      const ox = camera.position.x - orbitTargetRef.current.x;
      const oy = camera.position.y - orbitTargetRef.current.y;
      const oz = camera.position.z - orbitTargetRef.current.z;
      const radius = Math.max(5, Math.min(520, Math.hypot(ox, oy, oz)));
      const pitchDeg = Math.max(-75, Math.min(84, Math.asin(Math.max(-1, Math.min(1, oy / radius))) * RAD2DEG));
      const yawDeg = normalizeHeadingDeg(Math.atan2(ox, oz) * RAD2DEG);
      orbitSphericalRef.current = { radius, yawDeg, pitchDeg };
      orbitDesiredSphericalRef.current = { radius, yawDeg, pitchDeg };
      useIasosStore.getState().setBlockedCue(null);
    }
  }, [cameraMode, camera, gl, surface, scratchDir, colliders, historicalLayer]);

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
      if (e.code !== 'Escape' && isUiInputFocused()) return;
      const code = e.code;
      const st = useIasosStore.getState();

      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && code === 'KeyO') {
        e.preventDefault();
        if (!e.repeat && st.started) {
          if (document.activeElement instanceof HTMLElement) {
            document.activeElement.blur();
          }
          const isTourPlaying =
            (st.historianTourActive && st.droneFlightStatus === 'playing') ||
            (st.cameraMode === 'drone' &&
              st.droneFlightStatus === 'playing' &&
              st.droneWaypoints === HISTORIAN_TOUR_FLIGHT);
          if (isTourPlaying) {
            historianAudio.pauseTour();
            useIasosStore.setState({ droneFlightStatus: 'paused', historianTourActive: false });
          }
          st.setCameraMode('orbit');
        }
        return;
      }

      if (code === 'Space') {
        if (st.started) {
          e.preventDefault();
        }
        if (!e.repeat && st.started && !st.showMap && st.selectedFeatureId === null && st.cameraMode !== 'walk') {
          if (document.activeElement instanceof HTMLElement) {
            document.activeElement.blur();
          }
          const isTourPlaying =
            (st.historianTourActive && st.droneFlightStatus === 'playing') ||
            (st.cameraMode === 'drone' &&
              st.droneFlightStatus === 'playing' &&
              st.droneWaypoints === HISTORIAN_TOUR_FLIGHT);
          const isTourPaused =
            !isTourPlaying &&
            st.droneFlightStatus === 'paused' &&
            st.droneWaypoints === HISTORIAN_TOUR_FLIGHT &&
            historianAudio.isTourPaused();
          if (isTourPlaying) {
            historianAudio.pauseTour();
            useIasosStore.setState({ droneFlightStatus: 'paused', historianTourActive: false });
            return;
          }
          if (isTourPaused) {
            useIasosStore.setState({
              started: true,
              cameraMode: 'drone',
              showMap: false,
              selectedFeatureId: null,
              tooltipFeature: null,
              droneWaypoints: HISTORIAN_TOUR_FLIGHT,
              droneFlightStatus: 'playing',
              historianTourActive: true,
              recoveryNotice: null,
            });
            historianAudio.resumeTour(true);
            return;
          }
          if (st.cameraMode === 'drone' && st.droneFlightStatus === 'playing') {
            st.setDroneFlightStatus('paused');
            return;
          }
          if (st.cameraMode === 'drone' && st.droneFlightStatus === 'paused') {
            st.setDroneFlightStatus('playing');
            return;
          }
        }
      }
      if (code === 'KeyM') {
        st.setShowMap(!st.showMap);
        return;
      }
      if (code === 'KeyT' && st.started) {
        st.setHistoricalLayer(st.historicalLayer === 'roman_150ce' ? 'evidence_now' : 'roman_150ce');
        return;
      }
      if (code === 'KeyR' && st.started) {
        st.resetToNearestSafeWaypoint();
        return;
      }
      if (code === 'Escape') {
        if (st.selectedFeatureId) {
          st.selectFeature(null);
        } else if (st.tooltipFeature) {
          st.clearFeatureTooltip(st.tooltipFeature.id);
        } else if (st.showMap) {
          st.setShowMap(false);
        } else if (st.showSettings) {
          st.setShowSettings(false);
        }
        return;
      }
      // In Drone mode, KeyE descends — only open Field Guide with E in Walk mode
      if (code === 'KeyE' && st.started && st.cameraMode === 'walk') {
        if (st.selectedFeatureId) {
          st.selectFeature(null);
        } else {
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
      orbitDragRef.current.mode = 'none';
      useIasosStore.getState().setPointerLocked(false);
    };

    const onPointerLockChange = () => {
      const locked = document.pointerLockElement === dom;
      useIasosStore.getState().setPointerLocked(locked);
      if (!locked) {
        keysRef.current.clear();
      }
    };

    const applyLookDelta = (dx: number, dy: number) => {
      const st = useIasosStore.getState();
      const sens =
        0.16 * (st.cameraMode === 'drone' ? st.settings.orbitSensitivity : st.settings.sensitivity);
      const invY = st.settings.invertY ? -1 : 1;
      if (st.cameraMode === 'drone') {
        droneLookRef.current.yawDeg = (droneLookRef.current.yawDeg + dx * sens + 360) % 360;
        droneLookRef.current.pitchDeg = Math.max(
          -85,
          Math.min(85, droneLookRef.current.pitchDeg - dy * sens * invY)
        );
      } else {
        playerRef.current.yawDeg = (playerRef.current.yawDeg + dx * sens + 360) % 360;
        playerRef.current.pitchDeg = Math.max(
          -85,
          Math.min(85, playerRef.current.pitchDeg - dy * sens * invY)
        );
      }
    };

    const onContextMenu = (e: MouseEvent) => {
      const st = useIasosStore.getState();
      if (st.started && st.cameraMode === 'orbit') {
        e.preventDefault();
      }
    };

    const onMouseMove = (e: MouseEvent) => {
      const st = useIasosStore.getState();
      if (!st.started || st.showMap || st.droneSplineDragging) return;

      if (st.cameraMode === 'orbit') {
        const drag = orbitDragRef.current;
        if (drag.mode === 'none') return;
        wpGlideRef.current = null;
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        drag.x = e.clientX;
        drag.y = e.clientY;
        const invY = st.settings.invertY ? -1 : 1;
        if (drag.mode === 'rotate') {
          orbitDesiredSphericalRef.current.yawDeg =
            (orbitDesiredSphericalRef.current.yawDeg - dx * 0.24 * st.settings.orbitSensitivity + 360) % 360;
          orbitDesiredSphericalRef.current.pitchDeg = Math.max(
            -75,
            Math.min(84, orbitDesiredSphericalRef.current.pitchDeg + dy * 0.22 * st.settings.orbitSensitivity * invY)
          );
        } else if (drag.mode === 'pan') {
          const fovRad = (st.settings.fov || 62) * DEG2RAD;
          const viewH = Math.max(300, dom.clientHeight || window.innerHeight || 720);
          const worldPerPx = (2 * orbitDesiredSphericalRef.current.radius * Math.tan(fovRad * 0.5)) / viewH;
          const panScale = Math.max(0.032, worldPerPx * 2.5) * st.settings.orbitSensitivity;
          const yawRad = orbitDesiredSphericalRef.current.yawDeg * DEG2RAD;
          scratchRight.set(Math.cos(yawRad), 0, -Math.sin(yawRad));
          scratchPanFwd.set(-Math.sin(yawRad), 0, -Math.cos(yawRad));
          const dtgt = orbitDesiredTargetRef.current;
          dtgt.addScaledVector(scratchRight, -dx * panScale);
          dtgt.addScaledVector(scratchPanFwd, dy * panScale);
          dtgt.x = Math.max(-750, Math.min(850, dtgt.x));
          dtgt.z = Math.max(-1150, Math.min(950, dtgt.z));
        }
        return;
      }

      if (st.cameraMode !== 'walk' && st.cameraMode !== 'drone') return;

      if (document.pointerLockElement === dom) {
        applyLookDelta(e.movementX, e.movementY);
      } else if (draggingRef.current.active) {
        wpGlideRef.current = null;
        const dx = e.clientX - draggingRef.current.x;
        const dy = e.clientY - draggingRef.current.y;
        draggingRef.current.x = e.clientX;
        draggingRef.current.y = e.clientY;
        applyLookDelta(dx, dy);
      }
    };

    const onMouseDown = (e: MouseEvent) => {
      const st = useIasosStore.getState();
      if (!st.started || st.showMap || st.droneSplineDragging) return;
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      if (st.cameraMode === 'orbit') {
        if (st.selectedFeatureId !== null) return;
        const isPan = e.button === 2 || e.button === 1 || (e.button === 0 && e.shiftKey);
        if (isPan) e.preventDefault();
        orbitDragRef.current = {
          mode: isPan ? 'pan' : e.button === 0 ? 'rotate' : 'none',
          x: e.clientX,
          y: e.clientY,
        };
        return;
      }
      if (st.cameraMode !== 'walk' && st.cameraMode !== 'drone') return;
      if (e.button === 0) {
        draggingRef.current = { active: true, x: e.clientX, y: e.clientY };
      }
    };

    const onMouseUp = () => {
      draggingRef.current.active = false;
      orbitDragRef.current.mode = 'none';
    };

    const onWheel = (e: WheelEvent) => {
      const st = useIasosStore.getState();
      if (!st.started || st.showMap || st.showSettings) return;
      if (st.cameraMode === 'orbit') {
        e.preventDefault();
        wpGlideRef.current = null;
        const factor = Math.exp(Math.sign(e.deltaY) * 0.11);
        orbitDesiredSphericalRef.current.radius = Math.max(
          5,
          Math.min(520, orbitDesiredSphericalRef.current.radius * factor)
        );
        return;
      }
      if (st.cameraMode !== 'drone') return;
      e.preventDefault();
      wpGlideRef.current = null;
      pendingWheelRef.current += -Math.sign(e.deltaY) * Math.min(4.5, Math.abs(e.deltaY) * 0.015);
    };

    const onDoubleClick = () => {
      const st = useIasosStore.getState();
      if (!st.started || (st.cameraMode !== 'walk' && st.cameraMode !== 'drone') || st.showMap || st.showSettings) {
        return;
      }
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
    dom.addEventListener('contextmenu', onContextMenu);
    dom.addEventListener('mousedown', onMouseDown);
    dom.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    dom.addEventListener('dblclick', onDoubleClick);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('pointerlockchange', onPointerLockChange);
      dom.removeEventListener('contextmenu', onContextMenu);
      dom.removeEventListener('mousedown', onMouseDown);
      dom.removeEventListener('wheel', onWheel);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      dom.removeEventListener('dblclick', onDoubleClick);
    };
  }, [gl]);

  const syncFlightElapsedToWp = (
    activeFlightNow: SmoothDroneFlight | null,
    index: number,
    wpCount: number
  ) => {
    if (!activeFlightNow || wpCount <= 1) {
      flightElapsedRef.current = 0;
      return;
    }
    const denom = Math.max(1, wpCount - 1);
    const uc = THREE.MathUtils.clamp(index / denom, 0, 1);
    const divs = 200;
    const lengths = activeFlightNow.positionCurve.getLengths(divs);
    const totalLen = lengths[divs] || activeFlightNow.totalLength || 1;
    const arcNorm = THREE.MathUtils.clamp(lengths[Math.round(uc * divs)] / totalLen, 0, 1);
    flightElapsedRef.current = arcNorm * activeFlightNow.durationSec;
  };

  const startWpGlide = (
    wp: DroneFlightWaypoint,
    index: number,
    fromIndex: number,
    activeFlightNow: SmoothDroneFlight | null,
    wpCount: number,
    reducedMotion: boolean
  ): boolean => {
    const startPos = camera.position.clone();
    const destPos = new THREE.Vector3(wp.position.x, wp.position.y, wp.position.z);
    const dist = startPos.distanceTo(destPos);
    camera.getWorldDirection(scratchDir).normalize();
    const startLook = yawPitchFromLook(scratchDir.x, scratchDir.y, scratchDir.z);
    const lookDiff = Math.max(angleDiffDeg(startLook.yawDeg, wp.yawDeg), Math.abs(startLook.pitchDeg - wp.pitchDeg));

    if (reducedMotion || (dist < 0.05 && lookDiff < 0.5)) {
      wpGlideRef.current = null;
      return false;
    }

    const idxDelta = Math.abs(index - fromIndex);
    if (activeFlightNow && wpCount > 1 && idxDelta >= 1 && idxDelta <= 10) {
      const denom = Math.max(1, wpCount - 1);
      const ucStart = THREE.MathUtils.clamp(fromIndex / denom, 0, 1);
      const ucEnd = THREE.MathUtils.clamp(index / denom, 0, 1);
      const curveStartPos = activeFlightNow.positionCurve.getPoint(ucStart);
      const curveStartTgt = activeFlightNow.targetCurve.getPoint(ucStart);
      if (startPos.distanceTo(curveStartPos) <= 3.5) {
        const startPosOffset = startPos.clone().sub(curveStartPos);
        const tgtDist = THREE.MathUtils.clamp(curveStartPos.distanceTo(curveStartTgt), 15, 90);
        const startTgt = startPos.clone().addScaledVector(scratchDir, tgtDist);
        const startTgtOffset = startTgt.sub(curveStartTgt);
        let arcDist = 0;
        let prevPt = activeFlightNow.positionCurve.getPoint(ucStart);
        for (let i = 1; i <= 8; i++) {
          const curPt = activeFlightNow.positionCurve.getPoint(
            THREE.MathUtils.lerp(ucStart, ucEnd, i / 8)
          );
          arcDist += prevPt.distanceTo(curPt);
          prevPt = curPt;
        }
        wpGlideRef.current = {
          mode: 'spline',
          flight: activeFlightNow,
          ucStart,
          ucEnd,
          startPosOffset,
          startTgtOffset,
          elapsed: 0,
          durationSec: THREE.MathUtils.clamp(arcDist / 16, 1.2, 4.2),
          destWp: wp,
        };
        return true;
      }
    }

    const destTgt = new THREE.Vector3(wp.target.x, wp.target.y, wp.target.z);
    const tgtDist = THREE.MathUtils.clamp(destPos.distanceTo(destTgt), 15, 90);
    const startTgt = startPos.clone().addScaledVector(scratchDir, tgtDist);
    const midPos = startPos.clone().lerp(destPos, 0.5);
    const midGround = Math.max(surface(midPos.x, midPos.z), 0);
    midPos.y = Math.max(midPos.y, midGround + GROUND_LEVEL_CLEARANCE_M + (dist > 45 ? 3.5 : 0.4));
    const midTgt = startTgt.clone().lerp(destTgt, 0.5);
    wpGlideRef.current = {
      mode: 'curve',
      posCurve: new THREE.CatmullRomCurve3([startPos, midPos, destPos], false, 'centripetal'),
      tgtCurve: new THREE.CatmullRomCurve3([startTgt, midTgt, destTgt], false, 'centripetal'),
      elapsed: 0,
      durationSec: dist < 0.8 ? 0.8 : THREE.MathUtils.clamp(dist / 24, 1.2, 4.0),
      destWp: wp,
    };
    return true;
  };

  const sampleWpGlide = (
    g: WpGlideState,
    dt: number,
    paused: boolean
  ): { curPos: THREE.Vector3; curTgt: THREE.Vector3; rawT: number } => {
    if (!paused) g.elapsed += dt;
    const rawT = Math.min(1, g.elapsed / g.durationSec);
    const eased = easeInOutQuint(rawT);
    const curPos = new THREE.Vector3();
    const curTgt = new THREE.Vector3();
    if (g.mode === 'spline') {
      const uc = THREE.MathUtils.lerp(g.ucStart, g.ucEnd, eased);
      const decay = 1 - eased;
      curPos.copy(g.flight.positionCurve.getPoint(uc)).addScaledVector(g.startPosOffset, decay);
      curTgt.copy(g.flight.targetCurve.getPoint(uc)).addScaledVector(g.startTgtOffset, decay);
    } else {
      curPos.copy(g.posCurve.getPoint(eased));
      curTgt.copy(g.tgtCurve.getPoint(eased));
    }
    const minY = Math.max(surface(curPos.x, curPos.z), 0) + GROUND_LEVEL_CLEARANCE_M;
    curPos.y = Math.max(minY, curPos.y);
    return { curPos, curTgt, rawT };
  };

  const eyeFloor = useRef<number | null>(null);
  const prevWalkRef = useRef<{ x: number; y: number; z: number; jumpY: number } | null>(null);

  useFrame((_state, rawDelta) => {
    if (useIasosStore.getState().benchmark.running) {
      eyeFloor.current = null;
      return;
    }

    const dt = Math.min(rawDelta, PLAYER_PARAMS.maxAccumulator);
    const paused = !started || !worldReady || showMap || selectedFeatureId !== null;

    if (cameraMode === 'drone') {
      eyeFloor.current = null;
      const st = useIasosStore.getState();

      // Track transitions into 'playing' or waypoint swaps to start spline playback cleanly from t = 0
      if (
        st.droneFlightStatus === 'playing' &&
        ((prevFlightStatusRef.current !== 'playing' && prevFlightStatusRef.current !== 'paused') ||
          (st.droneFlightProgress === 0 && flightElapsedRef.current > 0.25) ||
          st.droneWaypoints !== prevWaypointsRef.current)
      ) {
        wpGlideRef.current = null;
        flightElapsedRef.current = 0;
        flightPrevYawRef.current = null;
        flightRollRef.current = 0;
        if (st.droneWaypoints[0]?.label === 'Flyover Start') {
          // Seed directly from the live GPU camera pose so fly-over has zero 1-frame jump
          camera.getWorldDirection(scratchDir);
          flightSmoothPosRef.current = camera.position.clone();
          flightSmoothTargetRef.current = camera.position.clone().addScaledVector(scratchDir, 70);
        } else {
          flightSmoothPosRef.current = null;
          flightSmoothTargetRef.current = null;
        }
      } else if (
        st.droneFlightStatus === 'playing' &&
        prevFlightStatusRef.current === 'paused'
      ) {
        wpGlideRef.current = null;
        // Snap cleanly onto the exact paused tour framing without stale manual-drone lag
        flightSmoothPosRef.current = null;
        flightSmoothTargetRef.current = null;
        flightPrevYawRef.current = null;
        flightRollRef.current = 0;
      }
      prevFlightStatusRef.current = st.droneFlightStatus;
      prevWaypointsRef.current = st.droneWaypoints;

      // Smooth tour-style glide (or instant snap when reducedMotion / short distance) to a clicked waypoint
      const jumpReq = st.droneJumpRequest;
      if (jumpReq && jumpReq.seq !== lastHandledJumpSeqRef.current) {
        lastHandledJumpSeqRef.current = jumpReq.seq;
        const wp = jumpReq.wp;
        const activeFlightNow =
          st.historianTourActive && timedHistorianFlight !== null
            ? timedHistorianFlight
            : smoothFlight;
        syncFlightElapsedToWp(activeFlightNow, jumpReq.index, st.droneWaypoints.length);
        if (st.droneWaypoints === HISTORIAN_TOUR_FLIGHT) {
          const chIdx = getChapterIndexForWaypoint(jumpReq.index);
          flightElapsedRef.current = getTourTimeForWaypoint(jumpReq.index);
          historianAudio.stopForWaypointJump(chIdx);
        }
        flightSmoothPosRef.current = null;
        flightSmoothTargetRef.current = null;
        droneVelRef.current = { x: 0, y: 0, z: 0 };
        droneHoldSecRef.current = 0;

        const gliding = startWpGlide(
          wp,
          jumpReq.index,
          jumpReq.fromIndex,
          activeFlightNow,
          st.droneWaypoints.length,
          settings.reducedMotion
        );
        if (!gliding) {
          dronePosRef.current.set(wp.position.x, wp.position.y, wp.position.z);
          droneLookRef.current = { yawDeg: wp.yawDeg, pitchDeg: wp.pitchDeg };
          camera.position.copy(dronePosRef.current);
          euler.set(wp.pitchDeg * DEG2RAD, -wp.yawDeg * DEG2RAD, 0, 'YXZ');
          camera.quaternion.setFromEuler(euler);
          camera.updateMatrixWorld();
          useIasosStore.getState().updatePlayerPose({
            x: wp.position.x,
            y: wp.position.y,
            z: wp.position.z,
            yawDeg: wp.yawDeg,
            pitchDeg: wp.pitchDeg,
          });
        }
      }

      // Capture exact live rendered camera position, elevation & sightline target when requested
      const req = st.droneCaptureRequest;
      if (req && req.seq !== lastHandledCaptureSeqRef.current) {
        lastHandledCaptureSeqRef.current = req.seq;
        const pos = camera.position;
        const lookNow = droneLookRef.current;
        const groundHere = Math.max(surface(pos.x, pos.z), 0);
        const wp = createDroneWaypoint(
          pos,
          lookNow.yawDeg,
          lookNow.pitchDeg,
          groundHere,
          req.kind === 'update' || req.kind === 'insert' ? 'waypoint' : req.kind,
          req.kind === 'update'
            ? (req.index ?? 0)
            : req.kind === 'insert'
              ? (req.index ?? 0) + 1
              : st.droneWaypoints.length
        );
        if (req.kind === 'finish') {
          flightElapsedRef.current = 0;
          flightSmoothPosRef.current = null;
          flightSmoothTargetRef.current = null;
        }
        st.commitDroneWaypoint(wp, req.kind, req.index);
        if (req.kind === 'finish') return;
      }

      // Smooth Catmull-Rom autopilot playback with virtual 3-axis gimbal damping
      const activeSt = useIasosStore.getState();
      const useHistorianSync =
        activeSt.historianTourActive && timedHistorianFlight !== null;
      const useDirectTracking = activeSt.droneWaypoints[0]?.label !== 'Flyover Start';
      const activeFlight = useHistorianSync ? timedHistorianFlight : smoothFlight;
      if (activeSt.droneFlightStatus === 'playing' && activeFlight) {
        droneVelRef.current = { x: 0, y: 0, z: 0 };
        if (!paused) {
          flightElapsedRef.current += dt;
        }
        const rawSec = flightElapsedRef.current;
        if (useHistorianSync && !paused) {
          historianAudio.syncTourPlayback(rawSec, true);
        }
        const u = Math.min(1, rawSec / activeFlight.durationSec);
        const sample = activeFlight.sample(u);
        const minY = Math.max(surface(sample.position.x, sample.position.z), 0) + GROUND_LEVEL_CLEARANCE_M;
        const safeY = Math.max(sample.position.y, minY);

        if (useDirectTracking) {
          // Follow every waypoint (location, height, look target) religiously with zero lag
          flightSmoothPosRef.current = new THREE.Vector3(sample.position.x, safeY, sample.position.z);
          flightSmoothTargetRef.current = new THREE.Vector3(
            sample.target.x,
            sample.target.y,
            sample.target.z
          );
        } else if (flightSmoothPosRef.current === null || flightSmoothTargetRef.current === null) {
          flightSmoothPosRef.current = new THREE.Vector3(sample.position.x, safeY, sample.position.z);
          flightSmoothTargetRef.current = new THREE.Vector3(
            sample.target.x,
            sample.target.y,
            sample.target.z
          );
        } else if (!paused) {
          const sp = flightSmoothPosRef.current;
          const stgt = flightSmoothTargetRef.current;
          sp.x = THREE.MathUtils.damp(sp.x, sample.position.x, 5.2, dt);
          sp.y = Math.max(minY, THREE.MathUtils.damp(sp.y, safeY, 5.2, dt));
          sp.z = THREE.MathUtils.damp(sp.z, sample.position.z, 5.2, dt);
          stgt.x = THREE.MathUtils.damp(stgt.x, sample.target.x, 3.2, dt);
          stgt.y = THREE.MathUtils.damp(stgt.y, sample.target.y, 3.2, dt);
          stgt.z = THREE.MathUtils.damp(stgt.z, sample.target.z, 3.2, dt);
        }

        const curPos = flightSmoothPosRef.current;
        const curTgt = flightSmoothTargetRef.current;
        const breathY =
          !useDirectTracking && !settings.reducedMotion && !paused
            ? Math.sin(flightElapsedRef.current * Math.PI * 2 * 0.17) * 0.07
            : 0;
        dronePosRef.current.set(curPos.x, Math.max(minY, curPos.y + breathY), curPos.z);
        droneLookRef.current = yawPitchFromLook(
          curTgt.x - dronePosRef.current.x,
          curTgt.y - dronePosRef.current.y,
          curTgt.z - dronePosRef.current.z
        );
        if (!useDirectTracking && !settings.reducedMotion && !paused) {
          const prevYaw = flightPrevYawRef.current;
          let targetRoll = 0;
          if (prevYaw !== null && dt > 1e-4) {
            const dYaw = ((droneLookRef.current.yawDeg - prevYaw + 540) % 360) - 180;
            const yawRateRad = (dYaw * Math.PI) / 180 / dt;
            targetRoll = THREE.MathUtils.clamp(-yawRateRad * 0.095, -0.052, 0.052);
          }
          const breathRoll = Math.sin(flightElapsedRef.current * Math.PI * 2 * 0.11 + 0.8) * 0.0018;
          flightRollRef.current = THREE.MathUtils.damp(flightRollRef.current, targetRoll + breathRoll, 2.6, dt);
          flightPrevYawRef.current = droneLookRef.current.yawDeg;
        } else {
          flightRollRef.current = 0;
          flightPrevYawRef.current = null;
        }
        camera.position.copy(dronePosRef.current);
        camera.lookAt(curTgt.x, curTgt.y, curTgt.z);
        if (Math.abs(flightRollRef.current) > 1e-5) {
          camera.rotateZ(flightRollRef.current);
        }
        camera.updateMatrixWorld();

        lastSyncRef.current += rawDelta;
        if (lastSyncRef.current >= 0.065 || u >= 1) {
          lastSyncRef.current = 0;
          activeSt.setDroneFlightProgress(u);
          const wpCount = activeSt.droneWaypoints.length;
          if (wpCount > 1) {
            const wpIdx = Math.min(wpCount - 1, Math.round(u * (wpCount - 1)));
            if (wpIdx !== activeSt.activeDroneWaypointIndex) {
              activeSt.setActiveDroneWaypointIndex(wpIdx);
            }
          }
          activeSt.updatePlayerPose({
            x: dronePosRef.current.x,
            y: dronePosRef.current.y,
            z: dronePosRef.current.z,
            yawDeg: droneLookRef.current.yawDeg,
            pitchDeg: droneLookRef.current.pitchDeg,
          });
        }
        if (u >= 1) {
          activeSt.setDroneFlightStatus('finished');
          if (useHistorianSync) {
            historianAudio.pauseTour();
          }
        }
        return;
      }

      const look = activeSt.consumeLookDelta();
      if (!paused && (look.dx !== 0 || look.dy !== 0)) {
        const sens = 0.18 * settings.orbitSensitivity;
        const invY = settings.invertY ? -1 : 1;
        droneLookRef.current.yawDeg = (droneLookRef.current.yawDeg + look.dx * sens + 360) % 360;
        droneLookRef.current.pitchDeg = Math.max(
          -85,
          Math.min(85, droneLookRef.current.pitchDeg - look.dy * sens * invY)
        );
      }
      const vLook = activeSt.virtualLook;
      if (!paused && (vLook.yaw !== 0 || vLook.pitch !== 0)) {
        wpGlideRef.current = null;
        droneLookRef.current = stepVirtualLookAngles(
          droneLookRef.current.yawDeg,
          droneLookRef.current.pitchDeg,
          vLook,
          dt,
          VIRTUAL_LOOK_YAW_DEG_PER_SEC,
          VIRTUAL_LOOK_PITCH_DEG_PER_SEC,
          settings.orbitSensitivity,
          settings.invertY
        );
      }

      const k = keysRef.current;
      let fwd = 0;
      let right = 0;
      let vertical = 0;
      let boost = false;
      if (!paused) {
        const vMove = useIasosStore.getState().virtualMove;
        fwd += vMove.forward;
        right += vMove.right;
        vertical += vMove.vertical ?? 0;
        if (k.has('KeyW') || k.has('ArrowUp')) fwd += 1;
        if (k.has('KeyS') || k.has('ArrowDown')) fwd -= 1;
        if (k.has('KeyD') || k.has('ArrowRight')) right += 1;
        if (k.has('KeyA') || k.has('ArrowLeft')) right -= 1;
        if (k.has('KeyQ')) vertical += 1;
        if (k.has('KeyE')) vertical -= 1;
        boost = k.has('ShiftLeft') || k.has('ShiftRight');
      }

      const hasMoveInput = Math.abs(fwd) > 1e-4 || Math.abs(right) > 1e-4 || Math.abs(vertical) > 1e-4;
      if (hasMoveInput) {
        wpGlideRef.current = null;
        droneHoldSecRef.current = Math.min(3.0, droneHoldSecRef.current + dt);
      } else {
        droneHoldSecRef.current = Math.max(0, droneHoldSecRef.current - dt * 5.0);
      }

      if (wpGlideRef.current) {
        const g = wpGlideRef.current;
        const { curPos, curTgt, rawT } = sampleWpGlide(g, dt, paused);
        dronePosRef.current.copy(curPos);
        droneLookRef.current = yawPitchFromLook(
          curTgt.x - curPos.x,
          curTgt.y - curPos.y,
          curTgt.z - curPos.z
        );
        camera.position.copy(curPos);
        euler.set(droneLookRef.current.pitchDeg * DEG2RAD, -droneLookRef.current.yawDeg * DEG2RAD, 0, 'YXZ');
        camera.quaternion.setFromEuler(euler);
        camera.updateMatrixWorld();
        lastSyncRef.current += rawDelta;
        if (lastSyncRef.current >= 0.065 || rawT >= 1) {
          lastSyncRef.current = 0;
          activeSt.updatePlayerPose({
            x: curPos.x,
            y: curPos.y,
            z: curPos.z,
            yawDeg: droneLookRef.current.yawDeg,
            pitchDeg: droneLookRef.current.pitchDeg,
          });
        }
        if (rawT >= 1) {
          wpGlideRef.current = null;
        }
        return;
      }

      const pos = dronePosRef.current;
      const groundHere = Math.max(surface(pos.x, pos.z), 0);
      droneVelRef.current = stepDroneVelocity(
        droneVelRef.current,
        { forward: fwd, right, vertical, boost },
        droneLookRef.current.yawDeg,
        Math.max(0, pos.y - groundHere),
        dt,
        droneHoldSecRef.current
      );
      pos.x += droneVelRef.current.x * dt;
      pos.y += droneVelRef.current.y * dt;
      pos.z += droneVelRef.current.z * dt;

      // Apply smooth wheel forward/back nudge along camera look direction
      if (pendingWheelRef.current !== 0) {
        euler.set(droneLookRef.current.pitchDeg * DEG2RAD, -droneLookRef.current.yawDeg * DEG2RAD, 0, 'YXZ');
        scratchDir.set(0, 0, -1).applyEuler(euler);
        pos.addScaledVector(scratchDir, pendingWheelRef.current);
        pendingWheelRef.current = 0;
      }

      pos.x = Math.max(-750, Math.min(850, pos.x));
      pos.z = Math.max(-1150, Math.min(950, pos.z));
      const minY = Math.max(surface(pos.x, pos.z), 0) + GROUND_LEVEL_CLEARANCE_M;
      pos.y = Math.max(minY, Math.min(480, pos.y));

      camera.position.copy(pos);
      euler.set(droneLookRef.current.pitchDeg * DEG2RAD, -droneLookRef.current.yawDeg * DEG2RAD, 0, 'YXZ');
      camera.quaternion.setFromEuler(euler);
      camera.updateMatrixWorld();

      lastSyncRef.current += rawDelta;
      if (lastSyncRef.current >= 0.08) {
        lastSyncRef.current = 0;
        useIasosStore.getState().updatePlayerPose({
          x: pos.x,
          y: pos.y,
          z: pos.z,
          yawDeg: droneLookRef.current.yawDeg,
          pitchDeg: droneLookRef.current.pitchDeg,
        });
      }
      return;
    }

    if (cameraMode === 'orbit') {
      eyeFloor.current = null;
      prevWalkRef.current = null;
      const st = useIasosStore.getState();

      // Smooth tour-style glide (or instant snap when reducedMotion / short distance) to a clicked waypoint while orbiting
      const jumpReq = st.droneJumpRequest;
      if (jumpReq && jumpReq.seq !== lastHandledJumpSeqRef.current) {
        lastHandledJumpSeqRef.current = jumpReq.seq;
        const wp = jumpReq.wp;
        const activeFlightNow =
          st.historianTourActive && timedHistorianFlight !== null
            ? timedHistorianFlight
            : smoothFlight;
        syncFlightElapsedToWp(activeFlightNow, jumpReq.index, st.droneWaypoints.length);
        orbitHoldSecRef.current = 0;

        const gliding = startWpGlide(
          wp,
          jumpReq.index,
          jumpReq.fromIndex,
          activeFlightNow,
          st.droneWaypoints.length,
          settings.reducedMotion
        );
        if (!gliding) {
          const dx = wp.target.x - wp.position.x;
          const dy = wp.target.y - wp.position.y;
          const dz = wp.target.z - wp.position.z;
          const rawDist = Math.hypot(dx, dy, dz) || 32;
          const radius = Math.max(5, Math.min(520, rawDist));
          const inv = rawDist > 1e-4 ? 1 / rawDist : 0;
          const tx = wp.position.x + dx * inv * radius;
          const ty = wp.position.y + dy * inv * radius;
          const tz = wp.position.z + dz * inv * radius;
          orbitTargetRef.current.set(tx, ty, tz);
          orbitDesiredTargetRef.current.set(tx, ty, tz);
          const ox = wp.position.x - tx;
          const oy = wp.position.y - ty;
          const oz = wp.position.z - tz;
          const pitchDeg = Math.max(-75, Math.min(84, Math.asin(Math.max(-1, Math.min(1, oy / radius))) * RAD2DEG));
          const yawDeg = normalizeHeadingDeg(Math.atan2(ox, oz) * RAD2DEG);
          orbitSphericalRef.current = { radius, yawDeg, pitchDeg };
          orbitDesiredSphericalRef.current = { radius, yawDeg, pitchDeg };
          camera.position.set(wp.position.x, wp.position.y, wp.position.z);
          camera.lookAt(tx, ty, tz);
          camera.updateMatrixWorld();
          useIasosStore.getState().updatePlayerPose({
            x: wp.position.x,
            y: wp.position.y,
            z: wp.position.z,
            yawDeg: wp.yawDeg,
            pitchDeg: wp.pitchDeg,
          });
        }
      }

      // Allow capturing or updating waypoints directly while orbiting (saves exact live camera height & pivot)
      const req = st.droneCaptureRequest;
      if (req && req.seq !== lastHandledCaptureSeqRef.current) {
        lastHandledCaptureSeqRef.current = req.seq;
        camera.getWorldDirection(scratchDir);
        const lookNow = yawPitchFromLook(scratchDir.x, scratchDir.y, scratchDir.z);
        const groundHere = Math.max(surface(camera.position.x, camera.position.z), 0);
        const wp = createDroneWaypoint(
          camera.position,
          lookNow.yawDeg,
          lookNow.pitchDeg,
          groundHere,
          req.kind === 'update' || req.kind === 'insert' ? 'waypoint' : req.kind,
          req.kind === 'update'
            ? (req.index ?? 0)
            : req.kind === 'insert'
              ? (req.index ?? 0) + 1
              : st.droneWaypoints.length,
          orbitTargetRef.current
        );
        if (req.kind === 'finish') {
          flightElapsedRef.current = 0;
          flightSmoothPosRef.current = null;
          flightSmoothTargetRef.current = null;
          useIasosStore.setState({ cameraMode: 'drone' });
        }
        st.commitDroneWaypoint(wp, req.kind, req.index);
      }

      // Q raises / E lowers orbit target with progressive hold acceleration
      const k = keysRef.current;
      let vertical = 0;
      let boost = false;
      if (!paused) {
        if (k.has('KeyQ')) vertical += 1;
        if (k.has('KeyE')) vertical -= 1;
        boost = k.has('ShiftLeft') || k.has('ShiftRight');
      }
      if (vertical !== 0) {
        wpGlideRef.current = null;
        orbitHoldSecRef.current = Math.min(3.0, orbitHoldSecRef.current + dt);
      } else {
        orbitHoldSecRef.current = Math.max(0, orbitHoldSecRef.current - dt * 5.0);
      }

      if (wpGlideRef.current) {
        const g = wpGlideRef.current;
        const { curPos, curTgt, rawT } = sampleWpGlide(g, dt, paused);
        const dx = curTgt.x - curPos.x;
        const dy = curTgt.y - curPos.y;
        const dz = curTgt.z - curPos.z;
        const rawDist = Math.hypot(dx, dy, dz) || 32;
        const radius = Math.max(5, Math.min(520, rawDist));
        const inv = rawDist > 1e-4 ? 1 / rawDist : 0;
        const tx = curPos.x + dx * inv * radius;
        const ty = curPos.y + dy * inv * radius;
        const tz = curPos.z + dz * inv * radius;
        orbitTargetRef.current.set(tx, ty, tz);
        orbitDesiredTargetRef.current.set(tx, ty, tz);
        const ox = curPos.x - tx;
        const oy = curPos.y - ty;
        const oz = curPos.z - tz;
        const pitchDeg = Math.max(-75, Math.min(84, Math.asin(Math.max(-1, Math.min(1, oy / radius))) * RAD2DEG));
        const yawDeg = normalizeHeadingDeg(Math.atan2(ox, oz) * RAD2DEG);
        orbitSphericalRef.current = { radius, yawDeg, pitchDeg };
        orbitDesiredSphericalRef.current = { radius, yawDeg, pitchDeg };
        camera.position.copy(curPos);
        camera.lookAt(tx, ty, tz);
        camera.updateMatrixWorld();
        lastSyncRef.current += rawDelta;
        if (lastSyncRef.current >= 0.065 || rawT >= 1) {
          lastSyncRef.current = 0;
          camera.getWorldDirection(scratchDir);
          const look = yawPitchFromLook(scratchDir.x, scratchDir.y, scratchDir.z);
          useIasosStore.getState().updatePlayerPose({
            x: curPos.x,
            y: curPos.y,
            z: curPos.z,
            yawDeg: look.yawDeg,
            pitchDeg: look.pitchDeg,
          });
        }
        if (rawT >= 1) {
          wpGlideRef.current = null;
        }
        return;
      }
      if (vertical !== 0) {
        const curMinCamY = Math.max(surface(camera.position.x, camera.position.z), 0) + GROUND_LEVEL_CLEARANCE_M;
        const canLower = vertical > 0 || camera.position.y > curMinCamY + 0.02;
        if (canLower) {
          const ramp = computeDroneHoldRamp(orbitHoldSecRef.current);
          const vSpeed = Math.max(8, orbitDesiredSphericalRef.current.radius * 0.35) * (boost ? 2.2 : 1.0) * ramp;
          orbitDesiredTargetRef.current.y += vertical * vSpeed * dt;
        }
      }

      orbitDesiredTargetRef.current.y = Math.max(-200, Math.min(420, orbitDesiredTargetRef.current.y));

      // Exponentially damp target & spherical orbit coordinates
      const tgt = orbitTargetRef.current;
      const dtgt = orbitDesiredTargetRef.current;
      tgt.x = THREE.MathUtils.damp(tgt.x, dtgt.x, 24, dt);
      tgt.y = THREE.MathUtils.damp(tgt.y, dtgt.y, 24, dt);
      tgt.z = THREE.MathUtils.damp(tgt.z, dtgt.z, 24, dt);

      const sph = orbitSphericalRef.current;
      const dsph = orbitDesiredSphericalRef.current;
      sph.radius = THREE.MathUtils.damp(sph.radius, dsph.radius, 18, dt);
      const yawDiff = ((dsph.yawDeg - sph.yawDeg + 540) % 360) - 180;
      sph.yawDeg = (sph.yawDeg + yawDiff * (1 - Math.exp(-18 * dt)) + 360) % 360;
      sph.pitchDeg = THREE.MathUtils.damp(sph.pitchDeg, dsph.pitchDeg, 18, dt);

      const pitchRad = sph.pitchDeg * DEG2RAD;
      const yawRad = sph.yawDeg * DEG2RAD;
      const cosP = Math.cos(pitchRad);
      const cx = tgt.x + sph.radius * cosP * Math.sin(yawRad);
      const cz = tgt.z + sph.radius * cosP * Math.cos(yawRad);
      const rawCy = tgt.y + sph.radius * Math.sin(pitchRad);
      const minCamY = Math.max(surface(cx, cz), 0) + GROUND_LEVEL_CLEARANCE_M;
      camera.position.set(cx, Math.max(minCamY, rawCy), cz);
      camera.lookAt(tgt.x, tgt.y, tgt.z);
      camera.updateMatrixWorld();

      lastSyncRef.current += rawDelta;
      if (lastSyncRef.current >= 0.08) {
        lastSyncRef.current = 0;
        camera.getWorldDirection(scratchDir);
        const look = yawPitchFromLook(scratchDir.x, scratchDir.y, scratchDir.z);
        useIasosStore.getState().updatePlayerPose({
          x: camera.position.x,
          y: camera.position.y,
          z: camera.position.z,
          yawDeg: look.yawDeg,
          pitchDeg: look.pitchDeg,
        });
      }
      return;
    }

    if (cameraMode !== 'walk') {
      eyeFloor.current = null;
      prevWalkRef.current = null;
      return;
    }

    // Apply queued touch look delta even if keyboard paused
    const look = useIasosStore.getState().consumeLookDelta();
    if (!paused && (look.dx !== 0 || look.dy !== 0)) {
      const sens = 0.16 * settings.sensitivity;
      const invY = settings.invertY ? -1 : 1;
      playerRef.current.yawDeg = (playerRef.current.yawDeg + look.dx * sens + 360) % 360;
      playerRef.current.pitchDeg = Math.max(
        -85,
        Math.min(85, playerRef.current.pitchDeg - look.dy * sens * invY)
      );
    }
    const vLook = useIasosStore.getState().virtualLook;
    if (!paused && (vLook.yaw !== 0 || vLook.pitch !== 0)) {
      const nextLook = stepVirtualLookAngles(
        playerRef.current.yawDeg,
        playerRef.current.pitchDeg,
        vLook,
        dt,
        VIRTUAL_LOOK_YAW_DEG_PER_SEC,
        VIRTUAL_LOOK_PITCH_DEG_PER_SEC,
        settings.sensitivity,
        settings.invertY
      );
      playerRef.current.yawDeg = nextLook.yawDeg;
      playerRef.current.pitchDeg = nextLook.pitchDeg;
    }

    if (!paused) {
      const k = keysRef.current;
      const vMove = useIasosStore.getState().virtualMove;
      let fwd = vMove.forward;
      let right = vMove.right;
      if (k.has('KeyW') || k.has('ArrowUp')) fwd += 1;
      if (k.has('KeyS') || k.has('ArrowDown')) fwd -= 1;
      if (k.has('KeyD') || k.has('ArrowRight')) right += 1;
      if (k.has('KeyA') || k.has('ArrowLeft')) right -= 1;

      const sprint = k.has('ShiftLeft') || k.has('ShiftRight');
      const wantJump = k.has('Space');

      accRef.current = Math.min(accRef.current + dt, PLAYER_PARAMS.maxAccumulator);
      while (accRef.current >= PLAYER_PARAMS.fixedDt) {
        prevWalkRef.current = {
          x: playerRef.current.x,
          y: playerRef.current.y,
          z: playerRef.current.z,
          jumpY: jumpRef.current.offsetY,
        };
        const j = stepVerticalJump(
          jumpRef.current.offsetY,
          jumpRef.current.velY,
          wantJump,
          PLAYER_PARAMS.fixedDt
        );
        jumpRef.current = { offsetY: j.offsetY, velY: j.velY };
        const baseGroundY = playerRef.current.y;
        const stepped = stepKinematicCapsule(
          jumpRef.current.offsetY > 0.01
            ? { ...playerRef.current, y: baseGroundY + jumpRef.current.offsetY }
            : playerRef.current,
          { forward: fwd, right, sprint, sprintEnabled: settings.sprintEnabled },
          PLAYER_PARAMS.fixedDt,
          colliders,
          sampleWalkFloorHeight
        );
        playerRef.current = {
          ...stepped,
          grounded: j.grounded,
        };
        accRef.current -= PLAYER_PARAMS.fixedDt;
      }
    }

    // Apply sub-frame interpolated camera eye transform (+Y up, heading clockwise from -Z north)
    const p = playerRef.current;
    const prevWalk = prevWalkRef.current;
    const alpha =
      paused || !prevWalk ? 1 : Math.max(0, Math.min(1, accRef.current / PLAYER_PARAMS.fixedDt));
    const renderX = prevWalk ? THREE.MathUtils.lerp(prevWalk.x, p.x, alpha) : p.x;
    const renderY = prevWalk ? THREE.MathUtils.lerp(prevWalk.y, p.y, alpha) : p.y;
    const renderZ = prevWalk ? THREE.MathUtils.lerp(prevWalk.z, p.z, alpha) : p.z;
    const renderJumpY = prevWalk
      ? THREE.MathUtils.lerp(prevWalk.jumpY, jumpRef.current.offsetY, alpha)
      : jumpRef.current.offsetY;
    const prev = eyeFloor.current;
    eyeFloor.current =
      prev === null || Math.abs(prev - renderY) > 0.9 || settings.reducedMotion
        ? renderY
        : THREE.MathUtils.damp(prev, renderY, 17, dt);
    camera.position.set(
      renderX,
      Math.max(eyeFloor.current + renderJumpY + PLAYER_PARAMS.eyeHeight, surface(renderX, renderZ) + 0.85),
      renderZ
    );
    euler.set(p.pitchDeg * DEG2RAD, -p.yawDeg * DEG2RAD, 0, 'YXZ');
    camera.quaternion.setFromEuler(euler);
    camera.updateMatrixWorld();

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
