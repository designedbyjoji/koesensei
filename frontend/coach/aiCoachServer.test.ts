/**
 * API route 測試：Claude 與 Gemini／Groq 的呼叫都用假的取代，不會真的打 API、不花錢。
 */
import Anthropic from "@anthropic-ai/sdk";
import { Messages } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockAnalysis, mockSong } from "@/frontend/shared/mocks";
import { coachAnalysis, coachSong } from "./aiCoach";
import { POST, serverKeys } from "./aiCoachServer";

const create = vi.spyOn(Messages.prototype, "create");
const fetchMock = vi.fn<typeof fetch>();

const body = (over: Record<string, unknown> = {}) => ({
  analysis: coachAnalysis(mockAnalysis),
  song: coachSong(mockSong),
  messages: [{ role: "user", content: "幫我開始練" }],
  model: "claude-opus-5-5",
  ...over,
});
const post = (b: unknown) => POST(new Request("http://x/api/ai/coach", { method: "POST", body: JSON.stringify(b) }));
/** 假的 Claude 串流：message_start → 文字分兩段 → message_delta(stop_reason) */
const claudeMessage = (text: string, stop_reason = "end_turn") =>
  (async function* () {
    yield { type: "message_start", message: { model: "claude-opus-5-5" } };
    for (const part of text ? [text.slice(0, 3), text.slice(3)] : []) yield { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: part } };
    yield { type: "message_delta", delta: { stop_reason } };
  })() as never;
/** 假的 OpenAI 相容 SSE 串流 */
const compatOk = (text: string, model = "gemini-3.8-flash", finish = "stop") =>
  new Response(
    [text.slice(0, 2), text.slice(2)]
      .map((t, i) => `data: ${JSON.stringify({ model, choices: [{ delta: { content: t }, finish_reason: i ? finish : null }] })}\n\n`)
      .join("") + "data: [DONE]\n\n",
    { headers: { "Content-Type": "text/event-stream" } },
  );
const readStream = async (res: Response) => (await res.text()).trim().split("\n").map((l) => JSON.parse(l));
const authHeader = (i: number) => (fetchMock.mock.calls[i][1]?.headers as Record<string, string>).Authorization;

