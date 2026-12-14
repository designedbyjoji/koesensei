"use client";

/**
 * 分析報告上方的「AI 總結」：請 LLM 用白話整理這次最重要的一件事。
 * 每份報告只問一次，結果存在 localStorage；沒有 key 或呼叫失敗時只顯示一行提示，不重複列出下面的重點。
 */
import { Loader2, Sparkles } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { AnalysisResult, SongData } from "@/contracts";
import { Card } from "@/frontend/shared/ui";
import { AI_PROVIDERS, type AiProvider } from "./aiCoach";
import { modelLabel } from "./AiSettingsForm";
import { askCoach } from "./api";

// 不要含「練／開始／幫我」，否則會附上「幫我開始練」按鈕（報告頁已經有）
const QUESTION = "用白話整理這次演唱最重要的一件事，以及下一步該做什麼。";
const STORE_KEY = "koe:aiSummary";
const KEEP = 30;

interface Summary {
  text: string;
  model?: string;
  provider?: AiProvider;
}
type State = { status: "loading"; partial?: string } | { status: "done"; summary: Summary } | { status: "unavailable"; notice: string | null };

function readCache(): Record<string, Summary & { at: number }> {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY) ?? "{}");
  } catch {
    return {};
  }
}

function writeCache(id: string, summary: Summary) {
  const entries = Object.entries({ ...readCache(), [id]: { ...summary, at: Date.now() } })
    .sort(([, a], [, b]) => b.at - a.at)
    .slice(0, KEEP);
  localStorage.setItem(STORE_KEY, JSON.stringify(Object.fromEntries(entries)));
}

export function AiSummary({ analysis, song }: { analysis: AnalysisResult; song: SongData }) {
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    const cached = readCache()[analysis.id];
    (cached
      ? Promise.resolve<State>({ status: "done", summary: cached })
      : askCoach({ analysis, song, messages: [{ role: "user", content: QUESTION }] }, (partial) => {
          if (!cancelled) setState({ status: "loading", partial });
        }).then<State>((a) => {
          if (a.source !== "ai") return { status: "unavailable", notice: a.notice };
          const summary = { text: a.reply, model: a.model, provider: a.provider };
          writeCache(analysis.id, summary);
          return { status: "done", summary };
        })
    )
      .catch((): State => ({ status: "unavailable", notice: null }))
      .then((s) => !cancelled && setState(s));
    return () => {
      cancelled = true;
    };
    // 同一份報告只問一次；使用者之後否定重點不會重問
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analysis.id]);

  if (state.status === "unavailable") {
    return (
      <p className="mt-4 flex items-center gap-1.5 text-xs text-ink-3">
        <Sparkles className="h-3 w-3" />
        到<Link href="/settings" className="text-user hover:underline">設定</Link>填入免費的 Gemini 或 Groq API key，這裡會顯示 AI 的白話總結。
      </p>
    );
  }

  return (
    <Card className="mt-4">
      <div className="mb-2 flex items-center gap-1.5 text-xs text-ink-3">
        <Sparkles className="h-3.5 w-3.5 text-user" />
        <span className="font-medium text-ink-2">AI 總結</span>
        {state.status === "done" && state.summary.provider && (
          <span>
            ・{AI_PROVIDERS[state.summary.provider].label === "Claude" ? "Claude " : ""}
            {modelLabel(state.summary.model)}
          </span>
        )}
      </div>
      {state.status === "loading" && state.partial ? (
        <p className="text-sm leading-relaxed whitespace-pre-wrap">{state.partial}</p>
      ) : state.status === "loading" ? (
        <div className="flex items-center gap-2 text-sm text-ink-3">
          <Loader2 className="h-4 w-4 animate-spin" />
          AI 正在整理這次的演唱…
        </div>
      ) : (
        <p className="text-sm leading-relaxed whitespace-pre-wrap">{state.summary.text}</p>
      )}
    </Card>
  );
}
