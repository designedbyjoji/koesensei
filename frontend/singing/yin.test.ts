import { describe, expect, it } from "vitest";
import { centsBetween } from "@/frontend/shared/music";
import { detectPitch } from "./yin";

function tone(hz: number, sr: number, n: number, harmonics = [1]) {
  const buf = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    buf[i] = harmonics.reduce((s, amp, h) => s + amp * Math.sin((2 * Math.PI * hz * (h + 1) * i) / sr), 0) * 0.3;
  }
  return buf;
}

describe("YIN", () => {
  it.each([110, 220, 349.23, 587.33])("detects a %f Hz sine within 10 cents", (hz) => {
    const est = detectPitch(tone(hz, 48000, 2048), 48000);
    expect(est.hz).not.toBeNull();
    expect(Math.abs(centsBetween(est.hz!, hz))).toBeLessThan(10);
  });

  it("finds the fundamental of a harmonic-rich tone", () => {
    const est = detectPitch(tone(196, 44100, 2048, [1, 0.6, 0.4, 0.2]), 44100);
    expect(Math.abs(centsBetween(est.hz!, 196))).toBeLessThan(10);
  });

  it("returns null for silence and noise", () => {
    expect(detectPitch(new Float32Array(2048), 48000).hz).toBeNull();
    let seed = 1;
    const noise = Float32Array.from({ length: 2048 }, () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.5);
    expect(detectPitch(noise, 48000).hz).toBeNull();
  });
});
