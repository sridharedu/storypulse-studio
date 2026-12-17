"""
StoryPulse Studio — 115.0s Horror Mix Hierarchy Audio Builder (`pipeline/build_audio_timeline.py`)
Builds a 115.0s (2,760 frames @ 24fps) 48 kHz stereo master:
  - Track 1: Extracted Telugu-Tenglish speech islands placed at exact 12-Shot Director's Cut timestamps,
             recessed to -13..-11 dB with FFmpeg lowpass (f=2400 Hz) + dark forest reverb (1.4s tail).
  - Track 2: Dry stillness (0% rain 0:00..0:36.2) -> sudden violent downpour at 0:36.2 (-4 dB)
             -> easing to 50% drizzle (1:23..1:47) -> cut at 1:47.0.
  - Track 3: High-volume tactile Foley (-2..0 dB): dry leaves, 24.5s branch snap, 25.2s bird wings+screech,
             36.0s thunder, 44.8s puddle splash, 55.5s thunder, 75.0s thunder + 75.6s Cobra hiss, 105s strike,
             with echoing thunder tail across 107..111s.
  - Track 4: Continuous MAXIMUM horror score (-2..-1 dB, zero quiet gaps) cutting at 107.0s (1:47.0)
             to one lingering low cello/sub tail (107.0..115.0s). Minimal <= -1.5 dB voice ducking.
"""
from __future__ import annotations

import json
import math
import subprocess
import wave
from pathlib import Path
import numpy as np

STUDIO_ROOT = Path(__file__).resolve().parents[1]
SCENE_DIR = STUDIO_ROOT / "scenes" / "ep01_forbidden_jungle"
CUES_DIR = SCENE_DIR / "audio_cues"
GENERATED_DIR = STUDIO_ROOT / "generated"
STEMS_DIR = GENERATED_DIR / "stems"
LIB_AUDIO = Path(r"C:\Users\sridh\Documents\MY WORLD\Diorama-3D-Engine\library\audio")
RAW_SOUNDS = Path(r"C:\Users\sridh\Documents\MY WORLD\RAW-Sounds")

SR = 48000
FPS = 24


def probe_duration_sec(path: Path) -> float:
    cmd = [
        "ffprobe", "-v", "error", "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1", str(path),
    ]
    out = subprocess.check_output(cmd, text=True).strip()
    return float(out) if out else 0.0


def load_audio_stereo_f32(path: Path) -> np.ndarray:
    cmd = [
        "ffmpeg", "-v", "error", "-i", str(path),
        "-f", "f32le", "-acodec", "pcm_f32le", "-ac", "2", "-ar", str(SR), "-"
    ]
    raw = subprocess.check_output(cmd)
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).copy()


def try_load(rel_or_abs: str, search_roots: list[Path]) -> np.ndarray | None:
    p = Path(rel_or_abs)
    if p.is_absolute() and p.exists():
        return load_audio_stereo_f32(p)
    for root in search_roots:
        cand = root / rel_or_abs
        if cand.exists():
            return load_audio_stereo_f32(cand)
    print(f"WARNING: optional audio asset not found -> {rel_or_abs}")
    return None


def save_wav_stereo_i16(path: Path, data: np.ndarray, norm_peak: float = 0.92) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    peak = float(np.max(np.abs(data))) if data.size else 0.0
    safe = data * (norm_peak / peak) if peak > norm_peak else data
    pcm = (np.clip(safe, -0.98, 0.98) * 32767.0).astype(np.int16)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm.tobytes())


