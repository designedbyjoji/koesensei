"""
解構結果 ↔ Audacity 標籤檔，以及對齊誤差比對（A 負責）。

用法（在 repo 根目錄）：

  # 1. 把解構結果匯出成 T 的標註初稿（words.txt、sections.txt，可選擇一起複製人聲音軌）
  backend/.venv/bin/python -m backend.songs.labels export <song.json> <輸出資料夾> [--vocals <vocals.wav>]

  # 2. T 在 Audacity 修正後交回，逐字比對誤差，印出可以貼進 PR 的表格
  backend/.venv/bin/python -m backend.songs.labels compare <song.json> <T 的 words.txt> [<T 的 sections.txt>]

Audacity 標籤檔格式：每行「開始秒數<TAB>結束秒數<TAB>文字」。
匯入時會略過 Audacity 頻率標籤的第二行（以反斜線開頭）。
"""
from __future__ import annotations

import argparse
import difflib
import math
import shutil
import statistics
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

from ..contracts import SongData

# 「字差超過這個秒數」算對不準；A-song.md 的備案門檻
BAD_SECONDS = 0.3


@dataclass
class Label:
    start: float
    end: float
    text: str


# ---------------------------------------------------------------- 讀寫標籤檔
def format_labels(labels: list[Label]) -> str:
    return "".join(f"{l.start:.6f}\t{l.end:.6f}\t{l.text}\n" for l in labels)


def parse_labels(text: str) -> list[Label]:
    out: list[Label] = []
    for raw in text.lstrip("﻿").splitlines():
        if not raw.strip() or raw.startswith("\\"):
            continue
        parts = raw.split("\t")
        if len(parts) < 2:
            raise ValueError(f"看不懂這一行（要用 TAB 分隔）：{raw!r}")
        start, end = float(parts[0]), float(parts[1])
        out.append(Label(start, end, parts[2].strip() if len(parts) > 2 else ""))
    return sorted(out, key=lambda l: l.start)


def word_labels(song: SongData) -> list[Label]:
    return [Label(w.start, w.end, w.text) for line in song.lines for w in line.words]


def section_labels(song: SongData) -> list[Label]:
    return [Label(s.start, s.end, s.label) for s in song.sections]


def export(song: SongData, out_dir: Path, vocals: Optional[Path] = None) -> list[Path]:
    out_dir.mkdir(parents=True, exist_ok=True)
    files = [out_dir / "words.txt", out_dir / "sections.txt"]
    files[0].write_text(format_labels(word_labels(song)), encoding="utf-8")
    files[1].write_text(format_labels(section_labels(song)), encoding="utf-8")
    if vocals is not None:
        dest = out_dir / f"vocals{vocals.suffix}"
        shutil.copyfile(vocals, dest)
        files.append(dest)
    return files


# ---------------------------------------------------------------- 比對
@dataclass
class WordReport:
    reference_count: int  # T 標註的字數
    predicted_count: int  # 我們解構出的字數
    matched: int
    missing: int  # 漏字：T 有、我們沒有
    extra: int  # 多字：我們有、T 沒有
    start_errors: list[float]  # 每個對上的字，開始時間差的絕對值（秒）

    def median(self) -> Optional[float]:
        return statistics.median(self.start_errors) if self.start_errors else None

    def percentile(self, p: float) -> Optional[float]:
        if not self.start_errors:
            return None
        xs = sorted(self.start_errors)
        return xs[max(0, math.ceil(p / 100 * len(xs)) - 1)]  # nearest-rank

    def share_within(self, seconds: float) -> Optional[float]:
        if not self.start_errors:
            return None
        return sum(e <= seconds for e in self.start_errors) / len(self.start_errors)


def compare_words(predicted: list[Label], reference: list[Label]) -> WordReport:
    """依文字順序把兩邊的字配對（容許漏字、多字、錯字），再算開始時間誤差。"""
    a = [l.text for l in predicted]
    b = [l.text for l in reference]
    matcher = difflib.SequenceMatcher(a=a, b=b, autojunk=False)
    errors: list[float] = []
    missing = extra = 0
    for tag, i1, i2, j1, j2 in matcher.get_opcodes():
        if tag == "equal":
            errors += [abs(predicted[i].start - reference[j].start) for i, j in zip(range(i1, i2), range(j1, j2))]
        elif tag == "replace":
            # 錯字：位置一樣、字不同。兩邊數量相同的部分仍算時間誤差，多出來的算漏字／多字
            n = min(i2 - i1, j2 - j1)
            errors += [abs(predicted[i1 + k].start - reference[j1 + k].start) for k in range(n)]
            extra += (i2 - i1) - n
            missing += (j2 - j1) - n
        elif tag == "delete":
            extra += i2 - i1
        elif tag == "insert":
            missing += j2 - j1
    return WordReport(len(reference), len(predicted), len(errors), missing, extra, errors)


