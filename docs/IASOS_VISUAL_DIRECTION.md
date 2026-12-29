# Iasos 150 CE — Visual direction and rendering techniques
**Version 1.0 | Scene-specific companion to VISUAL_TECHNIQUES.md**

The owner's supplied 31-technique reference is the rendering catalog. Its implementation/CPU/GPU scores are relative cost estimates, not measured benchmarks, and are not additive. Consider every technique; apply selectively by scene asset and remove effects that do not improve an actual visual problem. Preserve spatial and chronological accuracy, usability and frame time over decorative effects.

## 1. Art direction: an inhabited Aegean city in the mid second century CE
Reference the Mediterranean light and sea around Iasos, but remove modern coastline development, asphalt, modern boats, contemporary vegetation arrangements, signs, utilities, excavation fences and other anachronisms from ancient view. Avoid marble-everywhere white fantasy, a uniform golden sepia filter, oversized monuments, generic Egyptian/Renaissance architecture, pristine copies or a ruined-city aesthetic. Polished, unpolished, dusty and weathered surfaces should coexist according to purpose, with enough subtle wear to feel occupied and maintained.

- **Public buildings:** fine stonework, controlled varied marble and ornament. Agora's polychrome marble program is documented by E04; do not guess exact quarry/pattern assignments as facts. Color variation and stone roughness should be original visual interpretations until evidence is extracted.
- **Domestic areas:** understated lime/plaster colors, textured stone plinths, wood, terracotta roofing, shades, modest furnishings. Courtyard floor patterns based on E12 evidence when verified, exact inscriptions/mosaic imagery only with legitimate source and rights.
- **Terrain and water:** real scale, pale stone, warm dry ground, graded shadows, blue-green Aegean shallows changing gradually to darker bay. Do not assume water depth, exact wave directions or historical climate beyond appearance.
- **Historical dressing:** optional pottery, baskets, simple wooden crates, ropes, market stalls, local plants and period-plausible craft objects. Use conservative period comparanda and label hypotheses; minimize crowd density and avoid repetitive decor on every doorway.
- **Lighting:** default clear late-morning or afternoon daylight, physically coherent sun direction; pick a representative season and time (not a stated historical event). Lighting should reveal marble relief and spatial depth. Optional warm sunset preset only after default validation; don't bake a different sun into comparisons.
- **Camera:** design materials for close walking at 1.65 m eye height. Art approval is based on views under a portico, at a facade and in a passage, not on a distant dollhouse screenshot.

