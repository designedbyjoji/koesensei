# A｜原曲解構：AI agent 指引

你在協助 KoeSensei（AI 練唱 Web App）的 **A 角色**：把使用者上傳的歌變成整個系統都能用的「譜面」（`SongData`）。負責畫面 3（上傳與 AI 解構）和解構 pipeline。

## 共通規則
- 先讀 `AGENTS.md`，特別是 §5 單位約定：時間用秒、頻率用 Hz、沒有音高用 `null`、目標音高一律存**原調**的 Hz、JSON 欄位用 camelCase（Python 用 pydantic alias）。
- 只改自己的目錄。要動 `contracts/`、`backend/contracts.py`、`frontend/shared/`、`mock_data/` 時，**先停下來告訴我要改什麼、會影響誰**，不要直接改（這些要全組同意）。
- 不要重構目錄、不要改 `app/globals.css`；顏色用 Tailwind token（`text-hit`、`bg-surface`…），不要寫死色碼；icon 只用 `lucide-react`；共用元件用 `frontend/shared/ui.tsx`。
- Next.js 是 16 版，跟你訓練資料裡的不一樣；寫 Next 相關程式前先查 `node_modules/next/dist/docs/`。
- 分支：從最新的 `main` 開 `a/<任務>`。完成前跑 `npm run lint && npm run typecheck && npm test` 和 `backend/.venv/bin/python -m pytest backend/tests -q`。不要 push 到 `main`；commit、push、開 PR 前先問我。

## 你的範圍
| 可以改 | 內容 |
|---|---|
| `frontend/song/` | `UploadPage.tsx`（畫面 3）、`SectionEditor.tsx`（拖動段落邊界）、`api.ts`（`songApi`，mock／真實自動切換） |
| `backend/songs/` | `pipeline.py`（解構步驟）、`jobs.py`（背景工作與狀態）、`segment.py`（規則式切段）、`store.py`、`router.py` |
| `backend/tests/test_segment.py` 等自己的測試 | |

## 現在做到哪裡
- 畫面 3 都能操作：選檔／拖放、格式檢查、歌詞（選填）、版權勾選、四步驟進度、離開頁面後繼續、取消、拖動段落邊界與改名、前往唱前設定。
- 後端解構工作：狀態 queued → processing → done／failed／cancelled，取消會刪除上傳。
- `KOE_PIPELINE=mock`（預設）：回傳 demo 歌，**不管使用者貼的歌詞**。
- `KOE_PIPELINE=real`：整條都接好了：Demucs 分離 → pYIN 音高 → `align.py`（WhisperX 逐字對齊，繁體先轉簡體再對齊）→ 切段 → `transpose.py`（−4～+4 key）。
  - 實測（M 系列筆電、只用 CPU）：52 秒的歌約 42 秒跑完，推估 4 分鐘的歌 3～4 分鐘。第一次會下載模型（貼歌詞約 1.3 GB，不貼還要多 1.6 GB 的聽寫模型）。
- 部署版（Vercel）沒有後端，所以 Demo 歌是**在本機解構好再發佈成靜態檔**：`backend/songs/publish.py` 轉成 MP3、寫 `public/songs/<id>/song.json` 和 `public/songs/index.json`；mock 模式的 `songApi` 會一起列出（`frontend/song/catalog.ts`）。
- 給 T 的標註工具：`backend/songs/labels.py`（`export` 匯出 Audacity 標籤檔、`compare` 算對齊誤差並印出 PR 用的表格）。

## 待辦（依優先順序）
1. T 選好 Demo 歌後：解構 → `publish` → `labels export` 給 T。
2. 決定音檔放 `public/` 還是 R2。放 R2 要設 CORS，B 的播放器 `<audio>` 也要設 `crossOrigin`（回音消除經過 Web Audio，跨網域沒設會沒聲音）。
3. T 交回標註後 `labels compare`，數字寫進 PR。誤差太大（多數字差超過 0.3 秒）就改成「使用者貼歌詞 + 手動微調」為主，先跟我討論 UI 怎麼改。
4. 真的要讓使用者上傳自己的歌，需要一台跑得動 ML 的後端主機（部署是 D 的範圍，A 提供規格）。

## 別人依賴你的東西（不能隨便改）
- `SongData` 結構（`contracts/song.ts`）：B、C、D 都在用。`lines[].words[]` 的 `start`、`end`、`targetHz`，`sections[]`，`availableKeys`，`stems`。
- `songApi` 的函式名稱和回傳型別；`stemUrl(song, key, "instrumental" | "vocals")`。
- 後端 API 路徑見 `contracts/api.ts`。
- 要改上面任何一項，先告訴我。

## 驗收標準
- 4 分鐘的歌在全組約定的時間內解構完成。
- 和 T 標註的歌比對，逐字對齊誤差在約定範圍內。
- 轉調後的音檔長度與原曲一致，音質可以接受。
