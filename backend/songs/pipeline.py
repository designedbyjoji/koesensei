"""
原曲解構流程（A 負責）：separate → pitch → align → segment（＋產生各 key 的音檔）。

KOE_PIPELINE=mock（預設）：每步驟睡 KOE_MOCK_STEP_SECONDS，結果是 demo 歌換上新的 id 與標題。
KOE_PIPELINE=real：分離與音高已接上（需要 pip install -r backend/requirements-ml.txt），
                   歌詞對齊與轉調還沒做，會丟 NotImplementedError 讓工作以「失敗」結束。
"""
from __future__ import annotations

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
def _run_real(ctx: PipelineContext) -> SongData:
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
    lines = align_lyrics(vocals, ctx.lyrics, reference)
    ctx.report("align", "done", 1.0)
    ctx.check()

    ctx.report("segment", "running", 0.0)
    result = segment(lines, duration)
    lines = [l.model_copy(update={"section_id": sid}) for l, sid in zip(sorted(lines, key=lambda l: l.start), result.line_sections)]
    keys = list(range(-4, 5))
    stems = transpose_stems(ctx.song_id, vocals, instrumental, keys, work / "stems")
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


def align_lyrics(vocals: Path, lyrics: Optional[str], reference: PitchCurve) -> list[LyricLine]:
    """
    TODO(A)：逐字歌詞時間對齊。

    建議做法：
    - 有使用者歌詞：whisperx.load_align_model(language_code="zh") + whisperx.align()，
      把每一行歌詞當成一個 segment、每個中文字當一個 word，對齊到 vocals.wav。
    - 沒有歌詞：先用 whisperx 轉錄（language="zh"），再做同樣的對齊。
    - 每個字的 targetHz = 該字時間範圍內 reference 音高的中位數（原調）。
    - 第一週要拿 T 人工標註的歌測誤差；如果歌聲對齊不準，改成「使用者貼歌詞 ＋ 手動微調」為主。
    """
    raise NotImplementedError("歌詞對齊（WhisperX）還沒實作，見 backend/songs/pipeline.py align_lyrics()")


def transpose_stems(song_id: str, vocals: Path, instrumental: Path, keys: list[int], out_dir: Path) -> list[KeyedStems]:
    """
    TODO(A)：預先產生各個 key 的伴奏與人聲。

    建議：librosa.effects.pitch_shift(y, sr=sr, n_steps=k) 或 pyrubberband（音質較好）。
    輸出到 out_dir/k{k}/{instrumental,vocals}.wav，長度必須與原曲一致。
    網址用 /api/songs/{song_id}/audio/{stem}?key={k}（router 會從 data 資料夾提供檔案）。
    """
    raise NotImplementedError("轉調音檔還沒實作，見 backend/songs/pipeline.py transpose_stems()")
