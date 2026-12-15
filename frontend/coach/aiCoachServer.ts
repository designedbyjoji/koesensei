/**
 * 問 AI 教練的伺服器端：app/api/ai/coach/route.ts 掛載這裡的 POST。
 * 只在伺服器執行（會讀 prompts/ 與呼叫 LLM），不要從 client component import。
 *
 * 供應商：Claude（Anthropic SDK，付費）、Gemini 與 Groq（免費額度，走它們的 OpenAI 相容 REST API）。
 * API key：部署的網站（production build）一律用使用者在設定填的 key，伺服器不提供 key、也不讀 key 的環境變數。
 * 只有本機開發（`npm run dev`）時，使用者沒填的供應商才會用環境變數（ANTHROPIC_API_KEY／GEMINI_API_KEY／GROQ_API_KEY；
 * 也可以用 GEMINI_API_KEYS 這種複數名稱放多個 key，以逗號分隔：依序使用，只有 key 無效時才換下一個，額度用完不會換）。
 * 沒有 key 時回傳 { error: "no_key" }，前端不回答、提醒使用者去填 key。key 不會被記錄或回傳。
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import type { ChatMessage, ScoringMode } from "@/contracts";
import {
  AI_PROVIDERS,
  AUTO_ORDER,
  type AiCoachError,
  type AiCoachErrorCode,
  type AiCoachReply,
  type AiCoachRequest,
  type AiCoachStreamEvent,
  type AiModelId,
  type AiProvider,
  PROVIDER_DEFAULT_MODEL,
  analysisContext,
  drillAction,
  providerOf,
  validateRequest,
} from "./aiCoach";

const MAX_TOKENS = 2000;
const TIMEOUT_MS = 60_000;

class CoachFailure extends Error {
  constructor(
    public status: number,
    public code: AiCoachErrorCode,
    message: string,
  ) {
    super(message);
  }
}

// ---------------------------------------------------------------- prompt
const promptCache = new Map<string, string>();
async function promptFile(name: string): Promise<string> {
  let text = promptCache.get(name);
  if (text === undefined) {
    text = (await readFile(path.join(process.cwd(), "prompts", name), "utf8").catch(() => "")).trim();
    promptCache.set(name, text);
  }
  return text;
}

export async function systemPrompt(mode: ScoringMode): Promise<string> {
  const [base, tone] = await Promise.all([
    promptFile("coach-system.md"),
    promptFile(mode === "casual" ? "tone-casual.md" : "tone-training.md"),
  ]);
  return [base, tone].filter(Boolean).join("\n\n");
}

// ---------------------------------------------------------------- 選供應商與 key
interface Target {
  provider: AiProvider;
  model: AiModelId;
  /** 依序嘗試的 key；Claude 可以是 [undefined] = 用 SDK 預設的憑證（本機 `ant auth login`） */
  keys: (string | undefined)[];
  userKey: boolean;
}

/** 只有本機開發（next dev）才用環境變數的 key；部署後（next build／start）使用者要自己帶 key */
export const serverKeysAllowed = () => process.env.NODE_ENV !== "production";

/** 伺服器的 key：GEMINI_API_KEY 和 GEMINI_API_KEYS（逗號分隔）都讀；部署後一律是空的 */
export function serverKeys(provider: AiProvider): string[] {
  if (!serverKeysAllowed()) return [];
  const name = AI_PROVIDERS[provider].envKey;
  const all = [process.env[name], ...(process.env[`${name}S`] ?? "").split(",")]
    .map((k) => k?.trim())
    .filter((k): k is string => !!k);
  return [...new Set(all)];
}

export function resolveTarget(body: AiCoachRequest): Target | null {
  const user = (p: AiProvider) => body.apiKeys?.[p]?.trim() || undefined;
  const keysFor = (p: AiProvider) => {
    const u = user(p);
    return u ? [u] : serverKeys(p);
  };
  if (body.model !== "auto") {
    const provider = providerOf(body.model);
    const keys = keysFor(provider);
    // Claude 在本機開發時可以沒有 key：SDK 會讀 `ant auth login` 的憑證；部署後不行
    if (!keys.length && (provider !== "anthropic" || !serverKeysAllowed())) return null;
    return { provider, model: body.model, keys: keys.length ? keys : [undefined], userKey: !!user(provider) };
  }
  for (const provider of AUTO_ORDER) {
    const keys = keysFor(provider);
    const token = process.env.ANTHROPIC_AUTH_TOKEN;
    if (!keys.length && provider === "anthropic" && token && serverKeysAllowed()) keys.push(token);
    if (keys.length) return { provider, model: PROVIDER_DEFAULT_MODEL[provider], keys, userKey: !!user(provider) };
  }
  return null;
}

