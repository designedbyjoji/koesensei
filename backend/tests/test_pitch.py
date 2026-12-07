import numpy as np
import pytest

from backend.coach.pitch import extract_pitch, load_wav, yin
from backend.tests.conftest import to_wav_bytes


@pytest.mark.parametrize("sr", [16000, 44100])
def test_yin_sine_220(sr):
    t = np.arange(int(sr * 1.0)) / sr
    x = 0.5 * np.sin(2 * np.pi * 220 * t)
    curve = yin(x, sr)
    voiced = np.array([h for h in curve.hz[5:-5] if h is not None])
    assert len(voiced) > 0.9 * (len(curve.hz) - 10)
    cents = 1200 * np.log2(np.median(voiced) / 220)
    assert abs(cents) < 10


def test_yin_silence_is_null():
    curve = yin(np.zeros(16000), 16000)
    assert all(h is None for h in curve.hz)


def test_wav_roundtrip():
    sr = 16000
    x = 0.3 * np.sin(2 * np.pi * 330 * np.arange(sr) / sr)
    samples, rate = load_wav(to_wav_bytes(x, sr))
    assert rate == sr and abs(len(samples) - sr) <= 1
    curve = extract_pitch(samples, rate)
    assert curve.hop_seconds == pytest.approx(0.02)
