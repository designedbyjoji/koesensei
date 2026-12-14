import { describe, expect, it } from "vitest";
import { shouldConnect, smoothTrack } from "./pitchSmoothing";

const FPS = 60;
const times = (n: number) => Array.from({ length: n }, (_, i) => i / FPS);

describe("smoothTrack", () => {
  it("removes a one-frame octave spike", () => {
    const m = Array(30).fill(60);
    m[15] = 72;
    const out = smoothTrack(times(30), m);
    expect(out[15]).toBeCloseTo(60);
  });

  it("removes a one-frame dropout to a low pitch", () => {
    const m = Array(30).fill(64);
    m[10] = 52;
    m[11] = 52;
    expect(Math.abs(smoothTrack(times(30), m)[10] - 64)).toBeLessThan(0.5);
  });

  it("keeps a real note change sharp (no more than the correction cap)", () => {
    const m = [...Array(30).fill(60), ...Array(30).fill(65)];
    const out = smoothTrack(times(60), m);
    expect(out[10]).toBeCloseTo(60);
    expect(out[50]).toBeCloseTo(65);
    for (let i = 0; i < 60; i++) expect(Math.abs(out[i] - m[i])).toBeLessThanOrEqual(0.42 + 1e-9);
  });

  it("reduces frame-to-frame jitter", () => {
    const m = Array.from({ length: 60 }, (_, i) => 62 + (i % 2 ? 0.3 : -0.3));
    const out = smoothTrack(times(60), m);
    const jitter = (xs: ArrayLike<number>) => {
      let s = 0;
      for (let i = 1; i < xs.length; i++) s += Math.abs(xs[i] - xs[i - 1]);
      return s / (xs.length - 1);
    };
    expect(jitter(out)).toBeLessThan(jitter(m) / 3);
  });

  it("keeps unvoiced frames unvoiced", () => {
    const m = [60, 60, Number.NaN, 60, 60];
    expect(Number.isNaN(smoothTrack(times(5), m)[2])).toBe(true);
  });
});

describe("shouldConnect", () => {
  it("bridges short silences and breaks long ones", () => {
    expect(shouldConnect(0.1, 0.5)).toBe(true);
    expect(shouldConnect(0.3, 0.5)).toBe(false);
  });
  it("breaks on jumps a voice cannot make between two samples", () => {
    expect(shouldConnect(0.017, 2)).toBe(true);
    expect(shouldConnect(0.017, 9)).toBe(false);
  });
});