## 2. Translate the complete technique catalog to this project
Codes: Core = recommend in v1 when useful; Selective = scene-specific after profiling; Defer = no default, optional later. Scores below are from owner catalog (Imp./CPU/GPU, 1–10).
| Technique | Scores | Decision | Iasos-specific use and guardrail |
| --- | --- | --- | --- |
| Beveling | 2/1/2 | Core | Subtle edges on column drums, stone blocks, stairs, pottery; preserve measured dimensions and silhouette. |
| Subdivision | 5/1/6 | Selective | Sculptural capitals, rounded vessels and hero curves offline only, simplify LODs; never subdivide the whole city at runtime. |
| Procedural modeling | 8/2/5 | Core | Deterministic stoa modules, tiles and documented parcel constraints; seed, cache, no overwriting measured monuments or streets. |
| Displacement mapping | 5/1/6 | Selective | Large cliff relief or important silhouette only, source terrain kept authoritative; match collision on accessible surfaces. |
| Procedural noise | 3/1/3 | Core | Fixed-seed color/weather variation and ground microdetail, not changing geospatial height/shape. |
| Procedural textures | 5/1/2 | Core | Generate original plaster/marble/wood/tile patterns offline and bake; consistent physical scale. |
| Normal mapping | 2/1/2 | Core | Masonry joints, roof tile relief, carved detail and floor wear; tangent-space convention tested under grazing light. |
| Roughness mapping | 2/1/2 | Core | Distinguish polished colored marble, rough stone, timber and damp harbour surfaces without artificial gloss. |
| Triplanar mapping | 5/1/6 | Selective | Irregular coastal rock and distant terrain where UVs stretch; use baked textures or simpler projection in mobile tier. |
| PBR materials | 3/1/4 | Core | Correct dielectric stone/plaster/terracotta/wood, metal only for evidenced objects; material library, consistent environment. |
| Glass transmission | 3/2/7 | Defer | No elaborate glass facades; if period-appropriate glass vessels are justified, one hero close-up only. |
| Subsurface scattering | 8/1/6 | Defer | Subtle optional effect on thin marble sculpture/foliage; normal/PBR first, no glowing stone. |
| Alpha masking | 2/1/3 | Core | Foliage cutouts and suitable fabrics, alpha-test shadows, limited overdraw. |
| Emissive materials | 2/1/1 | Selective | Lamps or hearth under optional dusk/night scene, not modern electric objects; no fake spill. |
| Fresnel rim lighting | 3/1/2 | Defer | Avoid stylized outline in historical view; useful in evidence-selection UI only; natural water Fresnel belongs in material. |
| Ambient occlusion (GTAO) | 5/2/6 | Selective | Contact under porticoes, columns and steps; baked AO/mobile fallback; avoid double-darkening and halos. |
| Soft shadows (PCSS) | 8/4/8 | Selective | High tier near Agora/courtyard, standard filtered/baked shadows baseline; control samples and shadow cascades/range. |
| Planar reflections | 6/6/8 | Selective | Optional high-tier harbour water from close viewpoint; reduced-resolution, throttled and culled, no per-frame full-city reflection. |
| Global illumination (baked) | 6/1/2 | Core | Indirect light beneath static porticoes/interiors; separate direct sunlight; if time-of-day variants, rebake or use suitable ambient approximation. |
| Bloom | 3/1/5 | Defer | Barely perceptible only for selected bright water glints/lamp scenes if justified; avoid all-over glow and washed-out stone. |
| ACES tone mapping | 2/1/1 | Core | One consistent output-stage tone map, preserve bright-light detail, UI untouched; check engine defaults to avoid double application. |
| Water caustics | 5/1/3 | Selective | Only on truly visible shallow seabed near coast; low-cost texture, fade by depth/shadow, depth an artistic assumption. |
| Flow maps | 5/1/3 | Selective | Directionally coherent shoreline foam and water animation; visualize broad harbour flow without claiming reconstructed hydrodynamics. |
| Particle systems | 5/4/6 | Selective | Small, rare wind dust/spray in sunlit areas only, object pool and density cap; no perpetual dramatic dust cloud. |
| Mist | 3/2/3 | Selective | Light horizon haze as sky/terrain depth cue; no fog hiding architecture or evidence. |
| Volumetric fog and lighting | 9/2/9 | Defer | Optional high-tier cinematic interior, not needed for default clear day; cheap analytic distance fog first. |
| God rays (screen-space) | 5/1/5 | Defer | Only if optional fixed view through a portico benefits; avoid edge/off-screen artifacts in walking camera. |
| Volumetric clouds | 9/1/10 | Defer | Sky dome/rights-cleared HDRI or simple gradient/procedural cloud texture baseline. Expensive volume not needed for archaeology. |
| Instanced foliage | 5/2/6 | Core | Sparse regional trees/low growth, spatial instancing tiles & cull, city scenes not covered in uniform modern trees. |
| World dressing | 5/3/4 | Core | Period-informed contextual items in appropriate spots, tagged as representative not findings. Keep sightlines and paths. |
| Fractal trees | 8/2/6 | Defer | Use few reusable low-detail species assets first. Add seeded variants offline only if obvious repetition. |

