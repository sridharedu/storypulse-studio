"""
StoryPulse Studio — BATCH 9: Hero Insert Splicer (`pipeline/splice_hero_inserts.py`)
Scales and fps-matches an optional AI Image-to-Video climax insert clip to 2560x1440 @ 24fps
and splices it cleanly into the base 2K video stream while preserving continuous master audio.
"""
from __future__ import annotations

import argparse
import subprocess
from pathlib import Path


def probe_duration(path: Path) -> float:
    out = subprocess.check_output(
        [
            "ffprobe", "-v", "error", "-show_entries", "format=duration",
            "-of", "default=noprint_wrappers=1:nokey=1", str(path),
        ],
        text=True,
    ).strip()
    return float(out)


def main() -> None:
    parser = argparse.ArgumentParser(description="Splice 2560x1440@24fps hero insert clip into base 2K MP4")
    parser.add_argument("--base", required=True, help="Base 2K MP4 path")
    parser.add_argument("--insert", required=True, help="Insert hero clip path (e.g. 2.5s climax)")
    parser.add_argument("--start", type=float, required=True, help="Splice start time in seconds")
    parser.add_argument("--duration", type=float, required=True, help="Insert duration in seconds")
    parser.add_argument("--out", required=True, help="Output spliced MP4 path")
    args = parser.parse_args()

    base_p = Path(args.base)
    insert_p = Path(args.insert)
    out_p = Path(args.out)
    if not base_p.exists():
        raise FileNotFoundError(f"Base MP4 not found: {base_p}")
    if not insert_p.exists():
        raise FileNotFoundError(f"Insert clip not found: {insert_p}")

    base_dur = probe_duration(base_p)
    t_end = min(base_dur, args.start + args.duration)
    out_p.parent.mkdir(parents=True, exist_ok=True)

    filter_complex = (
        f"[0:v]trim=start=0:end={args.start:.3f},setpts=PTS-STARTPTS[vpre];"
        f"[1:v]trim=start=0:end={args.duration:.3f},setpts=PTS-STARTPTS,"
        f"fps=24,scale=2560:1440:force_original_aspect_ratio=increase,"
        f"crop=2560:1440,setsar=1,format=yuv420p[vins];"
        f"[0:v]trim=start={t_end:.3f}:end={base_dur:.3f},setpts=PTS-STARTPTS[vpost];"
        f"[vpre][vins][vpost]concat=n=3:v=1:a=0[vout]"
    )

    cmd = [
        "ffmpeg", "-y",
        "-i", str(base_p),
        "-i", str(insert_p),
        "-filter_complex", filter_complex,
        "-map", "[vout]",
        "-map", "0:a:0",
        "-c:v", "libx264", "-preset", "slow", "-crf", "15",
        "-pix_fmt", "yuv420p",
        "-x264-params", "aq-mode=3:aq-strength=0.9:deblock=-1,-1",
        "-c:a", "copy",
        "-movflags", "+faststart",
        str(out_p),
    ]
    subprocess.run(cmd, check=True)
    print(f"SPLICE_SUCCESS -> {out_p} ({out_p.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
