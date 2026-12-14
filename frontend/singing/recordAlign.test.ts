import { describe, expect, it } from "vitest";
import { alignToSong, type ClockPair, fitSegments } from "./recordAlign";

const SR = 1000;

/**
 * 模擬一次演唱：AudioContext 時間 ctxStart 開始錄音，歌曲在 ctxPlay 從 songStart 開始播放，
 * 可以中途暫停。錄音內容 = 每個樣本記下「當下的歌曲位置」（暫停時為 -1），方便檢查對齊。
 */
function simulate({ ctxStart = 10, ctxPlay = 10.3, songStart = 4, rate = 1, pauses = [] as { at: number; len: number }[], songEnd = 9 }) {
  const pairs: ClockPair[] = [];
  const samples: number[] = [];
  let ctx = ctxStart;
  let song = songStart;
  let playing = false;
  let pauseLeft = 0;
  let lastPair = -1;
  const dt = 1 / SR;
  while (song < songEnd) {
    if (!playing && ctx >= ctxPlay && pauseLeft <= 0) playing = true;
    const p = pauses.find((x) => playing && song >= x.at && song < x.at + dt * rate * 1.5);
    if (p) {
      playing = false;
      pauseLeft = p.len;
      pauses = pauses.filter((x) => x !== p);
    }
    samples.push(playing ? song : -1);
    // <audio>.currentTime 大約每 15 ms 更新一次，讀到的時間有 ±3 ms 抖動
    if (playing && ctx - lastPair >= 0.015) {
      pairs.push({ ctxTime: ctx + (Math.sin(ctx * 977) * 0.003), songTime: song });
      lastPair = ctx;
    }
    ctx += dt;
    if (playing) song += dt * rate;
    else if (pauseLeft > 0) pauseLeft -= dt;
  }
  return { input: Float32Array.from(samples), inputStart: ctxStart, pairs };
}

describe("fitSegments + alignToSong", () => {
  it("recording time 0 lines up with songStart even when the recorder started earlier", () => {
    const { input, inputStart, pairs } = simulate({});
    const segs = fitSegments(pairs, 1);
    expect(segs).toHaveLength(1);
    const out = alignToSong(input, inputStart, SR, segs, { songStart: 4, songEnd: 9, rate: 1 });
    expect(out.length).toBe(5 * SR);
    for (const r of [0.1, 1, 2.5, 4.9]) expect(Math.abs(out[Math.round(r * SR)] - (4 + r))).toBeLessThan(0.006);
  });

  it("cuts out a pause so later lines stay aligned", () => {
    const { input, inputStart, pairs } = simulate({ pauses: [{ at: 6, len: 2.5 }] });
    const segs = fitSegments(pairs, 1);
    expect(segs).toHaveLength(2);
    const out = alignToSong(input, inputStart, SR, segs, { songStart: 4, songEnd: 9, rate: 1 });
    for (const r of [1, 1.9, 2.2, 4]) expect(Math.abs(out[Math.round(r * SR)] - (4 + r))).toBeLessThan(0.006);
  });

  it("handles 0.75× playback (recording runs in real time, song advances slower)", () => {
    const { input, inputStart, pairs } = simulate({ rate: 0.75, songEnd: 7 });
    const segs = fitSegments(pairs, 0.75);
    const out = alignToSong(input, inputStart, SR, segs, { songStart: 4, songEnd: 7, rate: 0.75 });
    expect(out.length).toBe(4 * SR); // 3 秒的歌在 0.75 倍速下要唱 4 秒
    for (const r of [0.5, 2, 3.9]) expect(Math.abs(out[Math.round(r * SR)] - (4 + r * 0.75))).toBeLessThan(0.006);
  });

  it("returns silence when there is no clock information", () => {
    const out = alignToSong(new Float32Array(100).fill(1), 0, SR, [], { songStart: 0, songEnd: 0.05, rate: 1 });
    expect(out.every((x) => x === 0)).toBe(true);
  });
});
