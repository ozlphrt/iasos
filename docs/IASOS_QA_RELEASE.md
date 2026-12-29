# Iasos 150 CE — Validation, testing and release gates
**Version 1.0 | Antigravity engineering acceptance**

## 1. Definition of a successful v1
A geographically anchored, historically responsible, continuously walkable interactive site that recreates the main public architecture as an inhabited circa-150 CE city; includes transparent boundaries around the unknown, source-linked landmark information and accessible controls. A screenshot-only scene, invisible collider test, photo-realistic fake, unscaled ruin extrusion, or a city with later castle/basilicas mixed into the Roman mode is not success.

Architecture and data validation are separate from visual quality and runtime. Do not use visual realism to excuse inaccuracies. Do not market as exact/fully measured while major spatial evidence is unavailable. Prototype with provisional labels is useful; final claim must reflect actual evidence.

## 2. Gate checklist and owner review
| Gate | Automated or reproducible tests | Human review artifact |
| --- | --- | --- |
| G0 Sources | Source IDs unique, required fields complete, authorized source/rights/status for each output reference, all raw paths excluded from public build | Source register with open data gaps, historical target rationale, rights checklist |
| G1 Spatial | Unit/axis transform round-trip, control-point RMSE, independent holdout residuals, bounds/polygon checks, coastline land mask, tile seams | Georeferenced overlays, orientation and measured distances, terrain cross sections |
| G2 Monument slice | E02 marker k/a/e distances match correct plan endpoints within source/project tolerance; valid phases; unique feature IDs and per-component confidence; GLB bounds and transforms | Agora and Bouleuterion measured overlay, documented configuration, interpretation notes |
| G3 Interaction | Capsule sweeps, every route validated both ways, safe spawns, slope/step boundaries, pointer/touch focus, collisions and streaming | Human eye-level walk, map navigation and return to safe point |
| G4 Expanded city | Feature inventory complete for scope (or flagged omissions), no procedural overlaps with monuments/water/paths, deterministic seed, phase-incompatible structures excluded | Orthographic city overview, theatre and harbour landmarks and scale checks |
| G5 Rendering | Material maps correct color space, consistent lighting, LOD and draw budgets, no clipping/flicker, alpha/renderer fallback, performance trace | Fixed camera shots from IASOS_VISUAL_DIRECTION.md, before/after comparisons |
| G6 Comparison | Same world origin in Roman and evidence modes, no collision mismatch, no hidden speculative elements in strict overlay | Synchronized comparison and source panel screenshots with examples of A–D |
| G7 Release | Build/typecheck/lint/test, smoke tests in actual supported browsers, license/credits, asset manifest/hash and version, no production deployment automatically | Private preview and README, issue summary, reproducible build+test report |

Owner can review the vertical slice before expanding to city scale. If a documented fact or structural measurement cannot be resolved, the feature remains provisional; do not block all useful early work but do not waive provenance silently.

## 3. Specific automated tests to implement
Use unit tests (e.g. Vitest), browser integration (e.g. Playwright) and deterministic data validation, and human visual review. Implement these tests in Antigravity, not as a static assertion in docs.

| ID | Scenario | Expected result |
| --- | --- | --- |
| DATA-01 | Missing source URL/page or confidence for measured geometry | Validation fails; preview may show provisional item, not verified |
| DATA-02 | Unknown value encountered | Null/unknown stays explicit; no zero coordinate/height default |
| DATA-03 | Period range excludes 150 CE | Feature excluded from Roman scene; retained in archive/evidence as appropriate |
| DATA-04 | Same building footprint imported twice, modern/later overlap | Stable distinct phase/component IDs and no duplicate current drawing; intentional overlap logged |
| DATA-05 | E03 disputed Artemis location | Neutral label appears, source alternatives visible; no automatic “confirmed temple” |
| DATA-06 | E12 broadly second-century house | Conditional inclusion indicated if 150 CE exact phase unresolved |
| DATA-07 | Copy scanned paper figure into public assets without license | Rejected by distribution manifest/rights review |
| GEO-01 | Known metric baseline and orientation | Local X east/Y up/Z south, known 1 m distance preserved, transform round-trip within chosen numeric tolerance |
| GEO-02 | Verified plan with holdout point | Actual residuals/RMSE logged, no overstated precision; broad 30 m DSM remains provisional |
| GEO-03 | Tile seam and shoreline transition | No cracks/floating surfaces and no water flooding known land |
| GEO-04 | E02 k, a and e measurements | Same labeled endpoints and projected value checked; discrepancy logged before accepting hero model |
| GEO-05 | Random seed changes housing variant | Geometry remains within allowed buildable zones, excludes other structures, water, reserved roads; stable repeat when seed same |
| WALK-01 | Walk through principal Agora path | No clipping, false floor drops, teleport, stuck state or unexpected input capture |
| WALK-02 | Approach and leave Bouleuterion accessible entrance | Correct collision opening, steps and safe return; accessible boundaries visible if gated |
| WALK-03 | Turn 360° while walking, pitch to limits | Stable horizon; respects sensitivity; no roll/clipping through own head or geometry |
| WALK-04 | Walk diagonally | Speed normalized; collision rejects moving through a solid wall or column |
| WALK-05 | Ascend graded terraces/stairs | Grounded correctly, no excessive auto-step; rejected slopes visibly blocked |
| WALK-06 | Attempt to walk into sea or unmodeled cliff | Stop at safe boundary with visible cue or safe recovery |
| WALK-07 | Switch scene layer while beside obstacle | Pause, collider swaps safely, position preserved if valid otherwise known waypoint |
| WALK-08 | Load adjacent tile slowly | Hold player on valid floor; no collision-less render region; show controlled loading |
| WALK-09 | Drag mouse then Escape/focus loss | Stops motion and releases pointer lock; UI remains functional |
| WALK-10 | Mobile left move/right look simultaneous and device rotation | No stuck movement, no accidental browser scroll inside canvas, settings remain accessible |
| WALK-11 | Overview jump to POI / return | Only approved safe waypoint, load colliders before transition |
| UX-01 | Select a visible landmark | Source card, period, evidence status and meaningful detail shown; links valid |
| UX-02 | Toggle evidence/strict view | A–D confidence represented without changing archival data; unsupported parts not misrepresented |
| UX-03 | Reduced motion setting | No forced bob or dizzy fly animation; all modes usable |
| UX-04 | Change graphics quality mid-walk | No reset or changes in collision/footprint; stable retained settings |
| PERF-01 | 60-second reference trail, same viewport and preset | Median/p95 frame times, CPU/GPU when available, draw calls and triangles logged; compare IASOS_IMPLEMENTATION_PLAN.md budget |
| PERF-02 | Rapid repeated mode toggle and teleport across city | Resources reclaimed, no rising memory/GL leaks or repeated massive downloads |
| PERF-03 | Slow network/mobile/context loss | Visible progress, safe fallback/reload, retained waypoint; no indefinite spinner |
| BUILD-01 | Fresh install, local build and start preview | Reproducible build with lockfile, expected manifest and no fatal errors |
| BUILD-02 | Asset URLs in deployment subpath / offline if enabled | All required shell assets resolved, graceful remote-reference handling, no mixed-version cache |
| SEC-01 | Inspect distribution artifacts | No credentials, private dataset, personal GPS, restricted images or external telemetry hidden in app; dependencies/rights reviewed |

