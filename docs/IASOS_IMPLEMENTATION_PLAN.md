# Iasos 150 CE — Project implementation plan
**Version 1.0 | Specification for Antigravity | 26 December 2026**

## 1. Product vision and scope
Build a real-time explorable, metric reconstruction of Iasos in its Roman Imperial civic phase, centred on the narrow land connection, Agora, adjacent civic zone, hillside theatre, acropolis, terrace houses and marine setting. The user should believe they are standing in a functioning city rather than orbiting a miniature. Accuracy means documented relative positions, outlines, orientation, elevations, building phase and scale; it does not mean disguising unknown upper structures as facts.

### Delivery tiers
| Tier | Experience | Status target |
| --- | --- | --- |
| Prototype P0 | Truthful base map, verified reference plan, labelled blockouts, walking controls, basic sea | Private; incomplete clearly marked |
| Vertical slice P1 | Intact Agora and Bouleuterion, accessible paths and arcade, representative marble and light, source inspector | Playable from eye level |
| City P2 | Connected walkable peninsula, theatre, two harbour approaches, verified major monuments, supported parts of residential terraces | Main v1 scope |
| Polish P3 | Detailed exterior surfaces, select interiors and contextual props, overview and boat camera, evidence/ruins comparison, responsive performance, release tests | Full v1 candidate |
| Later | More historical periods, authorized modern scan comparison, optional tours or audio | Separate scope |

**MVP walk path:** spawn near isthmus, approach Agora, walk beneath colonnade, enter chosen Bouleuterion portal if reconstruction permits, ascend a safe designated route to theatre overlook. Then add at least one residential street and shoreline/harbour approach. Routes are experience goals; locations and connections must be derived from verified plans and accessible topology, not assumed. Where historic access is uncertain, mark the route as a modern interpretive visitor route.

## 2. Delivery and technical principles
- Vite + React + TypeScript, Three.js / React Three Fiber, Drei for appropriate controls/loaders, Zustand or equivalent for persistent UI state, Rapier character controller or equivalent robust kinematic collision solution. Use the project's established equivalents if they already meet requirements. Prefer WebGL2; WebGPU exploratory only. Verify packages against official docs and current compatibility at implementation time.
- Data and renderer decoupled. Process photogrammetry / GIS / scanned plans offline; runtime receives normalized, versioned lightweight assets, not huge raw GIS or point clouds.
- A single local metric frame for terrain, markers, paths, physics, asset positions and comparisons. Do not mix units. See IASOS_TERRAIN_GIS.md.
- Static artifact meshes glTF 2.0 / GLB; reusable parametric meshes for repeated columns, courses, tile roofs and houses. Offline Blender, QGIS/GDAL and point-cloud tools as needed; keep authoring assets and reproducible conversion settings separately.
- Default camera and materials tuned for human-scale viewing. Build realistic shadows, correct color space, reasonable depth precision and consistent material scale before adding costly effects.
- Do not generate or decode complex geometry on the React render path. Batch and instance repeated meshes; stream districts; use distance LOD, frustum culling, compressed textures (KTX2/Basis when supported), mesh compression with measured decoder overhead. No runtime network dependency on third-party basemap or image services.
- Keep existing production untouched. Local dev, private preview, reviewed milestone commits, then owner-approved deployment. Do not deploy or push to public repositories automatically.

## 3. Proposed project structure (names are illustrative, not implementation)
| Directory/area | Responsibility |
| --- | --- |
| docs/ | These specifications, decision log, actual current implementation and milestone reports |
| research/sources/ | Authorized source metadata, private raw inputs or pointers, checksums, source licenses |
| research/paradata/ | Human rationale, phase selection, uncertainties, alternative interpretations, validation screenshots |
| data/site/ | Site origin, CRS/datum, boundary polygons, footprint polygons, terrain tiles, control-point residuals |
| data/features/ | Stable monument IDs, feature component fields, evidence IDs, phase intervals, labels and safe waypoints |
| assets/authoring/ | Blender masters, measured traces, UV/material source records, raw-to-derived mapping (outside distributable build) |
| public/assets/ | Cleared GLBs, optimized textures, collision meshes, terrain and manifest files partitioned by district |
| src/world/ | Scene composition, tile streaming, terrain/water/lighting, asset loading and caching |
| src/reconstruction/ | Manifest-based component selection, evidence toggles, period visibility, geometry variants |
| src/navigation/ | Character movement, cameras, collision, walk graph, safe spawn, teleport and reset |
| src/ui/ | Minimal HUD, source card, minimap, accessibility/settings, comparison controls |
| tests/ | Dataset validation, interaction, route simulation, visual regressions and performance captures |

