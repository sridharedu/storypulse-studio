#!/usr/bin/env python3
"""Synthesize a SceneIR soundtrack from the TypeScript solver event timeline."""
from __future__ import annotations

import argparse
import array
import json
import math
import re
import struct
import subprocess
import tempfile
import wave
from pathlib import Path

from audio_compiler import (
    add_paper_tap, add_stereo_tone, add_whoosh, interp_curve, lcg, run_two_pass_loudnorm,
)

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_SCENE = ROOT / "engine/src/v31/scenes/rainbow_clearing_slow_cinema.json"


def solver_timeline(scene_path: Path) -> dict:
    result = subprocess.run(
        ["node", str(ROOT / "pipeline/compile_audio_events.mjs"), str(scene_path.resolve())],
        check=True, capture_output=True, text=True, encoding="utf-8",
    )
    return json.loads(result.stdout)


def synthesize(scene: dict, timeline: dict) -> tuple[list[float], list[float]]:
    sr = int(scene["audio_master"]["sample_rate_hz"])
    duration = float(timeline["duration_sec"])
    count = math.ceil(duration * sr)
    left, right = [0.0] * count, [0.0] * count
    rng = lcg(int(scene["rng_seed"]) + 517)
    master = scene["audio_master"]

    if master.get("ambience_tags"):
        lp_l = lp_r = 0.0
        for i in range(count):
            t = i / sr
            env = min(1.0, t / 1.4) * min(1.0, max(0.0, duration - t) / 1.8)
            lp_l += 0.018 * (next(rng) - lp_l)
            lp_r += 0.018 * (next(rng) - lp_r)
            breeze = 0.55 + 0.45 * math.sin(t * 0.24)
            left[i] += lp_l * 0.14 * breeze * env
            right[i] += lp_r * 0.14 * breeze * env

    points = master.get("score_energy_curve", {}).get("points", [])
    scale = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33]
    if points:
        for index in range(max(1, math.ceil(duration / 3.6))):
            t = index * 3.6 + 0.2
            if t >= duration:
                break
            energy = interp_curve(points, t / max(duration, 0.01))
            pitch = scale[index % len(scale)]
            add_stereo_tone(left, right, sr, t, 2.8, pitch, 0.1 * (0.4 + energy),
                            pan=-0.2, decay=2.1)
            add_stereo_tone(left, right, sr, t + 0.42, 2.4, pitch * 1.5,
                            0.07 * (0.4 + energy), pan=0.2, decay=2.4)

    # Duck the bed around contact events before mixing the foreground cues.
    for event in timeline["events"]:
        if event["type"] != "CONTACT_IMPACT":
            continue
        start = max(0, int(event["t"] * sr))
        end = min(count, start + int(0.28 * sr))
        for i in range(start, end):
            gain = 0.72 + 0.28 * (i - start) / max(1, end - start)
            left[i] *= gain
            right[i] *= gain

    for event in timeline["events"]:
        t = float(event["t"])
        amp = max(0.0, min(1.0, float(event["intensity"]))) * 0.5
        pan = max(-1.0, min(1.0, float(event["pan"])))
        pitch = max(40.0, min(10000.0, float(event["pitch_hz"])))
        kind = event["type"]
        if kind == "CONTACT_IMPACT":
            add_paper_tap(left, right, sr, t, amp, pitch, pan, rng)
        elif kind == "MOTION_WHOOSH":
            add_whoosh(left, right, sr, t, 0.42, amp, rng)
        elif kind == "SIGNAL_ENVELOPE":
            add_stereo_tone(left, right, sr, t, 0.3, pitch, amp, pan=pan, decay=5.0)
        elif kind == "AMBIENCE_BED":
            add_whoosh(left, right, sr, t, 1.5, amp * 0.3, rng)
        elif kind == "SCORE_ARC":
            add_stereo_tone(left, right, sr, t, 2.0, pitch, amp, pan=pan, decay=1.8)
    return ([max(-0.98, min(0.98, v)) for v in left],
            [max(-0.98, min(0.98, v)) for v in right])


def write_wav(path: Path, sr: int, left: list[float], right: list[float]) -> None:
    with wave.open(str(path), "wb") as out:
        out.setnchannels(2)
        out.setsampwidth(2)
        out.setframerate(sr)
        for start in range(0, len(left), 8192):
            chunk = bytearray()
            for l, r in zip(left[start:start + 8192], right[start:start + 8192]):
                chunk.extend(struct.pack("<hh", int(l * 32767), int(r * 32767)))
            out.writeframesraw(chunk)


def rms_envelope(path: Path, fps: int) -> list[float]:
    with wave.open(str(path), "rb") as source:
        sr = source.getframerate()
        channels = source.getnchannels()
        if source.getsampwidth() != 2 or channels != 2:
            raise ValueError("Expected stereo 16-bit PCM")
        frames = math.ceil(source.getnframes() * fps / sr)
        values = []
        for frame in range(frames):
            begin = round(frame * sr / fps)
            end = min(source.getnframes(), round((frame + 1) * sr / fps))
            source.setpos(begin)
            samples = array.array("h", source.readframes(max(0, end - begin)))
            import sys
            if sys.byteorder != "little":
                samples.byteswap()
            rms = math.sqrt(sum((v / 32768.0) ** 2 for v in samples) / max(1, len(samples)))
            values.append(round(min(1.0, rms * 2.8), 4))
        return values


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scene", type=Path, default=DEFAULT_SCENE)
    parser.add_argument("--out-dir", type=Path, required=True)
    args = parser.parse_args()
    scene = json.loads(args.scene.read_text(encoding="utf-8"))
    timeline = solver_timeline(args.scene)
    sr = int(scene["audio_master"]["sample_rate_hz"])
    target = -16.0 if scene["audio_master"]["loudness_profile"] == "cinema_-16lufs" else -14.0
    args.out_dir.mkdir(parents=True, exist_ok=True)
    master = args.out_dir / "master_audio.wav"
    with tempfile.TemporaryDirectory() as tmp:
        raw = Path(tmp) / "raw.wav"
        left, right = synthesize(scene, timeline)
        write_wav(raw, sr, left, right)
        _, stats = run_two_pass_loudnorm(raw, master, target_i=target)
    envelope = {
        "project_id": scene["project_id"], "sample_rate_hz": 48000, "fps": scene["fps"],
        "duration_sec": timeline["duration_sec"], "event_count": len(timeline["events"]),
        "loudness_profile": scene["audio_master"]["loudness_profile"],
        "measured_output_lufs": float(stats["input_i"]),
        "measured_true_peak_dbtp": float(stats["input_tp"]),
        "rms_24fps": rms_envelope(master, scene["fps"]),
    }
    (args.out_dir / "audio_envelope.json").write_text(json.dumps(envelope, indent=2), encoding="utf-8")
    print(f"Audio and envelope written to {args.out_dir}")


if __name__ == "__main__":
    main()
