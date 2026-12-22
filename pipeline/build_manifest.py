#!/usr/bin/env python3
"""
v3.1 Engine Manifest Builder.
Emits /generated/engine_manifest.json enumerating all installed topology primitives,
deterministic solvers, material presets, LUTs, blueprints, and export profiles.
"""

import json
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BP_DIR = ROOT / "engine/src/v31/blueprints"
SCENE_DIR = ROOT / "engine/src/v31/scenes"
OUT_PATH = ROOT / "generated/engine_manifest.json"


def main():
    blueprints = []
    if BP_DIR.exists():
        for p in sorted(BP_DIR.glob("*.json")):
            data = json.loads(p.read_text(encoding="utf-8"))
            blueprints.append(
                {
                    "blueprint_id": data["blueprint_id"],
                    "display_name": data.get("display_name", data["blueprint_id"]),
                    "dot_count_invariant": data["dot_count_invariant"],
                    "default_material": data["style"]["default_material"],
                    "states": list(data.get("states", {}).keys()),
                }
            )

    scenes = []
    if SCENE_DIR.exists():
        for p in sorted(SCENE_DIR.glob("*.json")):
            data = json.loads(p.read_text(encoding="utf-8"))
            scenes.append(
                {
                    "project_id": data["project_id"],
                    "title": data.get("title", data["project_id"]),
                    "shot_count": len(data.get("shots", [])),
                    "total_duration_sec": round(sum(s["duration_sec"] for s in data.get("shots", [])), 2),
                }
            )

    manifest = {
        "schema_version": "3.1",
        "engine_name": "Rainbow Paper Layers Ecosystem",
        "topology_primitives": [
            "AnchorNode",
            "SymmetryBranch",
            "SplineChain",
            "ClusterField",
            "LatticeArray",
            "ParallaxSlice",
        ],
        "solvers": [
            "ContactGaitSolver",
            "PhaseWaveSolver",
            "BallisticImpulseSolver",
            "ConstraintIKSolver",
            "SecondaryPhysicsSolver",
            "ExternalRigRetargeter",
            "StateMorphSolver",
        ],
        "material_presets": [
            "matte_cardstock",
            "translucent_vellum",
            "metallic_foil",
            "ink_wash_paper",
            "emissive_prism",
        ],
        "neutral_channels": ["open_state", "aim_vec2", "drive_rms"],
        "audio_event_types": [
            "CONTACT_IMPACT",
            "MOTION_WHOOSH",
            "AMBIENCE_BED",
            "SIGNAL_ENVELOPE",
            "SCORE_ARC",
        ],
        "lut_profiles": [
            "twilight_matte_v1",
            "dusk_warm_v1",
            "deep_indigo_v1",
            "amber_lantern_v1",
        ],
        "export_profiles": {
            "draft_pipe": "jpeg_0.94",
            "master_pipe": "png_lossless",
            "container_resolution": [2560, 1440],
            "cinema_active_rect": [0, 184, 2560, 1072],
            "loudness_profile": "web_stereo_-14lufs",
        },
        "external_backends": {
            "ffmpeg": shutil.which("ffmpeg") is not None,
            "ffprobe": shutil.which("ffprobe") is not None,
            "blender": shutil.which("blender") is not None,
            "node": shutil.which("node") is not None,
        },
        "installed_blueprints": blueprints,
        "installed_scenes": scenes,
    }

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"[build_manifest] Wrote {OUT_PATH} ({len(blueprints)} blueprints, {len(scenes)} scenes)")


if __name__ == "__main__":
    main()
