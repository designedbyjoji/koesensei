"""簡單的檔案式儲存：每首歌一個資料夾 data/songs/<songId>/，錄音放 data/recordings/。"""
from __future__ import annotations

import json
import shutil
from pathlib import Path
from typing import TypeVar

from pydantic import BaseModel

from . import config

M = TypeVar("M", bound=BaseModel)


def songs_dir() -> Path:
    p = config.data_dir() / "songs"
    p.mkdir(parents=True, exist_ok=True)
    return p


def song_dir(song_id: str) -> Path:
    return songs_dir() / song_id


def recordings_dir() -> Path:
    p = config.data_dir() / "recordings"
    p.mkdir(parents=True, exist_ok=True)
    return p


def write_model(path: Path, model: BaseModel) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(model.model_dump_json(by_alias=True, indent=2), encoding="utf-8")
    tmp.replace(path)


def read_model(path: Path, cls: type[M]) -> M | None:
    if not path.exists():
        return None
    return cls.model_validate_json(path.read_text(encoding="utf-8"))


def read_mock(name: str) -> dict | list:
    return json.loads((config.MOCK_DATA_DIR / name).read_text(encoding="utf-8"))


def delete_song_dir(song_id: str) -> None:
    shutil.rmtree(song_dir(song_id), ignore_errors=True)
