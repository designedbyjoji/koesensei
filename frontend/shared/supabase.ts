/**
 * 共用的 Supabase 連線（帳號、雲端存檔、錄音）。
 *
 * 有設定 NEXT_PUBLIC_SUPABASE_URL 和 NEXT_PUBLIC_SUPABASE_ANON_KEY（publishable key）時 = 雲端模式：
 * 一定要登入才能用，資料存在使用者自己的帳號。沒設定時維持原本的做法（資料存在瀏覽器，不用登入）。
 * 這兩個值本來就會公開在網頁裡；secret key（service_role）絕對不能放進前端。
 */
"use client";

import { type Session, type SupabaseClient, createClient } from "@supabase/supabase-js";
import { useEffect, useState } from "react";

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/\/+$/, "") ?? "";
const KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ?? "";

/** true = 雲端模式（要登入，資料存 Supabase） */
export const CLOUD = !!(URL && KEY);

/** 錄音放的 Storage bucket（私有，路徑 `<user_id>/<analysisId>`） */
export const RECORDINGS_BUCKET = "recordings";

let client: SupabaseClient | null = null;
export function supabase(): SupabaseClient {
  if (!CLOUD) throw new Error("沒有設定 Supabase（NEXT_PUBLIC_SUPABASE_URL／NEXT_PUBLIC_SUPABASE_ANON_KEY）");
  client ??= createClient(URL, KEY, { auth: { persistSession: true, autoRefreshToken: true } });
  return client;
}

/** 目前的登入狀態；loading = 還在讀瀏覽器裡保存的登入資訊 */
export function useSession(): { session: Session | null; loading: boolean } {
  const [state, setState] = useState<{ session: Session | null; loading: boolean }>({ session: null, loading: CLOUD });
  useEffect(() => {
    if (!CLOUD) return;
    const auth = supabase().auth;
    let alive = true;
    void auth.getSession().then(({ data }) => alive && setState({ session: data.session, loading: false }));
    const { data } = auth.onAuthStateChange((_event, session) => alive && setState({ session, loading: false }));
    return () => {
      alive = false;
      data.subscription.unsubscribe();
    };
  }, []);
  return state;
}

/** Supabase 的錯誤訊息翻成使用者看得懂的中文 */
export function authErrorMessage(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e ?? "");
  if (/invalid login credentials/i.test(msg)) return "Email 或密碼不對";
  if (/already registered|already been registered|user already exists/i.test(msg)) return "這個 Email 已經註冊過了，請直接登入";
  if (/password should be at least|weak password/i.test(msg)) return "密碼至少要 6 個字元";
  if (/invalid email|unable to validate email|email address .* is invalid/i.test(msg)) return "Email 格式不對";
  if (/email not confirmed/i.test(msg)) return "這個帳號還沒完成 Email 確認";
  if (/rate limit|too many/i.test(msg)) return "嘗試太多次了，請稍後再試";
  if (/failed to fetch|network/i.test(msg)) return "連不上伺服器，請檢查網路";
  return msg || "發生錯誤，請再試一次";
}
