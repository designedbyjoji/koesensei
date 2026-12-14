import { describe, expect, it } from "vitest";
import type { AnalysisResult } from "@/contracts";
import { mockAnalysis, mockSong } from "@/frontend/shared/mocks";
import { LIMITS, analysisContext, coachAnalysis, coachSong, drillAction, recentMessages, validateRequest } from "./aiCoach";

const analysis: AnalysisResult = {
  ...mockAnalysis,
  recommendedSectionId: null,
  issues: [
    { ...mockAnalysis.issues[0], id: "a", rank: 2, sectionId: "verse", dismissed: false },
    { ...mockAnalysis.issues[0], id: "b", rank: 1, sectionId: "chorus", dismissed: true },
  ],
};
const ask = (content: string) => [{ role: "user" as const, content }];
const valid = { analysis: coachAnalysis(analysis), song: null, messages: ask("怎麼練？"), model: "claude-opus-5-5" };

describe("coachAnalysis / analysisContext", () => {
  it("drops the pitch curve, the recording URL and dismissed issues", () => {
    const a = coachAnalysis(analysis);
    expect("userPitch" in a).toBe(false);
    expect("recordingUrl" in a).toBe(false);
    expect(a.issues.map((i) => i.id)).toEqual(["a"]);
  });

  it("includes section labels and lyric text from the song", () => {
    const ctx = analysisContext(analysis, coachSong(mockSong));
    const firstLine = mockSong.lines[0].words.map((w) => w.text).join("");
    expect(ctx).toContain(mockSong.sections[0].label);
    expect(ctx).toContain(firstLine);
    expect(ctx).not.toContain("userPitch");
    expect(ctx).not.toContain("referencePitch");
    expect(ctx).toContain(`"toleranceCents":${analysis.mode === "training" ? 50 : 100}`);
  });
});

describe("drillAction", () => {
  it("targets the top-ranked issue that was not dismissed", () => {
    expect(drillAction(analysis, ask("幫我開始練"))).toEqual({ type: "drill", sectionId: "verse" });
  });
  it("prefers the recommended section", () => {
    expect(drillAction({ ...analysis, recommendedSectionId: "bridge" }, ask("我要練"))).toEqual({ type: "drill", sectionId: "bridge" });
  });
  it("returns null for other questions", () => {
    expect(drillAction(analysis, ask("換 key 會比較好嗎？"))).toBeNull();
  });
});

describe("validateRequest", () => {
  it("accepts a normal request", () => {
    expect(validateRequest(valid)).toBeNull();
  });
  it.each([
    ["unknown model", { ...valid, model: "gpt-4" }],
    ["no messages", { ...valid, messages: [] }],
    ["assistant first", { ...valid, messages: [{ role: "assistant", content: "hi" }, ...ask("x")] }],
    ["ends with assistant", { ...valid, messages: [...ask("x"), { role: "assistant", content: "y" }] }],
    ["question too long", { ...valid, messages: ask("啊".repeat(LIMITS.userChars + 1)) }],
    ["too many messages", { ...valid, messages: Array.from({ length: LIMITS.messages + 1 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: "x" })) }],
    ["non-string key", { ...valid, apiKeys: { gemini: 42 } }],
    ["unknown provider key", { ...valid, apiKeys: { openai: "x" } }],
  ])("rejects %s", (_, body) => {
    expect(validateRequest(body)).not.toBeNull();
  });
});

describe("recentMessages", () => {
  it("keeps the latest messages and starts with the user", () => {
    const long = Array.from({ length: 25 }, (_, i) => ({ role: (i % 2 ? "assistant" : "user") as "user" | "assistant", content: String(i) }));
    const recent = recentMessages(long);
    expect(recent.length).toBeLessThanOrEqual(LIMITS.messages);
    expect(recent[0].role).toBe("user");
    expect(recent.at(-1)!.content).toBe("24");
  });
});
