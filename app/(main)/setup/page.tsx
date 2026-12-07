// 畫面 4｜唱前設定（D）。路由檔只負責掛載，畫面實作在 frontend/practice/SetupPage.tsx
import { Suspense } from "react";
import SetupPage from "@/frontend/practice/SetupPage";
import { PageFallback } from "@/frontend/shared/ui";

export default function Page() {
  return (
    <Suspense fallback={<PageFallback />}>
      <SetupPage />
    </Suspense>
  );
}
