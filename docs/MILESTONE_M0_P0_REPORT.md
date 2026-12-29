# Iasos 150 CE — Milestone M0 & P0 Report
**Date:** 26 December 2026 | **Branch:** `dev/m0-p0-baseline` (`main` untouched at spec import commit `aac9b18`)

## 1. Summary
Completed **M0 (Research intake & repository baseline, Gate G0)** and **P0 (Provisional walkable prototype & M2 Agora/Bouleuterion anchor)**. The application is a local-metric Vite + React 19 + TypeScript + Three.js (`@react-three/fiber` / `@react-three/drei`) + Zustand + Zod web app with a deterministic 60 Hz kinematic capsule walk controller, E02-anchored Bouleuterion geometry, procedural PBR materials, North-up orthographic map, A–D confidence overlays, strict mode, and ~150 CE vs. Present Evidence comparison mode.

> **Important accuracy note:** Raw 2021 photogrammetric survey files (`E09`), raw `E02` laser/photogrammetric meshes, and the `E16` Copernicus GLO-30 DEM tile have **not** been obtained. Site placement and terrain relief are explicitly marked **provisional** in data, UI banner, HUD badge, and map modal.

## 2. How to Run the Playable Preview
```powershell
pnpm install
pnpm run dev        # Development server (http://localhost:5173)
pnpm run build      # Typecheck + production build + distribution rights/secrets audit
pnpm run preview    # Serve production dist/ locally (http://localhost:4173)
```

Verification commands:
```powershell
pnpm run validate:data
pnpm test
pnpm run typecheck
```

## 3. Source Intake & SHA-256 Verification (Gate G0)
All 18 sources (`E01`–`E18`) are tracked in [manifest.json](../research/sources/manifest.json). Downloaded PDFs are stored strictly in gitignored `research/sources/raw/` and are **never** committed or bundled into `public/` or `dist/`.

| Source | Status | Bytes | SHA-256 (first 16) | Verified Figures / Findings |
| --- | --- | ---: | --- | --- |
| **E02** Pehlivan, Baldıran & Pehlivan 2022 (*GRID* 5/1) | `acquired_private` | 1,104,505 | `37727e213e0c7ac2` | Inspected PDF pp. 7–11: Fig. 4 (`+0.65 m` plan, North arrow `K`, `0–5 m` bar) and all 12 Table 1 spans (`a`–`k` incl. Turkish dotless `ı`): **`k = 25.644 m`** (laser `25.662 m`, Δ `0.018 m`), **`a = 1.614 m`**, **`e = 2.798 m`**, **`j = 11.051 m`**. |
| **E03** Fabiani & Nafissi 2023 (*Thiasos* 12) | `acquired_private` | 1,648,752 | `03d9f494043ad5d3` | Inspected PDF pp. 5–7: Fig. 1 (Masturzo 2013 peninsula plan, no numeric scale bar/CRS) and pp. 369–371 confirming Agora east stoa dedications (**136/7 CE Hadrian**, **138/9 CE Antoninus Pius**), *I.Iasos* 251 **Commodus** exedrae (excluded from 150 CE), and debated Artemis Astias attribution. |
| **E10** Turkish Museums Iassos Guide PDF | `acquired_private` | 9,642,936 | `929f02b341b88aaa` | Inspected text pp. 1–2: visitor legend items `1`–`22` and 4th c. BCE → 1st c. CE Bouleuterion summary. Not survey geometry. |
| **E11** Baldıran & Görgülü 2023 (*Höyük* 12) | `acquired_private` | 2,884,527 | `632abad93ebf2a21` | Inspected pp. 1–5 (pp. 157–161): Western Harbour ~575 m length, ~100,000 m² basin, narrowed entrance ~54 m, eastern breakwater ~55 m above water / ~65 m seabed; standing Byzantine harbour tower dated **12th–13th c. CE** (excluded from 150 CE). |
| **E18** `VISUAL_TECHNIQUES.md` | `local_spec` | 19,581 | `9ed5e363d6750c99` | Project rendering reference (not archaeological evidence). |
| **E01, E12, E14, E15** (`iasoskazisi.selcuk.edu.tr`) | `unreachable_dns` | — | — | DNS failed on 2026-12-26; no external outreach sent. |
| **E04–E07, E13** | `restricted_403` | — | — | Requires manual browser download / institutional access. |
| **E08, E09, E16** | `not_acquired` | — | — | Highest-impact missing inputs: 2021 photogrammetric survey (`E09`), fortifications monograph (`E08`), GLO-30 tile (`E16`). |
| **E17** `londoncharter.org` | `timeout` | — | — | Standard already summarized in spec pack. |

