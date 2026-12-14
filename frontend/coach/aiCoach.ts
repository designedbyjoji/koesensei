/**
 * 問 AI 教練：前端與 API route（app/api/ai/coach）共用的型別與工具。
 * 這個檔案不能 import 只在伺服器能用的東西（fs、SDK），因為瀏覽器端也會用到。
 *
 * 規則跟 backend/coach/llm.py 一樣：分析資料不含逐 frame 音高，只留沒被使用者否定的重點；
 * 使用者說「練／開始／幫我」時附上「幫我開始練」按鈕。
 */
import type { AnalysisResult, ChatMessage, ChatReply, SongData } from "@/contracts";
import { PASS_THRESHOLD, TOLERANCE_CENTS } from "./scoring";

export const AI_COACH_PATH = "/api/ai/coach";

/** 供應商：Gemini、Groq 有免費額度（不用信用卡）；Claude 要付費 */
export const AI_PROVIDERS: Record<"gemini" | "groq" | "anthropic", { label: string; free: boolean; envKey: string; keyUrl?: string }> = {
  gemini: { label: "Gemini", free: true, envKey: "GEMINI_API_KEY", keyUrl: "https://aistudio.google.com/apikey" },
  groq: { label: "Groq", free: true, envKey: "GROQ_API_KEY", keyUrl: "https://console.groq.com/keys" },
  anthropic: { label: "Claude", free: false, envKey: "ANTHROPIC_API_KEY" },
};
export type AiProvider = keyof typeof AI_PROVIDERS;
export const PROVIDER_IDS = Object.keys(AI_PROVIDERS) as AiProvider[];
/** 「自動」時依序找有 key 的供應商：有付費的 Claude 就用，否則用免費的 */
export const AUTO_ORDER: AiProvider[] = ["anthropic", "gemini", "groq"];

export const AI_MODELS = [
  { id: "gemini-3.1-flash-lite", provider: "gemini", label: "Gemini 3.1 Flash-Lite", hint: "免費、約 2 秒" },
  { id: "gemini-3.8-flash", provider: "gemini", label: "Gemini 3.8 Flash", hint: "免費、較聰明但常要半分鐘以上" },
  { id: "openai/gpt-oss-120b", provider: "groq", label: "GPT-OSS 120B（Groq）", hint: "免費" },
  { id: "llama-3.3-70b-versatile", provider: "groq", label: "Llama 3.3 70B（Groq）", hint: "免費" },
  { id: "claude-opus-5-5", provider: "anthropic", label: "Claude Opus 5.5", hint: "付費、最聰明" },
  { id: "claude-sonnet-5-5", provider: "anthropic", label: "Claude Sonnet 5.5", hint: "付費、較快" },
  { id: "claude-haiku-5-5", provider: "anthropic", label: "Claude Haiku 5.5", hint: "付費、最便宜" },
] as const satisfies readonly { id: string; provider: AiProvider; label: string; hint: string }[];
export type AiModelId = (typeof AI_MODELS)[number]["id"];
/** auto = 用第一個有 key 的供應商的預設模型 */
export type AiModelChoice = AiModelId | "auto";
export const DEFAULT_AI_MODEL: AiModelChoice = "auto";
/** 每個供應商在「自動」時用的模型 */
export const PROVIDER_DEFAULT_MODEL: Record<AiProvider, AiModelId> = {
  // 實測（2026-12）：3.1 Flash-Lite 約 1.5 秒；3.8 Flash 免費額度要 40 秒以上，還常回 503
  gemini: "gemini-3.1-flash-lite",
  groq: "openai/gpt-oss-120b",
  anthropic: "claude-opus-5-5",
};
export const isAiModel = (id: unknown): id is AiModelChoice => id === "auto" || AI_MODELS.some((m) => m.id === id);
export const modelInfo = (id: string | undefined) => AI_MODELS.find((m) => m.id === id);
export const providerOf = (id: AiModelId): AiProvider => modelInfo(id)!.provider;

/** 送給模型的歌曲資訊：只有段落與歌詞文字（不送音檔網址與原曲音高曲線） */
export interface CoachSong {
  title: string;
  sections: { id: string; label: string; start: number; end: number }[];
  lines: { index: number; sectionId: string; text: string }[];
}

/** 給模型看的分析資料：拿掉 userPitch、recordingUrl，只留沒被使用者否定的重點 */
export type CoachAnalysis = Omit<AnalysisResult, "userPitch" | "recordingUrl">;

/** POST /api/ai/coach 的 body */
export interface AiCoachRequest {
  analysis: CoachAnalysis;
  song: CoachSong | null;
  messages: ChatMessage[];
  model: AiModelChoice;
  /** true = 串流回應（application/x-ndjson，一行一個 AiCoachStreamEvent）；否則回 AiCoachReply */
  stream?: boolean;
  /** 使用者自己的 key（依供應商）。部署的網站只用這裡的 key；本機開發時沒填的供應商才用環境變數 */
  apiKeys?: Partial<Record<AiProvider, string>>;
}

