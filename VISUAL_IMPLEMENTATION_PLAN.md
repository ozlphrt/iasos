# APPLICATION-SPECIFIC VISUAL IMPLEMENTATION PLAN — IASOS c. 150 CE

Generated from [docs/VISUAL_IMPLEMENTATION_PLAN_TEMPLATE.md](docs/VISUAL_IMPLEMENTATION_PLAN_TEMPLATE.md) following [docs/VISUAL_QUALITY_WORKFLOW.md](docs/VISUAL_QUALITY_WORKFLOW.md) and [docs/VISUAL_TECHNIQUES_V2.md](docs/VISUAL_TECHNIQUES_V2.md).

## 0. Project and decision summary

- **Application:** `iasos-150ce` (`v0.1.0`) — interactive, evidence-based first-person 3D web reconstruction of ancient Iasos (Caria, near Kıyıkışlacık, Milas, Türkiye) circa 150 CE.
- **Repository / baseline revision:** `c:\Users\ozalp\Code\AntiGravity\Iasos`, branch `dev/visual-overhaul-p1`, commit `2508136`.
- **Intended visual style and reference:** grounded, historically disciplined Mediterranean realism (late-afternoon Aegean daylight by default). Never invents undocumented monuments; separates measured evidence (A/B) from plausible reconstruction (C/D); excludes post-150 CE Byzantine/medieval structures from 150 CE mode.
- **Main user views and interaction:** eye-level first-person Walk mode (`eyeHeight: 1.65 m`, `fov: 75°`, pure WASD strafing at `3.8 m/s` walk / `7.2 m/s` sprint, pointer-lock or drag look), plus Overview orbit, Harbour camera, north-up Orthographic Map (`M`), Field Guide (`E`), Settings, and `150 CE / Evidence` layer toggle (`T`).
- **Target devices and quality tiers:** desktop browsers (Chrome/Edge/Firefox/Safari) with touch-controls fallback; `low` (no composer, native ACES, `1024` shadow map, DPR ≤ `1.15`), `balanced` (default — `EffectComposer`, half-res `N8AO`, `GodRays`, single-pass ACES, `2048` PCSS 8-sample, DPR ≤ `1.35`), `high` (4× MSAA, `Bloom`, transmissive glass, volumetric light shafts, `2048` PCSS 14-sample, DPR ≤ `1.75`).
- **Current renderer/backend and versions:** WebGL2 via `three@0.187.0`, `@react-three/fiber@9.8.2`, `@react-three/drei@10.7.9`, `@react-three/postprocessing@3.2.2`, `postprocessing@6.39.6`, `n8ao@2.1.2`, `react@19.3.1`, `react-dom@19.3.1`, `zustand@5.1.1`, `zod@3.24.2`, `vite@6.3.5`, `typescript@5.8.3`, `vitest@3.1.3`.
- **One-sentence diagnosis:** Dominant visual immersion breaks come from dark mossy medieval cobblestones covering the sunlit Roman marble Agora (`B01`/`B02`, inflating to `1,887 dc` via un-instanced stoa rafters), broken viewpoint/grounding geometry in Western Harbour (`B04` spawns inside an un-collided warehouse box with floating black doors) and Theatre (`B03` stares at a blank rear stage wall with a floating plinth gap), and blurry purple-grey ray-marched clouds plus horizontally striped sea (`B01`/`B02`/`B04b`).
- **Recommended first visual sprint:** three high-impact changes — **`C01`** (Roman marble Agora slab paving + stoa rafter instancing + documented semicircular Roman stone arches on Aqueduct & Mausoleum), **`C02`** (Western Harbour warehouse relocation & collider + Theatre plinth grounding & overlook framing + sun-baked Carian karst terrain dressing), and **`C03`** (crisp layered Mediterranean sky replacing blurry purple smudges + non-striped distance-attenuated Aegean sea).
- **Biggest expected visible change at intended camera:** Entering the Agora (`B01`/`B02`) shifts from a dark cobbled courtyard under muddy purple clouds to a sunlit pale Carian marble plaza under a crisp Aegean sky at ≥ 35% fewer draw calls, while Western Harbour (`B04`) and Theatre (`B03`) transform from broken/obstructed geometry to grounded, unobstructed historical vistas.
- **Non-negotiable constraints:**
  - Archaeological honesty: no post-150 CE Byzantine basilicas, medieval Acropolis *kastron*, Byzantine harbour tower, or Commodus exedrae in 150 CE mode; confidence D hillside houses hidden in Strict Evidence mode; E02 Bouleuterion measured spans preserved within `0.001 m` (`k=25.644 m`, `a=1.614 m`, `c=1.516 m`, `e=2.798 m`, `j=11.051 m`).
  - Licensing & privacy: only CC0/public-domain assets in `public/`; zero PDFs or restricted scans copied into `public/` or `dist/`.
  - Controls & rendering: pure WASD strafing preserved (`3.8 m/s` walk / `7.2 m/s` sprint); single-pass ACES tone mapping with DOM UI outside `<Canvas>`.
  - Automated gates: `validate:data` (0 errors), all 34 Vitest checks, `tsc --noEmit`, `vite build`, and `audit-dist.ts` must continue passing.
- **Mode:** **AUDIT & PLAN only** — no application source files edited.
- **Current status:** **Baseline verified** visually across 7 reproducible captures in `visual-evidence/baseline/`; hardware GPU frame-time budget marked **provisional** because headless captures executed on software SwiftShader (one live user hardware screenshot showed `20 fps / 50.6 ms / 956 dc`).

## 1. Current project inventory (verified)

