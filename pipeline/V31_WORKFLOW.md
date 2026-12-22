# v3.1 workflow

## Blueprint discovery

The engine discovers JSON files in `engine/src/v31/blueprints/` at build time.
Each blueprint can declare `prompt_tags`, a `prompt_lane` of `ground`, `sky` or
`background`, and an optional `prompt_default`. The offline compiler matches
whole words and uses the declared lane and available states. Add a blueprint
and its tags to make it available to the compiler.

## Checks

Run `npm run lint` and `npm run build` from the repository root.
Run the Python cache tests with
`python -m unittest discover -s pipeline -p "test_render_orchestrator.py"`.

The preview check launches a local Vite server and headless Chromium, compares
the canvas after a backward seek, and saves two PNGs to `validation/`.
Run `python pipeline/check_v31_preview.py` with the existing Playwright setup.
Set `STORYPULSE_CHROME` to a Chromium executable if using a system browser.
Review the screenshots before requesting a video export.

## Shot cache

`python pipeline/render_orchestrator.py --master` reports the render plan.
Planning leaves the cache untouched. After rendering a shot externally, register
its completed sequence with
`python pipeline/render_orchestrator.py --master --register-shot SHOT_ID --frames-dir FRAME_DIR`.
Master frames must be named `frame_000000.png` onward. Draft registration uses
JPEG files named `frame_000000.jpg` onward. Frame count, dimensions and content
hashes are checked. PNG checksums are also verified.

To render one shot explicitly, run
`python pipeline/render_orchestrator.py --master --render-shot SHOT_ID`.
The command uses the existing Playwright and Vite setup and reuses a verified
sequence when available. Omit `--master` for JPEG draft frames.

The cache references the supplied directory. Keep it available while using the
cache. Renderer source, scene, timing, referenced blueprint and grain changes
invalidate the key. Cached pixels may vary across Chromium or GPU environments.
External backend conformance remains separate integration work. Unsupported
backends use the procedural fallback unless the shot requests an abort.

## Scene audio

Run `python pipeline/compile_scene_audio.py --scene SCENE_JSON --out-dir AUDIO_DIR`
to synthesize stereo audio and a 24fps RMS envelope from solver events.
The command uses the installed Node and FFmpeg setup. It requires the engine's
existing esbuild installation. Blueprint
emitters can schedule repeating signal, ambience and score cues with
`period_sec` and `offset_sec`. Contact and motion cues follow active solvers.
The older `audio_compiler.py` remains available for the existing pilot mix.
Pass `--audio-envelope AUDIO_DIR/audio_envelope.json` to the shot renderer
and planner to drive bound entities from that envelope. Its content is included
in the cache key.
