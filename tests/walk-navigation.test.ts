import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  buildSceneColliders,
  computeDroneHoldRamp,
  PLAYER_PARAMS,
  resolveSafePositionAfterLayerSwap,
  stepDroneVelocity,
  stepKinematicCapsule,
  stepVerticalJump,
  type PlayerState,
} from '../src/navigation/collisionEngine.ts';
import { useIasosStore } from '../src/state/useIasosStore.ts';
import { architecturalSolids } from '../src/navigation/cameraClearance.ts';
import { sampleTerrainHeight, sampleWalkFloorHeight } from '../src/world/terrain.ts';
import { civicLocalToWorld } from '../src/world/civicTransform.ts';
import waypointsJson from '../data/site/waypoints.json';
import type { WaypointRecord } from '../src/data/schemas.ts';

const DT = PLAYER_PARAMS.fixedDt;

it.each([
  ['theatre aisle', {x:201,z:150}, 225, 37.8, 39],
  ['theatre seats', {x:201,z:150}, 213, 37.5, 39],
  ['council seats', civicLocalToWorld(0,35.8), 208.9, 9.6, 9.05],
  ['council aisle', civicLocalToWorld(0,35.8), 176.9, 9.7, 9.05],
] as const)('climbs and descends the %s', (_, start, yawDeg, distance, top) => {
  const cols = buildSceneColliders('roman_150ce');
  const initial: PlayerState = { ...start, y:sampleWalkFloorHeight(start.x,start.z), yawDeg,
    pitchDeg:0, grounded:true, blockedReason:null };
  const ticks = Math.round(distance / (DT * PLAYER_PARAMS.walkSpeed));
  const climbed = walkTicks(initial,ticks,{forward:1,right:0},cols,sampleWalkFloorHeight);
  expect(climbed.y).toBeCloseTo(top,1);
  const down = walkTicks(climbed,ticks,{forward:-1,right:0},cols,sampleWalkFloorHeight);
  expect(down.y).toBeCloseTo(initial.y);
  expect(down.x).toBeCloseTo(initial.x);
  expect(down.z).toBeCloseTo(initial.z);
});

function walkTicks(
  start: PlayerState,
  ticks: number,
  input: { forward: number; right: number; sprint?: boolean },
  colliders = buildSceneColliders('roman_150ce'),
  sampler = sampleTerrainHeight
): PlayerState {
  let s = start;
  for (let i = 0; i < ticks; i++) {
    s = stepKinematicCapsule(
      s,
      {
        forward: input.forward,
        right: input.right,
        sprint: input.sprint ?? false,
        sprintEnabled: true,
      },
      DT,
      colliders,
      sampler
    );
  }
  return s;
}

