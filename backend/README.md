# KoeSensei 後端（FastAPI）

| 模組 | 負責人 | 內容 |
|---|---|---|
| `backend/songs/` | A｜原曲解構 | 上傳、解構工作（分離／音高／對齊／切段）、SongData、各 key 音檔 |
| `backend/coach/` | C｜評分與 AI 教練 | 錄音分析與評分、key 推薦、問 AI、使用者回饋 |
| `backend/contracts.py` | 全組 | `contracts/*.ts` 的 Python 版本，**兩邊要同步**，改之前先在群組說 |
| `prompts/` | T | LLM 提示詞，見 `prompts/README.md` |

API 一覽見 `contracts/api.ts`。啟動後可開 <http://localhost:8000/docs> 直接試打。

## 安裝與啟動（在 repo 根目錄執行）

```bash
python3 -m venv backend/.venv
backend/.venv/bin/pip install -r backend/requirements.txt
backend/.venv/bin/python -m uvicorn backend.main:app --reload --port 8000
```

測試：

```bash
backend/.venv/bin/python -m pytest backend/tests -q
```

## 環境變數

| 變數 | 預設 | 說明 |
|---|---|---|
| `KOE_PIPELINE` | `mock` | `mock`：解構用假資料（demo 歌換上新標題）；`real`：跑 Demucs + 音高（需要 `requirements-ml.txt`） |
| `KOE_DATA_DIR` | `backend/data` | 上傳檔、解構結果、錄音、`feedback.jsonl` 的存放處（不要 commit） |
| `KOE_MOCK_STEP_SECONDS` | `1.5` | mock 解構每個步驟花多久 |
| `KOE_LLM` | `on` | `off` 時問 AI 一律用模板回覆 |
| `ANTHROPIC_API_KEY` | – | 問 AI 用 Claude（`claude-opus-5-5`）。也可以用 `ant auth login` 登入，不必設 key。沒有憑證時自動改用模板回覆 |

## 現在做到哪裡

**可以用的**

- 解構工作：背景 thread、狀態 queued → processing → done／failed／cancelled、各步驟進度、取消會停止並刪除上傳；重新啟動後仍保留結果（JSON 存在 data 資料夾）。
- 段落切分：`songs/segment.py` 規則式切分（空白切句、重複歌詞 = 副歌），`PUT /sections` 改邊界後會重新分配每句的段落。
- 錄音分析：`coach/pitch.py`（有 librosa 用 pYIN，沒有用內建 numpy YIN）→ `coach/scoring.py`（延遲補償、八度容錯、逐字偏差、長音穩定度、進拍、分段分數、重點排序）。同一段錄音分析兩次結果一致。
- Key 推薦：`coach/key_recommend.py`，規則與 `scripts/gen-mock.mjs` 相同（mock 使用者 → 建議 −2）。
- 問 AI：`coach/llm.py`，有憑證呼叫 Claude，否則用只根據分析資料的模板回覆。

**還沒做（stub）**

- `KOE_PIPELINE=real` 的歌詞對齊（WhisperX）與各 key 轉調音檔：`songs/pipeline.py` 的 `align_lyrics()`、`transpose_stems()` 會丟 `NotImplementedError`，工作會以「失敗」結束並顯示原因。裡面有建議做法。
- mock 模式不管使用者貼的歌詞，一律回傳 demo 歌的歌詞與音檔（`/mock_audio/...` 由 Next.js 的 `public/` 提供）。
- 錄音只接受 PCM WAV（前端 Recorder 會先轉好）；不做重新取樣。
- 「我其實唱對了」和「是否採用 AI 建議 key」目前只寫進 `feedback.jsonl`，還沒回饋到判定規則。
