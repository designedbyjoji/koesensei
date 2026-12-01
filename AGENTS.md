cd koesensei
cat << 'EOF' > AGENTS.md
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
EOF