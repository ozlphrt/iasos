import { describe, expect, it } from 'vitest';
import {
  distance3D,
  forwardVectorFromHeadingDeg,
  headingDegFromVector,
  localToProjected,
  projectedToLocal,
} from '../src/world/coordinates.ts';
import {
  buildDistantTerrainGeometry,
  sampleTerrainHeight,
  SEA_LEVEL_Y,
  TERRAIN_MAX_X,
  TERRAIN_MAX_Z,
  TERRAIN_MIN_X,
  TERRAIN_MIN_Z,
  THEATRE_ORCHESTRA_Y,
} from '../src/world/terrain.ts';
import { THEATRE_ARCH_CONSTANTS } from '../src/world/theatreArchitecture.ts';
import {
  BOULEUTERION_METRICS,
  getBouleuterionMeasurementEndpoints,
} from '../src/world/bouleuterionGeometry.ts';
import { AGORA_METRICS, getAgoraColliders, NORTH_STOA_METRICS } from '../src/world/agoraGeometry.ts';
import {
  AGORA_BRAZIER_WORLD_POSITIONS,
  AGORA_ENTABLATURE_INWARD_EXT,
} from '../src/world/AgoraComplex.tsx';
import { OCCLUDER_GROUP_NAMES } from '../src/world/SceneLighting.tsx';
import { computeSeamlessBathymetry } from '../src/world/AegeanSea.tsx';
import {
  CIVIC_PIVOT_X,
  CIVIC_PIVOT_Z,
  CIVIC_ROT_Y,
  civicLocalToWorld,
} from '../src/world/civicTransform.ts';
import { boxToObbCollider } from '../src/navigation/collisionEngine.ts';
import { VILLA_I_METRICS } from '../src/world/MosaicsHouseComplex.tsx';
import { THEATRE_SURVEY_METRICS } from '../src/world/TheatreComplex.tsx';
import { FORTIFICATION_METRICS, HARBOUR_MOLE_METRICS } from '../src/world/FortificationsAndHarbours.tsx';
import {
  BUILDABLE_ZONES,
  EXCLUSION_ZONES,
  PENINSULA_WALL_SEGMENTS,
  getSeededGroundClutter,
  getSeededHousePlacements,
  getSeededTreePlacements,
  minDistanceToCityWalls,
  minDistanceToRoutes,
  overlapsRect,
  signedDistanceToMonuments,
} from '../src/world/cityBlockouts.ts';
import { getUncopiedSettingsMarks, useIasosStore } from '../src/state/useIasosStore.ts';
import waypointsJson from '../data/site/waypoints.json';
import spatialRefJson from '../data/site/spatial-reference.json';
import type { SpatialReference } from '../src/data/schemas.ts';

