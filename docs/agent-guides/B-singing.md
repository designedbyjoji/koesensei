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
| `Recorder.ts`、`wav.ts` | 錄音 → WAV mono 16 kHz |
| `useMicrophone.ts`、`usePitch.ts`、`yin.ts` | 麥克風（已關回音消除與自動增益）、即時 YIN 音高 |
| `PitchRoll.tsx` | canvas 音高捲軸（畫面 5、6、7 共用），自己跑 rAF |
| `DeviceCheck.tsx`、`Countdown.tsx` | 裝置檢查（試錄 3 秒）、3 秒倒數 |

## 現在做到哪裡
畫面 5 的所有按鈕都能用，共用元件都已經被 C（畫面 6）和 D（畫面 1、4、7、9）使用中。

## 待辦（依優先順序）
1. **延遲校正流程**：設定頁有 `<Placeholder owner="B">`（`frontend/practice/SettingsPage.tsx`）。做法建議：播一段固定節拍的伴奏，請使用者跟著拍手或唱「嗒」，偵測 onset 和節拍的平均差，存進 `UserProfile.settings.latencyOffset`（用 D 的 `updateProfile`）。元件寫在你的目錄，例如 `frontend/singing/LatencyCalibration.tsx`，再請 D 掛到設定頁。
2. **伴奏回音偵測**：`DeviceCheck.tsx` 裡的 `TODO(B)`。沒戴耳機時伴奏會被錄進去，試錄時播一小段伴奏，看錄到的訊號和伴奏的相關性。
3. **效能**：唱完一首 4 分鐘的歌不卡頓、不掉音；`PitchRoll` 和音高樣本陣列在長歌時不能越來越慢。
4. 在 Demo 要用的電腦和瀏覽器上實測：伴奏和藍線之間的時間差目標低於 50 毫秒。

## 別人依賴你的東西（不能隨便改）
- `AGENTS.md` §7 列出的每個 hook／元件的參數與回傳值。C 和 D 都在用；要改簽名先告訴我，改完要同步更新 `AGENTS.md` §7。
- `SingingSession`（`contracts/session.ts`）的內容：`latencyOffset`、`playbackRate`、`range`、`guideVocal`。C 靠這些對齊時間。
- `Recorder` 一定輸出 WAV mono 16 kHz（後端只吃 PCM WAV）。

## 驗收標準
- 伴奏和藍線之間聽不出、看不出時間差（目標 < 50 ms，可用拍手測試校正）。
- 做完延遲補償後，C 分析出的節奏不會整體偏早或偏晚。
- 唱完一整首 4 分鐘的歌不卡頓、不掉音。
