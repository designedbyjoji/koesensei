# KoeSensei — 專案開發與設計規範 (AGENTS.md)

## 1. 產品定位
KoeSensei 是一款專為無樂理基礎大眾設計的 AI 練唱協作 Web App，核心特色為「日 K 式即時音準軌跡」、「白話文發聲指導」與「弱段連續三次達標特訓迴圈」。

## 2. 技術棧與環境邊界
- **Framework**: Next.js (App Router), TypeScript, Tailwind CSS
- **UI/Icons**: Lucide React（嚴禁引入風格不一致的卡通插畫或雜亂貼圖）
- **架構原則**: 嚴禁擅自重構既有目錄結構或更動全域樣式設定；修改跨檔案邏輯前須先列出影響範圍並確認。
- **後端**: Python FastAPI（`backend/`），演算法用 Demucs、pYIN、WhisperX，LLM 用 Claude API。

## 3. 視覺設計系統 (Dark Audio Studio)
- **主背景色 (Background)**: `#0B0F19`（深邃黑藍）
- **卡片與面板 (Surface)**: `#141B2D`，搭配 `1px solid rgba(255, 255, 255, 0.08)` 細邊框與 `rounded-xl` 圓角
- **語意狀態色 (Semantic Colors)**:
  - 音準達標 (Hit / Pass): `#10B981` (Emerald Green)
  - 使用者即時音高 (User Pitch): `#3B82F6` (Electric Blue)
  - 偏低／需修正警告 (Warning / Flat): `#F59E0B` (Amber)
  - 原曲基準音高條 (Reference): `rgba(255, 255, 255, 0.22)`
  - 未達標 (Fail): `#F43F5E` (Rose)
- **排版與字體**: 繁體中文優先使用 `Noto Sans TC`、英文與數據使用 `Inter`，維持高對比與充足留白，禁止大段純文字說明。
- **實作方式**: 顏色已寫成 Tailwind token（`app/globals.css` 的 `@theme`）：`bg-bg`、`bg-surface`、`border-line`、`bg-ref`、`text-hit`、`text-user`、`text-warn`、`text-fail`、`text-ink`／`ink-2`／`ink-3`。元件裡不要寫死色碼。共用元件在 `frontend/shared/ui.tsx`（Card、Button、Badge、Segmented、Toggle…）。

## 4. 核心 9 畫面導航結構
- 左側固定導航欄：首頁 (`/`), 上傳歌曲 (`/upload`), 進步紀錄 (`/progress`), 設定 (`/settings`)
- 核心練習閉環：唱前設定 (`/setup`) -> 完整演唱 (`/sing`) -> 分析報告 (`/report`) -> 段落特訓 (`/drill`)
- 首次使用：音域測試 (`/onboarding`)
- 路由參數用 query string：`/setup?song=demo`、`/sing?song=demo&key=-2&mode=training`、`/report?analysis=<id>`、`/drill?song=demo&section=chorus&key=-2&mode=training`
- `/sing` 與 `/onboarding` 放在 `app/(focus)/`（不顯示左側選單），其餘在 `app/(main)/`。

## 5. 單位約定（所有人的 AI 都要遵守）
- 時間一律用秒（浮點數），頻率一律用 Hz，沒有有效音高時用 `null`。
- 音準偏差用音分（cents），key 偏移用半音（整數）。
- 目標音高一律存**原調**的 Hz，使用者依 `keyShift` 自行換算：`hz * 2 ** (keyShift / 12)`（`frontend/shared/music.ts` 的 `shiftHz`）。
- 錄音交給 C 之前統一轉成 WAV mono 16 kHz，並在 `SingingSession.latencyOffset` 附上延遲補償值。
- 錄音時間對應歌曲時間：`songTime = range.start + (recTime - latencyOffset) * playbackRate`。
- 八度誤差不扣分（男生唱女生的歌）：比較音高前先 `foldCents`。
- JSON 欄位一律 camelCase；Python 端用 pydantic alias 對應。

