# Visual techniques for real-time 3D

Use this catalog to choose visual improvements for an existing app, game, simulation or 3D viewer. The 31 prompts are engine-independent. The cost estimates assume a moderately complex Three.js or React Three Fiber scene.

## Using this guide with Antigravity

Keep this file in your project root. Use it as a reference, not a checklist of effects to enable. The **Best suited for** column describes the kinds of assets and visual problems each technique addresses. The **Sample prompt** column gives a standalone instruction you can copy into a request.

### Choose improvements before changing code

> Read `VISUAL_TECHNIQUES.md` and inspect the project's renderer, assets, camera views and existing effects. Identify up to three visual issues worth fixing. For each, name the affected asset or material, recommend a technique from the guide, explain why it fits and identify the likely performance cost. Flag any effect already in use. Do not edit code yet.

### Implement one improvement

> Apply the selected technique only to the affected assets. Follow the matching sample prompt in `VISUAL_TECHNIQUES.md` and adapt it to the existing renderer. Preserve the visual style, controls, interaction, physics and UI. Compare before and after from the same camera position, lighting and resolution. Report the files changed, the visible difference and any measured frame-time change. If you cannot measure performance, say so.

## Reading the scores

**Imp.** = implementation effort. **CPU** and **GPU** = estimated additional work per frame. All three use a **1–10 scale**: 1 is minimal, 5 is moderate and 10 is very high. These are relative estimates, not benchmarks, and should not be added together.

- **Baked** means calculated ahead of time and stored as an asset. The runtime score excludes the cost of generating that asset.
- **Live** effects can cost more when the camera, lights or geometry move. Resolution, screen coverage, draw calls and sample count all matter.
- For a quick comparison, use the same device, camera path, resolution and quality settings. Check frame time in milliseconds, not just FPS.

## Choosing between similar techniques

- **Surface looks flat:** start with normal mapping for fine relief. Use displacement when the outline or cast shadow needs to change. Use roughness mapping when the problem is uniform shine.
- **An object looks like it floats:** try ambient occlusion for contact shading. Use soft shadows when the shadow edge itself needs to change with distance.
- **A bright surface looks dull:** use emissive materials for self-lit color, bloom for a halo and a separate light for spill onto nearby surfaces.
- **The air looks too clear:** try mist for local haze, screen-space god rays for a visible light source or volumetric lighting for beams that need to respond to three-dimensional occlusion.

## Geometry

| Technique | Imp. | CPU | GPU | Best suited for | What it does | Sample prompt |
| --- | ---: | ---: | ---: | --- | --- | --- |
| **Beveling** | 2 | 1 | 2 | Hard-surface models in product viewers, mechanical simulations and architectural scenes. Use on edges that look unnaturally sharp in close-ups. | Rounds sharp edges so they catch a thin strip of light. A small bevel makes a metal panel look manufactured rather than like a plain box. | Add subtle bevels to sharp edges so they catch the light. Scale the bevel width to each object and preserve its dimensions and collision geometry. |
| **Subdivision** | 5 | 1 | 6 | Curved silhouettes on characters, vehicle bodies, sculpted furniture and organic forms. Use when the outline looks angular, even with smooth shading. | Adds geometry to smooth a faceted curve. Unlike smoothing normals, it changes the outline. Extra levels quickly multiply the polygon count. The score assumes a prebuilt mesh. | Apply one subdivision level to visibly faceted curves. Preserve intentional creases and compare the silhouette and triangle count before increasing the detail. |
| **Procedural modeling** | 8 | 2 | 5 | City builders, modular environments, parametric models and simulations that need repeatable variations from a small set of inputs. | Builds geometry from rules rather than placing every object by hand. A seeded generator can produce the same marina layout every time. Rebuilding geometry every frame can make the CPU cost high. | Generate repeated geometry from adjustable rules for size, spacing and variation. Use a fixed seed and rebuild only when the parameters change. |
| **Displacement mapping** | 5 | 1 | 6 | Rock ridges, embossed patterns, deep cracks and sculpted terrain viewed from the side. Use when the relief should change the outline or cast shadows. | Moves mesh vertices to create physical relief. It changes the silhouette and can cast shadows, but needs enough vertices to represent the detail. | Use a height map to displace the mesh where surface relief should alter the silhouette. Reserve fine detail for normal mapping and keep shadows aligned. |