// ---------------------------------------------------------------- 供應商
/**
 * 開始一次串流呼叫。開始前的錯誤（key 無效、額度用完…）直接丟 CoachFailure，讓 route 回一般的 JSON 錯誤、換 key；
 * 開始後 chunks 一段一段吐出文字，中途拒答也丟 CoachFailure。
 */
interface Opened {
  info: { model: string };
  chunks: AsyncGenerator<string>;
}

const CLAUDE_FALLBACK: Partial<Record<AiModelId, boolean>> = {
  // 伺服器端拒答時自動改用其他模型；Haiku 沒有這個功能
  "claude-opus-5-5": true,
  "claude-sonnet-5-5": true,
};

async function openClaude(t: Target, key: string | undefined, system: string, context: string, messages: ChatMessage[]): Promise<Opened> {
  // 沒有 key 時用零參數建構：讀 ANTHROPIC_API_KEY／AUTH_TOKEN，本機開發也能用 `ant auth login`
  const client = new Anthropic({ ...(key ? { apiKey: key } : {}), timeout: TIMEOUT_MS, maxRetries: 1 });
  let stream: AsyncIterable<Anthropic.Beta.BetaRawMessageStreamEvent>;
  try {
    stream = await client.beta.messages.create({
      model: t.model,
      max_tokens: MAX_TOKENS,
      stream: true,
      ...(CLAUDE_FALLBACK[t.model] ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
      // 對話回覆短，用 low 就夠；Opus 5.5 的預設是 medium
      output_config: { effort: "low" },
      system: [
        { type: "text", text: system },
        { type: "text", text: context, cache_control: { type: "ephemeral" } },
      ],
      messages: messages.map(({ role, content }) => ({ role, content })),
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError)
      throw new CoachFailure(401, "bad_key", t.userKey ? "API key 無效或沒有權限" : "伺服器的 API key 無效");
    if (e instanceof Anthropic.RateLimitError) throw new CoachFailure(429, "rate_limited", "呼叫太頻繁或額度用完，請稍後再試");
    if (e instanceof Anthropic.APIError && e.status !== undefined) {
      console.warn(`[ai-coach] Claude API error ${e.status}`);
      throw new CoachFailure(502, "upstream", `Claude API 錯誤（${e.status}）`);
    }
    if (e instanceof Anthropic.APIConnectionError) throw new CoachFailure(502, "upstream", "連不到 Claude API");
    // 沒有任何憑證時 SDK 會在送出前丟出一般錯誤
    if (!key) throw new CoachFailure(503, "no_key", "沒有設定 API key");
    console.warn(`[ai-coach] unexpected error: ${(e as Error)?.name}`);
    throw new CoachFailure(502, "upstream", "呼叫 Claude 失敗");
  }
  const info = { model: t.model as string };
  async function* chunks() {
    for await (const ev of stream) {
      if (ev.type === "message_start") info.model = ev.message.model;
      else if (ev.type === "content_block_delta" && ev.delta.type === "text_delta") yield ev.delta.text;
      else if (ev.type === "message_delta" && ev.delta.stop_reason === "refusal")
        throw new CoachFailure(422, "refused", "AI 沒有回答這個問題");
    }
  }
  return { info, chunks: chunks() };
}

const OPENAI_COMPAT: Record<Exclude<AiProvider, "anthropic">, { url: string; extra: Record<string, unknown> }> = {
  gemini: {
    url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    // Gemini 3.x Flash 不能關掉思考，用 low 讓回覆快一點
    extra: { reasoning_effort: "low" },
  },
  groq: { url: "https://api.groq.com/openai/v1/chat/completions", extra: {} },
};

interface CompatChunk {
  model?: string;
  choices?: { finish_reason?: string | null; delta?: { content?: string | null } }[];
}

/** 解析 OpenAI 相容 API 的 SSE（data: {...}\n\n … data: [DONE]） */
async function* sseData(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let buf = "";
  for await (const part of body as unknown as AsyncIterable<Uint8Array>) {
    buf += decoder.decode(part, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line.startsWith("data:")) yield line.slice(5).trim();
    }
  }
  if (buf.trim().startsWith("data:")) yield buf.trim().slice(5).trim();
}

async function openCompat(t: Target, key: string | undefined, system: string, context: string, messages: ChatMessage[]): Promise<Opened> {
  const { url, extra } = OPENAI_COMPAT[t.provider as Exclude<AiProvider, "anthropic">];
  const name = AI_PROVIDERS[t.provider].label;
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: t.model,
        max_tokens: MAX_TOKENS,
        stream: true,
        ...extra,
        messages: [{ role: "system", content: `${system}\n\n${context}` }, ...messages.map(({ role, content }) => ({ role, content }))],
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new CoachFailure(502, "upstream", `連不到 ${name} API`);
  }
  if (!res.ok || !res.body) {
    const detail = await res.text().catch(() => "");
    // Gemini 的無效 key 回 400，訊息裡有 API key
    if (res.status === 401 || res.status === 403 || (res.status === 400 && /api[ _-]?key/i.test(detail)))
      throw new CoachFailure(401, "bad_key", t.userKey ? `${name} API key 無效或沒有權限` : `伺服器的 ${name} API key 無效`);
    if (res.status === 429) throw new CoachFailure(429, "rate_limited", `${name} 呼叫太頻繁或免費額度用完，請稍後再試`);
    if (res.status === 503) throw new CoachFailure(503, "upstream", `${name} 目前太忙，請稍後再試或換一個模型`);
    console.warn(`[ai-coach] ${name} API error ${res.status}`);
    throw new CoachFailure(502, "upstream", `${name} API 錯誤（${res.status}）`);
  }
  const body = res.body;
  const info = { model: t.model as string };
  async function* chunks() {
    for await (const data of sseData(body)) {
      if (data === "[DONE]") return;
      let chunk: CompatChunk;
      try {
        chunk = JSON.parse(data);
      } catch {
        continue;
      }
      if (chunk.model) info.model = chunk.model;
      const choice = chunk.choices?.[0];
      if (choice?.delta?.content) yield choice.delta.content;
      if (choice?.finish_reason === "content_filter") throw new CoachFailure(422, "refused", "AI 沒有回答這個問題");
    }
  }
  return { info, chunks: chunks() };
}

