# Visual Overhaul Pass 2 & Satellite Calibration Report

Date: 2026-12-26  
Branch: `dev/visual-overhaul-p1`

## 1. Visual Defects Fixed (User Screenshots)
- **Stretched & blocky "1980s maze game" textures (`media_1798307739799_faf137e8.jpg`):**
  - Replaced box-stretched UV mapping with dominant-axis world-space box-projection UVs (`applyWorldBoxPBR`) + macro stone weathering patina + screen-space micro-bump relief in [proceduralMaterials.ts](file:///c:/Users/ozalp/Code/AntiGravity/Iasos/src/world/proceduralMaterials.ts).
  - Rebuilt Carian isodomic ashlar limestone (varied stretcher/header courses, thin `1.25 px` dry-laid joints), added dedicated sunlit Roman limestone flagstone road paving (replacing dark stretched planks), honed travertine trim, and coffered Mediterranean cedar portico soffits.
  - Upgraded domestic facades to `512 × 512` weathered lime plaster with corner quoins, stone stringcourse, and realistic smaller shuttered windows; softened terracotta roof saturation.
- **Coplanar z-fighting seams (`media_1798307868003_49d9941a.jpg` & `media_1798307563650_7e1ec4b8.jpg`):**
  - Agora rear stoa walls strictly stacked between stylobate top (`+0.30`) and architrave underside (`+5.07`), with proudly stepped stylobate (`±24.12`), architrave (`±24.10`), frieze (`±24.18`), and cornice (`±24.44`) eliminating both top and bottom z-fighting combs.
  - Bouleuterion floor inset cleanly inside perimeter walls; wrapping cornice seated above wall top.
  - Harbour quays seated directly in deep water on the real shoreline (`y = -3.2 .. +1.35`), with landward aprons kept cleanly behind quay decks.
- **Pixelated bay coastline, striped sea & chalky sky (`media_1798307425669_ce4f79d1.jpg`):**
  - Replaced diagonal `sin*cos` water waves with 6 irrational-angle domain-warped wave octaves and delicate fBM-broken wispy surf in [AegeanSea.tsx](file:///c:/Users/ozalp/Code/AntiGravity/Iasos/src/world/AegeanSea.tsx).
  - Replaced chalky `<Sky>` with a custom Mediterranean Atmospheric SkyDome shader with Mie solar halo and subtle cirrus clouds in [SceneLighting.tsx](file:///c:/Users/ozalp/Code/AntiGravity/Iasos/src/world/SceneLighting.tsx).
  - Upgraded [TerrainSurface.tsx](file:///c:/Users/ozalp/Code/AntiGravity/Iasos/src/world/TerrainSurface.tsx) with 4-scale procedural grain, analytical `dFdx/dFdy` relief bump, and authentic Carian olive/sage maquis biomes.
- **City walls sinking, house/wall clipping & floating houses (`media_1798307563650_7e1ec4b8.jpg`, `media_1798307631240_5b5aadce.jpg`, `media_1798307665195_4f4a6b76.jpg`):**
  - Added `createTerrainConformingWallGeometry` in [architecturalGeometries.ts](file:///c:/Users/ozalp/Code/AntiGravity/Iasos/src/world/architecturalGeometries.ts) anchored `4.5 m` deep and following terrain height with a raised outer parapet and 18 pitched-roof bastion towers.
  - Mounted every seeded hillside house on a dressed-stone retaining terrace plinth spanning `[minCornerY - 2.2, maxCornerY + 0.35]` with eave cornice, pitched terracotta roof, and side annex wing; enforced strict wall/house/tree clearance checks in `GEO-05`.
  - Added ~430 olive/cypress trees (strictly clear of walls & houses) and ~580 instanced limestone boulders & maquis shrubs.
- **Monument rebuilds:**
  - **Theatre ([TheatreComplex.tsx](file:///c:/Users/ozalp/Code/AntiGravity/Iasos/src/world/TheatreComplex.tsx)):** fixed orientation inversion (cavea climbs SW uphill toward Acropolis; two-story colonnaded Roman *scaenae frons* faces NE over Eastern Harbour), added 14 dual-mesh shadow-riser + travertine-tread tiers, mid-level *diazoma*, 5 radial *klimax* stairways, curving outer *peribolos* wall, and 4-step ascending *analemma* walls.
  - **Agora ([AgoraComplex.tsx](file:///c:/Users/ozalp/Code/AntiGravity/Iasos/src/world/AgoraComplex.tsx)):** added monumental North Propylon entrance portico and coffered cedar ceiling soffits.
  - **South Agora ([SouthAgoraComplex.tsx](file:///c:/Users/ozalp/Code/AntiGravity/Iasos/src/world/SouthAgoraComplex.tsx)):** veined marble court, sloped shed portico roofs, classical temple pediment & gable roof (Commodus exedrae remain excluded).
  - **House of the Mosaics ([MosaicsHouseComplex.tsx](file:///c:/Users/ozalp/Code/AntiGravity/Iasos/src/world/MosaicsHouseComplex.tsx)):** 4 inward-sloping shed terracotta roofs draining into the *impluvium*, domestic plaster facades, and column bases/capitals.
  - **Harbours & Mausoleum ([FortificationsAndHarbours.tsx](file:///c:/Users/ozalp/Code/AntiGravity/Iasos/src/world/FortificationsAndHarbours.tsx)):** lofted curved Roman *oneraria* merchant hulls with billowing linen sails, Western Harbour landing steps/warehouse/amphorae, and marble-paved pitched-roof Mainland Mausoleum.

## 2. Satellite Coastline & Archaeological Placement Audit
Cached OpenStreetMap Bing-traced coastline (`way 4519499` + `way 183317012`, 137 vertices, ODbL) in [osm-coastline-iasos.json](file:///c:/Users/ozalp/Code/AntiGravity/Iasos/data/site/osm-coastline-iasos.json) and rasterized it over Copernicus DEM GLO-30 (`E16`) via [ingest-copdem.py](file:///c:/Users/ozalp/Code/AntiGravity/Iasos/scripts/ingest-copdem.py), centered at the true Agora plaza **`37.279420°N, 27.584050°E`** (`EPSG:32635 E=551775.94, N=4126029.91, DEM=3.47 m`), expanded to `X ∈ [-420, 540], Z ∈ [-360, 780]`:

| Monument | Local `(X, Z)` | DEM Elev | Reference |
|---|---|---|---|
| Agora | `(0, 0)` | `3.47 m` (pad `4.5 m`) | E03 Fig. 1 #1, E10 #5 |
| Bouleuterion | `(0, 37.5)` | `3.17 m` (pad `4.65 m`) | E02 Table 1, OSM `way 361334801` |
| South Agora | `(15, 80)` | `4.45 m` (pad `4.9 m`) | OSM `way 1121374988`, E03 Fig. 1 #2 |
| Theatre | `(201, 150)` | `33.95 m` (pad `30.0 m`) | OSM `way 361123361`, E10 #13 |
| East Gate | `(286, 20)` | `3.98 m` | OSM `way 183317014`, E10 #10 |
| Acropolis Summit | `(148, 284)` | `53.86 m` | GLO-30 + OSM `way 183317011` |
| House of the Mosaics | `(207, 517)` | `23.97 m` (pad `23.5 m`) | OSM `node 12402043501`, E10 #17 |
| Demeter & Kore | `(165, 576)` | `11.55 m` | OSM `node 12402043502`, E10 #19 |
| Western Breakwater (150 CE) | `(54, 615)` | `-2.22 m` (sea) | OSM `way 361080036`, E11 |
| Byzantine Sea Tower (Evidence only) | `(27, 614)` | excluded in 150 CE | OSM `way 361079721`, E11 |
| Western Harbour Quay | `(-71, 110)` | waterline `x = -67 m` | OSM `way 4519499`, E11 |
| Eastern Harbour Quay | `(385, 25)` | waterline `x = +385 m` | OSM `way 4519499`, E11 |
| Mainland Mausoleum | `(-112, -261)` | `2.67 m` (pad `2.8 m`) | OSM `way 1165379133`, E03 #3, E10 #3 |
| Northern Aqueduct | `(-78, -295)` | `2.64 m` | E10 #1, E15 |

Attribution note: Coastline © OpenStreetMap contributors (ODbL, Bing satellite trace); elevation © DLR / Airbus Copernicus DEM GLO-30. Ocean depths remain visual-only shoreline falloff, NOT hydrographic bathymetry.

## 3. WASD Controls Upgrade
- Walk speed increased `1.55 → 4.2 m/s`, sprint speed `2.55 → 8.5 m/s` ([collisionEngine.ts](file:///c:/Users/ozalp/Code/AntiGravity/Iasos/src/navigation/collisionEngine.ts)).
- `A`/`D` (and Left/Right arrows) now smoothly turn the camera heading (`85°/s`) paired with a gentle lateral step (`0.35`) so one-handed `WASD` steering feels responsive while preserving free mouse-drag/pointer-lock look ([PlayerController.tsx](file:///c:/Users/ozalp/Code/AntiGravity/Iasos/src/navigation/PlayerController.tsx)).