## Textures

| Technique | Imp. | CPU | GPU | Best suited for | What it does | Sample prompt |
| --- | ---: | ---: | ---: | --- | --- | --- |
| **Procedural noise** | 3 | 1 | 3 | Terrain height, cloud density, uneven paint, surface wear and repeating materials that look too uniform. Use a stable seed for repeatable scenes. | Produces irregular but coherent variation. Broad noise can shape terrain; finer noise can break up a repeated surface pattern. | Use seeded procedural noise at two scales to break up visible repetition. Keep the variation stable as the camera moves and preserve the overall shape. |
| **Procedural textures** | 5 | 1 | 2 | Wood grain, marble veins, brushed metal, fabric weaves and tile patterns. Useful for configurable materials or large surfaces that would reveal texture tiling. | Generates a surface pattern from rules, often using noise as one ingredient. A wood shader can control grain direction, knots and color independently. The score assumes a baked texture. | Generate procedural textures that match the existing materials. Expose pattern scale and variation, and bake static results so they are not regenerated each frame. |
| **Normal mapping** | 2 | 1 | 2 | Fine scratches, stitching, grooves, pores and small-scale brickwork. Best when the surface needs detail but its outline can stay flat. | Changes how light hits a surface to suggest fine relief. It can make deck grooves visible without adding polygons, but the outline stays flat. | Apply normal maps to add fine surface detail without increasing polygon count. Match the texture scale to the object and check the lighting at shallow angles. |
| **Roughness mapping** | 2 | 1 | 2 | Fingerprints on glass, worn paint, wet patches, polished edges and brushed metal. Most visible under moving highlights or a detailed environment map. | Controls reflection sharpness across a surface. A polished center can reflect a crisp highlight while worn edges scatter it, even with identical paint color. | Use roughness maps to vary reflection sharpness across each surface. Keep the base color unchanged and avoid making every material equally glossy. |
| **Triplanar mapping** | 5 | 1 | 6 | Cliffs, cave walls, boulders and procedural meshes with missing or stretched UVs. Avoid it for labels or patterns that must align precisely. | Blends texture projections from three axes. It avoids stretched textures on steep cliffs or irregular rocks without requiring hand-authored UV coordinates. | Use triplanar mapping where textures stretch across irregular geometry. Match the scale along all three axes and blend the projections without visible seams. |

## Materials

| Technique | Imp. | CPU | GPU | Best suited for | What it does | Sample prompt |
| --- | ---: | ---: | ---: | --- | --- | --- |
| **PBR materials** | 3 | 1 | 4 | Product configurators, realistic vehicles, interiors and equipment simulations. Particularly useful when different materials must remain distinct as lighting changes. | Physically based rendering uses properties such as metalness and roughness to distinguish chrome, painted fiberglass and rubber under the same lighting. | Use physically based materials with appropriate metalness and roughness. Match the environment lighting to the scene and preserve the existing color palette. |
| **Glass transmission** | 3 | 2 | 7 | Glassware, lenses, transparent enclosures and windows in close-up. Use when refraction matters rather than simply showing objects behind a surface. | Lets you see through glass while retaining reflections and bending the view behind it. Unlike simple transparency, it can show the thickness of a lens or window. | Use transmission for transparent materials that need refraction. Match the apparent thickness to the geometry and keep objects behind the surface readable. |
| **Subsurface scattering** | 8 | 1 | 6 | Skin, wax, jade, marble, translucent plastic and backlit leaves. Most useful when light should show through thin parts of an otherwise opaque object. | Simulates light entering a material and spreading beneath its surface. Backlit leaves, wax and skin look softer than opaque plastic. | Add subtle subsurface scattering to materials that transmit light internally. Let thinner areas brighten under backlighting without making the whole surface glow. |
| **Alpha masking** | 2 | 1 | 3 | Leaf cards, perforated panels, chain-link fences, grilles and cutout decals. Best for crisp holes rather than gradual transparency. | Cuts out the opaque parts of a texture, such as leaves or a mesh grille. It works well for crisp holes but cannot reproduce gradual transparency. | Use alpha masking for textures with sharp cutouts. Match the visible edges in the shadow pass and check that thin details remain visible at a distance. |
| **Emissive materials** | 2 | 1 | 1 | LEDs, illuminated controls, screens, signs and glowing game objects. Use when the surface should remain visible in shadow without lighting the whole scene. | Makes a surface appear self-lit even in shadow. An emissive screen does not, by itself, illuminate the dashboard around it. Bloom is a separate effect. | Use emissive materials for self-lit surfaces. Keep visible details legible in darkness and add separate local lighting only where nearby surfaces need illumination. |

