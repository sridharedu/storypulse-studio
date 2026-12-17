"""
build_horror_108s_audio.py
Builds the 108.0-second (>= 100s) 4-Track 48 kHz Stereo Audio Master for the
eeZstories LIMBO Horror Jungle Teaser, strictly locked in frame-accurate sync
to the user's ~90s Telugu voice performance:
  `C:\\Users\\sridh\\Downloads\\Generated Audio December 16, 2026 - 9_43PM.wav`

4-Track Mix Architecture:
  - Track 1 (Voice & Vocal Acting): 8 non-destructive slices cut cleanly at dead
      room-tone valleys (excluding ONLY the truncated "Am-" at 89.50s), plus
      subtle -12st dark sub-harmonic chest resonance on the Guardian Hound's
      growl & dialogue (`S4`, 62.55s -> 79.35s). Exports 24fps `voiceEnvelope`.
  - Track 2 (Atmospheric Jungle & Haunted Drone Bed): Late-night jungle insects/
      crickets + haunted low drone + cold rain evolving across 4 weather intensity
      tiers (dry mist -> drizzle -> steady rain -> heavy tempest).
  - Track 3 (Synced Narrative Foley & Climax Sound Design): Boot mud steps, puddle
      splashes, 23.65s branch snap & mud crash, startled crow caws, 30.5s leaf
      crunch, 45.2s thorny bush rustle, 60.8s heavy hound steps, 89.1s flashlight
      smack, 90.6s serpentine crawl & stereo Cobra hood hisses, 7 lightning
      thunderclaps, pounding climax heartbeat, pre-Sakuga dropout (95.7s),
      3-eye void tinnitus blackout (104.58s), dual-lunge strobe strike (105.45s),
      and razor-sharp 105.95s hard cut to reverb tail.
  - Track 4 (Cinematic Horror Score): Sidechain-ducked under every spoken island
      (`Biz Baz Studio - Apprehensive at Best` crossfading into `Myuu - Tension
      Nonstop` + `bgm_epic_climax_strings_cue` + `sfx_suspense_riser_build`).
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

TIMELINE_PATH = AUDIO_OUT / "horror_108s_timeline.json"
TIMELINE = json.loads(TIMELINE_PATH.read_text(encoding="utf-8"))
DUR = float(TIMELINE["duration"])
FPS = int(TIMELINE.get("fps", 24))
SR = 48000
N_SAMPLES = int(round(DUR * SR))

VOICE_WAV = Path(TIMELINE["voiceSource"])
LIB_AUDIO = Path(r"C:\Users\sridh\Documents\MY WORLD\Diorama-3D-Engine\library\audio")
RAW_SOUNDS = Path(r"C:\Users\sridh\Documents\MY WORLD\RAW-Sounds")


def load_audio_stereo_f32(path: Path) -> np.ndarray:
    cmd = [
        "ffmpeg", "-v", "error", "-i", str(path),
        "-f", "f32le", "-acodec", "pcm_f32le", "-ac", "2", "-ar", str(SR), "-"
    ]
    raw = subprocess.check_output(cmd)
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).copy()


def save_wav_stereo_i16(path: Path, data: np.ndarray) -> None:
    peak = float(np.max(np.abs(data))) if data.size else 0.0
    safe = data * (0.90 / peak) if peak > 0.90 else data
    pcm = (np.clip(safe, -0.98, 0.98) * 32767.0).astype(np.int16)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm.tobytes())


def lowpass_box(sig: np.ndarray, taps: int) -> np.ndarray:
    if taps <= 1 or sig.shape[0] == 0:
        return sig
    k = np.ones(taps, dtype=np.float32) / float(taps)
    out = np.empty_like(sig)
    for ch in range(sig.shape[1]):
        out[:, ch] = np.convolve(sig[:, ch], k, mode="same")
    return out


def add_clip(buf: np.ndarray, clip: np.ndarray, t_sec: float, gain: float = 1.0,
             fade_in: float = 0.02, fade_out: float = 0.04, max_dur: float | None = None,
             pan: float = 0.0) -> None:
    if max_dur is not None:
        clip = clip[: max(0, int(round(max_dur * SR)))]
    c = clip.copy()
    n = c.shape[0]
    if n == 0:
        return
    fi = min(n, max(0, int(round(fade_in * SR))))
    fo = min(n, max(0, int(round(fade_out * SR))))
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
    if start < 0:
        c = c[-start:]
        start = 0
    end = min(buf.shape[0], start + c.shape[0])
    if end > start:
        buf[start:end] += c[: end - start]


def add_loop(buf: np.ndarray, clip: np.ndarray, t_start: float, t_end: float, gain: float = 0.25,
             fade_in: float = 1.2, fade_out: float = 1.2) -> None:
    total = int(round((t_end - t_start) * SR))
    if total <= 0 or clip.shape[0] == 0:
        return
    reps = (total // clip.shape[0]) + 2
    tiled = np.tile(clip, (reps, 1))[:total]
    add_clip(buf, tiled, t_start, gain=gain, fade_in=fade_in, fade_out=fade_out)


def pitch_shift_octave_down(mono: np.ndarray) -> np.ndarray:
    """Fast 2x decimated + stretched -12st sub-harmonic chest layer (same length)."""
    half = mono[::2]
    t_old = np.linspace(0.0, 1.0, len(half), dtype=np.float32)
    t_new = np.linspace(0.0, 1.0, len(mono), dtype=np.float32)
    sub = np.interp(t_new, t_old, half).astype(np.float32)
    st = np.stack([sub, sub], axis=1)
    # Warm sub-bass smoothness (~700 Hz rolloff)
    return lowpass_box(st, 68)


def synth_rain_bed(dur: float, start_sec: float) -> np.ndarray:
    rng = np.random.default_rng(108201)
    n = int(round(dur * SR))
    t_rel = np.linspace(0.0, dur, n, dtype=np.float32)
    t_abs = start_sec + t_rel

    # Smooth 4-stage rain escalation:
    # 19s drizzle -> 42s steady rain -> 62s heavy wind-lashed -> 92s tempest
    env = np.clip((t_abs - 18.5) / 14.0, 0.0, 0.34)
    env = np.where(t_abs > 42.0, np.clip(env + (t_abs - 42.0) / 22.0 * 0.36, 0.0, 0.72), env)
    env = np.where(t_abs > 66.0, np.clip(env + (t_abs - 66.0) / 18.0 * 0.40, 0.0, 1.12), env)

    out = np.zeros((n, 2), dtype=np.float32)
    for ch in range(2):
        white = rng.standard_normal(n).astype(np.float32)
        wash = (
            np.convolve(white, np.ones(11, dtype=np.float32) / 11.0, mode="same") * 0.58
            + np.convolve(white, np.ones(31, dtype=np.float32) / 31.0, mode="same") * 0.42
        )
        drops = (rng.random(n) > 0.9968).astype(np.float32) * rng.uniform(0.3, 1.0, n).astype(np.float32)
        drops = np.convolve(drops, np.exp(-np.linspace(0, 6, 48)).astype(np.float32), mode="same")
        out[:, ch] = (wash * 0.54 + drops * 0.24) * env

    fi = min(n, int(1.8 * SR))
    fo = min(n, int(0.8 * SR))
    out[:fi] *= np.linspace(0.0, 1.0, fi, dtype=np.float32)[:, None]
    out[-fo:] *= np.linspace(1.0, 0.0, fo, dtype=np.float32)[:, None]
    return out


def synth_thunderclap(intensity: float = 1.0, crack: bool = True, seed: int = 101) -> np.ndarray:
    rng = np.random.default_rng(seed)
    dur = 4.6 if intensity > 0.75 else 3.4
    n = int(round(dur * SR))
    t = np.linspace(0.0, dur, n, dtype=np.float32)
    out = np.zeros((n, 2), dtype=np.float32)
    for ch in range(2):
        noise = rng.standard_normal(n).astype(np.float32)
        rumble = np.convolve(noise, np.ones(180, dtype=np.float32) / 180.0, mode="same") * 8.5
        swell = np.exp(-t * (0.62 if intensity > 0.75 else 0.92)) * (
            0.75 + 0.35 * np.sin(t * 4.2 + ch * 0.7) + 0.25 * np.sin(t * 9.5)
        )
        sig = rumble * swell * (0.85 * intensity)
        if crack:
            sharp = np.convolve(noise, np.ones(9, dtype=np.float32) / 9.0, mode="same") * 2.2
            crack_env = np.exp(-t * 14.0) + 0.45 * np.exp(-np.abs(t - 0.14) * 28.0)
            sig += sharp * crack_env * (0.78 * intensity)
            sub = np.sin(2 * math.pi * (48.0 * np.exp(-t * 1.4) + 24.0) * t) * np.exp(-t * 3.8)
            sig += sub * (0.50 * intensity)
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


def synth_cobra_hiss(dur: float = 1.4, intensity: float = 0.8, seed: int = 811) -> np.ndarray:
    rng = np.random.default_rng(seed)
    n = int(round(dur * SR))
    t = np.linspace(0.0, dur, n, dtype=np.float32)
    out = np.zeros((n, 2), dtype=np.float32)
    # High-pass spectral hiss (~3.5k-8k sibilant air jet) + sharp onset burst
    for ch in range(2):
        noise = rng.standard_normal(n).astype(np.float32)
        smooth_lo = np.convolve(noise, np.ones(11, dtype=np.float32) / 11.0, mode="same")
        hi = noise - smooth_lo
        bright = hi - np.convolve(hi, np.ones(5, dtype=np.float32) / 5.0, mode="same") * 0.35
        env = np.exp(-t * 2.1) * (1.0 - np.exp(-t * 55.0))
        mod = 0.78 + 0.22 * np.sin(2 * math.pi * 16.0 * t + ch * 0.6)
        rattle = np.sin(2 * math.pi * 92.0 * t) * np.exp(-t * 3.8) * 0.14
        out[:, ch] = (bright * env * mod * 0.85 + rattle) * intensity
    return out


def synth_puddle_splash(seed: int = 515) -> np.ndarray:
    rng = np.random.default_rng(seed)
    dur = 0.42
    n = int(round(dur * SR))
    t = np.linspace(0.0, dur, n, dtype=np.float32)
    noise = rng.standard_normal(n).astype(np.float32)
    band = np.convolve(noise, np.ones(13, dtype=np.float32) / 13.0, mode="same")
    splash = band * np.exp(-t * 14.0) * (1.0 - np.exp(-t * 95.0))
    thump = np.sin(2 * math.pi * 115.0 * np.exp(-t * 6.0) * t) * np.exp(-t * 24.0) * 0.42
    sig = splash * 0.62 + thump
    return np.stack([sig, sig], axis=1)


def synth_flashlight_tap(seed: int = 619) -> np.ndarray:
    rng = np.random.default_rng(seed)
    dur = 0.38
    n = int(round(dur * SR))
    t = np.linspace(0.0, dur, n, dtype=np.float32)
    # Double plastic/metal casing smack + electrical switch click
    p1 = np.exp(-np.abs(t - 0.04) * 140.0)
    p2 = np.exp(-np.abs(t - 0.19) * 160.0) * 0.85
    body = (np.sin(2 * math.pi * 340.0 * t) * 0.45 + np.sin(2 * math.pi * 880.0 * t) * 0.35) * (p1 + p2)
    noise = rng.standard_normal(n).astype(np.float32) * (p1 + p2) * 0.40
    sig = body + noise
    return np.stack([sig, sig], axis=1)


def synth_drip_echo(seed: int = 901) -> np.ndarray:
    dur = 0.85
    n = int(round(dur * SR))
    t = np.linspace(0.0, dur, n, dtype=np.float32)
    f = 1350.0 + 950.0 * np.exp(-t * 48.0)
    drop = np.sin(2 * math.pi * f * t) * np.exp(-t * 18.0) * 0.30
    delay = int(0.18 * SR)
    echo = np.zeros_like(drop)
    echo[delay:] = drop[:-delay] * 0.35
    sig = drop + echo
    return np.stack([sig * 0.9, sig * 1.1], axis=1)


def synth_heartbeat_thud(seed: int = 999) -> np.ndarray:
    dur = 0.82
    n = int(round(dur * SR))
    t = np.linspace(0.0, dur, n, dtype=np.float32)
    t2 = np.maximum(0.0, t - 0.24)
    lub = np.sin(2 * math.pi * 54.0 * np.exp(-t * 4.5) * t) * np.exp(-t * 11.0)
    dub = np.sin(2 * math.pi * 48.0 * np.exp(-t2 * 4.8) * t2) * np.exp(-t2 * 12.0) * (t >= 0.24) * 0.78
    sig = (lub + dub) * 0.82
    return np.stack([sig, sig], axis=1)


def main() -> None:
    if not VOICE_WAV.exists():
        raise FileNotFoundError(f"Missing voice WAV: {VOICE_WAV}")

    raw_voice = load_audio_stereo_f32(VOICE_WAV)

    # -------------------------------------------------------------------------
    # TRACK 1: Synced Dialogue + Hound Sub-Harmonic Acting + 24fps Envelope
    # -------------------------------------------------------------------------
    track1 = np.zeros((N_SAMPLES, 2), dtype=np.float32)
    hound_track = np.zeros((N_SAMPLES, 2), dtype=np.float32)

    for sl in TIMELINE["slices"]:
        i0 = max(0, int(round(float(sl["src_start"]) * SR)))
        i1 = min(raw_voice.shape[0], int(round(float(sl["src_end"]) * SR)))
        seg = raw_voice[i0:i1].copy()
        pan = -0.06 if sl["speaker"] == "meena" else (0.06 if sl["speaker"] == "raju" else 0.38)
        gain = 1.18 if sl["speaker"] != "kids" else 0.92
        add_clip(track1, seg, float(sl["dest_start"]), gain=gain, fade_in=0.025, fade_out=0.040, pan=pan)

        if sl.get("sub_growl"):
            # Subtle dark -12st demon resonance locked onto Guardian Hound
            sub = pitch_shift_octave_down(seg[:, 0])
            add_clip(hound_track, sub, float(sl["dest_start"]), gain=0.28, fade_in=0.04, fade_out=0.08, pan=0.38)
            add_clip(hound_track, seg, float(sl["dest_start"]) + 0.032, gain=0.14, fade_in=0.04, fade_out=0.08, pan=0.45)

    track1_full = track1 + hound_track

    # Compute normalized 24fps speech RMS envelope (2592 values) for Renderer acting sync!
    total_frames = int(round(DUR * FPS))
    spf = SR // FPS
    env_vals = []
    peak_rms = 0.001
    raw_rms_list = []
    for f in range(total_frames):
        a = f * spf
        b = min(N_SAMPLES, a + spf)
        chunk = track1[a:b]
        r = float(np.sqrt(np.mean(chunk ** 2))) if chunk.shape[0] else 0.0
        raw_rms_list.append(r)
        if r > peak_rms:
            peak_rms = r
    for r in raw_rms_list:
        env_vals.append(round(min(1.0, r / max(0.06, peak_rms * 0.72)), 3))

    # Build smooth sidechain speech ducking curve (1.0 when silent -> 0.35 during dialogue)
    duck_curve = np.ones(N_SAMPLES, dtype=np.float32)
    abs_t1 = np.abs(track1[:, 0]) + np.abs(track1[:, 1])
    speech_energy = np.convolve(abs_t1, np.ones(int(0.28 * SR), dtype=np.float32) / (0.28 * SR), mode="same")
    speech_mask = np.clip((speech_energy - 0.012) / 0.035, 0.0, 1.0)
    duck_curve = 1.0 - speech_mask * 0.58

    # -------------------------------------------------------------------------
    # TRACK 2: Atmosphere, Haunted Drone & 4-Stage Rain Bed
    # -------------------------------------------------------------------------
    track2 = np.zeros((N_SAMPLES, 2), dtype=np.float32)

    def try_load(p: Path) -> np.ndarray | None:
        return load_audio_stereo_f32(p) if p.exists() else None

    amb_jungle = try_load(LIB_AUDIO / "ambience_night/amb_jungle_late_night_deep_loop.wav")
    amb_haunt = try_load(LIB_AUDIO / "ambience_night/amb_haunted_night_master_bed.wav")
    amb_drone = try_load(LIB_AUDIO / "ambience_night/amb_night_dark_drone_loop.wav")

    if amb_jungle is not None:
        add_loop(track2, amb_jungle, 0.0, 104.60, gain=0.28, fade_in=1.0, fade_out=0.25)
    if amb_haunt is not None:
        add_loop(track2, amb_haunt, 2.0, 104.60, gain=0.22, fade_in=2.2, fade_out=0.25)
    if amb_drone is not None:
        add_loop(track2, amb_drone, 24.0, 104.60, gain=0.18, fade_in=2.5, fade_out=0.20)

    # 4-stage rain starting subtly at 18.5s -> surging through Sakuga & standoff
    rain = synth_rain_bed(104.60 - 18.50, 18.50)
    add_clip(track2, rain, 18.50, gain=0.34, fade_in=0.2, fade_out=0.2)

    # -------------------------------------------------------------------------
    # TRACK 3: Synced Narrative Foley, Lighting Claps & Climax Shock Design
    # -------------------------------------------------------------------------
    track3 = np.zeros((N_SAMPLES, 2), dtype=np.float32)

    walk_leaves = try_load(LIB_AUDIO / "human_and_walk/walk_forest_leaves_crunch.wav")
    walk_creak = try_load(LIB_AUDIO / "human_and_walk/walk_creeping_approaching.wav")
    walk_heavy = try_load(LIB_AUDIO / "human_and_walk/walk_heavy_wood_steps.wav")
    wind_sfx = try_load(LIB_AUDIO / "story_foley_sfx/sfx_night_wind_gust_pass.wav")
    crows_sfx = try_load(LIB_AUDIO / "story_foley_sfx/sfx_night_crows_caw.wav")
    crack_sfx = try_load(LIB_AUDIO / "story_foley_sfx/sfx_twig_bone_crack_snap.wav")
    gasp_sfx = try_load(LIB_AUDIO / "human_and_walk/human_breathing_single_gasp.wav")
    riser_sfx = try_load(LIB_AUDIO / "story_foley_sfx/sfx_suspense_riser_build.wav")

    # Cold open atmospheric drips & wind
    for dt in (1.4, 3.8, 6.2):
        add_clip(track3, synth_drip_echo(), dt, gain=0.36, pan=-0.25 if dt < 4 else 0.20)
    if wind_sfx is not None:
        add_clip(track3, wind_sfx, 1.8, gain=0.36, fade_in=0.5, fade_out=0.8, max_dur=4.5, pan=-0.25)
        add_clip(track3, wind_sfx, 29.0, gain=0.34, fade_in=0.4, fade_out=0.8, max_dur=4.5, pan=0.15)
        add_clip(track3, wind_sfx, 86.0, gain=0.40, fade_in=0.4, fade_out=0.8, max_dur=5.0, pan=-0.20)

    # Act 0 walking & puddle splash
    if walk_leaves is not None:
        add_clip(track3, walk_leaves, 4.1, gain=0.34, fade_in=0.2, fade_out=0.3, max_dur=3.6, pan=-0.12)
        add_clip(track3, walk_leaves, 27.9, gain=0.36, fade_in=0.15, fade_out=0.25, max_dur=5.4, pan=0.05)
    add_clip(track3, synth_puddle_splash(515), 7.85, gain=0.52, pan=-0.05)
    add_clip(track3, synth_puddle_splash(516), 8.65, gain=0.46, pan=0.05)

    # 23.65s: SHARP BANYAN BRANCH CRACK + CRASH + STARTLED CROWS + GASP!
    add_clip(track3, synth_branch_crash(), 23.65, gain=0.78, fade_in=0.005, fade_out=0.20, pan=-0.30)
    if crack_sfx is not None:
        add_clip(track3, crack_sfx, 23.63, gain=0.78, fade_in=0.005, fade_out=0.10, max_dur=1.2, pan=-0.30)
    if gasp_sfx is not None:
        add_clip(track3, gasp_sfx, 23.85, gain=0.42, fade_in=0.02, fade_out=0.15, max_dur=0.8, pan=-0.10)
    if crows_sfx is not None:
        add_clip(track3, crows_sfx, 24.55, gain=0.42, fade_in=0.12, fade_out=0.70, max_dur=3.2, pan=0.30)

    # 45.20s: Violent thorny right-thicket rustle before Crimson Eyes ignite
    if walk_leaves is not None:
        add_clip(track3, walk_leaves, 45.15, gain=0.48, fade_in=0.08, fade_out=0.35, max_dur=1.8, pan=0.55)

    # 60.8s -> 65.2s & 73.2s -> 75.5s: Heavy Guardian Hound approaching thuds
    if walk_heavy is not None:
        add_clip(track3, walk_heavy, 60.80, gain=0.48, fade_in=0.15, fade_out=0.35, max_dur=3.4, pan=0.45)
        add_clip(track3, walk_heavy, 73.20, gain=0.42, fade_in=0.10, fade_out=0.25, max_dur=2.1, pan=0.35)

    # 79.6s -> 89.2s: Cautious backward retreating steps + 89.1s flashlight casing smack!
    if walk_creak is not None:
        add_clip(track3, walk_creak, 79.80, gain=0.32, fade_in=0.20, fade_out=0.35, max_dur=8.6, pan=-0.10)
    add_clip(track3, synth_flashlight_tap(), 89.05, gain=0.74, fade_in=0.005, fade_out=0.05, pan=0.05)

    # 90.6s -> 105.9s: Serpentine slither rustle + King Cobra menacing hisses + Sakuga & Dual-Lunge strikes!
    if walk_leaves is not None:
        add_clip(track3, walk_leaves, 90.70, gain=0.34, fade_in=0.30, fade_out=0.40, max_dur=4.2, pan=-0.52)
    add_clip(track3, synth_cobra_hiss(1.25, 0.58, 811), 94.45, gain=0.58, pan=-0.45)
    add_clip(track3, synth_cobra_hiss(1.50, 0.95, 812), 96.20, gain=0.68, pan=-0.45)
    add_clip(track3, synth_cobra_hiss(1.10, 0.45, 813), 100.8, gain=0.46, pan=-0.45)
    add_clip(track3, synth_cobra_hiss(1.25, 1.05, 814), 105.44, gain=0.72, pan=-0.35)

    # Pre-Sakuga and Pre-Blackout Suspense Risers
    if riser_sfx is not None:
        add_clip(track3, riser_sfx, 86.2, gain=0.28, fade_in=1.5, fade_out=0.08, max_dur=9.45)
        add_clip(track3, riser_sfx, 98.0, gain=0.32, fade_in=1.5, fade_out=0.08, max_dur=6.55)

    # Synced Thunderclaps for every lightning event
    for idx, lg in enumerate(TIMELINE["events"]["lightnings"]):
        t_lg = float(lg["t"])
        th = synth_thunderclap(intensity=float(lg["intensity"]), crack=bool(lg["bolt"]), seed=310 + idx * 17)
        delay = 0.01 if lg["bolt"] else 0.35
        g = 0.62 if t_lg >= 96.0 else (0.54 if lg["bolt"] else 0.44)
        pan = -0.35 if t_lg == 96.20 else (0.0 if t_lg >= 105.0 else 0.18)
        # Trim pre-climax thunder cleanly right before 105.95s hard cut if it's the final 105.45s bolt
        max_d = 1.65 if t_lg >= 105.0 else None
        add_clip(track3, th, t_lg + delay, gain=g, fade_in=0.004, fade_out=0.28, max_dur=max_d, pan=pan)

    # Pounding heartbeats in Act III eyes, Act IV retreat & 104.58s Void Blackout!
    for ht in (46.8, 48.0, 49.3, 87.2, 88.2, 89.2, 99.8, 100.8, 101.8, 102.7, 103.6):
        add_clip(track3, synth_heartbeat_thud(), ht, gain=0.34, fade_in=0.005, fade_out=0.08)

    # Apply pre-Sakuga 0.50s silence vacuum (95.70s -> 96.18s)
    d0 = int(round(95.70 * SR))
    d1 = int(round(96.18 * SR))
    track2[d0:d1] *= 0.04
    track3[d0:d1] *= 0.04

    # 3-BEAT CLIMAX SURGICAL SILENCE & SHOCK DESIGN (104.58s -> 108.00s):
    # Beat 1 (104.58s -> 105.44s): Everything cuts to pitch black except intense rapid heartbeats + faint 4.8k tinnitus hum!
    b0 = int(round(104.58 * SR))
    b1 = int(round(105.44 * SR))
    track2[b0:] = 0.0
    track3[b0:b1] *= 0.02
    add_clip(track3, synth_heartbeat_thud(), 104.60, gain=0.88, fade_in=0.005, fade_out=0.05)
    add_clip(track3, synth_heartbeat_thud(), 105.05, gain=0.96, fade_in=0.005, fade_out=0.05)

    # Subtle ominous sub-tone during the 0.86s blackout
    t_void = np.linspace(0.0, 0.86, b1 - b0, dtype=np.float32)
    tinnitus = np.sin(2 * math.pi * 110.0 * t_void) * 0.06 * np.clip(t_void / 0.25, 0, 1)
    track3[b0:b1, 0] += tinnitus
    track3[b0:b1, 1] += tinnitus

    # Beat 3 (105.95s -> 108.00s): Razor-sharp hard cut right before impact -> pure tiny hollow sub tail fade
    c0 = int(round(105.95 * SR))
    c_fade = int(round(0.100 * SR))
    track1_full[c0:] = 0.0
    track3[c0 : c0 + c_fade] *= np.linspace(1.0, 0.02, c_fade, dtype=np.float32)[:, None]
    tail_len = N_SAMPLES - (c0 + c_fade)
    if tail_len > 0:
        # Leave an ultra-subtle cold air decay after hard cut so YouTube encoder holds exact 108.00s cleanly
        t_tail = np.linspace(0.0, tail_len / SR, tail_len, dtype=np.float32)
        cold_tail = lowpass_box(track3[c0 : c0 + c_fade].mean(axis=0, keepdims=True).repeat(tail_len, axis=0), 120)
        cold_tail *= np.exp(-t_tail * 4.2)[:, None] * 0.06
        track3[c0 + c_fade :] = cold_tail

    # -------------------------------------------------------------------------
    # TRACK 4: Speech-Ducked Cinematic Horror Score
    # -------------------------------------------------------------------------
    track4 = np.zeros((N_SAMPLES, 2), dtype=np.float32)
    bgm_apprehensive = try_load(RAW_SOUNDS / "Biz Baz Studio - Apprehensive at Best.mp3")
    bgm_tension = try_load(RAW_SOUNDS / "Myuu - Tension Nonstop.mp3")
    bgm_climax = try_load(LIB_AUDIO / "suspense_music/bgm_epic_climax_strings_cue.wav")

    if bgm_apprehensive is not None:
        add_clip(track4, bgm_apprehensive, 2.5, gain=0.34, fade_in=3.5, fade_out=4.5, max_dur=62.0)
    if bgm_tension is not None:
        add_clip(track4, bgm_tension, 58.0, gain=0.36, fade_in=4.5, fade_out=0.08, max_dur=104.58 - 58.0)
    if bgm_climax is not None:
        add_clip(track4, bgm_climax, 84.0, gain=0.38, fade_in=3.0, fade_out=0.06, max_dur=104.58 - 84.0)

    # Zero score strictly during pre-Sakuga dropout (95.70..96.18) and 104.58+ blackout/hard cut!
    track4[d0:d1] *= 0.02
    track4[b0:] = 0.0
    # Duck music cleanly whenever characters speak so Telugu dialogue cuts crystal clear
    track4 *= duck_curve[:, None]

    # Save stems & write voiceEnvelope back into timeline JSON
    t1_path = AUDIO_OUT / "track1_voice_108s.wav"
    t2_path = AUDIO_OUT / "track2_bed_108s.wav"
    t3_path = AUDIO_OUT / "track3_foley_108s.wav"
    t4_path = AUDIO_OUT / "track4_score_108s.wav"
    master_path = AUDIO_OUT / "horror_master_108s.wav"

    save_wav_stereo_i16(t1_path, track1_full)
    save_wav_stereo_i16(t2_path, track2)
    save_wav_stereo_i16(t3_path, track3)
    save_wav_stereo_i16(t4_path, track4)

    # Final studio mix with gentle transparent limiting (preserves dynamic contrast + clear dialogue)
    subprocess.check_call([
        "ffmpeg", "-y", "-v", "error",
        "-i", str(t1_path),
        "-i", str(t2_path),
        "-i", str(t3_path),
        "-i", str(t4_path),
        "-filter_complex",
        (
            "[0:a]volume=0.92[a1];"
            "[1:a]volume=0.64[a2];"
            "[2:a]volume=0.66[a3];"
            "[3:a]volume=0.56[a4];"
            "[a1][a2][a3][a4]amix=inputs=4:duration=first:normalize=0,"
            "aresample=192000,alimiter=limit=0.84:attack=4:release=60:level=disabled,aresample=48000[aout]"
        ),
        "-map", "[aout]", "-t", f"{DUR:.3f}", "-ar", str(SR), "-ac", "2",
        str(master_path)
    ])

    # Persist 24fps voiceEnvelope & per-character speaking masks into timeline JSON
    TIMELINE["voiceEnvelope"] = env_vals
    TIMELINE_PATH.write_text(json.dumps(TIMELINE, indent=2, ensure_ascii=False), encoding="utf-8")

    print(f"Saved 108s Master WAV -> {master_path} ({master_path.stat().st_size} bytes)")
    print(f"Exported {len(env_vals)} frames of voiceEnvelope into {TIMELINE_PATH.name}")


if __name__ == "__main__":
    main()
