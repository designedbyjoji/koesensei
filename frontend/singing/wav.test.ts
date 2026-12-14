import { describe, expect, it } from "vitest";
import { decodeWavMono, encodeWavChannels, encodeWavMono } from "./wav";

describe("decodeWavMono", () => {
  it("reads back what encodeWavMono wrote", async () => {
    const src = Float32Array.from({ length: 1600 }, (_, i) => Math.sin(i / 10) * 0.5);
    const { samples, sampleRate } = decodeWavMono(await encodeWavMono(src, 16000).arrayBuffer());
    expect(sampleRate).toBe(16000);
    expect(samples.length).toBe(src.length);
    for (let i = 0; i < src.length; i += 97) expect(samples[i]).toBeCloseTo(src[i], 3);
  });

  it("takes the first channel of a multi-channel file", async () => {
    const a = Float32Array.from([0.5, -0.5, 0.25]);
    const b = Float32Array.from([0, 0, 0]);
    const { samples } = decodeWavMono(await encodeWavChannels([a, b], 8000).arrayBuffer());
    expect([...samples].map((x) => +x.toFixed(2))).toEqual([0.5, -0.5, 0.25]);
  });

  it("rejects something that is not a WAV", () => {
    expect(() => decodeWavMono(new TextEncoder().encode("hello world, not audio").buffer)).toThrow("不是 WAV 檔");
  });
});
