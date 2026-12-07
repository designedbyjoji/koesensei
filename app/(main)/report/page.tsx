// 畫面 6｜分析報告（C）。路由檔只負責掛載，畫面實作在 frontend/coach/ReportPage.tsx
import { Suspense } from "react";
import ReportPage from "@/frontend/coach/ReportPage";
import { PageFallback } from "@/frontend/shared/ui";

export default function Page() {
  return (
    <Suspense fallback={<PageFallback />}>
      <ReportPage />
    </Suspense>
  );
}
