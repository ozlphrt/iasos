import { z } from 'zod';

export const ConfidenceSchema = z.enum(['A', 'B', 'C', 'D']).nullable();
export type Confidence = z.infer<typeof ConfidenceSchema>;

export const CONFIDENCE_META: Record<
  'A' | 'B' | 'C' | 'D' | 'null',
  {
    code: string;
    label: string;
    shortLabel: string;
    color: string;
    pattern: string;
    description: string;
  }
> = {
  A: {
    code: 'A',
    label: 'Measured',
    shortLabel: 'Measured (A)',
    color: '#2563eb',
    pattern: 'solid',
    description: 'Directly measured or observed data tied to a specific source and frame.',
  },
  B: {
    code: 'B',
    label: 'Supported reconstruction',
    shortLabel: 'Supported (B)',
    color: '#0d9488',
    pattern: 'stripe-light',
    description: 'Well-supported interpretation based on site-specific archaeology and phase.',
  },
  C: {
    code: 'C',
    label: 'Plausible comparison',
    shortLabel: 'Plausible (C)',
    color: '#d97706',
    pattern: 'stripe-diagonal',
    description: 'Plausible reconstruction informed by comparable Carian/Roman examples.',
  },
  D: {
    code: 'D',
    label: 'Hypothetical/unknown',
    shortLabel: 'Hypothetical (D)',
    color: '#9333ea',
    pattern: 'crosshatch',
    description: 'Schematic or conjectural hypothesis; hidden in Strict Evidence mode.',
  },
  null: {
    code: '?',
    label: 'Unresolved',
    shortLabel: 'Unresolved',
    color: '#64748b',
    pattern: 'dotted',
    description: 'No source evidence available yet; explicitly left unresolved.',
  },
};

export function getConfidenceMeta(c: Confidence) {
  return CONFIDENCE_META[c ?? 'null'];
}

export const LayerVisibilitySchema = z.enum(['roman_150ce', 'evidence_now', 'both']);
export type LayerVisibility = z.infer<typeof LayerVisibilitySchema>;

export const SourceRecordSchema = z.object({
  id: z.string().regex(/^E\d{2}$/),
  title: z.string().min(3),
  authorsOrInstitution: z.string().min(2),
  year: z.number().int().nullable(),
  urlOrRef: z.string().min(1),
  secondaryUrls: z.array(z.string()).default([]),
  pageOrFigure: z.string().min(1),
  dateAccessed: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  rightsCredit: z.string().min(1),
  redistributableInPublicBuild: z.boolean(),
  accessStatus: z.enum([
    'acquired_private',
    'unreachable_dns',
    'restricted_403',
    'not_acquired',
    'timeout',
    'local_spec',
  ]),
  localRawPath: z.string().nullable(),
  byteSize: z.number().int().nonnegative().nullable(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/).nullable(),
  notes: z.string().default(''),
});
export type SourceRecord = z.infer<typeof SourceRecordSchema>;

export const SourceManifestSchema = z.object({
  manifestVersion: z.string(),
  projectId: z.string(),
  lastVerifiedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  notice: z.string(),
  sources: z.array(SourceRecordSchema).min(1),
});
export type SourceManifest = z.infer<typeof SourceManifestSchema>;

export const SpatialReferenceSchema = z.object({
  version: z.string(),
  status: z.enum(['provisional_prototype', 'calibrated_fallback', 'survey_aligned']),
  datum: z.string().nullable(),
  projectedCrs: z.string(),
  unit: z.literal('metre'),
  originName: z.string(),
  originEasting: z.number().nullable(),
  originNorthing: z.number().nullable(),
  originElevation: z.number().nullable(),
  verticalDatum: z.string().nullable(),
  orientationConvention: z.string(),
  sourceResolutionMeters: z.number().positive().nullable(),
  horizontalRmseMeters: z.number().nonnegative().nullable(),
  uncertaintyNote: z.string(),
  sourceBounds: z
    .object({
      minX: z.number(),
      maxX: z.number(),
      minZ: z.number(),
      maxZ: z.number(),
    })
    .nullable(),
  controlPoints: z.array(
    z.object({
      id: z.string(),
      description: z.string(),
      sourceEasting: z.number().nullable(),
      sourceNorthing: z.number().nullable(),
      localX: z.number(),
      localZ: z.number(),
      residualMeters: z.number().nonnegative().nullable(),
    })
  ),
});
export type SpatialReference = z.infer<typeof SpatialReferenceSchema>;