## 4. Paradata & Known Uncertainties
Recorded in [DECISIONS.md](../research/paradata/DECISIONS.md) and [decisions.json](../data/paradata/decisions.json) (`D01`–`D06`):
- **D01:** ~150 CE Antonine target post-136/7 & 138/9 CE Agora east stoa dedications.
- **D02:** Provisional local-metric frame (`originEasting/Northing/Elevation = null`).
- **D03:** `bouleuterion` ground footprint/doorway anchored to `E02` Table 1; upper walls & timber roof isolated as `C`/`D` (hidden in Strict & Evidence modes).
- **D04:** `south-agora` uses neutral debated label; Commodus exedrae omitted.
- **D05:** Christian basilicas (5th–6th c.), Byzantine western harbour tower (12th–13th c.), and medieval acropolis kastron excluded from 150 CE view and shown only as wireframe outlines in Evidence Mode.
- **D06:** `mosaics-house` and `mausoleum-fish-market` marked `conditionalInclusion: true`; Balık Pazarı strictly labeled as funerary Roman mausoleum.

## 5. Automated Verification Results
| Check | Result | Details |
| --- | --- | --- |
| `pnpm run validate:data` | **PASS (0 errors)** | 18 sources, 19 features, 10 waypoints, 3 assets, 6 decisions validated; 1 expected warning (`GEO-PROVISIONAL`). |
| `pnpm test` (`vitest run`) | **PASS (18/18)** | `data-validation.test.ts` (8/8), `geometry-spatial.test.ts` (4/4), `walk-navigation.test.ts` (6/6) in 837 ms. |
| `pnpm run typecheck` (`tsc --noEmit`) | **PASS (0 errors)** | Strict TS mode enabled. |
| `pnpm run build` + `audit-dist.ts` | **PASS** | `dist/` built in 6.54 s (`index.html` 0.66 kB, CSS 2.41 kB gz, app JS 47.50 kB gz, Three/R3F chunk 327.90 kB gz). Zero restricted files, raw paths, or secrets in `public/` or `dist/`. |
| Live Browser Smoke Test (`http://localhost:4173`) | **BLOCKED (env)** | Chrome remote debugging was not active (`DevToolsActivePort` ENOENT). Run `pnpm run preview` manually or enable `chrome://inspect/#remote-debugging` to complete interactive visual inspection. |

### Issues Caught & Fixed During QA
1. **`DATA-01` strictness:** Hardened `validateDatasetBundle` so every `measuredSpan` with confidence `A` and every component with `geometryConfidence === 'A'` checks its own linked source(s) for non-empty `urlOrRef` and `pageOrFigure`.
2. **`GEO-03` shoreline clearance:** Caught `wp-harbour-east` sitting at `y = -0.04 m` inside the carved eastern bay; relocated to `(56, 2.66, -8)` on dry land and aligned the eastern quay apron to `x = 61`.

## 6. Remaining Work / Next Milestones
1. **Live Visual Smoke Verification:** Run `pnpm run preview` in a WebGL2 browser (or enable Chrome remote debugging) to visually inspect eye-level Agora/Bouleuterion framing, shadows, HUD layout, and mobile touch behavior.
2. **M1 Georeferencing Upgrade:** Acquire `E16` Copernicus GLO-30 tile (fallback broad relief) and pursue authorized access to `E09` (2021 105-ha photogrammetry/DTM/GIS) and `E13` (Spanu 2014). Populate real UTM 35N control points, compute holdout RMSE, and lift the provisional notice only after verification.
3. **M3 Art-Quality Vertical Slice:** Upgrade Agora and Bouleuterion from procedural primitives to beveled, trim-sheeted architectural modules with baked AO/indirect light bounce and fixed validation shots A–G per [IASOS_VISUAL_DIRECTION.md](IASOS_VISUAL_DIRECTION.md).
4. **M4/M5 Full City & Performance Profiling:** Acquire `E04` (Agora marble), `E07` (South of Agora), `E08` (fortifications), refine Theatre & residential terraces, capture 60-second `PERF-01` traces on desktop & physical mobile Safari/Chrome.
