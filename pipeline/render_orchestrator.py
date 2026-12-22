#!/usr/bin/env python3
"""
v3.1 Content-Hashed Shot Cache & Render Orchestrator (`render_orchestrator.py`).
Hashes (shot_spec, referenced_blueprints, rng_seed, lut) to skip re-rendering
untouched shots. Supports dual pipes (draft jpeg_0.94 / master png_lossless) and
provides a clean conform + invariance gate interface for optional external backends
(Blender / generative hero inserts).
"""

import hashlib
import json
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BP_DIR = ROOT / "engine/src/v31/blueprints"
DEFAULT_SCENE = ROOT / "engine/src/v31/scenes/rainbow_clearing_slow_cinema.json"
CACHE_DIR = ROOT / "out/.v31_shot_cache"


def hash_shot(shot: dict, blueprints: dict, rng_seed: int, mode: str) -> str:
    refs = sorted({e["blueprint_ref"] for e in shot.get("entities", [])})
    payload = {
        "shot": shot,
        "blueprints": {r: blueprints.get(r) for r in refs},
        "rng_seed": rng_seed,
        "lut": shot.get("lut", "default"),
        "mode": mode,
    }
    raw = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()[:16]


def conform_external_backend_check(engine_name: str, fallback_policy: dict) -> dict:
    """
    Conform & invariance gate for optional external backends.
    Gracefully routes to deterministic procedural Three.js when Blender/external backend is absent.
    """
    if engine_name == "blender_conform" and shutil.which("blender") is None:
        return {
            "backend": "threejs_procedural_fallback",
            "reason": "blender not installed in runtime environment",
            "policy": fallback_policy.get("on_invariance_fail", "procedural_retry_or_abort"),
        }
    return {"backend": engine_name, "reason": "ready", "policy": "native"}


def plan_render(scene_path: Path, mode: str = "draft", write_cache_markers: bool = True):
    scene = json.loads(scene_path.read_text(encoding="utf-8"))
    blueprints = {
        d["blueprint_id"]: d
        for p in sorted(BP_DIR.glob("*.json"))
        for d in [json.loads(p.read_text(encoding="utf-8"))]
    }
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    pipe = scene["output"]["draft_pipe"] if mode == "draft" else scene["output"]["master_pipe"]
    report = []
    hits = 0

    for sh in scene["shots"]:
        h = hash_shot(sh, blueprints, scene["rng_seed"], mode)
        marker = CACHE_DIR / f"{sh['id']}_{h}.json"
        cached = marker.exists()
        if cached:
            hits += 1
        backend = conform_external_backend_check(sh["engine"], sh.get("fallback_policy", {}))
        entry = {
            "shot_id": sh["id"],
            "hash": h,
            "pipe": pipe,
            "cache_hit": cached,
            "backend": backend["backend"],
            "duration_sec": sh["duration_sec"],
            "frames": int(round(sh["duration_sec"] * scene["fps"])),
        }
        report.append(entry)
        if write_cache_markers and not cached:
            marker.write_text(json.dumps(entry, indent=2), encoding="utf-8")

    return {"project_id": scene["project_id"], "mode": mode, "pipe": pipe, "cache_hits": hits, "total_shots": len(report), "shots": report}


def main():
    mode = "master" if "--master" in sys.argv else "draft"
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    scene_path = Path(args[0]) if args else DEFAULT_SCENE
    res = plan_render(scene_path, mode=mode)
    print(f"[render_orchestrator] {res['project_id']} ({mode}/{res['pipe']}): {res['cache_hits']}/{res['total_shots']} cache hit(s)")
    for s in res["shots"]:
        tag = "HIT " if s["cache_hit"] else "PLAN"
        print(f"  {tag} {s['shot_id']} [{s['hash']}] {s['frames']}f -> {s['backend']}")


if __name__ == "__main__":
    main()
