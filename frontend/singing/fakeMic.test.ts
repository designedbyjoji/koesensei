import { describe, expect, it } from "vitest";
import type { LyricLine } from "@/contracts";
import { centsBetween } from "@/frontend/shared/music";
import { fakeSingerHz, type FakeSingerTarget } from "./fakeMic";

const lines: LyricLine[] = [
  { index: 0, sectionId: "verseA", start: 1, end: 3, words: [{ text: "啊", start: 1, end: 3, targetHz: 220 }] },
  { index: 1, sectionId: "chorus", start: 4, end: 6, words: [{ text: "嗚", start: 4, end: 6, targetHz: 330 }] },
];
const at = (t: number, keyShift = 0): FakeSingerTarget => ({ getTime: () => t, lines, keyShift });
const off = (hz: number | null, ref: number) => centsBetween(hz!, ref);

describe("fakeSingerHz", () => {
  it("sings the target within vibrato range, shifted by key", () => {
    expect(Math.abs(off(fakeSingerHz("accurate", at(2), 0.1, 0), 220))).toBeLessThan(10);
    expect(Math.abs(off(fakeSingerHz("accurate", at(2, -2), 0.1, 0), 220 * 2 ** (-2 / 12)))).toBeLessThan(10);
  });

  it("is silent between lines and when singer is silent", () => {
    expect(fakeSingerHz("accurate", at(3.5), 0, 0)).toBeNull();
    expect(fakeSingerHz("silent", at(2), 0, 0)).toBeNull();
  });

  it("is heard `latency` later: at song time 1.05 with 0.1 s latency it has not started", () => {
    expect(fakeSingerHz("accurate", at(1.05), 0, 0.1)).toBeNull();
    expect(fakeSingerHz("accurate", at(1.15), 0, 0.1)).not.toBeNull();
  });

  it("goes flat only in the chorus for flatChorus", () => {
    expect(Math.abs(off(fakeSingerHz("flatChorus", at(2), 0, 0), 220))).toBeLessThan(10);
    expect(off(fakeSingerHz("flatChorus", at(5), 0, 0), 330)).toBeLessThan(-60);
  });

  it("starts early for early singer", () => {
    expect(fakeSingerHz("early", at(0.8), 0, 0)).not.toBeNull();
  });

  it("hums alternating long notes when nothing is on screen", () => {
    expect(Math.abs(off(fakeSingerHz("accurate", null, 1, 0), 196))).toBeLessThan(10);
    expect(Math.abs(off(fakeSingerHz("accurate", null, 5, 0), 329.63))).toBeLessThan(10);
  });
});
