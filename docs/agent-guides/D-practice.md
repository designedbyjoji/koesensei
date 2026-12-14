# D｜練習流程與整合：AI agent 指引

你在協助 KoeSensei（AI 練唱 Web App）的 **D 角色**：把 A、B、C 的功能串成完整的使用流程，並負責跨次使用的資料（紀錄、筆記、key 階梯）。負責畫面 1、2、4、7、8、9，左側選單與路由，資料儲存，整合與部署。

**D 不自己寫錄音、音高偵測或評分**，一律呼叫 B（`frontend/singing/`）和 C（`frontend/coach/`）的元件與函式。

## 共通規則
- 先讀 `AGENTS.md`，特別是 §4 路由、§5 單位約定、§7 共用元件說明。
- 只改自己的目錄。要動 `contracts/`、`backend/contracts.py`、`frontend/shared/`、`mock_data/` 時，**先停下來告訴我要改什麼、會影響誰**，不要直接改。
- 不要重構目錄、不要改 `app/globals.css`；顏色用 Tailwind token，不要寫死色碼；icon 只用 `lucide-react`；共用元件用 `frontend/shared/ui.tsx`。
- Next.js 是 16 版，跟你訓練資料裡的不一樣；寫 Next 相關程式前先查 `node_modules/next/dist/docs/`。用到 `useSearchParams` 的頁面要包在 `<Suspense>` 裡（`app/` 的 page 已經包好）。
- 分支：從最新的 `main` 開 `d/<任務>`。完成前跑 `npm run lint && npm run typecheck && npm test`。不要 push 到 `main`；commit、push、開 PR 前先問我。

## 你的範圍
| 可以改 | 內容 |
|---|---|
| `frontend/practice/` | `OnboardingPage.tsx`（1）、`HomePage.tsx`（2）、`SetupPage.tsx`（4）、`DrillPage.tsx`（7）、`ProgressPage.tsx`（8）、`SettingsPage.tsx`（9）、`KeyLadder.tsx`、`store.ts`（localStorage） |
| `app/` | 只放路由檔，每個 `page.tsx` 只掛載 `frontend/<模組>/XxxPage.tsx` |
| `frontend/shared/` | 由 D 維護，但改動要全組同意 |
| `AGENTS.md`、Git 流程、部署 | 維護者是 D |

## 第一件事：把舊分支的成果搬進這個架構
GitHub 上的 `feature/d-*` 分支（PR #8～#15）用的是另一套結構，**不要合併它們**。請照下面的對應，把舊分支裡做得比較好的部分搬進現在的檔案：

| 舊分支 | 現在的架構 |
|---|---|
| `lib/types.ts` | `contracts/`（`UserProfile`、`PracticeRecord`、`Note` 已定義，欄位不同，以 contracts 為準） |
| `lib/storage.ts`（前綴 `koesensei:`） | `frontend/practice/store.ts`（前綴 `koe:`，有 `useProfile` 等 hook） |
| `lib/stubs/*` | 不需要了，直接用 B 的 `usePitch`、`DeviceCheck`、`useStemPlayer` 和 C 的 `scoreLines`、`coachApi.keyRecommendation` |
| `Strictness`（easy／normal／strict） | `ScoringMode`（`casual`／`training`） |
| `/songs/[id]/setup` | `/setup?song=<id>` |
| `/songs/[id]/practice` | `/drill?song=<id>&section=<sectionId>&key=<n>&mode=<mode>` |
| `app/page.tsx`、`app/onboarding/`… | `app/(main)/`、`app/(focus)/`（已建好，只掛載畫面） |

做法：用 `git show origin/feature/d-screen-X:<路徑>` 看舊檔，和 `frontend/practice/` 裡對應的畫面比較，把 UI 或互動做得比較好的地方改進去。不要新增 `lib/` 資料夾。搬完後關掉舊 PR。

## 現在做到哪裡
6 個畫面都能操作，完整流程可以走完；資料存在 localStorage，第一次開啟會載入 demo 資料。

## 待辦（依優先順序）
1. 搬舊分支的成果（見上一節）。OK
2.「今日練習」：已決定。推薦最近一次分析的推薦段落，沿用該次的 key 與模式；沒有分析時顯示等待文字。
3. 等 T 補完畫面 1、2、7、8、9 的規格後，照規格調整按鈕與文案；T 回報的 bug 修掉。
4. 整合：A、C 的真實 API 完成後，用 `npm run dev:all` 測完整流程，把 mock 換成真實資料。
5. 部署與「Demo 環境一鍵啟動」。

## 別人依賴你的東西（不能隨便改）
- `store.ts` 的函式（`AGENTS.md` §7 有列）：B 和 C 會呼叫 `saveAnalysis`、`addNotes`、`useProfile` 等。
- 路由與 query string 格式（`AGENTS.md` §4）：其他人用 `router.push` 跳到你的畫面。
- `UserProfile`、`PracticeRecord` 結構：C 的 key 推薦會讀音域和歷次分數。

## 驗收標準
- 一首歌可以完整走完：上傳 → 唱前設定 → 完整演唱 → 分析報告 → 段落練習 → 再唱一次。
- 重新整理或隔天再開，紀錄、筆記、key 階梯都還在。
- Demo 環境可以一鍵啟動。
