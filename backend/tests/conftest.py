from __future__ import annotations

import io
import wave
from typing import Callable, Optional

import numpy as np
import pytest

from backend import storage
from backend.contracts import SingingSession, SongData


@pytest.fixture(autouse=True)
def _env(tmp_path, monkeypatch):
    monkeypatch.setenv("KOE_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("KOE_MOCK_STEP_SECONDS", "0.05")
    monkeypatch.setenv("KOE_PIPELINE", "mock")
    monkeypatch.setenv("KOE_LLM", "off")


@pytest.fixture
def song() -> SongData:
    return SongData.model_validate(storage.read_mock("song.demo.json"))


@pytest.fixture
def session() -> SingingSession:
    return SingingSession.model_validate(storage.read_mock("session.demo.json"))


def synth_singing(
    song: SongData,
    key_shift: int,
    latency: float,
    sr: int = 16000,
    detune: Optional[Callable[[float], float]] = None,
) -> np.ndarray:
    """依參考音高曲線合成「唱歌」：轉 key_shift 半音、整體延遲 latency 秒，detune(songTime) 回傳音分偏移。"""
    ref = song.reference_pitch
    n = int((song.duration + latency) * sr)
    out = np.zeros(n)
    phase = 0.0
    ratio = 2 ** (key_shift / 12)
    for i in range(n):
        t_song = i / sr - latency
        frame = int(round((t_song - ref.start_time) / ref.hop_seconds))
        hz = ref.hz[frame] if 0 <= frame < len(ref.hz) else None
        if hz is None:
            continue
        f = hz * ratio * (2 ** ((detune(t_song) if detune else 0.0) / 1200))
        phase += 2 * np.pi * f / sr
        out[i] = 0.3 * (np.sin(phase) + 0.4 * np.sin(2 * phase) + 0.2 * np.sin(3 * phase))
    return out


def to_wav_bytes(samples: np.ndarray, sr: int = 16000) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes((np.clip(samples, -1, 1) * 32767).astype("<i2").tobytes())
    return buf.getvalue()