export const MeasuredSpanSchema = z.object({
  marker: z.string().min(1),
  description: z.string().min(1),
  traditionalMeters: z.number().positive().nullable(),
  photogrammetryMeters: z.number().positive().nullable(),
  laserMeters: z.number().positive().nullable(),
  sourceId: z.string().regex(/^E\d{2}$/),
  figureOrTable: z.string().min(1),
  confidence: ConfidenceSchema,
});
export type MeasuredSpan = z.infer<typeof MeasuredSpanSchema>;

export const ComponentRecordSchema = z.object({
  id: z.string().min(2),
  label: z.string().min(2),
  assetRef: z.string().nullable(),
  geometryConfidence: ConfidenceSchema,
  appearanceConfidence: ConfidenceSchema,
  layerVisibility: LayerVisibilitySchema,
  sourceIds: z.array(z.string().regex(/^E\d{2}$/)),
  rationale: z.string().min(1),
  alternatives: z.array(z.string()).default([]),
});
export type ComponentRecord = z.infer<typeof ComponentRecordSchema>;

export const Vec2Schema = z.object({ x: z.number(), z: z.number() });
export const Vec3Schema = z.object({ x: z.number(), y: z.number(), z: z.number() });

export const FeatureRecordSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  label: z.string().min(2),
  bilingualLabel: z.string().nullable(),
  type: z.enum([
    'civic',
    'council',
    'sanctuary',
    'theatre',
    'fortification',
    'gate',
    'domestic',
    'terrain',
    'harbour',
    'funerary',
    'infrastructure',
    'late_phase',
  ]),
  district: z.string().min(2),
  priority: z.enum(['P1', 'P2', 'P3', 'omit', 'evidence_only']),
  provisional: z.boolean(),
  conditionalInclusion: z.boolean(),
  overlapNote: z.string().nullable().default(null),
  phaseInterval: z.object({
    label: z.string(),
    earliestYearCE: z.number().int().nullable(),
    latestYearCE: z.number().int().nullable(),
    includes150CE: z.boolean(),
    datingNote: z.string(),
  }),
  center: Vec2Schema,
  footprintPolygon: z.array(Vec2Schema).nullable(),
  baseElevationMeters: z.number().nullable(),
  orientationDeg: z.number().nullable(),
  attributeConfidence: z.object({
    position: ConfidenceSchema,
    footprint: ConfidenceSchema,
    elevation: ConfidenceSchema,
    dating: ConfidenceSchema,
    function: ConfidenceSchema,
    facadeOrRoof: ConfidenceSchema,
    materials: ConfidenceSchema,
    accessibility: ConfidenceSchema,
  }),
  measuredSpans: z.array(MeasuredSpanSchema).default([]),
  components: z.array(ComponentRecordSchema).min(1),
  sourceIds: z.array(z.string().regex(/^E\d{2}$/)).min(1),
  summary: z.string().min(5),
  knownFacts: z.array(z.string()).min(1),
  conjecturalNotes: z.array(z.string()).default([]),
  alternatives: z.array(z.string()).default([]),
});
export type FeatureRecord = z.infer<typeof FeatureRecordSchema>;

export const WaypointRecordSchema = z.object({
  id: z.string().regex(/^wp-[a-z0-9-]+$/),
  label: z.string().min(2),
  district: z.string().min(2),
  position: Vec3Schema,
  lookAtHeadingDeg: z.number().min(0).max(360),
  lookAtPitchDeg: z.number().min(-80).max(80).default(-2),
  routeType: z.enum(['evidenced', 'interpretive']),
  sceneLayers: z.array(z.enum(['roman_150ce', 'evidence_now'])).min(1),
  featureId: z.string().nullable(),
  safeCapsuleMargin: z.number().positive(),
  note: z.string().default(''),
});
export type WaypointRecord = z.infer<typeof WaypointRecordSchema>;

export const AssetRecordSchema = z.object({
  id: z.string(),
  uri: z.string(),
  kind: z.enum(['procedural_module', 'glb', 'texture', 'terrain_tile', 'manifest']),
  byteSize: z.number().int().nonnegative().nullable(),
  lod: z.string(),
  boundingBoxMeters: z
    .object({
      sizeX: z.number().positive(),
      sizeY: z.number().positive(),
      sizeZ: z.number().positive(),
    })
    .nullable(),
  collisionProxy: z.string().nullable(),
  rightsCredit: z.string(),
  redistributable: z.boolean(),
  sourceId: z.string().nullable(),
  fallback: z.string(),
  contentHash: z.string().nullable(),
});
export type AssetRecord = z.infer<typeof AssetRecordSchema>;

