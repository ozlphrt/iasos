# Iasos 150 CE — First-person walkthrough and user experience
**Version 1.0 | Primary product requirement**

## 1. Experience objective
The user wants to stand inside ancient Iasos and look around while walking. A fully orbitable 3D map is insufficient. On launch the user can enter a stable, human-scale scene, turn in any direction, follow real or transparently interpretive paths, climb appropriate terrain and enter selected accessible public architecture. The default scene should make the geography comprehensible without UI clutter. Aerial and boat viewpoints support orientation, not substitute for foot movement.

## 2. Start and mode design
- Landing screen: project identity "IASOS · CIRCA 150 CE", short subtitle "Evidence-based historical reconstruction". Show concise note that reconstructed portions vary in confidence. Provide Enter City, View Map/Overview, settings. If provisional terrain, prominently state "Provisional georeferencing; not survey accurate".
- Enter City: load active district assets AND colliders first, then spawn at a verified point near Agora/land approach. Set eye-level orientation facing identifiable monument; never spawn in a wall, on roof, under ground or in water. Offer one-click reset/return.
- Three separate camera modes: Walk (default), Overview (orbit or drone-like view, non-physics), Harbour View (boat-height camera along safe interpretive path). No real navigation claim. Overview teleport only to validated foot waypoints, not arbitrary ground clicks; show if destination not yet loaded/available. Transition smoothly but respect reduced motion option.
- Persistent small HUD: location name, compass, current date/period, minimap button, graphics/current mode, optional evidence inspector. Controls should disappear or reduce when walking unless user toggles. No screen clutter, oversized panels or excessive animations.

## 3. Desktop controls
| Input | Behavior |
| --- | --- |
| W/A/S/D and arrows | Ground-relative forward/back/strafe relative to camera yaw; normalized diagonal so no faster diagonal movement |
| Mouse | Yaw and pitch with pointer lock only after deliberate Enter/click; clamp pitch near vertical (about ±85°), adjustable sensitivity |
| Escape | Release pointer lock, pause input; settings accessible without drift |
| Shift hold | Optional faster movement, disabled by default or setting; no jumping required to explore |
| E or interaction button | Inspect selected feature or doorway from appropriate distance; don't block movement unless panel opens |
| M | Open/close map, input focus appropriately released |
| R | Restore nearest verified safe waypoint, with confirmation if it would abandon user position |
| Click-drag fallback | Look around without pointer lock, browser capability fallback; keyboard remains functional |

No automatic camera bob, sway, excessive depth-of-field, auto-pan or motion blur. Add optional subtle bob only after walking comfort test; toggles for reduced-motion mode and sensitivity. Gamepad optional post-MVP; map UI must be operable with keyboard. Do not capture keys while text fields or settings focused.

## 4. Touch/mobile controls
- Left thumb virtual joystick for movement; right-side drag to look; support simultaneous independent touches. Prefer landscape for walkthrough, but support portrait and resize gracefully. Keep thumb regions away from browser gestures and unsafe areas.
- Provide accessible alternative tap-to-select safe waypoints plus drag look for users who do not want dual joysticks. UI controls ≥44 CSS px, safe insets for iPhone, no pointer-lock dependency. Prevent scroll only on the interactive canvas while active; settings panels scroll normally.
- On orientation change, pinch zoom or focus loss: release movement safely, retain camera/position, recompute viewport and input region. Fixed timestep avoids accelerated physics when mobile frames drop. Switching modes or browser tab never traps pointer or keeps motion stuck.
- On iOS Safari test first, including rendering context loss and long-session memory, then Android Chrome and desktop browsers. Keep graphics tier adaptive and manual quality settings visible.

## 5. Collision, locomotion and spatial comfort
All world units = metres. Player dimensions here are proposed UX parameters, not historical claims:
- adult camera eye height 1.65 m; avatar capsule total ~1.75–1.80 m, radius ~0.28 m; tune accessibility to existing measured openings;
- default walk ~1.35–1.6 m/s, optional faster ~2.5 m/s, acceleration/damping to avoid sudden camera jerk; no movement speed from render delta alone;
- fixed physics tick around 60 Hz, with accumulator/max catch-up to avoid tunneling after frame spikes; use interpolation on camera/render, collision checks for diagonals and rapid movement;
- step height around 0.20–0.25 m and max walk slope around 40° initially. Tune to physically represented historic stairs; use simplified collision ramps on stair flights and true tread shapes where feasible. Never change documented geometry silently to fit controller. If path physically not usable, block it and provide an explicitly interpretive accessibility bypass/waypoint.
- Ground snap only while grounded and within safe distance; handle ramps, thresholds, terraces, ceiling clearance and normals. No jumping or climbing walls by default; prevent stepping into visually unsafe voids, sea or steep cliffs.
- Use separate static coarse colliders (walls, columns, floors, thresholds, terrain and roofs) and kinematic controller sweeps; decorative pots, vegetation and marble trim may be nonblocking unless needed. Avoid baking render LOD changes into collisions. Test narrow spaces from both directions.
- Invisible barriers only in well-justified areas not yet modeled, cliff edge or dangerous water. Prefer visible natural closure or simple "Area not reconstructed" marker; don't invent a solid wall and call it historical.
- Maintain nearest last-safe grounded position and named waypoint. If physics invalid, missing tile, fell through seam or tab suspended, stop movement, restore safely and explain briefly. No teleport into unknown geometry.
- Collision streams in before render sector becomes walkable. Load adjoining district while near border. If loading slow, stop at stable boundary with progress; never let walking character drop into unloaded space.