export interface AiCoachReply extends ChatReply {
  model: string;
  provider: AiProvider;
}

/** 串流回應的每一行 */
export type AiCoachStreamEvent =
  | { type: "delta"; text: string }
  | ({ type: "done" } & Omit<AiCoachReply, "reply">)
  | ({ type: "error" } & AiCoachError);

export type AiCoachErrorCode = "no_key" | "bad_key" | "rate_limited" | "refused" | "bad_request" | "upstream";
export interface AiCoachError {
  error: AiCoachErrorCode;
  message: string;
}

/** 擋掉過大的請求（不要一次用掉使用者太多額度） */
export const LIMITS = { messages: 20, userChars: 1000, assistantChars: 4000 } as const;
const DRILL_WORDS = ["練", "開始", "幫我"];

export function coachSong(song: SongData): CoachSong {
  return {
    title: song.title,
    sections: song.sections.map(({ id, label, start, end }) => ({ id, label, start, end })),
    lines: song.lines.map((l) => ({ index: l.index, sectionId: l.sectionId, text: l.words.map((w) => w.text).join("") })),
  };
}

/** 也會在伺服器端再做一次，以防用戶端送了整份 AnalysisResult */
export function coachAnalysis(analysis: CoachAnalysis & Partial<AnalysisResult>): CoachAnalysis {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { userPitch, recordingUrl, ...rest } = analysis;
  return { ...rest, issues: rest.issues.filter((i) => !i.dismissed) };
}

/** 系統提示詞的第二段：這次的分析資料（JSON） */
export function analysisContext(analysis: CoachAnalysis, song: CoachSong | null): string {
  // 評分規則也給模型，避免它自己編「±20 音分」這種數字
  const rules = {
    toleranceCents: TOLERANCE_CENTS[analysis.mode],
    passScore: PASS_THRESHOLD[analysis.mode],
    drillPass: "段落特訓連續 3 次達標才算過關",
    lineIndex: "lineIndex 是整首歌從 0 開始的句子編號，不是段落裡的第幾句；跟使用者提到某句時，用 issue 的 title 或段落名稱",
  };
  const data = { rules, ...coachAnalysis(analysis), ...(song ? { song } : {}) };
  return "這次的分析資料（JSON）：\n" + JSON.stringify(data);
}

export function drillAction(analysis: CoachAnalysis, messages: ChatMessage[]): ChatReply["action"] {
  const last = messages.at(-1)?.content ?? "";
  const target =
    analysis.recommendedSectionId ??
    [...analysis.issues].filter((i) => !i.dismissed).sort((a, b) => a.rank - b.rank)[0]?.sectionId ??
    null;
  return target && DRILL_WORDS.some((w) => last.includes(w)) ? { type: "drill", sectionId: target } : null;
}

/** 檢查 route 收到的 body；回傳錯誤訊息，沒問題回傳 null */
export function validateRequest(body: unknown): string | null {
  if (!body || typeof body !== "object") return "body 必須是 JSON 物件";
  const b = body as Partial<AiCoachRequest>;
  if (!b.analysis || typeof b.analysis !== "object" || !Array.isArray(b.analysis.issues)) return "缺少 analysis";
  if (!isAiModel(b.model)) return `model 必須是 auto 或 ${AI_MODELS.map((m) => m.id).join("、")} 其中之一`;
  if (b.stream !== undefined && typeof b.stream !== "boolean") return "stream 必須是 true／false";
  if (b.apiKeys !== undefined) {
    if (!b.apiKeys || typeof b.apiKeys !== "object") return "apiKeys 格式錯誤";
    for (const [p, k] of Object.entries(b.apiKeys)) {
      if (!(p in AI_PROVIDERS) || typeof k !== "string" || k.length > 300) return "apiKeys 格式錯誤";
    }
  }
  const msgs = b.messages;
  if (!Array.isArray(msgs) || msgs.length === 0) return "缺少 messages";
  if (msgs.length > LIMITS.messages) return `一次最多 ${LIMITS.messages} 則訊息`;
  for (const [i, m] of msgs.entries()) {
    if (!m || (m.role !== "user" && m.role !== "assistant") || typeof m.content !== "string") return "messages 格式錯誤";
    if (!m.content.trim()) return "訊息不能是空的";
    if (m.content.length > (m.role === "user" ? LIMITS.userChars : LIMITS.assistantChars))
      return `每個問題最多 ${LIMITS.userChars} 字`;
    if (m.role !== (i % 2 === 0 ? "user" : "assistant")) return "messages 要從 user 開始、一問一答交替";
  }
  if (msgs.at(-1)!.role !== "user") return "最後一則必須是使用者的問題";
  return null;
}

/** 只送最近的對話，並確保從使用者的問題開始 */
export function recentMessages(messages: ChatMessage[]): ChatMessage[] {
  const recent = messages.slice(-LIMITS.messages);
  return recent[0]?.role === "assistant" ? recent.slice(1) : recent;
}
