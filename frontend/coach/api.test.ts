import { afterEach, describe, expect, it, vi } from "vitest";
import { mockAnalysis } from "@/frontend/shared/mocks";
import { askCoach, coachApi } from "./api";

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

  it("API key 有問題不算網路問題，不顯示重送", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: "no_key" }), { status: 400 })));
    const r = await askCoach({ analysis: mockAnalysis, song: null, messages: [{ role: "user", content: "長音怎麼撐住？" }] });
    expect(r.source).toBe("template");
    expect(r.retryable).toBe(false);
  });
});
