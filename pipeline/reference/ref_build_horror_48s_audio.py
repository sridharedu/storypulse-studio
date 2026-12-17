"""
build_horror_48s_audio.py
3-Track Slow-Burn Horror Audio Pipeline (Track 1 & Track 2 UNTOUCHED!):
  - Track 1 (ORIGINAL, UNMODIFIED): myworld360degree_engine/.../track1_voice.wav (placed at +22.0s)
  - Track 2 (ORIGINAL, UNMODIFIED): myworld360degree_engine/.../track2_bed.wav   (placed at +22.0s)
  - Track 3 (NEW 48.0s ATMOSPHERE): audio/track3_horror_buildup.wav
      Fills 0.0s -> 22.0s slow-burn build-up (crickets, haunted drone, footsteps synced to
      walk/stop pauses, wind gust, 8.6s wood branch snap & crash, startled crows, 14.0s rising
      rain, 6.4s & 16.8s thunderclaps) + bridges storm rain, thunderclaps (35.6s, 38.0s, 44.6s)
      and 42.8s -> 48.0s rainy retreat outro!
  - Master Preview Mix: audio/horror_master_48s.wav (Track 1 + Track 2 + Track 3 mixed via FFmpeg)
"""
from __future__ import annotations

import json
import math
import subprocess
import wave
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parent
AUDIO_OUT = ROOT / "audio"
AUDIO_OUT.mkdir(parents=True, exist_ok=True)

TIMELINE = json.loads((AUDIO_OUT / "horror_48s_timeline.json").read_text(encoding="utf-8"))
DUR = float(TIMELINE["duration"])
T1_OFFSET = float(TIMELINE["track1_offset_sec"])  # 22.0s
SR = 48000
N_SAMPLES = int(round(DUR * SR))

ORIG_AUDIO_DIR = Path(r"C:\Users\sridh\Documents\MY WORLD\myworld360degree_engine\stories\Horror-Jungle-Teaser\audio")
TRACK1_ORIG = ORIG_AUDIO_DIR / "track1_voice.wav"
TRACK2_ORIG = ORIG_AUDIO_DIR / "track2_bed.wav"
LIB_AUDIO = Path(r"C:\Users\sridh\Documents\MY WORLD\Diorama-3D-Engine\library\audio")


def load_wav_stereo_f32(path: Path) -> np.ndarray:
    cmd = [
        "ffmpeg", "-v", "error", "-i", str(path),
        "-f", "f32le", "-acodec", "pcm_f32le", "-ac", "2", "-ar", str(SR), "-"
    ]
    raw = subprocess.check_output(cmd)
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).copy()


def save_wav_stereo_i16(path: Path, data: np.ndarray) -> None:
    pcm = (np.clip(data, -0.98, 0.98) * 32767.0).astype(np.int16)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm.tobytes())


def add_clip(buf: np.ndarray, clip: np.ndarray, t_sec: float, gain: float = 1.0,
             fade_in: float = 0.02, fade_out: float = 0.04, max_dur: float | None = None,
             pan: float = 0.0) -> None:
    if max_dur is not None:
        clip = clip[: int(round(max_dur * SR))]
    c = clip.copy()
    n = c.shape[0]
    if n == 0:
        return
    fi = min(n, int(round(fade_in * SR)))
    fo = min(n, int(round(fade_out * SR)))
    if fi > 1:
        c[:fi] *= np.linspace(0.0, 1.0, fi, dtype=np.float32)[:, None]
    if fo > 1:
        c[-fo:] *= np.linspace(1.0, 0.0, fo, dtype=np.float32)[:, None]

    l_gain = gain * math.sqrt(max(0.0, (1.0 - pan) * 0.5)) * math.sqrt(2.0)
    r_gain = gain * math.sqrt(max(0.0, (1.0 + pan) * 0.5)) * math.sqrt(2.0)
    c[:, 0] *= l_gain
    c[:, 1] *= r_gain

    start = int(round(t_sec * SR))
    if start >= buf.shape[0]:
        return
    end = min(buf.shape[0], start + n)
    buf[start:end] += c[: end - start]


