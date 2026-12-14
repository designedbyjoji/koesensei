"use client";

/**
 * 問 AI 教練的設定表單：模型、各供應商的 API key。聊天面板和設定頁共用。
 */
import { KeyRound } from "lucide-react";
import { useState } from "react";
import { Button } from "@/frontend/shared/ui";
import { AI_MODELS, AI_PROVIDERS, type AiModelChoice, type AiProvider, PROVIDER_IDS, isAiModel } from "./aiCoach";
import { setAiKey, setAiSettings, useAiSettings } from "./aiSettings";

export const modelLabel = (id: string | undefined) =>
  id === "auto" ? "自動" : (AI_MODELS.find((m) => id?.startsWith(m.id))?.label ?? id ?? "AI");

export function AiSettingsForm() {
  const { model } = useAiSettings();
  return (
    <div className="flex flex-col gap-3 text-sm">
      <label className="flex flex-col gap-1.5">
        <span className="text-xs text-ink-3">模型</span>
        <select
          value={model}
          onChange={(e) => isAiModel(e.target.value) && setAiSettings({ model: e.target.value as AiModelChoice })}
          className="rounded-lg border border-line bg-bg px-3 py-2 text-sm outline-none focus:border-white/25"
        >
          <option value="auto">自動（有 Claude 的 key 用 Claude，否則用免費的 Gemini、Groq）</option>
          {PROVIDER_IDS.map((p) => (
            <optgroup key={p} label={`${AI_PROVIDERS[p].label}${AI_PROVIDERS[p].free ? "（免費額度）" : "（付費）"}`}>
              {AI_MODELS.filter((m) => m.provider === p).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}・{m.hint}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <div className="flex flex-col gap-2">
        <span className="flex items-center gap-1 text-xs text-ink-3">
          <KeyRound className="h-3 w-3" />
          你的 API key（要用 AI 至少填一個）
        </span>
        {PROVIDER_IDS.map((p) => (
          <KeyField key={p} provider={p} />
        ))}
      </div>
      <p className="text-xs leading-relaxed text-ink-3">
        網站不提供 API key，沒填時改用內建建議。Gemini、Groq 可以免費申請，不用信用卡。key 只存在這台裝置的瀏覽器，提問時經過本站伺服器轉給該供應商，伺服器不會保存。
        免費額度的供應商可能會用對話內容改進他們的產品，不要輸入私人資料。
      </p>
    </div>
  );
}

function KeyField({ provider }: { provider: AiProvider }) {
  const saved = useAiSettings().apiKeys[provider] ?? "";
  const [draft, setDraft] = useState(saved);
  const info = AI_PROVIDERS[provider];
  const id = `koe-ai-key-${provider}`;
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        setAiKey(provider, draft);
      }}
    >
      <label htmlFor={id} className="w-24 shrink-0 text-xs text-ink-2">
        {info.label}
        <span className="block text-[11px] text-ink-3">
          {info.free ? "免費" : "付費"}
          {info.keyUrl && (
            <>
              ・
              <a href={info.keyUrl} target="_blank" rel="noreferrer" className="text-user hover:underline">
                申請
              </a>
            </>
          )}
        </span>
      </label>
      <input
        id={id}
        type="password"
        autoComplete="off"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder={saved ? "已儲存" : "貼上 API key"}
        className="min-w-0 flex-1 rounded-lg border border-line bg-bg px-3 py-1.5 text-sm outline-none focus:border-white/25"
      />
      {saved && draft.trim() === saved ? (
        <Button
          type="button"
          className="px-3 py-1.5 text-xs"
          onClick={() => {
            setDraft("");
            setAiKey(provider, "");
          }}
        >
          清除
        </Button>
      ) : (
        <Button type="submit" disabled={!draft.trim()} className="px-3 py-1.5 text-xs">
          儲存
        </Button>
      )}
    </form>
  );
}