describe('Spatial, terrain, E02 anchor & procedural zoning checks (GEO-01, 03, 04, 05)', () => {
  it('GEO-01: preserves +X east, +Y up, -Z north metric frame and round-trip transforms', () => {
    const north = forwardVectorFromHeadingDeg(0);
    const east = forwardVectorFromHeadingDeg(90);
    const south = forwardVectorFromHeadingDeg(180);
    expect(north.x).toBeCloseTo(0, 6);
    expect(north.z).toBeCloseTo(-1, 6);
    expect(east.x).toBeCloseTo(1, 6);
    expect(east.z).toBeCloseTo(0, 6);
    expect(south.x).toBeCloseTo(0, 6);
    expect(south.z).toBeCloseTo(1, 6);

    expect(headingDegFromVector(1, 0)).toBeCloseTo(90, 5);
    expect(headingDegFromVector(0, -1)).toBeCloseTo(0, 5);
    expect(headingDegFromVector(0, 1)).toBeCloseTo(180, 5);

    // Real EPSG:32635 calibrated_fallback ref (OSM Agora origin 37.279420N, 27.584050E) round-trips within 1e-5 m
    const ref = spatialRefJson as SpatialReference;
    const orig = { easting: 551788.76, northing: 4126001.91, elevation: 6.62 };
    const local = projectedToLocal(orig, ref)!;
    expect(local.x).toBeCloseTo(12.82, 2);
    expect(local.z).toBeCloseTo(28.0, 2);
    expect(local.y).toBeCloseTo(3.15, 2);

    const back = localToProjected(local, ref)!;
    expect(back.easting).toBeCloseTo(orig.easting, 5);
    expect(back.northing).toBeCloseTo(orig.northing, 5);
    expect(back.elevation).toBeCloseTo(orig.elevation, 5);

    // Explicitly returns null if origin fields are missing
    expect(
      projectedToLocal(orig, {
        ...ref,
        originEasting: null,
        originNorthing: null,
        originElevation: null,
      })
    ).toBeNull();
  });

  it('GEO-03: keeps all approved walking waypoints safely above sea level & harbour basins submerged', () => {
    for (const wp of waypointsJson) {
      const y = sampleTerrainHeight(wp.position.x, wp.position.z);
      expect(y, `${wp.id} must be dry above sea`).toBeGreaterThan(SEA_LEVEL_Y + 0.5);
    }
    // Real OSM-masked Western & Eastern Harbour basins are submerged
    expect(sampleTerrainHeight(-120, 260)).toBeLessThan(SEA_LEVEL_Y);
    expect(sampleTerrainHeight(460, 120)).toBeLessThan(SEA_LEVEL_Y);
    // Real GLO-30 Acropolis summit (53.86 m) rises sharply above Agora civic saddle (4.5 m)
    expect(sampleTerrainHeight(148, 284)).toBeGreaterThan(sampleTerrainHeight(0, 0) + 45);
  });

  it('GEO-04: matches E02 Bouleuterion measured endpoints k, a, c, e, j within 0.001 m', () => {
    const pairs = getBouleuterionMeasurementEndpoints();
    const expectedMap: Record<string, number> = {
      k: 25.644,
      a: 1.614,
      c: 1.516,
      e: 2.798,
      j: 11.051,
    };

    for (const p of pairs) {
      const actual = distance3D(p.start, p.end);
      expect(actual, `span ${p.marker}`).toBeCloseTo(expectedMap[p.marker], 3);
      expect(Math.abs(actual - p.expectedMeters)).toBeLessThan(0.001);
    }

    // Laser vs. photogrammetry delta on k is 0.018 m per E02 Table 1
    expect(
      Math.abs(BOULEUTERION_METRICS.facadeWidthKLaser - BOULEUTERION_METRICS.facadeWidthK)
    ).toBeCloseTo(0.018, 3);
  });

  it('GEO-05: deterministic seeded terrace houses never overlap monuments, paths, or water', () => {
    const runA = getSeededHousePlacements(1500);
    const runB = getSeededHousePlacements(1500);
    const runAlt = getSeededHousePlacements(9999);

    expect(runA.length).toBeGreaterThan(5);
    // Supplement 4 (E32 p. 235): verify both distinct neighbourhood generators are active
    expect(runA.some((h) => h.generatorKind === 'east_contour_terrace')).toBe(true);
    expect(runA.some((h) => h.generatorKind === 'south_orthogonal')).toBe(true);
    // Same seed gives identical output
    expect(runA).toEqual(runB);
    // Different seed changes layout
    expect(runA).not.toEqual(runAlt);

    for (const h of [...runA, ...runAlt]) {
      const minX = h.x - h.sizeX / 2;
      const maxX = h.x + h.sizeX / 2;
      const minZ = h.z - h.sizeZ / 2;
      const maxZ = h.z + h.sizeZ / 2;

      const zone = BUILDABLE_ZONES.find((z) => z.id === h.zoneId)!;
      expect(minX).toBeGreaterThanOrEqual(zone.minX);
      expect(maxX).toBeLessThanOrEqual(zone.maxX);
      expect(minZ).toBeGreaterThanOrEqual(zone.minZ);
      expect(maxZ).toBeLessThanOrEqual(zone.maxZ);

      // Zero overlap with any exclusion zone
      for (const ex of EXCLUSION_ZONES) {
        expect(
          overlapsRect(minX, maxX, minZ, maxZ, ex),
          `house ${h.id} overlaps ${ex.id}`
        ).toBe(false);
      }

      // Strictly dry ground above sea
      expect(sampleTerrainHeight(h.x, h.z)).toBeGreaterThan(SEA_LEVEL_Y + 2.0);

      // Strict city-wall clearance (no house ever cuts fortifications)
      expect(
        minDistanceToCityWalls(h.x, h.z),
        `house ${h.id} too close to city wall`
      ).toBeGreaterThanOrEqual(Math.hypot(h.sizeX / 2, h.sizeZ / 2) + 4.0);
    }

    // Verify zero pairwise overlap between placed houses
    for (let i = 0; i < runA.length; i++) {
      const a = runA[i];
      const rA = Math.hypot(a.sizeX / 2, a.sizeZ / 2);
      for (let j = i + 1; j < runA.length; j++) {
        const b = runA[j];
        const rB = Math.hypot(b.sizeX / 2, b.sizeZ / 2);
        expect(
          Math.hypot(a.x - b.x, a.z - b.z),
          `houses ${a.id} and ${b.id} overlap`
        ).toBeGreaterThanOrEqual(rA + rB + 1.0);
      }
    }

    // Anti-grid: strong orientation diversity (doubled-angle circular dispersion 1 - R > 0.25)
    const circularDispersion = (list: typeof runA) => {
      let cx = 0;
      let sy = 0;
      for (const h of list) {
        cx += Math.cos(2 * h.rotationY);
        sy += Math.sin(2 * h.rotationY);
      }
      const r = Math.hypot(cx / list.length, sy / list.length);
      return 1 - r;
    };
    expect(circularDispersion(runA)).toBeGreaterThan(0.25);
    const southQuarter = runA.filter((h) => h.zoneId === 'zone-south-quarter');
    expect(southQuarter.length).toBeGreaterThan(5);
    expect(circularDispersion(southQuarter)).toBeGreaterThan(0.25);

    // Anti-grid: non-uniform nearest-neighbor distances (organic clusters + open yards)
    const nnDists = runA.map((a, i) => {
      let best = Infinity;
      for (let j = 0; j < runA.length; j++) {
        if (i === j) continue;
        const d = Math.hypot(a.x - runA[j].x, a.z - runA[j].z);
        if (d < best) best = d;
      }
      return best;
    });
    expect(Math.max(...nnDists) - Math.min(...nnDists)).toBeGreaterThan(4.0);

    // Verify seeded trees keep clearance from city walls and all placed houses
    const trees = getSeededTreePlacements(2026);
    expect(trees.length).toBeGreaterThan(100);
    for (const t of trees) {
      expect(minDistanceToCityWalls(t.x, t.z)).toBeGreaterThanOrEqual(4.5);
      for (const h of runA) {
        const inside =
          Math.abs(t.x - h.x) < h.sizeX / 2 + 1.8 &&
          Math.abs(t.z - h.z) < h.sizeZ / 2 + 1.8;
        expect(inside, `tree overlaps house ${h.id}`).toBe(false);
      }
    }
  });

  it('GEO-10: rockDensity independently controls boulders, monument falloff keeps sparse edges, and uncopied marks track edits', () => {
    const noRocks = getSeededGroundClutter({ seed: 1500, rockDensity: 0 });
    expect(noRocks.filter((c) => c.kind === 'boulder').length).toBe(0);
    expect(noRocks.filter((c) => c.kind === 'scrub').length).toBeGreaterThan(200);

    const lowRocks = getSeededGroundClutter({ seed: 1500, rockDensity: 0.5 }).filter((c) => c.kind === 'boulder').length;
    const highRocks = getSeededGroundClutter({ seed: 1500, rockDensity: 2.5 }).filter((c) => c.kind === 'boulder').length;
    expect(highRocks).toBeGreaterThan(lowRocks);

    // Monument proximity falloff: strictly clear inside, some sparse cover just outside
    expect(signedDistanceToMonuments(40, -10)).toBeLessThan(0);
    const northCauseway = civicLocalToWorld(18, -98);
    expect(signedDistanceToMonuments(northCauseway.x, northCauseway.z)).toBeLessThan(0);
    const defaultClutter = getSeededGroundClutter({ seed: 1500, vegetationDensity: 1.0, rockDensity: 1.0 });
    const defaultTrees = getSeededTreePlacements({ seed: 1500, vegetationDensity: 1.0, rockDensity: 1.0 });
    for (const c of defaultClutter) {
      expect(signedDistanceToMonuments(c.x, c.z)).toBeGreaterThan(0);
      expect(minDistanceToRoutes(c.x, c.z)).toBeGreaterThan(0.5);
    }
    for (const t of defaultTrees) {
      expect(signedDistanceToMonuments(t.x, t.z)).toBeGreaterThan(0);
      expect(minDistanceToRoutes(t.x, t.z)).toBeGreaterThan(0.5);
    }
    const nearMonumentClutter = defaultClutter.filter((c) => {
      const d = signedDistanceToMonuments(c.x, c.z);
      return d >= 1.5 && d <= 20;
    });
    expect(nearMonumentClutter.length).toBeGreaterThan(0);

    // Uncopied settings marks
    const prevState = useIasosStore.getState();
    const prevRules = prevState.proceduralRules;
    const prevGi = prevState.giIntensity;
    const prevCopied = prevState.lastCopiedSettingsJson;
    try {
      expect(getUncopiedSettingsMarks(useIasosStore.getState()).any).toBe(false);
      useIasosStore.getState().updateProceduralRules({ rockDensity: 2.0 });
      let marks = getUncopiedSettingsMarks(useIasosStore.getState());
      expect(marks.any).toBe(true);
      expect(marks.vegetation).toBe(true);
      expect(marks.sun).toBe(false);

      useIasosStore.getState().setGiIntensity(2.2);
      marks = getUncopiedSettingsMarks(useIasosStore.getState());
      expect(marks.sun).toBe(true);

      useIasosStore.getState().markSettingsCopied();
      marks = getUncopiedSettingsMarks(useIasosStore.getState());
      expect(marks.any).toBe(false);
      expect(marks.vegetation).toBe(false);
      expect(marks.sun).toBe(false);
    } finally {
      useIasosStore.setState({
        proceduralRules: prevRules,
        giIntensity: prevGi,
        lastCopiedSettingsJson: prevCopied,
      });
    }
  });

  it('GEO-06: enforces published measured dimensions from IASOS_MEASURED_GEOMETRY.md (AG, TH, NK, HB)', () => {
    // Roman Agora (Berti 2015, E19) + Spanu 2013 Fig. 1 (E30)
    expect(AGORA_METRICS.courtWidthEW).toBe(62); // E30 inner court E-W
    expect(AGORA_METRICS.courtLengthNS).toBe(82); // E30 inner court N-S
    expect(AGORA_METRICS.outerWidthEW).toBe(87); // E30 outer walled E-W
    expect(AGORA_METRICS.outerLengthNS).toBe(107); // E30 outer walled N-S
    expect(AGORA_METRICS.northStoaDepth).toBe(13.5); // E30 double-aisled N stoa
    expect(AGORA_METRICS.southStoaDepth).toBe(13.5); // E30 double-aisled S stoa
    expect(AGORA_METRICS.colHeight).toBeCloseTo(4.14, 3); // AG-01
    expect(AGORA_METRICS.eastElevationTop).toBeCloseTo(6.17, 3); // AG-02
    expect(AGORA_METRICS.westStoaDepth).toBeCloseTo(7.25, 3); // AG-03
    expect(AGORA_METRICS.eastStoaDepth).toBeCloseTo(7.40, 3); // AG-04
    expect(AGORA_METRICS.westMarbleDadoH).toBeCloseTo(1.30, 3); // AG-08

    // Villa I / House of the Mosaics (Baldıran 2026 Fig. 4, E27)
    expect(VILLA_I_METRICS.room2W).toBeCloseTo(5.20, 2);
    expect(VILLA_I_METRICS.room2D).toBeCloseTo(7.41, 2);
    expect(VILLA_I_METRICS.room3W).toBeCloseTo(3.93, 2);
    expect(VILLA_I_METRICS.room3D).toBeCloseTo(7.47, 2);
    expect(VILLA_I_METRICS.room4W).toBeCloseTo(3.63, 2);
    expect(VILLA_I_METRICS.room4D).toBeCloseTo(7.31, 2);
    expect(VILLA_I_METRICS.room5W).toBeCloseTo(5.29, 2);
    expect(VILLA_I_METRICS.room5D).toBeCloseTo(9.00, 2);

    // Central Agora Naiskos (Masturzo 1995, E24)
    expect(AGORA_METRICS.naiskosExtW).toBeCloseTo(2.454, 3); // NK-01
    expect(AGORA_METRICS.naiskosExtD).toBeCloseTo(2.144, 3); // NK-01
    expect(AGORA_METRICS.naiskosOrthostatH).toBeCloseTo(3.130, 3); // NK-04

    // Theatre 2010 CAD module values (Berti/Masturzo/Vittori 2015, E22)
    expect(THEATRE_SURVEY_METRICS.caveaMaxWidth).toBeCloseTo(65.375, 3); // TH-01
    expect(THEATRE_SURVEY_METRICS.centrelineDepth).toBeCloseTo(39.225, 3); // TH-02
    expect(THEATRE_SURVEY_METRICS.rearEntranceWidth).toBeCloseTo(5.230, 3); // TH-03
    expect(THEATRE_SURVEY_METRICS.orchestraDiameter).toBeCloseTo(8.154, 3); // TH-04
    expect(THEATRE_SURVEY_METRICS.skeneDoorwayWidth).toBeCloseTo(1.208, 3); // TH-10

    // Theatre carved-into-hillside verification:
    //   forward mapping from local (lx, lz) to world (wx, wz) for rotation={[0, -Math.PI * 0.25, 0]}
    const theatreToWorld = (r: number, thetaRad: number) => {
      const lx = r * Math.sin(thetaRad);
      const lz = r * Math.cos(thetaRad) * 1.2;
      return [201 + (lx - lz) * Math.SQRT1_2, 150 + (lx + lz) * Math.SQRT1_2] as const;
    };
    const seatSurfaceY = (r: number) => {
      if (r <= 19.2) return THEATRE_ORCHESTRA_Y + 0.48 + ((r - 9.05) / 0.78) * 0.42;
      if (r <= 21.5) return THEATRE_ORCHESTRA_Y + 5.94;
      if (r <= 31.25) return THEATRE_ORCHESTRA_Y + 6.96 + ((r - 21.65) / 0.80) * 0.42;
      return THEATRE_ORCHESTRA_Y + 12.0;
    };
    // 1. Zero terrain poke-through across interior bowl
    for (const r of [15, 22, 29]) {
      for (const deg of [-45, 0, 45]) {
        const [wx, wz] = theatreToWorld(r, (deg * Math.PI) / 180);
        expect(
          sampleTerrainHeight(wx, wz),
          `theatre interior poke-through at r=${r} theta=${deg}deg`
        ).toBeLessThan(seatSurfaceY(r) - 0.15);
      }
    }
    // 2. Curved outer peribolos is embedded in the Acropolis hillside (not a 12 m freestanding drum)
    const rimTopY = THEATRE_ORCHESTRA_Y + THEATRE_ARCH_CONSTANTS.peribolosTopY;
    for (const deg of [-60, 0, 60]) {
      const [wx, wz] = theatreToWorld(34.5, (deg * Math.PI) / 180);
      const hOut = sampleTerrainHeight(wx, wz);
      expect(
        hOut,
        `theatre outer hill too low at theta=${deg}deg`
      ).toBeGreaterThanOrEqual(THEATRE_ORCHESTRA_Y + 11.45);
      expect(
        hOut,
        `theatre outer hill buries parapet at theta=${deg}deg`
      ).toBeLessThanOrEqual(rimTopY);
    }
    // 3. Rear TH-03 entrance approach stays cleanly graded & walkable
    {
      const [wx, wz] = theatreToWorld(34.0, 0);
      expect(sampleTerrainHeight(wx, wz)).toBeLessThanOrEqual(THEATRE_ORCHESTRA_Y + 12.25);
    }

    // Western Harbour dual moles (Baldıran & Görgülü 2023, E11 Figs. 7 & 9, OSM way 361079721)
    expect(HARBOUR_MOLE_METRICS.moleZ).toBeCloseTo(580, 0);
    expect(HARBOUR_MOLE_METRICS.eastMoleStartX - HARBOUR_MOLE_METRICS.eastMoleTipX).toBe(55); // HB-05
    const westLen = Math.hypot(
      HARBOUR_MOLE_METRICS.westMoleTipX - HARBOUR_MOLE_METRICS.westMoleStartX,
      HARBOUR_MOLE_METRICS.westMoleTipZ - HARBOUR_MOLE_METRICS.westMoleStartZ
    );
    expect(westLen).toBeCloseTo(115, 0); // HB-09
    expect(HARBOUR_MOLE_METRICS.westMoleStartZ).toBeLessThan(HARBOUR_MOLE_METRICS.westMoleTipZ); // NW → SE
    expect(HARBOUR_MOLE_METRICS.eastMoleTipX - HARBOUR_MOLE_METRICS.westMoleTipX).toBe(54); // HB-04
    // Verify Three.js Y-rotation maps westMole local endpoints exactly to (-137, 558) -> (-24, 580)
    const dxW = HARBOUR_MOLE_METRICS.westMoleTipX - HARBOUR_MOLE_METRICS.westMoleStartX;
    const dzW = HARBOUR_MOLE_METRICS.westMoleTipZ - HARBOUR_MOLE_METRICS.westMoleStartZ;
    const westAngleY = -Math.atan2(dzW, dxW);
    const westMidX = (HARBOUR_MOLE_METRICS.westMoleStartX + HARBOUR_MOLE_METRICS.westMoleTipX) * 0.5;
    const westMidZ = (HARBOUR_MOLE_METRICS.westMoleStartZ + HARBOUR_MOLE_METRICS.westMoleTipZ) * 0.5;
    const halfLen = westLen * 0.5;
    const tipX = westMidX + halfLen * Math.cos(westAngleY);
    const tipZ = westMidZ - halfLen * Math.sin(westAngleY);
    expect(tipX).toBeCloseTo(HARBOUR_MOLE_METRICS.westMoleTipX, 5);
    expect(tipZ).toBeCloseTo(HARBOUR_MOLE_METRICS.westMoleTipZ, 5);

    // Supplement 4: North Stoa (E34), Fortifications (E35), and Baldoni 2014 Tripartite Building (E36)
    expect(NORTH_STOA_METRICS.outerBlockL).toBeCloseTo(1.15, 2); // NST-02
    expect(NORTH_STOA_METRICS.interBlockL).toBeCloseTo(1.48, 2); // NST-03
    expect(NORTH_STOA_METRICS.centralBaseX).toBeCloseTo(1.30, 2); // NST-04
    expect(FORTIFICATION_METRICS.curtainThickness).toBeCloseTo(2.0, 2); // WAL-01
    expect(FORTIFICATION_METRICS.eastGateOpeningW).toBeCloseTo(2.23, 2); // WAL-02
    expect(FORTIFICATION_METRICS.t02BaseH + FORTIFICATION_METRICS.t02UpperSurvivingH).toBeCloseTo(5.0, 2); // WAL-04
    expect(FORTIFICATION_METRICS.t03OuterSize).toBeCloseTo(7.0, 2); // WAL-05
    expect(FORTIFICATION_METRICS.isthmusCourtSize).toBeCloseTo(22.0, 2); // WAL-08
    expect(AGORA_METRICS.tripartiteW).toBeCloseTo(13.75, 2); // Baldoni 2014 derived
    expect(AGORA_METRICS.tripartiteD).toBeCloseTo(23.77, 2); // Baldoni 2014 derived
  });

  it('GEO-07: rotated Agora braziers sit cleanly outside rotated OBB back walls and Naiskos cella (>= 0.5 m clearance)', () => {
    const walls = getAgoraColliders('roman_150ce')
      .filter((c) => c.kind === 'box' && (c.id.startsWith('agora-wall-') || c.id === 'agora-naiskos-cella'))
      .map((c) => (c.kind === 'box' ? boxToObbCollider(c, CIVIC_PIVOT_X, CIVIC_PIVOT_Z, CIVIC_ROT_Y) : c));
    expect(AGORA_BRAZIER_WORLD_POSITIONS.length).toBeGreaterThanOrEqual(6);
    const cos = Math.cos(CIVIC_ROT_Y);
    const sin = Math.sin(CIVIC_ROT_Y);
    for (const [bx, , bz] of AGORA_BRAZIER_WORLD_POSITIONS) {
      for (const w of walls) {
        if (w.kind !== 'obb') continue;
        const dxW = bx - w.cx;
        const dzW = bz - w.cz;
        const lx = dxW * cos - dzW * sin;
        const lz = dxW * sin + dzW * cos;
        const dx = Math.max(-w.halfX - lx, 0, lx - w.halfX);
        const dz = Math.max(-w.halfZ - lz, 0, lz - w.halfZ);
        const dist = Math.hypot(dx, dz);
        expect(dist, `brazier (${bx.toFixed(1)},${bz.toFixed(1)}) too close to ${w.id}`).toBeGreaterThanOrEqual(0.5);
      }
    }
  });

  it('GEO-08: distant terrain mesh never pokes through the entire near peninsula grid (N/E/S/W & both harbours)', () => {
    const geo = buildDistantTerrainGeometry();
    const pos = geo.attributes.position as {
      count: number;
      getX: (i: number) => number;
      getY: (i: number) => number;
      getZ: (i: number) => number;
    };
    const idx = geo.index!;
    for (let i = 0; i < idx.count; i += 3) {
      const pts = [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)].map((k) => [
        pos.getX(k),
        pos.getY(k),
        pos.getZ(k),
      ]);
      for (let u = 0; u <= 4; u++) {
        for (let v = 0; v <= 4 - u; v++) {
          const w = 4 - u - v;
          const x = (pts[0][0] * u + pts[1][0] * v + pts[2][0] * w) / 4;
          const y = (pts[0][1] * u + pts[1][1] * v + pts[2][1] * w) / 4;
          const z = (pts[0][2] * u + pts[1][2] * v + pts[2][2] * w) / 4;
          if (
            x >= TERRAIN_MIN_X + 2 &&
            x <= TERRAIN_MAX_X - 2 &&
            z >= TERRAIN_MIN_Z + 2 &&
            z <= TERRAIN_MAX_Z - 2
          ) {
            expect(
              y,
              `distant triangle at (${x.toFixed(1)},${z.toFixed(1)}) pokes above near terrain`
            ).toBeLessThan(sampleTerrainHeight(x, z) - 0.02);
          }
          if (x >= -220 && x <= -40 && z >= 40 && z <= 480) {
            expect(
              y,
              `distant triangle intrudes into Western Harbour at (${x.toFixed(1)},${z.toFixed(1)})`
            ).toBeLessThan(-1.0);
          }
        }
      }
    }
    // Border-aligned stitch: every vertex on all 4 edges matches sampleTerrainHeight with upward normals
    const normAttr = geo.attributes.normal as { getY: (i: number) => number };
    const sides = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const onMinX = Math.abs(x - TERRAIN_MIN_X) < 1e-3 && z >= TERRAIN_MIN_Z - 1e-3 && z <= TERRAIN_MAX_Z + 1e-3;
      const onMaxX = Math.abs(x - TERRAIN_MAX_X) < 1e-3 && z >= TERRAIN_MIN_Z - 1e-3 && z <= TERRAIN_MAX_Z + 1e-3;
      const onMinZ = Math.abs(z - TERRAIN_MIN_Z) < 1e-3 && x >= TERRAIN_MIN_X - 1e-3 && x <= TERRAIN_MAX_X + 1e-3;
      const onMaxZ = Math.abs(z - TERRAIN_MAX_Z) < 1e-3 && x >= TERRAIN_MIN_X - 1e-3 && x <= TERRAIN_MAX_X + 1e-3;
      if (onMinX || onMaxX || onMinZ || onMaxZ) {
        if (onMinX) sides.minX++;
        if (onMaxX) sides.maxX++;
        if (onMinZ) sides.minZ++;
        if (onMaxZ) sides.maxZ++;
        expect(Math.abs(y - sampleTerrainHeight(x, z))).toBeLessThan(0.05);
        expect(normAttr.getY(i)).toBeGreaterThan(0);
      }
    }
    expect(sides.minX).toBeGreaterThan(10);
    expect(sides.maxX).toBeGreaterThan(10);
    expect(sides.minZ).toBeGreaterThan(10);
    expect(sides.maxZ).toBeGreaterThan(10);
    // Keep fortification circuit organic — no long >80 m straight walls
    for (const seg of PENINSULA_WALL_SEGMENTS) {
      expect(Math.hypot(seg.x2 - seg.x1, seg.z2 - seg.z1), `wall ${seg.id} too straight`).toBeLessThanOrEqual(80);
    }
    geo.dispose();
  });

  it('GEO-09: Agora entablatures cover every 0.88 m abacus and sun occluder list includes houses & walls', () => {
    // Every outer Agora column sits on court boundary with abacus half-width 0.44 m
    expect(AGORA_ENTABLATURE_INWARD_EXT).toBeGreaterThanOrEqual(0.44);
    expect(OCCLUDER_GROUP_NAMES).toContain('feature-housing-terraces');
    expect(OCCLUDER_GROUP_NAMES).toContain('fortifications-and-harbours');
    expect(OCCLUDER_GROUP_NAMES).toContain('terrain-distant-glo30');
    expect(OCCLUDER_GROUP_NAMES).not.toContain('feature-fortifications');
  });

  it('GEO-11: seamless EDT bathymetry eliminates near/distant seabed discontinuity while preserving land', () => {
    const cols = 40;
    const rows = 40;
    const step = 4.0;
    const raw = new Float32Array(cols * rows);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (c < 5) raw[r * cols + c] = 2.0; // land strip on left
        else if (r < 20) raw[r * cols + c] = -7.5; // deep near-DEM water
        else raw[r * cols + c] = -1.2; // shallow distant-DEM water
      }
    }
    const smooth = computeSeamlessBathymetry(raw, cols, rows, step, step);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const val = smooth[r * cols + c];
        if (c < 5) {
          expect(val).toBeCloseTo(2.0, 5);
        } else {
          expect(val).toBeLessThan(0);
        }
      }
    }
    // Check former 6.3 m jump across r = 19 -> r = 20 is now completely continuous (< 0.5 m)
    for (let c = 5; c < cols; c++) {
      const diff = Math.abs(smooth[19 * cols + c] - smooth[20 * cols + c]);
      expect(diff, `seam jump at col=${c}`).toBeLessThan(0.5);
    }
    // Verify depth generally deepens away from shore along a middle row
    expect(Math.abs(smooth[10 * cols + 35])).toBeGreaterThan(Math.abs(smooth[10 * cols + 8]) + 2.0);
  });
});
