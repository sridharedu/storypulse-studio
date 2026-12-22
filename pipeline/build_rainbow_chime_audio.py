"""
Generates a rich, storybook 50.0-second 48 kHz stereo procedural score
(`/out/rainbow_chime_50s.wav`) synced to the 5 Journey Act beats with tactile
cardstock foley:
  - Crisp paper-tap footsteps (band-shaped cardstock snap + soft stage resonance)
  - Soft cardstock jump whoosh on Beat 4 ballistic launch (33.4s) & cushioned landing thump
  - Playful bird-chirp harmonic glissando accents in Beats 2 & 5
  - Distinct character motifs (kalimba awakening, airy Bird flute trills, bouncy Dog marimba,
    Cobra tension pulse, soaring apex chord swell, and warm Tortoise major-9th resolve)
Pure Python stdlib (zero external packages).
"""
from __future__ import annotations

import math
import random
import struct
import wave
from pathlib import Path

SR = 48000
DUR = 50.0
N = int(SR * DUR)

NOTES = {
    "C3": 130.81, "D3": 146.83, "E3": 164.81, "F3": 174.61, "G3": 196.00, "A3": 220.00,
    "C4": 261.63, "D4": 293.66, "Eb4": 311.13, "E4": 329.63, "F4": 349.23, "G4": 392.00,
    "A4": 440.00, "Bb4": 466.16, "B4": 493.88,
    "C5": 523.25, "D5": 587.33, "E5": 659.25, "F5": 698.46, "G5": 783.99, "A5": 880.00, "B5": 987.77,
    "C6": 1046.50, "D6": 1174.66, "E6": 1318.51, "G6": 1567.98,
}

left = [0.0] * N
right = [0.0] * N
rng = random.Random(202604)


def add_chime(t0: float, freq: float, dur: float = 1.9, amp: float = 0.16, pan: float = 0.0, bright: float = 0.35) -> None:
    i0 = int(t0 * SR)
    i1 = min(N, i0 + int(dur * SR))
    if i0 >= N or i1 <= i0:
        return
    g_l = amp * math.sqrt(0.5 * (1.0 - pan))
    g_r = amp * math.sqrt(0.5 * (1.0 + pan))
    w1 = 2.0 * math.pi * freq / SR
    for i in range(i0, i1):
        lt = (i - i0) / SR
        env = (1.0 - math.exp(-lt * 95.0)) * math.exp(-lt * (2.5 / max(0.35, dur * 0.6)))
        sig = (
            math.sin(w1 * (i - i0))
            + bright * 0.32 * math.sin(2.0 * w1 * (i - i0)) * math.exp(-lt * 5.0)
            + bright * 0.14 * math.sin(3.01 * w1 * (i - i0)) * math.exp(-lt * 9.0)
        )
        v = sig * env
        left[i] += v * g_l
        right[i] += v * g_r


def add_flute_trill(t0: float, freq: float, dur: float = 0.65, amp: float = 0.085, pan: float = 0.3) -> None:
    i0 = int(t0 * SR)
    i1 = min(N, i0 + int(dur * SR))
    if i0 >= N or i1 <= i0:
        return
    g_l = amp * math.sqrt(0.5 * (1.0 - pan))
    g_r = amp * math.sqrt(0.5 * (1.0 + pan))
    phase = 0.0
    for i in range(i0, i1):
        lt = (i - i0) / SR
        u = lt / dur
        env = math.sin(u * math.pi) ** 1.4
        vib = 1.0 + 0.025 * math.sin(lt * 26.0 * math.pi)
        phase += 2.0 * math.pi * freq * vib / SR
        v = (math.sin(phase) + 0.18 * math.sin(2.0 * phase)) * env
        left[i] += v * g_l
        right[i] += v * g_r


