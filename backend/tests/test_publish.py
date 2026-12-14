"""publish.py：把解構結果發佈成靜態檔案。需要 ffmpeg（imageio-ffmpeg），沒有就跳過轉檔相關測試。"""
from __future__ import annotations

import json

import numpy as np
import pytest

from backend.contracts import SongData
from backend.songs.publish import publish
from backend.tests.conftest import to_wav_bytes

try:
    from backend.songs.publish import ffmpeg_exe

    ffmpeg_exe()
    HAS_FFMPEG = True
except Exception:  # noqa: BLE001
    HAS_FFMPEG = False


def _work(tmp_path, song: SongData, keys=(-1, 0, 1)):
    """假裝跑完 pipeline：song.json + stems/k{k}/*.wav"""
    work = tmp_path / "work"
    tone = to_wav_bytes(0.1 * np.sin(2 * np.pi * 220 * np.arange(8000) / 16000))
    for k in keys:
        for stem in ("instrumental", "vocals"):
            p = work / "stems" / f"k{k}" / f"{stem}.wav"
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes(tone)
    local = song.model_copy(update={"id": "local", "available_keys": list(keys)})
    (work / "song.json").write_text(local.model_dump_json(by_alias=True), encoding="utf-8")
    return work / "song.json"


@pytest.mark.skipif(not HAS_FFMPEG, reason="沒有 ffmpeg")
def test_publish_writes_mp3s_song_json_and_index(song, tmp_path):
    out = tmp_path / "public" / "songs"
    published = publish(_work(tmp_path, song), "plum", "烏梅子醬", out, artist="李榮浩")

    assert published.id == "plum" and published.title == "烏梅子醬" and published.artist == "李榮浩"
    assert [s.key_shift for s in published.stems] == [-1, 0, 1]
    assert published.stems[0].vocals == "/songs/plum/k-1/vocals.mp3"
    for k in (-1, 0, 1):
        for stem in ("instrumental", "vocals"):
            assert (out / "plum" / f"k{k}" / f"{stem}.mp3").stat().st_size > 0

    saved = SongData.model_validate_json((out / "plum" / "song.json").read_text(encoding="utf-8"))
    assert saved.lines == song.lines  # 歌詞時間原封不動
    index = json.loads((out / "index.json").read_text(encoding="utf-8"))
    assert index == [
        {"id": "plum", "title": "烏梅子醬", "artist": "李榮浩", "duration": song.duration, "jobState": "done", "createdAt": song.created_at}
    ]


@pytest.mark.skipif(not HAS_FFMPEG, reason="沒有 ffmpeg")
def test_publish_with_r2_base_url_and_republish_replaces_index_entry(song, tmp_path):
    out = tmp_path / "songs"
    work = _work(tmp_path, song, keys=(0,))
    publish(work, "plum", "舊標題", out)
    published = publish(work, "plum", "新標題", out, audio_base_url="https://cdn.example.com/songs/plum/")
    assert published.stems[0].instrumental == "https://cdn.example.com/songs/plum/k0/instrumental.mp3"
    index = json.loads((out / "index.json").read_text(encoding="utf-8"))
    assert [e["title"] for e in index] == ["新標題"]


def test_publish_rejects_bad_id_and_missing_stems(song, tmp_path):
    work = _work(tmp_path, song, keys=(0,))
    with pytest.raises(ValueError):
        publish(work, "烏梅 子", "x", tmp_path / "out")
    (work.parent / "stems" / "k0" / "vocals.wav").unlink()
    with pytest.raises(FileNotFoundError):
        publish(work, "plum", "x", tmp_path / "out")
