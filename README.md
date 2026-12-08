# KoeSensei｜AI 音準教練

用自己想唱的歌，知道哪一段出問題，並且練到改善為止。（TAICA 智慧人機互動期末專題・第 51 組）

開發規範、單位約定、共用元件用法都在 [AGENTS.md](AGENTS.md)，分工見 `AI 音準教練 分工職責.pdf`。

**開工前**：把 [docs/agent-guides/](docs/agent-guides/README.md) 裡自己角色的指引交給你的 AI agent。

## 快速開始

```bash
npm install
npm run dev          # http://localhost:3000，mock 模式，不需要後端
```

不用真的唱也能測 UI：開 <http://localhost:3000/dev>，打開「模擬麥克風」，再從「快速前往」進入各畫面。

第一次啟動會自動產生 demo 音檔（`public/mock_audio/`，原創的合成旋律，不進 git）。
瀏覽器第一次開啟時會載入 demo 紀錄（分析報告、筆記、key 階梯），設定頁可以「清除所有紀錄」回到首次使用狀態。

要連真實後端：

```bash
npm run dev:all      # 建立 backend/.venv（第一次）、啟動 FastAPI :8000 + Next.js :3000
```

後端細節見 [backend/README.md](backend/README.md)。

## 指令

| 指令 | 用途 |
|---|---|
| `npm run dev` | 前端（mock） |
| `npm run dev:all` | 後端 + 前端（真實 API） |
| `npm test` | 前端單元測試（vitest） |
| `npm run lint` / `npm run typecheck` | ESLint／TypeScript 檢查 |
| `npm run mock:audio` | 重新產生 demo 音檔 |
| `npm run mock:json` | 重新產生 `mock_data/*.json`（會覆蓋手動修改） |
| `backend/.venv/bin/python -m pytest backend/tests -q` | 後端測試 |

## 專案結構

```
app/                 路由（只負責掛載畫面）
  (main)/            有左側選單：/ /upload /setup /report /drill /progress /settings
  (focus)/           無左側選單：/sing /onboarding
contracts/           跨模組資料結構（TS），改之前全組同意
mock_data/           合約的 mock 範例
frontend/
  shared/            共用 UI、AppShell、音高工具、API client
  song/        (A)   畫面 3 上傳與解構
  singing/     (B)   畫面 5 完整演唱 + AudioPlayer / Recorder / usePitch / PitchRoll / DeviceCheck
  coach/       (C)   畫面 6 分析報告、即時評分函式、問 AI
  practice/    (D)   畫面 1 2 4 7 8 9、資料儲存
backend/             FastAPI
  songs/       (A)   解構 pipeline 與 API
  coach/       (C)   pYIN 分析、評分、key 推薦、LLM
prompts/       (T)   LLM 提示詞
scripts/             gen-mock.mjs（mock 資料與音檔）、dev.sh（一鍵啟動）
```

## 目前狀態

| 部分 | 狀態 |
|---|---|
| 9 個畫面 | 都能操作，完整閉環可以走完（上傳 → 唱前設定 → 完整演唱 → 分析報告 → 段落練習 → 再唱一次） |
| 即時音高（YIN）、錄音轉 WAV、伴奏／導唱播放、逐句回饋 | 可用；延遲校正流程未做 |
| 後端錄音分析（pYIN／YIN + 評分 + 重點排序）、key 推薦 | 可用 |
| 問 AI | 有 Claude 憑證時呼叫 `claude-opus-5-5`，否則用模板回覆 |
| 原曲解構 | mock（回傳 demo 歌）；真實模式只接好 Demucs 與音高，WhisperX 對齊與轉調是 stub |
| 資料儲存 | localStorage |