## 6. 目錄與負責人
每個人只改自己的目錄；需要改別人的目錄時，先在群組說一聲。`contracts/`、`frontend/shared/`、`backend/contracts.py` 修改前要全組同意。

| 路徑 | 負責人 | 內容 |
|---|---|---|
| `contracts/*.ts` | 全組 | 跨模組資料結構（SongData、SingingSession、AnalysisResult、Note、KeyRecommendation、UserProfile、PracticeRecord）與 API 一覽 `contracts/api.ts` |
| `backend/contracts.py` | 全組 | 上面的 Python 版本，**兩邊要同步** |
| `mock_data/` | 全組（各自維護自己的格式） | 合約的 mock 範例；`backend/tests` 會驗證每個檔案都符合合約 |
| `frontend/shared/` | 全組（D 維護） | UI 元件、AppShell（左側選單）、音高工具、API client、mock 入口 |
| `frontend/song/`、`backend/songs/` | A｜原曲解構 | 畫面 3、解構 pipeline、SongData API |
| `frontend/singing/` | B｜演唱引擎 | 畫面 5、共用音訊元件（見 §7） |
| `frontend/coach/`、`backend/coach/` | C｜評分與 AI 教練 | 畫面 6、評分函式、key 推薦、問 AI、提醒筆記產生 |
| `frontend/practice/` | D｜練習流程與整合 | 畫面 1、2、4、7、8、9、資料儲存 `store.ts` |
| `prompts/` | T｜測試與規格 | LLM 提示詞 |
| `app/` | D | 只放路由檔，每個 `page.tsx` 只負責掛載 `frontend/<模組>/XxxPage.tsx` |

## 7. 共用元件使用說明

### B｜`frontend/singing/`
| 元件 | 傳入 | 回傳／行為 |
|---|---|---|
| `useStemPlayer(instrumentalUrl, vocalsUrl?, { echoReference? })` | 某個 key 的音檔網址（`stemUrl(song, key, stem)`）；`echoReference`（選填，預設 false）= 經共用 AudioContext 播放，配合 `usePitch` 的 `echoCancel` | `StemPlayer`：`play()`、`pause()`、`seek(t)`、`currentTime`、`setRange({start,end})`、`setLoop(bool)`、`setRate(0.75)`（音高不變）、`setInstrumentalVolume(v)`、`setVocalsVolume(v)`（0 = 關導唱）、`setEvents({ onLoop, onEnded })` |
| `useMicrophone(deviceId, autoRequest?)` | 麥克風 id（`null` = 預設） | `{ stream, status, request() }`，已關閉回音消除與自動增益 |
| `usePitch(stream, { enabled?, echoCancel? })` | MediaStream；`echoCancel`（選填，預設 false）= 分析「消掉喇叭播出的伴奏」後的聲音，要搭配 `useStemPlayer(..., { echoReference: true })` | `{ read(), hz, rms }`：`read()` 給 rAF 迴圈讀「這一刻」的 `{hz, clarity, rms, lag}`，記錄時間用 `currentTime - (latencyOffset + lag) * playbackRate`；`hz` 約 10 Hz 更新給畫面用。演算法：YIN（`yin.ts`） |
| `useRecorder(stream)` | MediaStream | `{ start(clock?), pause, resume, stop(): Promise<Blob WAV mono 16k \| null>, reset, state }`。`start({ getSongTime, songStart, rate })` 會把錄音排到歌曲時間軸（錄音第 0 秒 = 歌曲在 `songStart`，暫停剪掉、變速對齊）；要在 `player.play()` 之前 `await` |
| `<PitchRoll>` | `lines`、`keyShift`、`mode`、`getTime()`、`getUserTrack()`、可選 `range`（固定範圍，對比播放用） | canvas 音高捲軸，自己跑 rAF，不需要父元件每幀 re-render |
| `<DeviceCheck>` | `deviceId`、`headphones`、`onHeadphonesChange` | 麥克風狀態、耳機偵測（偵測不到就讓使用者勾選）、試錄 3 秒並回放、伴奏回音偵測 |
| `<LatencyCalibration>` | `deviceId`、`headphones`、`current`、`onApply(latency)` | 延遲校正（喇叭自動量／戴耳機拍手），按「套用」才呼叫 `onApply` |
| `<Countdown onDone>` | — | 3 秒倒數 overlay |

