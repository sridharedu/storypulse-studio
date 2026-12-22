"""
Generates a rich, storybook 50.0-second 48 kHz stereo procedural score
(`/out/rainbow_chime_50s.wav`) synced to the 5 Journey Act beats with distinct
character motifs (kalimba awakening, airy Bird flute trills, bouncy Dog pizzicato,
mysterious Cobra marimba pulse, soaring apex chord swell, soft wooden footstep
& landing foley, and warm Tortoise major-9th resolve).
Pure Python stdlib (zero external packages).
"""
from __future__ import annotations

import math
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


def add_soft_foley_tap(t0: float, pitch: float = 125.0, amp: float = 0.055, pan: float = 0.0) -> None:
    """Delicate wooden paper-stage footstep / landing cushion thump."""
    i0 = int(t0 * SR)
    i1 = min(N, i0 + int(0.11 * SR))
    if i0 >= N or i1 <= i0:
        return
    g_l = amp * math.sqrt(0.5 * (1.0 - pan))
    g_r = amp * math.sqrt(0.5 * (1.0 + pan))
    phase = 0.0
    for i in range(i0, i1):
        lt = (i - i0) / SR
        freq = pitch * (1.0 + 0.45 * math.exp(-lt * 45.0))
        phase += 2.0 * math.pi * freq / SR
        env = (1.0 - math.exp(-lt * 320.0)) * math.exp(-lt * 34.0)
        v = math.sin(phase) * env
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

    # Beat 2 (9-19s): The Bird — playful flute trills + fluttering chimes + soft walk taps
    b2_notes = ["F5", "A5", "C6", "E6", "C6", "A5", "G5", "A5", "C6", "D6", "C6", "A5", "G5", "F5", "G5", "A5"]
    for idx, n in enumerate(b2_notes):
        t = 9.2 + idx * 0.58
        add_chime(t, NOTES[n], dur=1.6, amp=0.12, pan=0.28 + 0.25 * math.sin(idx), bright=0.55)
        if idx in (1, 4, 8, 12):
            add_flute_trill(t + 0.08, NOTES[n], dur=0.55, amp=0.075, pan=0.35)
    for step in range(16):
        add_soft_foley_tap(9.4 + step * 0.60, pitch=118.0 + (step % 2) * 14.0, amp=0.032, pan=-0.12)

    # Beat 3 (19-30s): Friendly Dog — bouncy pizzicato marimba trotting groove
    b3_bass = ["G3", "D4", "G4", "B4", "G4", "D4"]
    b3_mel = ["B4", "D5", "E5", "G5", "E5", "D5", "C5", "D5", "E5", "G5", "A5", "G5", "E5", "D5", "B4", "G4"]
    for step in range(22):
        t = 19.2 + step * 0.48
        add_marimba(t, NOTES[b3_bass[step % len(b3_bass)]], dur=0.38, amp=0.125, pan=-0.36)
        if step % 2 == 0 or step in (7, 15, 19):
            add_chime(t + 0.02, NOTES[b3_mel[step % len(b3_mel)]], dur=1.25, amp=0.13, pan=0.18, bright=0.40)
        add_soft_foley_tap(t, pitch=132.0 + (step % 2) * 18.0, amp=0.038, pan=-0.18 if step % 2 == 0 else 0.14)

    # Beat 4 (30-40s): Cobra marimba tension -> soaring apex chord swell -> cushioned landing thump
    cobra_seq = ["A3", "Bb4", "E4", "A3", "Eb4", "Bb4"]
    for idx, n in enumerate(cobra_seq):
        add_marimba(30.1 + idx * 0.54, NOTES[n], dur=0.48, amp=0.14, pan=0.44)
        add_chime(30.2 + idx * 0.54, NOTES["E5" if idx % 2 else "Bb4"], dur=1.3, amp=0.095, pan=0.42, bright=0.62)

    # Jump launch whoosh-arp & apex sparkle (33.4s - 36.2s)
    leap_arp = ["C5", "E5", "G5", "B5", "C6", "E6", "G6"]
    for idx, n in enumerate(leap_arp):
        add_chime(33.55 + idx * 0.21, NOTES[n], dur=2.3, amp=0.155, pan=-0.35 + idx * 0.12, bright=0.68)
    add_soft_foley_tap(33.42, pitch=105.0, amp=0.068, pan=0.0)  # launch spring
    add_soft_foley_tap(35.88, pitch=88.0, amp=0.088, pan=0.0)   # cushioned landing!
    for n, p in [("C4", -0.3), ("G4", 0.0), ("E5", 0.3)]:
        add_chime(35.92, NOTES[n], dur=2.5, amp=0.135, pan=p, bright=0.30)
    for idx, n in enumerate(["G5", "E5", "D5", "C5", "E5", "G5"]):
        add_chime(36.7 + idx * 0.52, NOTES[n], dur=1.8, amp=0.115, pan=0.1 * (idx - 2.5), bright=0.40)

    # Beat 5 (40-50s): Peaceful Tortoise finale — warm lullaby & glowing major-9th ending chord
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