def tile_crossfade(sig: np.ndarray, total_samples: int, xfade_sec: float = 1.5) -> np.ndarray:
    if sig is None or len(sig) == 0:
        return np.zeros((total_samples, 2), dtype=np.float32)
    out = np.zeros((total_samples, 2), dtype=np.float32)
    xf = min(len(sig) // 3, int(xfade_sec * SR))
    step = max(1, len(sig) - xf)
    pos = 0
    while pos < total_samples:
        chunk = sig[: min(len(sig), total_samples - pos)].copy()
        if pos > 0 and xf > 1 and len(chunk) > xf:
            chunk[:xf] *= np.linspace(0.0, 1.0, xf, dtype=np.float32)[:, None]
        if pos + len(chunk) < total_samples and xf > 1 and len(chunk) > xf:
            chunk[-xf:] *= np.linspace(1.0, 0.0, xf, dtype=np.float32)[:, None]
        out[pos : pos + len(chunk)] += chunk
        pos += step
    return out


def add_clip(
    buf: np.ndarray,
    clip: np.ndarray | None,
    t_sec: float,
    gain: float = 1.0,
    fade_in: float = 0.02,
    fade_out: float = 0.05,
    max_dur: float | None = None,
    pan: float = 0.0,
) -> None:
    if clip is None or t_sec < 0 or t_sec * SR >= len(buf):
        return
    c = clip[: int(round(max_dur * SR))] if max_dur is not None else clip
    n = min(len(c), len(buf) - int(round(t_sec * SR)))
    if n <= 0:
        return
    c = c[:n].copy()
    fi = min(n // 2, max(0, int(round(fade_in * SR))))
    fo = min(n // 2, max(0, int(round(fade_out * SR))))
    if fi > 1:
        c[:fi] *= np.linspace(0.0, 1.0, fi, dtype=np.float32)[:, None]
    if fo > 1:
        c[-fo:] *= np.linspace(1.0, 0.0, fo, dtype=np.float32)[:, None]
    l_g = gain * math.sqrt(max(0.0, (1.0 - pan) * 0.5)) * math.sqrt(2.0)
    r_g = gain * math.sqrt(max(0.0, (1.0 + pan) * 0.5)) * math.sqrt(2.0)
    c[:, 0] *= l_g
    c[:, 1] *= r_g
    i0 = int(round(t_sec * SR))
    buf[i0 : i0 + n] += c


def synth_branch_crash(seed: int = 901) -> np.ndarray:
    rng = np.random.default_rng(seed)
    n = int(1.35 * SR)
    t = np.linspace(0.0, 1.35, n, dtype=np.float32)
    snap = rng.standard_normal(n).astype(np.float32) * (
        np.exp(-t * 36.0) * 0.92 + np.exp(-np.maximum(0.0, t - 0.10) * 15.0) * 0.52
    )
    body = np.sin(2.0 * math.pi * 120.0 * t) * np.exp(-t * 16.0) * 0.48
    sig = snap + body
    return np.stack([sig * 0.94, sig * 0.80], axis=1)


def synth_wing_burst(seed: int = 711) -> np.ndarray:
    """Explosive rapid wing-flaps for Shot 4 Night Bird emergence."""
    rng = np.random.default_rng(seed)
    dur = 1.9
    n = int(dur * SR)
    t = np.linspace(0.0, dur, n, dtype=np.float32)
    pulse = np.maximum(0.0, np.sin(2.0 * math.pi * 8.5 * t)) ** 2
    noise = rng.standard_normal(n).astype(np.float32)
    smooth = np.convolve(noise, np.ones(22, dtype=np.float32) / 22.0, mode="same") * 3.0
    env = np.exp(-t * 1.15) * (0.25 + 0.75 * pulse)
    sig = smooth * env * 0.85
    pan_l = np.linspace(0.95, 0.25, n, dtype=np.float32)
    pan_r = np.linspace(0.25, 0.95, n, dtype=np.float32)
    return np.stack([sig * pan_l, sig * pan_r], axis=1)


def synth_puddle_splash(seed: int = 515) -> np.ndarray:
    rng = np.random.default_rng(seed)
    n = int(0.85 * SR)
    t = np.linspace(0.0, 0.85, n, dtype=np.float32)
    spl = rng.standard_normal(n).astype(np.float32) * (np.exp(-t * 7.5) * 0.65 + np.exp(-t * 28.0) * 0.45)
    return np.stack([spl * 0.95, spl], axis=1)


def synth_thunder_boom(amp: float = 0.95, dur: float = 3.6, seed: int = 331) -> np.ndarray:
    rng = np.random.default_rng(seed)
    n = int(dur * SR)
    t = np.linspace(0.0, dur, n, dtype=np.float32)
    raw = rng.standard_normal(n).astype(np.float32)
    rumble = np.convolve(raw, np.ones(150, dtype=np.float32) / 150.0, mode="same") * 5.8
    crack = raw * np.exp(-t * 22.0) * 0.85
    sig = (rumble * np.exp(-t * 0.92) + crack) * amp
    return np.stack([sig, sig * 0.94], axis=1)


def synth_heavy_rain(dur: float, seed: int = 2026) -> np.ndarray:
    """Dense monsoon downpour noise + heavy droplet strikes."""
    rng = np.random.default_rng(seed)
    n = int(dur * SR)
    w_l = rng.standard_normal(n).astype(np.float32)
    w_r = rng.standard_normal(n).astype(np.float32)
    # Warm textured forest canopy downpour (slight low-pass smoothing + sparse leaf drops)
    k = np.ones(8, dtype=np.float32) / 8.0
    rain_l = np.convolve(w_l, k, mode="same") * 0.65 + w_l * 0.14
    rain_r = np.convolve(w_r, k, mode="same") * 0.65 + w_r * 0.14
    drops = (rng.random(n) > 0.9965).astype(np.float32) * rng.standard_normal(n).astype(np.float32) * 0.55
    return np.stack([rain_l + drops, rain_r + drops * 0.8], axis=1)


def synth_sub_heartbeat(dur: float = 25.0) -> np.ndarray:
    """Deep muffled < 80 Hz sub-bass lub-dub thump (ZERO sharp wooden-block clicks!)."""
    n = int(dur * SR)
    out = np.zeros(n, dtype=np.float32)
    beat_period = 0.92
    t_beat = 0.0
    while t_beat + 0.45 < dur:
        for delay, f_start, f_end, amp in ((0.0, 58.0, 34.0, 0.72), (0.24, 48.0, 30.0, 0.48)):
            i0 = int((t_beat + delay) * SR)
            m = int(0.18 * SR)
            if i0 + m < n:
                lt = np.linspace(0.0, 0.18, m, dtype=np.float32)
                freq = f_start + (f_end - f_start) * (lt / 0.18)
                phase = 2.0 * math.pi * np.cumsum(freq) / SR
                thump = np.sin(phase) * np.sin((lt / 0.18) * math.pi) * np.exp(-lt * 10.0) * amp
                out[i0 : i0 + m] += thump.astype(np.float32)
        t_beat += beat_period
    # Gentle low-pass smoothing (< 80 Hz warmth, zero clicks)
    kern = np.ones(420, dtype=np.float32) / 420.0
    smooth = np.convolve(out, kern, mode="same") * 1.45
    return np.stack([smooth, smooth], axis=1)


def synth_low_cello_tail(dur: float = 8.0) -> np.ndarray:
    """Single ominous low bowed cello note fading cleanly to silence during Shot 12 outro."""
    n = int(dur * SR)
    t = np.linspace(0.0, dur, n, dtype=np.float32)
    f0 = 55.0  # A1 deep cello note
    vib = 1.0 + 0.004 * np.sin(2.0 * math.pi * 4.2 * t)
    wave_sig = (
        0.55 * np.sin(2.0 * math.pi * f0 * vib * t)
        + 0.30 * np.sin(2.0 * math.pi * f0 * 2.0 * t)
        + 0.15 * np.sin(2.0 * math.pi * f0 * 3.0 * t)
    )
    env = np.minimum(1.0, t / 0.35) * np.exp(-t * 0.42) * np.maximum(0.0, 1.0 - (t / dur) ** 4)
    sig = (wave_sig * env * 0.65).astype(np.float32)
    return np.stack([sig, sig * 0.96], axis=1)


def build_dynamic_curve(duration_sec: float, total_samples: int, keyframes: list[tuple[float, float]]) -> np.ndarray:
    ts = np.linspace(0.0, duration_sec, total_samples, dtype=np.float32)
    kt = np.array([k[0] for k in keyframes], dtype=np.float32)
    kv = np.array([k[1] for k in keyframes], dtype=np.float32)
    return np.interp(ts, kt, kv).astype(np.float32)


def mask_windows_buf(src: np.ndarray, windows: list[list[float]]) -> np.ndarray:
    out = np.zeros_like(src)
    for w0, w1 in windows:
        i0 = max(0, int(round(w0 * SR)))
        i1 = min(len(src), int(round(w1 * SR)))
        if i1 > i0:
            out[i0:i1] = src[i0:i1]
    return out


def rms_envelope_24fps(sig: np.ndarray, total_frames: int) -> list[float]:
    spf = SR // FPS
    vals: list[float] = []
    for f in range(total_frames):
        chunk = sig[f * spf : (f + 1) * spf]
        vals.append(float(np.sqrt(np.mean(chunk * chunk))) if chunk.size else 0.0)
    mx = max(max(vals), 1e-6)
    return [round(min(1.0, v / mx), 4) for v in vals]


def main() -> None:
    script_path = SCENE_DIR / "audio_script.json"
    script = json.loads(script_path.read_text(encoding="utf-8"))

    duration_sec = float(script.get("durationSec", 115.0))
    total_samples = int(round(duration_sec * SR))
    total_frames = int(round(duration_sec * FPS))
    roots = [CUES_DIR, LIB_AUDIO, RAW_SOUNDS]

    # -------------------------------------------------------------------------
    # TRACK 1: Recessed Dull Voices (-13 dB .. -11 dB + dark forest reverb)
    # -------------------------------------------------------------------------
    primary = script.get("primaryStem", {})
    primary_file = CUES_DIR / primary.get("file", "primary_teaser_120s.wav")
    if not primary_file.exists():
        raise FileNotFoundError(f"Primary audio stem missing: {primary_file}")
    print(f"Probed primary stem: {primary_file.name} ({probe_duration_sec(primary_file):.2f}s -> {duration_sec:.1f}s)")
    stem = load_audio_stereo_f32(primary_file)

    raw_voice = np.zeros((total_samples, 2), dtype=np.float32)
    speech_windows: list[list[float]] = []
    for d in script.get("dialogue", []):
        s0 = int(round(float(d["srcStart"]) * SR))
        s1 = int(round(float(d["srcEnd"]) * SR))
        seg = stem[max(0, s0) : min(len(stem), s1)].copy()
        target_t = float(d["startSec"])
        max_len = float(d["endSec"]) - target_t
        add_clip(raw_voice, seg, target_t, gain=float(d.get("gain", 0.24)), fade_in=0.08, fade_out=0.14, max_dur=max_len)
        if d.get("duck", True):
            speech_windows.append([target_t, float(d["endSec"])])

    # Apply FFmpeg dark forest reverb (1.4s tail) + lowpass (f=2400 Hz) so voices feel dull & recessed
    tmp_vraw = SCENE_DIR / "_tmp_vraw.wav"
    tmp_vrev = SCENE_DIR / "_tmp_vrev.wav"
    save_wav_stereo_i16(tmp_vraw, raw_voice, norm_peak=0.95)
    subprocess.run([
        "ffmpeg", "-y", "-v", "error", "-i", str(tmp_vraw),
        "-af", "lowpass=f=2400,highpass=f=110,aecho=0.8:0.75:65|140|290|580|1100:0.42|0.28|0.18|0.10|0.05",
        "-ar", str(SR), "-ac", "2", str(tmp_vrev),
    ], check=True)
    track1 = load_audio_stereo_f32(tmp_vrev)[:total_samples]
    tmp_vraw.unlink(missing_ok=True)
    tmp_vrev.unlink(missing_ok=True)
    speech_sidechain = mask_windows_buf(track1, speech_windows)

    # -------------------------------------------------------------------------
    # TRACK 2: Dry Stillness (0% Rain 0..36.2s) -> Violent Storm Eruption at 36.2s
    # -------------------------------------------------------------------------
    t2_cfg = script.get("track2Bed", {})
    amb_night = try_load(t2_cfg.get("ambNight", "ambience_night/amb_jungle_late_night_deep_loop.wav"), roots)
    amb_haunted = try_load(t2_cfg.get("ambHaunted", "ambience_night/amb_haunted_night_master_bed.wav"), roots)

    track2 = np.zeros((total_samples, 2), dtype=np.float32)
    if amb_night is not None:
        track2 += tile_crossfade(amb_night, total_samples, 1.5) * 0.24
    if amb_haunted is not None:
        track2 += tile_crossfade(amb_haunted, total_samples, 1.5) * 0.22

    # 100% Dry stillness until 36.2s -> sudden storm downpour (-4 dB) -> 50% drizzle at 83s -> cut dead at 107s
    rain_wall = synth_heavy_rain(72.0, seed=2026)
    add_clip(track2, rain_wall, 36.20, gain=0.72, fade_in=0.25, fade_out=0.08, max_dur=70.8)
    rain_curve = build_dynamic_curve(
        duration_sec,
        total_samples,
        [
            (0.0, 0.30),    # subtle eerie stillness air
            (32.5, 0.22),
            (36.0, 0.12),   # 3s near-silence hold before lightning
            (36.2, 1.00),   # SUDDEN STORM ERUPTION
            (83.0, 1.00),
            (84.5, 0.52),   # ease to 50% drizzle for Wide Standoff
            (106.95, 0.58),
            (107.02, 0.0),  # HARD CUT at 1:47.0
            (115.0, 0.0),
        ],
    )
    track2 *= rain_curve[:, None]

    # -------------------------------------------------------------------------
    # TRACK 3: HIGH Volume Physical Foley (-2 dB .. 0 dB peaks)
    # -------------------------------------------------------------------------
    t3_cfg = script.get("track3Foley", {})
    wind_sfx = try_load(t3_cfg.get("windPass", "story_foley_sfx/sfx_night_wind_gust_pass.wav"), roots)
    leaves_sfx = try_load(t3_cfg.get("leavesWalk", "human_and_walk/walk_forest_leaves_crunch.wav"), roots)
    single_step = try_load(t3_cfg.get("singleStep", "human_and_walk/walk_forest_single_creak_step.wav"), roots)
    branch_sfx = try_load(t3_cfg.get("branchSnap", "story_foley_sfx/sfx_twig_bone_crack_snap.wav"), roots)
    crows_sfx = try_load(t3_cfg.get("crowsCaw", "story_foley_sfx/sfx_night_crows_caw.wav"), roots)
    heavy_sfx = try_load(t3_cfg.get("heavySteps", "human_and_walk/walk_heavy_wood_steps.wav"), roots)
    creep_sfx = try_load(t3_cfg.get("creepingSteps", "human_and_walk/walk_creeping_approaching.wav"), roots)
    breaths_sfx = try_load(t3_cfg.get("breathsLoop", "human_and_walk/human_breathing_close_nervous.wav"), roots)
    riser_sfx = try_load(t3_cfg.get("riserBuild", "story_foley_sfx/sfx_suspense_riser_build.wav"), roots)

    cobra_hiss_src = stem[int(70.0 * SR) : int(73.8 * SR)].copy()
    thunder_src = stem[int(103.8 * SR) : int(106.2 * SR)].copy()

    track3 = np.zeros((total_samples, 2), dtype=np.float32)
    add_clip(track3, wind_sfx, 0.5, gain=0.45, fade_in=0.4, fade_out=0.8, max_dur=5.5, pan=-0.2)

    # Act I: Crisp dry forest leaves crunching (0:08 .. 0:24.5)
    add_clip(track3, leaves_sfx, 8.0, gain=0.68, fade_in=0.15, fade_out=0.25, max_dur=9.5, pan=-0.10)
    add_clip(track3, single_step, 18.35, gain=0.82, fade_in=0.01, fade_out=0.15, pan=0.05)  # Raju landing crunch
    add_clip(track3, single_step, 19.55, gain=0.76, fade_in=0.01, fade_out=0.15, pan=-0.08) # Meena landing crunch
    add_clip(track3, leaves_sfx, 19.8, gain=0.65, fade_in=0.15, fade_out=0.15, max_dur=4.7, pan=0.04)

    # Shot 4: 0:24.5 Loud twig snap -> 0:25.2 explosive Night Bird wings + screech
    add_clip(track3, synth_branch_crash(901), 24.50, gain=0.95, fade_in=0.004, fade_out=0.15, pan=-0.20)
    add_clip(track3, branch_sfx, 24.48, gain=0.92, fade_in=0.004, fade_out=0.12, max_dur=1.4, pan=-0.20)
    add_clip(track3, synth_wing_burst(711), 25.18, gain=0.95, fade_in=0.01, fade_out=0.25)
    add_clip(track3, crows_sfx, 25.25, gain=0.82, fade_in=0.04, fade_out=0.65, max_dur=3.2, pan=0.15)

    # Shot 5: 3s stillness -> 35.8s Lightning #1 crack & thunderclap
    add_clip(track3, synth_thunder_boom(1.05, 4.2, seed=101), 35.80, gain=0.98, fade_in=0.005, fade_out=0.5, pan=0.0)

    # Shot 6: Wet panic mud steps + flooded puddle splash (0:44.8 & 0:45.1)
    add_clip(track3, creep_sfx, 41.0, gain=0.66, fade_in=0.1, fade_out=0.2, max_dur=3.2, pan=-0.05)
    add_clip(track3, synth_puddle_splash(515), 44.85, gain=0.96, fade_in=0.005, fade_out=0.15, pan=0.05)
    add_clip(track3, synth_puddle_splash(516), 45.20, gain=0.88, fade_in=0.005, fade_out=0.15, pan=-0.08)

    # Shot 7-8: Stalking Hound paws + growl + 55.5s Lightning #2 thunder
    add_clip(track3, heavy_sfx, 51.8, gain=0.72, fade_in=0.2, fade_out=0.4, max_dur=6.8, pan=0.45)
    add_clip(track3, synth_thunder_boom(0.95, 3.6, seed=202), 55.45, gain=0.92, fade_in=0.005, fade_out=0.4, pan=0.25)

    # Shot 9: 72.5s wet slither -> 75.0s Thunder #3 -> 75.6s Razor King Cobra hiss!
    add_clip(track3, creep_sfx, 72.3, gain=0.74, fade_in=0.1, fade_out=0.2, max_dur=2.8, pan=-0.45)
    add_clip(track3, synth_thunder_boom(1.08, 4.0, seed=303), 74.95, gain=1.02, fade_in=0.005, fade_out=0.4, pan=-0.20)
    add_clip(track3, cobra_hiss_src, 75.60, gain=1.08, fade_in=0.02, fade_out=0.25, max_dur=3.8, pan=-0.38)

    # Shot 10-11: Nervous breaths, Cobra rattle/hiss, risers -> 105.0s Cobra strike + 106.6s final boom + echo tail in Outro
    add_clip(track3, breaths_sfx, 84.0, gain=0.58, fade_in=0.4, fade_out=0.6, max_dur=12.0, pan=0.0)
    add_clip(track3, cobra_hiss_src, 88.0, gain=0.62, fade_in=0.15, fade_out=0.35, max_dur=3.2, pan=-0.40)
    add_clip(track3, riser_sfx, 97.5, gain=0.72, fade_in=1.2, fade_out=0.05, max_dur=9.2)
    add_clip(track3, cobra_hiss_src, 104.95, gain=1.05, fade_in=0.01, fade_out=0.12, max_dur=1.9, pan=-0.35)
    add_clip(track3, thunder_src, 106.45, gain=1.05, fade_in=0.005, fade_out=0.08, max_dur=1.8)
    add_clip(track3, synth_thunder_boom(1.05, 5.2, seed=404), 106.55, gain=1.00, fade_in=0.005, fade_out=1.8, max_dur=5.2)
    # Cut track3 at 107.0s EXCEPT the echoing thunder decay (soft 107..111.5s)
    track3_post = build_dynamic_curve(
        duration_sec,
        total_samples,
        [(0.0, 1.0), (106.98, 1.0), (107.08, 0.34), (111.5, 0.0), (115.0, 0.0)],
    )
    track3 *= track3_post[:, None]

    # -------------------------------------------------------------------------
    # TRACK 4: MAXIMUM Continuous Horror Score (-2 dB .. -1 dB, zero silent drops)
    # -------------------------------------------------------------------------
    t4_cfg = script.get("track4Score", {})
    old_score = try_load(t4_cfg.get("oldScore108", "track4_score_108s.wav"), roots)
    biz_baz = try_load(t4_cfg.get("bizBaz", "Biz_Baz_Studio_-_Apprehensive_at_Best_c9087d9d.mp3"), roots)
    myuu = try_load(t4_cfg.get("myuuTension", "Myuu - Tension Nonstop.mp3"), roots)
    dread_loop = try_load(t4_cfg.get("dreadLoop", "suspense_music/bgm_suspense_tension_dread_loop.wav"), roots)
    heartbeat = try_load(t4_cfg.get("heartbeat", "suspense_music/bgm_mystery_heartbeat_pulse_loop.wav"), roots)
    climax_str = try_load(t4_cfg.get("climaxStrings", "suspense_music/bgm_epic_climax_strings_cue.wav"), roots)

    track4 = np.zeros((total_samples, 2), dtype=np.float32)
    n_cut = int(107.02 * SR)
    if dread_loop is not None:
        track4[:n_cut] += tile_crossfade(dread_loop, n_cut, 1.2) * 0.72
    if old_score is not None:
        track4[: min(len(old_score), n_cut)] += old_score[: min(len(old_score), n_cut)] * 0.85
    if biz_baz is not None:
        add_clip(track4, biz_baz, 0.0, gain=0.72, fade_in=1.2, fade_out=3.0, max_dur=62.0)
    if myuu is not None:
        add_clip(track4, myuu, 42.0, gain=0.82, fade_in=3.0, fade_out=0.15, max_dur=65.0)
    # Beat/heartbeat replaced cleanly with soft < 80 Hz sub-bass thump (zero wooden-block clicks!)
    add_clip(track4, synth_sub_heartbeat(24.5), 82.5, gain=0.52, fade_in=1.2, fade_out=0.10, max_dur=24.5)
    if climax_str is not None:
        add_clip(track4, climax_str, 86.0, gain=0.78, fade_in=2.5, fade_out=0.10, max_dur=21.0)

    # Continuous FULL-VOLUME Horror Score envelope (0..107s high -> hard cut at 107.0s)
    score_curve = build_dynamic_curve(
        duration_sec,
        total_samples,
        [
            (0.0, 0.72),
            (3.0, 0.88),
            (25.2, 0.96),
            (36.0, 0.94),
            (55.5, 0.98),
            (75.0, 1.04),
            (98.0, 1.08),
            (106.95, 1.12),
            (107.03, 0.0),
            (115.0, 0.0),
        ],
    )
    track4 *= score_curve[:, None]

    # Single lingering low cello note across Outro 107.0s .. 115.0s
    add_clip(track4, synth_low_cello_tail(8.0), 107.0, gain=0.78, fade_in=0.2, fade_out=0.8, max_dur=8.0)

    # Save stems
    save_wav_stereo_i16(STEMS_DIR / "track1_voice_115s.wav", track1)
    save_wav_stereo_i16(STEMS_DIR / "track2_bed_115s.wav", track2)
    save_wav_stereo_i16(STEMS_DIR / "track3_foley_115s.wav", track3)
    save_wav_stereo_i16(STEMS_DIR / "track4_score_115s.wav", track4)

    # Normalize Track 4 & Track 3 presence loudly over Track 1 (Music MAX, Foley HIGH, Voices DULL/LOW)
    bg_mix = track2 * 0.72 + track3 * 0.96 + track4 * 0.94
    tmp_t1 = SCENE_DIR / "_tmp_t1.wav"
    tmp_bg = SCENE_DIR / "_tmp_bg.wav"
    tmp_sc = SCENE_DIR / "_tmp_sc.wav"
    master_wav = SCENE_DIR / "master_audio.wav"

    save_wav_stereo_i16(tmp_t1, track1, norm_peak=0.35)
    save_wav_stereo_i16(tmp_bg, bg_mix, norm_peak=0.92)
    save_wav_stereo_i16(tmp_sc, speech_sidechain, norm_peak=0.35)

    # Minimal ducking (<= -1.5 dB: ratio=1.5, threshold=0.05) so Horror Score NEVER drops under speech
    cmd = [
        "ffmpeg", "-y", "-v", "error",
        "-i", str(tmp_bg),
        "-i", str(tmp_sc),
        "-i", str(tmp_t1),
        "-filter_complex",
        "[0:a][1:a]sidechaincompress=threshold=0.05:ratio=1.5:attack=35:release=250:level_sc=1.0[ducked];"
        "[ducked][2:a]amix=inputs=2:duration=longest:normalize=0,"
        "alimiter=limit=0.92:attack=4:release=60:level=disabled[out]",
        "-map", "[out]", "-t", str(duration_sec), "-ar", str(SR), "-ac", "2", str(master_wav),
    ]
    subprocess.run(cmd, check=True)
    for p in (tmp_t1, tmp_bg, tmp_sc):
        p.unlink(missing_ok=True)

    # Extract 24fps RMS envelopes (2,760 frames)
    windows = script.get("envelopeWindows", {})
    hound_buf = mask_windows_buf(track1, windows.get("hound_voice", [[61.8, 67.8]]))
    cobra_buf = mask_windows_buf(track3, windows.get("cobra_hiss", [[75.2, 80.2], [104.8, 106.9]]))
    thunder_buf = mask_windows_buf(track3, windows.get("thunder_sfx", [[35.7, 38.6], [55.3, 57.9], [74.8, 77.8], [106.4, 107.6]]))

    master_sig = load_audio_stereo_f32(master_wav)[:total_samples]
    thunder_rms = rms_envelope_24fps(thunder_buf, total_frames)
    cobra_rms = rms_envelope_24fps(cobra_buf, total_frames)
    hound_rms = rms_envelope_24fps(hound_buf, total_frames)

    dialogue_cues = [
        {"speaker": d["speaker"], "start": d["startSec"], "end": d["endSec"]}
        for d in script.get("dialogue", [])
    ]

    envelope = {
        "fps": FPS,
        "durationSec": duration_sec,
        "totalFrames": total_frames,
        "dialogueCues": dialogue_cues,
        "total": rms_envelope_24fps(master_sig, total_frames),
        "voice": rms_envelope_24fps(track1, total_frames),
        "thunder": thunder_rms,
        "thunder_sfx": thunder_rms,
        "cobra": cobra_rms,
        "cobra_hiss": cobra_rms,
        "hound": hound_rms,
        "hound_voice": hound_rms,
    }
    env_text = json.dumps(envelope)
    (SCENE_DIR / "audio_envelope.json").write_text(env_text, encoding="utf-8")

    GENERATED_DIR.mkdir(parents=True, exist_ok=True)
    (GENERATED_DIR / "master_audio.wav").write_bytes(master_wav.read_bytes())
    (GENERATED_DIR / "audio_envelope.json").write_text(env_text, encoding="utf-8")
    print(f"4-TRACK AUDIO MASTER COMPLETE ({duration_sec}s / {total_frames}f) -> {master_wav}")


if __name__ == "__main__":
    main()
