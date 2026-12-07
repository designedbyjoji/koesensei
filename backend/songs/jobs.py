"""解構工作的背景執行（A 負責）。每個工作一條 thread；狀態寫進 data/songs/<id>/job.json。"""
from __future__ import annotations

import logging
import threading
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

from .. import storage
from ..contracts import SongJob
from . import store
from .pipeline import Cancelled, PipelineContext, run

log = logging.getLogger(__name__)


@dataclass
class _Running:
    thread: threading.Thread
    cancel: threading.Event


_running: dict[str, _Running] = {}
_lock = threading.Lock()


def start(song_id: str, upload_path: Path, title: str, lyrics: Optional[str]) -> SongJob:
    job = store.new_job(song_id)
    store.save_job(job)
    cancel = threading.Event()

    def report(step: str, state: str, progress: float) -> None:
        with _lock:
            if cancel.is_set():
                return
            current = store.read_job(song_id)
            if current is None:
                return
            current.state = "processing"
            for s in current.steps:
                if s.name == step:
                    s.state, s.progress = state, round(progress, 3)
            store.save_job(current)

    def work() -> None:
        ctx = PipelineContext(song_id, upload_path, title, lyrics, report, cancel.is_set)
        try:
            song = run(ctx)
            with _lock:
                if cancel.is_set():
                    return
                store.save_song(song)
                job = store.read_job(song_id)
                if job is not None:
                    job.state = "done"
                    store.save_job(job)
        except Cancelled:
            pass
        except Exception as e:  # 任何步驟失敗都讓工作進入 failed，訊息給前端顯示
            log.exception("song job %s failed", song_id)
            with _lock:
                job = store.read_job(song_id)
                if job is not None and not cancel.is_set():
                    job.state = "failed"
                    job.error = f"{type(e).__name__}: {e}"
                    for s in job.steps:
                        if s.state == "running":
                            s.state = "failed"
                    store.save_job(job)
        finally:
            with _lock:
                _running.pop(song_id, None)

    thread = threading.Thread(target=work, name=f"song-job-{song_id}", daemon=True)
    with _lock:
        _running[song_id] = _Running(thread, cancel)
    thread.start()
    return job


def get(song_id: str) -> Optional[SongJob]:
    with _lock:
        job = store.read_job(song_id)
        if job is not None and job.state in ("queued", "processing") and song_id not in _running:
            # 伺服器重新啟動，工作已中斷
            job.state = "failed"
            job.error = "伺服器重新啟動，解構中斷，請重新上傳。"
            store.save_job(job)
    return job


def cancel_and_delete(song_id: str) -> None:
    with _lock:
        running = _running.get(song_id)
        if running is not None:
            running.cancel.set()
    if running is not None:
        running.thread.join(timeout=5)
    storage.delete_song_dir(song_id)
