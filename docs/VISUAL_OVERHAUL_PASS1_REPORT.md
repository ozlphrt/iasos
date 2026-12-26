# Iasos 150 CE — Visual Quality Overhaul Pass 1 Report
**Date:** 26 December 2026 | **Branch:** `dev/visual-overhaul-p1`

## 1. Honest Diagnosis
The earlier M0–M6 builds prioritized spatial/archaeological rigor and automated QA first, which left the 3D scene reading like primitive boxes/cylinders, flat vertex-colored terrain, solid color sky, and no ambient occlusion or HDR reflections. Pass 1 directly applies the core & selective techniques from [VISUAL_TECHNIQUES.md](../VISUAL_TECHNIQUES.md) and [IASOS_VISUAL_DIRECTION.md](IASOS_VISUAL_DIRECTION.md) — **zero** archaeological footprint or `E02` measurement changes.

## 2. Visual Techniques Applied (Mapped to `VISUAL_TECHNIQUES.md`)

| Technique | File(s) | What Changed |
| --- | --- | --- |
| **Beveling & Sculpted Geometry** | [architecturalGeometries.ts](../src/world/architecturalGeometries.ts), [AgoraComplex.tsx](../src/world/AgoraComplex.tsx), [BouleuterionComplex.tsx](../src/world/BouleuterionComplex.tsx) | Replaced box/cylinder primitives with `LatheGeometry` Attic-Ionic bases (torus-scotia-torus), entasis column shafts with apophyge & astragal rings, curved echinus capitals, sculpted terracotta amphorae, **true sloped shed portico roofs**, **true pitched gable roofs**, and **beveled triangular classical pediments** with acroteria. |
| **Procedural Noise & Textures (fBM)** | [proceduralMaterials.ts](../src/world/proceduralMaterials.ts) | Upgraded to true tileable multi-octave 2D fBM noise for porous Carian ashlar limestone (with per-block tint & grime streaks), turbulent veined marble paving (*marmor Iassense* rose-accented C interpretation), 20-flute column shafts with drum joints, weathered *imbrex/tegula* roof tiles, and **domestic shuttered-window plaster facades**. |
| **Normal Mapping & Roughness Mapping** | [proceduralMaterials.ts](../src/world/proceduralMaterials.ts) | Linear Sobel tangent-space normal maps (`anisotropy = 8`) paired with physically varied roughness maps (foot-worn satin marble `0.28–0.56`, matte limestone `0.72–0.95`, bronze `0.30`). |
| **Triplanar Mapping** | [TerrainSurface.tsx](../src/world/TerrainSurface.tsx) | Replaced flat vertex-colored terrain with a world-space `MeshStandardMaterial.onBeforeCompile` shader blending **triplanar stratified Carian limestone rock** on steep slopes (`slope > 0.14`) with elevation-driven wet shore, shingle, terracotta earth, dry grass, maquis scrub, and pale karst summit biomes while preserving full shadows & fog. |
| **PBR + HDR Environment (IBL)** | [SceneLighting.tsx](../src/world/SceneLighting.tsx) | Added physical Preetham `<Sky />`, translucent procedural wispy cloud dome (zero volumetric cost), and `<Environment>` with `<Lightformer>` sun disc, sky zenith ring, Aegean sea horizon band, and warm limestone ground bounce so marble, bronze, and stone reflect real light. |
| **Ambient Occlusion (GTAO / N8AO)** | [App.tsx](../src/App.tsx) | Added `@react-three/postprocessing` **`<N8AO />`** (`halfRes` on Balanced, full-res + MSAA 4× on High; off on Low/Mobile fallback) for crisp contact shading beneath porticoes, columns, niches, and stairs. |
| **Soft Shadows (PCSS)** | [SceneLighting.tsx](../src/world/SceneLighting.tsx) | Tight hero shadow frustum (`±82 m`, `2048×2048` Balanced/High, `1024` Low) + Drei `<SoftShadows />` on High preset. |
| **ACES Tone Mapping (Single-Pass)** | [App.tsx](../src/App.tsx) | Enforced single-pass ACES: `<ToneMapping mode={ToneMappingMode.ACES_FILMIC} />` inside composer on Balanced/High; renderer-native `ACESFilmicToneMapping` when composer is off on Low. Never double-tonemapped. |
| **Water Caustics & Shoreline Foam** | [AegeanSea.tsx](../src/world/AegeanSea.tsx) | Baked real **Copernicus GLO-30** near terrain heights into a linear `DataTexture` so the Aegean Sea computes exact coastal depth per pixel: shallow crystal turquoise transparency → emerald → deep cobalt, animated shoreline foam hugging the real peninsula rocks, and depth-faded caustics. |
| **Alpha Masking & Instanced Foliage** | [proceduralMaterials.ts](../src/world/proceduralMaterials.ts), [IasosWorld.tsx](../src/world/IasosWorld.tsx) | Replaced dodecahedron trees with **3-card crossed alpha-masked silver-olive sprig canopies** (`alphaTest: 0.45`, `DoubleSide`) and **layered tapered cypress spires**. |
| **World Dressing** | [AgoraComplex.tsx](../src/world/AgoraComplex.tsx), [BouleuterionComplex.tsx](../src/world/BouleuterionComplex.tsx) | Recessed dark *tabernae* doorways & pilasters, rainwater gutter channel, sculpted amphorae, pilastered Bouleuterion *bema*, framed niche hood (`c = 1.516 m`), console-bracket doorway lintel (`a = 1.614 m`), bronze ring pulls, and recessed upper clerestory windows. |

## 3. Dependencies Changed
- Pinned `three` to `0.187.0` (clean peer compatibility with `postprocessing@6.39.6`).
- Added `@react-three/postprocessing@3.2.2`, `postprocessing@6.39.6`, `n8ao@2.1.2`.

## 4. Verification Results
| Check | Result | Details |
| --- | --- | --- |
| `pnpm run validate:data` | **PASS (0 errors)** | 18 sources, 19 features, 16 waypoints, 3 assets, 9 decisions. |
| `pnpm test` (`vitest run`) | **PASS (26/26)** | All `DATA-*`, `GEO-*` (incl. `E02` `k/a/c/e/j`), `WALK-*`, `UX-*`, `PERF-*`, `BUILD-*` intact. |
| `pnpm run typecheck` | **PASS (0 errors)** | Strict TypeScript clean. |
| `pnpm run build` + `audit-dist.ts` | **PASS** | `dist/` 5 files, `1,927,218 bytes uncompressed (~585 kB gzipped)`; zero restricted files/paths/secrets. |

## 5. Next Visual Pass Ideas (After Your Inspection)
Hard-refresh **http://localhost:5173/** and compare **Map → Shots A–F** (plus try **Settings → Graphics Quality: High** and **Lighting: Warm Late Afternoon**). Further targeted upgrades if desired:
- Monumental Agora **propylon** gateway & carved Ionic volutes on column capitals
- Detailed radial ***klimax* stair wedges** inside the Bouleuterion & Theatre
- Upgraded **Theatre**, **South Agora**, and **House of the Mosaics** pitched gable roofs & column profiles
- Baked portico **lightmap / bounce textures** or local GLB hero assets from Blender.
