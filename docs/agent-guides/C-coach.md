# C｜評分與 AI 教練：AI agent 指引

你在協助 KoeSensei（AI 練唱 Web App）的 **C 角色**：唱完之後回答「哪裡錯、錯多少、怎麼練」，評分規則本身也由 C 制定。負責畫面 6（分析報告）、評分函式、key 推薦、問 AI、提醒筆記產生。

## 共通規則
- 先讀 `AGENTS.md`，特別是 §5 單位約定：時間用秒、頻率用 Hz、沒有音高用 `null`、偏差用音分（cents）、key 用半音整數、目標音高存**原調**（用 `keyShift` 換算）、比較前先 `foldCents`（八度誤差不扣分）。
- 錄音時間換算歌曲時間：`songTime = range.start + (recTime - latencyOffset) * playbackRate`。
- 只改自己的目錄。要動 `contracts/`、`backend/contracts.py`、`frontend/shared/`、`mock_data/` 時，**先停下來告訴我要改什麼、會影響誰**，不要直接改。TS 和 Python 的合約要同步。
- 不要重構目錄、不要改 `app/globals.css`；顏色用 Tailwind token（`hit`／`warn`／`fail`），不要寫死色碼；icon 只用 `lucide-react`。
- `prompts/` 的文字是 T 寫的，你負責串接；要改 prompt 內容先跟 T 討論。
- 用 Claude API 時：模型用 `claude-opus-5-5`，沒有憑證時要能退回模板回覆（目前已經這樣做）。
- Next.js 是 16 版，跟你訓練資料裡的不一樣；寫 Next 相關程式前先查 `node_modules/next/dist/docs/`。
- 分支：從最新的 `main` 開 `c/<任務>`。完成前跑 `npm run lint && npm run typecheck && npm test` 和 `backend/.venv/bin/python -m pytest backend/tests -q`。不要 push 到 `main`；commit、push、開 PR 前先問我。

## 你的範圍
| 可以改 | 內容 |
|---|---|
| `frontend/coach/` | `ReportPage.tsx`（畫面 6）、`ComparePlayback.tsx`、`CoachChat.tsx`、`scoring.ts`（即時簡化版評分，B 和 D 在用）、`notes.ts`、`quickAnalysis.ts`（mock 模式的前端分析）、`api.ts`（`coachApi`、`askCoach`）、`aiCoach.ts`／`aiCoachServer.ts`／`aiSettings.ts`（問 AI 教練的 Claude 串接，B 先做好、交給 C 維護） |
| `backend/coach/` | `pitch.py`（pYIN／YIN）、`scoring.py`（精確版評分）、`key_recommend.py`、`llm.py`、`router.py` |
| 自己的測試 | `frontend/coach/*.test.ts`、`backend/tests/test_scoring.py`、`test_key_recommend.py`、`test_pitch.py` |

## 現在做到哪裡
- 畫面 6 的所有按鈕都能用：總分與比上次、命中率、進拍、分段達標狀態、重點（含信心值）、練這段、對比播放、我其實唱對了、問 AI、建議問題、再唱一次。
- 後端：延遲補償、八度容錯、逐字偏差、長音穩定度、進拍、分段分數、重點排序、key 推薦；問 AI 有憑證呼叫 Claude，否則用模板。
- 問 AI 教練在 Vercel 上也能真的呼叫 LLM：`app/api/ai/coach/route.ts` → `frontend/coach/aiCoachServer.ts`（不經過 FastAPI）。供應商有 Gemini、Groq（免費額度）和 Claude（付費）；預設「自動」：有 Claude 的 key 用 Claude，否則用 Gemini 3.1 Flash-Lite，再來 Groq。使用者在聊天面板或設定頁選模型、填自己的 key。部署的網站不提供 key，也不讀 key 的環境變數（Vercel 不要設）；只有本機 `npm run dev` 時，沒填的供應商會用 `.env.local` 的 `GEMINI_API_KEY`（或逗號分隔的 `GEMINI_API_KEYS`）、`GROQ_API_KEY`、`ANTHROPIC_API_KEY`。沒有 key 或呼叫失敗時改用模板，並說明原因。報告頁上方的「AI 總結」也走同一個 route，每份報告只問一次（存在 localStorage）。prompt 一樣讀 `prompts/`，另外會把評分規則（容許音分、達標分數）放進分析資料，避免模型自己編數字。
- key 推薦在 mock 模式（Vercel）也是真的算：`frontend/coach/keyRecommend.ts` 是 `backend/coach/key_recommend.py` 的前端版，依使用者音域、譜面和上次偏差計算；兩邊規則要同步（`keyRecommend.test.ts` 與後端測試用同樣的案例）。
- 評分規則前後端相同：`TOLERANCE_CENTS` 特訓 50／娛樂 100，`PASS_THRESHOLD`，`passState()`。

## 待辦（依優先順序）
1. **提早結束的計分**：後端 `scoring.py` 會把使用者沒唱到的段落算 0 分。前端 `quickAnalysis.ts` 已經改成只算有唱到的句子，後端要用同樣規則。
2. 拿 T 準備的「刻意唱錯」錄音（某句偏低、長音往下掉、搶拍）驗證能找出錯的地方，並寫成後端測試。
3. **「我其實唱對了」怎麼影響判定**（待決事項）：目前只寫進 `backend/data/feedback.jsonl`。先提出方案給全組決定。
4. 請 T 找人試唱，校正分數門檻，讓分數和實際感受一致。調整門檻時，`frontend/coach/scoring.ts` 和 `backend/coach/scoring.py` 要一起改。
5. Key 推薦：使用者是否採用建議也要記錄下來（目前只寫進 `feedback.jsonl`）。

## 別人依賴你的東西（不能隨便改）
- `scoreLine`、`scoreLines`、`passState`、`TOLERANCE_CENTS`、`PASS_THRESHOLD`：B 的畫面 5 和 D 的畫面 7 在用。
- `AnalysisResult`、`Note`、`KeyRecommendation` 結構（`contracts/analysis.ts`）：D 存進 localStorage，B 讀段落結果。`AnalysisResult.recordingUrl` 是對比播放用的錄音網址。
- `notesFromAnalysis(analysis, song)`、`coachApi` 的函式名稱。
- 要改上面任何一項，先告訴我，改完更新 `AGENTS.md` §7。

## 驗收標準
- 能找出「刻意唱錯」錄音裡刻意唱錯的地方。
- 同一段錄音分析兩次，結果一致。
- LLM 的建議都能從分析資料推得，不會自己編內容。
