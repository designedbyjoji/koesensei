import { describe, expect, it } from "vitest";
import { createPitchTracker } from "./pitchTracker";
import type { PitchEstimate } from "./yin";

const est = (hz: number | null): PitchEstimate => ({ hz, clarity: hz ? 0.9 : 0, rms: 0.05 });
const A3 = 220, C4 = 261.63, E4 = 329.63, A4 = 440;
const SPIKE = 311.13; // D#4：離 A3 三全音（忽略八度也差 6 半音）
const DT = 1 / 60;

describe("pitchTracker（去尖刺＋重新判斷）", () => {
  it("穩定的音和八度誤差原樣通過，不會重新判斷", () => {
    const trk = createPitchTracker();
    const out = [A3, A3, A3, A3, A4, A3].map((hz, i) => trk.next(i * DT, est(hz), () => null));
    expect(out.map((o) => o.hz)).toEqual([A3, A3, A3, A3, A4, A3]);
    expect(out.some((o) => o.rejudged)).toBe(false);
  });

  it("一幀尖刺：附近重新判斷找得到就用它", () => {
    const trk = createPitchTracker();
    for (let i = 0; i < 4; i++) trk.next(i * DT, est(A3), () => null);
    let range: [number, number] = [0, 0];
    const o = trk.next(4 * DT, est(SPIKE), (fmin, fmax) => ((range = [fmin, fmax]), est(222)));
    expect(o.hz).toBe(222);
    expect(o.rejudged).toBe(true);
    expect(range[0]).toBeLessThan(A3);
    expect(range[1]).toBeGreaterThan(A3);
    expect(range[1] / range[0]).toBeCloseTo(2 ** (6 / 12), 2); // ±3 半音
  });

  it("一幀尖刺：附近找不到就丟掉（hz = null，原值放在 droppedHz）", () => {
    const trk = createPitchTracker();
    for (let i = 0; i < 4; i++) trk.next(i * DT, est(A3), () => null);
    const o = trk.next(4 * DT, est(SPIKE), () => est(null));
    expect(o.hz).toBeNull();
    expect(o.droppedHz).toBe(SPIKE);
    expect(trk.next(5 * DT, est(A3), () => null).hz).toBe(A3);
  });

  it("真的跳音（連續 3 幀）會被接受", () => {
    const trk = createPitchTracker();
    for (let i = 0; i < 4; i++) trk.next(i * DT, est(A3), () => null);
    const out = [E4, E4, E4, E4].map((hz, i) => trk.next((4 + i) * DT, est(hz), () => null).hz);
    expect(out).toEqual([null, null, E4, E4]);
  });

  it("小於 4 半音的換音直接通過；停頓超過 0.15 秒後重新開始", () => {
    const trk = createPitchTracker();
    for (let i = 0; i < 4; i++) trk.next(i * DT, est(A3), () => null);
    expect(trk.next(4 * DT, est(C4), () => null).hz).toBe(C4); // 3 半音
    expect(trk.next(1, est(E4), () => null).hz).toBe(E4); // 很久以後：沒有參考，直接接受
  });
});
