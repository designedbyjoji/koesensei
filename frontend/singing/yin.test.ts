import { describe, expect, it } from "vitest";
import { centsBetween, foldCents } from "@/frontend/shared/music";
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

  it("still finds a voice partly masked by a different accompaniment note (fallback)", () => {
    // 人聲 G3（196 Hz）＋ 喇叭漏進來、小一點聲的伴奏 C3（131 Hz）
    const voice = tone(196, 48000, 2048, [1, 0.6, 0.4, 0.2]);
    const accomp = tone(130.81, 48000, 2048, [1, 0.5]);
    const mix = voice.map((v, i) => v + 0.5 * accomp[i]);
    expect(detectPitch(mix, 48000, { fallback: null }).hz).toBeNull(); // 原版 YIN：整段判成沒有音高
    const est = detectPitch(mix, 48000);
    expect(est.hz).not.toBeNull();
    // 可能差一個八度，但音名對（畫面與評分都會先 foldCents）
    expect(Math.abs(foldCents(centsBetween(est.hz!, 196)))).toBeLessThan(50);
  });

  it("returns null for silence and noise", () => {
    expect(detectPitch(new Float32Array(2048), 48000).hz).toBeNull();
    let seed = 1;
    const noise = Float32Array.from({ length: 2048 }, () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.5);
    expect(detectPitch(noise, 48000).hz).toBeNull();
  });
});
