import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  SourceManifestSchema,
  SpatialReferenceSchema,
  FeatureRecordSchema,
  WaypointRecordSchema,
  AssetRecordSchema,
  DecisionRecordSchema,
  validateDatasetBundle,
  isFeatureVisibleInLayer,
  isComponentVisible,
  type DatasetBundle,
} from '../src/data/schemas.ts';

function loadBundle(): DatasetBundle {
  const read = (p: string) => JSON.parse(fs.readFileSync(path.resolve(process.cwd(), p), 'utf-8'));
  return {
    manifest: SourceManifestSchema.parse(read('research/sources/manifest.json')),
    spatialRef: SpatialReferenceSchema.parse(read('data/site/spatial-reference.json')),
    features: FeatureRecordSchema.array().parse(read('data/features/catalog.json')),
    waypoints: WaypointRecordSchema.array().parse(read('data/site/waypoints.json')),
    assets: AssetRecordSchema.array().parse(read('data/assets/manifest.json')),
    decisions: DecisionRecordSchema.array().parse(read('data/paradata/decisions.json')),
  };
}

describe('Dataset integrity & provenance gates (DATA-01..07, SEC-01)', () => {
  it('passes full dataset validation with zero errors', () => {
    const bundle = loadBundle();
    const errors = validateDatasetBundle(bundle).filter((i) => i.severity === 'error');
    expect(errors).toEqual([]);
  });

  it('DATA-01: rejects measured confidence A without source URL and page/figure', () => {
    const bundle = loadBundle();
    const brokenManifest = {
      ...bundle.manifest,
      sources: bundle.manifest.sources.map((s) =>
        s.id === 'E02' ? { ...s, pageOrFigure: '   ' } : s
      ),
    };
    const errors = validateDatasetBundle({ ...bundle, manifest: brokenManifest });
    expect(errors.some((e) => e.rule === 'DATA-01' && e.severity === 'error')).toBe(true);
  });

  it('DATA-02: calibrated_fallback spatial ref records real EPSG:32635 origin and 30 m native resolution', () => {
    const bundle = loadBundle();
    expect(bundle.spatialRef.status).toBe('calibrated_fallback');
    expect(bundle.spatialRef.projectedCrs).toContain('EPSG:32635');
    expect(bundle.spatialRef.originEasting).toBeCloseTo(551775.94, 2);
    expect(bundle.spatialRef.originNorthing).toBeCloseTo(4126029.91, 2);
    expect(bundle.spatialRef.originElevation).toBeCloseTo(3.47, 2);
    expect(bundle.spatialRef.sourceResolutionMeters).toBe(30);
    // Horizontal RMSE remains explicit null until independent survey checkpoints exist
    expect(bundle.spatialRef.horizontalRmseMeters).toBeNull();
  });

  it('DATA-03: excludes post-150 CE features from roman_150ce layer', () => {
    const bundle = loadBundle();
    const late = bundle.features.find((f) => f.id === 'phase-late')!;
    const baldachin = bundle.features.find((f) => f.id === 'baldachin-tomb')!;
    expect(isFeatureVisibleInLayer(late, 'roman_150ce')).toBe(false);
    expect(isFeatureVisibleInLayer(late, 'evidence_now')).toBe(true);
    expect(isFeatureVisibleInLayer(baldachin, 'roman_150ce')).toBe(false);

    // Bouleuterion conjectural roof (D) hidden in strict mode & evidence_now mode
    const boul = bundle.features.find((f) => f.id === 'bouleuterion')!;
    const roof = boul.components.find((c) => c.id === 'bouleuterion-roof')!;
    expect(isComponentVisible(roof, 'roman_150ce', 'off')).toBe(true);
    expect(isComponentVisible(roof, 'roman_150ce', 'strict')).toBe(false);
    expect(isComponentVisible(roof, 'evidence_now', 'off')).toBe(false);
  });

  it('DATA-04: rejects duplicate feature IDs', () => {
    const bundle = loadBundle();
    const duped = [...bundle.features, bundle.features[0]];
    const errors = validateDatasetBundle({ ...bundle, features: duped });
    expect(errors.some((e) => e.rule === 'DATA-04')).toBe(true);
  });

  it('DATA-05: enforces neutral debated label and alternatives for south-agora', () => {
    const bundle = loadBundle();
    const sa = bundle.features.find((f) => f.id === 'south-agora')!;
    expect(sa.label.toLowerCase()).toContain('debated');
    expect(sa.alternatives.length).toBeGreaterThanOrEqual(2);

    const bad = bundle.features.map((f) =>
      f.id === 'south-agora' ? { ...f, label: 'Confirmed Temple of Artemis Astias' } : f
    );
    const errors = validateDatasetBundle({ ...bundle, features: bad });
    expect(errors.some((e) => e.rule === 'DATA-05')).toBe(true);
  });

  it('DATA-06: flags broadly 2nd-century features as conditionalInclusion=true', () => {
    const bundle = loadBundle();
    const mosaics = bundle.features.find((f) => f.id === 'mosaics-house')!;
    const mausoleum = bundle.features.find((f) => f.id === 'mausoleum-fish-market')!;
    expect(mosaics.conditionalInclusion).toBe(true);
    expect(mausoleum.conditionalInclusion).toBe(true);
    expect(mausoleum.type).toBe('funerary');
  });

  it('DATA-07 & SEC-01: rejects raw/PDF paths in runtime asset manifest and keeps public/ clean', () => {
    const bundle = loadBundle();
    const badAssets = [
      ...bundle.assets,
      {
        ...bundle.assets[0],
        id: 'leaked-pdf',
        uri: 'research/sources/raw/E02_Pehlivan_2022_Iasos_Bouleuterion.pdf',
      },
    ];
    const errors = validateDatasetBundle({ ...bundle, assets: badAssets });
    expect(errors.some((e) => e.rule === 'DATA-07')).toBe(true);

    // Ensure no raw PDFs exist in public/
    const pubDir = path.resolve(process.cwd(), 'public');
    if (fs.existsSync(pubDir)) {
      const files = fs.readdirSync(pubDir, { recursive: true }) as string[];
      expect(files.some((f) => f.toLowerCase().endsWith('.pdf'))).toBe(false);
    }

    // Ensure .gitignore ignores raw sources & authoring assets
    const gitignore = fs.readFileSync(path.resolve(process.cwd(), '.gitignore'), 'utf-8');
    expect(gitignore).toContain('research/sources/raw/');
    expect(gitignore).toContain('assets/authoring/');
  });

  it('G4-COVERAGE: all 21 catalog features have valid phases, E01–E43 registered, and 7 routes exist', () => {
    const bundle = loadBundle();
    expect(bundle.features.length).toBe(21);
    expect(bundle.manifest.sources.length).toBe(43);
    for (const id of ['E27', 'E28', 'E29', 'E30', 'E32', 'E33', 'E34', 'E35', 'E36', 'E37', 'E38', 'E39', 'E40', 'E41', 'E42', 'E43']) {
      expect(bundle.manifest.sources.some((s) => s.id === id), `missing ${id}`).toBe(true);
    }
    const tripartite = bundle.features.find((f) => f.id === 'tripartite-building')!;
    expect(isFeatureVisibleInLayer(tripartite, 'roman_150ce')).toBe(false);
    expect(isFeatureVisibleInLayer(tripartite, 'evidence_now')).toBe(true);
    const routes = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'data/site/routes.json'), 'utf-8')
    ) as Array<{ id: string; routeType: string; points: Array<{ x: number; z: number }> }>;
    expect(routes.length).toBe(7);
    for (const r of routes) {
      expect(['evidenced', 'interpretive']).toContain(r.routeType);
      expect(r.points.length).toBeGreaterThanOrEqual(2);
    }
    // Zero post-150 CE features visible in roman_150ce
    for (const f of bundle.features) {
      if (!f.phaseInterval.includes150CE) {
        expect(isFeatureVisibleInLayer(f, 'roman_150ce')).toBe(false);
      }
    }
  });
});
