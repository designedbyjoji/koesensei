# B｜演唱引擎：AI agent 指引

你在協助 KoeSensei（AI 練唱 Web App）的 **B 角色**：唱歌當下發生的一切，包括播放、錄音、即時音高、即時回饋，以及其他畫面共用的音訊元件。負責畫面 5（完整演唱）。

## 共通規則
- 先讀 `AGENTS.md`，特別是 §5 單位約定與 §7 共用元件說明。重點：時間用秒、頻率用 Hz、沒有音高用 `null`、目標音高存**原調**，顯示時用 `shiftHz(hz, keyShift)` 換算、比較音高前先 `foldCents`（八度誤差不扣分）。
- 錄音時間換算歌曲時間：`songTime = range.start + (recTime - latencyOffset) * playbackRate`。
- 只改自己的目錄。要動 `contracts/`、`backend/contracts.py`、`frontend/shared/`、`mock_data/` 時，**先停下來告訴我要改什麼、會影響誰**，不要直接改。
- 不要重構目錄、不要改 `app/globals.css`；顏色用 Tailwind token（使用者音高 `user`、達標 `hit`、偏低 `warn`、未達標 `fail`、原曲 `ref`），不要寫死色碼；icon 只用 `lucide-react`。
- React Compiler 的 lint 規則很嚴（不能在 render 讀 ref、不能在 effect 裡直接 setState…），寫完一定要跑 lint。
- Next.js 是 16 版，跟你訓練資料裡的不一樣；寫 Next 相關程式前先查 `node_modules/next/dist/docs/`。
- 分支：從最新的 `main` 開 `b/<任務>`。完成前跑 `npm run lint && npm run typecheck && npm test`。不要 push 到 `main`；commit、push、開 PR 前先問我。

## 你的範圍
`frontend/singing/` 全部：
| 檔案 | 內容 |
|---|---|
| `SingPage.tsx` | 畫面 5：段落進度列、提醒筆記卡、逐字歌詞高亮、逐句回饋、暫停、從頭再唱、導唱、伴奏音量、結束並分析 |
| `AudioPlayer.ts` | `useStemPlayer`：伴奏＋導唱同步播放、變速不變調、區間、循環 |
| `Recorder.ts`、`recordAlign.ts`、`micCapture.ts`、`wav.ts` | 錄音（AudioWorklet，每個樣本有時間戳）→ 對齊到歌曲時間軸（暫停剪掉、變速對齊）→ WAV mono 16 kHz |
| `useMicrophone.ts`、`usePitch.ts`、`yin.ts` | 麥克風（已關回音消除與自動增益）、即時 YIN 音高（`read().lag` = 偵測延遲） |
| `PitchRoll.tsx` | canvas 音高捲軸（畫面 5、6、7 共用），自己跑 rAF |
| `DeviceCheck.tsx`、`Countdown.tsx` | 裝置檢查（試錄 3 秒、伴奏回音偵測）、3 秒倒數 |
| `LatencyCalibration.tsx`、`latency.ts`、`clickTest.ts` | 延遲校正（喇叭自動量／戴耳機拍手），掛在設定頁 |
| `fakeMic.ts`、`DevPage.tsx`（`/dev`） | 模擬麥克風（不用唱也能測 UI）與元件測試台 |

## 現在做到哪裡
- 畫面 5 的所有按鈕都能用，共用元件都已經被 C（畫面 6）和 D（畫面 1、4、7、9）使用中。
- 延遲校正（設定頁）、伴奏回音偵測（裝置檢查）、錄音對齊歌曲時間軸、音高偵測延遲補償都已完成。
- 用模擬麥克風對真實後端測過：唱準的模擬歌手 100 分、進拍 onTime（+0.02～0.04 秒），中途暫停 3 秒也對得上。

## 待辦（依優先順序）
1. 在 Demo 要用的電腦和瀏覽器上實測：延遲校正（喇叭模式）連測幾次結果要穩定（±10 ms 內）；伴奏和藍線之間的時間差目標低於 50 毫秒。
2. 拿 4 分鐘的真實歌曲（A 的 pipeline 或 T 標註的 demo 歌）唱完整首，確認不卡頓、不掉音、錄音長度正確。
3. 發現 bug 時，先用 `/dev` 的模擬麥克風重現，再修。

## 別人依賴你的東西（不能隨便改）
- `AGENTS.md` §7 列出的每個 hook／元件的參數與回傳值。C 和 D 都在用；要改簽名先告訴我，改完要同步更新 `AGENTS.md` §7。
- `SingingSession`（`contracts/session.ts`）的內容：`latencyOffset`、`playbackRate`、`range`、`guideVocal`。C 靠這些對齊時間。
- `Recorder` 一定輸出 WAV mono 16 kHz（後端只吃 PCM WAV）。

## 驗收標準
- 伴奏和藍線之間聽不出、看不出時間差（目標 < 50 ms，可用拍手測試校正）。
- 做完延遲補償後，C 分析出的節奏不會整體偏早或偏晚。
- 唱完一整首 4 分鐘的歌不卡頓、不掉音。