## Lighting and shadows

| Technique | Imp. | CPU | GPU | Best suited for | What it does | Sample prompt |
| --- | ---: | ---: | ---: | --- | --- | --- |
| **Fresnel rim lighting** | 3 | 1 | 2 | Selected objects in editors, dark products against dark backdrops and stylized character silhouettes. Best when the subject blends into the background. | Increases edge brightness at grazing viewing angles. It can separate a dark object from a dark background, but an exaggerated rim looks like an outline. The effect follows the view angle, not a fixed light position. | Add a subtle Fresnel rim to separate the subject from its background. Concentrate the effect at grazing angles and avoid a solid outline. |
| **Ambient occlusion (GTAO)** | 5 | 2 | 6 | Interiors, assembled parts, stacks of objects and tabletop games. Use when contact points look flat or objects appear to float. | Estimates how much ambient light nearby geometry blocks. It deepens contact points under furniture and around joints, helping objects look grounded. | Add ground-truth ambient occlusion (GTAO) to clarify contact points. Match the radius to the scene scale and avoid dark halos around edges. |
| **Soft shadows (PCSS)** | 8 | 4 | 8 | Daylight scenes, architectural walkthroughs and close-ups of raised objects. Best when the distance between an object and its shadow varies visibly. | Makes a shadow sharp near its caster and progressively softer as the gap to the receiving surface grows. More shadow samples generally mean more GPU work. | Use PCSS for the main shadow-casting light. Keep contact shadows sharp and soften them with distance. Provide a cheaper fallback for lower-end devices. |
| **Planar reflections** | 6 | 6 | 8 | Mirrors, polished floors, calm water and reflective display stands. Best for a prominent flat surface that needs to reflect moving objects. | Renders the scene from a reflected viewpoint. It can show a moving boat in the water, but each reflective plane can require another scene render. | Add planar reflections only to flat surfaces that need them. Render at reduced resolution and exclude objects that do not contribute visibly to the reflection. |
| **Global illumination (baked)** | 6 | 1 | 2 | Static rooms, architectural models, fixed exhibition scenes and game levels with stable lighting. Useful for bounced color and indirect light in corners. | Simulates bounced light. For example, sunlight hitting a teak floor can warm the underside of a white seat. Baked lighting suits static interiors; live GI can respond to moving lights. Live GI can cost 9–10 on the GPU. | Bake indirect lighting for static geometry. Keep direct lighting separate, avoid counting it twice and preserve dynamic lighting on moving objects. |

## Post-processing

| Technique | Imp. | CPU | GPU | Best suited for | What it does | Sample prompt |
| --- | ---: | ---: | ---: | --- | --- | --- |
| **Bloom** | 3 | 1 | 5 | Neon signage, bright indicators, headlights, energy effects and night scenes. Use to add a halo around a light source, not to brighten every surface. | Spreads light from bright pixels into a soft halo. It makes LEDs and headlights look luminous, but excessive bloom washes out nearby details. | Apply selective bloom to the brightest areas. Keep the halo narrow enough to preserve detail and exclude interface elements from the effect. |
| **ACES tone mapping** | 2 | 1 | 1 | High-contrast scenes with bright skies, sunlit metal, emissive objects or dark interiors. Check whether the renderer already applies tone mapping. | Compresses bright values so sun glints and headlights retain more detail on a normal display. It can also change the apparent saturation of bright colors. | Apply ACES tone mapping once at the output stage. Adjust exposure to retain detail in bright highlights and dark areas without changing interface colors. |

## Water and particles

