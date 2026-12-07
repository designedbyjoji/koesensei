"""環境變數設定。所有路徑都以 repo 根目錄為基準。"""
from __future__ import annotations

import os
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
MOCK_DATA_DIR = REPO_ROOT / "mock_data"
PROMPTS_DIR = REPO_ROOT / "prompts"


def pipeline_mode() -> str:
    """KOE_PIPELINE=mock（預設）或 real。"""
    return os.environ.get("KOE_PIPELINE", "mock").lower()


def data_dir() -> Path:
    """KOE_DATA_DIR：上傳檔、解構結果、錄音的存放處（預設 backend/data，已 gitignore）。"""
    path = Path(os.environ.get("KOE_DATA_DIR", REPO_ROOT / "backend" / "data"))
    path.mkdir(parents=True, exist_ok=True)
    return path


def mock_step_seconds() -> float:
    """KOE_MOCK_STEP_SECONDS：mock 解構每個步驟花多久（秒）。"""
    return float(os.environ.get("KOE_MOCK_STEP_SECONDS", "1.5"))


def llm_enabled() -> bool:
    """KOE_LLM=off 時一律用模板回覆，不呼叫 LLM（測試與離線用）。"""
    return os.environ.get("KOE_LLM", "on").lower() not in {"off", "0", "false"}
