// 畫面 2｜首頁（D）。路由檔只負責掛載，畫面實作在 frontend/practice/HomePage.tsx
import { Suspense } from "react";
import HomePage from "@/frontend/practice/HomePage";
import { PageFallback } from "@/frontend/shared/ui";

export default function Page() {
  return (
    <Suspense fallback={<PageFallback />}>
      <HomePage />
    </Suspense>
  );
}
