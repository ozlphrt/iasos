/**
 * User-configurable parameters for the hierarchical procedural geometry systems
 * (houses, ashlar walls, fractured rock). Geometry is a pure function of
 * (seed, GeoParams) and is rebuilt only when one of these values changes.
 */
export interface GeoParams {
  /** 0 = ruler-straight masonry, 1 = default hand-built irregularity, 1.5 = strongly weathered. */
  irregularity: number;
  /** Fine-detail density multiplier (tile width, block size, rubble granularity). */
  detail: number;
  /** Scales the distance at which near-LOD geometry is swapped for the far LOD. */
  lodScale: number;
}

export const DEFAULT_GEO_PARAMS: GeoParams = { irregularity: 0.75, detail: 1.55, lodScale: 4.75 };

export function normalizeGeoParams(p: Partial<GeoParams> = {}): GeoParams {
  const clampN = (v: number | undefined, lo: number, hi: number, d: number) =>
    Number.isFinite(v) ? Math.max(lo, Math.min(hi, v as number)) : d;
  return {
    irregularity: clampN(p.irregularity, 0, 4.5, DEFAULT_GEO_PARAMS.irregularity),
    detail: clampN(p.detail, 0.6, 4.8, DEFAULT_GEO_PARAMS.detail),
    lodScale: clampN(p.lodScale, 0.5, 6.0, DEFAULT_GEO_PARAMS.lodScale),
  };
}

export function geoParamsKey(seed: number, p: GeoParams): string {
  return `${Math.round(seed)}|${p.irregularity.toFixed(2)}|${p.detail.toFixed(2)}`;
}