export const DecisionRecordSchema = z.object({
  id: z.string().regex(/^D\d{2}$/),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  affectedFeatures: z.array(z.string()).min(1),
  competingInterpretations: z.array(z.string()).min(1),
  selectedChoice: z.string().min(1),
  reason: z.string().min(1),
  author: z.string().min(1),
  sourceIds: z.array(z.string().regex(/^E\d{2}$/)).min(1),
  reconsiderIf: z.string().min(1),
});
export type DecisionRecord = z.infer<typeof DecisionRecordSchema>;

export type HistoricalLayer = 'roman_150ce' | 'evidence_now';

export function isFeatureVisibleInLayer(
  feature: FeatureRecord,
  layer: HistoricalLayer
): boolean {
  if (layer === 'roman_150ce') {
    return feature.phaseInterval.includes150CE && feature.priority !== 'omit' && feature.priority !== 'evidence_only';
  }
  return true;
}

export function isComponentVisible(
  component: ComponentRecord,
  layer: HistoricalLayer,
  evidenceOverlay: 'off' | 'confidence' | 'strict'
): boolean {
  if (layer === 'roman_150ce' && component.layerVisibility === 'evidence_now') {
    return false;
  }
  if (layer === 'evidence_now' && component.layerVisibility === 'roman_150ce') {
    return false;
  }
  if (evidenceOverlay === 'strict') {
    const g = component.geometryConfidence;
    if (g === 'D' || g === null) return false;
  }
  return true;
}

export interface ValidationIssue {
  rule: string;
  severity: 'error' | 'warning';
  message: string;
}

export interface DatasetBundle {
  manifest: SourceManifest;
  spatialRef: SpatialReference;
  features: FeatureRecord[];
  waypoints: WaypointRecord[];
  assets: AssetRecord[];
  decisions: DecisionRecord[];
}

