"""mock_data/*.json 必須符合 backend/contracts.py（也就是 contracts/*.ts）。"""
import pytest
from pydantic import TypeAdapter

from backend import storage
from backend.contracts import (
    AnalysisResult,
    KeyRecommendation,
    Note,
    PracticeRecord,
    SingingSession,
    SongData,
    UserProfile,
)

CASES = [
    ("song.demo.json", SongData),
    ("analysis.demo.json", AnalysisResult),
    ("key-recommendation.demo.json", KeyRecommendation),
    ("profile.demo.json", UserProfile),
    ("practice-record.demo.json", PracticeRecord),
    ("session.demo.json", SingingSession),
    ("notes.demo.json", list[Note]),
]


@pytest.mark.parametrize("name,model", CASES, ids=[c[0] for c in CASES])
def test_mock_validates(name, model):
    raw = storage.read_mock(name)
    parsed = TypeAdapter(model).validate_python(raw)
    # 序列化回去要和原檔一樣（欄位名稱、沒有多出或少掉的欄位）
    dumped = TypeAdapter(model).dump_python(parsed, by_alias=True, mode="json")
    assert _normalize(dumped) == _normalize(raw)


def test_every_mock_file_is_covered():
    from backend import config

    names = {p.name for p in config.MOCK_DATA_DIR.glob("*.json")}
    assert names <= {c[0] for c in CASES}, f"新的 mock 檔沒有測試：{names - {c[0] for c in CASES}}"


def _normalize(x):
    if isinstance(x, dict):
        return {k: _normalize(v) for k, v in x.items()}
    if isinstance(x, list):
        return [_normalize(v) for v in x]
    if isinstance(x, (int, float)) and not isinstance(x, bool):
        return float(x)
    return x