| Technique | Imp. | CPU | GPU | Best suited for | What it does | Sample prompt |
| --- | ---: | ---: | ---: | --- | --- | --- |
| **Water caustics** | 5 | 1 | 3 | Pools, aquariums, underwater scenes and shallow-water simulations. Best when the viewer can see a submerged surface receiving focused light. | Moving light patterns appear where waves focus sunlight onto a shallow seabed or hull. An animated texture is cheaper than simulating the light paths. The score assumes an animated texture. | Project animated water caustics onto submerged surfaces. Match the pattern to the water motion and fade it with depth and shadow. |
| **Flow maps** | 5 | 1 | 3 | Rivers, animated lava, smoke trails, energy fields and flowing fabric patterns. Use when motion needs to follow local curves or obstacles. | A direction texture tells water or foam which way to move at each point. It lets currents bend around obstacles instead of sliding uniformly across the scene. | Use a flow map to control the direction and speed of animated surface textures. Blend two offset animation cycles to hide the loop reset. |
| **Particle systems** | 5 | 4 | 6 | Impacts, sparks, dust, precipitation, exhaust, spray and interactive feedback. Best for many short-lived elements rather than continuous solid surfaces. | Animates many small elements such as spray, dust or sparks. The cost depends on the number of live particles, how they move and how much they overlap. | Use a particle system for transient effects. Tie emission to the event that triggers it, reuse particles and cap the active count to limit overdraw. |

## Atmosphere

| Technique | Imp. | CPU | GPU | Best suited for | What it does | Sample prompt |
| --- | ---: | ---: | ---: | --- | --- | --- |
| **Mist** | 3 | 2 | 3 | Low-lying haze, distant hills, waterfalls, forest clearings and localized spray. A good fit when the effect needs soft depth but no visible light shafts. | Thin layers of translucent haze soften distant detail or suggest spray. Overlapping layers can become expensive when they cover most of the screen. | Add localized mist with soft edges and gradual depth fading. Keep the main subject visible and limit overlapping transparent layers. |
| **Volumetric fog and lighting** | 9 | 2 | 9 | Sunlit interiors, smoky stages, tunnels and forests with beams crossing the camera view. Use when light and shadow must change within the haze. | Light scatters through a three-dimensional volume, making beams and pockets of shadow visible. Ordinary distance fog can fade the background but cannot reproduce those lit volumes. | Add volumetric fog that responds to the scene lighting and shadows. Limit sampling and offer simple distance fog as a lower-cost fallback. |
| **God rays (screen-space)** | 5 | 1 | 5 | Sunlight through trees, windows or architectural openings in controlled camera shots. Best when the light source stays on screen. | A screen-space effect creates shafts of light from a visible source and nearby silhouettes. It is cheaper than full volumetric lighting but can fail when the source moves off screen. | Add screen-space god rays from the main light source. Use an occlusion mask and fade the effect as the source leaves the frame. |
| **Volumetric clouds** | 9 | 1 | 10 | Flight simulators, weather visualizations and open-world skies with moving cameras or changing daylight. Prefer a sky texture for distant static clouds. | Samples a three-dimensional density field to give clouds depth, self-shadowing and changing shapes. The cost rises with the number of samples taken along each viewing ray. | Render volumetric clouds with adjustable density, wind and lighting. Limit ray samples and provide a static sky fallback for lower-end devices. |

## World building

| Technique | Imp. | CPU | GPU | Best suited for | What it does | Sample prompt |
| --- | ---: | ---: | ---: | --- | --- | --- |
| **Instanced foliage** | 5 | 2 | 6 | Forests, grasslands, landscaping and large terrain scenes with many repeated plants. Group by shared mesh and material to reduce draw calls. | Shares geometry and materials across many plants to cut draw calls. It reduces CPU overhead, but dense overlapping leaves still cost GPU time. The GPU score assumes dense coverage. | Use instancing for repeated vegetation. Vary scale and rotation, group instances into spatial tiles and skip tiles outside the camera view. |
| **World dressing** | 5 | 3 | 4 | Game levels, interiors, virtual sets and interactive exhibits that feel empty. Choose props that explain how a place is used without hiding controls. | Adds small objects that tell you how a place is used. A few ropes, cleats and fenders can make a marina feel lived in without changing the main scene layout. | Add a few context-appropriate details to make the environment feel used. Reuse existing assets and keep interactive elements and sightlines clear. |
| **Fractal trees** | 8 | 2 | 6 | Procedural landscapes, botanical simulations and stylized forests. Best when branching patterns, species variation or growth are part of the experience. | Builds branching structures by repeatedly splitting and shortening branches. A few extra generations can greatly increase the number of branches and leaves. | Generate trees with seeded recursive branching. Limit branch depth, reuse a small set of variants and simplify distant silhouettes. |
