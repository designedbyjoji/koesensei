"""
簡單的規則式段落切分（A 負責）。先求有，再讓使用者在畫面 3 手動修正。

規則：
1. 句與句之間空白 >= GAP_SECONDS 就切開；沒有明顯空白時，每 LINES_PER_BLOCK 句一段。
2. 歌詞完全相同的區塊視為副歌；沒有重複時，3 段以上就把最後一段當副歌。
3. 其他區塊依序叫「主歌 A／B／C…」。第一句前 > 1 秒是前奏，最後一句後 > 1 秒是尾奏。
4. 段落頭尾相接：每段從自己第一句開始，到下一段第一句開始為止。
"""
from __future__ import annotations

from dataclasses import dataclass

from ..contracts import LyricLine, Section

GAP_SECONDS = 1.5
LINES_PER_BLOCK = 2
TAIL_PAD = 0.2
EDGE_SECONDS = 1.0


@dataclass
class SegmentResult:
    sections: list[Section]
    line_sections: list[str]  # 每一句（依 lines 順序）所屬的段落 id


def _blocks(lines: list[LyricLine]) -> list[list[LyricLine]]:
    if not lines:
        return []
    groups: list[list[LyricLine]] = [[lines[0]]]
    for prev, cur in zip(lines, lines[1:]):
        if cur.start - prev.end >= GAP_SECONDS:
            groups.append([cur])
        else:
            groups[-1].append(cur)
    blocks: list[list[LyricLine]] = []
    for g in groups:
        if len(groups) == 1 or len(g) > LINES_PER_BLOCK * 2:
            blocks.extend(g[i : i + LINES_PER_BLOCK] for i in range(0, len(g), LINES_PER_BLOCK))
        else:
            blocks.append(g)
    return blocks


def _text(block: list[LyricLine]) -> str:
    return "".join(w.text for l in block for w in l.words)


def segment(lines: list[LyricLine], duration: float) -> SegmentResult:
    lines = sorted(lines, key=lambda l: l.start)
    blocks = _blocks(lines)
    if not blocks:
        return SegmentResult([Section(id="other", label="全曲", kind="other", start=0.0, end=duration)], [])

    texts = [_text(b) for b in blocks]
    repeated = {t for t in texts if texts.count(t) > 1}
    is_chorus = [t in repeated for t in texts]
    if not repeated and len(blocks) >= 3:
        is_chorus[-1] = True

    sections: list[Section] = []
    first_start = blocks[0][0].start
    if first_start > EDGE_SECONDS:
        sections.append(Section(id="intro", label="前奏", kind="intro", start=0.0, end=round(first_start, 3)))

    line_sections: list[str] = []
    verse_n, chorus_n = 0, 0
    last_end = round(min(duration, blocks[-1][-1].end + TAIL_PAD), 3)
    for i, block in enumerate(blocks):
        start = round(block[0].start, 3)
        end = round(blocks[i + 1][0].start, 3) if i + 1 < len(blocks) else last_end
        if is_chorus[i]:
            chorus_n += 1
            sid = "chorus" if chorus_n == 1 else f"chorus{chorus_n}"
            sections.append(Section(id=sid, label="副歌" if chorus_n == 1 else f"副歌 {chorus_n}", kind="chorus", start=start, end=end))
        else:
            letter = chr(ord("A") + verse_n)
            verse_n += 1
            sid = f"verse{letter}"
            sections.append(Section(id=sid, label=f"主歌 {letter}", kind="verse", start=start, end=end))
        line_sections.extend([sid] * len(block))

    if duration - last_end > EDGE_SECONDS:
        sections.append(Section(id="outro", label="尾奏", kind="outro", start=last_end, end=duration))
    elif sections:
        sections[-1].end = duration
    return SegmentResult(sections, line_sections)


def assign_lines(lines: list[LyricLine], sections: list[Section]) -> list[LyricLine]:
    """段落邊界改動後，依每句的中點重新指定 section_id。"""
    out = []
    for line in lines:
        mid = (line.start + line.end) / 2
        owner = next((s for s in sections if s.start <= mid < s.end), None)
        if owner is None:
            owner = min(sections, key=lambda s: min(abs(s.start - mid), abs(s.end - mid)))
        out.append(line.model_copy(update={"section_id": owner.id}))
    return out
