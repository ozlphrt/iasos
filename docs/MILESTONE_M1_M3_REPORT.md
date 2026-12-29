# Iasos 150 CE — Milestone M1 (GLO-30 Fallback) & M3 (Vertical Slice) Report
**Date:** 26 December 2026 | **Branch:** `dev/m1-m3-vertical-slice`

## 1. Summary
Upgraded the spatial backbone from a synthetic prototype to real **Copernicus DEM GLO-30** satellite topography (`E16`, projected to **EPSG:32635 / UTM Zone 35N**) and elevated the **Roman Agora**, **Bouleuterion**, and **Aegean Sea** into the **M3 art-quality vertical slice**.

## 2. M1 Fallback Spatial Backbone (Copernicus GLO-30, E16)
- **Source acquired privately (gitignored `research/sources/raw/`):**
  - `E16_Copernicus_GLO30_N37_E027.tif` (34,497,652 bytes, SHA-256 `3aecaa74d2db4489b5207f2e37c57e533fa986ceb023090051a8ac9de0c143f8`).
  - Required COP-DEM-30 attribution recorded in [manifest.json](../research/sources/manifest.json) and [public-citations.json](../data/sources/public-citations.json).
- **Pure-Python ingestion (`scripts/ingest-copdem.py`):**
  - Decodes deflated Floating-Point Predictor-3 tiled GeoTIFFs directly with zero GDAL dependency.
  - Verified peninsula hillshade saved to `research/paradata/copdem_iasos_verify.png`, visually matched 1:1 against **E03 Fig. 1** (Masturzo 2013): Western Harbour V-bay, Western Mainland Promontory, low Agora civic saddle, 53.94 m Acropolis ridge, and open Eastern Harbour bay.
- **Spatial Reference upgraded to `calibrated_fallback` ([spatial-reference.json](../data/site/spatial-reference.json)):**
  - Projected CRS: **EPSG:32635 (UTM Zone 35N)**, Vertical Datum: **EGM2008**.
  - Origin (Agora civic saddle): `37.279900°N, 27.585200°E` → **`E = 551877.56 m, N = 4126083.80 m, DEM = 5.44 m`**.
  - Derived terrain grids:
    - `data/site/terrain-near.json` (128.9 kB raw, `X ∈ [-420, 420]`, `Z ∈ [-360, 660]`, 6 m sampling over 30 m native DSM).
    - `data/site/terrain-distant.json` (19.5 kB raw, `±3.6 km`, capturing Güllük Gulf and **Grion / Paşalı Dağı** up to **377.7 m**).
  - **Honest limitation:** 30 m DSM captures broad relief only; civic platforms (Agora, Bouleuterion, South Agora, Mausoleum, Harbour quays) are flattened analytically pending the 2021 photogrammetric survey (**E09**). Ocean depths are visual-only shoreline falloff, **not** hydrographic bathymetry.
- **Survey outreach draft prepared (NOT sent):** [SURVEY_REQUEST_DRAFT.md](../research/sources/SURVEY_REQUEST_DRAFT.md).

## 3. M3 Art-Quality Vertical Slice
- **Procedural PBR & Normal Map Kit ([proceduralMaterials.ts](../src/world/proceduralMaterials.ts)):**
  - 512×512 cached procedural kits with Sobel tangent-space normal maps (linear `NoColorSpace`), roughness maps, sRGB albedos: weathered ashlar limestone, polychrome marble paving, 20-flute column normal + drum seams, imbrex/tegula terracotta roof tiles, cedar timber grain, terrain micro-normal, and radial contact-AO discs.
- **Roman Agora ([AgoraComplex.tsx](../src/world/AgoraComplex.tsx)):**
  - Marble stylobates, instanced fluted columns (plinth + Attic torus base + tapered shaft + capital + contact AO), layered entablature (architrave + rose frieze + projecting cornice), exposed cedar portico ceiling beams, pitched terracotta roofs, limestone benches, corner plinths, and linen market stalls (non-blocking, hidden in Strict/Evidence modes).
- **Bouleuterion ([BouleuterionComplex.tsx](../src/world/BouleuterionComplex.tsx)):**
  - Preserves exact **E02 Table 1** spans: `k = 25.644 m`, `a = 1.614 m` (swung-open paneled cedar doors with bronze boss studs — walkable!), `c = 1.516 m` NE facade niche, `e = 2.798 m` straight horseshoe orchestra curb, `j = 11.051 m` NW wall span, plus speaker's bema, lion's-paw seat-end blocks (**E10 p. 2**), interior king-post roof trusses (`D` — hidden in Strict & Evidence modes), and warm interior bounce fill.
- **Aegean Sea Shader ([AegeanSea.tsx](../src/world/AegeanSea.tsx)):**
  - Lightweight custom GLSL shader with animated multi-directional wave normals, grazing Fresnel sky reflection, sun glint, bay shallow tinting, and horizon fog blending.
- **North-Up Map & Review Tools ([OrthoMapModal.tsx](../src/ui/OrthoMapModal.tsx)):**
  - Live **EPSG:32635 UTM 35N** coordinates alongside local `(X, Z, Y)` metres.
  - **N→S Elevation Cross-Section** profile (Mainland → Agora → 53.9 m Acropolis).
  - Quick-jump buttons for **Validation Shots A–F** and toggleable **10 m metric ground grid + E02 3D rulers**.

## 4. Verification Results
| Check | Result | Details |
| --- | --- | --- |
| `pnpm run validate:data` | **PASS (0 errors)** | 18 sources, 19 features, 10 waypoints, 3 assets, 7 decisions (`D01`–`D07`). |
| `pnpm test` (`vitest run`) | **PASS (18/18)** | Updated `DATA-02`, `GEO-01`, `GEO-03`, `GEO-04` (now includes `c = 1.516 m`), `GEO-05`, `WALK-01..07`. |
| `pnpm run typecheck` | **PASS (0 errors)** | Strict TypeScript check clean. |
| `pnpm run build` + `audit-dist.ts` | **PASS** | ~428 kB total gzipped (`index` 91.6 kB gz, `three` 333.6 kB gz, CSS 2.55 kB gz). Zero raw GeoTIFFs, PDFs, or secrets in `public/` or `dist/`. |

## 5. Next Steps
1. Open **http://localhost:5173/** to visually inspect the GLO-30 coastline, Grion horizon, Agora porticoes, Bouleuterion interior, Shots **A–F**, and the N→S elevation cross-section.
2. When ready: expand **M4** (detailed Theatre cavea/parodoi, East Gate, House of the Mosaics interior) or replace the 30 m DEM fallback once authorized **E09** 2021 photogrammetry / **E13** GIS vectors are received.
