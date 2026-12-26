# Iasos 150 CE — Antigravity kickoff
**Version 1.0 | 26 December 2026 | Specification only**

## The assignment
Build an interactive, historically informed digital reconstruction of ancient Iasos (Iassos, Caria), near modern Kıyıkışlacık, Milas, Türkiye, at approximately **150 CE**. The user wants to enter the city on foot, walk freely along reconstructed streets, look up at the buildings, go into accessible monuments, and experience the harbours and landscape at human scale. The objective is a believable ancient city grounded in archaeology, not a generic Roman game level, a slideshow, or a photorealistic model of today's broken ruins.

The project is a reconstruction hypothesis, not an assertion that every roof and street is known. All geographical, architectural and chronological claims must be supported or explicitly classified as conjectural. Do not conflate Iasos with Issos, Bargylia, Ephesus or other sites.

## Give Antigravity this prompt
> You are the lead developer and digital heritage technical director for Iasos 150 CE. Read every Markdown attachment in this pack before implementing anything. In this first session, inspect the existing workspace and identify whether the project is new or existing; propose the repository structure, data acquisition plan and milestone baseline. Confirm the source status and enumerate blockers. Do not generate pretend survey data, unsubstantiated coordinates or ancient buildings from modern imagery. Use an explicitly provisional scene if original geospatial files are unavailable; make the missing data apparent and replaceable. Build a data-driven, local-metric React Three Fiber/Three.js TypeScript web application, with a walkable first-person city as the top priority. Preserve the archaeological evidence layer, reconstruction layer and uncertainty metadata separately. Work incrementally in a development branch; keep any existing production app untouched until review. Use IASOS_VISUAL_DIRECTION.md and VISUAL_TECHNIQUES.md as a targeted technique reference. Follow the acceptance gates in IASOS_QA_RELEASE.md; do not publish automatically. After each milestone report the playable preview, actual source materials, known uncertainties, test results, performance measurements, and remaining work.

## Read in this order
| Document | Role |
| --- | --- |
| IASOS_KICKOFF.md | Project prompt, scope, source-of-truth rules |
| IASOS_IMPLEMENTATION_PLAN.md | Architecture, phases, budgets, definition of done |
| IASOS_EVIDENCE_REGISTER.md | Research pack: verified references, provenance, historical claims and gaps |
| IASOS_TERRAIN_GIS.md | Map and elevation ingestion, coordinates, ancient shoreline, survey fallback |
| IASOS_MONUMENT_CATALOG.md | Landmark-by-landmark modeling brief, spatial and period rules |
| IASOS_VISUAL_DIRECTION.md | Scene-specific art and rendering choices; performance tiers |
| IASOS_WALKTHROUGH_UX.md | First-person navigation, interaction, accessibility and tours |
| IASOS_QA_RELEASE.md | Verification matrix, acceptance tests, release discipline |
| VISUAL_TECHNIQUES.md | Owner-supplied general catalog, unchanged in substance |

## Decisions already made
- **Historical target:** Antonine-era Iasos, circa 150 CE. It follows the Agora's documented 135–139 CE redevelopment; this is a useful working snapshot, not a claim that every contemporary work had been completed. See E01–E06 in the evidence register.
- **Visual target:** recently inhabited city, weathered but maintained stone and plaster, varied marble, roofs, courtyards, terraces and sea. Not spotless white fantasy architecture; not abandoned ruins in ancient mode.
- **Experience:** walking is required; aerial overview and boat-level viewing are complementary. Default to eye-level near the city entrance or Agora; this position must be collision-tested.
- **Engine:** React with TypeScript and React Three Fiber; offline asset processing and dataset import. WebGL2 baseline; desktop and mobile controls. Select compatible dependency versions based on the installed workspace, record them, and pin the lockfile.
- **Architecture:** exact footprints and survey-derived elevations where available; built form from evidence; conceptual masses visibly marked where not. No random city generator outside validated buildable zones.
- **Source rights:** research and inspect materials under their terms. Never republish scans, imagery, point clouds, photos, paper illustrations or textures without permission or a compatible license. No outreach, purchases, drone flights, or production publication without the owner's authorization.

## Start immediately without inventing facts
1. Obtain the publicly accessible papers and measured plans listed in the evidence register. Record access dates, exact pages and applicable rights. Inspect the building-specific figures, not solely abstracts.
2. Make a source manifest and per-component evidence register. Dig out the 2021 survey and the 2022 Bouleuterion raw files only by authorized channels. Their existence is reported but access is not established.
3. Implement the local-coordinate terrain pipeline and evidence overlays. Until a georeferenced base is validated, use a visibly marked prototype map, not a fabricated “accurate Iasos.”
4. Produce the Agora plus Bouleuterion vertical slice at eye level. Use the survey measurements as a reproducible validation case. When the terrain foundation is stable, extend walking routes district by district.
5. Load assets lazily, maintain an evidence/assumption inspector, and keep useful comparison screenshots. Don't wait for every city detail before delivering a tested private prototype.

## Out of scope for v1
Historical simulation of politics or economics, AI-generated NPC dialogue, combat, multiplayer, VR-only controls, a full Bronze Age-to-Byzantine timeline, interior access to every house, exact ancient population counts, automatic navigation in real Iasos, and public hosting. Preserve optional later extension points; don't implement them before walking, accuracy and performance are complete.
