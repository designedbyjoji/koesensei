// 畫面 8｜進步紀錄（D）。路由檔只負責掛載，畫面實作在 frontend/practice/ProgressPage.tsx
import { Suspense } from "react";
import ProgressPage from "@/frontend/practice/ProgressPage";
import { PageFallback } from "@/frontend/shared/ui";

export default function Page() {
  return (
    <Suspense fallback={<PageFallback />}>
      <ProgressPage />
    </Suspense>
  );
}