## 4. Data contract (no fabricated production records)
A stable feature identifier never changes with display labels or LOD. Separate source-level, site-level, feature-level and component-level metadata. The importer should fail validation when required fields are absent for production; an incomplete record may appear as a labelled provisional feature, not silently filled.

| Record | Required fields |
| --- | --- |
| Source | ID, title, author/institution, publication year, URL or private file reference, page/figure, date accessed, rights/credit, checksum/version, access status |
| Spatial reference | Datum, projected CRS/unit, source bounds, origin easting/northing/elevation, vertical datum, orientation, source resolution and uncertainty, control points |
| Feature | ID, bilingual label optional, type, district, footprint polygon or explicit unresolved, floor/base elevation or unresolved, orientation convention, phase interval, confidence for each attribute, components, source IDs |
| Geometry/material component | Stable ID, asset file, coordinate frame, transform, material/mesh version, relevant archaeological reference, geometry and appearance confidence independently, rationale, alternative variants |
| Waypoint | ID, local metric position, clear floor/support and safe capsule margin, scene-layer applicability, route type (evidenced/interpretive), relevant feature ID |
| Asset | File URI, byte size, LOD, bounding box, collision proxy, rights/credit, source ID, fallback, content hash |
| Decision | ID, date, affected features, competing interpretations, selected choice, reason, author, test/illustration reference, conditions for reconsideration |

Use numeric unknowns as null/missing and explicit provenance, never zero by default. Period intervals include uncertainty; if a feature's phase overlaps 150 CE but completion date is unknown, show it as plausible or omit it from default as appropriate. No later additions sneak in through scanned modern meshes. Evidence overlay can color the geometry by confidence and show attribute-level details; confidence categories are not percentages.

## 5. Work packages and dependencies
### M0 — Research intake and repository baseline
Inspect existing app or initialize development workspace. Import specifications. Record available public sources (IDs in evidence register), access limits, source rights, survey dataset request list. Define target platform/test devices and private preview route. Create version-control baseline and asset provenance templates.
**Exit:** source/rights manifest exists; important missing data is explicit; no invented values.

### M1 — Spatial backbone
Follow IASOS_TERRAIN_GIS.md. Acquire measured plan and suitable licensed DEM, derive projected CRS, fit independently controlled map features, inspect residuals. Define boundaries, terrain meshes, ancient coastline hypothesis, district geometry, walkable surface layers. Render north-up orthographic debug map, site scale and provenance overlay. Produce terrain and blockout, test landmark registration.
**Exit:** candidate site alignment measured and signed off at a documented scale; if material accuracy unavailable, demo is labelled provisional and precise claims prohibited.

### M2 — Walking-first controls and Agora/Bouleuterion proxy
Implement controller with capsule collision, stair handling, safe spawns and pointer lock/touch. Create low-cost colliders independent of render LOD. Import a measured Bouleuterion footprint, reconstruct documented rooms and approximate separate upper components; prototype Agora routes. Add evidence legend and feature inspector. See measured check in catalog.
**Exit:** actual browser walkthrough passes route checks, measurements are reproducible, no made-up roof presented as fact.

### M3 — Art-quality vertical slice
Model and dress Agora and Bouleuterion at human scale (columns, paved floors, niches, thresholds, stair geometry, color and weathering appropriate to an occupied community). Validate reconstruction with plan overlays and side-by-side reference pictures. Include accessible interior at agreed confidence, roof visibility and readable explanation. Compare PBR material and lighting samples. Test desktop and iPhone/Android touch.
**Exit:** quality gate from eye height; stable controls; source-linked components; target performance on actual test devices or clear recorded deviation.