## 4. Visual and historical red-flag inspection
Perform a side-by-side review of modern plan and reconstructed landscape. Confirm:
- geographic silhouette of Iasos peninsula and placement of both harbour sectors, Agora, theatre and hill according to actual source layers;
- not a generic Roman street grid; no overly exaggerated height to fit visual composition;
- no 150 CE medieval harbour tower, medieval castle, Christian basilicas, late additions or anachronistic objects;
- measured spans are not distorted by beveling/upscaling/reflection effects;
- correctly identified mausoleum rather than literal fish market; contested Artemis labels and chronological uncertainty visible;
- shadows clarify structural scale and individual materials; no identical cloned houses across all terraces, neon bloom, artificial teal/orange grade, all-marble city or no interior lighting;
- water does not leak into streets; no claims of accurate ancient bathymetry;
- source cards separate measured data from analogy; present evidence mode not called “today’s scanned ruins” unless actual scans are used.

Keep a visual issue log per camera position, image/version, root cause, chosen fix, performance impact and reviewer. Distinguish source ambiguity from bug. Do not compare images from different camera positions to claim improvements.

## 5. Human walkthrough report
Record a continuous five-minute first-person visit. Start near verified arrival, walk the civic area, inspect several monuments from different sides and follow a verified/interpretive route to theatre viewpoint, then return and explore a harbour approach. Explore one selected interior only where plausible. Log exact path/waypoints, graphics tier/device resolution, frame metrics, accessibility observations, any collision stalls, source cards and remaining incomplete sectors. User should be able to repeat this with no developer controls. Run at least one desktop and one real touch-screen session; browser emulation is supplemental, not physical-device proof.

## 6. Development workflow and release
- Work on a separate branch or isolated development project. Keep existing production untouched. Commit one milestone at a time, preserve owner preferences, document dependency versions and changes.
- Retain immutable raw research when authorized; keep derived artifacts separate from sources. No credentials or raw licensed datasets in public repository. Record file size, checksums, licenses and source mappings in manifests. Back up private authoring data. Keep actual measured source paths and conversion versions so a future survey can update geometry without rewriting app logic.
- Build private static preview and test using actual deployed base path; perform smoke walkthrough with evidence inspector and graphics tiers. If PWA supported, verify offline cache update and cleanup, ensure cache doesn't redistribute restricted source.
- Provide the owner: playable preview, versioned repository/commit, English README/user controls, source and credits register, model inventory with confidence, dataset gaps and permissions, phase decisions, performance test table, bug list and any unverified platform limitation.
- In milestone reports, state actual completed work rather than claiming tests not run. Include screenshots at eye level and orthographic overlay. Publish to production or public distribution only after owner reviews candidate and source licensing is cleared.
- Later additions can add timeline eras, alternate reconstruction hypotheses, authorized survey derivatives, additional accessible interiors, guided narration, historical life. Do not silently shift original v1 historical snapshot or expand claims.

## 7. Final sign-off
Must be able to answer yes (or transparently mark an unresolved item) to each:
- Is the city recognizably and spatially Iasos?
- Is the Roman snapshot coherent, the major monuments backed by archaeology, and the missing data clearly identified?
- Can a normal visitor walk and look around from human scale, on both desktop and touch, without falling or getting stuck?
- Are the visual techniques selected and profiled rather than all enabled?
- Can a domain reviewer trace each meaningful choice back to real evidence or a documented hypothesis?
- Is the delivery private, reproducible and freely usable by the owner within source permissions?
