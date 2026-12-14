"use client";

/**
 * 左側固定導航欄 + 內容區（D 維護）。畫面 5（/sing）與畫面 1（/onboarding）不使用，見 app/(focus)。
 */
import { Home, LineChart, Mic2, Settings, Upload } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { AccountBox } from "@/frontend/practice/AuthGate";
import { USE_MOCK } from "./config";
import { CLOUD } from "./supabase";
import { cx } from "./ui";

const NAV = [
  { href: "/", label: "首頁", icon: Home },
  { href: "/upload", label: "上傳歌曲", icon: Upload },
  { href: "/progress", label: "進步紀錄", icon: LineChart },
  { href: "/settings", label: "設定", icon: Settings },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 flex h-screen w-56 shrink-0 flex-col border-r border-line px-3 py-5">
        <Link href="/" className="mb-8 flex items-center gap-2 px-3">
          <Mic2 className="h-5 w-5 text-user" />
          <span className="font-semibold tracking-tight">KoeSensei</span>
        </Link>
        <nav className="flex flex-col gap-1">
          {NAV.map(({ href, label, icon: Icon }) => {
            const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                className={cx(
                  "flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",
                  active ? "bg-surface text-ink" : "text-ink-2 hover:bg-white/5 hover:text-ink",
                )}
              >
                <Icon className="h-4 w-4" />
                {label}
              </Link>
            );
          })}
        </nav>
        <div className="mt-auto px-3 text-[11px] text-ink-3">
          {CLOUD ? <AccountBox /> : USE_MOCK ? "Mock 模式（不需後端）" : "已連接後端"}
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-10 py-8">{children}</main>
    </div>
  );
}