## 3. Material and lighting implementation requirements
- Store textures with proper color semantics: base-color/emissive in sRGB, normal/roughness/metalness/AO in linear data; do not bake visible light/shadows into base color except explicitly documented photogrammetry imagery used in modern evidence mode. Texture packing only where supported.
- Set material textures at plausible metric scales from reference details. No repeated giant stone veins or tiny roof patterns. Use original authored material textures or appropriately licensed assets, record source and license.
- Provide UV atlases, trim sheets for reusable architectural parts, tileable textures with per-instance variation, mipmaps and anisotropic filtering where helpful. Avoid texture seam across actual corners; bevel and mortar depth should look natural at walking distance.
- Lighting baseline: one directional sun plus environment/sky image-based lighting, filtered shadows limited to active districts, indirect bounce for interior and shaded walkways. Set exposure in a reproducible camera test and use ACES once. Environment lighting must not imply that a lamp lit a room from impossible directions. Visually compare sun angle and shadow edge with geometry.
- Distinguish water geometry (mostly surface mesh) from underwater approximation; render sea with normal layers at different scales, reflection approximation and shoreline/depth coloration. No blanket glass-like mirror reflection. On low tier use static environment reflection and small procedural ripples; on high tier update planar reflection sparingly while preserving frame time.
- Evidence mode uses a readable color overlay or outlines without replacing materials in normal view. Use color and labels/patterns for accessible classification; default historical appearance keeps confidence available through selection.

## 4. Presets and profiling
| Setting | Mobile / Low | Default balanced | Desktop high (opt-in) |
| --- | --- | --- | --- |
| Shadows | baked/few near, 1024, filtered | near shadow map 2048, standard filtering | PCSS only near hero district if tested |
| Ambient shading | baked AO / lightmap | baked + modest screen AO where visual seam | GTAO tuned, don't stack redundant AO |
| Reflections | sky color/environment | environment + water Fresnel/material | selected low-resolution planar reflection only |
| Displacement | normal-map relief | limited terrain & selected static meshes | selected authored relief with LOD/collider checks |
| Textures | 512–1024 repeated, selective hero 1K | 1K–2K kit, hero selectively higher | 2K–4K only justified hero close-ups |
| Foliage | reduced instances/LOD cards | spatial instancing with variants | measured denser variants within budgets |
| Sea and atmosphere | simple sky/wave/shore | normal layers, gentle distance haze | optional caustics / subtle effects if profiled |
| DPR cap | adaptive 1.0–1.25 | adaptive up to 1.5 | up to device capability only within budget |
| Post | tone map only | tone map + selective effects | controlled selective effects; no full-screen volume by default |

These settings are proposed limits, not current measured results. Render tiers never alter archaeological dimensions or gameplay collision. Switching graphics settings should not reset the player or historical layer. Auto quality monitors sustained frame time with hysteresis and visible manual override; don't thrash quality every frame.

### Camera validation shots (same lens, frame, sunlight, resolution)
A. Eye-level entry to Agora, long view of columns, doorway height and floor regularity.
B. Under shaded colonnade looking into bright square (exposure/bounce/contact).
C. Inside Bouleuterion, grazing light on seating and shadow on corridor.
D. Residential alley with terrace stairs and roofs; avoid repetition.
E. Theatre overlook with harbour and city skyline, confirm correct slope.
F. Low sea-level harbour viewpoint, verify horizon, water and quay contact.
G. Orthographic source comparison, no cinematic effects.
Record before/after screenshot + measured triangle/draw calls/frame-time deltas for each material or expensive technique. Keep the cheaper technique if it looks equally suitable in user-facing views.

## 5. Antigravity improvement prompts (apply one at a time)
- Read owner VISUAL_TECHNIQUES.md. Inspect Agora materials at eye height, identify at most three visual issues, propose the smallest technique changes and likely budget impact. Do not change geometry footprint or add effects by default.
- Compare a single material (polished marble versus limestone) under identical direct and indirect light. Improve roughness/normal/bevel and material calibration before changing exposure.
- Inspect portico contact shadows and interior indirect light. Try baked bounce or AO, compare same positions, avoid double-darkening. Provide mobile fallback.
- Profile water from a fixed harbour viewpoint. Compare environment-based material versus reduced-resolution planar reflection, keep expensive mode optional, preserve coastline and performance.
- Inspect terrace house kit for repeating roof silhouettes and monotone plaster. Introduce seeded visual-only variation within established plot, phase and height constraints; do not change evidence or collisions.
- Profile low/mobile first with a complete walking path. Report the largest frame-time bottleneck, propose one reversible change and compare with fixed camera trace. Keep evidence and walkability intact.

Art direction sign-off requires strong, natural daylight composition at human scale, readable shape of Iasos and no unsupported factual representation. More effects is not a success metric.
