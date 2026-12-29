# Iasos 150 CE — QA Verification & Private v1 RC Release Report
**Date:** 26 December 2026 | **Branch:** `dev/m5-m6-v1-rc` | **Version:** `0.1.0`  
**Deployment posture:** **PRIVATE LOCAL BUILD ONLY** — no public repository push or production deployment performed.

---

## 1. Gate Summary (`G0`–`G7`)

| Gate | Status | Verified Evidence |
| --- | --- | --- |
| **G0 Sources** | **PASS** | 18 sources (`E01`–`E18`) validated in [manifest.json](../research/sources/manifest.json); raw PDFs (`E02`, `E03`, `E10`, `E11`) and raw GeoTIFF (`E16`) kept in gitignored `research/sources/raw/` with SHA-256 checksums. Zero restricted sources bundled. |
| **G1 Spatial** | **PASS (Fallback 30 m DEM)** | Real **Copernicus GLO-30** (`E16`, tile `N37_00_E027_00`) projected to **EPSG:32635** (`origin = 551877.56 E, 4126083.80 N, DEM = 5.44 m EGM2008`). Round-trip test `GEO-01` accurate to `< 1e-5 m`. Visual hillshade matches **E03 Fig. 1**. *Horizontal RMSE remains `null` pending survey checkpoints (`E09`/`E13`).* |
| **G2 Monument slice** | **PASS** | `E02` Table 1 Bouleuterion spans verified by `GEO-04` within `0.001 m`: `k = 25.644 m` (laser `25.662 m`), `a = 1.614 m`, `c = 1.516 m`, `e = 2.798 m`, `j = 11.051 m`. Separate `C`/`D` upper walls and roof layers toggle cleanly. |
| **G3 Interaction** | **PASS (automated)** | Fixed 60 Hz kinematic capsule controller passes `WALK-01`, `WALK-02` (Bouleuterion `a = 1.614 m`), `WALK-04` (diagonal normalization & wall block), `WALK-05` (slope limits), `WALK-06` (sea boundary), `WALK-07` (atomic layer swap), `WALK-M4-MOSAICS` (`2.0 m` doorway), `WALK-M4-THEATRE`, and `WALK-M4-EASTGATE`. *Manual desktop/mobile walkthrough pending user device run.* |
| **G4 Expanded city** | **PASS** | All 19 catalog features have valid phase intervals, zero post-150 CE leakage (`G4-COVERAGE`), 7 connected routes, 16 dry-land waypoints, and deterministic two-tone terrace houses strictly inside `BUILDABLE_ZONES` (`GEO-05`). |
| **G5 Rendering** | **PASS (automated + build)** | 512×512 procedural PBR + Sobel tangent-space normal maps (proper sRGB albedo / linear normal & roughness), instanced columns/houses/trees, custom GLSL Aegean Sea shader with shallow-bay caustics (Balanced/High) & lighting presets (`daylight` default / `late_afternoon`), and reproducible **60 s / 15 s `PERF-01` camera trail** profiler in Settings. |
| **G6 Comparison** | **PASS** | Shared world origin across `roman_150ce` ↔ `evidence_now` (`T` hotkey or HUD button), explicit non-photogrammetry disclaimer banner in Evidence Mode, A–D confidence overlays (color + accessible patterns), Strict mode (hides `D`), and shoreline scenario toggle (`0.0 m` approx. / `±0.6 m` uncertainty ribbon / `-0.5 m` test). |
| **G7 Release** | **PASS** | `tsc --noEmit` (0 errors), `vitest run` (**26/26 passed**), `vite build` with relative subpath base `./` (`BUILD-02`), `audit-dist.ts` passed (`SEC-01` / `DATA-07`), and `dist/build-manifest.json` generated with SHA-256 checksums. |

---