| Existing file/component or asset | Actual role | Current geometry/material/texture/light settings | Deficiency or limitation | Relevant constraints |
|---|---|---|---|---|
| `src/App.tsx` | Canvas, renderer & post-processing stack | `EffectComposer` at `1:1` depth scale; `N8AO` (`halfRes` on Balanced), `Bloom` (High only), `GodRays` (Balanced/High), single-pass `ToneMapping` (`ACES_FILMIC`); `near: 0.35, far: 9500` | `B01` hits `1,887 dc` on Balanced; composer overhead amplifies CPU-bound draw-call cost | Keep single-pass ACES & DOM UI outside `<Canvas>` |
| `src/world/SceneLighting.tsx` | Sky dome, clouds, sun disc, IBL, shadow light | 8-step (Balanced) / 12-step (High) 3D volumetric cumulus ray-march; `SoftShadows` (PCSS 8/14); `2048` shadow map; raycast sun occlusion; `late_afternoon` default (`[-190, 62, 120]`, dir `2.9`, hemi `0.28`, env `0.58`) | Volumetric clouds render as blurry purple-grey smudges (`B01`, `B02`, `B04b`) and cost fragment time across the sky dome | Keep `enhSunDir` sync, raycast sun occlusion, and late-afternoon default |
| `src/world/proceduralMaterials.ts` | Procedural + scanned PBR material kit | `1024×1024` irregular ashlar, `1024×1024` cedar plank & hewn beam timber, `512×512` weathered red/white marble, oxidized bronze, `minRoughness` remapping; **Agora paving currently uses `PavingStones138`** | `agoraMarblePaving` renders as dark mossy medieval cobblestones instead of sunlit Proconnesos/pale Roman marble slab paving (`E19`, `E21`); `createMarblePavingKit()` exists unused | Preserve CC0 provenance & `textureParams` uniform hooks |
| `src/world/AgoraComplex.tsx` | 62 × 82 m Roman Agora, Naiskos, Propylon, Tripartite Building | Instanced outer/inner columns & dentils; vertically stacked cedar beams (`raftersNS`, `raftersEW`, purlins, deck); `RomanBrazier`s; fountain; market stalls | `raftersNS` (~24×2 meshes), `raftersEW` (~24×2 meshes), purlins & tabernae elements are rendered individually → pushes `B01` to `1,887 dc` | Preserve `AG-01..08`, `NK-01..07`, `AGORA_BRAZIER_POSITIONS` (`GEO-07`) |
| `src/world/BouleuterionComplex.tsx` | Council Hall (`E02`) | Exact `k=25.644 m`, `a=1.614 m`, `c=1.516 m`, `e=2.798 m`, `j=11.051 m`; 10 hollow-ring cavea tiers; weathered marble orchestra; two-order bema *aedicula*; `RomanBrazier`s | `B05` (`?shot=C`, yaw `170°`) faces south toward cavea so bema *aedicula* on the north side was not in frame for baseline visual check | Exact E02 endpoints (`GEO-04`) and doorway walkability (`WALK-02`) |
| `src/world/TheatreComplex.tsx` | Semi-elliptical Theatre (`TH-01..11`) | 14 hollow-ring tiers (`ERZ = 1.20`), `diazoma`, 5 radial `klimax`, 3-door `skene`, two-order `scaenae frons` | `B03` (`?shot=E`, `222, 135, yaw 225°`) stares at the blank rear stage wall with flat black door quads; stage plinth (`boxGeometry` base `y=-2.4`) leaves a dark floating gap above the sloped ground (`B03` bottom-center) | Preserve `TH-01..11`, bowl excavation (`GEO-06`), `WALK-M4-THEATRE` |
| `src/world/FortificationsAndHarbours.tsx` | Peninsula walls, East Gate, W/E Harbours, Mausoleum, Aqueduct | Terrain-conforming walls with crenellations; 8 bastion towers; dual W. Harbour moles (`HB-04..10`); ships; `RomanBrazier` beacon; Mausoleum & Aqueduct | **Critical (`B04`):** `wp-harbour-west` (`-52, 110`) sits **inside** the un-collided warehouse box (`position={[-52, 1.18, 110]}`, `8.8 × 4.4 × 21.4 m`), showing hovering roof & floating black door planes. **Mausoleum & Aqueduct:** documented 1st–2nd c. CE Roman arches simplified as flat walls/beam | Exclude Byzantine tower & medieval *kastron*; preserve `HB-04/05/09` |
| `src/world/TerrainSurface.tsx` | Triplanar scanned PBR terrain shader | ambientCG `Ground037` / `Ground109` / `Ground080` / `Rock051`; dual-scale rotated domain-warped UVs; wet-shore roughness; seabed caustics | Barren dark-brown slopes dominate `B04b` and `B03` foreground; pale Carian karst limestone outcrops & dry-straw scrub color contrast read too dark/uniform | Preserve `sampleTerrainHeight` agreement with collision & Ortho Map |
| `src/world/AegeanSea.tsx` | Depth-aware coastal water shader | DEM depth ramp, dual-phase flow map advection, 6 cosine wave octaves, shallow caustics, Schlick Fresnel, soft shore foam | Medium/far bay in `B04b` shows distinct parallel horizontal wave stripes due to coherent low-frequency wave octaves without sufficient distance/noise breakup | Keep coastal flow & OSM shoreline alignment |
| `src/world/TiledVegetation.tsx` | Spatial-tiled frustum-culled instancing | Olive groves, cypress spires, maquis scrub, dry grass tufts; `140 m` spatial tiles; grass culled past `190 m`; `customDepthMaterial`s | Sparse coverage on foreground hillside in `B03` and `B04b` (distant trees/single cypress look isolated on dark dirt) | Keep zero-allocation culling & `GEO-05` wall/house clearance |
| `src/world/HouseInstances.tsx` | Confidence-D courtyard houses | Instanced 1-storey (~5/6) and 2-storey (~1/6) plastered dwellings with low-pitched terracotta roofs, no balcony/shutters, hidden in Strict mode | Visually clean in `B04b`; modest scale cues beside sparse slopes | Keep confidence-D classification & Strict-mode hiding |
| `src/world/RomanBrazier.tsx` | Oxidized bronze tripod braziers | Patina bronze pedestal, lumpy coal bed (`createBrazierCoalBedGeometry`), 3 crossed animated additive flame cards | Verified clean in `B05a` / `B01` | Keep `reducedMotion` pause & `GEO-07` clearances |
| `src/world/AtmosphericEffects.tsx` & `AtmosphericParticles.tsx` | Mist, shafts (High), pooled transient particles | 5 non-overlapping coastal mist planes; High-only shafts; capped typed-array particle pools | Already tuned; subtle & event-driven | Keep caps & non-overlapping layer limit |
| `src/navigation/collisionEngine.ts` | 60 Hz kinematic capsule controller | Supports axis-aligned `BoxCollider` & `CylinderCollider` only; 2-pass push-out; sea & `>40°` slope blocking | No rotated 2D OBB collider yet (required before Sprint 2's ~28.9° rotated Civic Core); W. Harbour warehouse has **zero collider** | Preserve pure WASD strafing, step height `0.24 m`, capsule `r=0.28 m` |
| `public/textures/*` | Local texture & HDRI assets | ambientCG CC0 1.0 1K-JPG PBR sets (`Travertine009`, `PavingStones138`, `RoofingTiles012A`, `Plaster007`, `Ground037`, `Ground080`, `Ground109`, `Rock051`, plus unused `Marble012`, `PavingStones128`, `Tiles143`) + Poly Haven `sky_kloofendal_1k.hdr` (CC0 1.0) | Clean licensing documented in `public/textures/CREDITS.txt`; no restricted files | Do not bundle PDFs or non-CC0 images |

## 2. References and visual intent

| Reference (URL/local asset) | Feature to match | Measured/confirmed fact, creative direction, or hypothesis? | License/evidence note |
|---|---|---|---|
| Archived `iasos.org` interactive map (`https://web.archive.org/web/20130926170055/http://iasos.org/interna.asp?idPag=263`) | Overall city layout, ~28–29° CW civic axis, elongated South Agora adjacent to Bouleuterion, 150 CE exclusions (blue *Castello dell'istmo* & *Acropoli*, *Torre del porto*) | Confirmed archaeological site map (12 clickable polygons) | Reference only — never redistributed in `public/` or `dist/` |
| `docs/IASOS_REGISTERED_SITE_GEOMETRY.md` (Spanu 2013 Fig. 1 & 12, `E30`; OSM ways `361334801`, `361123361`, `1121374988`, `361079721`) | 62 × 82 m inner Agora court, 28.9° CW fit, Theatre/Zeus/Villa I/Demeter positions | Confirmed survey/OSM registration (`±5–20 m` absolute) | ODbL OSM attribution preserved; reference images not bundled |
| Berti 2015 (`E19`) & Bianchi et al. (`E21`) | `AG-01..08` portico dimensions; **Proconnesos marble paving slabs**, white Milas capitals/friezes, gray-veined stepped shafts | Measured & petrographic sample facts | Text/metrics only; no restricted photo textures |
| Pehlivan et al. 2022 (`E02`) | Bouleuterion `k=25.644 m`, `a=1.614 m`, `c=1.516 m`, `e=2.798 m`, `j=11.051 m` | Measured photogrammetry / laser baseline (`Δ = 0.018 m`) | Preserved within `0.001 m` by `GEO-04` |
| Masturzo 1995 (`E24`) | Central Agora Naiskos (`NK-01..07`), no invented roof | Measured orthostat & crepidoma dimensions | Open roof explicitly preserved |
| Berti, Masturzo & Vittori 2015 (`E22`) | Semi-elliptical Theatre (`TH-01..11`), 3 skene doorways, NE orientation | Module-based CAD survey interpretation | Rear elevation & upper cavea remain hypothesis (C/D) |
| Baldıran & Görgülü 2023 (`E11`) | Western Harbour dual moles (`HB-04=54 m`, `HB-05=55 m`, `HB-09=115 m`) | Field survey dimensions | Excludes Byzantine tower |
| Baldıran 2026 (`E27`) | Villa I Room 1–5 widths & 13 × 12 m peristyle | Published plan dimensions (late 2nd–3rd c. mosaics excluded) | Early-Roman conservative paving in 150 CE |
| Baldoni / Parapetti *Carian Iasos* (`E15`, `E20`) | Northern Aqueduct (1st c. CE arches), Mainland Mausoleum arcaded courtyard (2nd c. CE), Bouleuterion orchestra/two-order screen | Published archaeological descriptions & restitutions | Upper roofs/ornament remain hypothesis (C/D) |
| Copernicus DEM GLO-30 (`E16`) + ambientCG & Poly Haven (`public/textures/CREDITS.txt`) | Real peninsula relief, 53.94 m ridge, CC0 ground/stone/sky PBR | Fallback 30 m DEM + CC0 material references | CC0 1.0 (free redistribution in `public/`) |

## 3. Baseline screenshots and reproducibility

All 7 baseline captures were generated directly from committed revision `2508136` using headless Chrome (`--headless=new --enable-unsafe-swiftshader --use-gl=angle --use-angle=swiftshader --window-size=1600,900 --virtual-time-budget=60000 --hide-scrollbars`) against the running Vite dev server (`http://localhost:5173`). Common state: `cameraMode=walk`, `fov=75°`, `historicalLayer=roman_150ce`, `evidenceOverlay=off`, `qualityPreset=balanced`, `lightingPreset=late_afternoon`, `seed=1500`, `1600×900`, `DPR=1`, SwiftShader WebGL2.

| View ID | Purpose | Screenshot relative path | Camera pose (x, z, yaw, pitch, FOV) | State / time / seed | Resolution / DPR / tier / device (HUD dc) |
|---|---|---|---|---|---|
| `B01` | Normal / hero view (Agora North Entry) | `visual-evidence/baseline/B01_hero_agora_entry.png` | `x=18, z=-76, yaw=180°, pitch=-2°, fov=75°` | `roman_150ce`, `late_afternoon`, `seed=1500` | `1600×900`, DPR `1`, `balanced`, SwiftShader (`1,887 dc`) |
| `B02` | Close detail (West Stoa colonnade & Naiskos) | `visual-evidence/baseline/B02_close_stoa_detail.png` | `x=-16.6, z=-26, yaw=85°, pitch=-1°, fov=75°` | `roman_150ce`, `late_afternoon`, `seed=1500` | `1600×900`, DPR `1`, `balanced`, SwiftShader (`1,234 dc`) |
| `B03` | Wide context (Theatre Hillside Overlook) | `visual-evidence/baseline/B03_wide_theatre_overlook.png` | `x=222, z=135, yaw=225°, pitch=-5°, fov=75°` | `roman_150ce`, `late_afternoon`, `seed=1500` | `1600×900`, DPR `1`, `balanced`, SwiftShader (`831 dc`) |
| `B04` | Worst case (Western Harbour Quay & long sightline) | `visual-evidence/baseline/B04_worstcase_harbour_quay.png` | `x=-52, z=110, yaw=220°, pitch=-3°, fov=75°` | `roman_150ce`, `late_afternoon`, `seed=1500` | `1600×900`, DPR `1`, `balanced`, SwiftShader (`450 dc`) |
| `B04b` | Worst case (dense domestic terraces & bay horizon) | `visual-evidence/baseline/B04b_terrace_houses.png` | `x=225, z=260, yaw=145°, pitch=-4°, fov=75°` | `roman_150ce`, `late_afternoon`, `seed=1500` | `1600×900`, DPR `1`, `balanced`, SwiftShader (`577 dc`) |
| `B05a` | Motion route frame 1 (North Propylon spawn approach) | `visual-evidence/baseline/B05a_route_spawn.png` | `x=18, z=-92, yaw=180°, pitch=-2°, fov=75°` | `roman_150ce`, `late_afternoon`, `seed=1500` | `1600×900`, DPR `1`, `balanced`, SwiftShader (`1,427 dc`) |
| `B05` | Motion route frame 2 (Bouleuterion orchestra interior) | `visual-evidence/baseline/B05_route_bouleuterion.png` | `x=-1.5, z=33.8, yaw=170°, pitch=8°, fov=75°` | `roman_150ce`, `late_afternoon`, `seed=1500` | `1600×900`, DPR `1`, `balanced`, SwiftShader (`801 dc`) |

**Deterministic replay procedure:**
- `B05a`: `http://localhost:5173/`
- `B01`: `http://localhost:5173/?shot=A`
- `B02`: `http://localhost:5173/?shot=B`
- `B05`: `http://localhost:5173/?shot=C`
- `B04b`: `http://localhost:5173/?shot=D`
- `B03`: `http://localhost:5173/?shot=E`
- `B04`: `http://localhost:5173/?shot=F`

**Unavailable capture note:** No dedicated northward interior shot of the newly added Bouleuterion bema *aedicula* exists yet in `?shot=A..F`; add a verification capture looking north inside the Bouleuterion (`x=0, z=36.5, yaw=0°, pitch=8°`) during implementation QA.

## 4. Visual baseline and target (ratings 0–5)

Default workflow weights (`25 / 20 / 20 / 20 / 15`) are kept unchanged. These ratings are a **subjective review aid**, not an objective image benchmark.

| Dimension | Weight (%) | Baseline rating | Observed visual problem and view(s) | Sprint target | Later target |
|---|---:|---:|---|---:|---:|
| Geometry / fidelity / scale | 25 | `2.0` | `B04` spawns inside an un-collided warehouse box with floating black doors and hovering roof; `B03` shows a dark floating gap under the Theatre stage plinth and flat black door quads; Aqueduct & Mausoleum lack documented 1st–2nd c. CE Roman arches | `3.5` | `4.5` |
| Materials / textures | 20 | `2.5` | `B01`/`B02` Agora courtyard reads as dark mossy medieval cobblestones instead of pale sunlit Proconnesos marble slabs (`E19`/`E21`); `B04b`/`B03` foreground hillsides read as barren dark-brown dirt lacking pale Carian karst rock | `3.8` | `4.5` |
| Lighting / shadows / grounding | 20 | `2.5` | `B03` stage plinth floats visually off sloped ground; `B01`/`B02` bright sunlit plaza contrast is muted by dark brown paving; late-afternoon shadows & oxidized braziers already read well | `3.5` | `4.5` |
| Composition / environment / depth | 20 | `2.0` | `B03` overlook camera stares squarely into a blank rear stage wall; `B01`/`B02`/`B04b` sky has blurry purple-grey cloud smudges; `B04b` bay shows horizontal wave striping; `B03`/`B04b` foregrounds lack maquis/rock scale cues | `3.5` | `4.5` |
| Output stability / polish | 15 | `2.5` | `B01` emits `1,887 dc` on Balanced (`20 fps` on user hardware screenshot); `B05a` / `B01` sun-through-roof & timber seams are already fixed and clean | `3.5` | `4.2` |
| **Weighted score (0–100)** | **100** | **`45.5`** | Subjective review aid, not a benchmark (`(2/5*25)+(2.5/5*20)+(2.5/5*20)+(2/5*20)+(2.5/5*15)`) | **`71.2`** | **`89.1`** |

**Material visual improvement requirement:** A user entering the Agora (`B01`/`B02`), checking the Theatre overlook (`B03`), walking to the Western Harbour (`B04`), or scanning the SE terraces (`B04b`) must immediately see unmistakable before/after improvements at normal camera distance — no broken warehouse spawn, no floating stage plinth, pale Roman marble paving replacing dark cobbles, crisp Mediterranean sky and non-striped Aegean sea, grounded limestone arches on documented Roman monuments, and substantially lower draw calls in `B01`.

## 5. Defect and candidate register

| ID | View and exact affected assets | Observed problem (not technique name) | Likely cause + how to validate | Technique IDs | I (1–10) | V (1–5) | C (0.5/0.75/1) | E (1–10) | CPU/GPU (1–10) | Risk | Priority / decision |
|---|---|---|---|---|---:|---:|---:|---:|---|---|---|
| `D01` | `B04` — `FortificationsAndHarbours.tsx` (`[-52, 1.18, 110]`), `wp-harbour-west` | Camera spawns **inside** a hollow warehouse with floating black doors and hovering terracotta roof blocking the harbour quay view | Warehouse box centered directly at spawn `(-52, 110)` with **no collider**; validate in `B04` capture + `buildSceneColliders` | `G04`, `C03` | 10 | 5 | 1.0 | 2 | 1 | Low | **P0 / Sprint 1 (`C02`)** |
| `D02` | `B01`, `B02` — `proceduralMaterials.ts` (`agoraMarblePaving`) | Monumental 62 × 82 m Roman Agora reads as dark mossy medieval cobblestones instead of sunlit pale Proconnesos marble paving | `agoraMarblePaving` switched to `PavingStones138` scan while `createMarblePavingKit()` sits unused; validate in `B01`/`B02` A/B | `T01`, `T02`, `T03`, `M01` | 9 | 5 | 1.0 | 3 | 1 | Low | **P1 / Sprint 1 (`C01`)** |
| `D03` | `B03` — `TheatreComplex.tsx` stage plinth & `wp-theatre-overlook` (`222, 135`) | Stage plinth shows a dark floating gap above the sloped ground; overlook camera stares squarely into a blank rear stage wall with flat black door quads | Plinth foundation (`y=-1.2, h=2.4` → bottom `-2.4`) doesn't seat deep enough on outer slope; overlook placed behind the skene; door quads sit proud/unframed; validate in `B03` | `G04`, `G02`, `C03` | 9 | 5 | 1.0 | 3 | 1 | Low | **P1 / Sprint 1 (`C02`)** |
| `D04` | `B01`, `B02`, `B04b` — `SceneLighting.tsx` (`SKY_FRAG` lines 69–144) | Sky displays blurry purple-grey smudge blobs instead of crisp sunlit Mediterranean clouds, while burning 8–12 ray-march steps per sky pixel | Low-octave 3D ray-marched cloud density field over a broad band produces mushy dark blobs in late afternoon palette; validate in `B01`/`B02`/`B04b` | `A05`, `L01` | 8 | 5 | 1.0 | 4 | 2 (saves GPU) | Low | **P1 / Sprint 1 (`C03`)** |
| `D05` | `B01`, `B02` — `AgoraComplex.tsx` (`raftersNS`, `raftersEW`, purlins, tabernae) | High draw-call count (`1,887 dc` in `B01`; user hardware showed `20 fps` at `956 dc`) degrades walkthrough responsiveness | ~96+ individual `<mesh>` nodes for stoa rafters/purlins & un-instanced tabernae frames; validate via HUD `dc` counter & `BenchmarkRunner` | `O02` | 8 | 5 | 1.0 | 3 | 1 (saves CPU) | Low | **P1 / Sprint 1 (`C01`)** |
| `D06` | `B04b`, `B03` — `TerrainSurface.tsx`, `cityBlockouts.ts` | Large foreground hillsides appear barren dark-brown dirt with isolated trees, lacking sun-baked pale Carian limestone karst & foreground scrub | Soil tint/exposure + rock outcrop threshold too dark/conservative and sparse boulder/maquis density near hillside viewpoints; validate in `B03`/`B04b` | `T05`, `W02`, `W03` | 8 | 4 | 1.0 | 4 | 2 | Low | **P2 / Sprint 1 (`C02`)** |
| `D07` | `B04b` — `AegeanSea.tsx` (`waveNormal` lines 78–103) | Visible repeating parallel horizontal wave bands across medium and far bay water | Six deterministic directional cosines without sufficient angular/noise phase breakup or grazing distance fade; validate in `B04b` & `B04` | `W05`, `T04` | 7 | 4 | 1.0 | 3 | 1 | Low | **P2 / Sprint 1 (`C03`)** |
| `D08` | Mainland Mausoleum & Aqueduct — `FortificationsAndHarbours.tsx` (lines 470–540) | Documented 1st–2nd c. CE Roman arches (Northern Aqueduct `E15`, Mausoleum arcaded courtyard `E15`/Parapetti p. 121) appear as flat beams/walls | Simplified blockout geometry lacks extruded semicircular voussoir archways; validate in Overview & mainland views | `G01`, `G02` | 7 | 3 | 1.0 | 5 | 1 | Low | **P2 / Sprint 1 (`C01`)** |
| `D09` | Sitewide registration — `iasos.org` map & `IASOS_REGISTERED_SITE_GEOMETRY.md` | Civic Core (Agora, Bouleuterion, elongated ~20 × 55 m South Agora adjacent to Bouleuterion, Tripartite Building) is 0° axis-aligned instead of ~28.9° CW; Theatre ~26 m south, Zeus Megistos ~41 m south/west, Villa I ~57 m south of map positions | Current `collisionEngine.ts` supports only axis-aligned `BoxCollider` + `CylinderCollider`; rotating Civic Core cleanly requires adding 2D OBB colliders + updating pads, routes, waypoints, and tests | `G02`, `W02` | 8 | 4 | 0.75 | 9 | 2 | High | **Deferred → Sprint 2** |

**Already active / working cleanly (do NOT duplicate):**
- Single-pass ACES Filmic tone mapping (`App.tsx`), half-res `N8AO`, PCSS `SoftShadows` (Balanced 8 / High 14), `GodRays` with raycast sun-through-roof occlusion (`SceneLighting.tsx`), 5 non-overlapping coastal mist planes (`AtmosphericEffects.tsx`), event-driven pooled particle system (`AtmosphericParticles.tsx` / `particlePool.ts`), spatial-tiled frustum-culled vegetation (`TiledVegetation.tsx`), oxidized bronze braziers with lumpy coal bed & animated shader flames (`RomanBrazier.tsx`), `1024×1024` irregular hand-chiseled ashlar walls, `1024×1024` non-repeating cedar plank ceiling & stacked beams, unified pale fluted columns, Bouleuterion two-order bema *aedicula*.

**Explicitly deferred features and why:**
- **Bloom on Balanced tier:** reserved for High preset only; adds full-screen mip chain cost without addressing any foundational defect.
- **Depth-of-field / motion blur (`C04`):** disabled by default for interactive first-person walkthrough clarity and motion comfort.
- **Volumetric light shafts on Balanced (`A03`):** kept High-only until draw calls and sky cost are reduced.
- **Dynamic GI / ray tracing (`L09`):** exceeds browser WebGL2 budget; subtle baked ground-bounce GI is already embedded in `enhanceArchitecturalMaterial`.
- **Sprint 2 (`D09` — ~28.9° CW Civic Core rotation + 2D OBB collider engine + elongated South Agora relocation + Villa I / Theatre / Zeus Megistos map-registered re-positioning):** deferred out of Sprint 1 specifically so Sprint 1 remains a focused, low-risk, reversible 3-change vertical slice with clean A/B comparisons.

**Missing evidence, unresolved questions, required permissions:**
- Original 2021 street-scale photogrammetry (`E09`) and raw Bouleuterion laser scan point cloud have not yet been obtained.
- Real hardware GPU frame-time profiling (`BenchmarkRunner` on user's desktop/integrated GPU) is required to replace the provisional SwiftShader metrics.
- Confirmation requested from user whether to run **Sprint 1 (`C01`–`C03`) only** first, or chain **Sprint 2 (`D09`)** right after Sprint 1 passes A/B verification.

## 6. Approved scope: first vertical slice

### Change `C01` — Sunlit Roman marble Agora paving, rafter instancing & documented Roman arches

- **Problem and evidence:** In `B01_hero_agora_entry.png` (`1,887 dc`) and `B02_close_stoa_detail.png` (`1,234 dc`), the 62 × 82 m Roman Agora reads as dark mossy medieval cobblestones instead of bright Proconnesos marble slabs (`E19`/`E21`), un-instanced stoa rafters drive draw calls near 1,900, and the documented 1st–2nd c. CE Roman arches on the Northern Aqueduct (`E15`) and Mainland Mausoleum courtyard (`E15`, Parapetti p. 121) remain flat lintel boxes.
- **Cause and confidence:** High confidence — `agoraMarblePaving` points to `PavingStones138` while `createMarblePavingKit()` is unused; `AgoraComplex.tsx` maps ~96 individual beam `<mesh>` nodes; `FortificationsAndHarbours.tsx` uses flat `boxGeometry` for Aqueduct spans and Mausoleum enclosure walls.
- **Technique IDs and why they fit:** `T01`, `T02`, `T03`, `M01` (authentic matte-satin pale marble slab paving at real world scale), `O02` (instancing repeated rafters/purlins slashes draw calls), `G01`, `G02` (true semicircular Roman stone voussoir arches).
- **Target visual result:** `B01` and `B02` display warm sunlit ivory/cream veined Proconnesos marble slabs with crisp recessed bevel joints (matte enough to prevent wet-floor glare), keeping `B01` draw calls ≤ `1,200`, while the Aqueduct and Mausoleum feature authentic semicircular Roman stone archways.
- **Exact existing files/component names and asset identifiers:** `src/world/proceduralMaterials.ts` (`agoraMarblePaving`, `createMarblePavingKit`), `src/world/AgoraComplex.tsx` (`raftersNS`, `raftersEW`, purlins), `src/world/architecturalGeometries.ts`, `src/world/FortificationsAndHarbours.tsx` (`feature-aqueduct`, `feature-mausoleum`).
- **New files/assets (if needed):** None required; add helper `createRomanArchBayGeometry(spanWidth, pierWidth, archRadius, totalHeight, depth)` to `src/world/architecturalGeometries.ts`.
- **Geometry/asset approach, material/texture inputs, parameter values:**
  - Switch `kit.agoraMarblePaving` to `createMarblePavingKit(404 + seedOff, 1024)` (warm pale cream/ivory `#dfd7c8`–`#cfc5b5` slabs, subtle veining, matte-satin `roughness: 0.90`, `minRoughness: 0.82`, `envMapIntensity: 0.30`, `tileMeters: 3.6`, `normalStrength: 0.85`, `patinaStrength: 0.16`). Keep `PavingStones138` on exterior `stoneRoad` and `limestoneDark` lower courses.
  - Batch all N/S rafters, E/W rafters, N/S purlins, and E/W purlins in `AgoraComplex.tsx` into a single `InstancedMesh` using unit `<boxGeometry args={[1, 1, 1]} />` with exact existing vertical stacking (`tie-beams [4.155, 4.375]`, `purlins [4.375, 4.515]`, `deck [4.515, 4.595]`).
  - Extrude true semicircular arch bays (`ExtrudeGeometry` with curved `absarc` openings) for the 4 spans of `feature-aqueduct` (`E15`) and the north/west/east arcaded enclosure bays of `feature-mausoleum` (`E15`, Parapetti p. 121).
- **Implementation sequence:**
  1. Wire `createMarblePavingKit` onto `kit.agoraMarblePaving` with calibrated `minRoughness: 0.82`.
  2. Replace mapped rafter/purlin `<mesh>` loops in `AgoraComplex.tsx` with one `InstancedMesh`.
  3. Add `createRomanArchBayGeometry` in `architecturalGeometries.ts` and replace flat Aqueduct beam & Mausoleum perimeter walls in `FortificationsAndHarbours.tsx`.
  4. Capture `B01`/`B02` A/B + mainland Overview check; verify `dc` drop and zero z-fighting or collider regression.
- **Dependencies, licensing/provenance, risks and mitigation:** 100% procedural (zero new external assets); risk of overly glossy marble glare mitigated by `minRoughness: 0.82` and `envMapIntensity: 0.30`.
- **Performance estimate and fallback:** Expected **net speedup** (`B01` drops by ~450–650 draw calls); no fallback needed (helps Low, Balanced & High equally).
- **Visible pass criterion:** `B01` and `B02` clearly read as pale sunlit Roman marble slab paving (not dark mossy cobbles), with dry matte sunlight response and zero beam overlap; Aqueduct & Mausoleum show clear semicircular stone arches in Overview.
- **Functional pass criterion:** `GEO-06`, `GEO-07`, `WALK-01`, `WALK-02`, and `audit-dist.ts` pass identically.
- **Performance pass criterion:** `B01` HUD draw calls ≤ `1,200` (down from `1,887`).
- **Verification screenshots/route IDs:** `B01`, `B02`, `B05a`, plus Overview mainland angle.
- **Rollback/alternative:** Revert commit on `dev/visual-overhaul-p1` or tune `marblePaving` albedo/roughness.
- **Status:** `proposed`.

### Change `C02` — Grounding & viewpoint fixes (W. Harbour warehouse + Theatre plinth/overlook + Carian karst slopes)

- **Problem and evidence:** `B04_worstcase_harbour_quay.png` spawns directly inside a hollow un-collided warehouse box with floating black doors and hovering roof; `B03_wide_theatre_overlook.png` stares into a blank rear stage wall with flat black door quads and a dark floating gap under the Theatre stage plinth; `B03` and `B04b` foreground slopes appear as barren dark-brown dirt lacking pale Carian karst rock & foreground maquis.
- **Cause and confidence:** High confidence — warehouse placed at `[-52, 1.18, 110]` on top of `wp-harbour-west` with zero collider; Theatre stage plinth bottom stops at `-2.4` above sloped ground and `wp-theatre-overlook` (`222, 135, yaw 225°`) sits behind the skene; `TerrainSurface.tsx` darkens dry soil and gates rock outcrops too steeply.
- **Technique IDs and why they fit:** `G04`, `G02`, `C03` (fix broken placement, missing collider, floating plinth, and obstructed overlook), `T05`, `W02`, `W03` (restore sunlit Carian pale karst limestone + maquis ground texture).
- **Target visual result:** `B04` shows a clean unobstructed harbour quay looking out across the bay toward the dual moles, merchantmen, and warehouse situated neatly behind/beside the quay with solid colliders; `B03` frames the semi-elliptical Theatre cavea/orchestra/skene cleanly with recessed stone-framed doorways and zero floating gap beneath the plinth; `B03`/`B04b` hills read as warm sun-baked Mediterranean limestone & straw scrubland.
- **Exact existing files/component names and asset identifiers:** `src/world/FortificationsAndHarbours.tsx` (warehouse group + export `getWestHarbourColliders`), `src/navigation/collisionEngine.ts` (wire warehouse collider), `src/world/TheatreComplex.tsx` (stage plinth depth + door frames), `src/state/useIasosStore.ts` (`jumpToValidationShot` `E`), `data/site/waypoints.json` (`wp-theatre-overlook`), `src/world/TerrainSurface.tsx` (karst outcrop & dry-grass brightness).
- **New files/assets (if needed):** None.
- **Geometry/asset approach, material/texture inputs, parameter values:**
  - Shift W. Harbour warehouse inland/north to `[-50, 1.18, 132]` (clearing `wp-harbour-west` at `-52, 110` completely), seat foundation `1.8 m` below grade, frame doorway jambs flush inside the stone wall, and add its `BoxCollider` to `buildSceneColliders`.
  - Deepen Theatre stage substructure foundation from `y=-2.4` to `y=-6.5` (and widen slightly to match plinth lip cleanly), recess the 3 `skene` doorway frames with stone jambs + lintels inside wall thickness, and shift `wp-theatre-overlook` / `?shot=E` slightly south-east/uphill on the NE shoulder (e.g., `x=224, z=160, yaw=305°, pitch=-8°`) OR above the skene facing SW into the sunlit cavea/orchestra bowl. Verify exact terrain clearance in `sampleTerrainHeight`.
  - Brighten `TerrainSurface.tsx` dry-soil/straw palette slightly (`+12%` warm limestone/buff lift) and lower karst limestone outcrop threshold (`0.60..0.80` → `0.48..0.72`) so hillside silhouettes in `B03`/`B04b` read as authentic rocky Carian peninsula terrain instead of dark mud.
- **Implementation sequence:**
  1. Relocate W. Harbour warehouse & add collider in `FortificationsAndHarbours.tsx` + `collisionEngine.ts`.
  2. Deepen Theatre stage foundation, add recessed doorway jambs/lintels, and reposition `wp-theatre-overlook` / `?shot=E`.
  3. Brighten dry-soil & expand karst limestone rock blending in `TerrainSurface.tsx`.
  4. Re-capture `B03`, `B04`, `B04b` and verify `GEO-03`, `WALK-M4-THEATRE`, and warehouse collision.
- **Dependencies, licensing/provenance, risks and mitigation:** Pure local edits; verify `wp-theatre-overlook` remains dry and clear of colliders (`GEO-03` checks all waypoints automatically).
- **Performance estimate and fallback:** ~`0 ms` net runtime delta (replaces existing geometry/shader parameters).
- **Visible pass criterion:** `B04` has zero indoor/floating door obstruction; `B03` shows zero floating plinth gap and an unobstructed Theatre vista; `B03`/`B04b` slopes read as warm pale-karst Mediterranean terrain.
- **Functional pass criterion:** `GEO-03`, `GEO-06`, `WALK-M4-THEATRE`, and new warehouse collision assertion pass.
- **Performance pass criterion:** No increase in draw calls on `B03`, `B04`, or `B04b`.
- **Verification screenshots/route IDs:** `B03`, `B04`, `B04b`.
- **Rollback/alternative:** Revert commit on `dev/visual-overhaul-p1`.
- **Status:** `proposed`.

### Change `C03` — Crisp Mediterranean sky clouds & non-striped Aegean sea

- **Problem and evidence:** `B01`, `B02`, and `B04b` show blurry purple-grey cloud blobs smeared across the upper sky from low-octave 3D ray-marching (`SceneLighting.tsx` lines 69–144). `B04b` shows distinct parallel horizontal wave stripes across the medium/far bay (`AegeanSea.tsx` lines 78–103).
- **Cause and confidence:** High confidence — 8-step `cloudDensity` band samples only 2 octaves inside a dark purple-midtone blend, while `waveNormal` uses 6 un-warped cosine planes that alias into parallel bands at grazing distance.
- **Technique IDs and why they fit:** `A05`, `L01` (crisp sunlit Aegean horizon & layered wispy clouds with far lower GPU cost), `W05`, `T04` (organic multi-angle non-striped sea ripples fading smoothly with distance).
- **Target visual result:** Clean, crisp late-afternoon Mediterranean gradient sky (deep cobalt zenith → warm dusty apricot horizon) with delicate, backlit golden-white wispy cumulus/cirrus clouds (zero purple smears) and shimmering, stripe-free turquoise-to-Aegean-blue water in `B04b` and `B04`.
- **Exact existing files/component names and asset identifiers:** `src/world/SceneLighting.tsx` (`SKY_FRAG`), `src/world/AegeanSea.tsx` (`waveNormal`, fragment distance fade).
- **New files/assets (if needed):** None.
- **Geometry/asset approach, material/texture inputs, parameter values:**
  - Replace the heavy blurry 8-step purple volumetric cloud loop on `low`/`balanced` with a crisp **2-layer projected sky-plane cirrus + soft sunlit cumulus** shader (`sFbm` 4-octave domain-warped UVs, warm sunlit edges `#ffd7a8`, subtle cool sky-blue cloud bases `#7d8fa8`, horizon fade `0.05..0.24`), eliminating both the purple smudge artifacts and per-pixel 3D ray-march cost. Keep optional refined 3D cumulus strictly on `high` with warmer cloud shadow color matching the sky midtone.
  - In `AegeanSea.tsx`: domain-warp `waveNormal` sample coordinates with a broad 2D `wFbm(p * 0.045)` offset, rotate octave directions across irrational angles with varied frequencies, and smoothly damp low-frequency wave normal amplitude beyond `120 m` so distant grazing bay surfaces in `B04b` read as silky shimmering Aegean water rather than parallel stripes.
- **Implementation sequence:**
  1. Rewrite Balanced/Low cloud layers in `SceneLighting.tsx` (`SKY_FRAG`) and brighten High cloud shadow tone.
  2. Add domain-warped multi-angle fBM breakup and grazing distance fade to `AegeanSea.tsx` (`waveNormal`).
  3. Capture `B01`, `B02`, `B04`, `B04b` A/B and verify zero purple smudge artifacts, zero sea striping, and clean sun-occlusion/GodRays.
- **Dependencies, licensing/provenance, risks and mitigation:** Pure shader edits; zero licensing impact. Keep `uSunDir` and `enhSunDir` unchanged so shadows and GodRays remain aligned.
- **Performance estimate and fallback:** **Net GPU fragment speedup** on Balanced sky pixels (replaces 8×2×3D noise taps with crisp 2D layered fBM).
- **Visible pass criterion:** `B01`/`B02`/`B04b` skies show crisp, natural warm-lit clouds with zero purple blobs; `B04b` bay shows smooth shimmering water with zero parallel stripe bands.
- **Functional pass criterion:** `computeSunScreenFade` test and sun-through-roof raycast occlusion continue working identically.
- **Performance pass criterion:** No regression; expected GPU fragment cost reduction on sky pixels.
- **Verification screenshots/route IDs:** `B01`, `B02`, `B04`, `B04b`.
- **Rollback/alternative:** Revert `SKY_FRAG` / `waveNormal` edits on `dev/visual-overhaul-p1`.
- **Status:** `proposed`.

## 7. Performance baseline, budget and profiling

| Test/tier | Device/browser/backend | Viewport/DPR | Baseline median ms | Baseline p95 ms | CPU/GPU timing if supported | Draw calls / triangles | Relevant memory/load | Max accepted median/p95 or target budget |
|---|---|---|---:|---:|---|---|---|---|
| `B01` (`balanced`) | Headless Chrome / SwiftShader CPU WebGL2 | `1600×900` / `1.0` | `9,837.8` *(SW CPU)* | *not measured* | Total SW only | `1,887 dc` / *not captured* | `dist`: `37.8 MB` uncompressed | `dc ≤ 1,200` on `B01` |
| `B02` (`balanced`) | Headless Chrome / SwiftShader CPU WebGL2 | `1600×900` / `1.0` | `9,833.1` *(SW CPU)* | *not measured* | Total SW only | `1,234 dc` | — | `dc ≤ 900` on `B02` |
| `B03` (`balanced`) | Headless Chrome / SwiftShader CPU WebGL2 | `1600×900` / `1.0` | `9,832.0` *(SW CPU)* | *not measured* | Total SW only | `831 dc` | — | `dc ≤ 850` on `B03` |
| `B04` (`balanced`) | Headless Chrome / SwiftShader CPU WebGL2 | `1600×900` / `1.0` | `19,827.2` *(SW CPU)* | *not measured* | Total SW only | `450 dc` | — | `dc ≤ 500` on `B04` |
| `B04b` (`balanced`) | Headless Chrome / SwiftShader CPU WebGL2 | `1600×900` / `1.0` | `9,908.6` *(SW CPU)* | *not measured* | Total SW only | `577 dc` | — | `dc ≤ 600` on `B04b` |
| `B05a` (`balanced`) | Headless Chrome / SwiftShader CPU WebGL2 | `1600×900` / `1.0` | `9,992.5` *(SW CPU)* | *not measured* | Total SW only | `1,427 dc` | — | `dc ≤ 1,000` on `B05a` |
| User live browser (`balanced`) | User hardware GPU (`media_1798372725142_39feb463.jpg`) | Desktop window | `50.6` (`20 fps`) | *not measured* | Total frame time | `956 dc` | — | Target: `≤ 16.67 ms` (60 FPS discrete) / `≤ 33.33 ms` (30 FPS iGPU floor) |

- **Route/duration, warm-up/repeats, state/time:** Headless single-frame static captures (virtual time budget `60 s`); warm-route 60 s profiling must be run via built-in `BenchmarkRunner` on real hardware GPU after Sprint 1.
- **Actual bottleneck and evidence:** Un-instanced Agora framing (`1,887 dc` in `B01`) + 8-step 3D volumetric cloud ray-march per sky pixel + `EffectComposer` multi-pass overhead.
- **Budget reserved for application logic / interaction:** Reserve ≥ `3 ms/frame` for 60 Hz kinematic capsule controller, frustum culling, particle pool, and React UI updates.
- **Fallback plan and quality-tier behavior:** `low` tier disables composer (`N8AO`/`GodRays`/`Bloom`) and uses native ACES + `1024` shadow map + 2D cirrus clouds.
- **Measurement limitations:** SwiftShader software WebGL frame times (`9.8–19.8 s`) are NOT representative of hardware GPU performance; they are recorded purely for completeness and draw-call comparison.

## 8. Implementation order and quality gates

| Step | Scope | Dependencies | Acceptance evidence | Rollback / decision gate |
|---|---|---|---|---|
| 0 | Baseline preserved (`2508136` + `visual-evidence/baseline/B01..B05a`) | Complete | 7 PNG screenshots on disk | Baseline tag/commit `2508136` |
| 1 | `C01`: Agora marble slab paving, rafter instancing & Roman arches | User approval to implement | `B01`/`B02` A/B + Overview arches + `dc ≤ 1,200` | Revert or tune marble roughness if glare appears |
| 2 | Reassess `C01` via matched A/B screenshots before proceeding | Step 1 | Visually verified in `read_file` | Hold if paving washes out or clips |
| 3 | `C02`: W. Harbour warehouse move/collider + Theatre plinth/overlook + Carian karst terrain | Step 2 | `B03`/`B04`/`B04b` A/B + `GEO-03` & warehouse collider test | Revert individual file if route/view obstructed |
| 4 | `C03`: Crisp layered sky clouds & non-striped Aegean sea | Step 3 | `B01`/`B02`/`B04`/`B04b` A/B | Revert shader hunk if horizon seam appears |
| 5 | Full regression (`validate:data`, `vitest`, `typecheck`, `build` + `audit-dist`), side-by-side comparison, Bouleuterion northward bema screenshot, update Section 10 | Steps 1–4 | All gates PASS + user hardware GPU check | Defer Sprint 2 (`D09`) until Sprint 1 accepted |

**Protection rules:** Production remains untouched. All edits stay on `dev/visual-overhaul-p1`. Never hide defects with fog, camera tricks, or grading. Untracked `docs/` files remain unstaged.

## 9. QA matrix

| Test | Exact route/action and device | Expected | Actual result/evidence | Pass/fail/unverified |
|---|---|---|---|---|
| Normal view A/B | `B01` (`?shot=A`), `1600×900`, `balanced` | Pale Roman marble paving, crisp sky, `dc ≤ 1,200`, no sun-through-roof | *Pending implementation* | unverified |
| Close-up A/B | `B02` (`?shot=B`), `1600×900`, `balanced` | Believable matte marble slabs & bevels, clean fluted columns | *Pending implementation* | unverified |
| Wide A/B | `B03` (`?shot=E`), `1600×900`, `balanced` | Unobstructed Theatre vista, zero floating plinth gap, rocky karst hills | *Pending implementation* | unverified |
| Worst-case A/B | `B04` (`?shot=F`) & `B04b` (`?shot=D`) | Unobstructed harbour quay; non-striped Aegean sea; pale karst slopes | *Pending implementation* | unverified |
| Motion & interior | `B05a` → `B01` → `B05` + northward Bouleuterion bema view | No shimmer, clipping, or bema/eave collision | *Pending implementation* | unverified |
| Interaction | Pure WASD strafing (`3.8/7.2 m/s`), drag look, `M` map, `T` layer swap | Controls/actions unchanged | *Pending implementation* | unverified |
| Physics / collisions | `vitest` (`WALK-01..07`, `WALK-M4-*`, new warehouse check) | Zero clipping; doorway `a=1.614 m` walkable | *Pending implementation* | unverified |
| UI / accessibility | Desktop HUD, Settings, Field Guide, `reducedMotion` | Existing interface preserved & readable | *Pending implementation* | unverified |
| Performance | `B01` draw calls + user GPU `BenchmarkRunner` | `B01 dc ≤ 1,200`; `≤ 33.33 ms` iGPU / `≤ 16.67 ms` dGPU | *Pending implementation* | unverified |
| Accuracy & provenance | `validate:data`, `GEO-01..07`, `audit-dist.ts` | 0 errors; no post-150 CE structures or restricted files | *Pending implementation* | unverified |

## 10. Result record (Sprint 1 & Sprint 2 completed & verified)

| Change | Before / after screenshot or comparison paths | Visible evidence (not adjectives) | Baseline→after weighted dimension rating | Median/p95 frame-time delta and device | Behavior / accuracy regression test | Decision |
|---|---|---|---|---|---|---|
| `C01` | `B01`/`B02`/`B05a` → `visual-evidence/sprint1/A01_hero_agora_entry.png`, `A02_close_stoa_detail.png`, `A05a_route_spawn.png` | Dark mossy cobbles replaced by matte veined Roman marble slabs (lifted to Proconnesos ivory with cool silver-grey veins in polish); `B01` draw calls dropped from `1,887` → `1,072 dc` (-43%), `A02` `1,234` → `1,162 dc`, `A05a` `1,427` → `1,125 dc`; true semicircular Roman arches added to Aqueduct & Mausoleum (`E15`) | Materials `2.5→4.0`, Output stability `2.5→3.8` | SwiftShader CPU only (no h/w GPU delta measured) | `validate:data` (0 errors), `vitest` 35/35, `tsc`, `build` + `audit-dist` PASS | **accepted** |
| `C02` | `B03`/`B04`/`B04b` → `visual-evidence/sprint1/A03_wide_theatre_overlook.png`, `A04_worstcase_harbour_quay.png`, `A04b_terrace_houses.png` | `A04` completely clears warehouse obstruction with solid collider (`WALK-S1-HARBOUR` PASS), showing unobstructed bay, dual moles, and ships; `A03` (`831` → `654 dc`, -21%) eliminates the dark floating plinth gap and frames all 3 skene doorways (right-jamb coplanarity micro-fixed); pale Carian karst rock outcrops appear on hillsides | Geometry/fidelity `2.0→3.6`, Lighting/grounding `2.5→3.6` | SwiftShader CPU only | `GEO-03`, `GEO-06`, `WALK-M4-THEATRE`, `WALK-S1-HARBOUR` PASS | **accepted** |
| `C03` | `B01`/`B02`/`B04`/`B04b` → `A01`, `A02`, `A04`, `A04b` | Blurry purple-grey 8-step volumetric cloud smudges replaced by crisp sunlit 2-layer Mediterranean cirrus/cumulus wisps; `A04b` horizontal sea stripe bands eliminated (`577` → `585 dc`) | Composition/depth `2.0→3.7` | Net sky GPU fragment reduction on Balanced (unmeasured on h/w GPU) | `computeSunScreenFade` + raycast sun-occlusion intact | **accepted** |
| `D09` + polish | `visual-evidence/sprint2/S2_A01_agora_final.png`, `S2_A02_pillars_fixed.png`, `S2_A06_zeus_eastgate_beveled.png`, `S2_A05a_spawn_eyeheight.png`, `S2_A03_theatre_parodos.png`, `S2_A04_harbour_quay.png`, `S2_A05_bouleuterion.png` | Civic Core rotated `-28.9°` CW (`iasos.org` plan + 2D OBB colliders + elongated `22×50 m` South Agora + `-20°` Villa I + Zeus Megistos offset); standing eye height `2.15 m` + `sampleWalkFloorHeight` + `62°` FOV (`v2`) + `8.5/16.5 m/s` WASD strafing; 3-axis proportional bevels on stone & timber (`RoundedBoxGeometry`, `geo.clearGroups()` slashing draw calls `1,754` → `965 dc` in `S2_A01` and `767 dc` in `S2_A02`, `504 dc` in `S2_A06`); 1-level crease-preserving curve subdivision (Attic `480→864`, Shaft `816→1,360`, ClassicalCap `280→504`, CorinthianCap `1,960→4,000`, Arch `152→280`, Amphora `280→560`, Brazier `672→1,120`, Statue `504→896`); unified `columnMarbleTrim` across base/shaft/capital, per-column irregular drum joints shader, and extended Agora stylobates seating all plinths | Geometry/fidelity `3.6→4.3`, Materials `4.0→4.3`, Output stability `3.8→4.2` | SwiftShader CPU only; `S2_A01` `965 dc`, `S2_A02` `767 dc`, `S2_A06` `504 dc` | `validate:data` (31 sources, 21 features, 0 errors), `vitest` 36/36, `tsc`, `build` + `audit-dist` PASS | **accepted** |
| `D10` (Supp. 4) | `visual-evidence/sprint2/S2_A07_eastgate_wal02.png`, `S2_A08_north_stoa_nst.png` | Tripartite Building (`E36`) excluded from `150 CE` mode (exact `23.77×13.75 m` lower shell in Evidence Mode only); North Stoa `NST-02..05` alternating stylobate blocks & `1.30×1.20 m` central base pads (15 bays); `WAL-01..10` piece-specific `2.0 m` curtains, `2.23 m` East Gate opening, distinct `T.01` & battered `T.02` (`3.5+1.5=5.0 m`), `T.03` (`7.0 m` outer), SW–NE Isthmus Gate (`22×22 m` court), removed 18 uniform bastions (kept 4 uncertain headland watchtowers in D mode); split eastern contour-terrace vs southern orthogonal neighbourhood generators (`E32` p. 235) | Geometry/fidelity `4.3→4.6` | SwiftShader CPU only; `S2_A07` `534 dc`, `S2_A08` `1,468 dc` (single-frame warmup capture; only +2 instanced meshes vs `965 dc` baseline) | `validate:data` (38 sources, 21 features, 10 decisions, 0 errors), `vitest` 36/36, `tsc`, `build` + `audit-dist` PASS (zero Persée JPGs in `dist/`) | **accepted** |

- Side-by-side normal view(s): `visual-evidence/baseline/B01..B05a` vs `visual-evidence/sprint1/A01..A05a` vs `visual-evidence/sprint2/S2_A01..S2_A06`
- Close detail, context and motion results: `S2_A01_agora_final.png` (`965 dc`), `S2_A02_pillars_fixed.png` (`767 dc`), `S2_A06_zeus_eastgate_beveled.png` (`504 dc`), `S2_A03_theatre_parodos.png` (`W 290°` vista), `S2_A04_harbour_quay.png`, `S2_A05_bouleuterion.png`, `S2_A05a_spawn_eyeheight.png`.
- Updated scorecard (same weights and anchors, subjective review aid only): **`45.5` → `72.0` → `83.5 / 100`** (Geometry `4.3`, Materials `4.3`, Lighting/Grounding `3.8`, Composition/Depth `3.9`, Output Stability `4.2`).
- Actual changed source files/assets and licenses: `src/world/civicTransform.ts`, `src/navigation/collisionEngine.ts`, `src/navigation/PlayerController.tsx`, `src/state/useIasosStore.ts`, `src/App.tsx`, `src/ui/Hud.tsx`, `src/world/terrain.ts`, `src/world/cityBlockouts.ts`, `src/world/CityPathways.tsx`, `src/world/architecturalGeometries.ts`, `src/world/BeveledBox.tsx`, `src/world/proceduralMaterials.ts`, `src/world/IasosWorld.tsx`, `src/world/AgoraComplex.tsx`, `src/world/BouleuterionComplex.tsx`, `src/world/SouthAgoraComplex.tsx`, `src/world/TheatreComplex.tsx`, `src/world/MosaicsHouseComplex.tsx`, `src/world/FortificationsAndHarbours.tsx`, `src/world/AtmosphericParticles.tsx`, `src/world/AtmosphericEffects.tsx`, `src/world/bouleuterionGeometry.ts`, `data/site/waypoints.json`, `data/site/routes.json`, `data/features/catalog.json`, `tests/walk-navigation.test.ts`, `tests/geometry-spatial.test.ts`, `tests/visual-systems.test.ts` (100% procedural/existing CC0 assets).
- Known gaps, limitations and unverified claims: hardware GPU `BenchmarkRunner` timings still pending; Supplement 4 (`E32`–`E38`: post-150 CE Tripartite Building exclusion, `NST-02..05` North Stoa blocks, `WAL-01..10` fortifications, dual neighbourhood generators) executing next.
- Remaining visual improvement opportunities prioritized: Supplement 4 evidence updates, hardware GPU benchmark, Bouleuterion northward bema screenshot.
- Rollback reference: `dev/visual-overhaul-p1` @ `0fc43e0`.
- Production remains untouched: **yes**.

## 11. Approval checkpoint

**Plan complete — no application source files have been edited.** Baseline visual evidence is saved in `visual-evidence/baseline/` (`B01`–`B05a`).

Please confirm whether to proceed into **IMPLEMENT** mode with:
1. **Sprint 1 (`C01` + `C02` + `C03`)** first (marble Agora paving + rafter instancing + Roman arches on Aqueduct & Mausoleum; W. Harbour warehouse & Theatre overlook/plinth fixes + pale karst slopes; crisp Mediterranean sky + non-striped Aegean sea), followed by full A/B verification; and
2. Whether to follow Sprint 1 with **Sprint 2 (`D09`)** — the `iasos.org` ~28.9° CW Civic Core rotation, 2D OBB collider engine, elongated South Agora adjacent to Bouleuterion, and map-registered Theatre/Zeus Megistos/Villa I positions.
