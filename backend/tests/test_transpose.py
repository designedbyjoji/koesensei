"""transpose.py 測試：長度不變、音高確實移動、檔案與網址正確。需要 librosa（requirements-ml.txt），沒裝就跳過。"""
from __future__ import annotations

import numpy as np
import pytest

pytest.importorskip("librosa")
pytest.importorskip("soundfile")

from backend.songs.transpose import load_audio, save_audio, shift_audio, transpose_stems  # noqa: E402

SR = 22_050


def _sine(hz: float, seconds: float = 1.0, channels: int = 1) -> np.ndarray:
    t = np.arange(int(SR * seconds)) / SR
    tone = (0.5 * np.sin(2 * np.pi * hz * t)).astype(np.float32)
    return np.tile(tone, (channels, 1))


def _peak_hz(samples: np.ndarray) -> float:
    mono = samples.mean(axis=0)
    spectrum = np.abs(np.fft.rfft(mono * np.hanning(len(mono))))
    return float(np.fft.rfftfreq(len(mono), 1 / SR)[np.argmax(spectrum)])


@pytest.mark.parametrize("semitones", [-4, -1, 2, 4])
def test_shift_audio_keeps_length_and_moves_pitch(semitones):
    src = _sine(440.0, seconds=1.37, channels=2)  # 故意用不整齊的長度
    out = shift_audio(src, SR, semitones)
    assert out.shape == src.shape
    expected = 440.0 * 2 ** (semitones / 12)
    assert _peak_hz(out) == pytest.approx(expected, rel=0.02)


def test_shift_audio_zero_is_unchanged():
    src = _sine(330.0)
    assert shift_audio(src, SR, 0) is src


def test_transpose_stems_writes_every_key_with_original_length(tmp_path):
    vocals, inst = tmp_path / "vocals.wav", tmp_path / "no_vocals.wav"
    save_audio(vocals, _sine(220.0, 0.8, channels=2), SR)
    save_audio(inst, _sine(110.0, 0.8, channels=2), SR)
    seen: list[float] = []

    stems = transpose_stems("abc", vocals, inst, [1, -1, 0], tmp_path / "stems", progress=seen.append)

    assert [s.key_shift for s in stems] == [-1, 0, 1]
    assert stems[0].vocals == "/api/songs/abc/audio/vocals?key=-1"
    assert stems[2].instrumental == "/api/songs/abc/audio/instrumental?key=1"
    assert seen[-1] == 1.0 and len(seen) == 6
    n = load_audio(vocals)[0].shape[-1]
    for k in (-1, 0, 1):
        for stem in ("vocals", "instrumental"):
            samples, sr = load_audio(tmp_path / "stems" / f"k{k}" / f"{stem}.wav")
            assert sr == SR and samples.shape == (2, n)


def test_transpose_stems_can_be_cancelled(tmp_path):
    vocals = tmp_path / "vocals.wav"
    save_audio(vocals, _sine(220.0, 0.3), SR)

    class Stop(Exception):
        pass

    def check():
        raise Stop()

    with pytest.raises(Stop):
        transpose_stems("abc", vocals, vocals, [0, 1], tmp_path / "stems", check=check)
