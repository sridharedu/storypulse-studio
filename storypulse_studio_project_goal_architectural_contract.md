# StoryPulse Studio — Project Goal & Architectural Contract (`goal.md`)

Read env_tools.txt and pipeline/reference_export.py before running any commands. Python, Playwright, Chromium, FFmpeg, Node, and Blender are already installed—do not reinstall them. When building pipeline/export_2k_mp4.py, reuse the exact Chromium launch flags and FFmpeg piping pattern from pipeline/reference_export.py.


> **READ THIS FIRST (FOR ALL AI CODING AGENTS & MODELS):**  
> This document defines the non-negotiable vision, visual grammar, technical architecture, and engineering invariants of **StoryPulse Studio** (`eeZstories`). Every script, shader, rig, and scene you generate MUST strictly obey this contract. Do not invent alternative renderers, do not rewrite working modules, and do not add unrequested dependencies.

---

## 1. Mission & Product Target
* **Channel:** `eeZstories` (Easy Stories)
* **Pilot Production:** *The Forbidden Jungle* (72.0-second cinematic horror teaser)
* **Core Objective:** Build a **modular, reusable, $0-subscription 2.5D animation studio engine** where characters, rigs, behaviors, and environments are authored **once** and reused across unlimited scenes and episodes via declarative JSON screenplays.
* **Control Mandate:** **100% deterministic code control.** We do NOT rely on black-box end-to-end AI video generation for full episodes. Every frame `N` must be bit-identical whether scrubbed backward in preview or exported headlessly to 2K MP4.

---

## 2. Visual Style & Aesthetic Contract (*LIMBO* / *INSIDE* Monochrome)
Every visual element must look like a unified, award-winning monochrome film—never like raw SVG primitives or pasted clipart:

1. **Color Palette:**
   * **Character & Foreground Core:** Pure pitch-black obsidian (`#050507`).
   * **Atmospheric Mist & Depth Fog:** Silver-grey (`#6c737a`).
   * **Directional Rim Lighting:** Pale silver (`#cfd8e3`), reacting strictly to moonlight, Raju's flashlight cone, and lightning flashes.
2. **Strict Eye-Color Grammar (CRITICAL):**
   * **Human Characters (`Raju`, `Meena`):** Small, stark pale-white eye pinpricks (`#eef5ff`, radius `0.022`, subtle bloom `0.35`). **NEVER** give humans red eyes.
   * **Supernatural Predators (`King Cobra`, `Stalking Hound`):** Muted, smoky crimson (`#d62828`) with soft atmospheric mist bloom.
3. **Output Format:**
   * Native **2560 × 1440 (16:9 QHD 2K) at 24 fps** (cinema cadence + YouTube VP9/AV1 high-bitrate preservation for dark fog gradients).
4. **Silent-Horror Storytelling Rule:**
   * Minimalist, expression-driven horror. Rely on micro-acting (breathing, shivering, flashlight sweeps, recoil freezes), camera pacing, and sound design—never over-explaining dialogue.
   * **No front-loaded intro UI banners.** Open at `0.0s` directly inside the misty forest. Place the clean `eeZstories` end card strictly at the outro (`64.0s–72.0s`).

---

## 3. Technical Architecture (Path A: 2.5D Silhouette Engine)
We use **Path A ($0 Forever)**: **Blender + Free Mixamo `.glb` Rigs + Three.js WebGL2 + Python Audio/Playwright/FFmpeg Pipeline**.

* **Single Renderer Rule:** Use **Three.js (WebGL2)** exclusively. Do not mix PixiJS and Three.js contexts.
* **Telephoto 2.5D Camera:** Use a narrow-FOV `THREE.PerspectiveCamera(20, 16 / 9, 0.1, 200)` positioned far back (`z = 32`). This preserves crisp, flat 2D *LIMBO* silhouettes while unlocking automatic Z-parallax and cinematic zooms.
* **5-Plane Parallax Biomes (`3840 × 1440` PNGs):** Never draw trees, roots, or rocks with code primitives. Mount painted transparent PNG plates in Z-space (`L0: -34`, `L1: -22`, `L2: -9`, `L3: 0`, `L4: +4.5`) with scrolling Perlin mist banks sandwiched between them.
* **True Reflective Puddles:** Use a vertically mirrored half-res `WebGLRenderTarget` clipped to an organic black-and-white `L3_puddle_mask.png` with a subtle sine ripple. Never draw stroked oval puddles.
* **Cinema Post-Processing:** Soft radial vignette (`35%` corner darkening) + animated 24 fps 35mm film grain (8 pre-baked grayscale plates cycling at `4.5%` overlay opacity) to unify 3D models with 2D plates and prevent dark-shadow banding.

---

## 4. Non-Negotiable Engineering Invariants

1. **Screenshot-First Validation (NO Unrequested Video Renders — CRITICAL):**
   * **NEVER** run full MP4 video rendering, 2K/4K FFmpeg encoding, or audio muxing automatically during development or iteration unless the user **explicitly requests a full video export**.
   * For every visual check, milestone, or tweak, capture **only 1 to 2 representative keyframe screenshots** (e.g., via `window.renderAtFrame(n)`) and save them into the **`validation/`** folder with clear names (e.g., `validation/gate1_walk_f120.png`, `validation/gate2_puddle_f360.png`).
   * Stop and let the human inspect `validation/` for any visual deviations before proceeding or running any full export.