def add_bird_chirp(t0: float, f_start: float = 1650.0, f_peak: float = 2680.0, dur: float = 0.16, amp: float = 0.075, pan: float = 0.35) -> None:
    """Bright two-note harmonic glissando bird chirp."""
    i0 = int(t0 * SR)
    i1 = min(N, i0 + int(dur * SR))
    if i0 >= N or i1 <= i0:
        return
    g_l = amp * math.sqrt(0.5 * (1.0 - pan))
    g_r = amp * math.sqrt(0.5 * (1.0 + pan))
    phase = 0.0
    for i in range(i0, i1):
        lt = (i - i0) / SR
        u = lt / dur
        env = (math.sin(u * math.pi) ** 1.1) * math.exp(-u * 1.4)
        freq = f_start + (f_peak - f_start) * math.sin(u * math.pi * 0.85)
        phase += 2.0 * math.pi * freq / SR
        v = (math.sin(phase) + 0.22 * math.sin(2.0 * phase)) * env
        left[i] += v * g_l
        right[i] += v * g_r


def add_marimba(t0: float, freq: float, dur: float = 0.42, amp: float = 0.12, pan: float = 0.0) -> None:
    i0 = int(t0 * SR)
    i1 = min(N, i0 + int(dur * SR))
    if i0 >= N or i1 <= i0:
        return
    g_l = amp * math.sqrt(0.5 * (1.0 - pan))
    g_r = amp * math.sqrt(0.5 * (1.0 + pan))
    w1 = 2.0 * math.pi * freq / SR
    for i in range(i0, i1):
        lt = (i - i0) / SR
        env = (1.0 - math.exp(-lt * 240.0)) * math.exp(-lt * 9.5)
        v = (math.sin(w1 * (i - i0)) + 0.25 * math.sin(4.0 * w1 * (i - i0)) * math.exp(-lt * 22.0)) * env
        left[i] += v * g_l
        right[i] += v * g_r


def add_paper_tap_footstep(t0: float, pitch: float = 138.0, amp: float = 0.062, pan: float = 0.0) -> None:
    """Tactile cardstock paper-tap footstep: soft thump + crisp short paper-fiber transient."""
    i0 = int(t0 * SR)
    i1 = min(N, i0 + int(0.095 * SR))
    if i0 >= N or i1 <= i0:
        return
    g_l = amp * math.sqrt(0.5 * (1.0 - pan))
    g_r = amp * math.sqrt(0.5 * (1.0 + pan))
    phase = 0.0
    lp = 0.0
    for i in range(i0, i1):
        lt = (i - i0) / SR
        freq = pitch * (1.0 + 0.52 * math.exp(-lt * 55.0))
        phase += 2.0 * math.pi * freq / SR
        body_env = (1.0 - math.exp(-lt * 380.0)) * math.exp(-lt * 38.0)
        # Short filtered paper-brush transient (12ms)
        noise = rng.uniform(-1.0, 1.0)
        lp = lp * 0.72 + noise * 0.28
        paper_snap = lp * math.exp(-lt * 135.0) * 0.65
        v = math.sin(phase) * body_env + paper_snap
        left[i] += v * g_l
        right[i] += v * g_r


def add_cardstock_whoosh(t0: float, dur: float = 0.42, amp: float = 0.085, pan: float = 0.0, rising: bool = True) -> None:
    """Soft air-through-cardstock whoosh synced to ballistic jump takeoff or wing swoop."""
    i0 = int(t0 * SR)
    i1 = min(N, i0 + int(dur * SR))
    if i0 >= N or i1 <= i0:
        return
    g_l = amp * math.sqrt(0.5 * (1.0 - pan))
    g_r = amp * math.sqrt(0.5 * (1.0 + pan))
    lp1 = 0.0
    lp2 = 0.0
    for i in range(i0, i1):
        lt = (i - i0) / SR
        u = lt / dur
        env = math.sin(u * math.pi) ** 1.35
        sweep = u if rising else (1.0 - u)
        alpha = 0.03 + 0.14 * sweep
        raw = rng.uniform(-1.0, 1.0)
        lp1 = lp1 + alpha * (raw - lp1)
        lp2 = lp2 + (alpha * 0.65) * (lp1 - lp2)
        band = lp1 - lp2
        v = band * env * 2.4
        left[i] += v * g_l
        right[i] += v * g_r


