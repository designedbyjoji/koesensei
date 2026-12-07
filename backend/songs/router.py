"""A｜原曲解構 API（見 contracts/api.ts）。"""
from __future__ import annotations

import uuid
from pathlib import Path
from typing import Literal, Optional

from fastapi import APIRouter, File, Form, HTTPException, Query, Response, UploadFile
from fastapi.responses import FileResponse, RedirectResponse

from .. import storage
from ..contracts import Section, SongData, SongJob, SongSummary
from . import jobs, store
from .segment import assign_lines

router = APIRouter(prefix="/songs", tags=["songs (A)"])

ALLOWED_EXTENSIONS = {".mp3", ".wav", ".m4a"}


@router.post("", response_model=SongJob)
async def upload_song(
    file: UploadFile = File(...),
    lyrics: Optional[str] = Form(None),
    copyrightConfirmed: bool = Form(False),
) -> SongJob:
    if not copyrightConfirmed:
        raise HTTPException(400, "請先確認這個音檔只用於個人練習")
    ext = Path(file.filename or "").suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(400, "只接受 MP3、WAV、M4A 格式")

    song_id = f"song_{uuid.uuid4().hex[:8]}"
    upload_path = storage.song_dir(song_id) / f"original{ext}"
    upload_path.parent.mkdir(parents=True, exist_ok=True)
    upload_path.write_bytes(await file.read())
    title = Path(file.filename or song_id).stem
    store.write_meta(song_id, {"title": title, "filename": file.filename, "lyrics": lyrics, "createdAt": store.now_iso()})
    return jobs.start(song_id, upload_path, title, (lyrics or "").strip() or None)


@router.get("", response_model=list[SongSummary])
def list_songs() -> list[SongSummary]:
    out = []
    for song_id in store.list_song_ids():
        job = jobs.get(song_id)
        if job is not None:
            out.append(store.summary(song_id, job))
    return out


@router.get("/{song_id}", response_model=SongData)
def get_song(song_id: str) -> SongData:
    song = store.get_song(song_id)
    if song is None:
        raise HTTPException(404, "找不到這首歌，或還在解構中")
    return song


@router.get("/{song_id}/job", response_model=SongJob)
def get_job(song_id: str) -> SongJob:
    job = jobs.get(song_id)
    if job is None:
        raise HTTPException(404, "找不到這個解構工作")
    return job


@router.delete("/{song_id}", status_code=204)
def delete_song(song_id: str) -> Response:
    if song_id == store.DEMO_ID:
        raise HTTPException(400, "內建的範例歌曲不能刪除")
    if jobs.get(song_id) is None:
        raise HTTPException(404, "找不到這首歌")
    jobs.cancel_and_delete(song_id)
    return Response(status_code=204)


@router.put("/{song_id}/sections", response_model=SongData)
def update_sections(song_id: str, sections: list[Section]) -> SongData:
    song = store.get_song(song_id)
    if song is None:
        raise HTTPException(404, "找不到這首歌")
    if not sections:
        raise HTTPException(400, "至少要有一個段落")
    ordered = sorted(sections, key=lambda s: s.start)
    for s in ordered:
        if s.end <= s.start:
            raise HTTPException(400, f"段落「{s.label}」的結束時間要晚於開始時間")
    for a, b in zip(ordered, ordered[1:]):
        if b.start < a.end - 1e-6:
            raise HTTPException(400, f"段落「{a.label}」和「{b.label}」重疊")
    if len({s.id for s in ordered}) != len(ordered):
        raise HTTPException(400, "段落 id 不能重複")
    updated = song.model_copy(update={"sections": ordered, "lines": assign_lines(song.lines, ordered)})
    store.save_song(updated)
    return updated


@router.get("/{song_id}/audio/{stem}")
def get_audio(song_id: str, stem: Literal["instrumental", "vocals"], key: int = Query(0)):
    song = store.get_song(song_id)
    if song is None:
        raise HTTPException(404, "找不到這首歌")
    stems = next((s for s in song.stems if s.key_shift == key), None)
    if stems is None:
        raise HTTPException(404, f"沒有 key {key} 的音檔")
    url = stems.instrumental if stem == "instrumental" else stems.vocals
    if url.startswith("/mock_audio/"):
        return RedirectResponse(url)  # mock 音檔由 Next.js 從 public/ 提供
    path = storage.song_dir(song_id) / "stems" / f"k{key}" / f"{stem}.wav"
    if not path.exists():
        raise HTTPException(404, "音檔還沒產生")
    return FileResponse(path, media_type="audio/wav")
