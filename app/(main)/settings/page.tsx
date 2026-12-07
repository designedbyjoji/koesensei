// 畫面 9｜設定（D）。路由檔只負責掛載，畫面實作在 frontend/practice/SettingsPage.tsx
import { Suspense } from "react";
import SettingsPage from "@/frontend/practice/SettingsPage";
import { PageFallback } from "@/frontend/shared/ui";

export default function Page() {
  return (
    <Suspense fallback={<PageFallback />}>
      <SettingsPage />
    </Suspense>
  );
}
