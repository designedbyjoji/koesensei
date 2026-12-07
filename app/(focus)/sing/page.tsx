// 畫面 5｜完整演唱（B）— 隱藏左側選單。路由檔只負責掛載，畫面實作在 frontend/singing/SingPage.tsx
import { Suspense } from "react";
import SingPage from "@/frontend/singing/SingPage";
import { PageFallback } from "@/frontend/shared/ui";

export default function Page() {
  return (
    <Suspense fallback={<PageFallback />}>
      <SingPage />
    </Suspense>
  );
}
