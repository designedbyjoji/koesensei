import { describe, expect, it } from "vitest";
import { AEC_WARMUP_SECONDS, echoGate } from "./usePitch";

describe("echoGate（開回音消除時的門檻）", () => {
  const base = { echoRms: 0.01, micRms: 0.02, trainedSeconds: 10, playing: true };

  it("學夠之後：max(校正門檻, 0.5 × min(底噪×2, 估計回音))，不看原始麥克風音量", () => {
    expect(echoGate(0.0014, 0.002, base)).toBeCloseTo(0.002);
    expect(echoGate(0.0014, 0.02, base)).toBeCloseTo(0.005);
    expect(echoGate(0.005, 0.001, base)).toBeCloseTo(0.005);
  });

  it("剛開始學的前幾秒：門檻至少是原始麥克風音量的一半", () => {
    const warm = { ...base, trainedSeconds: AEC_WARMUP_SECONDS - 0.5 };
    expect(echoGate(0.0014, 0.001, warm)).toBeCloseTo(0.01);
  });

  it("沒在播放時不套用（不影響暫停中或播放前的偵測）", () => {
    expect(echoGate(0.0014, 0.004, { ...base, trainedSeconds: 0, playing: false })).toBeCloseTo(0.004);
  });
});
