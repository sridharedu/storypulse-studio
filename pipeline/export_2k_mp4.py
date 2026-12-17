"""
StoryPulse Studio — BATCH 9: 2K QHD Production MP4 Exporter (ONLY RUN WHEN EXPLICITLY REQUESTED)
Launches headless Chromium with D3D11 ANGLE WebGL flags at 2560x1440, steps deterministic
frames via window.renderAtFrame(frame), and pipes lossless PNG frames directly into FFmpeg
with -crf 15 (aq-mode=3) and 48 kHz 320 kbps AAC audio.
"""
from __future__ import annotations

import argparse
import base64
import json
import os
import subprocess
import sys
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

STUDIO_ROOT = Path(__file__).resolve().parents[1]
ENGINE_DIR = STUDIO_ROOT / "engine"
OUT_DIR = STUDIO_ROOT / "out"
DEFAULT_PORT = 5173


def wait_for_server(url: str, timeout: float = 20.0) -> None:
    import urllib.request
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=1.5) as resp:
                if resp.status < 500:
                    return
        except Exception:
            time.sleep(0.25)
    raise RuntimeError(f"Preview server did not respond at {url} within {timeout}s")


def resolve_master_audio(scene: str) -> Path:
    candidates = [
        STUDIO_ROOT / "scenes" / scene / "generated" / "master_audio.wav",
        STUDIO_ROOT / "generated" / "master_audio.wav",
        STUDIO_ROOT / "scenes" / scene / "master_audio.wav",
    ]
    for p in candidates:
        if p.exists():
            return p
    raise FileNotFoundError("Missing master_audio.wav. Run python pipeline/build_audio_timeline.py first.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Export 2K QHD MP4 master from StoryPulse Studio")
    parser.add_argument("--scene", default="ep01_forbidden_jungle")
    parser.add_argument("--frames", type=int, default=0, help="Frame count override (e.g., 120 for 5s test)")
    parser.add_argument("--start-sec", type=float, default=0.0, help="Optional slice start time in seconds")
    parser.add_argument("--end-sec", type=float, default=0.0, help="Optional slice end time in seconds")
    parser.add_argument("--out", default="", help="Optional output MP4 path")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT)
    args = parser.parse_args()

    scene_dir = STUDIO_ROOT / "scenes" / args.scene
    scene_json = json.loads((scene_dir / "scene.json").read_text(encoding="utf-8"))
    master_wav = resolve_master_audio(args.scene)

    width = 2560
    height = 1440
    fps = int(scene_json.get("fps", 24))
    duration = float(scene_json.get("durationSec", 115.0))
    start_frame = max(0, int(round(args.start_sec * fps))) if args.start_sec > 0 else 0
    if args.end_sec > args.start_sec:
        end_frame = min(int(round(duration * fps)), int(round(args.end_sec * fps)))
    elif args.frames > 0:
        end_frame = min(int(round(duration * fps)), start_frame + args.frames)
    else:
        end_frame = int(round(duration * fps))
    total_frames = max(1, end_frame - start_frame)
    start_sec = start_frame / fps
    slice_dur = total_frames / fps

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    if args.out:
        out_mp4 = Path(args.out)
    elif args.end_sec > args.start_sec:
        out_mp4 = OUT_DIR / f"{args.scene}_2k_{int(round(args.start_sec))}s_{int(round(args.end_sec))}s.mp4"
    else:
        out_mp4 = OUT_DIR / f"{args.scene}_2k.mp4"
    ff_log = OUT_DIR / f"{out_mp4.stem}_ffmpeg.log"

    subprocess.run(["npm", "run", "build"], cwd=str(ENGINE_DIR), shell=True, check=True)
    server = subprocess.Popen(
        ["npx", "vite", "preview", "--host", "127.0.0.1", "--port", str(args.port), "--strictPort"],
        cwd=str(ENGINE_DIR),
        shell=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    ff_cmd = [
        "ffmpeg", "-y",
        "-f", "image2pipe", "-vcodec", "png", "-r", str(fps), "-i", "-",
        "-ss", f"{start_sec:.3f}", "-t", f"{slice_dur:.3f}", "-i", str(master_wav),
        "-map", "0:v:0", "-map", "1:a:0",
        "-c:v", "libx264", "-preset", "slow", "-crf", "15",
        "-pix_fmt", "yuv420p",
        "-x264-params", "aq-mode=3:aq-strength=0.9:deblock=-1,-1",
        "-c:a", "aac", "-b:a", "320k", "-ar", "48000",
        "-movflags", "+faststart",
        "-shortest",
        str(out_mp4),
    ]

    try:
        base_url = f"http://127.0.0.1:{args.port}/?scene={args.scene}&export=1&gate=full"
        wait_for_server(base_url)

        with open(ff_log, "wb") as logf:
            proc = subprocess.Popen(ff_cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=logf)
            assert proc.stdin is not None

            with sync_playwright() as pw:
                browser = pw.chromium.launch(
                    headless=True,
                    args=[
                        "--use-gl=angle",
                        "--use-angle=d3d11",
                        "--enable-webgl",
                        "--ignore-gpu-blocklist",
                    ],
                )
                page = browser.new_page(viewport={"width": width, "height": height}, device_scale_factor=1)
                page.goto(base_url, wait_until="networkidle")
                page.wait_for_function("window.__STORYPULSE_READY__ === true", timeout=30000)

                for i, frame in enumerate(range(start_frame, end_frame)):
                    data_url = page.evaluate(
                        "f => { window.renderAtFrame(f); return document.querySelector('canvas').toDataURL('image/png'); }",
                        frame,
                    )
                    png_bytes = base64.b64decode(data_url.split(",", 1)[1])
                    proc.stdin.write(png_bytes)
                    if i % 120 == 0 or i == total_frames - 1:
                        print(f"2K Frame {i + 1}/{total_frames} (global={frame}, t={frame / fps:.2f}s)", flush=True)

                browser.close()

            proc.stdin.close()
            ret = proc.wait()

        if ret != 0:
            print(ff_log.read_text(encoding="utf-8", errors="replace"), file=sys.stderr)
            raise RuntimeError(f"ffmpeg exited with code {ret}")
        print(f"EXPORT_2K_SUCCESS -> {out_mp4} ({out_mp4.stat().st_size} bytes)", flush=True)
    finally:
        if os.name == "nt":
            subprocess.run(["taskkill", "/F", "/T", "/PID", str(server.pid)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        else:
            server.terminate()
            try:
                server.wait(timeout=3)
            except Exception:
                server.kill()


if __name__ == "__main__":
    main()
