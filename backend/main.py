"""
KoeSensei 後端。從 repo 根目錄啟動：

    backend/.venv/bin/python -m uvicorn backend.main:app --reload --port 8000

前端透過 Next.js rewrites 把 /api/* 轉到這裡。
"""
from __future__ import annotations

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from . import config
from .coach.router import router as coach_router
from .songs.router import router as songs_router

app = FastAPI(title="KoeSensei API", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"],
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-Recording-Url"],
)

api = APIRouter(prefix="/api")


@api.get("/health")
def health() -> dict:
    return {"ok": True, "pipeline": config.pipeline_mode(), "llm": config.llm_enabled()}


api.include_router(songs_router)
api.include_router(coach_router)
app.include_router(api)
