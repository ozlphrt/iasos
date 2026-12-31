import { describe, expect, it } from 'vitest';
import {
  BUILDING_FLYOVER_TARGETS,
  buildBuildingFlyoverPath,
  buildDirectedCinematicFlight,
  buildSmoothDroneFlight,
  computeCameraTarget,
  createDroneWaypoint,
  directCinematicDroneWaypoints,
  forwardFromYawPitch,
  IASOS_GRAND_TOUR_FLIGHT,
  relabelDroneWaypoints,
} from '../src/navigation/droneFlightPath.ts';
import type { BoxCollider } from '../src/navigation/collisionEngine.ts';
import { useIasosStore } from '../src/state/useIasosStore.ts';
import { buildKnotExactTubeGeometry } from '../src/world/DroneSplineEditor3D.tsx';

describe('Drone flight path recorder & smooth spline autopilot', () => {
  it('captures exact position, elevation, AGL, yaw/pitch, and sightline camera target', () => {
    const fwdNorth = forwardFromYawPitch(0, 0);
    expect(fwdNorth.x).toBeCloseTo(0, 5);
    expect(fwdNorth.z).toBeCloseTo(-1, 5);

    const wp = createDroneWaypoint({ x: 10, y: 40, z: 20 }, 90, -25, 10, 'start', 0);
    expect(wp.label).toBe('Start');
    expect(wp.position).toEqual({ x: 10, y: 40, z: 20 });
    expect(wp.elevation).toBe(40);
    expect(wp.agl).toBe(30);
    expect(wp.yawDeg).toBe(90);
    expect(wp.pitchDeg).toBe(-25);

    const tgt = computeCameraTarget({ x: 10, y: 40, z: 20 }, 90, -25, 10);
    expect(wp.target).toEqual(tgt);
    expect(wp.target.x).toBeGreaterThan(wp.position.x + 20);
    expect(wp.target.y).toBeCloseTo(10, 1);
  });

  it('builds a smooth spline flight interpolating positions and camera targets across waypoints', () => {
    const w0 = createDroneWaypoint({ x: 0, y: 25, z: 0 }, 0, -15, 5, 'start', 0);
    expect(buildSmoothDroneFlight([w0])).toBeNull();

    const w1 = createDroneWaypoint({ x: 40, y: 55, z: -60 }, 60, -25, 10, 'waypoint', 1);
    const w2 = createDroneWaypoint({ x: 110, y: 35, z: -100 }, 135, -18, 8, 'finish', 2);
    const flight = buildSmoothDroneFlight([w0, w1, w2], 20);
    expect(flight).not.toBeNull();

    const start = flight!.sample(0);
    const mid = flight!.sample(0.5);
    const end = flight!.sample(1);

    expect(start.position.x).toBeCloseTo(w0.position.x, 2);
    expect(start.position.y).toBeCloseTo(w0.position.y, 2);
    expect(start.position.z).toBeCloseTo(w0.position.z, 2);

    expect(end.position.x).toBeCloseTo(w2.position.x, 2);
    expect(end.position.y).toBeCloseTo(w2.position.y, 2);
    expect(end.position.z).toBeCloseTo(w2.position.z, 2);

    expect(mid.position.y).toBeGreaterThan(35);
    expect(Number.isFinite(mid.yawDeg)).toBe(true);
    expect(Number.isFinite(mid.pitchDeg)).toBe(true);
    expect(flight!.durationSec).toBeGreaterThan(3.5);
  });

  it('transitions store cleanly through start -> waypoint -> finish (playing) -> clear', () => {
    const prev = useIasosStore.getState();
    try {
      prev.clearDroneFlight();
      const s0 = createDroneWaypoint({ x: 0, y: 30, z: 0 }, 0, -12, 4, 'start', 0);
      const s1 = createDroneWaypoint({ x: 35, y: 48, z: -40 }, 45, -20, 6, 'waypoint', 1);
      const s2 = createDroneWaypoint({ x: 80, y: 38, z: -20 }, 110, -15, 5, 'finish', 2);

      useIasosStore.getState().commitDroneWaypoint(s0, 'start');
      expect(useIasosStore.getState().droneFlightStatus).toBe('recording');
      expect(useIasosStore.getState().droneWaypoints.length).toBe(1);

      useIasosStore.getState().commitDroneWaypoint(s1, 'waypoint');
      expect(useIasosStore.getState().droneWaypoints.length).toBe(2);

      useIasosStore.getState().commitDroneWaypoint(s2, 'finish');
      expect(useIasosStore.getState().droneFlightStatus).toBe('playing');
      expect(useIasosStore.getState().droneWaypoints.length).toBe(3);

      useIasosStore.getState().clearDroneFlight();
      expect(useIasosStore.getState().droneFlightStatus).toBe('idle');
      expect(useIasosStore.getState().droneWaypoints.length).toBe(0);
    } finally {
      useIasosStore.getState().clearDroneFlight();
    }
  });

  it('builds a valid smooth undulating Grand Tour covering every key Iasos landmark', () => {
    expect(IASOS_GRAND_TOUR_FLIGHT.length).toBeGreaterThanOrEqual(15);
    const first = IASOS_GRAND_TOUR_FLIGHT[0];
    const last = IASOS_GRAND_TOUR_FLIGHT[IASOS_GRAND_TOUR_FLIGHT.length - 1];
    expect(first.label).toBe('Balik Pazari Aqueduct Approach');
    expect(last.label).toBe('Iasos Peninsula Finale');

    // Verify genuine undulating climbs and descents (>= 40 m vertical range)
    const elevations = IASOS_GRAND_TOUR_FLIGHT.map((w) => w.position.y);
    expect(Math.max(...elevations) - Math.min(...elevations)).toBeGreaterThanOrEqual(40);
    let climbs = 0;
    let descents = 0;
    for (let i = 1; i < elevations.length; i++) {
      if (elevations[i] > elevations[i - 1] + 5) climbs++;
      if (elevations[i] < elevations[i - 1] - 5) descents++;
    }
    expect(climbs).toBeGreaterThanOrEqual(3);
    expect(descents).toBeGreaterThanOrEqual(3);

    const flight = buildSmoothDroneFlight(IASOS_GRAND_TOUR_FLIGHT);
    expect(flight).not.toBeNull();
    expect(flight!.durationSec).toBeGreaterThan(60);

    const start = flight!.sample(0);
    expect(start.position.x).toBeCloseTo(first.position.x, 1);
    expect(start.position.y).toBeCloseTo(first.position.y, 1);
    expect(start.position.z).toBeCloseTo(first.position.z, 1);
    expect(start.target.x).toBeCloseTo(first.target.x, 1);
    expect(start.target.y).toBeCloseTo(first.target.y, 1);
    expect(start.target.z).toBeCloseTo(first.target.z, 1);

    const end = flight!.sample(1);
    expect(end.position.x).toBeCloseTo(last.position.x, 1);
    expect(end.position.y).toBeCloseTo(last.position.y, 1);
    expect(end.position.z).toBeCloseTo(last.position.z, 1);
    expect(end.target.x).toBeCloseTo(last.target.x, 1);
    expect(end.target.y).toBeCloseTo(last.target.y, 1);
    expect(end.target.z).toBeCloseTo(last.target.z, 1);

    for (const u of [0, 0.25, 0.5, 0.75, 1]) {
      const s = flight!.sample(u);
      expect(Number.isFinite(s.position.x)).toBe(true);
      expect(Number.isFinite(s.position.y)).toBe(true);
      expect(Number.isFinite(s.position.z)).toBe(true);
      expect(Number.isFinite(s.target.x)).toBe(true);
      expect(Number.isFinite(s.target.y)).toBe(true);
      expect(Number.isFinite(s.target.z)).toBe(true);
      expect(Number.isFinite(s.yawDeg)).toBe(true);
      expect(Number.isFinite(s.pitchDeg)).toBe(true);
    }
  });

  it('builds brisk smooth fly-over splines for every listed building from the current pose', () => {
    const ids = new Set(BUILDING_FLYOVER_TARGETS.map((b) => b.id));
    for (const required of [
      'agora',
      'bouleuterion',
      'theatre',
      'mosaics-house',
      'demeter-kore',
      'mausoleum-fish-market',
      'baldachin-tomb',
      'harbour-east',
      'harbour-west',
    ]) {
      expect(ids.has(required), `Missing building fly-over target: ${required}`).toBe(true);
    }

    const from = { x: 40, y: 20, z: 10 };
    const fromLook = { yawDeg: 90, pitchDeg: -8 };
    for (const b of BUILDING_FLYOVER_TARGETS) {
      const path = buildBuildingFlyoverPath(from, b, fromLook);
      expect(path[0].label).toBe('Flyover Start');
      expect(path.length).toBeGreaterThanOrEqual(3);
      const flight = buildSmoothDroneFlight(path);
      expect(flight).not.toBeNull();
      expect(flight!.durationSec).toBeGreaterThanOrEqual(5.0);
      expect(flight!.durationSec).toBeLessThanOrEqual(11.5);
      const start = flight!.sample(0);
      const end = flight!.sample(1);
      expect(start.position.x).toBeCloseTo(from.x, 1);
      expect(start.yawDeg).toBeCloseTo(fromLook.yawDeg, 0);
      expect(end.position.x).toBeCloseTo(b.finish.x, 1);
      expect(end.position.z).toBeCloseTo(b.finish.z, 1);
      expect(end.target.x).toBeCloseTo(b.target.x, 1);
      expect(end.target.z).toBeCloseTo(b.target.z, 1);

      // Verify smooth ease-in and noticeably longer ease-out deceleration
      const distBetween = (uA: number, uB: number) => {
        const a = flight!.sample(uA).position;
        const c = flight!.sample(uB).position;
        return Math.hypot(c.x - a.x, c.y - a.y, c.z - a.z);
      };
      const cruiseStep = distBetween(0.35, 0.39);
      expect(distBetween(0, 0.04)).toBeLessThan(cruiseStep * 0.45);
      expect(distBetween(0.96, 1)).toBeLessThan(cruiseStep * 0.35);
      expect(distBetween(0.85, 0.90)).toBeLessThan(distBetween(0.35, 0.40) * 0.65);
    }
  });

  it('Cinematic Director reroutes user-recorded drone flights cleanly around walls and terrain', () => {
    const start = createDroneWaypoint({ x: -20, y: 6, z: 0 }, 90, 0, 2, 'start', 0);
    const finish = createDroneWaypoint({ x: 20, y: 6, z: 0 }, 90, 0, 2, 'finish', 1);
    const wall: BoxCollider = {
      id: 'test-tall-wall',
      kind: 'box',
      minX: -2,
      maxX: 2,
      minY: 0,
      maxY: 18,
      minZ: -8,
      maxZ: 8,
      blocksMovement: true,
      featureId: 'test',
    };
    const flatSurface = () => 2;
    const directed = buildDirectedCinematicFlight([start, finish], [wall], flatSurface);
    expect(directed).not.toBeNull();
    expect(directed!.durationSec).toBeGreaterThanOrEqual(3.5);

    for (let i = 0; i <= 100; i++) {
      const p = directed!.sample(i / 100).position;
      expect(p.y).toBeGreaterThanOrEqual(flatSurface() + 0.3);
      const inside =
        p.x > wall.minX - 1.2 &&
        p.x < wall.maxX + 1.2 &&
        p.y > wall.minY - 1.2 &&
        p.y < wall.maxY + 1.2 &&
        p.z > wall.minZ - 1.2 &&
        p.z < wall.maxZ + 1.2;
      expect(inside, `Directed flight clipped wall at u=${i / 100} (${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`).toBe(false);
    }

    // Ground-level recorded shots stay close to ground level without being forced 2 m up
    const lowA = createDroneWaypoint({ x: -12, y: 2.4, z: 400 }, 90, 8, 2, 'start', 0);
    const lowB = createDroneWaypoint({ x: 12, y: 2.4, z: 400 }, 90, 8, 2, 'finish', 1);
    const lowFlight = buildDirectedCinematicFlight([lowA, lowB], [], flatSurface)!;
    expect(lowFlight.sample(0).position.y).toBeLessThanOrEqual(2.6);
    expect(lowFlight.sample(0.5).position.y).toBeLessThanOrEqual(2.6);
  });

  it('supports clicking (jump), updating in-place, and deleting/relabeling recorded waypoints', () => {
    const store = useIasosStore.getState();
    try {
      store.clearDroneFlight();
      const s0 = createDroneWaypoint({ x: 0, y: 20, z: 0 }, 0, -10, 4, 'start', 0);
      const s1 = createDroneWaypoint({ x: 20, y: 25, z: -20 }, 45, -12, 4, 'waypoint', 1);
      const s2 = createDroneWaypoint({ x: 40, y: 30, z: -40 }, 90, -15, 4, 'waypoint', 2);
      const s3 = createDroneWaypoint({ x: 60, y: 35, z: -60 }, 120, -18, 4, 'finish', 3);

      store.commitDroneWaypoint(s0, 'start');
      store.commitDroneWaypoint(s1, 'waypoint');
      store.commitDroneWaypoint(s2, 'waypoint');
      store.commitDroneWaypoint(s3, 'finish');
      expect(useIasosStore.getState().droneWaypoints.map((w) => w.label)).toEqual([
        'Start',
        'WP 2',
        'WP 3',
        'Finish',
      ]);

      // Ground-level and aerial exact camera heights preserved (with or without explicit orbit target)
      const lowCap = createDroneWaypoint({ x: 10, y: 3.25, z: 20 }, 0, 18, 2.9, 'start', 0, { x: 10, y: 12, z: -8 });
      expect(lowCap.position.y).toBeCloseTo(3.25, 2);
      expect(lowCap.elevation).toBeCloseTo(3.25, 2);
      expect(lowCap.target).toEqual({ x: 10, y: 12, z: -8 });

      const highCap = createDroneWaypoint({ x: 10, y: 48.75, z: 20 }, 90, -25, 10, 'waypoint', 1);
      expect(highCap.position.y).toBeCloseTo(48.75, 2);
      expect(highCap.elevation).toBeCloseTo(48.75, 2);

      // Jump pauses active flight and emits jump request targeting exact waypoint
      useIasosStore.getState().jumpToDroneWaypoint(1);
      const afterJump = useIasosStore.getState();
      expect(afterJump.droneFlightStatus).toBe('paused');
      expect(afterJump.droneJumpRequest?.wp.position).toEqual(s1.position);

      // Update in-place preserves label & id
      const updatedPos = createDroneWaypoint({ x: 25, y: 28, z: -22 }, 50, -10, 4, 'waypoint', 1);
      useIasosStore.getState().commitDroneWaypoint(updatedPos, 'update', 1);
      const afterUpdate = useIasosStore.getState().droneWaypoints[1];
      expect(afterUpdate.label).toBe('WP 2');
      expect(afterUpdate.position).toEqual(updatedPos.position);

      // Delete middle waypoint relabels remaining entries cleanly
      useIasosStore.getState().deleteDroneWaypoint(1);
      expect(useIasosStore.getState().droneWaypoints.map((w) => w.label)).toEqual([
        'Start',
        'WP 2',
        'Finish',
      ]);
      expect(useIasosStore.getState().droneWaypoints[1].position).toEqual(s2.position);

      // Deleting down to 1 waypoint switches to recording status
      useIasosStore.getState().deleteDroneWaypoint(2);
      useIasosStore.getState().deleteDroneWaypoint(1);
      expect(useIasosStore.getState().droneWaypoints.length).toBe(1);
      expect(useIasosStore.getState().droneFlightStatus).toBe('recording');

      // Sequence counters remain strictly monotonic even after commit/clear resets request to null
      useIasosStore.getState().requestDroneCapture('start');
      const cap1 = useIasosStore.getState().droneCaptureRequest!.seq;
      useIasosStore.getState().commitDroneWaypoint(s0, 'start');
      expect(useIasosStore.getState().droneCaptureRequest).toBeNull();
      useIasosStore.getState().requestDroneCapture('waypoint');
      const cap2 = useIasosStore.getState().droneCaptureRequest!.seq;
      useIasosStore.getState().commitDroneWaypoint(s1, 'waypoint');
      useIasosStore.getState().requestDroneUpdate(0);
      const cap3 = useIasosStore.getState().droneCaptureRequest!.seq;
      expect(cap2).toBeGreaterThan(cap1);
      expect(cap3).toBeGreaterThan(cap2);

      useIasosStore.getState().jumpToDroneWaypoint(0);
      const jump1 = useIasosStore.getState().droneJumpRequest!.seq;
      useIasosStore.getState().clearDroneFlight();
      useIasosStore.getState().commitDroneWaypoint(s0, 'start');
      useIasosStore.getState().jumpToDroneWaypoint(0);
      const jump2 = useIasosStore.getState().droneJumpRequest!.seq;
      expect(jump2).toBeGreaterThan(jump1);
    } finally {
      useIasosStore.getState().clearDroneFlight();
    }
  });

  it('preserves exact Start/Finish heights near monuments/colliders and clears historianTourActive', () => {
    const lowStart = createDroneWaypoint({ x: -101, y: 3.4, z: -261 }, 270, 12, 2.8, 'start', 0);
    const lowFinish = createDroneWaypoint({ x: -94, y: 4.1, z: -261 }, 270, 8, 2.8, 'finish', 1);
    const blocker: BoxCollider = {
      id: 'test-mid-wall',
      kind: 'box',
      minX: -98.2,
      maxX: -96.8,
      minY: 0,
      maxY: 10,
      minZ: -268,
      maxZ: -254,
      blocksMovement: true,
      featureId: 'test',
    };
    const flatBalik = () => 2.8;
    const directed = buildDirectedCinematicFlight([lowStart, lowFinish], [blocker], flatBalik);
    expect(directed).not.toBeNull();
    const s0 = directed!.sample(0);
    const s1 = directed!.sample(1);
    expect(s0.position.x).toBeCloseTo(lowStart.position.x, 2);
    expect(s0.position.y).toBeCloseTo(lowStart.position.y, 2);
    expect(s0.position.z).toBeCloseTo(lowStart.position.z, 2);
    expect(s1.position.x).toBeCloseTo(lowFinish.position.x, 2);
    expect(s1.position.y).toBeCloseTo(lowFinish.position.y, 2);
    expect(s1.position.z).toBeCloseTo(lowFinish.position.z, 2);

    // Mid-flight still clears the blocking wall collider cleanly
    for (let u = 0.25; u <= 0.75; u += 0.05) {
      const p = directed!.sample(u).position;
      const inside =
        p.x > blocker.minX - 1.0 &&
        p.x < blocker.maxX + 1.0 &&
        p.y > blocker.minY - 1.0 &&
        p.y < blocker.maxY + 1.0 &&
        p.z > blocker.minZ - 1.0 &&
        p.z < blocker.maxZ + 1.0;
      expect(inside, `Mid-flight clipped wall at u=${u.toFixed(2)}`).toBe(false);
    }

    const store = useIasosStore.getState();
    try {
      store.clearDroneFlight();
      useIasosStore.setState({ historianTourActive: true });
      store.requestDroneCapture('start');
      expect(useIasosStore.getState().historianTourActive).toBe(false);
      store.commitDroneWaypoint(lowStart, 'start');

      const mid = createDroneWaypoint({ x: -101, y: 12.5, z: -261 }, 270, 0, 2.8, 'waypoint', 1);
      store.commitDroneWaypoint(mid, 'waypoint');

      // Finishing within < 0.25 m of last WP updates height/orientation instead of discarding
      useIasosStore.setState({ historianTourActive: true });
      const tweakedFinish = createDroneWaypoint({ x: -101, y: 12.65, z: -261 }, 260, -6, 2.8, 'finish', 2);
      store.commitDroneWaypoint(tweakedFinish, 'finish');
      const afterFinish = useIasosStore.getState();
      expect(afterFinish.historianTourActive).toBe(false);
      expect(afterFinish.droneWaypoints[afterFinish.droneWaypoints.length - 1].label).toBe('Finish');
      expect(afterFinish.droneWaypoints[afterFinish.droneWaypoints.length - 1].position.y).toBeCloseTo(12.65, 2);
      expect(afterFinish.droneWaypoints[afterFinish.droneWaypoints.length - 1].yawDeg).toBeCloseTo(260, 2);

      // Replay also clears historianTourActive
      useIasosStore.setState({ historianTourActive: true });
      store.replayDroneFlight();
      expect(useIasosStore.getState().historianTourActive).toBe(false);
    } finally {
      useIasosStore.getState().clearDroneFlight();
    }
  });

  it('follows every recorded waypoint religiously (x, y, z, height, yaw, pitch, target) with zero dip/overshoot', () => {
    const waypoints = [
      createDroneWaypoint({ x: -91, y: 3.5, z: -261 }, 270, 5, 2.8, 'start', 0),
      createDroneWaypoint({ x: -98, y: 3.5, z: -261 }, 255, 10, 2.8, 'waypoint', 1), // 7 m flat through Balik East Gate
      createDroneWaypoint({ x: -110, y: 5.2, z: -261 }, 270, 14, 2.8, 'waypoint', 2), // 12 m slight climb at steps
      createDroneWaypoint({ x: -55, y: 5.2, z: -255 }, 180, -4, 4.5, 'waypoint', 3), // 55 m flat run
      createDroneWaypoint({ x: -30, y: 28.0, z: -255 }, 135, -22, 4.5, 'finish', 4), // 25 m steep climb
    ];
    const flatSurface = () => 2.8;

    // 1. directCinematicDroneWaypoints preserves every recorded waypoint verbatim
    const directedList = directCinematicDroneWaypoints(waypoints, [], flatSurface);
    for (const wp of waypoints) {
      const exactMatch = directedList.find(
        (d) =>
          Math.hypot(d.position.x - wp.position.x, d.position.y - wp.position.y, d.position.z - wp.position.z) < 0.02 &&
          Math.hypot(d.target.x - wp.target.x, d.target.y - wp.target.y, d.target.z - wp.target.z) < 0.05
      );
      expect(exactMatch, `directCinematicDroneWaypoints dropped or altered ${wp.label}`).toBeDefined();
    }

    // 2. buildDirectedCinematicFlight passes through EVERY recorded waypoint (location, height, yaw, pitch)
    const flight = buildDirectedCinematicFlight(waypoints, [], flatSurface);
    expect(flight).not.toBeNull();
    const samples = [];
    for (let i = 0; i <= 600; i++) {
      samples.push(flight!.sample(i / 600));
    }

    const angleDiff = (a: number, b: number) => Math.abs((((a - b) % 360) + 540) % 360 - 180);
    for (const wp of waypoints) {
      let bestDist = Infinity;
      let bestSample = samples[0];
      for (const s of samples) {
        const d = Math.hypot(
          s.position.x - wp.position.x,
          s.position.y - wp.position.y,
          s.position.z - wp.position.z
        );
        if (d < bestDist) {
          bestDist = d;
          bestSample = s;
        }
      }
      expect(bestDist, `Position drifted at ${wp.label}`).toBeLessThanOrEqual(0.25);
      expect(Math.abs(bestSample.position.y - wp.position.y), `Height drifted at ${wp.label}`).toBeLessThanOrEqual(0.05);
      expect(angleDiff(bestSample.yawDeg, wp.yawDeg), `Yaw drifted at ${wp.label}`).toBeLessThanOrEqual(2.0);
      expect(Math.abs(bestSample.pitchDeg - wp.pitchDeg), `Pitch drifted at ${wp.label}`).toBeLessThanOrEqual(2.0);
    }

    // Exact check at every knot parameter uc = k / (n - 1) on the spline itself
    for (let k = 0; k < waypoints.length; k++) {
      const uc = k / (waypoints.length - 1);
      const wp = waypoints[k];
      const pt = flight!.positionCurve.getPoint(uc);
      const tgt = flight!.targetCurve.getPoint(uc);
      expect(pt.x).toBeCloseTo(wp.position.x, 2);
      expect(pt.y).toBeCloseTo(wp.position.y, 2);
      expect(pt.z).toBeCloseTo(wp.position.z, 2);
      expect(tgt.x).toBeCloseTo(wp.target.x, 2);
      expect(tgt.y).toBeCloseTo(wp.target.y, 2);
      expect(tgt.z).toBeCloseTo(wp.target.z, 2);
    }

    // 3. Zero vertical dip/overshoot across equal-height flat segment Start(y=3.5) -> WP 1(y=3.5)
    for (const s of samples) {
      if (s.position.x <= -91.05 && s.position.x >= -97.95 && Math.abs(s.position.z - -261) < 1.5) {
        expect(Math.abs(s.position.y - 3.5), `Flat segment dipped/rose to y=${s.position.y}`).toBeLessThanOrEqual(0.02);
      }
      // Never catapulted up to old Balik/Agora roof envelope (9.4 / 13.8 m) between x = -110..-91
      if (s.position.x <= -91 && s.position.x >= -110) {
        expect(s.position.y).toBeLessThanOrEqual(5.25);
      }
    }
  });

  it('reorders waypoints up/down, preserves custom labels, relabels generic WPs, and tracks active index', () => {
    const store = useIasosStore.getState();
    try {
      store.clearDroneFlight();
      const s0 = createDroneWaypoint({ x: 0, y: 20, z: 0 }, 0, -10, 4, 'start', 0);
      const s1 = { ...createDroneWaypoint({ x: 10, y: 22, z: -10 }, 20, -10, 4, 'waypoint', 1), label: 'Agora Gate' };
      const s2 = createDroneWaypoint({ x: 20, y: 24, z: -20 }, 40, -10, 4, 'waypoint', 2);
      const s3 = createDroneWaypoint({ x: 30, y: 26, z: -30 }, 60, -10, 4, 'finish', 3);

      store.commitDroneWaypoint(s0, 'start');
      store.commitDroneWaypoint(s1, 'waypoint');
      store.commitDroneWaypoint(s2, 'waypoint');
      store.commitDroneWaypoint(s3, 'finish');
      // active starts at 0, status is 'playing'

      // Moving active waypoint down (0 -> 2) pauses playback, clears historianTourActive, follows item
      useIasosStore.setState({ historianTourActive: true });
      useIasosStore.getState().reorderDroneWaypoint(0, 2);
      let st = useIasosStore.getState();
      expect(st.droneFlightStatus).toBe('paused');
      expect(st.historianTourActive).toBe(false);
      expect(st.activeDroneWaypointIndex).toBe(2);
      expect(st.droneFlightProgress).toBeCloseTo(2 / 3, 5);
      expect(st.droneWaypoints.map((w) => w.position.x)).toEqual([10, 20, 0, 30]);
      // Custom label preserved while generic labels relabel cleanly
      expect(st.droneWaypoints[0].label).toBe('Agora Gate');
      expect(st.droneWaypoints[1].label).toBe('WP 2');
      expect(st.droneWaypoints[2].label).toBe('WP 3');
      expect(st.droneWaypoints[3].label).toBe('Finish');
      expect(st.droneWaypoints.map((w) => w.id)).toEqual([1, 2, 3, 4]);

      // Moving a row from before active to at/after active (0 -> 2) shifts active left (2 -> 1)
      useIasosStore.getState().reorderDroneWaypoint(0, 2);
      st = useIasosStore.getState();
      expect(st.activeDroneWaypointIndex).toBe(1);
      expect(st.droneWaypoints.map((w) => w.position.x)).toEqual([20, 0, 10, 30]);

      // Moving a row from after active to at/before active (3 -> 0) shifts active right (1 -> 2)
      useIasosStore.getState().reorderDroneWaypoint(3, 0);
      st = useIasosStore.getState();
      expect(st.activeDroneWaypointIndex).toBe(2);
      expect(st.droneWaypoints.map((w) => w.position.x)).toEqual([30, 20, 0, 10]);

      // Moving active waypoint up (2 -> 0) follows item cleanly
      useIasosStore.getState().reorderDroneWaypoint(2, 0);
      st = useIasosStore.getState();
      expect(st.activeDroneWaypointIndex).toBe(0);
      expect(st.droneFlightProgress).toBe(0);
      expect(st.droneWaypoints.map((w) => w.position.x)).toEqual([0, 30, 20, 10]);

      // Bounds and no-op safety
      const snapshot = st.droneWaypoints;
      useIasosStore.getState().reorderDroneWaypoint(1, 1);
      useIasosStore.getState().reorderDroneWaypoint(-1, 2);
      useIasosStore.getState().reorderDroneWaypoint(0, 99);
      expect(useIasosStore.getState().droneWaypoints).toBe(snapshot);
    } finally {
      useIasosStore.getState().clearDroneFlight();
    }
  });

  it('supports 3D spline waypoint editing: move position/target, smooth interior nodes, and undo', () => {
    const store = useIasosStore.getState();
    try {
      store.clearDroneFlight();
      const s0 = createDroneWaypoint({ x: 0, y: 20, z: 0 }, 0, 0, 4, 'start', 0);
      const s1 = createDroneWaypoint({ x: 10, y: 40, z: -10 }, 0, 0, 4, 'waypoint', 1); // sharp vertical spike
      const s2 = createDroneWaypoint({ x: 20, y: 20, z: -20 }, 0, 0, 4, 'finish', 2);

      store.commitDroneWaypoint(s0, 'start');
      store.commitDroneWaypoint(s1, 'waypoint');
      store.commitDroneWaypoint(s2, 'finish');

      // 1. Move position shifts target by the same delta (preserving framing) and records undo
      const oldDx = s1.target.x - s1.position.x;
      const oldDy = s1.target.y - s1.position.y;
      const oldDz = s1.target.z - s1.position.z;
      useIasosStore.getState().moveDroneWaypointPosition(1, { x: 12, y: 42, z: -12 }, true);
      let wp1 = useIasosStore.getState().droneWaypoints[1];
      expect(wp1.position).toEqual({ x: 12, y: 42, z: -12 });
      expect(wp1.target.x - wp1.position.x).toBeCloseTo(oldDx, 1);
      expect(wp1.target.y - wp1.position.y).toBeCloseTo(oldDy, 1);
      expect(wp1.target.z - wp1.position.z).toBeCloseTo(oldDz, 1);
      expect(useIasosStore.getState().droneFlightStatus).toBe('paused');

      // 2. Move target recomputes yaw/pitch cleanly
      useIasosStore.getState().moveDroneWaypointTarget(1, { x: 32, y: 42, z: -12 }, true);
      wp1 = useIasosStore.getState().droneWaypoints[1];
      expect(wp1.yawDeg).toBeCloseTo(90, 0);
      expect(wp1.pitchDeg).toBeCloseTo(0, 0);

      // 3. Smooth pulls interior spike toward neighbor midpoint while pinning Start & Finish
      const beforeSmoothY = wp1.position.y;
      useIasosStore.getState().smoothDroneWaypoints(0.5, 1);
      const afterSmooth = useIasosStore.getState().droneWaypoints;
      expect(afterSmooth[0].position).toEqual(s0.position);
      expect(afterSmooth[2].position).toEqual(s2.position);
      expect(afterSmooth[1].position.y).toBeLessThan(beforeSmoothY - 5);
      expect(afterSmooth[1].position.y).toBeGreaterThan(20);

      // 4. Undo restores previous target/position snapshots in LIFO order
      useIasosStore.getState().undoDroneWaypoints();
      expect(useIasosStore.getState().droneWaypoints[1].position.y).toBeCloseTo(beforeSmoothY, 2);
      useIasosStore.getState().undoDroneWaypoints();
      expect(useIasosStore.getState().droneWaypoints[1].yawDeg).toBeCloseTo(0, 0);
      useIasosStore.getState().undoDroneWaypoints();
      expect(useIasosStore.getState().droneWaypoints[1].position).toEqual(s1.position);
      expect(useIasosStore.getState().droneWaypointUndoStack.length).toBe(0);
    } finally {
      useIasosStore.getState().clearDroneFlight();
    }
  });

  it('passes the 3D spline tube through the dead center of every waypoint knot', () => {
    const flight = buildSmoothDroneFlight(IASOS_GRAND_TOUR_FLIGHT);
    expect(flight).not.toBeNull();
    const radialSegments = 8;
    const subStepsPerSeg = 16;
    const tube = buildKnotExactTubeGeometry(flight!.positionCurve, 0.14, radialSegments, subStepsPerSeg);
    const pos = tube.attributes.position;

    for (let k = 0; k < IASOS_GRAND_TOUR_FLIGHT.length; k++) {
      const wp = IASOS_GRAND_TOUR_FLIGHT[k].position;
      const ringStart = k * subStepsPerSeg * radialSegments;
      let cx = 0;
      let cy = 0;
      let cz = 0;
      for (let j = 0; j < radialSegments; j++) {
        cx += pos.getX(ringStart + j);
        cy += pos.getY(ringStart + j);
        cz += pos.getZ(ringStart + j);
      }
      cx /= radialSegments;
      cy /= radialSegments;
      cz /= radialSegments;
      const dist = Math.hypot(cx - wp.x, cy - wp.y, cz - wp.z);
      expect(dist, `WP #${k + 1} off spline center by ${dist.toFixed(4)} m`).toBeLessThan(0.001);
    }
    tube.dispose();
  });

  it('migrates legacy 0-offset generic waypoint labels to 1-based numbering matching id', () => {
    const legacy = ['Start', 'WP 1', 'WP 2', 'WP 3', 'WP 4', 'WP 5'].map((label, idx) => ({
      ...createDroneWaypoint({ x: idx * 10, y: 20, z: 0 }, 0, 0, 4, idx === 0 ? 'start' : 'waypoint', idx),
      label,
    }));
    const migrated = relabelDroneWaypoints(legacy);
    expect(migrated.map((w) => w.label)).toEqual(['Start', 'WP 2', 'WP 3', 'WP 4', 'WP 5', 'WP 6']);
    expect(migrated[5].id).toBe(6);
    expect(migrated[5].label).toBe('WP 6');

    const withCustom = [
      ...legacy.slice(0, 2),
      { ...legacy[2], label: 'Hero Gate' },
      ...legacy.slice(3, 5),
    ];
    expect(relabelDroneWaypoints(withCustom).map((w) => w.label)).toEqual([
      'Start',
      'WP 2',
      'Hero Gate',
      'WP 4',
      'WP 5',
    ]);
  });
});
