"""
StoryPulse Studio — Headless Keyframe Validation Capture (Invariant #1: Screenshot-First)
Reuses exact Chromium launch flags & readiness handshake from pipeline/reference/ref_export_mp4.py.
Captures ONLY 1-2 representative PNG frames into validation/ for human review.
"""
from __future__ import annotations

import argparse
import os
import subprocess
import sys
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

STUDIO_ROOT = Path(__file__).resolve().parents[1]
ENGINE_DIR = STUDIO_ROOT / "engine"
VALIDATION_DIR = STUDIO_ROOT / "validation"
DEFAULT_PORT = 4173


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


def main() -> None:
    parser = argparse.ArgumentParser(description="Capture 1-2 validation keyframe PNGs")
    parser.add_argument("--frames", nargs="+", type=int, required=True, help="Frame indices (24fps)")
    parser.add_argument("--names", nargs="+", required=True, help="Output PNG basenames in validation/")
    parser.add_argument("--scene", default="ep01_forbidden_jungle", help="Scene folder under scenes/")
    parser.add_argument("--gate", default="gate", help="Optional gate query param")
    parser.add_argument("--width", type=int, default=1920)
    parser.add_argument("--height", type=int, default=1080)
    parser.add_argument("--port", type=int, default=DEFAULT_PORT)
    parser.add_argument("--verify-seek", action="store_true", help="Verify backward-seek produces byte-identical PNG for first frame")
    args = parser.parse_args()

    if len(args.frames) != len(args.names):
        raise ValueError("--frames and --names must have identical length")

    VALIDATION_DIR.mkdir(parents=True, exist_ok=True)

    # Ensure engine dist/ is built before previewing
    subprocess.run(["npm", "run", "build"], cwd=str(ENGINE_DIR), shell=True, check=True)

    server = subprocess.Popen(
        ["npx", "vite", "preview", "--host", "127.0.0.1", "--port", str(args.port), "--strictPort"],
        cwd=str(ENGINE_DIR),
        shell=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    try:
        base_url = f"http://127.0.0.1:{args.port}/?export=1&scene={args.scene}&gate={args.gate}"
        wait_for_server(base_url)

        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True)
            page = browser.new_page(viewport={"width": args.width, "height": args.height}, device_scale_factor=1)
            errors: list[str] = []
            page.on("pageerror", lambda err: errors.append(f"PAGEERROR: {err}"))
            page.on("console", lambda msg: errors.append(f"CONSOLE_ERROR: {msg.text}") if msg.type == "error" else None)

            page.goto(base_url, wait_until="networkidle")
            page.wait_for_function("window.__STORYPULSE_READY__ === true", timeout=30000)

            first_bytes: bytes | None = None
            for i, (frame_idx, out_name) in enumerate(zip(args.frames, args.names)):
                page.evaluate("f => window.renderAtFrame(f)", frame_idx)
                page.wait_for_timeout(80)
                out_path = VALIDATION_DIR / (out_name if out_name.endswith(".png") else f"{out_name}.png")
                shot = page.screenshot(path=str(out_path))
                if i == 0:
                    first_bytes = shot
                print(f"VALIDATION_SAVED -> {out_path} (frame={frame_idx})", flush=True)

            if args.verify_seek and len(args.frames) >= 2 and first_bytes is not None:
                page.evaluate("f => window.renderAtFrame(f)", args.frames[0])
                page.wait_for_timeout(80)
                back_bytes = page.screenshot()
                if back_bytes != first_bytes:
                    raise AssertionError(
                        f"Backward-seek determinism FAILED for frame {args.frames[0]} "
                        f"({len(first_bytes)}B vs {len(back_bytes)}B)"
                    )
                print(f"DETERMINISM_OK -> backward seek to frame {args.frames[0]} is byte-identical ({len(back_bytes)} bytes)", flush=True)

            browser.close()
            if errors:
                print("BROWSER_ERRORS:\n" + "\n".join(errors), file=sys.stderr)
                raise SystemExit(1)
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
