import spatialRefJson from '../../data/site/spatial-reference.json';
import featuresJson from '../../data/features/catalog.json';
import waypointsJson from '../../data/site/waypoints.json';
import routesJson from '../../data/site/routes.json';
import citationsJson from '../../data/sources/public-citations.json';
import decisionsJson from '../../data/paradata/decisions.json';
import type {
  SpatialReference,
  FeatureRecord,
  WaypointRecord,
  DecisionRecord,
} from './schemas.ts';

export interface RouteRecord {
  id: string;
  label: string;
  routeType: 'evidenced' | 'interpretive';
  widthMeters: number;
  points: Array<{ x: number; z: number }>;
}

export interface PublicCitation {
  id: string;
  title: string;
  authorsOrInstitution: string;
  year: number | null;
  urlOrRef: string;
  pageOrFigure: string;
  rightsCredit: string;
  accessStatus: string;
}

export const SPATIAL_REF = spatialRefJson as SpatialReference;
export const FEATURES = featuresJson as FeatureRecord[];
export const WAYPOINTS = waypointsJson as WaypointRecord[];
export const ROUTES = routesJson as RouteRecord[];
export const PUBLIC_CITATIONS = citationsJson as PublicCitation[];
export const DECISIONS = decisionsJson as DecisionRecord[];

export const FEATURE_BY_ID = new Map<string, FeatureRecord>(
  FEATURES.map((f) => [f.id, f])
);
export const WAYPOINT_BY_ID = new Map<string, WaypointRecord>(
  WAYPOINTS.map((w) => [w.id, w])
);
export const CITATION_BY_ID = new Map<string, PublicCitation>(
  PUBLIC_CITATIONS.map((c) => [c.id, c])
);
