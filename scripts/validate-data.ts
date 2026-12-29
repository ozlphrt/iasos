import fs from 'node:fs';
import path from 'node:path';
import {
  SourceManifestSchema,
  SpatialReferenceSchema,
  FeatureRecordSchema,
  WaypointRecordSchema,
  AssetRecordSchema,
  DecisionRecordSchema,
  validateDatasetBundle,
} from '../src/data/schemas.ts';

function readJson(relPath: string): unknown {
  const full = path.resolve(process.cwd(), relPath);
  return JSON.parse(fs.readFileSync(full, 'utf-8'));
}

const manifest = SourceManifestSchema.parse(readJson('research/sources/manifest.json'));
const spatialRef = SpatialReferenceSchema.parse(readJson('data/site/spatial-reference.json'));
const features = readJson('data/features/catalog.json');
const parsedFeatures = FeatureRecordSchema.array().parse(features);
const waypoints = WaypointRecordSchema.array().parse(readJson('data/site/waypoints.json'));
const assets = AssetRecordSchema.array().parse(readJson('data/assets/manifest.json'));
const decisions = DecisionRecordSchema.array().parse(readJson('data/paradata/decisions.json'));

const issues = validateDatasetBundle({
  manifest,
  spatialRef,
  features: parsedFeatures,
  waypoints,
  assets,
  decisions,
});

const errors = issues.filter((i) => i.severity === 'error');
const warnings = issues.filter((i) => i.severity === 'warning');

console.log(
  `Validated: ${manifest.sources.length} sources, ${parsedFeatures.length} features, ${waypoints.length} waypoints, ${assets.length} assets, ${decisions.length} decisions.`
);

for (const w of warnings) {
  console.warn(`[WARN ${w.rule}] ${w.message}`);
}

if (errors.length > 0) {
  for (const e of errors) {
    console.error(`[ERROR ${e.rule}] ${e.message}`);
  }
  process.exit(1);
}

console.log('Dataset validation PASSED (0 errors).');
