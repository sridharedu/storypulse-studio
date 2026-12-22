import tempfile
import unittest
from pathlib import Path

from compile_scene_audio import rms_envelope, synthesize, write_wav


class SceneAudioTests(unittest.TestCase):
    def test_synthesis_and_envelope_are_deterministic(self):
        scene = {"rng_seed": 12, "audio_master": {
            "sample_rate_hz": 8000, "ambience_tags": ["air"],
            "score_energy_curve": {"points": [[0, 0.3], [1, 0.5]]},
        }}
        timeline = {"duration_sec": 1.0, "events": [
            {"t": 0.2, "type": "CONTACT_IMPACT", "intensity": 0.5, "pan": -0.4, "pitch_hz": 160},
            {"t": 0.4, "type": "SIGNAL_ENVELOPE", "intensity": 0.4, "pan": 0.3, "pitch_hz": 523},
        ]}
        left, right = synthesize(scene, timeline)
        self.assertEqual((left, right), synthesize(scene, timeline))
        with tempfile.TemporaryDirectory() as tmp:
            wav = Path(tmp) / "test.wav"
            write_wav(wav, 8000, left, right)
            rms = rms_envelope(wav, 24)
            self.assertEqual(len(rms), 24)
            self.assertTrue(all(0 <= value <= 1 for value in rms))
            self.assertGreater(max(rms), 0)
