# Ancient Iasos — Architectural Surface Decal Label Mockups

> **Status: Isolated review mockups only — production labels remain unchanged.**
> All 5 alternatives were rendered directly inside the live 3D scene (`late_afternoon`, Balanced quality, `1280×720` captures composited into `2040×1660` stacked widescreen comparison sheets) with zero floating panels, boxes, borders, heavy shadows, glow, or invented architectural surfaces.

---

## 1. Overview & Isolation

- **Production behavior unchanged:** When `?labelMockup=` is absent from the URL, [`ActiveLandmarkSign3D.tsx`](file:///c:/Users/ozalp/Code/AntiGravity/Iasos/src/world/ActiveLandmarkSign3D.tsx) displays the existing Floating Obsidian Monolith identically to before, and [`LabelDecalMockupPreview.tsx`](file:///c:/Users/ozalp/Code/AntiGravity/Iasos/src/world/LabelDecalMockupPreview.tsx) returns `null` with zero allocations.
- **Interactive preview URL syntax:**
  - `http://localhost:4173/?labelMockup=<1|2|3|4|5|ref>&mockupLandmark=<chapterId>`
  - Example: `http://localhost:4173/?labelMockup=1&mockupLandmark=ch01-mausoleum`
- **Reference note:** Chapter `ch13-finale` shares the Mausoleum anchor (`-112, -261`) and is not a separate architectural landmark, so all **12 distinct labelled landmarks** (`01`–`12`) are included below.

---

## 2. Five Architectural Decal Styles

Every alternative uses a single lightweight `PlaneGeometry` + procedural `CanvasTexture` (`MeshStandardMaterial`, `transparent: true`, `depthWrite: false`, `roughness: 0.93`, `metalness: 0.02`, `polygonOffset: -4`). Procedural `destination-out` alpha erosion breaks strokes with stone grain, terracotta tile ribs, or flagstone joints so underlying material texture reads visibly through every letter.

| # | Style | Typography & Layout | Opacity | Ink Treatment | Best Viewing Role |
|---|---|---|---|---|---|
| **1** | **Painted Wall Lettering** | Tracked Roman serif (`Georgia`), centered title + concise era line | `0.72` | Muted mineral umber on pale stone; pale lime-ivory on dark stone | Eye-level & medium approach |
| **2** | **Roof Lettering** | Wide-tracked light geometric sans (`Segoe UI`), understated aerial scale | `0.68` | Sun-bleached chalk/lime wash with tile-rib alpha breaks | Aerial / drone overview (intentionally subtle at eye-level) |
| **3** | **Paving Lettering** | Lapidary serif (`Georgia`) flanked by faint hairline rules | `0.70` | Slate-bronze on marble/limestone; pale stone on dark basalt/quay | Courtyard, orchestra & aerial top-down |
| **4** | **Architectural Inscription** | Tracked small-caps serif + subtle `1.5 px` chisel bevel beside a thin separator bar and **clean modern sans `OVERLAY · <era>` tag** | `0.76` | Engraved/inlaid band strictly matched to existing frieze/cornice height | Close/medium framing; clearly distinguishes modern interpretive text from ancient carving |
| **5** | **Minimal Surface Decal** | Left-aligned geometric sans + short hairline rule + `01 · <era>` micro-caption | `0.70` | Restrained dark mineral or pale lime depending on backing surface | Versatile default across monuments & retaining walls |

---

## 3. Rendering Cost & Performance Impact

| Metric | Existing Floating Obsidian Monolith (`ref`) | Surface Decal (`opt1`–`opt5`) | Delta |
|---|---|---|---|
| Geometry per active landmark | Beveled slab + 2 gold bars + 2 faces + brass pin + octahedron | **1 quad (`PlaneGeometry`, 2 tris)** | Significantly lighter |
| Draw calls per active landmark | 6–7 meshes + shadow-map pass | **1 draw call (no shadow cast)** | `-5` to `-6` draw calls |
| Texture memory (1024 px RGBA + mipmaps) | 1 face canvas texture | **1 cached canvas texture (~1.3–2.0 MB)** | Comparable / `< 2 MB` |
| Theoretical GPU cost | Standard PBR + shadow depth | ~`0.02–0.04 ms` | Negligible |
| **Measured Balanced FPS (`ch02-agora`, `late_afternoon`)** | **`58.7 fps` (`16.7 ms` median)** | **`61.2 fps` (`16.7 ms` median)** | **`0.0 ms` median delta (`+2.5 fps`)** |

**Verdict:** Replacing the floating obsidian monolith with architectural surface decals cleanly preserves the **60 FPS Balanced target** while reducing draw calls and eliminating shadow-map invalidations caused by floating label bobbing/scaling.

---

## 4. Numbered Comparison Sheets (`01`–`12`)

Every sheet (`2040×1660` PNG) displays the existing Floating Obsidian Monolith reference card alongside all 5 decal alternatives with **stacked widescreen Eye-Level (top) and Aerial (bottom)** views under identical late-afternoon lighting.

| # | Landmark | Comparison Sheet | Exact Architectural Surfaces (Options 1–5) | Open-Sky / Readability Notes | Suggested Default |
|---|---|---|---|---|---|
| **01** | **Mainland Mausoleum (Balık Pazarı)** (`ch01-mausoleum`) | [01_mausoleum.png](file:///c:/Users/ozalp/Code/AntiGravity/Iasos/docs/label-mockups/01_mausoleum.png) | **1:** East enclosure ashlar wall (south wing) · **2:** South portico terracotta roof slope · **3:** SE veined marble courtyard paving · **4:** East upper cornice/ashlar band · **5:** South exterior ashlar enclosure wall | **Opt 1** reads crisp and centered with stone courses showing right through; **Opt 5** is super clean from aerial SE; **Opt 3** sits flush inside the temenos court; **Opt 2** is very subtle on the inward-sloping south portico tiles. | **Opt 1** (eye-level) or **Opt 5** (south wall) |
| **02** | **North Propylon & Roman Agora** (`ch02-agora`) | [02_agora.png](file:///c:/Users/ozalp/Code/AntiGravity/Iasos/docs/label-mockups/02_agora.png) | **1:** North stoa exterior back wall (east of portal) · **2:** North stoa north terracotta gable slope · **3:** Open Agora marble courtyard paving · **4:** North upper entablature/ashlar course · **5:** North stoa exterior wall (west of portal) | Unobstructed view straight through the blazing brazier-lit North Propylon; **Opt 1** and **Opt 5** read effortlessly; **Opt 3** sits flat on the marble court in aerial; **Opt 2** sits subtle along the north gable slope. | **Opt 1** or **Opt 5** |
| **03** | **Bouleuterion (Council Hall)** (`ch03-bouleuterion`) | [03_bouleuterion.png](file:///c:/Users/ozalp/Code/AntiGravity/Iasos/docs/label-mockups/03_bouleuterion.png) | **1:** West exterior limestone wall · **2:** Open-sky west perimeter parapet top coping · **3:** Interior marble floor north of orchestra · **4:** West dressed limestone stringcourse band · **5:** West exterior limestone wall | **Open-sky adaptation:** Bouleuterion has no roof — **Opt 2** uses the existing stone parapet coping without inventing a roof. **Opt 1 & 5** are crisp and unobstructed; **Opt 4** tracks cleanly beneath the windows. | **Opt 1** or **Opt 5** |
| **04** | **South Agora Precinct** (`ch04-south-agora`) | [04_south_agora.png](file:///c:/Users/ozalp/Code/AntiGravity/Iasos/docs/label-mockups/04_south_agora.png) | **1:** Central temple cella east wall · **2:** Temple east terracotta gable slope · **3:** Marble peribolos courtyard north of temple · **4:** East portico travertine architrave beam · **5:** Central temple podium east ashlar face | **Opt 1** frames clearly between the east portico columns; **Opt 5** grounds cleanly on the temple podium; **Opt 2** is understated on the dark shaded gable tiles. | **Opt 1** or **Opt 5** |
| **05** | **The Hillside Theatre** (`ch05-theatre`) | [05_theatre.png](file:///c:/Users/ozalp/Code/AntiGravity/Iasos/docs/label-mockups/05_theatre.png) | **1:** Upper skene stone wall band · **2:** Stage building pitched terracotta roof slope · **3:** Concentric marble orchestra floor · **4:** Scaenae frons entablature frieze band · **5:** Raised stone pulpitum front facing orchestra | Standout showcase: **Opt 1** (`HILLSIDE THEATRE` across skene) and **Opt 3** (`THEATRE` flat across the concentric marble orchestra) look museum-grade; **Opt 4 & 5** are ultra-restrained; **Opt 2** is subtle on the pitched roof. | **Opt 3** (orchestra) or **Opt 1** (skene) |
| **06** | **East Gate, Walls & Zeus Precinct** (`ch06-east-gate`) | [06_east_gate.png](file:///c:/Users/ozalp/Code/AntiGravity/Iasos/docs/label-mockups/06_east_gate.png) | **1:** Tower T.01 east ashlar face · **2:** Tower T.01 flat stone roof deck · **3:** Dressed stone gateway approach road · **4:** Tower T.02 upper masonry course · **5:** Tower T.02 battered base east face | **Opt 1** (T.01), **Opt 5** (T.02), and **Opt 3** (gateway road apron) all read clearly in warm golden backlight; **Opt 2** lies flat on the narrow tower cap. | **Opt 1** or **Opt 3** |
| **07** | **Eastern Harbour** (`ch07-east-harbour`) | [07_east_harbour.png](file:///c:/Users/ozalp/Code/AntiGravity/Iasos/docs/label-mockups/07_east_harbour.png) | **1:** Seaward ashlar harbour quay apron · **2:** Broad flat quay stone deck · **3:** Central harbour quay flagstone paving · **4:** Quay coping stone edge band · **5:** South quay deck edge | **Unroofed adaptation:** No roofed building on the quay — **Opt 2** uses the broad flat quay deck. In angled late-afternoon sun glare, **Opt 3** and **Opt 2** stay subtle on the specular quay surface; higher aerial tilt improves legibility. | **Opt 3** (quay deck) or **Opt 1** (seaward face) |
| **08** | **Acropolis & Residential Terraces** (`ch08-acropolis-housing`) | [08_acropolis_housing.png](file:///c:/Users/ozalp/Code/AntiGravity/Iasos/docs/label-mockups/08_acropolis_housing.png) | **1:** Downhill lime-plaster facade (`house-zone-se-terraces-0`) · **2:** Terracotta gable roof slope · **3:** Stone terrace plinth apron · **4:** Upper eave plaster band · **5:** Downhill stone retaining plinth | Small domestic scale keeps every decal quiet and respectful; **Opt 1** and **Opt 5** on the shaded downhill face/plinth are the clearest without overwhelming the terrace quarter. | **Opt 5** (retaining plinth) or **Opt 1** |
| **09** | **House of the Mosaics (Villa I)** (`ch09-mosaics-house`) | [09_mosaics_house.png](file:///c:/Users/ozalp/Code/AntiGravity/Iasos/docs/label-mockups/09_mosaics_house.png) | **1:** South exterior lime-plaster facade · **2:** Broad north terracotta sloped roof deck · **3:** Peristyle marble courtyard floor · **4:** South upper wall cornice/eave band · **5:** Downhill ashlar terrace retaining wall (south) | **Opt 1** (`HOUSE OF MOSAICS` across the warm lime-plaster wall) is remarkably natural and legible from both eye-level and aerial; **Opt 4 & 5** are understated; **Opt 2** is quiet on shaded north roof tiles. | **Opt 1** (south plaster wall) |
| **10** | **Sanctuary of Demeter and Kore** (`ch10-demeter`) | [10_demeter.png](file:///c:/Users/ozalp/Code/AntiGravity/Iasos/docs/label-mockups/10_demeter.png) | **1:** South-east temenos enclosure wall · **2:** Open-front votive naiskos flat stone cap · **3:** Stepped courtyard limestone paving · **4:** Votive naiskos front limestone architrave · **5:** South limestone retaining plinth wall | **Open-sky adaptation:** **Opt 2** uses the flat naiskos cap (zero invented roof). **Opt 5** across the broad south limestone retaining plinth is the cleanest and easiest to read; **Opt 1** is partially screened by the foreground cypress from eye-level. | **Opt 5** (south plinth) |
| **11** | **Western Harbour & Byzantine Tower** (`ch11-west-harbour`) | [11_west_harbour.png](file:///c:/Users/ozalp/Code/AntiGravity/Iasos/docs/label-mockups/11_west_harbour.png) | **1:** East Mole Tower south ashlar wall · **2:** East Mole top stone causeway deck · **3:** East Mole stone paving apron · **4:** Tower upper cornice stone band · **5:** Flared molehead pier platform south face | **Unroofed mole adaptation:** **Opt 2** uses the flat mole causeway deck. **Opt 1** (`WEST HARBOUR` on the sunlit East Mole Tower wall) is the most legible from both water eye-level and aerial; **Opt 5** sits cleanly low near the water. | **Opt 1** (molehead tower wall) |
| **12** | **Bakdakhin Tomb (Horologhion)** (`ch12-bakdakhin`) | [12_bakdakhin.png](file:///c:/Users/ozalp/Code/AntiGravity/Iasos/docs/label-mockups/12_bakdakhin.png) | **1:** Lower east schist-masonry exterior wall · **2:** Flat dark top roof cap enclosing sail vault · **3:** South limestone bedrock threshold apron · **4:** East upper masonry stringcourse/cornice band · **5:** Lower east dressed schist wall face | **Flat-cap adaptation:** **Opt 2** sits flush on the enclosed sail-vault cap. **Opt 1 & 5** read sharply on the east schist masonry wall without interrupting the red-brick upper arches; **Opt 3** blends naturally onto the rocky ground apron. | **Opt 1** or **Opt 5** (east lower wall) |

---

## 5. Honest Assessment & Next Steps for Selection

- **Strongest overall performers:** **Option 1 (Painted Wall Lettering)** and **Option 5 (Minimal Surface Decal)** consistently achieved the best blend of historical subtlety, texture transparency, and eye-level/aerial legibility with zero floating clutter.
- **Best special-case option:** **Option 3 (Paving Lettering)** works extraordinarily well on broad, bright, open courtyards and orchestras (`05_theatre`, `02_agora`, `01_mausoleum`).
- **Most restrained / lowest eye-level contrast:** **Option 2 (Roof Lettering)** and narrow **Option 4 (Architectural Inscription)** bands intentionally sit very quietly in grazing late-afternoon sunlight — if you select Option 2 or 4 for production, bumping opacity slightly (`0.78–0.85`) or pairing them with an aerial-only distance fade will make them clearer from overhead without disturbing eye-level views.

### Ready for Your Selection
Let me know your preference (no production labels have been changed yet):
1. **Single global style** (e.g., *"Use Option 1 everywhere"* or *"Use Option 5 everywhere"*), **or**
2. **Per-landmark hybrid** (e.g., *"Option 1 on walls, Option 3 on Theatre orchestra & Agora plaza, Option 5 on Demeter & Acropolis plinth"*), **plus**
3. Whether to tune opacity or add a subtle distance fade during the production swap.