@dataclass
class SectionReport:
    reference_count: int
    predicted_count: int
    boundary_errors: list[tuple[str, float]]  # (T 的段落名稱, 最近的邊界差幾秒)


def compare_sections(predicted: list[Label], reference: list[Label]) -> SectionReport:
    """T 的每個段落開頭，找我們最接近的段落開頭，算差幾秒（第一段從 0 開始的不算）。"""
    ours = [l.start for l in predicted]
    errors = []
    for ref in reference:
        if ref.start <= 0.01 or not ours:
            continue
        errors.append((ref.text, min(abs(ref.start - s) for s in ours)))
    return SectionReport(len(reference), len(predicted), errors)


def _fmt(x: Optional[float], unit: str = " 秒") -> str:
    return "—" if x is None else f"{x:.3f}{unit}"


def report_markdown(words: WordReport, sections: Optional[SectionReport]) -> str:
    within = words.share_within(BAD_SECONDS)
    lines = [
        "### 逐字對齊誤差",
        "",
        "| 項目 | 數值 |",
        "|---|---|",
        f"| T 標註字數／解構字數 | {words.reference_count}／{words.predicted_count} |",
        f"| 對上的字 | {words.matched} |",
        f"| 漏字（T 有、解構沒有） | {words.missing} |",
        f"| 多字（解構有、T 沒有） | {words.extra} |",
        f"| 開始時間誤差中位數 | {_fmt(words.median())} |",
        f"| 90% 的字在幾秒內 | {_fmt(words.percentile(90))} |",
        f"| 誤差 ≤ {BAD_SECONDS} 秒的字 | {'—' if within is None else f'{within:.0%}'} |",
    ]
    if sections is not None:
        errs = [e for _, e in sections.boundary_errors]
        lines += [
            "",
            "### 段落邊界",
            "",
            f"T 標註 {sections.reference_count} 段，解構出 {sections.predicted_count} 段。",
            "",
            "| T 的段落 | 邊界差 |",
            "|---|---|",
            *[f"| {name} | {_fmt(e)} |" for name, e in sections.boundary_errors],
        ]
        if errs:
            lines.append(f"| **中位數** | **{_fmt(statistics.median(errs))}** |")
    if within is not None and within < 0.5:
        lines += ["", f"⚠️ 超過一半的字誤差大於 {BAD_SECONDS} 秒，考慮改用 A-song.md 的備案（貼歌詞＋手動微調）。"]
    return "\n".join(lines) + "\n"


# ---------------------------------------------------------------- CLI
def _load_song(path: Path) -> SongData:
    return SongData.model_validate_json(path.read_text(encoding="utf-8"))


def main(argv: Optional[list[str]] = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m backend.songs.labels", description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="cmd", required=True)
    p_exp = sub.add_parser("export", help="song.json → Audacity 標籤檔（給 T 當標註初稿）")
    p_exp.add_argument("song", type=Path)
    p_exp.add_argument("out_dir", type=Path)
    p_exp.add_argument("--vocals", type=Path, help="一起複製的人聲音軌")
    p_cmp = sub.add_parser("compare", help="和 T 修正後的標籤檔比對誤差")
    p_cmp.add_argument("song", type=Path)
    p_cmp.add_argument("words", type=Path)
    p_cmp.add_argument("sections", type=Path, nargs="?")
    args = parser.parse_args(argv)

    song = _load_song(args.song)
    if args.cmd == "export":
        for f in export(song, args.out_dir, args.vocals):
            print(f"已輸出 {f}")
        return 0

    words = compare_words(word_labels(song), parse_labels(args.words.read_text(encoding="utf-8")))
    sections = None
    if args.sections is not None:
        sections = compare_sections(section_labels(song), parse_labels(args.sections.read_text(encoding="utf-8")))
    sys.stdout.write(report_markdown(words, sections))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
