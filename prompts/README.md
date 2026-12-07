# prompts/ — LLM 提示詞（負責人：T）

後端 `backend/coach/llm.py` 會把這裡的檔案組成 system prompt：

```
system = coach-system.md + tone-casual.md   （評分模式 = 娛樂）
system = coach-system.md + tone-training.md （評分模式 = 特訓）
```

接著再附上這次的分析資料（AnalysisResult 的 JSON，去掉逐 frame 的音高曲線）和歌曲段落／歌詞。

- 改這裡的文字不用改程式，重新啟動後端就會生效（每次請求都會重新讀檔）。
- 沒有 Claude 憑證、或設定 `KOE_LLM=off` 時，後端會用 `llm.py` 裡的模板回覆，這些檔案不會被用到。
- 驗收標準：LLM 的建議都要能從分析資料推得，不能自己編內容。改完 prompt 請用 T 準備的「刻意唱錯」錄音測一次。
