from backend.contracts import LyricLine, LyricWord
from backend.songs.segment import assign_lines, segment


def _line(i, start, end, text):
    return LyricLine(index=i, section_id="x", start=start, end=end,
                     words=[LyricWord(text=c, start=start, end=end, target_hz=None) for c in text])


def test_demo_song_segments_match_mock(song):
    result = segment(song.lines, song.duration)
    got = [(s.id, s.start, s.end) for s in result.sections]
    want = [(s.id, s.start, s.end) for s in song.sections]
    assert got == want
    assert result.line_sections == [l.section_id for l in song.lines]


def test_gap_splits_and_repeated_block_is_chorus():
    lines = [
        _line(0, 5, 8, "啊啊"), _line(1, 8.2, 11, "喔喔"),
        _line(2, 14, 17, "副歌"), _line(3, 17.2, 20, "副歌二"),
        _line(4, 24, 27, "嗯嗯"),
        _line(5, 30, 33, "副歌"), _line(6, 33.2, 36, "副歌二"),
    ]
    r = segment(lines, 40)
    assert [s.id for s in r.sections] == ["intro", "verseA", "chorus", "verseB", "chorus2", "outro"]
    assert r.sections[0].end == 5
    assert r.sections[1].end == 14  # 段落頭尾相接
    assert r.line_sections == ["verseA", "verseA", "chorus", "chorus", "verseB", "chorus2", "chorus2"]


def test_no_lyrics():
    r = segment([], 10)
    assert len(r.sections) == 1 and r.sections[0].end == 10


def test_assign_lines_after_boundary_change(song):
    sections = [s.model_copy() for s in song.sections]
    # 把主歌 B 的開頭往後拖到第 3 句之後 → 第 3 句（index 2）歸主歌 A
    a = next(s for s in sections if s.id == "verseA")
    b = next(s for s in sections if s.id == "verseB")
    a.end = b.start = 16
    lines = assign_lines(song.lines, sections)
    assert lines[2].section_id == "verseA"
    assert lines[3].section_id == "verseB"