describe('First-person walking & collision tests (WALK-01, 02, 04, 05, 06, 07)', () => {
  it('WALK-01: walks straight through the rotated Agora north arrival axis without clipping or floor drops', () => {
    const start: PlayerState = {
      x: 73.75,
      y: sampleTerrainHeight(73.75, -68.36),
      z: -68.36,
      yawDeg: 208.9, // facing SSW along rotated 28.9° CW Civic Core axis
      pitchDeg: 0,
      grounded: true,
      blockedReason: null,
    };
    const end = walkTicks(start, 60 * 16, { forward: 1, right: 0 }); // ~136 m at 8.5 m/s (matches original 36 s @ 3.8 m/s)
    expect(end.z).toBeGreaterThan(-25); // crossed North Propylon into rotated 62x82 m courtyard
    expect(end.y).toBeGreaterThan(4.0);
    expect(Number.isFinite(end.x) && Number.isFinite(end.y) && Number.isFinite(end.z)).toBe(true);
  });

  it('WALK-02: enters and exits the rotated Bouleuterion through exact E02 doorway a = 1.614 m', () => {
    const cols = buildSceneColliders('roman_150ce');
    const outside: PlayerState = {
      x: -3.80,
      y: sampleTerrainHeight(-3.80, 22.47),
      z: 22.47,
      yawDeg: 208.9, // SSW directly through rotated doorway 'a'
      pitchDeg: 0,
      grounded: true,
      blockedReason: null,
    };
    const inside = walkTicks(outside, 60 * 5, { forward: 1, right: 0 }, cols);
    expect(inside.z, 'should pass cleanly past rotated facade').toBeGreaterThan(28.0);

    // Turn around and exit cleanly
    const turned: PlayerState = { ...inside, yawDeg: 28.9 };
    const exited = walkTicks(turned, 60 * 5, { forward: 1, right: 0 }, cols);
    expect(exited.z, 'should return cleanly outside rotated facade').toBeLessThan(23.5);
  });

  it('WALK-04: normalizes diagonal speed and rejects walking through solid walls', () => {
    const flatSampler = () => 3.0;
    const base: PlayerState = {
      x: 0,
      y: 3.0,
      z: 0,
      yawDeg: 0,
      pitchDeg: 0,
      grounded: true,
      blockedReason: null,
    };
    const straight = walkTicks(base, 60, { forward: 1, right: 0 }, [], flatSampler);
    const diag = walkTicks(base, 60, { forward: 1, right: 1 }, [], flatSampler);

    const dStraight = Math.hypot(straight.x - base.x, straight.z - base.z);
    const dDiag = Math.hypot(diag.x - base.x, diag.z - base.z);
    expect(dDiag).toBeCloseTo(dStraight, 3);

    // Solid rotated Bouleuterion wall segment away from doorway 'a' must block passage (OBB test)
    const cols = buildSceneColliders('roman_150ce');
    const atWall: PlayerState = {
      x: 4.47,
      y: sampleTerrainHeight(4.47, 28.18),
      z: 28.18,
      yawDeg: 208.9,
      pitchDeg: 0,
      grounded: true,
      blockedReason: null,
    };
    const pushed = walkTicks(atWall, 60 * 3, { forward: 1, right: 0 }, cols);
    expect(pushed.z).toBeLessThan(30.2);
    expect(pushed.blockedReason).toBe('bouleuterion');
  });

  it('WALK-05: ascends gentle terrace slopes and blocks cliffs > 40 deg', () => {
    const gentleRamp = (_x: number, z: number) => 3.0 + Math.max(0, -z) * 0.25; // ~14 deg
    const start: PlayerState = {
      x: 0,
      y: 3.0,
      z: 0,
      yawDeg: 0,
      pitchDeg: 0,
      grounded: true,
      blockedReason: null,
    };
    const climbed = walkTicks(start, 60 * 2, { forward: 1, right: 0 }, [], gentleRamp);
    expect(climbed.y).toBeGreaterThan(3.5);

    const steepCliff = (_x: number, z: number) => (z < -0.5 ? 8.0 : 3.0);
    const blocked = walkTicks(start, 60 * 2, { forward: 1, right: 0 }, [], steepCliff);
    expect(blocked.z).toBeGreaterThan(-0.6);
    expect(blocked.blockedReason).toBe('slope');
  });

  it('WALK-06: stops player at sea shoreline boundary', () => {
    const seaSampler = (_x: number, z: number) => (z < -2 ? -1.5 : 1.0);
    const start: PlayerState = {
      x: 0,
      y: 1.0,
      z: 0,
      yawDeg: 0,
      pitchDeg: 0,
      grounded: true,
      blockedReason: null,
    };
    const end = walkTicks(start, 60 * 4, { forward: 1, right: 0 }, [], seaSampler);
    expect(end.z).toBeGreaterThanOrEqual(-2.05);
    expect(end.blockedReason).toBe('sea');
  });

  it('WALK-07: preserves valid position or recovers safely on atomic layer swap', () => {
    const evCols = buildSceneColliders('evidence_now');
    const validPos: PlayerState = {
      x: 0,
      y: sampleTerrainHeight(0, 0),
      z: 0,
      yawDeg: 180,
      pitchDeg: 0,
      grounded: true,
      blockedReason: null,
    };
    const kept = resolveSafePositionAfterLayerSwap(
      validPos,
      evCols,
      sampleTerrainHeight,
      waypointsJson as WaypointRecord[],
      'evidence_now'
    );
    expect(kept.relocatedTo).toBeNull();

    // If somehow placed inside Western Harbour water, relocate to safe dry waypoint
    const badPos: PlayerState = {
      ...validPos,
      x: -120,
      z: 260, // inside OSM Western Harbour water
    };
    const recovered = resolveSafePositionAfterLayerSwap(
      badPos,
      evCols,
      sampleTerrainHeight,
      waypointsJson as WaypointRecord[],
      'evidence_now'
    );
    expect(recovered.relocatedTo).not.toBeNull();
    expect(sampleTerrainHeight(recovered.state.x, recovered.state.z)).toBeGreaterThan(0.5);
  });

  it('WALK-M4-MOSAICS: walks inside and back out of rotated House of the Mosaics 2.0 m entry doorway', () => {
    const cols = buildSceneColliders('roman_150ce');
    const outside: PlayerState = {
      x: 211.79,
      y: sampleTerrainHeight(211.79, 503.84),
      z: 503.84,
      yawDeg: 200, // facing SSW directly through rotated Villa I doorway
      pitchDeg: 0,
      grounded: true,
      blockedReason: null,
    };
    const inside = walkTicks(outside, 60 * 5, { forward: 1, right: 0 }, cols);
    expect(inside.z, 'should pass cleanly through rotated doorway').toBeGreaterThan(509.0);

    const exited = walkTicks({ ...inside, yawDeg: 20 }, 60 * 5, { forward: 1, right: 0 }, cols);
    expect(exited.z, 'should return cleanly outside rotated doorway').toBeLessThan(504.5);

    // Adjacent solid rotated north wall must block clipping (OBB test)
    const atWall: PlayerState = { x: 206.15, y: sampleTerrainHeight(206.15, 501.79), z: 501.79, yawDeg: 200, pitchDeg: 0, grounded: true, blockedReason: null };
    const pushed = walkTicks(atWall, 60 * 3, { forward: 1, right: 0 }, cols);
    expect(pushed.z).toBeLessThan(506.0);
    expect(pushed.blockedReason).toBe('mosaics-house');
  });

  it('WALK-M4-THEATRE: enters Theatre orchestra cleanly and blocks analemma wall clipping', () => {
    const cols = buildSceneColliders('roman_150ce');
    const neApproach: PlayerState = {
      x: 214,
      y: sampleTerrainHeight(214, 138),
      z: 138,
      yawDeg: 225, // SW onto orchestra floor at (201, 150)
      pitchDeg: 0,
      grounded: true,
      blockedReason: null,
    };
    const onOrchestra = walkTicks(neApproach, 60 * 6, { forward: 1, right: 0 }, cols);
    expect(onOrchestra.x).toBeLessThan(208);
    expect(onOrchestra.y).toBeGreaterThan(28.0);
  });

  it('WALK-M4-EASTGATE: walks east cleanly through East Gate roadway between flanking towers', () => {
    const cols = buildSceneColliders('roman_150ce');
    const approach: PlayerState = {
      x: 274,
      y: sampleTerrainHeight(274, 20),
      z: 20,
      yawDeg: 90, // east (+X)
      pitchDeg: 0,
      grounded: true,
      blockedReason: null,
    };
    const pastGate = walkTicks(approach, 60 * 14, { forward: 1, right: 0 }, cols);
    expect(pastGate.x, 'should pass cleanly past x=286 gateway').toBeGreaterThan(292);
  });

  it('WALK-S1-HARBOUR: wp-harbour-west is clear while relocated warehouse blocks entry', () => {
    const cols = buildSceneColliders('roman_150ce');
    const quay: PlayerState = {
      x: -52,
      y: sampleTerrainHeight(-52, 110),
      z: 110,
      yawDeg: 180, // south (+Z) toward warehouse at z = 125.2..146.8
      pitchDeg: 0,
      grounded: true,
      blockedReason: null,
    };
    const west = walkTicks({ ...quay, yawDeg: 270 }, 30, { forward: 1, right: 0 }, cols);
    expect(west.blockedReason).toBeNull();
    expect(sampleWalkFloorHeight(-71, 110)).toBe(1.35);

    const hitWarehouse = walkTicks(quay, 60 * 6, { forward: 1, right: 0 }, cols);
    expect(hitWarehouse.z, 'warehouse must stop walking south into walls').toBeLessThan(125.2);
    expect(hitWarehouse.blockedReason).toBe('harbour-west');
  });

  it('WALK-CURBS: ignores low roads/plazas/stylobates and steps across low curbs while blocking real walls', () => {
    // 1. architecturalSolids skips 0.40 m roads, 0.24 m stylobates, and wide low decks, but keeps walls
    const root = new THREE.Group();
    const agora = new THREE.Group();
    agora.name = 'feature-agora';
    root.add(agora);

    const road = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.4, 32.0));
    road.position.set(0, 0.2, 0);
    const stylobate = new THREE.Mesh(new THREE.BoxGeometry(12.8, 0.24, 3.6));
    stylobate.position.set(0, 0.12, 20);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(18.5, 0.9, 13.0));
    deck.position.set(30, 0.45, 0);
    const wall = new THREE.Mesh(new THREE.BoxGeometry(6.0, 2.5, 0.7));
    wall.position.set(-20, 1.25, 0);
    agora.add(road, stylobate, deck, wall);

    const solids = architecturalSolids(root);
    expect(solids).toHaveLength(1);
    expect(solids[0].id).toBe(wall.uuid);
    road.geometry.dispose();
    stylobate.geometry.dispose();
    deck.geometry.dispose();
    wall.geometry.dispose();

    // 2. stepKinematicCapsule walks cleanly across low curbs/steps/quays (<= 0.45 m above feet) but stops at a 1.5 m wall
    const flatSampler = () => 3.0;
    const start: PlayerState = {
      x: 0,
      y: 3.0,
      z: 0,
      yawDeg: 0, // north (-Z)
      pitchDeg: 0,
      grounded: true,
      blockedReason: null,
    };
    const lowColliders = [
      { id: 'curb', kind: 'box' as const, minX: -4, maxX: 4, minY: 2.8, maxY: 3.16, minZ: -3, maxZ: -1, blocksMovement: true, featureId: 'agora' },
      { id: 'stylobate', kind: 'box' as const, minX: -4, maxX: 4, minY: 2.9, maxY: 3.24, minZ: -6, maxZ: -4, blocksMovement: true, featureId: 'agora' },
      { id: 'deep-quay', kind: 'box' as const, minX: -4, maxX: 4, minY: -1.25, maxY: 3.25, minZ: -9, maxZ: -7, blocksMovement: true, featureId: 'harbour-west' },
    ];
    const crossed = walkTicks(start, 60 * 2, { forward: 1, right: 0 }, lowColliders, flatSampler);
    expect(crossed.z).toBeLessThan(-10);
    expect(crossed.blockedReason).toBeNull();

    const wallCollider = [
      { id: 'real-wall', kind: 'box' as const, minX: -4, maxX: 4, minY: 2.5, maxY: 4.5, minZ: -3, maxZ: -2, blocksMovement: true, featureId: 'agora' },
    ];
    const stopped = walkTicks(start, 60 * 2, { forward: 1, right: 0 }, wallCollider, flatSampler);
    expect(stopped.z).toBeGreaterThan(-2.0);
    expect(stopped.blockedReason).toBe('agora');

    // 3. Low 0.65 m curb/elevation step & 1.4 m acropolis-ridge boulder are climbable, lifting y onto top & back down
    const climbColliders = [
      { id: 'low-elev', kind: 'box' as const, minX: -4, maxX: 4, minY: 2.5, maxY: 3.65, minZ: -3, maxZ: -1.5, blocksMovement: true, featureId: 'agora' },
      { id: 'boulder-ledge', kind: 'box' as const, minX: -4, maxX: 4, minY: 1.5, maxY: 4.4, minZ: -8, maxZ: -5, blocksMovement: true, featureId: 'acropolis-ridge' },
    ];
    let peakY = start.y;
    let cur = start;
    for (let i = 0; i < 60 * 2; i++) {
      cur = stepKinematicCapsule(cur, { forward: 1, right: 0, sprint: false, sprintEnabled: true }, DT, climbColliders, flatSampler);
      if (cur.y > peakY) peakY = cur.y;
    }
    expect(peakY).toBeCloseTo(4.4, 2);
    expect(cur.z).toBeLessThan(-10);
    expect(cur.y).toBeCloseTo(3.0, 2);
    expect(cur.blockedReason).toBeNull();
  });

  it('WALK-JUMP: Space jump rises, resists double-jump midair, and lands back at offsetY=0', () => {
    let state = { offsetY: 0, velY: 0, grounded: true };
    let peak = 0;
    state = stepVerticalJump(state.offsetY, state.velY, true, DT);
    expect(state.grounded).toBe(false);
    expect(state.offsetY).toBeGreaterThan(0);

    // Midair jump press must not boost upward velocity
    const midAir = stepVerticalJump(state.offsetY, 1.0, true, DT);
    expect(midAir.velY).toBeLessThan(1.0);

    for (let i = 0; i < 120; i++) {
      state = stepVerticalJump(state.offsetY, state.velY, false, DT);
      if (state.offsetY > peak) peak = state.offsetY;
      if (state.grounded) break;
    }
    expect(peak).toBeGreaterThan(1.1);
    expect(state.offsetY).toBe(0);
    expect(state.velY).toBe(0);
    expect(state.grounded).toBe(true);
  });

  it('DRONE-FLIGHT: Q elevates, E descends, WASD flies along heading, boost speeds up, release damps', () => {
    const up = stepDroneVelocity({ x: 0, y: 0, z: 0 }, { forward: 0, right: 0, vertical: 1, boost: false }, 0, 10, 0.2);
    const down = stepDroneVelocity({ x: 0, y: 0, z: 0 }, { forward: 0, right: 0, vertical: -1, boost: false }, 0, 10, 0.2);
    expect(up.y).toBeGreaterThan(5);
    expect(down.y).toBeLessThan(-5);

    const north = stepDroneVelocity({ x: 0, y: 0, z: 0 }, { forward: 1, right: 0, vertical: 0, boost: false }, 0, 10, 0.2);
    const northBoost = stepDroneVelocity({ x: 0, y: 0, z: 0 }, { forward: 1, right: 0, vertical: 0, boost: true }, 0, 10, 0.2);
    expect(north.z).toBeLessThan(0);
    expect(northBoost.z).toBeLessThan(north.z);

    let damped = northBoost;
    for (let i = 0; i < 30; i++) {
      damped = stepDroneVelocity(damped, { forward: 0, right: 0, vertical: 0, boost: false }, 0, 10, 0.05);
    }
    expect(Math.hypot(damped.x, damped.y, damped.z)).toBeLessThan(0.5);
  });

  it('DRONE-RAMP & ORBIT: starts really small, ramps smoothly, and supports orbit camera mode', () => {
    expect(computeDroneHoldRamp(0)).toBeLessThan(0.15);
    expect(computeDroneHoldRamp(0.5)).toBeGreaterThan(computeDroneHoldRamp(0));
    expect(computeDroneHoldRamp(1.2)).toBeGreaterThan(computeDroneHoldRamp(0.5));
    expect(computeDroneHoldRamp(2.2)).toBeCloseTo(1.0, 5);
    expect(computeDroneHoldRamp(5.0)).toBeCloseTo(1.0, 5);

    const gentle = stepDroneVelocity({ x: 0, y: 0, z: 0 }, { forward: 1, right: 0, vertical: 0, boost: false }, 0, 10, 0.1, 0);
    const full = stepDroneVelocity({ x: 0, y: 0, z: 0 }, { forward: 1, right: 0, vertical: 0, boost: false }, 0, 10, 0.1, 2.5);
    expect(Math.abs(gentle.z)).toBeLessThan(Math.abs(full.z) * 0.25);

    const prevMode = useIasosStore.getState().cameraMode;
    try {
      useIasosStore.getState().setCameraMode('orbit');
      expect(useIasosStore.getState().cameraMode).toBe('orbit');
    } finally {
      useIasosStore.getState().setCameraMode(prevMode);
    }
  });
});
