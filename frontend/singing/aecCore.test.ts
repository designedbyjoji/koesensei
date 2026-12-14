import { describe, expect, it } from "vitest";
import { AEC_BLOCK, createEchoCancellerCore } from "./aecCore";
import { detectPitch } from "./yin";

const SR = 44100;

/** 決定性的偽亂數（測試可重現） */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32 - 0.5;
  };
}

/** 像伴奏的參考訊號：低音和弦（會落在人聲音域）＋一點噪音，音量起伏 */
function music(seconds: number) {
  const n = Math.round(seconds * SR);
  const x = new Float32Array(n);
  const r = rng(1);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const chord = Math.floor(t / 0.8) % 2 ? [130.81, 164.81, 196] : [110, 138.59, 164.81];
    let v = 0;
    for (const f of chord) v += Math.sin(2 * Math.PI * f * t) + 0.4 * Math.sin(4 * Math.PI * f * t);
    x[i] = 0.08 * v * (0.6 + 0.4 * Math.sin(2 * Math.PI * 0.7 * t)) + 0.05 * r();
  }
  return x;
}

/** 房間：延遲 92 ms、幾個反射、整體小聲很多（像 MacBook 內建喇叭收進麥克風） */
function room(x: Float32Array) {
  const taps: [number, number][] = [
    [0.092, 0.12],
    [0.0935, -0.05],
    [0.101, 0.04],
    [0.118, -0.025],
    [0.142, 0.012],
  ];
  const y = new Float32Array(x.length);
  for (const [d, g] of taps) {
    const k = Math.round(d * SR);
    for (let i = k; i < x.length; i++) y[i] += g * x[i - k];
  }
  return y;
}

function run(mic: Float32Array, ref: Float32Array | null) {
  const aec = createEchoCancellerCore(SR);
  const out = new Float32Array(mic.length);
  for (let i = 0; i + AEC_BLOCK <= mic.length; i += AEC_BLOCK) {
    aec.process(mic.subarray(i, i + AEC_BLOCK), ref ? ref.subarray(i, i + AEC_BLOCK) : null, out.subarray(i, i + AEC_BLOCK));
  }
  return { out, aec };
}

const power = (x: Float32Array, a: number, b: number) => {
  let s = 0;
  for (let i = a; i < b; i++) s += x[i] * x[i];
  return s / (b - a);
};
const db = (v: number) => 10 * Math.log10(v + 1e-20);