def add_loop(buf: np.ndarray, clip: np.ndarray, t_start: float, t_end: float, gain: float = 0.25,
             fade_in: float = 1.5, fade_out: float = 1.5) -> None:
    total = int(round((t_end - t_start) * SR))
    if total <= 0 or clip.shape[0] == 0:
        return
    reps = (total // clip.shape[0]) + 2
    tiled = np.tile(clip, (reps, 1))[:total]
    add_clip(buf, tiled, t_start, gain=gain, fade_in=fade_in, fade_out=fade_out)


def synth_rain_layer(dur: float) -> np.ndarray:
    rng = np.random.default_rng(48201)
    n = int(round(dur * SR))
    t = np.linspace(0.0, dur, n, dtype=np.float32)

    # Gentle drizzle -> steady rain -> heavy storm after 20s into rain (t=34s)
    env = np.clip(t / 8.0, 0.14, 0.85)
    env = np.where(t > 20.0, np.clip(env * 1.45, 0.0, 1.30), env)

    out = np.zeros((n, 2), dtype=np.float32)
    for ch in range(2):
        white = rng.standard_normal(n).astype(np.float32)
        k1 = np.ones(11, dtype=np.float32) / 11.0
        k2 = np.ones(29, dtype=np.float32) / 29.0
        wash = np.convolve(white, k1, mode="same") * 0.6 + np.convolve(white, k2, mode="same") * 0.4
        drops = (rng.random(n) > 0.9965).astype(np.float32) * rng.uniform(0.3, 1.0, n).astype(np.float32)
        drops = np.convolve(drops, np.exp(-np.linspace(0, 6, 48)).astype(np.float32), mode="same")
        out[:, ch] = (wash * 0.55 + drops * 0.22) * env

    fi = min(n, int(2.2 * SR))
    fo = min(n, int(2.2 * SR))
    out[:fi] *= np.linspace(0.0, 1.0, fi, dtype=np.float32)[:, None]
    out[-fo:] *= np.linspace(1.0, 0.0, fo, dtype=np.float32)[:, None]
    return out


def synth_thunderclap(intensity: float = 1.0, crack: bool = True, seed: int = 101) -> np.ndarray:
    rng = np.random.default_rng(seed)
    dur = 4.6 if intensity > 0.7 else 3.4
    n = int(round(dur * SR))
    t = np.linspace(0.0, dur, n, dtype=np.float32)
    out = np.zeros((n, 2), dtype=np.float32)
    for ch in range(2):
        noise = rng.standard_normal(n).astype(np.float32)
        rumble = np.convolve(noise, np.ones(180, dtype=np.float32) / 180.0, mode="same") * 8.5
        swell = np.exp(-t * (0.65 if intensity > 0.7 else 0.95)) * (
            0.75 + 0.35 * np.sin(t * 4.2 + ch * 0.7) + 0.25 * np.sin(t * 9.5)
        )
        sig = rumble * swell * (0.85 * intensity)
        if crack:
            sharp = np.convolve(noise, np.ones(9, dtype=np.float32) / 9.0, mode="same") * 2.2
            crack_env = np.exp(-t * 14.0) + 0.45 * np.exp(-np.abs(t - 0.14) * 28.0)
            sig += sharp * crack_env * (0.75 * intensity)
            sub = np.sin(2 * math.pi * (48.0 * np.exp(-t * 1.4) + 24.0) * t) * np.exp(-t * 3.8)
            sig += sub * (0.48 * intensity)
        out[:, ch] = sig
    return out


def synth_branch_crash() -> np.ndarray:
    rng = np.random.default_rng(701)
    dur = 1.6
    n = int(round(dur * SR))
    t = np.linspace(0.0, dur, n, dtype=np.float32)
    out = np.zeros((n, 2), dtype=np.float32)
    for ch in range(2):
        noise = rng.standard_normal(n).astype(np.float32)
        snap = np.convolve(noise, np.ones(7, dtype=np.float32) / 7.0, mode="same")
        snap_env = np.exp(-t * 38.0) + 0.85 * np.exp(-np.abs(t - 0.13) * 45.0)
        thud_t = np.maximum(0.0, t - 0.78)
        thud_mask = (t >= 0.78).astype(np.float32)
        thud = np.sin(2 * math.pi * 62.0 * thud_t) * np.exp(-thud_t * 11.0) * thud_mask
        leaves = np.convolve(noise, np.ones(19, dtype=np.float32) / 19.0, mode="same") * np.exp(-thud_t * 4.5) * thud_mask
        out[:, ch] = snap * snap_env * 0.95 + thud * 0.62 + leaves * 0.50
    return out


def main() -> None:
    for p in (TRACK1_ORIG, TRACK2_ORIG):
        if not p.exists():
            raise FileNotFoundError(f"Original track missing: {p}")

    # -------------------------------------------------------------------------
    # BUILD TRACK 3 (NEW 48.0s ATMOSPHERIC HORROR BUILD-UP & STORM TRACK)
    # Track 1 & Track 2 remain 100% UNCHANGED!
    # -------------------------------------------------------------------------
    track3 = np.zeros((N_SAMPLES, 2), dtype=np.float32)

    def try_load(rel: str) -> np.ndarray | None:
        p = LIB_AUDIO / rel
        return load_wav_stereo_f32(p) if p.exists() else None

    amb_jungle = try_load("ambience_night/amb_jungle_late_night_deep_loop.wav")
    amb_haunt = try_load("ambience_night/amb_haunted_night_master_bed.wav")
    walk_leaves = try_load("human_and_walk/walk_forest_leaves_crunch.wav")
    wind = try_load("story_foley_sfx/sfx_night_wind_gust_pass.wav")
    breath = try_load("human_and_walk/human_breathing_close_nervous.wav")
    gasp = try_load("human_and_walk/human_breathing_single_gasp.wav")
    crows = try_load("story_foley_sfx/sfx_night_crows_caw.wav")
    crack = try_load("story_foley_sfx/sfx_twig_bone_crack_snap.wav")
    heartbeat = try_load("suspense_music/bgm_mystery_heartbeat_pulse_loop.wav")
    dread = try_load("suspense_music/bgm_suspense_tension_dread_loop.wav")

    # Intro (0.0s -> 22.8s) & Outro (42.0s -> 48.0s) haunted night jungle ambience
    # (ducks smoothly during 22.0s -> 42.8s where original Track 2 bed is active!)
    if amb_jungle is not None:
        add_loop(track3, amb_jungle, 0.0, 23.5, gain=0.38, fade_in=1.2, fade_out=1.8)
        add_loop(track3, amb_jungle, 41.8, DUR, gain=0.36, fade_in=1.2, fade_out=2.0)
    if amb_haunt is not None:
        add_loop(track3, amb_haunt, 4.0, 23.0, gain=0.28, fade_in=2.5, fade_out=1.8)
        add_loop(track3, amb_haunt, 42.0, DUR, gain=0.30, fade_in=1.0, fade_out=2.2)

    # Discrete footsteps matching exact WALK intervals (silent during STILLNESS holds!)
    if walk_leaves is not None:
        add_clip(track3, walk_leaves, 0.3, gain=0.36, fade_in=0.2, fade_out=0.35, max_dur=3.1, pan=-0.1)
        add_clip(track3, walk_leaves, 6.8, gain=0.32, fade_in=0.15, fade_out=0.25, max_dur=1.7, pan=-0.05)
        add_clip(track3, walk_leaves, 14.5, gain=0.34, fade_in=0.15, fade_out=0.25, max_dur=2.5, pan=-0.05)
        # Slow backward retreat footsteps in outro
        add_clip(track3, walk_leaves, 42.4, gain=0.34, fade_in=0.15, fade_out=0.3, max_dur=1.5, pan=0.05)
        add_clip(track3, walk_leaves, 44.8, gain=0.30, fade_in=0.15, fade_out=0.6, max_dur=1.8, pan=0.08)

    # Wind gusts & nervous breathing in intro
    if wind is not None:
        add_clip(track3, wind, 5.8, gain=0.40, fade_in=0.6, fade_out=1.0, max_dur=4.2, pan=-0.2)
        add_clip(track3, wind, 12.2, gain=0.45, fade_in=0.5, fade_out=1.0, max_dur=5.5, pan=0.15)
        add_clip(track3, wind, 34.0, gain=0.44, fade_in=0.5, fade_out=1.0, max_dur=4.5, pan=0.2)
    if breath is not None:
        add_clip(track3, breath, 10.0, gain=0.30, fade_in=0.3, fade_out=0.5, max_dur=3.2)
    if gasp is not None:
        add_clip(track3, gasp, 8.75, gain=0.48, fade_in=0.02, fade_out=0.12, max_dur=0.9, pan=0.12)
        add_clip(track3, gasp, 29.6, gain=0.44, fade_in=0.02, fade_out=0.12, max_dur=0.9, pan=0.12)

    # 8.6s: SHARP TREE BRANCH CRACK + CRASH + STARTLED CROWS!
    add_clip(track3, synth_branch_crash(), 8.6, gain=0.75, fade_in=0.005, fade_out=0.2, pan=-0.28)
    if crack is not None:
        add_clip(track3, crack, 8.58, gain=0.76, fade_in=0.005, fade_out=0.1, max_dur=1.2, pan=-0.28)
    if crows is not None:
        add_clip(track3, crows, 9.5, gain=0.36, fade_in=0.1, fade_out=0.6, max_dur=2.8, pan=0.35)

    # Slow dread & heartbeat pulsing in intro/outro
    if heartbeat is not None:
        add_loop(track3, heartbeat, 10.2, 22.5, gain=0.26, fade_in=2.0, fade_out=1.2)
    if dread is not None:
        add_loop(track3, dread, 14.0, 22.8, gain=0.22, fade_in=2.0, fade_out=1.5)
        add_loop(track3, dread, 42.2, 47.6, gain=0.28, fade_in=0.8, fade_out=1.8)

    # Rising Rain Patter from 14.0s -> 48.0s (gently lower under Track 1 dialogue)
    rain = synth_rain_layer(DUR - 14.0)
    add_clip(track3, rain, 14.0, gain=0.38, fade_in=0.1, fade_out=0.1)

    # Synced Thunderclaps for every lightning strike in timeline JSON!
    for idx, lg in enumerate(TIMELINE["events"]["lightnings"]):
        th = synth_thunderclap(intensity=float(lg["intensity"]), crack=bool(lg["bolt"]), seed=310 + idx * 17)
        delay = 0.02 if lg["bolt"] else 0.40
        g = 0.72 if lg["t"] >= 37.5 else (0.56 if lg["bolt"] else 0.45)
        add_clip(track3, th, float(lg["t"]) + delay, gain=g, fade_in=0.005, fade_out=0.4,
                 pan=-0.22 if lg["t"] >= 37.5 else 0.18)

    # Brief horror silence dip right before 38.0s Sakuga Cobra reveal (37.72s -> 37.98s)
    d0 = int(round(37.72 * SR))
    d1 = int(round(37.98 * SR))
    track3[d0:d1] *= 0.05

    t3_path = AUDIO_OUT / "track3_horror_buildup.wav"
    save_wav_stereo_i16(t3_path, track3)
    print(f"Saved Track 3 (new 48s horror build-up & storm track) -> {t3_path}", flush=True)

    # -------------------------------------------------------------------------
    # MIX ALL 3 TRACKS INTO horror_master_48s.wav (Track 1 & Track 2 UNCHANGED!)
    # -------------------------------------------------------------------------
    delay_ms = int(round(T1_OFFSET * 1000))
    master_path = AUDIO_OUT / "horror_master_48s.wav"
    subprocess.check_call([
        "ffmpeg", "-y", "-v", "error",
        "-i", str(TRACK1_ORIG),
        "-i", str(TRACK2_ORIG),
        "-i", str(t3_path),
        "-filter_complex",
        (
            f"[0:a]adelay={delay_ms}|{delay_ms},apad=whole_dur={DUR},volume=1.18[t1];"
            f"[1:a]adelay={delay_ms}|{delay_ms},apad=whole_dur={DUR},volume=0.52[t2];"
            f"[2:a]volume=0.82[t3];"
            f"[t1][t2][t3]amix=inputs=3:duration=first:dropout_transition=2,alimiter=limit=0.95[aout]"
        ),
        "-map", "[aout]", "-t", str(DUR), "-ar", str(SR), "-ac", "2",
        str(master_path)
    ])
    print(f"Saved 3-Track Master -> {master_path} ({master_path.stat().st_size} bytes)", flush=True)


if __name__ == "__main__":
    main()
