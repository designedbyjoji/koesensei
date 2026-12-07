// 畫面 1｜音域測試（D）— 首次使用，隱藏左側選單。路由檔只負責掛載，畫面實作在 frontend/practice/OnboardingPage.tsx
import { Suspense } from "react";
import OnboardingPage from "@/frontend/practice/OnboardingPage";
import { PageFallback } from "@/frontend/shared/ui";

export default function Page() {
  return (
    <Suspense fallback={<PageFallback />}>
      <OnboardingPage />
    </Suspense>
  );
}
