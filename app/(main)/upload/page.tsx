// 畫面 3｜上傳歌曲（A）。路由檔只負責掛載，畫面實作在 frontend/song/UploadPage.tsx
import { Suspense } from "react";
import UploadPage from "@/frontend/song/UploadPage";
import { PageFallback } from "@/frontend/shared/ui";

export default function Page() {
  return (
    <Suspense fallback={<PageFallback />}>
      <UploadPage />
    </Suspense>
  );
}
