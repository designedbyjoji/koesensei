"use client";

/**
 * 帳號（D）：雲端模式下，沒登入只看得到登入畫面；登入後先讀完這個帳號的資料才顯示頁面。
 * 沒設定 Supabase 時什麼都不做（資料照舊存在瀏覽器）。掛在 app/layout.tsx。
 */
import { CloudOff, LogOut } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { setAiSettings } from "@/frontend/coach/aiSettings";
import { CLOUD, supabase, useSession } from "@/frontend/shared/supabase";
import { Button } from "@/frontend/shared/ui";
import { LoginPage } from "./LoginPage";
import { endCloudSession, flushCloudSync, retryCloudSync, startCloudSession, useCloudStatus } from "./store";

export function AuthGate({ children }: { children: ReactNode }) {
  return CLOUD ? <CloudGate>{children}</CloudGate> : <>{children}</>;
}

function CloudGate({ children }: { children: ReactNode }) {
  const { session, loading } = useSession();
  const userId = session?.user.id ?? null;

  // 登出（或登入過期）時清掉記憶體裡的資料
  useEffect(() => {
    if (!userId) endCloudSession();
  }, [userId]);

  // 網路恢復時把沒存到的改動補上傳
  useEffect(() => {
    window.addEventListener("online", retryCloudSync);
    return () => window.removeEventListener("online", retryCloudSync);
  }, []);

  if (loading) return <Splash>載入中…</Splash>;
  if (!userId) return <LoginPage />;
  // 換帳號時整個重來，不會先顯示上一個帳號的狀態
  return (
    <AccountData key={userId} userId={userId}>
      {children}
    </AccountData>
  );
}

/** 讀完這個帳號的資料才顯示頁面 */
function AccountData({ userId, children }: { userId: string; children: ReactNode }) {
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    startCloudSession(userId)
      .then(() => alive && setLoaded(true))
      .catch((e) => alive && setError(e));
    return () => {
      alive = false;
    };
  }, [userId, attempt]);

  if (loaded) return <>{children}</>;
  if (error)
    return (
      <Splash>
        <p className="text-fail">讀取你的資料失敗：{error instanceof Error ? error.message : String(error)}</p>
        <div className="mt-4 flex justify-center gap-2">
          <Button
            onClick={() => {
              setError(null);
              setAttempt((n) => n + 1);
            }}
          >
            重試
          </Button>
          <Button variant="ghost" onClick={() => void signOut()}>
            登出
          </Button>
        </div>
      </Splash>
    );
  return <Splash>讀取你的資料…</Splash>;
}

function Splash({ children }: { children: ReactNode }) {
  return <div className="flex min-h-screen items-center justify-center px-6 text-center text-sm text-ink-3">{children}</div>;
}

/** 登出：先等改動上傳完，再清掉這台裝置上跟這個帳號有關的東西（含 AI 的 API key） */
export async function signOut() {
  await flushCloudSync();
  setAiSettings({ apiKeys: {} });
  localStorage.removeItem("koe:aiSummary");
  await supabase().auth.signOut();
}

/** 左側選單底部：登入的帳號、儲存狀態、登出 */
export function AccountBox() {
  const { session } = useSession();
  const status = useCloudStatus();
  if (!CLOUD || !session) return null;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="truncate text-xs text-ink-2" title={session.user.email ?? ""}>
        {session.user.email}
      </div>
      {status.error ? (
        <button type="button" onClick={retryCloudSync} className="flex items-center gap-1 text-left text-warn hover:underline" title={status.error}>
          <CloudOff className="h-3 w-3" />
          儲存失敗，按這裡重試
        </button>
      ) : (
        <span>{status.pending ? "儲存中…" : "已存到你的帳號"}</span>
      )}
      <button type="button" onClick={() => void signOut()} className="flex items-center gap-1 text-left text-ink-3 hover:text-ink">
        <LogOut className="h-3 w-3" />
        登出
      </button>
    </div>
  );
}