## 6. Navigation and supported routes
Routes defined by evidence-backed paths, marked interpretive connectors where necessary, safe waypoints and directed edges validated for grade and clearances. Do not assume exact street routes from map labels. A point of interest is not a valid walking destination until there is a safe approach.

| Route | User experience | Required checkpoints |
| --- | --- | --- |
| Civic arrival | Approach from isthmus/entrance to Agora | Spawn, approach, square threshold, view north/east/south/west |
| Agora circulation | Walk under accessible colonnades, inspect materials, crossing open square | Four or feasible verified sides, stairs/thresholds, no deadlock |
| Bouleuterion | Reach entrance and accessible seating/passages | Doorway, orchestra view, return path, roof/ceiling check; not all tiers require entry if uncertain |
| Terrace ascent | Move toward theatre along verified/labelled interpretive route | Elevation transition, staircase/grade, theatre entry/overlook |
| Terrace housing | Walk through representative domestic street, optionally enter one verified/conditional house | Doorway, terrace/corridor, courtyard, safe return |
| Harbour approach | Reach sea-facing public viewpoint on each side where route is supported | Quay boundary, water/cliff constraints, look back at city |
| Overview | See full peninsula, select landmark and return to walking | Stable orbit target, waypoint selection, safe return |
| Harbour view | Look at city from water-level camera, simple guided motion | No land collisions/flying under sea; label interpretive viewing route |

Design guided "short tour" with stops as a convenience, not forced sequence; free movement always possible. Provide a waypoint list if route is inaccessible due to evidence/asset issues. Each waypoint uses stable ID and local metric coordinates, mapped to valid feature and historical mode. Save last visited safe waypoint/settings locally only; no required account, analytics or external map API.

## 7. Evidence interaction and time comparison
- Selecting a landmark opens a compact panel: name, phase/date confidence, known facts in brief, source links with pages/figures, reconstructed features and conjectural choices, interesting details. Include source attribution.
- Toggle "Evidence confidence": color/pattern per component, optional strict mode hiding D and/or C, legend accessible to color-blind users. Unknown areas do not pretend to be 100% known; show "not reconstructed." Data inspector can reveal measured dimensions/source in development review view.
- "Then / Evidence now": same camera and coordinates; 150 CE reconstructed mode vs present evidence/ruins mode. If authorized photo meshes not available, render measured surviving outline/partial ruins and clearly label as evidence mode, not current photo scan. A slider/split shows transitions only after matching coordinate frames and layers. Never blend incompatible colliders: pause, resolve a safe valid waypoint or switch collision dataset atomically.
- Date display fixed around 150 CE in v1; show theatre earlier phases and later basilica in explanatory cards/evidence layers without placing them in the ancient view. Later timeline extension is optional.
- Ancient world geometry and user interface should be visually distinct. The educational overlay is modern UI; no modern labels rendered as fake ancient signage.

## 8. Comfort and failure recovery
Settings: look sensitivity, invert Y, field-of-view (around 75° vertical or equivalent chosen consistently; clamp to comfortable range), walking speed toggle, reduced motion, graphics level, text size and minimap visibility. Keep camera at human scale with a stable horizon.
- Asset failure: fallback schematic box with same footprint, evidence label, valid collider if safe; don't leave invisible solid obstacles. If fallback cannot be safely navigated, restrict that path with clear map status.
- Context loss: pause, retain waypoint and settings, attempt renderer recovery or show reload prompt. No endless spinner.
- Optional installable/offline app: cache shell and required licensed near district assets after user opts in, show storage size and progress. Offline evidence references may be unavailable; show cached metadata. Do not precache large raw datasets; handle stale version manifests consistently. No forced PWA install.
- Privacy: no live location permission needed; the user's physical location is irrelevant to digital walking.

## 9. Acceptance
The primary success demonstration is a continuous five-minute walk from a validated arrival waypoint through the Agora and Bouleuterion area to a terrace/theatre viewpoint, and a separate route to the harbour. The user can stop, look up and down, examine features and return to map without getting stuck. Every obstacle corresponds to visible geometry or clearly indicated incomplete scope. Close-up visual fidelity, no player clipping/tunneling, no falling through terrain, no modern structures in 150 CE mode, sensible UI on mobile. If source gaps prevent some paths, record exactly which ones and deliver the remaining connected path without overstating coverage.
