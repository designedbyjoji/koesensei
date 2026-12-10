"""
原曲解構流程（A 負責）：separate → pitch → align → segment（＋產生各 key 的音檔）。

KOE_PIPELINE=mock（預設）：每步驟睡 KOE_MOCK_STEP_SECONDS，結果是 demo 歌換上新的 id 與標題。
KOE_PIPELINE=real：分離（Demucs）、音高（pYIN）、歌詞對齊（align.py）、各 key 轉調（transpose.py），
                   需要 pip install -r backend/requirements-ml.txt。
"""
from __future__ import annotations

import os
import subprocess
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Optional

from .. import config, storage
from ..contracts import KeyedStems, LyricLine, PitchCurve, SongData
from . import store
from .segment import segment

ReportFn = Callable[[str, str, float], None]  # (step, state, progress)


class Cancelled(Exception):
    pass


@dataclass
class PipelineContext:
    song_id: str
    upload_path: Path
    title: str
    lyrics: Optional[str]
    report: ReportFn
    is_cancelled: Callable[[], bool]

    def check(self) -> None:
        if self.is_cancelled():
            raise Cancelled()

    def sleep(self, seconds: float) -> None:
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            self.check()
            time.sleep(min(0.05, max(0.0, end - time.monotonic())))


def run(ctx: PipelineContext) -> SongData:
    if config.pipeline_mode() == "real":
        return _run_real(ctx)
    return _run_mock(ctx)


# ---------------------------------------------------------------- mock
def _run_mock(ctx: PipelineContext) -> SongData:
    step = config.mock_step_seconds()
    for name in ("separate", "pitch"):
        ctx.report(name, "running", 0.0)
        ctx.sleep(step)
        ctx.report(name, "done", 1.0)

    ctx.report("align", "running", 0.0)
    for i in range(1, 6):
        ctx.sleep(step / 5)
        ctx.report("align", "running" if i < 5 else "done", i / 5)

    ctx.report("segment", "running", 0.0)
    ctx.sleep(step)
    demo = store.demo_song()
    result = segment(demo.lines, demo.duration)
    lines = [l.model_copy(update={"section_id": sid}) for l, sid in zip(demo.lines, result.line_sections)]
    song = demo.model_copy(
        update={
            "id": ctx.song_id,
            "title": ctx.title,
            "artist": None,
            "created_at": store.now_iso(),
            "lines": lines,
            "sections": result.sections,
        }
    )
    ctx.report("segment", "done", 1.0)
    return song


# ---------------------------------------------------------------- real
def _ensure_ffmpeg_on_path() -> None:
    """venv 裡的 ffmpeg（backend/.venv/bin/ffmpeg）在直接執行 .venv/bin/python 時不在 PATH 上，補上去。"""
    bin_dir = str(Path(sys.executable).parent)
    if bin_dir not in os.environ.get("PATH", "").split(os.pathsep):
        os.environ["PATH"] = bin_dir + os.pathsep + os.environ.get("PATH", "")


def _run_real(ctx: PipelineContext) -> SongData:
    _ensure_ffmpeg_on_path()
    work = storage.song_dir(ctx.song_id)

    ctx.report("separate", "running", 0.0)
    vocals, instrumental = separate(ctx.upload_path, work / "separated")
    ctx.report("separate", "done", 1.0)
    ctx.check()

    ctx.report("pitch", "running", 0.0)
    from ..coach.pitch import extract_pitch, load_wav

    samples, sr = load_wav(vocals)
    reference = extract_pitch(samples, sr)
    duration = len(samples) / sr
    ctx.report("pitch", "done", 1.0)
    ctx.check()

    ctx.report("align", "running", 0.0)
    lines = align_lyrics(vocals, ctx.lyrics, reference, lambda p: ctx.report("align", "running", p))
    ctx.report("align", "done", 1.0)
    ctx.check()

    ctx.report("segment", "running", 0.0)
    result = segment(lines, duration)
    lines = [l.model_copy(update={"section_id": sid}) for l, sid in zip(sorted(lines, key=lambda l: l.start), result.line_sections)]
    keys = list(range(-4, 5))
    ctx.report("segment", "running", 0.1)
    stems = transpose_stems(
        ctx.song_id,
        vocals,
        instrumental,
        keys,
        work / "stems",
        progress=lambda p: ctx.report("segment", "running", 0.1 + 0.85 * p),
        check=ctx.check,
    )
    voiced = [h for h in reference.hz if h]
    song = SongData(
        id=ctx.song_id,
        title=ctx.title,
        artist=None,
        duration=duration,
        created_at=store.now_iso(),
        available_keys=keys,
        stems=stems,
        reference_pitch=reference,
        lines=lines,
        sections=result.sections,
        vocal_range={"low_hz": min(voiced), "high_hz": max(voiced)},
    )
    ctx.report("segment", "done", 1.0)
    return song


def separate(upload: Path, out_dir: Path) -> tuple[Path, Path]:
    """用 Demucs 分離人聲與伴奏，回傳 (vocals.wav, no_vocals.wav)。沒有 GPU 時一首 4 分鐘的歌可能要好幾分鐘。"""
    out_dir.mkdir(parents=True, exist_ok=True)
    proc = subprocess.run(
        [sys.executable, "-m", "demucs", "--two-stems", "vocals", "-o", str(out_dir), str(upload)],
        capture_output=True,
        text=True,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"Demucs 失敗：{proc.stderr.strip()[-500:]}")
    vocals = next(out_dir.rglob("vocals.wav"), None)
    instrumental = next(out_dir.rglob("no_vocals.wav"), None)
    if vocals is None or instrumental is None:
        raise RuntimeError("Demucs 沒有產生 vocals.wav／no_vocals.wav")
    return vocals, instrumental


def align_lyrics(vocals: Path, lyrics: Optional[str], reference: PitchCurve, progress=None) -> list[LyricLine]:
    """逐字歌詞時間對齊（WhisperX），實作在 align.py。"""
    from .align import align_lyrics as _align

    return _align(vocals, lyrics, reference, progress)


def transpose_stems(
    song_id: str, vocals: Path, instrumental: Path, keys: list[int], out_dir: Path, progress=None, check=None
) -> list[KeyedStems]:
    """預先產生各個 key 的伴奏與人聲，實作在 transpose.py。"""
    from .transpose import transpose_stems as _transpose

    return _transpose(song_id, vocals, instrumental, keys, out_dir, progress, check)
