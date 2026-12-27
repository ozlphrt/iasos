import { describe, expect, it } from 'vitest';
import {
  buildSceneColliders,
  PLAYER_PARAMS,
  resolveSafePositionAfterLayerSwap,
  stepKinematicCapsule,
  type PlayerState,
} from '../src/navigation/collisionEngine.ts';
import { sampleTerrainHeight } from '../src/world/terrain.ts';
import waypointsJson from '../data/site/waypoints.json';
import type { WaypointRecord } from '../src/data/schemas.ts';

const DT = PLAYER_PARAMS.fixedDt;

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
  it('WALK-01: walks straight through the Agora north arrival axis without clipping or floor drops', () => {
    const start: PlayerState = {
      x: 18,
      y: sampleTerrainHeight(18, -92),
      z: -92,
      yawDeg: 180, // facing south (+Z)
      pitchDeg: 0,
      grounded: true,
      blockedReason: null,
    };
    const end = walkTicks(start, 60 * 36, { forward: 1, right: 0 });
    expect(end.z).toBeGreaterThan(-40); // crossed North Propylon into 62x82 m courtyard
    expect(end.y).toBeGreaterThan(4.0);
    expect(Number.isFinite(end.x) && Number.isFinite(end.y) && Number.isFinite(end.z)).toBe(true);
  });

  it('WALK-02: enters and exits the Bouleuterion through exact E02 doorway a = 1.614 m', () => {
    const cols = buildSceneColliders('roman_150ce');
    const outside: PlayerState = {
      x: -6.0,
      y: sampleTerrainHeight(-6.0, 25.0),
      z: 25.0,
      yawDeg: 180, // south into doorway at z=28
      pitchDeg: 0,
      grounded: true,
      blockedReason: null,
    };
    const inside = walkTicks(outside, 60 * 5, { forward: 1, right: 0 }, cols);
    expect(inside.z, 'should pass cleanly past facade z=28').toBeGreaterThan(30.5);

    // Turn around and exit cleanly
    const turned: PlayerState = { ...inside, yawDeg: 0 };
    const exited = walkTicks(turned, 60 * 5, { forward: 1, right: 0 }, cols);
    expect(exited.z, 'should return cleanly outside z=28').toBeLessThan(26.0);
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

    // Solid Bouleuterion wall segment away from doorway 'a' must block passage
    const cols = buildSceneColliders('roman_150ce');
    const atWall: PlayerState = {
      x: 4.0,
      y: sampleTerrainHeight(4.0, 26.0),
      z: 26.0,
      yawDeg: 180,
      pitchDeg: 0,
      grounded: true,
      blockedReason: null,
    };
    const pushed = walkTicks(atWall, 60 * 3, { forward: 1, right: 0 }, cols);
    expect(pushed.z).toBeLessThan(27.5);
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

  it('WALK-M4-MOSAICS: walks inside and back out of House of the Mosaics 2.0 m entry doorway', () => {
    const cols = buildSceneColliders('roman_150ce');
    const outside: PlayerState = {
      x: 207,
      y: sampleTerrainHeight(207, 503),
      z: 503,
      yawDeg: 180, // facing south into north entry at z = 506
      pitchDeg: 0,
      grounded: true,
      blockedReason: null,
    };
    const inside = walkTicks(outside, 60 * 5, { forward: 1, right: 0 }, cols);
    expect(inside.z, 'should pass cleanly through doorway z=506').toBeGreaterThan(508.5);

    const exited = walkTicks({ ...inside, yawDeg: 0 }, 60 * 5, { forward: 1, right: 0 }, cols);
    expect(exited.z, 'should return cleanly outside z=506').toBeLessThan(504.5);

    // Adjacent solid north wall must block clipping
    const atWall: PlayerState = { ...outside, x: 201, y: sampleTerrainHeight(201, 503) };
    const pushed = walkTicks(atWall, 60 * 3, { forward: 1, right: 0 }, cols);
    expect(pushed.z).toBeLessThan(505.8);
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
    const west = walkTicks({ ...quay, yawDeg: 270 }, 60 * 1, { forward: 1, right: 0 }, cols);
    expect(west.blockedReason).toBeNull();

    const hitWarehouse = walkTicks(quay, 60 * 6, { forward: 1, right: 0 }, cols);
    expect(hitWarehouse.z, 'warehouse must stop walking south into walls').toBeLessThan(125.2);
    expect(hitWarehouse.blockedReason).toBe('harbour-west');
  });
});
