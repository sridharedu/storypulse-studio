import json
import struct
import tempfile
import unittest
import zlib
from pathlib import Path
from unittest.mock import patch

import render_orchestrator as render


def png(width, height):
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xffffffff)
    return (b"\x89PNG\r\n\x1a\n"
            + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress((b"\0" + b"\0" * width * 3) * height))
            + chunk(b"IEND", b""))


class RenderCacheTests(unittest.TestCase):
    def test_only_verified_sequences_are_hits(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            bp = root / "blueprints"
            bp.mkdir()
            (bp / "actor.json").write_text(json.dumps({"blueprint_id": "actor"}))
            scene = {
                "project_id": "test", "schema_version": "3.1", "fps": 24,
                "rng_seed": 1, "container_resolution": [2, 2],
                "output": {"master_pipe": "png_lossless", "draft_pipe": "jpeg_0.94"},
                "stage": {"ground_field": "flat_slate"},
                "shots": [{"id": "shot_1", "duration_sec": 0.125, "engine": "threejs",
                           "entities": [{"blueprint_ref": "actor"}]}],
            }
            scene_path = root / "scene.json"
            scene_path.write_text(json.dumps(scene))
            frames = root / "frames"
            frames.mkdir()
            for i in range(3):
                (frames / f"frame_{i:06d}.png").write_bytes(png(2, 2))
            with patch.object(render, "BP_DIR", bp), patch.object(render, "CACHE_DIR", root / "cache"), \
                    patch.object(render, "renderer_digest", return_value="renderer"):
                self.assertEqual(render.plan_render(scene_path, "master")["cache_hits"], 0)
                self.assertFalse((root / "cache").exists())
                render.register_completed_shot(scene_path, "shot_1", frames, "master")
                self.assertEqual(render.plan_render(scene_path, "master")["cache_hits"], 1)
                envelope = root / "envelope.json"
                envelope.write_text(json.dumps({"project_id": "test", "fps": 24, "rms_24fps": [0, 0, 0]}))
                self.assertEqual(render.plan_render(scene_path, "master", audio_envelope=envelope)["cache_hits"], 0)
                envelope.write_text(json.dumps({"project_id": "other", "fps": 24, "rms_24fps": [0, 0, 0]}))
                with self.assertRaises(ValueError):
                    render.plan_render(scene_path, "master", audio_envelope=envelope)
                (frames / "frame_000001.png").write_bytes(png(1, 2))
                self.assertEqual(render.plan_render(scene_path, "master")["cache_hits"], 0)
                with self.assertRaises(ValueError):
                    render.register_completed_shot(scene_path, "shot_1", frames, "master")
                (frames / "frame_000001.png").write_bytes(png(2, 2)[:-8])
                with self.assertRaises(ValueError):
                    render.register_completed_shot(scene_path, "shot_1", frames, "master")
                (frames / "frame_000001.png").write_bytes(png(2, 2))
                scene["stage"]["ground_field"] = "valley_bowl"
                scene_path.write_text(json.dumps(scene))
                self.assertEqual(render.plan_render(scene_path, "master")["cache_hits"], 0)

    def test_external_backend_is_not_claimed_ready(self):
        self.assertEqual(render.conform_external_backend_check("blender_conform", {
            "on_invariance_fail": "abort"
        })["backend"], "unavailable")
        self.assertEqual(render.conform_external_backend_check("omni_conform", {})["backend"],
                         "threejs_procedural_fallback")


if __name__ == "__main__":
    unittest.main()
