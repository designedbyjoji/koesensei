// 畫面 7｜段落練習（D）。路由檔只負責掛載，畫面實作在 frontend/practice/DrillPage.tsx
import { Suspense } from "react";
import DrillPage from "@/frontend/practice/DrillPage";
import { PageFallback } from "@/frontend/shared/ui";

export default function Page() {
  return (
    <Suspense fallback={<PageFallback />}>
      <DrillPage />
    </Suspense>
  );
}
