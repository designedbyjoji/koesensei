"""align.py 的純函式測試（不需要 WhisperX）。"""
from __future__ import annotations

from backend.contracts import PitchCurve
from backend.songs.align import (
    _Token,
    build_lines,
    fill_missing_times,
    match_char_times,
    parse_lyrics,
    target_hz,
    tokenize,
)


def test_tokenize_splits_cjk_per_char_and_keeps_latin_words():
    assert tokenize("我愛你 baby，2024！") == ["我", "愛", "你", "baby", "2024"]


def test_parse_lyrics_skips_blank_lines_tags_and_punctuation_only():
    text = "[主歌]\n窗外的風\n\n  ……  \n【副歌】輕輕吹\n"
    assert parse_lyrics(text) == [["窗", "外", "的", "風"], ["輕", "輕", "吹"]]


def _curve(hz):
    return PitchCurve(hop_seconds=0.1, start_time=0.0, hz=hz)


def test_target_hz_is_median_of_voiced_frames():
    ref = _curve([None, 200.0, 220.0, None, 240.0, 500.0])
    assert target_hz(ref, 0.1, 0.4) == 220.0  # 200, 220, 240
    assert target_hz(ref, 0.0, 0.0) is None  # 只有無聲 frame


def test_target_hz_clamps_out_of_range():
    ref = _curve([100.0, 110.0])
    assert target_hz(ref, -1.0, 99.0) == 105.0
    assert target_hz(ref, 50.0, 60.0) is None


def test_fill_missing_times_interpolates_between_known_words():
    out = fill_missing_times([(1.0, 1.5), None, None, (3.5, 4.0)], 0.0, 10.0)
    assert out == [(1.0, 1.5), (1.5, 2.5), (2.5, 3.5), (3.5, 4.0)]


def test_fill_missing_times_edges_and_all_missing():
    assert fill_missing_times([None, (2.0, 3.0), None], 0.0, 4.0) == [(0.0, 2.0), (2.0, 3.0), (3.0, 4.0)]
    assert fill_missing_times([None, None], 0.0, 2.0) == [(0.0, 1.0), (1.0, 2.0)]


def test_fill_missing_times_never_overlaps_or_goes_backwards():
    out = fill_missing_times([(2.0, 3.0), (2.5, 2.6), None], 0.0, 1.0)
    for (s1, e1), (s2, e2) in zip(out, out[1:]):
        assert s1 < e1 <= s2 < e2


def test_match_char_times_matches_in_order_and_skips_untimed():
    chars = ["窗", "外", "的", "風"]
    words = [
        {"word": "窗", "start": 1.0, "end": 1.2},
        {"word": "外"},  # WhisperX 對不到時間
        {"word": "的", "start": 1.6, "end": 1.8},
        {"word": "風", "start": 2.0, "end": 2.4},
    ]
    assert match_char_times(chars, words) == [(1.0, 1.2), None, (1.6, 1.8), (2.0, 2.4)]


def test_match_char_times_tolerates_extra_and_missing_entries():
    chars = ["a", "b", "c"]
    words = [{"word": "x", "start": 0.0, "end": 0.1}, {"word": "A", "start": 1.0, "end": 1.1}, {"word": "c", "start": 3.0, "end": 3.1}]
    assert match_char_times(chars, words) == [(1.0, 1.1), None, (3.0, 3.1)]


def test_build_lines_groups_chars_into_tokens_and_lines():
    lines = [
        [_Token("窗", ["窗"]), _Token("外", ["外"])],
        [_Token("baby", list("baby"))],
    ]
    char_times = [(0.0, 0.5), (0.5, 1.0), (2.0, 2.1), None, (2.2, 2.3), (2.4, 2.8)]
    ref = _curve([200.0] * 10 + [None] * 10 + [300.0] * 10)
    out = build_lines(lines, char_times, ref, 0.0, 3.0)

    assert [l.index for l in out] == [0, 1]
    assert [w.text for w in out[0].words] == ["窗", "外"]
    assert out[1].words[0].text == "baby"
    assert (out[1].words[0].start, out[1].words[0].end) == (2.0, 2.8)  # 整個英文字的時間範圍
    assert (out[0].start, out[0].end) == (0.0, 1.0)
    assert out[0].words[0].target_hz == 200.0
    assert out[1].words[0].target_hz == 300.0
