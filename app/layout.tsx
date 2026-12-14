import type { Metadata } from "next";
import { Inter, Noto_Sans_TC } from "next/font/google";
import { AuthGate } from "@/frontend/practice/AuthGate";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const notoTC = Noto_Sans_TC({ variable: "--font-noto-tc", weight: ["400", "500", "700"], preload: false });

export const metadata: Metadata = {
  title: "KoeSensei｜AI 音準教練",
  description: "用自己想唱的歌，知道哪一段出問題，並且練到改善為止。",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="zh-Hant-TW" className={`${inter.variable} ${notoTC.variable} h-full antialiased`}>
      <body className="min-h-full">
        <AuthGate>{children}</AuthGate>
      </body>
    </html>
  );
}
