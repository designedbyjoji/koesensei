
# KoeSensei — 專案開發與設計規範 (AGENTS.md)

## 1. 產品定位
KoeSensei 是一款專為無樂理基礎大眾設計的 AI 練唱協作 Web App，核心特色為「日 K 式即時音準軌跡」、「白話文發聲指導」與「弱段連續三次達標特訓迴圈」。

## 2. 技術棧與環境邊界
- **Framework**: Next.js (App Router), TypeScript, Tailwind CSS
- **UI/Icons**: Lucide React（嚴禁引入風格不一致的卡通插畫或雜亂貼圖）
- **架構原則**: 嚴禁擅自重構既有目錄結構或更動全域樣式設定；修改跨檔案邏輯前須先列出影響範圍並確認。

## 3. 視覺設計系統 (Dark Audio Studio)
- **主背景色 (Background)**: `#0B0F19`（深邃黑藍）
- **卡片與面板 (Surface)**: `#141B2D`，搭配 `1px solid rgba(255, 255, 255, 0.08)` 細邊框與 `rounded-xl` 圓角
- **語意狀態色 (Semantic Colors)**:
  - 音準達標 (Hit / Pass): `#10B981` (Emerald Green)
  - 使用者即時音高 (User Pitch): `#3B82F6` (Electric Blue)
  - 偏低／需修正警告 (Warning / Flat): `#F59E0B` (Amber)
  - 原曲基準音高條 (Reference): `rgba(255, 255, 255, 0.22)`
- **排版與字體**: 繁體中文優先使用 `Noto Sans TC`、英文與數據使用 `Inter`，維持高對比與充足留白，禁止大段純文字說明。

## 4. 核心 9 畫面導航結構
- 左側固定導航欄：首頁 (`/`), 上傳歌曲 (`/upload`), 進步紀錄 (`/progress`), 設定 (`/settings`)
- 核心練習閉環：唱前設定 (`/setup`) -> 完整演唱 (`/sing`) -> 分析報告 (`/report`) -> 段落特訓 (`/drill`)

## 10. D 角色：頁面、路由與儲存

### 已實作頁面
- `/`：首頁（畫面 2），歌曲列表與今日練習（示範資料）
- `/onboarding`：音域測試（畫面 1），音高目前為 stub
- `/songs/[id]/setup`：唱前設定（畫面 4）
- `/songs/[id]/practice`：段落練習（畫面 7）
- `/progress`：進步紀錄（畫面 8）
- `/settings`：設定（畫面 9）

> 注意：以上路由為 D 目前的實際實作。第 4 節的路由（`/setup`、`/sing` 等）尚未統一，待團隊決定後再調整。

### 共用型別與儲存
- `lib/types.ts`：`UserProfile`、`PracticeRecord`、`Note`
- `lib/storage.ts`：`load(key, fallback)` / `save(key, value)`，所有鍵值自動加上前綴 `koesensei:`

### localStorage 鍵值
- `koesensei:profile`
- `koesensei:setup:<songId>`
- `koesensei:practice:<songId>:<sectionId>`
- `koesensei:notes:<songId>`

### 待替換的 stub
- `lib/stubs/usePitch.ts`：替換為 B 的 `usePitch`
- `lib/stubs/audio-stubs.ts`：DeviceCheck、AudioPlayer 由 B 提供；KeyRecommendation 由 C 提供
- `lib/stubs/scoring-stub.ts`：替換為 C 的即時評分函式