2. **Stateless Deterministic Seeking:**
   * Never use `Date.now()`, `Math.random()`, or accumulating `mixer.update(dt)` state.
   * Use a seeded PRNG (`Mulberry32`) for all particles/rain.
   * `CharacterActor.evaluateAt(t)` must compute world position, facing, and exact clip times purely from `t`, reset mixer weights, set `action.time`, and call `mixer.update(0)`.
   * In `?export=1` mode, disable `requestAnimationFrame`, expose `window.renderAtFrame(frameIndex: number)`, and set `window.__STORYPULSE_READY__ = true`.
3. **Zero Foot Sliding:**
   * All Mixamo locomotion clips are exported **In Place**. Horizontal displacement `x(t)` is locked directly to animation phase via `strideMeters` in `action_manifest.json`.
4. **Parameterized Jump Arcs (1 Clip → 3 Jumps):**
   * One `jump_base.glb` drives `lowJump()` ($H = 0.45\text{m}, 0.55\text{s}$), `jump()` ($H = 0.95\text{m}, 0.75\text{s}$), and `highJump()` ($H = 1.65\text{m}, 1.05\text{s}$) via:
     $$y(u) = y_{\text{ground}} + 4 \cdot H_{\text{peak}} \cdot u (1 - u), \qquad x(u) = x_{\text{takeoff}} + D_{\text{jump}} \cdot u$$
5. **Upper/Lower Body Track Mixing:**
   * Upper-body clips (e.g., `upper_torch_sweep.glb`) have their `.tracks` filtered at load time to upper-body bones only so `raju.walk()` + `raju.sweep()` combine seamlessly.
6. **Audio-First Sync:**
   * Individual Male/Female WAV cues are mixed by `pipeline/build_audio_timeline.py` with FFmpeg sidechain ducking (`-8 dB`) into `master_audio.wav`, simultaneously outputting 24 fps normalized RMS loudness arrays (`audio_envelope.json`) to drive thunder camera shake, lightning rim spikes, Wolf jaw/eye bloom, and Cobra hood flare.

---

## 5. Canonical Repository Structure (`storypulse-studio/`)
```text
storypulse-studio/
├── goal.md                                # THIS FILE (Single Source of Truth)
├── validation/                            # 1-2 keyframe PNG screenshots per milestone for human review
├── raw_assets/                            # Human drop-in staging (Mixamo FBXs, raw biome PNGs, CC0 wolf)
├── assets/                                # Normalized, reusable studio library (0% scene-specific)
│   ├── rigs/
│   │   ├── humanoid/
│   │   │   ├── base_silhouette.glb        # Master Mixamo-rigged neutral human mesh
│   │   │   ├── profiles/                  # raju.json, meena.json, child.json
│   │   │   └── actions/                   # action_manifest.json + 7 core .glb clips
│   │   ├── serpent/king_cobra.glb         # 12-bone spine/hood/jaw rig + 4 NLA clips
│   │   └── quadruped/hound_wolf.glb       # Normalized rigged wolf + hound_manifest.json
│   ├── biomes/limbo_forest/               # biome.json + 6 aligned 3840x1440 PNG plates
│   └── textures/                          # fog_perlin_seamless.png + film_grain_pack/grain_00..07.png
├── engine/                                # Write-once Three.js TypeScript runtime
│   └── src/
│       ├── core/                          # StudioRuntime.ts, DeterministicClock.ts, SeededRandom.ts
│       ├── characters/                    # CharacterActor.ts, ActionRegistry.ts, TimelineEvaluator.ts, TwoBoneIK.ts, LimboSilhouetteMat.ts
│       └── stage/                         # BiomeLoader.ts, CameraRig.ts, AtmosphereSystem.ts, LightingRig.ts, PuddleReflector.ts, PostProcessor.ts
├── scenes/ep01_forbidden_jungle/          # Declarative JSON screenplay + audio cues + generated WAV/RMS
├── scripts/phase0/                        # Headless Blender & Pillow asset-prep automation
└── pipeline/                              # build_audio_timeline.py, export_2k_mp4.py, splice_hero_inserts.py
```

---

## 6. Definition of Done (4 Verification Gates)
* **Gate 1 (Humanoid Sandbox):** `raju` and `meena` execute `walk → sweep → lowJump → highJump → freeze` with zero foot sliding, clean upper/lower mixing, and bit-identical backward seeking. *(Verified via 1–2 keyframe screenshots in `validation/`.)*
* **Gate 2 (2.5D Forest & Atmosphere):** `limbo_forest` renders with multi-layer parallax, real puddle reflections, volumetric flashlight rim-light, 3-depth rain, and 24 fps 35mm film grain. *(Verified via 1–2 keyframe screenshots in `validation/`.)*
* **Gate 3 (Cast & Audio Sync):** All 4 actors (`Raju`, `Meena`, `King Cobra`, `Stalking Hound`) share unified *LIMBO* lighting and react to `audio_envelope.json` RMS transients with zero missing dialogue. *(Verified via 1–2 keyframe screenshots in `validation/`.)*
* **Gate 4 (2K Master Export — Only When Explicitly Requested):** `out/ep01_forbidden_jungle_2k.mp4` renders at `2560 × 1440 @ 24 fps` (`libx264 -crf 15 -x264-params "aq-mode=3:aq-strength=0.9:deblock=-1,-1"`) ready for YouTube upload.