"use client";

/**
 * 登入／註冊（D）：雲端模式下沒登入時，AuthGate 顯示這個畫面。Email＋密碼。
 */
import { Mic2 } from "lucide-react";
import { useState } from "react";
import { authErrorMessage, supabase } from "@/frontend/shared/supabase";
import { Button, Card, Segmented } from "@/frontend/shared/ui";

type Mode = "signin" | "signup";

export function LoginPage() {
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const auth = supabase().auth;
      const creds = { email: email.trim(), password };
      if (mode === "signin") {
        const { error } = await auth.signInWithPassword(creds);
        if (error) throw error;
      } else {
        const { data, error } = await auth.signUp(creds);
        if (error) throw error;
        // 專案有開「Confirm email」時，註冊後要先去信箱點確認連結
        if (!data.session) setInfo("已寄出確認信，請到信箱點連結後再登入。");
      }
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const input = "w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm outline-none focus:border-white/25";
  return (
    <div className="flex min-h-screen items-center justify-center px-6">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center justify-center gap-2">
          <Mic2 className="h-6 w-6 text-user" />
          <span className="text-lg font-semibold tracking-tight">KoeSensei</span>
        </div>
        <Card>
          <Segmented<Mode>
            value={mode}
            onChange={(m) => {
              setMode(m);
              setError(null);
              setInfo(null);
            }}
            options={[
              { value: "signin", label: "登入" },
              { value: "signup", label: "註冊" },
            ]}
          />
          <form onSubmit={submit} className="mt-5 flex flex-col gap-3">
            <label className="flex flex-col gap-1.5 text-xs text-ink-3">
              Email
              <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={input} />
            </label>
            <label className="flex flex-col gap-1.5 text-xs text-ink-3">
              密碼{mode === "signup" && "（至少 6 個字元）"}
              <input
                type="password"
                required
                minLength={6}
                autoComplete={mode === "signin" ? "current-password" : "new-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={input}
              />
            </label>
            {error && <p className="text-sm text-fail">{error}</p>}
            {info && <p className="text-sm text-hit">{info}</p>}
            <Button type="submit" variant="primary" disabled={busy} className="mt-1">
              {busy ? "請稍候…" : mode === "signin" ? "登入" : "建立帳號"}
            </Button>
          </form>
        </Card>
        <p className="mt-4 text-center text-xs leading-relaxed text-ink-3">
          你的練習紀錄、報告和錄音會存在你的帳號，只有你看得到。
        </p>
      </div>
    </div>
  );
}
