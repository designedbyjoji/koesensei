"""
音高抽取（C 負責；A 的 real pipeline 也會用它分析原曲人聲）。

- 有安裝 librosa 時用 pYIN（較準、較慢）。
- 沒有時用下面的 numpy YIN 實作（夠用來開發與測試）。
"""
from __future__ import annotations

import io
import wave
from pathlib import Path
from typing import BinaryIO, Union

import numpy as np

from ..contracts import PitchCurve

FMIN = 65.0
FMAX = 1100.0
YIN_THRESHOLD = 0.15


def load_wav(source: Union[str, Path, bytes, BinaryIO]) -> tuple[np.ndarray, int]:
    """讀 PCM WAV，回傳 (float32 mono samples in [-1, 1], sample_rate)。多聲道會平均成 mono。"""
    if isinstance(source, (bytes, bytearray)):
        source = io.BytesIO(source)
    with wave.open(source if not isinstance(source, Path) else str(source), "rb") as wf:
        sr = wf.getframerate()
        channels = wf.getnchannels()
        width = wf.getsampwidth()
        raw = wf.readframes(wf.getnframes())
    if width == 2:
        data = np.frombuffer(raw, dtype="<i2").astype(np.float32) / 32768.0
    elif width == 4:
        data = np.frombuffer(raw, dtype="<i4").astype(np.float32) / 2147483648.0
    elif width == 1:
        data = (np.frombuffer(raw, dtype=np.uint8).astype(np.float32) - 128.0) / 128.0
    else:
        raise ValueError(f"unsupported WAV sample width: {width}")
    if channels > 1:
        data = data.reshape(-1, channels).mean(axis=1)
    return data, sr


def extract_pitch(samples: np.ndarray, sr: int, hop: float = 0.02) -> PitchCurve:
    """回傳等間距的音高曲線（time 從 0 開始，單位秒）。"""
    try:
        import librosa  # type: ignore

        return _pyin(librosa, samples, sr, hop)
    except ImportError:
        return yin(samples, sr, hop)


def _pyin(librosa, samples: np.ndarray, sr: int, hop: float) -> PitchCurve:
    hop_length = max(1, int(round(hop * sr)))
    f0, voiced, _ = librosa.pyin(
        samples.astype(np.float32), fmin=FMIN, fmax=FMAX, sr=sr, hop_length=hop_length, center=True
    )
    hz = [float(round(f, 2)) if v and np.isfinite(f) else None for f, v in zip(f0, voiced)]
    return PitchCurve(hop_seconds=hop_length / sr, start_time=0.0, hz=hz)


def yin(
    samples: np.ndarray,
    sr: int,
    hop: float = 0.02,
    fmin: float = FMIN,
    fmax: float = FMAX,
    threshold: float = YIN_THRESHOLD,
    silence_rms: float = 0.01,
) -> PitchCurve:
    """YIN（de Cheveigné & Kawahara 2002），frame 以 i*hop 為中心。"""
    samples = np.asarray(samples, dtype=np.float64)
    tau_min = max(2, int(sr / fmax))
    tau_max = int(sr / fmin)
    win = tau_max * 2  # 視窗要能容納最低頻率的兩個週期
    hop_n = max(1, int(round(hop * sr)))
    n_frames = int(np.ceil(len(samples) / hop_n)) if len(samples) else 0
    padded = np.concatenate([np.zeros(win // 2), samples, np.zeros(win + tau_max)])
    out: list[float | None] = []
    for i in range(n_frames):
        start = i * hop_n  # padded 的偏移讓 frame 以 i*hop 為中心
        frame = padded[start : start + win + tau_max]
        x = frame[:win]
        if np.sqrt(np.mean(x**2)) < silence_rms:
            out.append(None)
            continue
        # 差分函數 d(tau) = sum (x_j - x_{j+tau})^2，用累積和加速能量項
        energy = np.cumsum(frame**2)
        e0 = energy[win - 1]
        taus = np.arange(tau_max + 1)
        e_tau = energy[taus + win - 1] - np.concatenate([[0.0], energy[taus[1:] - 1]])
        corr = np.correlate(frame, x, mode="valid")[: tau_max + 1]
        d = e0 + e_tau - 2 * corr
        d[0] = 0.0
        cmnd = np.ones_like(d)
        running = np.cumsum(d[1:])
        cmnd[1:] = d[1:] * np.arange(1, len(d)) / np.where(running == 0, 1, running)
        tau = _first_dip(cmnd, tau_min, tau_max, threshold)
        if tau is None:
            out.append(None)
            continue
        # 拋物線內插求次樣本精度
        if 1 <= tau < tau_max:
            a, b, c = cmnd[tau - 1], cmnd[tau], cmnd[tau + 1]
            denom = a - 2 * b + c
            shift = 0.5 * (a - c) / denom if denom != 0 else 0.0
        else:
            shift = 0.0
        f = sr / (tau + shift)
        out.append(round(float(f), 2) if fmin <= f <= fmax else None)
    return PitchCurve(hop_seconds=hop_n / sr, start_time=0.0, hz=out)


def _first_dip(cmnd: np.ndarray, tau_min: int, tau_max: int, threshold: float) -> int | None:
    below = np.where(cmnd[tau_min : tau_max + 1] < threshold)[0]
    if len(below) == 0:
        return None
    tau = int(below[0]) + tau_min
    while tau + 1 <= tau_max and cmnd[tau + 1] < cmnd[tau]:
        tau += 1
    return tau
