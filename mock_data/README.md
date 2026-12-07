# mock_data

每個跨模組資料結構一份範例，讓大家不必等上游就能開發。型別定義在 `contracts/`。

| 檔案 | 型別 | 定義者 |
|---|---|---|
| `song.demo.json` | `SongData` | A |
| `session.demo.json` | `SingingSession` | B |
| `analysis.demo.json` | `AnalysisResult` | C |
| `notes.demo.json` | `Note[]` | C |
| `key-recommendation.demo.json` | `KeyRecommendation` | C |
| `profile.demo.json` | `UserProfile` | D |
| `practice-record.demo.json` | `PracticeRecord` | D |

- 這些檔案由 `node scripts/gen-mock.mjs --json` 產生；要手動改也可以，但重新產生會被覆蓋。
- `backend/tests` 會用 pydantic 驗證每個檔案都符合合約，改了合約記得一起改這裡。
- Demo 歌是原創的簡單旋律與歌詞（33 秒），音檔在 `public/mock_audio/demo/k{-4..4}/`，由 `npm run dev` 自動產生。
- T 標註好的真實 demo 歌（逐字時間、段落）可以照同樣格式放進來，取代或補充這份。
