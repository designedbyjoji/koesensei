"""labels.py：Audacity 標籤檔匯出／讀取與對齊誤差比對。"""
from __future__ import annotations

import pytest

from backend.songs.labels import (
    Label,
    compare_sections,
    compare_words,
    export,
    format_labels,
    main,
    parse_labels,
    report_markdown,
    word_labels,
)


def test_export_roundtrip_matches_song(song, tmp_path):
    files = export(song, tmp_path)
    words = parse_labels(files[0].read_text(encoding="utf-8"))
    assert [w.text for w in words] == [w.text for l in song.lines for w in l.words]
    assert words[0].start == pytest.approx(song.lines[0].words[0].start)
    sections = parse_labels(files[1].read_text(encoding="utf-8"))
    assert [s.text for s in sections] == [s.label for s in song.sections]


def test_export_copies_vocals(song, tmp_path):
    vocals = tmp_path / "v.wav"
    vocals.write_bytes(b"RIFF")
    files = export(song, tmp_path / "out", vocals)
    assert files[-1].name == "vocals.wav" and files[-1].read_bytes() == b"RIFF"


def test_parse_labels_skips_frequency_lines_bom_and_sorts():
    text = "﻿2.0\t2.5\t外\n\\\t100.0\t200.0\n1.0\t1.5\t窗\n\n3.0\t3.0\n"
    assert parse_labels(text) == [Label(1.0, 1.5, "窗"), Label(2.0, 2.5, "外"), Label(3.0, 3.0, "")]


def test_parse_labels_rejects_non_tab_lines():
    with pytest.raises(ValueError):
        parse_labels("1.0 2.0 窗\n")


def test_format_labels_uses_tabs():
    assert format_labels([Label(1, 1.5, "窗")]) == "1.000000\t1.500000\t窗\n"


def _labels(spec):
    return [Label(s, s + 0.3, t) for t, s in spec]


def test_compare_words_counts_missing_extra_and_errors():
    ref = _labels([("窗", 1.0), ("外", 1.5), ("的", 2.0), ("風", 2.5)])
    pred = _labels([("窗", 1.1), ("的", 2.0), ("風", 2.9), ("啊", 3.2)])  # 漏「外」、多「啊」
    r = compare_words(pred, ref)
    assert (r.matched, r.missing, r.extra) == (3, 1, 1)
    assert r.start_errors == pytest.approx([0.1, 0.0, 0.4])
    assert r.median() == pytest.approx(0.1)
    assert r.percentile(90) == pytest.approx(0.4)
    assert r.share_within(0.3) == pytest.approx(2 / 3)


def test_compare_words_wrong_character_still_counts_timing():
    r = compare_words(_labels([("窗", 1.0), ("歪", 1.6)]), _labels([("窗", 1.0), ("外", 1.5)]))
    assert (r.matched, r.missing, r.extra) == (2, 0, 0)
    assert r.start_errors == pytest.approx([0.0, 0.1])


def test_compare_sections_nearest_boundary_ignores_song_start():
    ref = [Label(0.0, 4.0, "前奏"), Label(4.0, 20.0, "主歌 A"), Label(20.0, 40.0, "副歌")]
    pred = [Label(0.0, 4.5, "前奏"), Label(4.5, 21.0, "主歌 A"), Label(21.0, 40.0, "副歌")]
    r = compare_sections(pred, ref)
    assert r.boundary_errors == [("主歌 A", pytest.approx(0.5)), ("副歌", pytest.approx(1.0))]


def test_report_warns_when_most_words_are_off():
    bad = compare_words(_labels([("窗", 1.0), ("外", 2.0)]), _labels([("窗", 1.5), ("外", 2.5)]))
    assert "備案" in report_markdown(bad, None)
    good = compare_words(_labels([("窗", 1.0)]), _labels([("窗", 1.05)]))
    md = report_markdown(good, None)
    assert "備案" not in md and "0.050 秒" in md


def test_cli_export_then_compare_against_itself(song, tmp_path, capsys):
    path = tmp_path / "song.json"
    path.write_text(song.model_dump_json(by_alias=True), encoding="utf-8")
    assert main(["export", str(path), str(tmp_path / "out")]) == 0
    capsys.readouterr()
    assert main(["compare", str(path), str(tmp_path / "out/words.txt"), str(tmp_path / "out/sections.txt")]) == 0
    out = capsys.readouterr().out
    assert "| 漏字（T 有、解構沒有） | 0 |" in out
    assert "| 開始時間誤差中位數 | 0.000 秒 |" in out
