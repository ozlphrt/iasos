# Iasos · Circa 150 CE — Evidence-Based Reconstruction

An interactive, local-metric **first-person 3D web reconstruction** of ancient **Iasos** (near modern Kıyıkışlacık, Milas, Türkiye) at approximately **150 CE**, following the dated Antonine redevelopment of the Agora (135–139 CE). Built with React 19, TypeScript, Vite, Three.js (`@react-three/fiber`, `@react-three/drei`), Zustand, and Zod.

> **Important provenance note:** Raw 2021 aerial photogrammetry (`E09`), raw `E02` laser/photogrammetry scans, and excavation GIS vectors (`E13`) have **not** been obtained. Topography uses the open-data **Copernicus DEM GLO-30** (`30 m` native resolution, `EPSG:32635` UTM Zone 35N) as a **calibrated fallback** for broad peninsula relief and horizon mountains, with localized analytic flattening on civic platforms. Ocean seabed depths are visual-only shoreline falloff — **not** hydrographic bathymetry.

---

## Quick Start

```powershell
pnpm install
pnpm run dev            # Development server (http://localhost:5173/)
pnpm run validate:data  # Validate sources, schemas, phases, and rights constraints
pnpm test               # Run Vitest QA suite (26 tests)
pnpm run typecheck      # Strict TypeScript check
pnpm run build          # Typecheck + production bundle + dist/ security/subpath audit + build-manifest.json
pnpm run preview        # Serve production dist/ locally (http://localhost:4173/)
```

---

## Controls

### Desktop
| Input | Action |
| --- | --- |
| `W / A / S / D` or Arrow keys | Walk (diagonal speed normalized, fixed 60 Hz collision) |
| Mouse drag (or double-click for Pointer Lock) | Look around (`±85°` pitch clamp) |
| `Esc` | Release Pointer Lock / pause without drift |
| `Shift` | Optional faster walk (~2.5 m/s) |
| `T` | Toggle **~150 CE** ↔ **Evidence Mode** (same origin) |
| `E` | Open/close nearest monument **Source Card** |
| `M` | Open/close **North-up Orthographic Map**, **Cross-Section**, **Guided Tour**, & **Shots A–F** |
| `R` | Return to nearest safe waypoint |
| Click any monument | Inspect metadata, measured spans, confidence A–D & citations |

### Touch / Mobile
- Left thumb pad: virtual movement joystick.
- Right thumb pad: look drag (simultaneous multi-touch supported).
- Alternative tap-to-teleport **Short Guided Tour** & waypoint buttons inside **Map (`M`)**.

---

## Confidence Classification (`A`–`D`)
Applied separately to geometry, materials, dating, function, and accessibility:
- **A · Measured** — Directly measured from source & frame (e.g., `E02` Table 1 Bouleuterion spans: `k = 25.644 m`, `a = 1.614 m`, `e = 2.798 m`, `j = 11.051 m`, `c = 1.516 m`).
- **B · Supported reconstruction** — Well-supported by site-specific archaeology and phase.
- **C · Plausible comparison** — Informed by regional Carian/Roman comparanda; not directly attested at Iasos.
- **D · Hypothetical/unknown** — Schematic/conjectural (e.g., Bouleuterion timber roof, seeded terrace houses). Hidden in **Strict Mode**.

---

## Key Features & Chronology Discipline
- **Target snapshot (~150 CE):** Includes the 136/7 CE & 138/9 CE Agora east stoa redevelopment (`E03`). Excludes securely post-150 CE phases: **Commodus exedrae** (`I.Iasos 251`), **Christian basilicas (5th–6th c.)**, **Byzantine western harbour tower (12th–13th c., `E11`)**, and **medieval acropolis kastron** (shown only as wireframe outlines in **Evidence Mode**).
- **Debated & conditional items:** `south-agora` uses a neutral debated label (`D04`). `mosaics-house` (with an **original procedurally synthesized** geometric mosaic) and funerary `mausoleum-fish-market` (never "fish market") carry explicit `conditionalInclusion` flags (`D06`).
- **Local-metric frame:** `+X` east, `+Y` up, `-Z` north, metres. Origin anchored at `37.279900°N, 27.585200°E` → **EPSG:32635** `E = 551877.56 m, N = 4126083.80 m, DEM = 5.44 m (EGM2008)`.
- **Built-in Profiler (`PERF-01`):** Open **Settings → Run 60s / Quick 15s PERF-01 Trail** to measure median ms, p95 ms, avg FPS, draw calls, and triangles.

---

## Documentation & Attribution
- Specifications: `docs/IASOS_*.md` and root `VISUAL_TECHNIQUES.md`
- Source manifest & checksums: `research/sources/manifest.json` (private raw PDFs/GeoTIFFs live in gitignored `research/sources/raw/` and are **never** bundled into `dist/`)
- Paradata decision log (`D01`–`D09`): `research/paradata/DECISIONS.md` and `data/paradata/decisions.json`
- Release verification report: `docs/QA_RELEASE_REPORT.md`
- **DEM Attribution:** Contains modified Copernicus DEM data (`E16`, GLO-30 tile `N37_00_E027_00`), © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, used under the COP-DEM-30 license.
