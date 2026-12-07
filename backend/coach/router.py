"""C｜評分與 AI 教練 API（見 contracts/api.ts）。"""
from __future__ import annotations

import json
import re

from fastapi import APIRouter, File, Form, HTTPException, Response, UploadFile
from fastapi.responses import FileResponse
from pydantic import TypeAdapter, ValidationError

from .. import config, storage
from ..contracts import (
    AnalysisResult,
    ChatReply,
    ChatRequest,
    CoachFeedback,
    KeyRecommendation,
    KeyRecommendationRequest,
    SingingSession,
)
from ..songs import store as song_store
from . import key_recommend, llm
from .pitch import extract_pitch, load_wav
from .scoring import analyze

router = APIRouter(tags=["coach (C)"])

_SAFE_ID = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
_feedback_adapter = TypeAdapter(CoachFeedback)


def _recording_path(session_id: str):
    return storage.recordings_dir() / f"{session_id}.wav"


@router.post("/analysis", response_model=AnalysisResult)
async def create_analysis(response: Response, recording: UploadFile = File(...), session: str = Form(...)) -> AnalysisResult:
    try:
        sess = SingingSession.model_validate_json(session)
    except ValidationError as e:
        raise HTTPException(422, f"session 格式錯誤：{e.errors()[:3]}")
    if not _SAFE_ID.match(sess.id):
        raise HTTPException(400, "session id 只能包含英數字、- 與 _")
    song = song_store.get_song(sess.song_id)
    if song is None:
        raise HTTPException(404, "找不到這首歌")

    data = await recording.read()
    try:
        samples, sr = load_wav(data)
    except Exception:
        raise HTTPException(400, "錄音必須是 PCM WAV（mono）")
    path = _recording_path(sess.id)
    path.write_bytes(data)
    url = f"/api/recordings/{sess.id}.wav"
    response.headers["X-Recording-Url"] = url

    curve = extract_pitch(samples, sr)
    return analyze(song, sess.model_copy(update={"recording_url": url}), curve)


@router.get("/recordings/{session_id}.wav")
def get_recording(session_id: str):
    if not _SAFE_ID.match(session_id) or not _recording_path(session_id).exists():
        raise HTTPException(404, "找不到這段錄音")
    return FileResponse(_recording_path(session_id), media_type="audio/wav")


@router.post("/key-recommendation", response_model=KeyRecommendation)
def key_recommendation(req: KeyRecommendationRequest) -> KeyRecommendation:
    song = song_store.get_song(req.song_id)
    if song is None:
        raise HTTPException(404, "找不到這首歌")
    return key_recommend.recommend(song, req.profile.range_low_hz, req.profile.range_high_hz, req.previous_section_offsets)


@router.post("/coach/chat", response_model=ChatReply)
def coach_chat(req: ChatRequest) -> ChatReply:
    if not req.messages:
        raise HTTPException(400, "messages 不能是空的")
    return llm.chat(req.analysis, req.messages, song_store.get_song(req.analysis.song_id))


@router.post("/coach/feedback", status_code=204)
def coach_feedback(payload: dict) -> Response:
    try:
        fb = _feedback_adapter.validate_python(payload)
    except ValidationError as e:
        raise HTTPException(422, str(e.errors()[:3]))
    record = {"at": song_store.now_iso(), **fb.model_dump(by_alias=True)}
    with (config.data_dir() / "feedback.jsonl").open("a", encoding="utf-8") as f:
        f.write(json.dumps(record, ensure_ascii=False) + "\n")
    return Response(status_code=204)
