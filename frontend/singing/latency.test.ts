import { describe, expect, it } from "vitest";
import { buildClickTrack, clickSchedule, detectEcho, detectOnsets, estimateLatency } from "./latency";

const SR = 48000;

/** 偽隨機（固定種子），讓測試結果穩定 */
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 2 ** 32;
    return seed / 2 ** 32;
  };
}

/** 背景噪音 + 在指定時間放「拍手」（短促、快速衰減的噪音爆發） */
function recording(seconds: number, claps: number[], noise = 0.003, seed = 1) {
  const rand = rng(seed);
  const buf = new Float32Array(Math.round(seconds * SR));
  for (let i = 0; i < buf.length; i++) buf[i] = (rand() * 2 - 1) * noise;
  for (const t of claps) {
    const start = Math.round(t * SR);
    for (let i = 0; i < 0.05 * SR && start + i < buf.length; i++) {
      buf[start + i] += (rand() * 2 - 1) * 0.6 * Math.exp(-i / (0.008 * SR));
    }
  }
  return buf;
}

describe("detectOnsets", () => {
  it("finds each clap within 3 ms", () => {
    const claps = [0.5, 1.25, 2.0, 2.75];
    const onsets = detectOnsets(recording(3.5, claps), SR);
    expect(onsets).toHaveLength(claps.length);
    onsets.forEach((t, k) => expect(Math.abs(t - claps[k])).toBeLessThan(0.003));
  });

  it("returns nothing for background noise only", () => {
    expect(detectOnsets(recording(2, []), SR)).toEqual([]);
  });
});

describe("estimateLatency", () => {
  const clicks = clickSchedule(1, 80, 8); // 每 0.75 秒一拍

  it("recovers a 120 ms delay from slightly uneven claps", () => {
    const jitter = [0.004, -0.006, 0.002, 0.008, -0.003, 0, -0.005, 0.006];
    const claps = clicks.map((c, k) => c + 0.12 + jitter[k]);
    const est = estimateLatency(detectOnsets(recording(8, claps), SR), clicks);
    expect(est.ok).toBe(true);
    if (est.ok) {
      expect(est.latency).toBeGreaterThan(0.11);
      expect(est.latency).toBeLessThan(0.13);
      expect(est.matched).toBe(8);
    }
  });

  it("ignores missed beats and stray noises between beats", () => {
    const claps = clicks.filter((_, k) => k !== 2 && k !== 5).map((c) => c + 0.2);
    const stray = [clicks[3] + 0.5]; // 兩拍之間的雜音
    const onsets = detectOnsets(recording(8, [...claps, ...stray].sort((a, b) => a - b)), SR);
    const est = estimateLatency(onsets, clicks);
    expect(est.ok).toBe(true);
    if (est.ok) expect(Math.abs(est.latency - 0.2)).toBeLessThan(0.005);
  });

  it("fails with tooFewClaps when the user barely claps", () => {
    const est = estimateLatency([clicks[0] + 0.1, clicks[1] + 0.1], clicks);
    expect(est).toMatchObject({ ok: false, reason: "tooFewClaps", matched: 2 });
  });

  it("fails with unsteady when claps are all over the place", () => {
    const offsets = [0.02, 0.3, 0.1, 0.25, 0.05, 0.35, 0.15, 0.0];
    const est = estimateLatency(clicks.map((c, k) => c + offsets[k]), clicks);
    expect(est).toMatchObject({ ok: false, reason: "unsteady" });
  });
});

describe("buildClickTrack (speaker mode: the mic hears the clicks themselves)", () => {
  it("its clicks are detectable at their scheduled times", () => {
    const track = buildClickTrack({ sampleRate: SR });
    const onsets = detectOnsets(track.samples, SR);
    expect(onsets).toHaveLength(track.clickTimes.length);
    onsets.forEach((t, k) => expect(Math.abs(t - track.clickTimes[k])).toBeLessThan(0.002));
  });

  it("recovers the delay when the track arrives 150 ms late and quieter", () => {
    const track = buildClickTrack({ sampleRate: SR });
    const delay = Math.round(0.15 * SR);
    const heard = recording((track.samples.length + delay) / SR, [], 0.002, 7);
    track.samples.forEach((x, i) => (heard[i + delay] += x * 0.2));
    const est = estimateLatency(detectOnsets(heard, SR), track.clickTimes);
    expect(est.ok).toBe(true);
    if (est.ok) expect(Math.abs(est.latency - 0.15)).toBeLessThan(0.002);
  });
});

describe("detectEcho", () => {
  const track = buildClickTrack({ sampleRate: SR, bpm: 120, countIn: 0, count: 5, lead: 0.3, tail: 0.5 });

  it("is true when the mic hears the clicks (no headphones)", () => {
    const heard = recording(track.samples.length / SR + 0.2, [], 0.002, 3);
    const delay = Math.round(0.09 * SR);
    track.samples.forEach((x, i) => (heard[i + delay] += x * 0.1));
    expect(detectEcho(detectOnsets(heard, SR), track.clickTimes)).toBe(true);
  });

  it("is false when the user just talks (irregular onsets, headphones on)", () => {
    const words = [0.42, 0.71, 1.18, 1.36, 1.95, 2.33, 2.61];
    expect(detectEcho(detectOnsets(recording(3, words, 0.002, 5), SR), track.clickTimes)).toBe(false);
  });

  it("is false in silence", () => {
    expect(detectEcho(detectOnsets(recording(3, []), SR), track.clickTimes)).toBe(false);
  });
});