export function validateDatasetBundle(bundle: DatasetBundle): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const sourceMap = new Map<string, SourceRecord>();

  // Unique source IDs
  for (const s of bundle.manifest.sources) {
    if (sourceMap.has(s.id)) {
      issues.push({
        rule: 'G0-UNIQUE-SOURCE',
        severity: 'error',
        message: `Duplicate source ID: ${s.id}`,
      });
    }
    sourceMap.set(s.id, s);
  }

  // Unique feature IDs (DATA-04)
  const featureMap = new Map<string, FeatureRecord>();
  for (const f of bundle.features) {
    if (featureMap.has(f.id)) {
      issues.push({
        rule: 'DATA-04',
        severity: 'error',
        message: `Duplicate feature ID: ${f.id}`,
      });
    }
    featureMap.set(f.id, f);

    // Every referenced source must exist
    for (const sid of f.sourceIds) {
      if (!sourceMap.has(sid)) {
        issues.push({
          rule: 'DATA-01',
          severity: 'error',
          message: `Feature ${f.id} references unknown source ${sid}`,
        });
      }
    }

    // DATA-01: Any measured ('A') confidence must link to a source with URL and page/figure
    const hasMeasuredAttr = Object.values(f.attributeConfidence).some((c) => c === 'A');
    if (hasMeasuredAttr) {
      const validMeasuredSource = f.sourceIds.some((sid) => {
        const s = sourceMap.get(sid);
        return s && s.urlOrRef.trim().length > 0 && s.pageOrFigure.trim().length > 0;
      });
      if (!validMeasuredSource) {
        issues.push({
          rule: 'DATA-01',
          severity: 'error',
          message: `Feature ${f.id} claims confidence 'A' without a source containing urlOrRef and pageOrFigure`,
        });
      }
    }
    for (const comp of f.components) {
      if (comp.geometryConfidence === 'A') {
        const ok = comp.sourceIds.some((sid) => {
          const s = sourceMap.get(sid);
          return s && s.urlOrRef.trim().length > 0 && s.pageOrFigure.trim().length > 0;
        });
        if (!ok) {
          issues.push({
            rule: 'DATA-01',
            severity: 'error',
            message: `Component '${comp.id}' on ${f.id} claims confidence 'A' without a source containing urlOrRef and pageOrFigure`,
          });
        }
      }
    }

    // DATA-01: Measured spans must reference existing sources with valid URL & page/figure
    for (const span of f.measuredSpans) {
      const src = sourceMap.get(span.sourceId);
      if (!src) {
        issues.push({
          rule: 'DATA-01',
          severity: 'error',
          message: `Measured span '${span.marker}' on ${f.id} references missing source ${span.sourceId}`,
        });
      } else if (
        span.confidence === 'A' &&
        (src.urlOrRef.trim().length === 0 || src.pageOrFigure.trim().length === 0)
      ) {
        issues.push({
          rule: 'DATA-01',
          severity: 'error',
          message: `Measured span '${span.marker}' on ${f.id} claims confidence 'A' but source ${span.sourceId} is missing urlOrRef or pageOrFigure`,
        });
      }
      if (
        span.traditionalMeters === null &&
        span.photogrammetryMeters === null &&
        span.laserMeters === null
      ) {
        issues.push({
          rule: 'DATA-02',
          severity: 'error',
          message: `Measured span '${span.marker}' on ${f.id} has all-null values`,
        });
      }
    }

    // DATA-05: south-agora must keep neutral debated label & alternatives
    if (f.id === 'south-agora') {
      const lower = f.label.toLowerCase();
      if (lower.includes('confirmed') || (lower.includes('artemis') && !lower.includes('debated'))) {
        issues.push({
          rule: 'DATA-05',
          severity: 'error',
          message: `Feature 'south-agora' must use a neutral debated label per E03`,
        });
      }
      if (f.alternatives.length < 2) {
        issues.push({
          rule: 'DATA-05',
          severity: 'error',
          message: `Feature 'south-agora' must list competing sanctuary interpretations`,
        });
      }
    }

    // DATA-06: Broadly 2nd-century features must be flagged conditionalInclusion
    if (
      (f.id === 'mosaics-house' || f.id === 'mausoleum-fish-market') &&
      !f.conditionalInclusion
    ) {
      issues.push({
        rule: 'DATA-06',
        severity: 'error',
        message: `Feature '${f.id}' has broad 2nd-century dating and must set conditionalInclusion=true`,
      });
    }

    // DATA-03: Late phases must not include 150 CE
    if ((f.id === 'phase-late' || f.id === 'baldachin-tomb') && f.phaseInterval.includes150CE) {
      issues.push({
        rule: 'DATA-03',
        severity: 'error',
        message: `Feature '${f.id}' is post-150 CE and must set phaseInterval.includes150CE=false`,
      });
    }

    // DATA-07: Check component asset references do not point to raw sources
    for (const c of f.components) {
      if (c.assetRef && (c.assetRef.includes('research/sources/raw') || c.assetRef.endsWith('.pdf'))) {
        issues.push({
          rule: 'DATA-07',
          severity: 'error',
          message: `Component '${c.id}' references restricted raw source '${c.assetRef}'`,
        });
      }
    }
  }

  // DATA-07: Runtime assets cannot point to raw sources or unredistributable PDFs
  for (const a of bundle.assets) {
    if (
      a.uri.includes('research/sources/raw') ||
      a.uri.includes('assets/authoring') ||
      a.uri.toLowerCase().endsWith('.pdf')
    ) {
      issues.push({
        rule: 'DATA-07',
        severity: 'error',
        message: `Runtime asset '${a.id}' references restricted path '${a.uri}'`,
      });
    }
    if (!a.redistributable) {
      issues.push({
        rule: 'DATA-07',
        severity: 'error',
        message: `Runtime asset '${a.id}' is marked non-redistributable`,
      });
    }
  }

  // Waypoint checks
  const wpIds = new Set<string>();
  for (const wp of bundle.waypoints) {
    if (wpIds.has(wp.id)) {
      issues.push({
        rule: 'WALK-WP',
        severity: 'error',
        message: `Duplicate waypoint ID: ${wp.id}`,
      });
    }
    wpIds.add(wp.id);
    if (wp.featureId && !featureMap.has(wp.featureId)) {
      issues.push({
        rule: 'WALK-WP',
        severity: 'error',
        message: `Waypoint '${wp.id}' references missing feature '${wp.featureId}'`,
      });
    }
  }

  // DATA-02: Warn transparently when spatial origin is provisional
  if (
    bundle.spatialRef.status === 'provisional_prototype' &&
    (bundle.spatialRef.originEasting === null ||
      bundle.spatialRef.originNorthing === null ||
      bundle.spatialRef.originElevation === null)
  ) {
    issues.push({
      rule: 'GEO-PROVISIONAL',
      severity: 'warning',
      message: 'Spatial reference is provisional (origin is null); UI must display provisional notice.',
    });
  }

  return issues;
}