describe("echo canceller core", () => {
  it("沒有參考訊號時原封不動輸出麥克風", () => {
    const mic = music(1);
    const { out } = run(mic, null);
    for (let i = 0; i < mic.length - (mic.length % AEC_BLOCK); i++) expect(out[i]).toBeCloseTo(mic[i], 6);
  });

  it("學會喇叭→麥克風的路徑，幾秒內把伴奏減掉 15 dB 以上", () => {
    const ref = music(7);
    const mic = room(ref);
    const { out, aec } = run(mic, ref);
    const a = 5 * SR,
      b = 7 * SR - AEC_BLOCK;
    expect(db(power(mic, a, b)) - db(power(out, a, b))).toBeGreaterThan(15);
    expect(aec.resets()).toBe(0);
    expect(aec.echoRms()).toBeGreaterThan(0.5 * Math.sqrt(power(mic, b - 2048, b)));
  });

  it("使用者唱歌時保留人聲，音高偵測從抓錯／抓不到變成抓到正確的音", () => {
    const ref = music(8);
    const mic = room(ref);
    // 第 5 秒開始唱 A#3（233 Hz，帶抖音），音量和收進來的伴奏差不多
    const F0 = 233.08;
    const voice = new Float32Array(mic.length);
    let phase = 0;
    for (let i = 5 * SR; i < mic.length; i++) {
      phase += (2 * Math.PI * F0 * (1 + 0.01 * Math.sin((2 * Math.PI * 5.5 * i) / SR))) / SR;
      voice[i] = 0.02 * (Math.sin(phase) + 0.5 * Math.sin(2 * phase) + 0.3 * Math.sin(3 * phase));
      mic[i] += voice[i];
    }
    const { out } = run(mic, ref);

    // 唱歌時：輸出 ≈ 人聲（殘留的伴奏比人聲小 12 dB 以上）
    const a = 6 * SR,
      b = 8 * SR - AEC_BLOCK;
    const residual = new Float32Array(b - a);
    for (let i = a; i < b; i++) residual[i - a] = out[i] - voice[i];
    expect(db(power(voice, a, b)) - db(power(residual, 0, residual.length))).toBeGreaterThan(12);

    // 音高：每 50 ms 偵測一次，消除後幾乎都抓到正確的音
    let hitRaw = 0,
      hitOut = 0,
      total = 0;
    for (let i = a; i + 2048 < b; i += Math.round(0.05 * SR)) {
      total++;
      const near = (hz: number | null) => hz !== null && Math.abs(1200 * Math.log2(hz / F0)) < 80;
      if (near(detectPitch(mic.subarray(i, i + 2048), SR, { minRms: 0.004 }).hz)) hitRaw++;
      if (near(detectPitch(out.subarray(i, i + 2048), SR, { minRms: 0.004 }).hz)) hitOut++;
    }
    expect(hitOut / total).toBeGreaterThan(0.9);
    expect(hitOut).toBeGreaterThan(hitRaw);
  });

  it("暫停後繼續播放不會發散重設，也不用重新學", () => {
    const ref = music(8);
    ref.fill(0, 4 * SR, 5 * SR); // 第 4～5 秒暫停
    const mic = room(ref);
    const { out, aec } = run(mic, ref);
    expect(aec.resets()).toBe(0);
    const a = 5.3 * SR,
      b = 6.3 * SR;
    expect(db(power(mic, a, b)) - db(power(out, a, b))).toBeGreaterThan(12);
  });

  it("濾波器發散時會自動重設，輸出不會爆掉", () => {
    const ref = music(4);
    const mic = room(ref);
    const aec = createEchoCancellerCore(SR, { mu: 4 }); // 步長大到一定發散
    const out = new Float32Array(mic.length);
    for (let i = 0; i + AEC_BLOCK <= mic.length; i += AEC_BLOCK) {
      aec.process(mic.subarray(i, i + AEC_BLOCK), ref.subarray(i, i + AEC_BLOCK), out.subarray(i, i + AEC_BLOCK));
    }
    expect(aec.resets()).toBeGreaterThan(0);
    expect(out.every(Number.isFinite)).toBe(true);
  });

  it("輸入出現 NaN 也不會永久壞掉", () => {
    const ref = music(5);
    const mic = room(ref);
    mic[SR] = NaN;
    ref[SR + 500] = NaN;
    const { out, aec } = run(mic, ref);
    expect(out.every(Number.isFinite)).toBe(true);
    expect(aec.resets()).toBeGreaterThan(0);
    const a = 4 * SR,
      b = 5 * SR - AEC_BLOCK;
    expect(db(power(mic, a, b)) - db(power(out, a, b))).toBeGreaterThan(6);
  });

  it("參考訊號停止（暫停）後不會亂學，人聲照樣通過", () => {
    const ref = music(4);
    const mic = room(ref);
    ref.fill(0, 2 * SR);
    // 暫停後只剩房間殘響尾巴（~150 ms）和人聲
    for (let i = Math.round(2.2 * SR); i < mic.length; i++) mic[i] = 0.03 * Math.sin((2 * Math.PI * 220 * i) / SR);
    const { out } = run(mic, ref);
    const a = 3 * SR,
      b = 4 * SR - AEC_BLOCK;
    let err = 0;
    for (let i = a; i < b; i++) err += (out[i] - mic[i]) ** 2;
    expect(db(err / (b - a)) - db(power(mic, a, b))).toBeLessThan(-40);
  });
});

describe("echo canceller core：學習時間與音量", () => {
  it("trainedSeconds 只算有播放的時間，暫停不歸零；playing 跟著參考訊號；micRms ≈ 麥克風音量", () => {
    // 0.5 秒沒播放 → 播 2 秒 → 暫停 0.5 秒（麥克風裡的回音照房間自然衰減）
    const ref = new Float32Array(3 * SR);
    ref.set(music(2), 0.5 * SR);
    const mic = room(ref);
    const aec = createEchoCancellerCore(SR);
    const out = new Float32Array(AEC_BLOCK);
    let i = 0;
    const feedUntil = (seconds: number) => {
      for (; i + AEC_BLOCK <= seconds * SR; i += AEC_BLOCK) {
        aec.process(mic.subarray(i, i + AEC_BLOCK), ref.subarray(i, i + AEC_BLOCK), out);
      }
    };
    feedUntil(0.5);
    expect(aec.trainedSeconds()).toBe(0);
    expect(aec.playing()).toBe(false);
    feedUntil(2.5);
    expect(aec.trainedSeconds()).toBeCloseTo(2, 1);
    expect(aec.playing()).toBe(true);
    expect(aec.micRms()).toBeCloseTo(Math.sqrt(power(mic, i - 2048, i)), 3);
    feedUntil(3);
    expect(aec.playing()).toBe(false);
    expect(aec.resets()).toBe(0);
    expect(aec.trainedSeconds()).toBeCloseTo(2, 1);
    aec.reset();
    expect(aec.trainedSeconds()).toBe(0);
  });
});
