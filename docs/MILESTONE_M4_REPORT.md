# Iasos 150 CE — Milestone M4 (City Expansion & Connected Routes) Report
**Date:** 26 December 2026 | **Branch:** `dev/m4-city-expansion`

## 1. Summary
Expanded the walkable **M3** vertical slice into a connected **M4** Roman peninsula over the **Copernicus GLO-30** (`E16`) fallback DEM, adding dedicated modular architecture and static colliders for the **Theatre**, **South Agora complex**, conditional **House of the Mosaics** (walkable 13 × 12 m peristyle with original procedural geometric mosaic), **peninsula walls & East Gate**, **Western/Eastern harbours**, **Mainland Roman Mausoleum**, **Aqueduct fragment**, **two-tone terrace housing**, and **7 connected public/interpretive routes**.

## 2. New M4 Modules & Features
- **Terrain-hugging pathways ([CityPathways.tsx](../src/world/CityPathways.tsx), [routes.json](../data/site/routes.json)):**
  - 7 connected routes (`route-civic-arrival`, `route-agora-bouleuterion` [evidenced], `route-agora-south`, `route-mosaics-terraces`, `route-east-gate-harbour`, `route-theatre-ascent`, `route-west-harbour`) sampled densely along `sampleTerrainHeight(x, z)`.
  - 16 approved dry-land safe waypoints ([waypoints.json](../data/site/waypoints.json)).
- **Theatre ([TheatreComplex.tsx](../src/world/TheatreComplex.tsx)):**
  - Perched on the eastern Acropolis slope (`orchestra = (192, 23.0, 280)`), facing east over the Eastern Harbour bay.
  - 14 semicircular seating tiers (`B` lower / `C` upper) with mid-level *diazoma* gap, stepped ashlar north/south *analemma* retaining walls, open walkable *parodoi*, and schematic Roman *proskenion* stage wall (`D`, hidden in Strict & Evidence modes).
- **South Agora Complex ([SouthAgoraComplex.tsx](../src/world/SouthAgoraComplex.tsx)):**
  - Colonnaded peribolos courtyard (`-6, 4.9, 66`) with Hecatomnid *distyle-in-antis* temple podium & two front columns.
  - Neutral debated label retained; **three Commodus-era southern exedrae (`I.Iasos 251`) explicitly excluded** from 150 CE (`D04`).
- **House of the Mosaics ([MosaicsHouseComplex.tsx](../src/world/MosaicsHouseComplex.tsx)):**
  - Conditional 2nd c. CE residence (`D06`) seated on a level `21.2 m` ashlar terrace pad `(34, 160)`.
  - Walkable **`2.0 m` north entry doorway** opening into the **`13 × 12 m` peristyle courtyard** paved with an **original procedurally synthesized Roman geometric rosette tesserae mosaic** (zero copied excavation photos — [proceduralMaterials.ts](../src/world/proceduralMaterials.ts)).
- **Fortifications, Harbours & Mainland ([FortificationsAndHarbours.tsx](../src/world/FortificationsAndHarbours.tsx)):**
  - Peninsula curtain walls + corner bastion towers + East Gate flanking towers (clear 12 m roadway, no medieval kastron/arch).
  - Western Harbour 55 m early-phase breakwater (`E11`), bollards, and 2 analogical coastal vessels (`D`, **no 12th–13th c. Byzantine tower**); Eastern Harbour natural bay landing apron.
  - Mainland Roman Mausoleum (`~40 × 48 m` enclosure, `~10 × 7 m` funerary podium — not a fish market!) and 5-pier northern aqueduct fragment.
- **Two-tone Domestic Terraces ([IasosWorld.tsx](../src/world/IasosWorld.tsx), [cityBlockouts.ts](../src/world/cityBlockouts.ts)):**
  - Instanced warm lime plaster + ochre houses anchored into sloped GLO-30 terraces, excluded from all monument footprints and interpretive route corridors.
- **North-Up Coverage Map & Guided Tour ([OrthoMapModal.tsx](../src/ui/OrthoMapModal.tsx)):**
  - Draws all 7 connected routes (solid = evidenced, dashed = interpretive), dotted `BUILDABLE_ZONES`, live feature/route coverage summary, and a **7-stop Short Guided Tour**.

## 3. Automated QA Verification (Gate G4)
| Check | Result | Details |
| --- | --- | --- |
| `pnpm run validate:data` | **PASS (0 errors)** | 18 sources, 19 features, 16 waypoints, 3 assets, 8 decisions (`D01`–`D08`). |
| `pnpm test` (`vitest run`) | **PASS (22/22)** | Added `G4-COVERAGE`, `WALK-M4-MOSAICS` (doorway walk + wall block), `WALK-M4-THEATRE`, and `WALK-M4-EASTGATE`. |
| `pnpm run typecheck` | **PASS (0 errors)** | Strict TypeScript check clean. |
| `pnpm run build` + `audit-dist.ts` | **PASS** | ~432 kB total gzipped (`index` 95.6 kB gz, `three` 333.6 kB gz, CSS 2.55 kB gz); zero restricted files, raw paths, or secrets in `public/` or `dist/`. |

## 4. Next Steps
Refresh **http://localhost:5173/** and try **Map → Short Guided Tour** (stops `1`–`7`). Next milestone options: **M5/M6** (refined coastal comparison, Evidence Mode polish, automated Playwright browser suite, and final v1 handoff report) or visual tuning after your walkthrough feedback.
