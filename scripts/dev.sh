#!/usr/bin/env bash
# 一鍵啟動：FastAPI 後端（:8000）＋ Next.js 前端（:3000），前端改用真實後端。
set -euo pipefail
cd "$(dirname "$0")/.."

if [ ! -x backend/.venv/bin/python ]; then
  echo "建立 backend/.venv ..."
  python3 -m venv backend/.venv
  backend/.venv/bin/pip install -q -r backend/requirements.txt
fi

backend/.venv/bin/python -m uvicorn backend.main:app --reload --port 8000 &
BACKEND_PID=$!
trap 'kill $BACKEND_PID 2>/dev/null || true' EXIT

NEXT_PUBLIC_USE_MOCK=0 npm run dev