// ---------------------------------------------------------------- route
function fail(status: number, error: AiCoachErrorCode, message: string) {
  return Response.json({ error, message } satisfies AiCoachError, { status });
}

/** 串流回應（body.stream = true）：一行一個 JSON，見 AiCoachStreamEvent */
function streamResponse(first: string, rest: AsyncIterator<string>, done: () => AiCoachStreamEvent) {
  const enc = new TextEncoder();
  const line = (ev: AiCoachStreamEvent) => enc.encode(JSON.stringify(ev) + "\n");
  return new Response(
    new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(line({ type: "delta", text: first }));
        try {
          for (let r = await rest.next(); !r.done; r = await rest.next()) controller.enqueue(line({ type: "delta", text: r.value }));
          controller.enqueue(line(done()));
        } catch (e) {
          const f = e instanceof CoachFailure ? e : new CoachFailure(502, "upstream", "AI 回覆到一半中斷了");
          controller.enqueue(line({ type: "error", error: f.code, message: f.message }));
        }
        controller.close();
      },
      cancel() {
        void rest.return?.(undefined);
      },
    }),
    { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request): Promise<Response> {
  let body: AiCoachRequest;
  try {
    body = await request.json();
  } catch {
    return fail(400, "bad_request", "body 不是 JSON");
  }
  const invalid = validateRequest(body);
  if (invalid) return fail(400, "bad_request", invalid);

  const target = resolveTarget(body);
  if (!target) return fail(503, "no_key", "沒有設定 API key");

  try {
    const system = await systemPrompt(body.analysis.mode);
    const context = analysisContext(body.analysis, body.song ?? null);
    const open = target.provider === "anthropic" ? openClaude : openCompat;
    let opened: Opened | undefined;
    // 多個伺服器 key 時：只有 key 無效（被撤銷、打錯）才換下一個；額度用完、其他錯誤直接回報
    for (const [i, key] of target.keys.entries()) {
      try {
        opened = await open(target, key, system, context, body.messages);
        break;
      } catch (e) {
        if (e instanceof CoachFailure && e.code === "bad_key" && i < target.keys.length - 1) continue;
        throw e;
      }
    }
    const { info, chunks } = opened!;
    // 等到第一段文字才決定回應：之前的錯誤（例如一開始就拒答）還能回一般的 JSON 錯誤
    let first = await chunks.next();
    while (!first.done && !first.value) first = await chunks.next();
    if (first.done) return fail(502, "upstream", "AI 沒有產生回覆");
    const action = drillAction(body.analysis, body.messages);

    if (body.stream) {
      return streamResponse(first.value.trimStart(), chunks, () => ({ type: "done", action, model: info.model, provider: target.provider }));
    }
    let text = first.value;
    for await (const c of chunks) text += c;
    return Response.json({ reply: text.trim(), action, model: info.model, provider: target.provider } satisfies AiCoachReply);
  } catch (e) {
    if (e instanceof CoachFailure) return fail(e.status, e.code, e.message);
    console.warn(`[ai-coach] unexpected error: ${(e as Error)?.name}`);
    return fail(502, "upstream", "呼叫 AI 失敗");
  }
}
