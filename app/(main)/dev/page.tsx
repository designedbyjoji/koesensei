// 開發用 UI 測試工具（B）。路由檔只負責掛載，畫面實作在 frontend/singing/DevPage.tsx
import { Suspense } from "react";
import DevPage from "@/frontend/singing/DevPage";
import { PageFallback } from "@/frontend/shared/ui";

export default function Page() {
  return (
    <Suspense fallback={<PageFallback />}>
      <DevPage />
    </Suspense>
  );
}