beforeEach(() => {
  for (const k of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "GEMINI_API_KEY", "GEMINI_API_KEYS", "GROQ_API_KEY", "GROQ_API_KEYS"])
    vi.stubEnv(k, "");
  create.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("POST /api/ai/coach — Claude", () => {
  it("returns Claude's reply with a drill action", async () => {
    create.mockResolvedValue(claudeMessage("先放慢到 0.75 倍練副歌。"));
    const res = await post(body({ apiKeys: { anthropic: "sk-ant-user" } }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.reply).toBe("先放慢到 0.75 倍練副歌。");
    expect(data.provider).toBe("anthropic");
    expect(data.action).toEqual({ type: "drill", sectionId: mockAnalysis.recommendedSectionId });
  });

  it("sends T's prompt, the analysis context and fallbacks for Opus", async () => {
    create.mockResolvedValue(claudeMessage("ok"));
    await post(body({ apiKeys: { anthropic: "sk-ant-user" } }));
    const params = create.mock.calls[0][0] as unknown as Record<string, unknown> & { system: { text: string }[] };
    expect(params.model).toBe("claude-opus-5-5");
    expect(params.stream).toBe(true);
    expect(params.fallbacks).toBe("default");
    expect(params.betas).toEqual(["server-side-fallback-2026-07-01"]);
    expect(params.system[0].text).toContain("KoeSensei");
    expect(params.system[1].text).toContain("這次的分析資料");
    expect(params.system[1].text).not.toContain("userPitch");
    expect(JSON.stringify(params)).not.toContain("sk-ant-user");
  });

  it("does not ask for fallbacks on Haiku", async () => {
    create.mockResolvedValue(claudeMessage("ok"));
    await post(body({ model: "claude-haiku-5-5", apiKeys: { anthropic: "sk-ant-user" } }));
    const params = create.mock.calls[0][0] as unknown as Record<string, unknown>;
    expect(params.fallbacks).toBeUndefined();
    expect(params.betas).toBeUndefined();
  });

  it("says bad_key when Claude rejects the key, without echoing it", async () => {
    create.mockRejectedValue(new Anthropic.AuthenticationError(401, undefined, "invalid x-api-key", new Headers()));
    const res = await post(body({ apiKeys: { anthropic: "sk-ant-wrong" } }));
    expect(res.status).toBe(401);
    const data = await res.json();
    expect(data.error).toBe("bad_key");
    expect(JSON.stringify(data)).not.toContain("sk-ant-wrong");
  });

  it("maps refusals and rate limits", async () => {
    create.mockResolvedValue(claudeMessage("", "refusal"));
    expect((await (await post(body({ apiKeys: { anthropic: "k" } }))).json()).error).toBe("refused");
    create.mockRejectedValue(new Anthropic.RateLimitError(429, undefined, "slow down", new Headers()));
    expect((await (await post(body({ apiKeys: { anthropic: "k" } }))).json()).error).toBe("rate_limited");
  });
});

describe("POST /api/ai/coach — Gemini／Groq", () => {
  it("calls Gemini's OpenAI-compatible endpoint with the user's key", async () => {
    fetchMock.mockResolvedValue(compatOk("副歌那句先放慢練。"));
    const res = await post(body({ model: "gemini-3.8-flash", apiKeys: { gemini: "g-user" } }));
    const data = await res.json();
    expect(data).toMatchObject({ reply: "副歌那句先放慢練。", provider: "gemini" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions");
    expect(authHeader(0)).toBe("Bearer g-user");
    const sent = JSON.parse(String(init?.body));
    expect(sent.model).toBe("gemini-3.8-flash");
    expect(sent.messages[0].role).toBe("system");
    expect(sent.messages[0].content).toContain("這次的分析資料");
    expect(sent.messages.at(-1)).toEqual({ role: "user", content: "幫我開始練" });
    expect(sent.stream).toBe(true);
  });

  it("streams deltas then a done event when asked to", async () => {
    fetchMock.mockResolvedValue(compatOk("副歌那句先放慢練。"));
    const res = await post(body({ model: "gemini-3.8-flash", apiKeys: { gemini: "g" }, stream: true }));
    expect(res.headers.get("content-type")).toContain("ndjson");
    const events = await readStream(res);
    expect(events.filter((e) => e.type === "delta").map((e) => e.text).join("")).toBe("副歌那句先放慢練。");
    expect(events.at(-1)).toMatchObject({ type: "done", provider: "gemini", action: { type: "drill" } });
  });

  it("reports a refusal that arrives mid-stream as an error event", async () => {
    fetchMock.mockResolvedValue(compatOk("好的，這", "gemini-3.8-flash", "content_filter"));
    const events = await readStream(await post(body({ model: "gemini-3.8-flash", apiKeys: { gemini: "g" }, stream: true })));
    expect(events.at(-1)).toMatchObject({ type: "error", error: "refused" });
  });

  it("calls Groq for Groq models", async () => {
    vi.stubEnv("GROQ_API_KEY", "groq-server");
    fetchMock.mockResolvedValue(compatOk("ok", "openai/gpt-oss-120b"));
    await post(body({ model: "openai/gpt-oss-120b" }));
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect(authHeader(0)).toBe("Bearer groq-server");
  });

  it("auto picks the first provider with a key (Gemini from GEMINI_API_KEYS)", async () => {
    vi.stubEnv("GEMINI_API_KEYS", "g1, g2,g3");
    fetchMock.mockResolvedValue(compatOk("ok"));
    const data = await (await post(body({ model: "auto" }))).json();
    expect(data.provider).toBe("gemini");
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).model).toBe("gemini-3.1-flash-lite");
    expect(authHeader(0)).toBe("Bearer g1");
  });

  it("auto prefers Claude when it has a key", async () => {
    vi.stubEnv("GEMINI_API_KEYS", "g1");
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-server");
    create.mockResolvedValue(claudeMessage("ok"));
    expect((await (await post(body({ model: "auto" }))).json()).provider).toBe("anthropic");
  });

  it("moves to the next server key only when a key is invalid", async () => {
    vi.stubEnv("GEMINI_API_KEYS", "dead,good");
    fetchMock
      .mockResolvedValueOnce(new Response('{"error":{"message":"API key not valid. Please pass a valid API key."}}', { status: 400 }))
      .mockResolvedValueOnce(compatOk("ok"));
    const res = await post(body({ model: "gemini-3.8-flash" }));
    expect(res.status).toBe(200);
    expect([authHeader(0), authHeader(1)]).toEqual(["Bearer dead", "Bearer good"]);
  });

  it("does not switch keys when the free quota runs out", async () => {
    vi.stubEnv("GEMINI_API_KEYS", "a,b");
    fetchMock.mockResolvedValue(new Response("quota", { status: 429 }));
    const res = await post(body({ model: "gemini-3.8-flash" }));
    expect((await res.json()).error).toBe("rate_limited");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("says no_key when no provider has a key", async () => {
    const res = await post(body({ model: "auto" }));
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe("no_key");
    expect((await (await post(body({ model: "gemini-3.8-flash" }))).json()).error).toBe("no_key");
  });

  it("rejects bad requests without calling anyone", async () => {
    const res = await post(body({ model: "gpt-4" }));
    expect(res.status).toBe(400);
    expect(create).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("deployed site (production build)", () => {
  beforeEach(() => vi.stubEnv("NODE_ENV", "production"));

  it("ignores the server's environment keys", async () => {
    vi.stubEnv("GEMINI_API_KEYS", "g1");
    vi.stubEnv("GROQ_API_KEY", "groq-server");
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-server");
    vi.stubEnv("ANTHROPIC_AUTH_TOKEN", "token-server");
    expect(serverKeys("gemini")).toEqual([]);
    for (const model of ["auto", "gemini-3.1-flash-lite", "claude-opus-5-5"] as const) {
      const res = await post(body({ model }));
      expect(res.status).toBe(503);
      expect((await res.json()).error).toBe("no_key");
    }
    expect(create).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("uses the key the user brings", async () => {
    vi.stubEnv("GEMINI_API_KEYS", "g-server");
    fetchMock.mockResolvedValue(compatOk("先練副歌。", "gemini-3.1-flash-lite"));
    const res = await post(body({ model: "auto", apiKeys: { gemini: "g-user" } }));
    expect((await res.json()).provider).toBe("gemini");
    expect(authHeader(0)).toBe("Bearer g-user");
  });
});

describe("serverKeys", () => {
  it("merges the single and the comma-separated variables, without blanks or duplicates", () => {
    vi.stubEnv("GEMINI_API_KEY", "a");
    vi.stubEnv("GEMINI_API_KEYS", "a, b,,c ");
    expect(serverKeys("gemini")).toEqual(["a", "b", "c"]);
  });
});
