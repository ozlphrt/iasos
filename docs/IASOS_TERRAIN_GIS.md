# Iasos 150 CE — Terrain, GIS and spatial reconstruction
**Version 1.0 | Antigravity specification**

## 1. Spatial priorities
The most recognizable aspect of Iasos is its rocky peninsula, sea on either side, constricted connection to the mainland and steep central hill. The Agora and harbour are low, the theatre is related to the hill slope, and houses occupy terraces. A flat plane with generic Roman buildings fails the project. A modern DEM with trees, modern buildings and excavated holes left unedited also fails the ancient view. Preserve geographic identity before architectural polish.

All coordinates and dimensions are to be extracted from authorized data; this specification intentionally does not assign invented latitudes, footprints, road widths or elevations. Never use the user's personal location as site origin.

## 2. Data source ladder and accuracy
| Level | Inputs | What to claim |
| --- | --- | --- |
| Preferred | Licensed 2021 orthophoto + original survey/DTM/point cloud + GIS cadastre of remains (E09/E13), plus measured plans | Document surveyed accuracy for present ground; reconstruct ancient relief and phases separately |
| Useful | Approved georeferenced measured plans + licensed independent fine-resolution topography | Proven placement and approximate elevation with residuals |
| Fallback | Public site plan E03 calibrated to legitimate geospatial controls, E10 visitor plan as cross-check, Copernicus GLO-30 DSM E16 | Broad shape and provisional building placement; not street-scale elevation or centimetric precision |
| Prototype only | Diagram with unscaled relative anchors | Walk controller and mesh pipeline testing only; persistent "Provisional map, not survey aligned" label |

Copernicus 30 m DSM is only broad relief. Resampling to a 1 m mesh does not create 1 m measurements, and current trees/buildings contaminate DSM. The archaeological survey must override coarse interpolated data for stairs, terraces and thresholds. No meter-level terrain claim with only 30 m source data. A scan can be very accurate for surviving fabric while revealing nothing about the height of a lost roof.

## 3. Establish a local frame
- Ingest source CRS and units as given. WGS84 geographic coordinates (EPSG:4326) may suit external exchange, not mesh/physics coordinates. For current site geography, test UTM zone 35N (WGS84 EPSG:32635) as a candidate; transform from the actual documented source datum with a suitable transformation. If the survey uses a local or national frame, do not silently relabel it.
- Define origin at a verified stable public site reference near the modeled city, not arbitrary GPS from a photo. Store source easting/northing/elevation, horizontal and vertical datum, geoid vs ellipsoid separation if applicable, selected vertical zero and transformation pipeline.
- In scene space, +X east, +Y up, -Z north, metres. Positive navigation heading measured clockwise from true north; convert in one central utility, account for grid convergence where relevant. Normalize Blender exports into this frame; a one-metre measured reference must be one metre in world units.
- Store transformed control points with source/target coordinates and residuals, metadata version and expected accuracy. Avoid float32 large global geospatial coordinates in the renderer by subtracting the local origin offline. No axis flip/scale in individual assets unless recorded and tested.
- Use the same world frame for render geometry, position cards, collision, projected minimap, waypoints, past/present toggle and camera screenshots.

## 4. Build a georeferenced base
1. Define AOI from source plans: peninsula, narrow mainland approach, near coastal slope, two harbour areas and enough surrounding terrain for meaningful views. Do not use the entire 105 ha raw survey blindly; partition it later. Mark bounds and missing areas.
2. Import vector files and rasters in GIS (read-only raw data). Record the survey date and CRS; validate shapefile fields, raster nodata and vertex units. Convert to a common metric projected CRS while retaining the original.
3. If only scanned/publication plans: locate a minimum of four distributed stable identifiable points (preferably six or more), avoid aligning solely to a single line or the sea edge. Use affine/similarity transform according to evidence; prefer similarity if true-to-scale, reserve higher-order warping only for demonstrated distortion. Hold out independent checkpoints. Fig. 1 E03 is a 2013 site plan, not a numeric coordinate table; Fig. 4 E02 has a 0–5 m scale bar for the building. Don't infer site-wide scale from the printed paper size. Record control correspondence, model type, positional residuals and independent check RMSE.
4. Overlay two independent sources such as plan geometry and approved modern orthophoto; mark differences and likely causes: differing period, excavation state, survey error, modern buildings, coastal fill or misidentification. Do not force agreement by distorting features.
5. Digitize measured footprints and wall center/edge lines as polygons with stable IDs. Include source/phase fields per ring, openings, center lines and height samples. Join adjacent sheets using verified control points. No overlaps unless physically intentional and documented. Preserve raw trace for validation.
6. Trace modern coastline and proposed Roman coastline separately; draw uncertainty bands rather than precise shoreline numbers when the evidence is weak.
7. Survey checks: compare known baselines and orientation, verify north, check E02 facade baseline k independently; inspect terrain at slope-facing monument edges and harbour/peninsula relation. Keep control residuals and screenshots.
8. Export normalized GeoPackage or GeoJSON (explicit projected metric metadata where appropriate; if standard GeoJSON exchange uses WGS84, transform before scene import), terrain grid and mesh manifests. Maintain private original files and derivative provenance.

