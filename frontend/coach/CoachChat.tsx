"use client";

/**
 * 問 AI 教練：根據這次的分析結果回答。回覆可附帶「幫我開始練」動作。
 * 先問 LLM（/api/ai/coach）。沒有 key 或 key 無效時不回答，提醒去填 key（可以直接在這裡填，再按重送）；
 * 其他失敗（沒網路、額度用完）時改用內建建議，並說明原因。
 */
import { KeyRound, Loader2, RotateCcw, Send, Settings2, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { AnalysisResult, ChatMessage, SongData } from "@/contracts";
import { Button, cx } from "@/frontend/shared/ui";
import { AI_PROVIDERS, LIMITS } from "./aiCoach";
import { AiSettingsForm, modelLabel } from "./AiSettingsForm";
import { useAiSettings } from "./aiSettings";
import { type CoachAnswer, askCoach } from "./api";

const SUGGESTIONS = ["幫我開始練", "換 key 會比較好嗎？", "長音怎麼撐住？"];

type Message = ChatMessage & Partial<Pick<CoachAnswer, "action" | "source" | "notice" | "model" | "provider" | "retryable" | "needsKey">>;

export function CoachChat({
  analysis,
  song,
  drillHref,
}: {
  analysis: AnalysisResult;
  song: SongData | null;
  drillHref: (sectionId: string) => string;
}) {
  const router = useRouter();
  const settings = useAiSettings();
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState(false);
  const [showSettings, setShowSettings] = useState(false);

  async function send(text: string, history: Message[] = messages) {
    if (!text.trim() || pending) return;
    if (text === "幫我開始練" && analysis.recommendedSectionId) {
      router.push(drillHref(analysis.recommendedSectionId));
      return;
    }
    const next: Message[] = [...history, { role: "user", content: text }];
    setMessages(next);
    setInput("");
    setPending(true);
    try {
      // 「請先填 key」的提醒不是對話內容，不送給 AI
      const history = next.filter((m) => !m.needsKey).map(({ role, content }) => ({ role, content }));
      const answer = await askCoach({ analysis, song, messages: history }, (text) =>
        setMessages([...next, { role: "assistant", content: text }]),
      );
      setMessages([...next, { role: "assistant", content: answer.reply, ...answer }]);
    } catch (e) {
      setMessages([...next, { role: "assistant", content: `（AI 暫時無法回答：${(e as Error).message}）`, source: "template" }]);
    } finally {
      setPending(false);
    }
  }

  return (
    <aside className="flex h-full flex-col rounded-xl border border-line bg-surface">
      <div className="flex items-center gap-2 border-b border-line px-4 py-3">
        <span className="text-sm font-medium">問 AI 教練</span>
        <span className="text-xs text-ink-3">{modelLabel(settings.model)}</span>
        <button
          type="button"
          onClick={() => setShowSettings((v) => !v)}
          aria-expanded={showSettings}
          aria-label="AI 設定"
          className={cx("ml-auto rounded-md p-1 text-ink-3 hover:text-ink", showSettings && "bg-surface-2 text-ink")}
        >
          <Settings2 className="h-4 w-4" />
        </button>
      </div>

      {showSettings && (
        <div className="border-b border-line p-4">
          <AiSettingsForm />
        </div>
      )}

      <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-4 text-sm">
        {messages.length === 0 && <div className="text-ink-3">對這次演唱有任何問題都可以問，例如「為什麼副歌那句一直唱不準？」</div>}
        {messages.map((m, i) =>
          m.needsKey ? (
            <NeedsKeyCard
              key={i}
              notice={m.notice}
              onOpenSettings={() => setShowSettings(true)}
              onRetry={
                i === messages.length - 1 && messages[i - 1]?.role === "user"
                  ? () => void send(messages[i - 1].content, messages.slice(0, i - 1))
                  : undefined
              }
              pending={pending}
            />
          ) : (
          <div key={i} className={cx("flex max-w-[90%] flex-col gap-1", m.role === "user" ? "self-end" : "self-start")}>
            <div className={cx("rounded-lg px-3 py-2 leading-relaxed whitespace-pre-wrap", m.role === "user" ? "bg-ink text-bg" : "bg-surface-2")}>
              {m.content}
              {m.action?.type === "drill" && (
                <Button variant="primary" className="mt-2 px-3 py-1 text-xs" onClick={() => router.push(drillHref(m.action!.sectionId))}>
                  幫我開始練
                </Button>
              )}
            </div>
            {m.role === "assistant" && m.source && (
              <div className="flex items-center gap-1 px-1 text-[11px] text-ink-3">
                {m.source === "ai" ? (
                  <>
                    <Sparkles className="h-3 w-3" />
                    {m.provider && !modelLabel(m.model).includes(AI_PROVIDERS[m.provider].label) && `${AI_PROVIDERS[m.provider].label} `}
                    {modelLabel(m.model)}
                  </>
                ) : (
                  "內建建議"
                )}
              </div>
            )}
            {m.notice && <div className="px-1 text-[11px] text-warn">{m.notice}</div>}
            {m.retryable && i === messages.length - 1 && messages[i - 1]?.role === "user" && (
              <button
                type="button"
                disabled={pending}
                onClick={() => void send(messages[i - 1].content, messages.slice(0, i - 1))}
                className="flex items-center gap-1 self-start px-1 text-[11px] text-user hover:underline disabled:opacity-40"
              >
                <RotateCcw className="h-3 w-3" />
                重送
              </button>
            )}
          </div>
          ),
        )}
        {pending && messages.at(-1)?.role === "user" && <Loader2 className="h-4 w-4 animate-spin text-ink-3" />}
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
          maxLength={LIMITS.userChars}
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

/** 沒有 key 或 key 無效：AI 不回答，提醒去填 key，填好後可以重送 */
function NeedsKeyCard({
  notice,
  onOpenSettings,
  onRetry,
  pending,
}: {
  notice?: string | null;
  onOpenSettings: () => void;
  onRetry?: () => void;
  pending: boolean;
}) {
  return (
    <div className="flex max-w-[90%] flex-col gap-2 self-start rounded-lg border border-warn/40 px-3 py-2">
      <div className="flex items-start gap-2 text-warn">
        <KeyRound className="mt-0.5 h-4 w-4 shrink-0" />
        <span className="leading-relaxed">{notice}</span>
      </div>
      <div className="flex gap-2">
        <Button className="px-3 py-1 text-xs" onClick={onOpenSettings}>
          填 AI key
        </Button>
        {onRetry && (
          <Button className="px-3 py-1 text-xs" disabled={pending} onClick={onRetry}>
            <RotateCcw className="h-3 w-3" />
            重送
          </Button>
        )}
      </div>
    </div>
  );
}
