#!/usr/bin/env python3
"""Plan shots and register verified frame sequences for the v3.1 renderer.

Planning never marks a shot as rendered. Register a completed sequence explicitly
with --register-shot and --frames-dir. The cache references the supplied files.
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import json
import os
import shutil
import socket
import struct
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BP_DIR = ROOT / "engine/src/v31/blueprints"
DEFAULT_SCENE = ROOT / "engine/src/v31/scenes/rainbow_clearing_slow_cinema.json"
CACHE_DIR = ROOT / "out/.v31_shot_cache"


def file_digest(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def renderer_digest() -> str:
    """Include renderer source and its external grain textures in cache keys."""
    digest = hashlib.sha256()
    paths = []
    source = ROOT / "engine/src/v31"
    if source.exists():
        paths.extend(p for p in source.rglob("*.ts") if not p.name.endswith(".test.ts"))
    grain = ROOT / "assets/textures/film_grain_pack"
    if grain.exists():
        paths.extend(p for p in grain.rglob("*") if p.is_file())
    for path in (ROOT / "engine/src/main.ts", ROOT / "engine/package-lock.json"):
        if path.is_file():
            paths.append(path)
    for path in sorted(paths):
        digest.update(path.relative_to(ROOT).as_posix().encode())
        digest.update(bytes.fromhex(file_digest(path)))
    return digest.hexdigest()


def hash_shot(shot: dict, blueprints: dict, rng_seed: int, mode: str, *,
              scene_context: dict | None = None, renderer: str = "") -> str:
    refs = sorted({e["blueprint_ref"] for e in shot.get("entities", [])})
    payload = {
        "shot": shot,
        "blueprints": {ref: blueprints.get(ref) for ref in refs},
        "rng_seed": rng_seed,
        "mode": mode,
        "scene": scene_context or {},
        "renderer": renderer,
    }
    raw = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode()
    return hashlib.sha256(raw).hexdigest()


def _frame_size(path: Path, mode: str) -> tuple[int, int]:
    """Read PNG/JPEG dimensions without adding an image dependency."""
    with path.open("rb") as stream:
        if mode == "master":
            header = stream.read(24)
            if len(header) != 24 or header[:8] != b"\x89PNG\r\n\x1a\n" or header[12:16] != b"IHDR":
                raise ValueError(f"Invalid PNG: {path}")
            size = struct.unpack(">II", header[16:24])
            stream.seek(8)
            saw_image = False
            while True:
                chunk_header = stream.read(8)
                if len(chunk_header) != 8:
                    raise ValueError(f"Incomplete PNG: {path}")
                length, kind = struct.unpack(">I4s", chunk_header)
                crc = zlib.crc32(kind)
                remaining = length
                while remaining:
                    block = stream.read(min(remaining, 1024 * 1024))
                    if not block:
                        raise ValueError(f"Incomplete PNG: {path}")
                    crc = zlib.crc32(block, crc)
                    remaining -= len(block)
                stored_crc = stream.read(4)
                if len(stored_crc) != 4 or int.from_bytes(stored_crc, "big") != (crc & 0xffffffff):
                    raise ValueError(f"Invalid PNG checksum: {path}")
                saw_image |= kind == b"IDAT"
                if kind == b"IEND":
                    if not saw_image:
                        raise ValueError(f"PNG has no image data: {path}")
                    return size
        stream.seek(-2, 2)
        if stream.read(2) != b"\xff\xd9":
            raise ValueError(f"Incomplete JPEG: {path}")
        stream.seek(0)
        if stream.read(2) != b"\xff\xd8":
            raise ValueError(f"Invalid JPEG: {path}")
        while True:
            marker = stream.read(1)
            if marker != b"\xff":
                break
            code = stream.read(1)
            while code == b"\xff":
                code = stream.read(1)
            if not code or code in (b"\xd9", b"\xda"):
                break
            size_bytes = stream.read(2)
            if len(size_bytes) != 2:
                break
            size = int.from_bytes(size_bytes, "big")
            if size < 2:
                break
            data = stream.read(size - 2)
            if len(data) != size - 2:
                break
            if code[0] in (0xC0, 0xC1, 0xC2) and len(data) >= 5:
                return int.from_bytes(data[3:5], "big"), int.from_bytes(data[1:3], "big")
    raise ValueError(f"Cannot determine frame dimensions: {path}")


def _sequence_manifest(folder: Path, count: int, size: list[int], mode: str) -> list[dict]:
    suffix = ".png" if mode == "master" else ".jpg"
    expected = [folder / f"frame_{i:06d}{suffix}" for i in range(count)]
    actual = set(folder.glob(f"frame_*{suffix}"))
    if actual != set(expected):
        raise ValueError(f"Expected {count} sequential {suffix} frames in {folder}")
    entries = []
    for path in expected:
        if _frame_size(path, mode) != tuple(size):
            raise ValueError(f"Unexpected frame dimensions: {path}")
        entries.append({"name": path.name, "sha256": file_digest(path)})
    return entries


def _load_inputs(scene_path: Path) -> tuple[dict, dict]:
    scene = json.loads(scene_path.read_text(encoding="utf-8"))
    blueprints = {}
    for path in sorted(BP_DIR.glob("*.json")):
        bp = json.loads(path.read_text(encoding="utf-8"))
        blueprints[bp["blueprint_id"]] = bp
    return scene, blueprints


def _shot_plans(scene: dict, blueprints: dict, mode: str, envelope_hash: str = ""):
    render_hash = renderer_digest()
    start_frame = 0
    for shot in scene["shots"]:
        exact_frames = shot["duration_sec"] * scene["fps"]
        frames = round(exact_frames)
        if frames < 1 or abs(exact_frames - frames) > 1e-6:
            raise ValueError(f"Shot {shot['id']} must align to whole frames")
        # Stage animation uses global time, so the shot offset affects its pixels.
        context = {key: scene.get(key) for key in (
            "schema_version", "fps", "container_resolution", "active_rect",
            "color_space", "stage", "framing_mode", "output",
        )}
        context["start_frame"] = start_frame
        if envelope_hash:
            context["audio_envelope_sha256"] = envelope_hash
        key = hash_shot(shot, blueprints, scene["rng_seed"], mode,
                        scene_context=context, renderer=render_hash)
        yield shot, key, frames
        start_frame += frames


def _verified_record(key: str, frames: int, size: list[int], mode: str) -> bool:
    marker = CACHE_DIR / f"{key}.json"
    try:
        record = json.loads(marker.read_text(encoding="utf-8"))
        if record["key"] != key or record["mode"] != mode:
            return False
        return _sequence_manifest(Path(record["frames_dir"]), frames, size, mode) == record["frames"]
    except (OSError, ValueError, KeyError, TypeError):
        return False


def _load_envelope(path: Path | None, scene: dict) -> tuple[dict | None, str]:
    if path is None:
        return None, ""
    envelope = json.loads(path.read_text(encoding="utf-8"))
    total = sum(round(sh["duration_sec"] * scene["fps"]) for sh in scene["shots"])
    values = envelope.get("rms_24fps")
    if (envelope.get("project_id") != scene["project_id"] or envelope.get("fps") != scene["fps"]
            or not isinstance(values, list) or len(values) < total
            or any(not isinstance(v, (int, float)) or not 0 <= v <= 1 for v in values)):
        raise ValueError("Audio envelope must match the scene and contain valid RMS values.")
    return envelope, file_digest(path)


def register_completed_shot(scene_path: Path, shot_id: str, frames_dir: Path, mode: str,
                            audio_envelope: Path | None = None) -> Path:
    scene, blueprints = _load_inputs(scene_path)
    _, envelope_hash = _load_envelope(audio_envelope, scene)
    for shot, key, frames in _shot_plans(scene, blueprints, mode, envelope_hash):
        if shot["id"] != shot_id:
            continue
        folder = frames_dir.resolve()
        entries = _sequence_manifest(folder, frames, scene["container_resolution"], mode)
        record = {"key": key, "mode": mode, "frames_dir": str(folder), "frames": entries}
        CACHE_DIR.mkdir(parents=True, exist_ok=True)
        marker = CACHE_DIR / f"{key}.json"
        marker.write_text(json.dumps(record, indent=2), encoding="utf-8")
        return marker
    raise ValueError(f"Unknown shot: {shot_id}")


def conform_external_backend_check(engine_name: str, fallback_policy: dict) -> dict:
    if engine_name == "threejs":
        return {"backend": "threejs", "reason": "native"}
    policy = fallback_policy.get("on_invariance_fail", "procedural_retry_or_abort")
    if policy == "abort":
        return {"backend": "unavailable", "reason": "external conformance is not implemented"}
    return {"backend": "threejs_procedural_fallback",
            "reason": "external conformance is not implemented", "policy": policy}


def render_shot(scene_path: Path, shot_id: str, mode: str, audio_envelope: Path | None = None) -> Path:
    """Render one explicitly requested shot, reusing a verified cached sequence."""
    if mode not in ("draft", "master"):
        raise ValueError("mode must be draft or master")
    scene, blueprints = _load_inputs(scene_path)
    envelope, envelope_hash = _load_envelope(audio_envelope, scene)
    if scene["fps"] != 24:
        raise ValueError("The v3.1 renderer requires 24 fps")
    start = 0
    for shot, key, frames in _shot_plans(scene, blueprints, mode, envelope_hash):
        if shot["id"] != shot_id:
            start += frames
            continue
        backend = conform_external_backend_check(shot["engine"], shot.get("fallback_policy", {}))
        if backend["backend"] == "unavailable":
            raise RuntimeError(backend["reason"])
        if _verified_record(key, frames, scene["container_resolution"], mode):
            return CACHE_DIR / f"{key}.json"
        break
    else:
        raise ValueError(f"Unknown shot: {shot_id}")

    from playwright.sync_api import sync_playwright

    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    folder = Path(tempfile.mkdtemp(prefix=f"{key[:16]}_", dir=CACHE_DIR))
    server = None
    flags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
    try:
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        engine = ROOT / "engine"
        server = subprocess.Popen(
            ["node", str(engine / "node_modules/vite/bin/vite.js"), "--host", "127.0.0.1",
             "--port", str(port), "--strictPort"],
            cwd=engine, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=flags,
        )
        url = f"http://127.0.0.1:{port}/?export=1"
        deadline = time.monotonic() + 30
        while True:
            if server.poll() is not None:
                raise RuntimeError("Vite exited before the renderer was ready")
            try:
                urllib.request.urlopen(url, timeout=1).close()
                break
            except (OSError, urllib.error.URLError):
                if time.monotonic() >= deadline:
                    raise RuntimeError("Timed out starting Vite")
                time.sleep(0.2)
        width, height = scene["container_resolution"]
        with sync_playwright() as pw:
            browser = pw.chromium.launch(
                headless=True, executable_path=os.environ.get("STORYPULSE_CHROME"),
                args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
                      "--enable-webgl", "--ignore-gpu-blocklist"],
            )
            try:
                page = browser.new_page(viewport={"width": width, "height": height}, device_scale_factor=1)
                page.goto(url, wait_until="networkidle", timeout=60000)
                page.wait_for_function("window.__STORYPULSE_READY__ === true", timeout=60000)
                page.evaluate("args => window.__STORYPULSE_RUNTIME__.loadScene(args.scene, args.envelope)",
                              {"scene": scene, "envelope": envelope})
                for index in range(frames):
                    data = page.evaluate("""({frame, mode}) => {
                        window.renderAtFrame(frame);
                        const canvas = document.getElementById('studioCanvas');
                        return canvas.toDataURL(mode === 'master' ? 'image/png' : 'image/jpeg', 0.94);
                    }""", {"frame": start + index, "mode": mode})
                    prefix = "data:image/png;base64," if mode == "master" else "data:image/jpeg;base64,"
                    if not data.startswith(prefix):
                        raise RuntimeError("Canvas returned an unexpected image format")
                    suffix = ".png" if mode == "master" else ".jpg"
                    (folder / f"frame_{index:06d}{suffix}").write_bytes(
                        base64.b64decode(data[len(prefix):], validate=True))
            finally:
                browser.close()
        current_scene, current_blueprints = _load_inputs(scene_path)
        _, current_envelope_hash = _load_envelope(audio_envelope, current_scene)
        current_keys = {s["id"]: k for s, k, _ in
                        _shot_plans(current_scene, current_blueprints, mode, current_envelope_hash)}
        if current_keys.get(shot_id) != key:
            raise RuntimeError("Scene or renderer inputs changed during rendering; discard this sequence.")
        return register_completed_shot(scene_path, shot_id, folder, mode, audio_envelope)
    except Exception:
        shutil.rmtree(folder, ignore_errors=True)
        raise
    finally:
        if server is not None:
            server.terminate()
            try:
                server.wait(timeout=10)
            except subprocess.TimeoutExpired:
                server.kill()
                server.wait()


def plan_render(scene_path: Path, mode: str = "draft", write_cache_markers: bool = False,
                audio_envelope: Path | None = None):
    if mode not in ("draft", "master"):
        raise ValueError("mode must be draft or master")
    if write_cache_markers:
        raise ValueError("Use register_completed_shot after rendering frames.")
    scene, blueprints = _load_inputs(scene_path)
    _, envelope_hash = _load_envelope(audio_envelope, scene)
    pipe = scene["output"]["draft_pipe"] if mode == "draft" else scene["output"]["master_pipe"]
    report = []
    for shot, key, frames in _shot_plans(scene, blueprints, mode, envelope_hash):
        backend = conform_external_backend_check(shot["engine"], shot.get("fallback_policy", {}))
        cached = _verified_record(key, frames, scene["container_resolution"], mode)
        report.append({"shot_id": shot["id"], "hash": key, "pipe": pipe,
                       "cache_hit": cached, "backend": backend["backend"],
                       "duration_sec": shot["duration_sec"], "frames": frames})
    return {"project_id": scene["project_id"], "mode": mode, "pipe": pipe,
            "cache_hits": sum(s["cache_hit"] for s in report),
            "total_shots": len(report), "shots": report}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("scene", nargs="?", type=Path, default=DEFAULT_SCENE)
    parser.add_argument("--master", action="store_true")
    action = parser.add_mutually_exclusive_group()
    action.add_argument("--register-shot")
    action.add_argument("--render-shot")
    parser.add_argument("--frames-dir", type=Path)
    parser.add_argument("--audio-envelope", type=Path)
    args = parser.parse_args()
    mode = "master" if args.master else "draft"
    if args.render_shot:
        print(render_shot(args.scene, args.render_shot, mode, args.audio_envelope))
        return
    if args.register_shot:
        if args.frames_dir is None:
            parser.error("--register-shot requires --frames-dir")
        print(register_completed_shot(args.scene, args.register_shot, args.frames_dir, mode, args.audio_envelope))
        return
    result = plan_render(args.scene, mode, audio_envelope=args.audio_envelope)
    print(f"[render_orchestrator] {result['project_id']} ({mode}/{result['pipe']}): "
          f"{result['cache_hits']}/{result['total_shots']} verified cache hit(s)")
    for shot in result["shots"]:
        tag = "HIT" if shot["cache_hit"] else "PLAN"
        print(f"  {tag} {shot['shot_id']} [{shot['hash'][:16]}] "
              f"{shot['frames']}f -> {shot['backend']}")


if __name__ == "__main__":
    main()
