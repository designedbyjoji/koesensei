"use client";

/**
 * 問 AI 教練：根據這次的分析結果回答。回覆可附帶「幫我開始練」動作。
 */
import { Loader2, Send } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { AnalysisResult, ChatMessage, ChatReply } from "@/contracts";
import { Button, cx } from "@/frontend/shared/ui";
import { coachApi } from "./api";

const SUGGESTIONS = ["幫我開始練", "換 key 會比較好嗎？", "長音怎麼撐住？"];

export function CoachChat({ analysis, drillHref }: { analysis: AnalysisResult; drillHref: (sectionId: string) => string }) {
  const router = useRouter();
  const [messages, setMessages] = useState<(ChatMessage & { action?: ChatReply["action"] })[]>([]);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState(false);

  async function send(text: string) {
    if (!text.trim() || pending) return;
    if (text === "幫我開始練" && analysis.recommendedSectionId) {
      router.push(drillHref(analysis.recommendedSectionId));
      return;
    }
    const next = [...messages, { role: "user" as const, content: text }];
    setMessages(next);
    setInput("");
    setPending(true);
    try {
      const reply = await coachApi.chat({ analysis, messages: next.map(({ role, content }) => ({ role, content })) });
      setMessages([...next, { role: "assistant", content: reply.reply, action: reply.action }]);
    } catch (e) {
      setMessages([...next, { role: "assistant", content: `（AI 暫時無法回答：${(e as Error).message}）` }]);
    } finally {
      setPending(false);
    }
  }

  return (
    <aside className="flex h-full flex-col rounded-xl border border-line bg-surface">
      <div className="border-b border-line px-4 py-3 text-sm font-medium">問 AI 教練</div>
      <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-4 text-sm">
        {messages.length === 0 && <div className="text-ink-3">對這次演唱有任何問題都可以問，例如「為什麼副歌那句一直唱不準？」</div>}
        {messages.map((m, i) => (
          <div key={i} className={cx("max-w-[90%] rounded-lg px-3 py-2 leading-relaxed", m.role === "user" ? "self-end bg-ink text-bg" : "bg-surface-2")}>
            {m.content}
            {m.action?.type === "drill" && (
              <Button variant="primary" className="mt-2 px-3 py-1 text-xs" onClick={() => router.push(drillHref(m.action!.sectionId))}>
                幫我開始練
              </Button>
            )}
          </div>
        ))}
        {pending && <Loader2 className="h-4 w-4 animate-spin text-ink-3" />}
        <div className="mt-auto flex flex-wrap gap-2">
          {SUGGESTIONS.map((s) => (
            <button key={s} type="button" onClick={() => send(s)} className="rounded-full border border-line px-3 py-1 text-xs text-ink-2 hover:border-white/25 hover:text-ink">
              {s}
            </button>
          ))}
        </div>
      </div>
      <form
        className="flex gap-2 border-t border-line p-3"
        onSubmit={(e) => {
          e.preventDefault();
          void send(input);
        }}
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="問任何跟這次演唱有關的問題"
          className="min-w-0 flex-1 rounded-lg border border-line bg-bg px-3 py-2 text-sm outline-none focus:border-white/25"
        />
        <Button type="submit" variant="primary" disabled={pending || !input.trim()} aria-label="送出">
          <Send className="h-4 w-4" />
        </Button>
      </form>
    </aside>
  );
}