### Quality thresholds (project acceptance aims, not claimed survey results)
- With high-quality source, target site control/checkpoint RMSE ≤1 m or documented survey tolerance if stricter. Report actual RMSE and maximum residual; reject a claimed precision better than the source. Checkpoints should be distributed spatially, not concentrated in Agora.
- Monument geometry measured directly from drawings: target within 0.10 m or source-specific uncertainty (whichever is larger); E02 accurately surveyed elements get stronger checks. Use dimensions only between the same labeled endpoints.
- Terrain consistency: no path seams >0.05 m at tile boundaries, no unintended steps/holes; accurate grades at measured landmarks. For coarse-prototype input report resolution and accept only provisional spatial status.
- Compare model plan overlay against original at shared scale and orientation, display offset/conflicts. Any known discrepancy over agreed threshold is fixed or explicitly logged and excluded from "verified" status.

## 5. Terrain mesh pipeline
- Store land contour samples / cleaned DTM separately from DSM. Remove modern houses, modern paved roads, current jetties and vegetation from ancient elevation layer only where evidence supports correction; unknown ground beneath should be interpolated and tagged. Preserve modern base separately if available.
- Ancient topography: broad terrain mesh for the peninsula and surrounding hills; local analytic/authoring meshes for measured platforms, steps, retaining walls, street beds, ramps and court floors. Do not warp measured building geometry to a coarse DEM.
- Build walkable surfaces as a second semantic layer. Split paths, platforms and stairs at changes of elevation; connect only through physically navigable portals. A ramp may be an interpretive visitor connector, explicitly distinct from reconstructed ancient steps.
- Use stitched terrain tiles (start with 64–128 m tiles, near sampling/vertex density derived from available valid data and independent of art LOD). Separate ring LOD for distant hills. Preserve coastline and feet of structures by locking shared boundary vertices; use skirts only where invisible, not over evidence.
- Render meshes may include fine procedural visual displacement; walking surface/collision remains based on geometric terrain envelope. If silhouette-changing displacement affects accessible surfaces, rebuild colliders or restrict displacement to non-walkable cliffs.
- Use surface material zones and triplanar mapping on irregular rock; use measured tile texture scale; avoid procedural hills or noise that changes actual topography. Coastal cliff shape should agree with photographs where licensed.

## 6. Ancient coast and water
Iasos has two documented harbour systems (E11). Modern harbour outlines, pier traces, submerged blocks and later towers are not automatic 150 CE configurations. Build:
- modern shoreline reference;
- candidate ancient shoreline and uncertainty ribbon (source and date);
- ancient land/sea mask with a swappable shoreline scenario;
- original, verified pier/quay segments where the period is established; plausible extensions separate and hidden in strict evidence mode;
- simplified seabed visual approximation with no claim of actual hydrographic depth. Do not use it for real navigation or diving.

Until paleogeographic data is found, preserve modern shoreline as a *clearly marked approximation* rather than setting an invented historical water-level offset. If modeling a change, cite evidence and express vertical reference uncertainty. Ensure both sea plane and quay top relate to selected datum; avoid water flooding land, pier geometry floating or holes at coast. Shoreline foam should follow contour and not disguise uncertainty.

## 7. World asset integration
Districts: land approach/mausoleum, civic Agora/Bouleuterion, eastern sacred/terraced city, theatre, acropolis/southern hill, western harbour, eastern harbour/coastal context. Actual boundaries and features come from evidence register/cat. Load close sectors first and distant skyline LODs; stable feature IDs across tiles and modes. Ensure missing tiles turn into graceful placeholder/soft range boundary; never fall through absent collision.

Produce:
- site transform and reference map;
- georeferencing control-point/residual report;
- footprint and phase inventory;
- modern and ancient terrain/shoreline versioned manifests;
- reproducible derived-asset steps and rights manifest;
- top-down before/after map with adjustable evidence overlay;
- developer inspection grid, scale ruler, north arrow, coordinate readout and height cross sections.