**UI 測試**：`/dev` 頁面可以開「模擬麥克風」（振盪器跟著畫面上的 PitchRoll 唱，可選唱準、副歌偏低、搶拍…），不用真的唱也能看到音高線、逐句回饋、分析報告；也有快速前往各畫面的連結和元件測試台。

### C｜`frontend/coach/`
- `scoring.ts`（即時簡化版，規則與 `backend/coach/scoring.py` 相同）：`scoreLine(line, samples, keyShift, mode)` → `{ score, hitRate, meanCents, timing, feedback: "上一句：音準 ✓　進拍稍早" }`；`scoreLines(...)` → `{ score, passed }`；常數 `TOLERANCE_CENTS`（特訓 50／娛樂 100）、`PASS_THRESHOLD`、`passState(score, mode)`。
- `notesFromAnalysis(analysis, song)` → `Note[]`（D 用 `addNotes` 存）。
- `coachApi`：`analyze`、`keyRecommendation`、`chat`、`feedback`（mock／後端自動切換）。

### A｜`frontend/song/api.ts`
- `songApi`：`listSongs`、`uploadSong`、`getJob`、`getSong`、`cancelSong`、`updateSections`；`stemUrl(song, key, "instrumental" | "vocals")`；`validateAudioFile(file)`。

### D｜`frontend/practice/store.ts`（目前存 localStorage）
- hook：`useProfile()`、`useAllNotes()`、`useAnalyses()`、`usePracticeMap()`
- 寫入：`updateProfile`、`addNotes`／`updateNote`／`deleteNote`、`saveAnalysis`／`updateAnalysis`、`recordAttempt`（回傳連續達標數）、`ensureKeyLadder`／`setLadderCurrent`／`passLadderStep`、`recordKeyAdoption`、`resetAll`、`loadDemoData`

## 8. 開發方式
- 大家先用 mock 開發，不必等上游：前端預設 `NEXT_PUBLIC_USE_MOCK` ≠ `0` 時完全不需要後端。
- `npm run dev`：前端（mock 模式，第一次會自動產生 `public/mock_audio/`）；`npm run dev:all`：後端 + 前端（真實 API）。
- 單元測試：寫 code 的人負責自己模組的測試。前端 `npm test`（vitest，`*.test.ts`）、後端 `backend/.venv/bin/python -m pytest backend/tests -q`。提交前跑 `npm run lint && npm run typecheck && npm test`。
- 畫面上還沒做的地方用 `<Placeholder owner="X">` 標示，方便 T 測試時辨認。

### 分支與合併
- `main` 永遠要能跑（`npm run dev` 打得開、檢查全過）；不要直接 push 到 `main`。
- 一個任務開一個短分支，從最新的 `main` 開：`<角色>/<任務>`，例如 `a/whisperx-align`、`c/backend-scoring`、`d/drill-polish`。
- 分支盡量 1～2 天內開 PR 合回 `main`，不要累積很多條平行的分支。可以自己合併，PR 是讓大家看得到改了什麼。
- 合併前：`git pull origin main`（或 rebase）→ `npm run lint && npm run typecheck && npm test` → 有改後端就跑 pytest。
- PR 有動到 `contracts/`、`frontend/shared/`、`backend/contracts.py`、`mock_data/` 時，標題加 `[合約]` 並在群組說一聲，等至少一位其他人看過再合併。

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