def add_pad(t0: float, t1: float, freqs: list[float], amp: float = 0.045) -> None:
    i0 = max(0, int(t0 * SR))
    i1 = min(N, int(t1 * SR))
    span = max(1, i1 - i0)
    for i in range(i0, i1):
        u = (i - i0) / span
        env = math.sin(u * math.pi) ** 1.15
        lt = (i - i0) / SR
        s_l = 0.0
        s_r = 0.0
        for k, f in enumerate(freqs):
            det = 1.0 + (k - 1) * 0.002
            s_l += math.sin(2.0 * math.pi * f * lt)
            s_r += math.sin(2.0 * math.pi * f * det * lt + 0.4)
        norm = env * amp / max(1, len(freqs))
        left[i] += s_l * norm
        right[i] += s_r * norm


def main() -> None:
    # Warm harmonic bed across all 5 beats
    add_pad(0.0, 10.5, [NOTES["C3"], NOTES["G3"], NOTES["E4"]], 0.068)
    add_pad(8.5, 20.5, [NOTES["F3"], NOTES["C4"], NOTES["A4"]], 0.070)
    add_pad(18.5, 31.0, [NOTES["G3"], NOTES["D4"], NOTES["B4"]], 0.072)
    add_pad(29.5, 34.0, [NOTES["A3"], NOTES["Eb4"], NOTES["G4"]], 0.064)
    add_pad(33.2, 41.2, [NOTES["F3"], NOTES["C4"], NOTES["A4"], NOTES["E5"]], 0.088)
    add_pad(39.5, 50.0, [NOTES["C3"], NOTES["G3"], NOTES["D4"], NOTES["E4"]], 0.076)

    # Beat 1 (0-9s): Awakening kalimba music-box shimmer
    b1_notes = ["C5", "E5", "G5", "D5", "E5", "G5", "C6", "A5", "G5", "E5"]
    for idx, n in enumerate(b1_notes):
        add_chime(0.6 + idx * 0.82, NOTES[n], dur=2.6, amp=0.14, pan=-0.3 + (idx % 3) * 0.3, bright=0.45)

    # Beat 2 (9-19s): The Bird — wing swoop, bright chirps, flute trills + crisp paper-tap walk footsteps
    add_cardstock_whoosh(9.15, dur=0.52, amp=0.065, pan=0.42, rising=False)
    b2_notes = ["F5", "A5", "C6", "E6", "C6", "A5", "G5", "A5", "C6", "D6", "C6", "A5", "G5", "F5", "G5", "A5"]
    for idx, n in enumerate(b2_notes):
        t = 9.2 + idx * 0.58
        add_chime(t, NOTES[n], dur=1.6, amp=0.12, pan=0.28 + 0.25 * math.sin(idx), bright=0.55)
        if idx in (1, 4, 8, 12):
            add_flute_trill(t + 0.08, NOTES[n], dur=0.55, amp=0.075, pan=0.35)
        if idx in (2, 6, 10, 14):
            add_bird_chirp(t + 0.04, 1780.0 + (idx % 3) * 140.0, 2720.0 + (idx % 2) * 260.0, dur=0.14, amp=0.068, pan=0.36)
            add_bird_chirp(t + 0.20, 2020.0, 2940.0, dur=0.12, amp=0.056, pan=0.38)
    for step in range(16):
        add_paper_tap_footstep(9.4 + step * 0.58, pitch=124.0 + (step % 2) * 16.0, amp=0.044, pan=-0.14)

    # Beat 3 (19-30s): Friendly Dog — bouncy pizzicato marimba trotting groove + brisk paper-tap footsteps
    b3_bass = ["G3", "D4", "G4", "B4", "G4", "D4"]
    b3_mel = ["B4", "D5", "E5", "G5", "E5", "D5", "C5", "D5", "E5", "G5", "A5", "G5", "E5", "D5", "B4", "G4"]
    for step in range(22):
        t = 19.2 + step * 0.48
        add_marimba(t, NOTES[b3_bass[step % len(b3_bass)]], dur=0.38, amp=0.125, pan=-0.36)
        if step % 2 == 0 or step in (7, 15, 19):
            add_chime(t + 0.02, NOTES[b3_mel[step % len(b3_mel)]], dur=1.25, amp=0.13, pan=0.18, bright=0.40)
        add_paper_tap_footstep(t, pitch=136.0 + (step % 2) * 20.0, amp=0.052, pan=-0.22 if step % 2 == 0 else 0.18)

    # Beat 4 (30-40s): Cobra marimba tension -> cardstock jump whoosh + apex sparkle -> cushioned landing tap
    cobra_seq = ["A3", "Bb4", "E4", "A3", "Eb4", "Bb4"]
    for idx, n in enumerate(cobra_seq):
        add_marimba(30.1 + idx * 0.54, NOTES[n], dur=0.48, amp=0.14, pan=0.44)
        add_chime(30.2 + idx * 0.54, NOTES["E5" if idx % 2 else "Bb4"], dur=1.3, amp=0.095, pan=0.42, bright=0.62)

    # Jump takeoff whoosh + soaring harp-chime arpeggio (33.4s - 36.2s)
    add_paper_tap_footstep(33.42, pitch=112.0, amp=0.072, pan=-0.05)  # coiled launch push-off
    add_cardstock_whoosh(33.50, dur=0.58, amp=0.105, pan=0.0, rising=True)  # cardstock air whoosh!
    leap_arp = ["C5", "E5", "G5", "B5", "C6", "E6", "G6"]
    for idx, n in enumerate(leap_arp):
        add_chime(33.58 + idx * 0.20, NOTES[n], dur=2.3, amp=0.155, pan=-0.32 + idx * 0.11, bright=0.68)
    add_cardstock_whoosh(35.35, dur=0.44, amp=0.072, pan=0.04, rising=False)  # descent air brush
    add_paper_tap_footstep(35.88, pitch=86.0, amp=0.095, pan=0.02)  # cushioned landing absorb!
    for n, p in [("C4", -0.3), ("G4", 0.0), ("E5", 0.3)]:
        add_chime(35.92, NOTES[n], dur=2.5, amp=0.135, pan=p, bright=0.30)
    for idx, n in enumerate(["G5", "E5", "D5", "C5", "E5", "G5"]):
        add_chime(36.7 + idx * 0.52, NOTES[n], dur=1.8, amp=0.115, pan=0.1 * (idx - 2.5), bright=0.40)
        add_paper_tap_footstep(36.75 + idx * 0.54, pitch=122.0 + (idx % 2) * 14.0, amp=0.040, pan=-0.08)

    # Beat 5 (40-50s): Peaceful Tortoise finale — returning Bird chirps, warm lullaby & glowing major-9th resolve
    add_cardstock_whoosh(41.6, dur=0.48, amp=0.055, pan=0.32, rising=False)
    add_bird_chirp(42.3, 1820.0, 2650.0, dur=0.15, amp=0.062, pan=0.22)
    add_bird_chirp(42.5, 2060.0, 2880.0, dur=0.13, amp=0.052, pan=0.20)
    add_bird_chirp(45.4, 1740.0, 2540.0, dur=0.16, amp=0.055, pan=0.18)

    b5_notes = ["C5", "D5", "E5", "G5", "E5", "D5", "C5", "G4", "C5"]
    for idx, n in enumerate(b5_notes):
        add_chime(40.4 + idx * 0.88, NOTES[n], dur=3.1, amp=0.125, pan=0.22 * math.sin(idx * 0.9), bright=0.32)
    for n, p in [("C3", 0.0), ("G3", -0.25), ("E4", 0.25), ("D5", -0.15), ("G5", 0.2)]:
        add_chime(46.8, NOTES[n], dur=3.2, amp=0.125, pan=p, bright=0.28)

    out_dir = Path(__file__).resolve().parents[1] / "out"
    out_dir.mkdir(parents=True, exist_ok=True)
    out_wav = out_dir / "rainbow_chime_50s.wav"

    frames = bytearray()
    fade_in = int(0.8 * SR)
    fade_out = int(2.0 * SR)
    for i in range(N):
        g = 1.0
        if i < fade_in:
            g = i / fade_in
        elif i > N - fade_out:
            g = (N - i) / fade_out
        lv = max(-0.92, min(0.92, math.tanh(left[i] * 1.15) * g))
        rv = max(-0.92, min(0.92, math.tanh(right[i] * 1.15) * g))
        frames.extend(struct.pack("<hh", int(lv * 32767), int(rv * 32767)))

    with wave.open(str(out_wav), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(bytes(frames))

    print(f"GENERATED_CHIME_WAV -> {out_wav} ({out_wav.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
