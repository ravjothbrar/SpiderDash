# SpiderDash

**SpiderDash** is a fast 3D comic-book runner and action game inspired by *Spider-Man Unlimited*, built with **TypeScript**, **React 19**, **Vite 6**, **Three.js (WebGL2)**, and a procedural **Web Audio** engine.

Dash across 7 multiverse dimensions, swing through rooftop chasms, scale vertical spires, dive through dimensional portals, smash Oscorp turrets, and take down 4 classic bosses — then recruit them into your playable squad.

---

## Playable Characters (All 9)

Every character uses a custom-rigged, animated GLB (`public/models/<id>.glb`) with 23 humanoid bones, character-specific extra bones/props, and 19 playable animation clips (plus 3 extra boss clips for each villain).

### Heroes (5)

| Character | Title / Earth | Unlock | Signature Perk | Rig & Prop Highlights |
| --- | --- | --- | --- | --- |
| **Miles Morales** | Brooklyn Spider-Man (`EARTH-1610`) | Starter (Issue #1) | **Venom Buffer** — Extends combo timer & cushions a stumble break | Classic athletic web-sling rig & crimson-accented webs |
| **Spider-Gwen** *(Ghost-Spider)* | Ghost-Spider (`EARTH-65`) | 250 Vials | **Tempo Sense** — Widens boss counter windows & speeds air-dodge recovery | Acrobatic silhouette with magenta/cyan watercolor palette |
| **Pavitr Prabhakar** *(Spider-Man India)* | Spider-Man India (`EARTH-50101`) | 400 Vials | **Bangle Pull** — Wider natural Vial magnet radius on rooftops & swings | Idle **web-bangle** prop (`PropWebBangle`) |
| **Spider-Man Noir** | Shadow Gumshoe (`EARTH-90214`) | 550 Vials | **Hardboiled Focus** — Longer Slow-Mo duration & bonus dodge-chain score | Articulated **trench coat physics** |
| **Iron Spider** | Armored Sentinel (`EARTH-616`) | 850 Vials | **Nano Waldoes** — Starts each run with a Shield & boosted Gauntlet hits | 4 **articulated gold waldoes** (`Waldo_*_0..2`) |

### Bosses / Unlockable Playable Villains (4)

Defeat each boss in Story Mode (or flip the Sandbox toggle in Settings) to play as them with their own traversal style:

| Character | Traversal | Unlock / Boss Battle | Signature Perk | Rig & Prop Highlights |
| --- | --- | --- | --- | --- |
| **Green Goblin** | Glider | Defeat in Issue #2 *(2 phases)* | **Pumpkin Overdrive** — Bonus score for smashed turrets, crates & drones | Mounted razor **glider** (`GliderRoot`) & Pumpkin Bombs |
| **The Spot** | Portal | Defeat in Issue #4 *(2 phases)* | **Dimensional Slip** — Boosted free-fall portal ring score & dodge i-frames | Floating **portal orb** & Void Orb attacks |
| **Doc Ock** *(Doctor Octopus)* | Tentacle | Defeat in Issue #6 *(3 phases)* | **Calculated Surge** — Amplifies combo multiplier on consecutive dodges | **4 articulated tentacles** (`Tentacle_*_0..3`) |
| **Spider-Man 2099** | Laser-Web | Defeat in Issue #8 *(3 phases)* | **Canon Acceleration** — Converts top speed into bonus score multiplier | Crimson **laser-webs** & **forearm blades** |

---

## Gameplay Modes & Features

### Story Mode (8 Comic Issues Across 7 Dimensions) & Unlimited Mode

Play through **8 deterministic Story Issues** spanning **7 multiverse dimensions** (plus a live dimension-hopping finale in Issue #8), or chase high scores in **Unlimited Mode**:

1. **#001 — Brooklyn Sunset** *(Brooklyn Sunset)* — Rooftop warmup, Oscorp turrets, and Watertower Chasm web-swing.
2. **#002 — Midtown Skybridges** *(Midtown Skybridges)* — Skybridge chasms and **Boss: Green Goblin**.
3. **#003 — Earth-65 Watercolor** *(Earth-65 Watercolor)* — Synth-drones and Portal Free-Fall drop.
4. **#004 — Mumbattan Festival** *(Mumbattan Festival)* — Temple Spire wall-crawl, void plunge, and **Boss: The Spot**.
5. **#005 — Oscorp Reactor** *(Oscorp Reactor)* — Laser beams, armored twin-core blue turrets, and reactor shaft climb.
6. **#006 — Times Square Storm** *(Times Square Storm)* — Neon downpour, broadcast tower climb, and **Boss: Doc Ock**.
7. **#007 — Nueva York 2099** *(Nueva York 2099)* — Hyperspeed Golden Ring swing chains and maglev free-fall.
8. **#008 — Multiverse Convergence** *(All Dimensions → Nueva York 2099)* — Live portal transitions across 5 dimensions and **Final Boss: Spider-Man 2099**.

### Traversal, Hazards & Pickups

- **Multi-Mode Traversal:** Rooftop running with gaps, **Web-Swinging** (or Glider-Flying as Green Goblin), vertical **Wall-Crawling**, and **Free-Fall Portal Dives**.
- **Hazards:** Rooftop gaps, laser beams, hovering synth-drones, and destructible **twin-core Oscorp turrets**.
- **Collectibles & Power-Ups:**
  - **Yellow Vials** & **ISO-8** — Upgrade currencies (ISO-8 unlocks milestone levels **5, 8, and 10**).
  - **Golden Swing Rings** — Bonus ring chains during web-swing and aerial set-pieces.
  - **Blue Spherical Web-Shield** — Absorbs a hit.
  - **Spiked Web-Gauntlets** — Smashes turrets, crates, and drones for bonus points.
  - **Magnet**, **Slow-Mo**, and **2× Boost** — Timed utility power-ups.

### Boss Encounters

- Multi-phase showdowns (**2 phases** for Green Goblin & The Spot; **3 phases** for Doc Ock & Spider-Man 2099).
- **Spider-Sense Web-Counter** — Time your strike inside the counter window to turn incoming projectiles and attacks back on the boss.
- **Rapid-Tap Flurry Finisher** — Mash tap/click/key during the finale window to finish the boss.

### 3-Spider Squad, 3D Hangar & Sandbox Toggle

- **3-Spider Squad Tag-In:** Build a squad of up to 3 characters and hot-swap mid-run (`Q` / `E`).
- **Roster & 3D Hangar:** Inspect every rigged character live in Three.js, recruit heroes with Vials, and upgrade characters up to **Level 10** (using Vials + ISO-8 milestones).
- **Unlock All (Sandbox Mode):** Toggle **UNLOCK ALL (SANDBOX MODE)** inside **Settings** to immediately unlock all 5 heroes, all 4 playable villains, and all 8 Story Issues.

---

## Controls

Inputs are backed by a **160 ms ring buffer** so rapid lane switches and chained actions stay crisp.

### Desktop (Keyboard & Mouse)

| Action | Input |
| --- | --- |
| Move Left / Right | `A` / `D` or `←` / `→` |
| Jump | `W` or `↑` |
| Slide / Roll | `S` or `↓` |
| Web-Swing / Glider-Fly | Hold `Space`, `W`, `↑`, or Left Mouse Button |
| Attack / Web-Counter | `F`, `J`, `X`, Left-Click, or `Space` (when a target or counter window is active) |
| Boss Flurry (Rapid-Tap) | Repeatedly press `Space`, `W`, `↑`, `F`, `J`, `X`, `Enter`, or click |
| Squad Tag-In Swap | `Q` or `E` |
| Confirm | `Enter` (or `Space` on intros/menus) |
| Pause / Resume | `Esc` or `P` |

### Mobile (Touch)

| Action | Gesture |
| --- | --- |
| Move Left / Right | Swipe Left / Right *(24 px threshold; 55 px chained direction flips)* |
| Jump | Swipe Up |
| Slide / Roll | Swipe Down |
| Web-Swing / Glider-Fly | Press & Hold (110 ms+), or swipe Up and keep holding |
| Attack / Web-Counter / Boss Flurry | Tap |

---

## Local Development & Testing

Requires **Node.js 22+** and npm.

```bash
npm install
npm run dev          # Start Vite dev server
npm run typecheck    # Run TypeScript type check (tsc --noEmit)
npm test             # Run Vitest unit tests
npm run build        # Production build to dist/
npm run preview      # Preview production build locally
```

### End-to-End Verification

Run the Playwright browser verification script (after building or against a running server):

```bash
node tests/e2e/verify-spiderdash.mjs
```

### Rigging & Asset Pipeline (`tools/rigging/`)

Character rigs, animations, validation, and contact-sheet rendering live under `tools/rigging/`:

- `common.py` — Shared humanoid/extra-bone rig definitions and skinning helpers.
- `animations.py` — Procedural clip authoring for the 19 playable clips + 3 villain boss clips.
- `chars/*.py` — Per-character builders for all 9 roster models.
- `audit_rigged.py` — Standalone GLB validator (size ≤ 4.5 MB, 9k–25k triangles, attributes, normalized weights, bone hierarchy, animation motion, opaque materials/textures, height bounds).
- `render_contact_sheet.py` — Multi-pose Three.js WebGL2 contact sheet renderer via headless Playwright.

Validate all shipped GLBs:

```bash
.venv/bin/python tools/rigging/audit_rigged.py public/models/*.glb
```

---

## GitHub Pages Deployment

SpiderDash builds with relative asset paths so it works under any repository name or subpath — including renaming this repository to `SpiderDash` with zero code changes:

- `vite.config.ts` sets `base: './'` (and `assetsInlineLimit: 0`), and character models resolve via `./models/<id>.glb`.
- `.github/workflows/deploy-pages.yml` automatically builds (`npm ci && npm run build` on Node 22) and deploys `dist/` to GitHub Pages on every push to `main` or manual `workflow_dispatch`.

To enable deployment on a fork or renamed repo, set **Settings → Pages → Source** to **GitHub Actions**.

### Install as a Mobile App (PWA)

SpiderDash includes a subpath-safe Web App Manifest (`public/manifest.webmanifest`), supersampled comic PNG icons (`public/icons/`), and an offline-capable service worker (`public/sw.js` that caches the app shell immediately and lazily caches 3D character GLBs on first load):

- **Android (Chrome / Edge):** Tap the **Install App** button on the title screen or inside **Settings**, or choose **Install app** from the browser menu.
- **iOS (Safari):** Open the page in Safari, tap **Share**, then choose **Add to Home Screen**.

---

## Credits & Disclaimer

- **3D Base Models:** Sourced from [`ravjothbrar/spider-verse-3d-models-v2`](https://github.com/ravjothbrar/spider-verse-3d-models-v2), then rigged, textured, and animated for WebGL2 in SpiderDash.
- **Disclaimer:** SpiderDash is a non-commercial fan project inspired by *Spider-Man Unlimited*. Spider-Man and all related characters, names, and marks are the property of Marvel Characters, Inc. / Sony Pictures Entertainment and are used here strictly for fan/educational purposes.
