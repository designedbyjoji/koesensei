import importlib.util
import json
import time

import numpy as np
import pytest
from fastapi.testclient import TestClient

from backend import storage
from backend.contracts import AnalysisResult, KeyRecommendation, SongData, SongJob
from backend.main import app
from backend.tests.conftest import synth_singing, to_wav_bytes


@pytest.fixture
def client():
    return TestClient(app)


def _tiny_wav() -> bytes:
    return to_wav_bytes(0.1 * np.sin(2 * np.pi * 220 * np.arange(1600) / 16000))


def test_health(client):
    r = client.get("/api/health")
    assert r.status_code == 200 and r.json()["ok"]


def test_list_includes_demo(client):
    songs = client.get("/api/songs").json()
    assert songs[0]["id"] == "demo" and songs[0]["jobState"] == "done"


def test_upload_requires_copyright_and_format(client):
    r = client.post("/api/songs", files={"file": ("a.wav", _tiny_wav(), "audio/wav")}, data={"copyrightConfirmed": "false"})
    assert r.status_code == 400
    r = client.post("/api/songs", files={"file": ("a.ogg", b"x", "audio/ogg")}, data={"copyrightConfirmed": "true"})
    assert r.status_code == 400


def test_upload_job_lifecycle(client):
    r = client.post("/api/songs", files={"file": ("我的歌.wav", _tiny_wav(), "audio/wav")},
                    data={"copyrightConfirmed": "true", "lyrics": "窗外的風輕輕吹"})
    assert r.status_code == 200, r.text
    job = SongJob.model_validate(r.json())
    song_id = job.song_id

    deadline = time.time() + 10
    while time.time() < deadline:
        job = SongJob.model_validate(client.get(f"/api/songs/{song_id}/job").json())
        if job.state in ("done", "failed"):
            break
        time.sleep(0.05)
    assert job.state == "done", job
    assert all(s.state == "done" for s in job.steps)

    song = SongData.model_validate(client.get(f"/api/songs/{song_id}").json())
    assert song.id == song_id and song.title == "我的歌"
    assert any(s["id"] == song_id for s in client.get("/api/songs").json())

    sections = [s.model_dump(by_alias=True) for s in song.sections]
    sections[1]["label"] = "第一段"
    r = client.put(f"/api/songs/{song_id}/sections", json=sections)
    assert r.status_code == 200 and r.json()["sections"][1]["label"] == "第一段"

    bad = [dict(sections[0], end=sections[1]["end"]), sections[1]]
    assert client.put(f"/api/songs/{song_id}/sections", json=bad).status_code == 400

    r = client.get(f"/api/songs/{song_id}/audio/vocals?key=-2", follow_redirects=False)
    assert r.status_code in (302, 307) and r.headers["location"] == "/mock_audio/demo/k-2/vocals.wav"

    assert client.delete(f"/api/songs/{song_id}").status_code == 204
    assert client.get(f"/api/songs/{song_id}/job").status_code == 404


def test_cancel_while_processing(client, monkeypatch):
    monkeypatch.setenv("KOE_MOCK_STEP_SECONDS", "2")
    r = client.post("/api/songs", files={"file": ("x.mp3", b"fake", "audio/mpeg")}, data={"copyrightConfirmed": "true"})
    song_id = r.json()["songId"]
    time.sleep(0.1)
    assert client.delete(f"/api/songs/{song_id}").status_code == 204
    assert not storage.song_dir(song_id).exists()


@pytest.mark.skipif(
    importlib.util.find_spec("demucs") is not None,
    reason="已安裝 ML 套件時 real 模式會真的跑 Demucs，這個測試只適用於沒裝的環境",
)
def test_real_mode_fails_clearly_without_ml_deps(client, monkeypatch):
    monkeypatch.setenv("KOE_PIPELINE", "real")
    r = client.post("/api/songs", files={"file": ("x.wav", _tiny_wav(), "audio/wav")}, data={"copyrightConfirmed": "true"})
    song_id = r.json()["songId"]
    for _ in range(200):
        job = client.get(f"/api/songs/{song_id}/job").json()
        if job["state"] in ("done", "failed"):
            break
        time.sleep(0.05)
    assert job["state"] == "failed" and job["error"]


def test_analysis_endpoint(client, song, session):
    wav = to_wav_bytes(synth_singing(song, session.key_shift, session.latency_offset))
    r = client.post("/api/analysis", files={"recording": ("rec.wav", wav, "audio/wav")},
                    data={"session": session.model_dump_json(by_alias=True)})
    assert r.status_code == 200, r.text
    result = AnalysisResult.model_validate(r.json())
    assert result.session_id == session.id and result.total_score >= 85
    assert result.recording_url == f"/api/recordings/{session.id}.wav"
    assert client.get(result.recording_url).status_code == 200


def test_analysis_rejects_non_wav(client, session):
    r = client.post("/api/analysis", files={"recording": ("rec.webm", b"notwav", "audio/webm")},
                    data={"session": session.model_dump_json(by_alias=True)})
    assert r.status_code == 400


def test_key_recommendation_endpoint(client):
    r = client.post("/api/key-recommendation", json={
        "songId": "demo", "profile": {"rangeLowHz": 196.0, "rangeHighHz": 329.63}, "previousSectionOffsets": []})
    assert r.status_code == 200
    assert KeyRecommendation.model_validate(r.json()).recommended_key == -2


def test_chat_template_fallback(client):
    analysis = storage.read_mock("analysis.demo.json")
    r = client.post("/api/coach/chat", json={"analysis": analysis, "messages": [{"role": "user", "content": "為什麼副歌那句一直唱不準？"}]})
    assert r.status_code == 200
    body = r.json()
    assert "聽" in body["reply"] and body["action"] is None

    r = client.post("/api/coach/chat", json={"analysis": analysis, "messages": [{"role": "user", "content": "幫我開始練"}]})
    assert r.json()["action"] == {"type": "drill", "sectionId": "chorus"}
    assert "副歌" in r.json()["reply"]


def test_feedback(client):
    r = client.post("/api/coach/feedback", json={"type": "issueDismissed", "analysisId": "an_demo", "issueId": "iss_2"})
    assert r.status_code == 204
    r = client.post("/api/coach/feedback", json={"type": "keyAdoption", "songId": "demo", "recommendedKey": -2, "chosenKey": -1})
    assert r.status_code == 204
    from backend import config
    lines = (config.data_dir() / "feedback.jsonl").read_text().strip().splitlines()
    assert json.loads(lines[0])["issueId"] == "iss_2"
    assert client.post("/api/coach/feedback", json={"type": "nope"}).status_code == 422
