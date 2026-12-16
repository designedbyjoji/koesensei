import { afterEach, describe, expect, it, vi } from "vitest";
import { mockAnalysis } from "@/frontend/shared/mocks";
import { askCoach, coachApi, historyForAi } from "./api";
import { validateRequest } from "./aiCoach";

const ask = (content: string) => coachApi.chat({ analysis: mockAnalysis, messages: [{ role: "user", content }] });

describe("內建建議（沒有 AI 時的回覆）", () => {
  it("跟練唱無關的問題不硬套這次的重點", async () => {
    const r = await ask("我感冒了會影響嗎？");
    expect(r.reply).toContain("內建建議只能回答");
    expect(r.action).toBeNull();
  });

  it("問唱歌的問題時回答這次最重要的重點", async () => {
    const top = mockAnalysis.issues.find((i) => !i.dismissed)!;
    const r = await ask("為什麼副歌那句一直唱不準？");
    expect(r.reply).toContain(top.title);
  });
});

describe("askCoach 連不上網路", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("fetch 失敗時改用內建建議，並標成可以重送", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    const r = await askCoach({ analysis: mockAnalysis, song: null, messages: [{ role: "user", content: "長音怎麼撐住？" }] });
    expect(r.source).toBe("template");
    expect(r.retryable).toBe(true);
    expect(r.notice).toContain("重送");
  });

  it("沒有 key 時 AI 不回答，只提醒去填 key", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: "no_key" }), { status: 503 })));
    const r = await askCoach({ analysis: mockAnalysis, song: null, messages: [{ role: "user", content: "長音怎麼撐住？" }] });
    expect(r.needsKey).toBe("no_key");
    expect(r.reply).toBe("");
    expect(r.action).toBeNull();
    expect(r.notice).toContain("填 AI key");
  });

  it("key 無效也一樣只提醒，不給內建建議", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: "bad_key" }), { status: 401 })));
    const r = await askCoach({ analysis: mockAnalysis, song: null, messages: [{ role: "user", content: "長音怎麼撐住？" }] });
    expect(r.needsKey).toBe("bad_key");
    expect(r.reply).toBe("");
  });

  it("串流途中回報沒有 key 也一樣", async () => {
    const body = JSON.stringify({ type: "error", error: "no_key", message: "沒有設定 API key" }) + "\n";
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(body, { status: 200, headers: { "content-type": "application/x-ndjson" } })),
    );
    const r = await askCoach({ analysis: mockAnalysis, song: null, messages: [{ role: "user", content: "長音怎麼撐住？" }] }, () => {});
    expect(r.needsKey).toBe("no_key");
    expect(r.reply).toBe("");
  });
});

describe("送給 AI 的對話紀錄", () => {
  it("沒填 key 那一輪連同問題一起拿掉，後面的問題仍然一問一答交替", () => {
    const history = historyForAi([
      { role: "user", content: "為什麼主歌第一句一直唱不準？" },
      { role: "assistant", content: "", needsKey: "bad_key" },
      { role: "user", content: "我感冒了會影響嗎？" },
    ]);
    expect(history).toEqual([{ role: "user", content: "我感冒了會影響嗎？" }]);
    expect(validateRequest({ analysis: mockAnalysis, model: "auto", messages: history })).toBeNull();
  });

  it("正常的問答全部保留", () => {
    const msgs = [
      { role: "user" as const, content: "長音怎麼撐住？" },
      { role: "assistant" as const, content: "先吸飽氣…" },
      { role: "user" as const, content: "那高音呢？" },
    ];
    expect(historyForAi(msgs)).toEqual(msgs);
  });
});
