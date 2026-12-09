"""
預先產生各個 key 的伴奏與人聲（A 負責）。

- 用 librosa.effects.pitch_shift 升降調（音高改變、速度不變），保留原本的取樣率與聲道數。
- key 0 直接轉存原檔，不做處理。
- 輸出 out_dir/k{k}/{instrumental,vocals}.wav（16-bit PCM），長度與原曲完全相同（逐 sample 補齊或截掉）。
- 網址用 /api/songs/{song_id}/audio/{stem}?key={k}，由 router.get_audio 從 data 資料夾提供。

注意：一首 4 分鐘的立體聲歌，9 個 key × 2 軌約 600～750 MB。之後如果太占空間，可以改存 MP3／OGG。
"""
from __future__ import annotations

import os
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Callable, Optional

import numpy as np

from ..contracts import KeyedStems

STEMS = ("instrumental", "vocals")


def load_audio(path: Path) -> tuple[np.ndarray, int]:
    """讀音檔，回傳 (samples, sr)。samples 形狀是 (channels, n)，float32。"""
    import soundfile as sf

    data, sr = sf.read(str(path), dtype="float32", always_2d=True)  # (n, channels)
    return np.ascontiguousarray(data.T), sr


def save_audio(path: Path, samples: np.ndarray, sr: int) -> None:
    import soundfile as sf

    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp.wav")
    sf.write(str(tmp), np.clip(samples, -1.0, 1.0).T, sr, subtype="PCM_16")
    tmp.replace(path)


def shift_audio(samples: np.ndarray, sr: int, semitones: int) -> np.ndarray:
    """升降 semitones 個半音，輸出長度與輸入完全一致。samples：(channels, n)。"""
    if semitones == 0:
        return samples
    import librosa

    shifted = librosa.effects.pitch_shift(samples, sr=sr, n_steps=semitones, res_type="soxr_hq")
    return librosa.util.fix_length(shifted, size=samples.shape[-1], axis=-1).astype(np.float32)


def stem_url(song_id: str, stem: str, key: int) -> str:
    return f"/api/songs/{song_id}/audio/{stem}?key={key}"


def transpose_stems(
    song_id: str,
    vocals: Path,
    instrumental: Path,
    keys: list[int],
    out_dir: Path,
    progress: Optional[Callable[[float], None]] = None,
    check: Optional[Callable[[], None]] = None,
) -> list[KeyedStems]:
    """
    產生每個 key 的兩軌音檔，回傳依 key 排序的 KeyedStems。
    progress(0～1) 回報進度；check() 讓呼叫端在每一軌之間檢查是否要取消（丟例外就會中止）。
    """
    progress = progress or (lambda p: None)
    check = check or (lambda: None)
    sources = {"instrumental": load_audio(instrumental), "vocals": load_audio(vocals)}

    jobs = [(k, stem) for k in keys for stem in STEMS]
    done = 0

    def work(job: tuple[int, str]) -> None:
        k, stem = job
        check()
        samples, sr = sources[stem]
        save_audio(out_dir / f"k{k}" / f"{stem}.wav", shift_audio(samples, sr, k), sr)

    # numpy／soxr 運算大多會釋放 GIL，用幾個 thread 平行處理就能明顯變快
    workers = max(1, min(4, (os.cpu_count() or 2) // 2))
    with ThreadPoolExecutor(max_workers=workers) as pool:
        for _ in pool.map(work, jobs):
            done += 1
            progress(done / len(jobs))

    return [
        KeyedStems(
            key_shift=k,
            instrumental=stem_url(song_id, "instrumental", k),
            vocals=stem_url(song_id, "vocals", k),
        )
        for k in sorted(keys)
    ]