### M4 — Extrapolate the city without inventing a grid
Add theatre, defensible walls/gates in the appropriate phase, the excavated terraces, residential streets and sacred spaces, water infrastructure, documented harbour outlines. Place procedural houses only in evidenced or explicitly conjectural buildable regions; no seed may overwrite monument footprints, paths, inaccessible slopes or water. Separate unresolved structures from established ones. Produce coverage map and show scope gaps.
**Exit:** connected designated public pathways; city skyline consistent with topography; all in-scope landmarks tagged, no chronological conflicts.

### M5 — Coastal context, comparison, visual polish
Reconstruct ancient coast with a transparent approximation and alternate scenarios if necessary. Add boat-level viewpoint and overview. Add present-day evidence mode using licensed modern terrain and approved photos/meshes if available; otherwise show documented outlines/remains and clearly label it as evidence visualization rather than today's photogrammetry. Introduce atmosphere and details only after budget profiling.
**Exit:** both evidence and ancient modes registered on identical origin, modern/medieval features absent from Roman view, smooth transitions.

### M6 — Verification/handoff
Follow IASOS_QA_RELEASE.md. Fix controls, source validation and asset performance defects. Run tests and human route walkthrough, serialize the decision log, create private build and user-facing instructions. Record platform limitations. Provide owner with a final private preview and documentation for approval; production publish is separate.
**Exit:** all required gates pass or are transparently waived by owner; no unresolved correctness issue advertised as measured.

## 6. Initial performance engineering budgets (proposed, not results)
Capture a 60-second identical camera trace across Agora, stoa, theatre and harbour. Test 1080p desktop with a midrange discrete/integrated GPU and actual mobile Safari/Chrome. Report median and p95 CPU/GPU frame time where measurable; otherwise report measured total frame time and method. Use adaptive quality, not changed historical geometry.

| Budget | Desktop balanced | Mobile |
| --- | ---: | ---: |
| Frame-rate goal | 60 fps; median ≤16.7 ms | 30 fps; median ≤33.3 ms |
| p95 frame time goal | ≤25 ms | ≤50 ms |
| Typical visible triangles (starting budget) | ≤900k | ≤300k |
| Draw calls (starting budget) | ≤300 | ≤150 |
| Texture VRAM estimate | ≤512 MB | ≤192 MB |
| Initial playable compressed download | ≤20 MB | ≤12 MB |
| First slice interactive | ≤8 s on defined 25 Mbps test | ≤12 s on same connection |
| Near shadows | adjustable 2048 map | 1024 or baked fallback |
| Pixel ratio cap | 1.5, user high setting optional | 1.0–1.25 adaptive |

These are provisional targets, not hardware guarantees. Recalibrate after first profiler trace, preserving quality priorities: stable interaction > spatial truth > material realism > expensive effects. Monitor GPU draw calls and memory, garbage allocations, overdraw, texture decoding, WebGL context loss, LOD transition artifacts and loading spikes. Degrade shadow quality, reflection updates, foliage density, atmosphere and DPR before geometry footprint accuracy or physics.

## 7. Risks and workarounds
| Risk | Mitigation / stop condition |
| --- | --- |
| Survey files not publicly accessible | Use rights-cleared plans and coarse DEM, show provisional spatial status; seek owner permission for authorized contact. Don't label final geometry survey-grade. |
| Ambiguous age or identity | Tag phase ranges, use neutral labels, omit later components, keep alternatives off by default. |
| Contemporary map overlays include modern fill | Separate modern and ancient layers; preserve georeferenced reality but model paleoshoreline as documented or conjectural. |
| Project becomes an empty orbit model | Build walking controls and collision prototype before detailed asset modeling; use eye-level checkpoint screenshots. |
| Art assets exceed web/mobile budgets | LOD, texture compression, instancing, streaming, baked indirect lighting, lower tiers; validate at phone resolution. |
| Scope uncontrolled | Finish one hero district then expand; complete city experience with documented zones and labeled gaps. |
| Copyright/rights unknown | Keep source private, use derived factual measurements and original geometry; clearance before redistribution. |
| User cannot distinguish fact from hypothesis | Per-component uncertainty, source cards, visible confidence mode, consistent historical title and persistent provenance. |
