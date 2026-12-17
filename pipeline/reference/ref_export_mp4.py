"""
render_horror_mp4.py
Renders the 48.0s Slow-Burn Horror Jungle Teaser in native 2K QHD (2560x1440, 16:9, 24fps)
with NO subtitles and ONLY the small top-right eeZstories logo baked directly on canvas.
Uses direct canvas.toDataURL('image/jpeg', 0.94) for blazing-fast 2K frame piping into FFmpeg,
muxed with Track 1 (track1_voice_48s.wav) + Track 2 (track2_bed_48s.wav).
"""
from __future__ import annotations

import base64
import json
import subprocess
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent
OUT_DIR = ROOT / "output"
OUT_DIR.mkdir(parents=True, exist_ok=True)
OUT_MP4 = OUT_DIR / "horror_jungle_teaser_48s_2K_truegfx.mp4"

AUDIO_DIR = ROOT / "audio"
TIMELINE = json.loads((AUDIO_DIR / "horror_48s_timeline.json").read_text(encoding="utf-8"))
MASTER_WAV = AUDIO_DIR / "horror_master_48s.wav"

WIDTH = 2560
HEIGHT = 1440
FPS = int(TIMELINE.get("fps", 24))
DURATION = float(TIMELINE.get("duration", 48.0))
TOTAL_FRAMES = int(round(DURATION * FPS))  # 1152 frames @ 24fps
URL = "http://127.0.0.1:8765/horror_jungle_teaser.html"


def main() -> None:
    if not MASTER_WAV.exists():
        raise FileNotFoundError(f"Missing 3-track master audio: {MASTER_WAV}. Run build_horror_48s_audio.py first.")

    ff_cmd = [
        "ffmpeg", "-y",
        "-f", "image2pipe", "-vcodec", "mjpeg", "-framerate", str(FPS), "-i", "-",
        "-i", str(MASTER_WAV),
        "-map", "0:v:0", "-map", "1:a:0",
        "-c:v", "libx264", "-preset", "fast", "-crf", "17", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
        "-shortest",
        str(OUT_MP4),
    ]

    ff_log = OUT_DIR / "ffmpeg_render_2k.log"
    with open(ff_log, "wb") as logf:
        proc = subprocess.Popen(ff_cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=logf)
        assert proc.stdin is not None

        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True)
            page = browser.new_page(viewport={"width": WIDTH, "height": HEIGHT}, device_scale_factor=1)
            page.goto(URL, wait_until="networkidle")
            page.wait_for_function("typeof window.__renderFrameJpeg === 'function' && window.__assetsReady === true")

            for i in range(TOTAL_FRAMES):
                t = i / FPS
                data_url = page.evaluate("t => window.__renderFrameJpeg(t)", t)
                jpg_bytes = base64.b64decode(data_url.split(",", 1)[1])
                proc.stdin.write(jpg_bytes)
                if i % 144 == 0 or i == TOTAL_FRAMES - 1:
                    print(f"2K Frame {i + 1}/{TOTAL_FRAMES} (t={t:.2f}s)", flush=True)

            browser.close()

        proc.stdin.close()
        ret = proc.wait()

    if ret != 0:
        print(ff_log.read_text(encoding="utf-8", errors="replace"), file=sys.stderr)
        raise RuntimeError(f"ffmpeg exited with code {ret}")

    print(f"RENDER_2K_SUCCESS -> {OUT_MP4} ({OUT_MP4.stat().st_size} bytes)", flush=True)


if __name__ == "__main__":
    main()