## 2. Automated Verification Run Output
- `pnpm run validate:data`: **PASS (0 errors)** — `18 sources, 19 features, 16 waypoints, 3 assets, 9 decisions` (`D01`–`D09`).
- `pnpm test` (`vitest run`): **PASS — 4 test files, 26/26 tests in 2.68 s**:
  - `tests/data-validation.test.ts` (9/9): `DATA-01..07`, `SEC-01`, `G4-COVERAGE`
  - `tests/geometry-spatial.test.ts` (4/4): `GEO-01`, `GEO-03`, `GEO-04`, `GEO-05`
  - `tests/walk-navigation.test.ts` (9/9): `WALK-01`, `WALK-02`, `WALK-04`, `WALK-05`, `WALK-06`, `WALK-07`, `WALK-M4-MOSAICS`, `WALK-M4-THEATRE`, `WALK-M4-EASTGATE`
  - `tests/release-gates.test.ts` (4/4): `UX-01/02/04`, `PERF-01-MATH`, `PERF-02`, `BUILD-02`
- `pnpm run typecheck` (`tsc --noEmit`): **PASS (0 errors)**.
- `pnpm run build` + `audit-dist.ts`: **PASS** — `5 files, 1,577,525 bytes uncompressed (~435 kB gzipped)`, relative subpath base `./`.

### Build Manifest (`dist/build-manifest.json`)
| File | Bytes | SHA-256 (prefix) |
| --- | ---: | --- |
| `index.html` | 666 | `9742bb732c25a166` |
| `assets/index-DOEtWyeu.css` | 9,491 | `79952eb54f479f0f` |
| `assets/react-BHAv26gC.js` | 316 | `5b30048dcbef4173` |
| `assets/index-DmIGGhoh.js` | 360,485 | `c5c5657a9e7ac92e` |
| `assets/three-thrhE2J_.js` | 1,206,567 | `a2f9e3e6d821b9b7` |

---

## 3. Unverified Manual / Hardware Checks (Transparent Gaps)
1. **Live GPU browser smoke test & 60 s `PERF-01` trace:** Automated Chrome DevTools remote debugging was unavailable in this session (`DevToolsActivePort` ENOENT). Run **Settings → Run 60s PERF-01 Trail** at http://localhost:5173/ (or `pnpm run preview`) to log actual hardware median/p95 ms, draw calls, and triangles.
2. **Physical mobile devices:** Test real **iOS Safari** and **Android Chrome** dual-touch controls, rotation, and WebGL context recovery.
3. **Survey-grade geospatial registration:** Replace the **Copernicus GLO-30** `30 m` fallback once authorized `E09` (2021 photogrammetry/DTM) and `E13` (Spanu 2014 GIS) are acquired using [SURVEY_REQUEST_DRAFT.md](../research/sources/SURVEY_REQUEST_DRAFT.md).
4. **Specialist publications still unacquired:** `E01`/`E12`/`E14`/`E15` (DNS outage), `E04` (Agora marble orders), `E05`/`E06` (Thiasos excerpts), `E07` (South of Agora volume), and `E08` (fortifications monograph).

---

## 4. Final Sign-Off Checklist ([IASOS_QA_RELEASE.md](IASOS_QA_RELEASE.md) §7)
- **Is the city recognizably and spatially Iasos?** **Yes** — real Copernicus GLO-30 peninsula, Western Harbour V-bay, Eastern Harbour bay, Acropolis ridge (`53.94 m`), and Grion horizon (`377.7 m`), visually matched to `E03 Fig. 1`.
- **Is the Roman snapshot coherent, major monuments backed by archaeology, and missing data clearly identified?** **Yes** — circa 150 CE post-Agora redevelopment; Commodus exedrae, basilicas, Byzantine tower, and medieval castle excluded; missing `E09`/`E04`/`E08` and conditional 2nd c. CE items explicitly flagged.
- **Can a normal visitor walk and look around from human scale on desktop and touch without falling or getting stuck?** **Automated pass (`WALK-01..07`, `WALK-M4-*`); physical device walkthrough pending.**
- **Are visual techniques selected and profiled rather than all enabled?** **Yes** — Core PBR/normal/roughness/instancing + lightweight GLSL water + built-in `PERF-01` trail; bloom/volumetrics/SSGI/clouds deferred.
- **Can a domain reviewer trace each meaningful choice back to evidence or a documented hypothesis?** **Yes** — per-attribute A–D confidence, Source Card citations, `research/sources/manifest.json`, and paradata decisions `D01`–`D09`.
- **Is the delivery private, reproducible, and freely usable by the owner within source permissions?** **Yes** — local branch `dev/m5-m6-v1-rc`, pinned `pnpm-lock.yaml`, zero restricted PDFs/GeoTIFFs in `dist/`, no public push.
