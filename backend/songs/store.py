"""SongData／SongJob 的讀寫（A 負責）。內建的 demo 歌來自 mock_data/song.demo.json。"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from .. import storage
from ..contracts import JobStep, SongData, SongJob, SongSummary

DEMO_ID = "demo"
STEP_NAMES = ("separate", "pitch", "align", "segment")


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def song_path(song_id: str) -> Path:
    return storage.song_dir(song_id) / "song.json"


def job_path(song_id: str) -> Path:
    return storage.song_dir(song_id) / "job.json"


def meta_path(song_id: str) -> Path:
    return storage.song_dir(song_id) / "meta.json"


def demo_song() -> SongData:
    return SongData.model_validate(storage.read_mock("song.demo.json"))


def get_song(song_id: str) -> Optional[SongData]:
    """先找 data 資料夾（含使用者改過段落的 demo），再找內建 demo。"""
    saved = storage.read_model(song_path(song_id), SongData)
    if saved is not None:
        return saved
    if song_id == DEMO_ID:
        return demo_song()
    return None


def save_song(song: SongData) -> None:
    storage.write_model(song_path(song.id), song)


def new_job(song_id: str) -> SongJob:
    return SongJob(
        song_id=song_id,
        state="queued",
        steps=[JobStep(name=n, state="pending", progress=0.0) for n in STEP_NAMES],
        error=None,
        updated_at=now_iso(),
    )


def read_job(song_id: str) -> Optional[SongJob]:
    if song_id == DEMO_ID and not job_path(song_id).exists():
        job = new_job(DEMO_ID)
        job.state = "done"
        for s in job.steps:
            s.state, s.progress = "done", 1.0
        return job
    return storage.read_model(job_path(song_id), SongJob)


def save_job(job: SongJob) -> None:
    job.updated_at = now_iso()
    storage.write_model(job_path(job.song_id), job)


def read_meta(song_id: str) -> dict:
    p = meta_path(song_id)
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}


def write_meta(song_id: str, meta: dict) -> None:
    p = meta_path(song_id)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")


def list_song_ids() -> list[str]:
    ids = [p.name for p in storage.songs_dir().iterdir() if p.is_dir() and (p / "job.json").exists()]
    return [DEMO_ID] + sorted((i for i in ids if i != DEMO_ID), key=lambda i: read_meta(i).get("createdAt", ""))


def summary(song_id: str, job: SongJob) -> SongSummary:
    song = get_song(song_id) if job.state == "done" else None
    meta = read_meta(song_id)
    if song is not None:
        return SongSummary(id=song.id, title=song.title, artist=song.artist, duration=song.duration,
                           job_state=job.state, created_at=song.created_at)
    return SongSummary(id=song_id, title=meta.get("title", song_id), artist=None, duration=None,
                       job_state=job.state, created_at=meta.get("createdAt", job.updated_at))
