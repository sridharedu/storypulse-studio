# Pipeline Notes (Windows Python + Playwright + FFmpeg + TTS)

1. **Chromium Launch (Playwright Sync):**
   - `pw.chromium.launch(headless=True)` with `browser.new_page(viewport={"width": 2560, "height": 1440}, device_scale_factor=1)`.
   - Wait for `networkidle` and readiness flag (`page.wait_for_function(...)`) before stepping deterministic frame timestamps.
2. **FFmpeg Pipe & Muxing (Zero Deadlock):**
   - Pipe frames via `image2pipe` (`-f image2pipe -vcodec mjpeg -framerate 24 -i -`) alongside WAV (`-i master.wav`).
   - Encode with `-map 0:v:0 -map 1:a:0 -c:v libx264 -preset fast -crf 17 -pix_fmt yuv420p -c:a aac -b:a 192k -ar 48000 -shortest`.
   - Always redirect `stderr` to a log file (`stderr=open(ff_log, "wb")`)—never `subprocess.PIPE` without draining.
3. **TTS / SSML & 4-Track Audio Mastering:**
   - Invoke `python pipeline/reference/ref_build_horror_108s_audio.py` (or `ref_build_horror_48s_audio.py`) to synthesize/slice dialogue, sidechain-duck BGM, and export 48 kHz stereo WAV masters.
